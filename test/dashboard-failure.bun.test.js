import { test, expect } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import plugin from "../src/plugin-host.js";
import { dashboardHost, createDashboardHost } from "../src/dashboard-host.js";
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
    dashboardHost().close();
    occupied.stop(true);
    await rm(directory, { recursive: true, force: true });
  }
});

test("overlapping hosts recover on the same port and reject the previous token", async () => {
  const directory = await mkdtemp(join(tmpdir(), "xingchi-port-recovery-"));
  const occupied = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("occupied") });
  const port = occupied.port;
  const host = createDashboardHost({ directory }, { panelPort: port }, { retryDelayMs: 20 });
  let next;
  try {
    expect(host.server).toBeNull();
    occupied.stop(true);
    for (let attempt = 0; attempt < 100 && !host.server; attempt++) await Bun.sleep(20);
    expect(host.server).not.toBeNull();
    expect(host.error).toBeNull();
    const base = `http://127.0.0.1:${port}/`;
    const html = await (await fetch(base)).text();
    const token = /let token = "([a-f0-9]{64})"/.exec(html)[1];
    expect((await fetch(`${base}api/sessions`, { headers: { Authorization: `Bearer ${token}` } })).status).toBe(200);
    // A replacement host initially overlaps, then takes the same port without
    // a Magpie restart once the original host exits.
    next = createDashboardHost({ directory }, { panelPort: port }, { retryDelayMs: 20 });
    host.close();
    for (let attempt = 0; attempt < 100 && !next.server; attempt++) await Bun.sleep(20);
    expect(next.server).not.toBeNull();
    const stale = await fetch(`${base}api/sessions`, { headers: { Authorization: `Bearer ${token}` } });
    expect(stale.status).toBe(403);
    expect(stale.headers.get("X-Magpie-Session-Expired")).toBe("1");
    const unrelated = await fetch(`${base}api/sessions`, { headers: { Origin: "https://unrelated.example" } });
    expect(unrelated.status).toBe(403);
    expect(unrelated.headers.get("Access-Control-Allow-Origin")).toBeNull();
  } finally {
    host.close();
    next?.close();
    occupied.stop(true);
    await rm(directory, { recursive: true, force: true });
  }
});
