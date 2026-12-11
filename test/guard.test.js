import test from "node:test";
import assert from "node:assert/strict";
import { API_SITES, apiOrigin, apiSite, compacting, compactionSignalTokens, COMPACTION_SIGNAL_TOKENS, historyReplies, matchesApi, optionsOf } from "../src/policy.js";
import { onProvider, onEvent as completedEvent, onResponse } from "../src/guard.middleware.js";

function onEvent(event, ctx) {
  completedEvent(event, ctx);
  return event.response?.usage?.x_magpie_context_guard ? event : undefined;
}

const options = optionsOf({
  enabled: true,
  apiUrls: API_SITES.map(site => site.url),
  agents: ["codex"],
  protocols: ["responses"],
  roundLimit: 3,
  contextWindowTokens: 1000,
  compactionRatio: 0.9
});

function ctx(extra = {}) {
  return {
    agent: "codex", protocol: "responses", model: "gpt-test", path: "/v1/responses",
    provider: { id: "xingchi", origin: "https://api.xingchiapi.com" },
    state: {}, options, ...extra
  };
}

function request(replies = 0, window = "window-1", session = "thread-1") {
  const input = [];
  for (let i = 0; i < replies; i++) {
    input.push({ type: "message", role: "user", content: "continue" });
    input.push({ type: "message", role: "assistant", content: "done" });
  }
  return { model: "gpt-test", prompt_cache_key: session, client_metadata: { "x-codex-window-id": window }, input };
}

function completed() {
  return { type: "response.completed", response: { status: "completed", usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 } } };
}

test("defaults enable all four API sites at 90 rounds and allow explicit overrides", () => {
  assert.equal(optionsOf().enabled, true);
  assert.equal(optionsOf().contextWindowTokens, 10000000);
  assert.equal(compactionSignalTokens(), 10000000);
  assert.equal(optionsOf({ enabled: false }).enabled, false);
  assert.equal(optionsOf({ contextWindowTokens: 0 }).contextWindowTokens, 0);
  assert.equal(optionsOf().roundLimit, 90);
  assert.deepEqual(optionsOf().apiUrls, API_SITES.map(site => site.url));
  assert.equal(apiOrigin("https://api.xingchiapi.com/v1"), "https://api.xingchiapi.com");
  assert.equal(apiOrigin("https://api.xingchiapi.com:443/v1/"), "https://api.xingchiapi.com");
  assert.equal(apiOrigin("https://api.xingchiapi.com.evil.test/v1"), "https://api.xingchiapi.com.evil.test");
  assert.equal(apiOrigin("not a URL"), "");
  for (const site of API_SITES) {
    assert.equal(apiSite(site.url)?.id, site.id);
    assert.equal(matchesApi(request(), ctx({ provider: { origin: site.url } }), undefined), true, site.id);
  }
  assert.equal(apiSite("https://api.xingchiapi.com/v1")?.id, "xingchi");
  assert.equal(matchesApi(request(), ctx({ options: undefined }), undefined), true);
  assert.equal(matchesApi(request(), ctx(), { enabled: false }), false);
  assert.equal(matchesApi(request(), ctx({ provider: { origin: "https://other.example" } }), options), false);
  assert.equal(matchesApi(request(), ctx({ provider: undefined }), options), false);
  assert.equal(matchesApi(request(), ctx({ agent: "opencode" }), options), false);
  assert.equal(matchesApi(request(), ctx({ protocol: "chat" }), options), false);
  assert.equal(matchesApi({ ...request(), model: "other" }, ctx(), options), true);
});

test("installed package defaults and runtime defaults agree at the 90-round boundary", async () => {
  const { readFile } = await import("node:fs/promises");
  const manifest = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(manifest.name, "90-auto-compact");
  assert.equal(manifest.magpie.name, "90-auto-compact");
  assert.deepEqual(optionsOf(manifest.magpie.options), optionsOf());
  for (const savedOptions of [undefined, manifest.magpie.options]) {
    for (const site of API_SITES) {
      const c = ctx({ options: savedOptions, provider: { origin: site.url } });
      onProvider(request(88), c);
      assert.equal(onEvent(completed(), c), undefined, site.id);
      onProvider(request(89), c);
      const result = onEvent(completed(), c);
      assert.equal(result.response.usage.total_tokens, 10000000, site.id);
      assert.equal(result.response.usage.x_magpie_xingchi_progress.siteId, site.id);
    }
  }
});

test("matched responses expose the same round count to the panel below the limit", () => {
  const c = ctx();
  onProvider(request(0), c);
  const event = completed();
  assert.equal(completedEvent(event, c), event);
  assert.deepEqual(event.response.usage.x_magpie_xingchi_progress, {
    version: 1, siteId: "xingchi", rounds: 1, limit: 3, signalSent: false,
  });
  assert.equal(event.response.usage.total_tokens, 12);
});

test("90-round signal waits until tool-call continuations finish", () => {
  const roundOptions = { ...options, roundLimit: 90 };
  const toolCtx = ctx({ options: roundOptions });
  onProvider(request(89), toolCtx);
  const toolEvent = {
    type: "response.completed",
    response: {
      status: "completed",
      output: [{ type: "function_call", call_id: "lookup" }],
      usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 },
    },
  };
  assert.equal(completedEvent(toolEvent, toolCtx), toolEvent);
  assert.equal(toolEvent.response.usage.total_tokens, 12);
  assert.equal(toolEvent.response.usage.x_magpie_xingchi_progress.rounds, 90);
  assert.equal(toolEvent.response.usage.x_magpie_xingchi_progress.signalSent, false);

  const finalCtx = ctx({ options: roundOptions });
  const continued = request(89);
  continued.input.push(
    { type: "function_call", call_id: "lookup" },
    { type: "function_call_output", call_id: "lookup", output: "done" },
  );
  onProvider(continued, finalCtx);
  const finalEvent = completed();
  assert.equal(finalEvent.response.usage.x_magpie_xingchi_progress, undefined);
  assert.equal(completedEvent(finalEvent, finalCtx), finalEvent);
  assert.equal(finalEvent.response.usage.total_tokens, 10000000);
  assert.equal(finalEvent.response.usage.x_magpie_xingchi_progress.rounds, 91);
  assert.equal(finalEvent.response.usage.x_magpie_xingchi_progress.signalSent, true);
});

test("compaction requests are excluded by path, metadata, trigger, and prompt", () => {
  const cases = [
    [request(), ctx({ path: "/v1/responses/compact" })],
    [Object.assign(request(), { client_metadata: { "x-codex-turn-metadata": JSON.stringify({ request_kind: "compaction" }) } }), ctx()],
    [Object.assign(request(), { input: [{ type: "compaction_trigger" }] }), ctx()],
    [Object.assign(request(), { input: [{ role: "user", content: "You are performing a CONTEXT CHECKPOINT COMPACTION. Summarize." }] }), ctx()]
  ];
  for (const [body, c] of cases) assert.equal(compacting(body, c, options), true);
});

test("history counts assistant and tool calls, not user messages", () => {
  const body = request();
  body.input.push({ type: "reasoning" }, { type: "function_call", call_id: "one" }, { type: "function_call_output", call_id: "one" });
  body.input.push({ type: "message", role: "assistant", content: "done" });
  assert.equal(historyReplies(body), 2);
});

test("provider hook counts the matched API and leaves request content unchanged", () => {
  const body = request(2);
  const before = structuredClone(body);
  const c = ctx();
  assert.equal(onProvider(body, c), body);
  assert.deepEqual(body, before);
  assert.deepEqual(c.state.contextGuard, { requests: 3, trigger: true, siteId: "xingchi" });
  assert.equal(onEvent(completed(), c).response.usage.total_tokens, 10000000);
});

test("only the matched origin gets counted and a 90-request cycle repeats after compaction", () => {
  const cycleOptions = { ...options, roundLimit: 90 };
  for (const window of ["first", "after-first-compaction", "after-second-compaction"]) {
    for (let round = 1; round <= 90; round++) {
      const c = ctx({ state: {}, options: cycleOptions });
      const body = request(round - 1, window);
      if (round === 1) body.input.push({ role: "user", content: "Summary after native compaction." });
      onProvider(body, c);
      assert.equal(c.state.contextGuard?.requests, round);
      assert.equal(Boolean(onEvent(completed(), c)), round === 90, `${window} round ${round}`);
    }
  }

  const unrelated = ctx({ provider: { id: "other", origin: "https://other.example" } });
  const body = request(89);
  const before = structuredClone(body);
  assert.equal(onProvider(body, unrelated), undefined);
  assert.equal(unrelated.state.contextGuard, undefined);
  assert.deepEqual(body, before);
  assert.equal(onEvent(completed(), unrelated), undefined);

  // Repeating an identical request must not increase its history count.
  for (let attempt = 0; attempt < 3; attempt++) {
    const c = ctx({ state: {} });
    onProvider(request(0, "sparse-history"), c);
    assert.equal(c.state.contextGuard.requests, 1);
    assert.equal(onEvent(completed(), c), undefined);
  }
  const compacted = ctx({ state: {} });
  onProvider(request(0, "sparse-history-after-compact"), compacted);
  assert.equal(compacted.state.contextGuard.requests, 1);
});

test("round counts are isolated by session: 50 plus 45 does not trigger either session", () => {
  const sessionOptions = { ...options, roundLimit: 90 };
  for (const [session, completedRounds] of [["session-1", 50], ["session-2", 45]]) {
    for (let round = 1; round <= completedRounds; round++) {
      const c = ctx({ options: sessionOptions });
      onProvider(request(round - 1, "same-window-name", session), c);
      assert.equal(c.state.contextGuard.requests, round, `${session} round ${round}`);
      assert.equal(onEvent(completed(), c), undefined, `${session} must not trigger at ${round}`);
    }
  }

  for (let round = 46; round <= 90; round++) {
    const c = ctx({ options: sessionOptions });
    onProvider(request(round - 1, "same-window-name", "session-2"), c);
    assert.equal(c.state.contextGuard.requests, round, `session-2 round ${round}`);
    assert.equal(Boolean(onEvent(completed(), c)), round === 90, `session-2 trigger at ${round}`);
  }

  const sessionOne = ctx({ options: sessionOptions });
  onProvider(request(50, "same-window-name", "session-1"), sessionOne);
  assert.equal(sessionOne.state.contextGuard.requests, 51);
  assert.equal(onEvent(completed(), sessionOne), undefined);
});

test("history-based counting remains isolated without session identifiers", () => {
  const body = request(89);
  delete body.prompt_cache_key;
  delete body.client_metadata["x-codex-window-id"];
  const c = ctx();
  c.options = { ...options, roundLimit: 90 };
  assert.equal(onProvider(body, c), body);
  assert.equal(c.state.contextGuard.requests, 90);
  assert.equal(onEvent(completed(), c).response.usage.total_tokens, 10000000);
  onProvider({ model: "anything", input: [] }, c);
  assert.equal(c.state.contextGuard.requests, 1);
  assert.equal(onEvent(completed(), c), undefined);
});

test("a fallback to an unrelated origin clears the previous attempt's signal", () => {
  const c = ctx();
  onProvider(request(2), c);
  assert.equal(c.state.contextGuard.trigger, true);
  c.provider = { origin: "https://other.example" };
  onProvider(request(2), c);
  assert.equal(c.state.contextGuard, undefined);
  assert.equal(onEvent(completed(), c), undefined);
});

test("four sites defer signals until tools finish and keep the final provider identity", () => {
  const c = ctx({ options:undefined });
  for (const site of API_SITES) {
    c.provider = { origin:site.url };
    onProvider(request(89), c);
    const tools = completed();
    tools.response.output = [{ type:"function_call", call_id:"lookup" }];
    completedEvent(tools, c);
    assert.equal(tools.response.usage.total_tokens, 12, site.id);
    assert.equal(tools.response.usage.x_magpie_xingchi_progress.siteId, site.id);
    assert.equal(tools.response.usage.x_magpie_xingchi_progress.signalSent, false);
    onProvider(request(93), c);
    const final = onEvent(completed(), c);
    assert.equal(final.response.usage.total_tokens, 10000000, site.id);
    assert.equal(final.response.usage.x_magpie_xingchi_progress.siteId, site.id);
    onProvider(request(0), c);
    assert.equal(onEvent(completed(), c), undefined, `${site.id} shortened history`);
  }
  c.provider = { origin:"https://ai.chatflowsai.com.evil.example" };
  onProvider(request(100), c);
  assert.equal(c.state.contextGuard, undefined);
});

test("legacy saved Xingchi options retain the four sites and 90-round defaults", () => {
  const legacy = { apiUrl:"https://api.xingchiapi.com/v1", roundLimit:90, panelPort:3499 };
  assert.deepEqual(optionsOf(legacy).apiUrls, optionsOf().apiUrls);
  assert.equal(optionsOf(legacy).roundLimit, 90);
  for (const site of API_SITES) {
    assert.equal(matchesApi(request(), ctx({ provider:{ origin:site.url } }), legacy), true);
    assert.equal(matchesApi(request(), ctx({ provider:{ origin:`${site.url}.evil.example` } }), legacy), false);
  }
});

test("ten-million signal ignores saved capacity ratios and preserves real usage", () => {
  for (const site of API_SITES) {
    const c = ctx({ options: { contextWindowTokens:1000000, compactionRatio:0.95 },
      provider: { origin:site.url } });
    onProvider(request(89), c);
    const event = completed();
    completedEvent(event, c);
    assert.equal(event.response.usage.total_tokens, 10000000);
    assert.equal(event.response.usage.input_tokens, 10);
    assert.equal(event.response.usage.output_tokens, 2);
    assert.equal(event.response.usage.x_magpie_context_guard.actual_total_tokens, 12);
    assert.equal(event.response.usage.x_magpie_context_guard.compaction_signal_tokens, 10000000);
    const alreadyHigher = completed();
    alreadyHigher.response.usage.total_tokens = 12000000;
    completedEvent(alreadyHigher, c);
    assert.equal(alreadyHigher.response.usage.total_tokens, 12000000);
  }
  assert.equal(compactionSignalTokens({ contextWindowTokens:0 }), 0);
});

test("JSON response hook signals only successful completed responses", () => {
  const c = ctx({ status: 200, state: { contextGuard: { requests: 3, trigger: true } } });
  const response = completed().response;
  assert.equal(onResponse(response, c), response);
  assert.equal(response.usage.total_tokens, 10000000);
  assert.equal(onResponse(completed().response, { ...c, status: 400 }), undefined);
  const noContext = { ...c, options: { ...options, contextWindowTokens: 0 } };
  assert.equal(onResponse(completed().response, noContext), undefined);
  assert.equal(compactionSignalTokens(options), COMPACTION_SIGNAL_TOKENS);
});
