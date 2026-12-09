import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const html = await readFile(new URL("../ui/dashboard.html", import.meta.url), "utf8");
const oldToken = "a".repeat(64);
const newToken = "b".repeat(64);
const source = /<script>([\s\S]*?)<\/script>/.exec(html)[1].replace("__SESSION_TOKEN__", oldToken);

async function boot(replies) {
  const calls = [];
  const nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, { value: "", textContent: "", hidden: false,
      addEventListener() {}, replaceChildren() {} });
    return nodes.get(id);
  };
  const context = {
    URLSearchParams, AbortSignal, Date, parent: {}, window: {},
    location: { search: "?theme=light" },
    document: { hidden: false, documentElement: { dataset: {} },
      getElementById: node, querySelector: node, addEventListener() {} },
    ResizeObserver: class { observe() {} }, setInterval() {},
    fetch: async (url, options) => {
      calls.push({ url, options });
      const reply = replies.shift();
      if (reply instanceof Error) throw reply;
      assert.ok(reply, "unexpected request");
      return reply;
    },
  };
  vm.runInNewContext(source, context);
  // Drain the async startup refresh, including token renewal and JSON parsing.
  for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve));
  return { calls, nodes };
}

test("open dashboard renews an expired host token then resumes polling", async () => {
  const result = await boot([
    new Response("Forbidden", { status: 403, headers: { "X-Magpie-Session-Expired": "1" } }),
    new Response(`let token = "${newToken}";`),
    Response.json({ sessions: [], pending: 0, refreshedAt: Date.now() }),
  ]);
  assert.deepEqual(result.calls.map(c => c.url), ["api/sessions", "./", "api/sessions"]);
  assert.equal(result.calls[0].options.headers.Authorization, `Bearer ${oldToken}`);
  assert.equal(result.calls[2].options.headers.Authorization, `Bearer ${newToken}`);
  assert.equal(result.nodes.get("notice").hidden, true);
});

test("ordinary forbidden response does not renew credentials", async () => {
  const result = await boot([new Response("Forbidden", { status: 403 })]);
  assert.equal(result.calls.length, 1);
  assert.equal(result.nodes.get("notice").hidden, false);
});

test("service unavailability preserves the page and reports a recoverable error", async () => {
  const result = await boot([new TypeError("connection refused")]);
  assert.equal(result.calls.length, 1);
  assert.match(result.nodes.get("notice").textContent, /暂时无法读取/);
});
