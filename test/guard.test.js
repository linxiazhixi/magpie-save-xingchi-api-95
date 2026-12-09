import test from "node:test";
import assert from "node:assert/strict";
import { apiOrigin, compacting, compactionSignalTokens, historyReplies, matchesApi, optionsOf } from "../src/policy.js";
import { onProvider, onEvent as completedEvent, onResponse } from "../src/guard.middleware.js";

function onEvent(event, ctx) {
  completedEvent(event, ctx);
  return event.response?.usage?.x_magpie_context_guard ? event : undefined;
}

const options = optionsOf({
  enabled: true,
  apiUrl: "https://api.xingchiapi.com/v1",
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

test("defaults enable Xingchi protection without saved options and allow explicit overrides", () => {
  assert.equal(optionsOf().enabled, true);
  assert.equal(optionsOf().contextWindowTokens, 1000000);
  assert.equal(compactionSignalTokens(), 950001);
  assert.equal(optionsOf({ enabled: false }).enabled, false);
  assert.equal(optionsOf({ contextWindowTokens: 0 }).contextWindowTokens, 0);
  assert.equal(optionsOf().roundLimit, 90);
  assert.equal(optionsOf().apiUrl, "https://api.xingchiapi.com/v1");
  assert.equal(apiOrigin("https://api.xingchiapi.com/v1"), "https://api.xingchiapi.com");
  assert.equal(apiOrigin("https://api.xingchiapi.com:443/v1/"), "https://api.xingchiapi.com");
  assert.equal(apiOrigin("https://api.xingchiapi.com.evil.test/v1"), "https://api.xingchiapi.com.evil.test");
  assert.equal(apiOrigin("not a URL"), "");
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
  assert.deepEqual(optionsOf(manifest.magpie.options), optionsOf());
  for (const savedOptions of [undefined, manifest.magpie.options]) {
    const c = ctx({ options: savedOptions });
    onProvider(request(88), c);
    assert.equal(onEvent(completed(), c), undefined);
    onProvider(request(89), c);
    assert.equal(onEvent(completed(), c).response.usage.total_tokens, 950001);
  }
});

test("matched responses expose the same round count to the panel below the limit", () => {
  const c = ctx();
  onProvider(request(0), c);
  const event = completed();
  assert.equal(completedEvent(event, c), event);
  assert.deepEqual(event.response.usage.x_magpie_xingchi_progress, {
    version: 1, rounds: 1, limit: 3, signalSent: false,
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
  assert.equal(finalEvent.response.usage.total_tokens, 901);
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
  assert.deepEqual(c.state.contextGuard, { requests: 3, trigger: true });
  assert.equal(onEvent(completed(), c).response.usage.total_tokens, 901);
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
  assert.equal(onEvent(completed(), c).response.usage.total_tokens, 901);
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

test("JSON response hook signals only successful completed responses", () => {
  const c = ctx({ status: 200, state: { contextGuard: { requests: 3, trigger: true } } });
  const response = completed().response;
  assert.equal(onResponse(response, c), response);
  assert.equal(response.usage.total_tokens, 901);
  assert.equal(onResponse(completed().response, { ...c, status: 400 }), undefined);
  const noContext = { ...c, options: { ...options, contextWindowTokens: 0 } };
  assert.equal(onResponse(completed().response, noContext), undefined);
  assert.equal(compactionSignalTokens(options), 901);
});
