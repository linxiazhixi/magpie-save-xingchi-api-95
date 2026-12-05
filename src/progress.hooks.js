import { dashboardHost } from "./dashboard-host.js";
import { progressFromReply } from "./progress-store.js";

let store;
let lastObservedAt = 0;

export async function onRequest(body, ctx) {
  // Store identity and observation order only, never the request body.
  lastObservedAt = Math.max(Date.now(), lastObservedAt + 1);
  ctx.state.observedAt = lastObservedAt;
}

export async function onResponse(reply, ctx) {
  const progress = progressFromReply(reply, ctx);
  if (!progress) return;
  if (!store) {
    // Hooks are loaded in the same Bun host as plugin-host.js. The service
    // initializer already has Magpie's actual portable/custom data directory.
    store = dashboardHost().store;
  }
  await store.record({ ...progress, observedAt: ctx.state.observedAt });
}
