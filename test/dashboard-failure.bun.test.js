import { test, expect } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import plugin from "../src/plugin-host.js";
import { dashboardHost } from "../src/dashboard-host.js";
import { onProvider, onEvent } from "../src/guard.middleware.js";

test("occupied dashboard port leaves plugin startup and compaction guard working", async () => {
  const directory = await mkdtemp(join(tmpdir(), "xingchi-port-conflict-"));
  const occupied = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("occupied") });
  try {
    expect(await plugin.server({ directory }, { panelPort: occupied.port })).toEqual({});
    const host = dashboardHost();
    expect(host.server).toBeNull();
    expect(host.error).toBeTruthy();
    expect(typeof host.store.record).toBe("function");
    const ctx = { agent: "codex", protocol: "responses", path: "/v1/responses",
      provider: { origin: "https://api.xingchiapi.com" }, state: {}, options: {} };
    onProvider({ input: Array.from({ length: 89 }, () => ({ role: "assistant", content: "OK" })) }, ctx);
    const event = { type: "response.completed", response: { status: "completed",
      usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 } } };
    expect(onEvent(event, ctx).response.usage.total_tokens).toBe(950001);
    expect(event.response.usage.x_magpie_xingchi_progress.limit).toBe(90);
  } finally {
    occupied.stop(true);
    await rm(directory, { recursive: true, force: true });
  }
});
