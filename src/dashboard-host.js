import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { createProgressStore } from "./progress-store.js";

let active;

export function dashboardHost(input = {}, options = {}) {
  if (active) return active;
  const port = Number.isInteger(options.panelPort) && options.panelPort > 0 && options.panelPort < 65536
    ? options.panelPort : 3499;
  const directory = input.directory || process.env.XDG_CONFIG_HOME && join(process.env.XDG_CONFIG_HOME, "magpie");
  if (!directory) throw new Error("Magpie did not provide a data directory");
  const store = createProgressStore({ dataDirectory: directory });
  const token = randomBytes(32).toString("hex");
  const uiRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "ui");
  let server = null;
  let error = null;
  try {
    server = Bun.serve({
      hostname: "127.0.0.1",
      port,
      async fetch(request) {
        const url = new URL(request.url);
        if (request.headers.get("host") !== `127.0.0.1:${port}`) return new Response("Forbidden", { status: 403 });
        const headers = {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
          "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors *",
        };
        if (url.pathname === "/api/sessions") {
          const origin = request.headers.get("origin");
          if (origin && origin !== "null" && origin !== url.origin) return new Response("Forbidden", { status: 403 });
          if (origin) headers["Access-Control-Allow-Origin"] = origin;
          headers["Vary"] = "Origin";
          headers["Access-Control-Allow-Methods"] = "GET, HEAD, OPTIONS";
          headers["Access-Control-Allow-Headers"] = "Authorization";
          if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
          // A sandboxed frame has Origin:null. A random per-process token stops
          // unrelated local sites from reading session titles and identifiers.
          if (request.headers.get("authorization") !== `Bearer ${token}`) return new Response("Forbidden", { status: 403 });
          if (!["GET", "HEAD"].includes(request.method)) return new Response("Method not allowed", { status: 405 });
          return Response.json(await store.snapshot(), { headers });
        }
        if (url.pathname !== "/" || request.method !== "GET") return new Response("Not found", { status: 404 });
        const html = (await Bun.file(join(uiRoot, "dashboard.html")).text())
          .replace("__SESSION_TOKEN__", token);
        return new Response(html, { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
      },
    });
  } catch (cause) {
    // The optional dashboard must never prevent the guard or completion
    // observer from loading (e.g. while two Magpie hosts overlap on restart).
    error = String(cause);
    console.warn(`[xingchi-guard] Dashboard unavailable on port ${port}; compaction guard remains enabled: ${error}`);
  }
  active = { store, server, error };
  return active;
}
