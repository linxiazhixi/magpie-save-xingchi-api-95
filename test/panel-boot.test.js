import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../ui/panel.js", import.meta.url), "utf8");

async function boot(hostname, service = "", options = {}) {
  let target;
  const nodes = { status: { textContent: "" }, retry: { hidden: true } };
  const context = {
    magpie: {
      ready: Promise.resolve({ dark: true }),
      options: { get: async () => options },
      context: {},
      service,
    },
    location: { hostname, replace: (address) => { target = address; } },
    document: { getElementById: (name) => nodes[name] },
    URL,
    setTimeout() {},
  };
  await vm.runInNewContext(source, context);
  return { target, nodes };
}

test("desktop WebView2 and loopback origins navigate to the local dashboard", async () => {
  for (const hostname of ["wails.localhost", "localhost", "127.0.0.1", "127.0.0.2", "::1", "[::1]", ""]) {
    const { target } = await boot(hostname);
    assert.equal(new URL(target).origin, "http://127.0.0.1:3499", hostname);
    assert.equal(new URL(target).searchParams.get("theme"), "dark");
  }
});

test("a configured local panel port is respected", async () => {
  const { target } = await boot("wails.localhost", "", { panelPort: 3505 });
  assert.equal(new URL(target).port, "3505");
});

test("remote web pages use the host-provided service proxy", async () => {
  const service = "https://magpie.example/_magpie/plugin/fixture/_magpie/service/";
  const { target } = await boot("magpie.example", service);
  assert.equal(new URL(target).origin, "https://magpie.example");
  assert.equal(new URL(target).pathname, new URL(service).pathname);
});

test("unrelated hostnames without a proxy never redirect to the viewer's loopback", async () => {
  for (const hostname of ["magpie.example", "localhost.example", "wails.localhost.example"]) {
    const { target, nodes } = await boot(hostname);
    assert.equal(target, undefined);
    assert.match(nodes.status.textContent, /未提供远程面板服务地址/);
  }
});
