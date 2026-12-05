import { compacting, compactionSignalTokens, historyReplies, matchesApi, optionsOf } from "./policy.js";

export const events = ["response.completed"];

function markFor(body, ctx, options) {
  // Each provider attempt gets checked independently. Only the matching
  // Xingchi attempt should be allowed to signal compaction on its reply.
  ctx.state.contextGuard = undefined;
  if (!matchesApi(body, ctx, options) || compacting(body, ctx, options)) return;
  const requests = historyReplies(body) + 1;
  const guard = { requests, trigger: requests >= options.roundLimit };
  ctx.state.contextGuard = guard;
  return guard;
}

// Magpie selects the upstream provider before this hook and supplies its
// origin in ctx.provider. Middleware state is request-local; round counts are
// therefore derived from this session's Responses history.
export function onProvider(body, ctx) {
  const guard = markFor(body, ctx, optionsOf(ctx.options));
  if (guard) return body;
}

function signal(response, ctx) {
  const guard = ctx.state.contextGuard;
  const signalTokens = compactionSignalTokens(ctx.options);
  if (!guard?.trigger || !signalTokens || response?.status !== "completed" || !response.usage) return;
  const actualTotal = response.usage.total_tokens;
  if (typeof actualTotal !== "number" || actualTotal >= signalTokens) return;
  response.usage.total_tokens = signalTokens;
  response.usage.x_magpie_context_guard = {
    reason: "configured_api_round_limit",
    requests: guard.requests,
    actual_total_tokens: actualTotal,
    compaction_signal_tokens: signalTokens
  };
  return response;
}

export function onEvent(event, ctx) {
  if (event.type === "response.completed" && signal(event.response, ctx)) return event;
}

export function onResponse(response, ctx) {
  if (ctx.status >= 200 && ctx.status < 300) return signal(response, ctx);
}
