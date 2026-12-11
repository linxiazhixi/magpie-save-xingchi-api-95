import { apiSite, compacting, compactionSignalTokens, historyReplies, matchesApi, optionsOf } from "./policy.js";

export const events = ["response.completed"];

function markFor(body, ctx, options) {
  // Each provider attempt gets checked independently against the supported API sites.
  ctx.state.contextGuard = undefined;
  if (!matchesApi(body, ctx, options) || compacting(body, ctx, options)) return;
  const requests = historyReplies(body) + 1;
  const guard = { requests, trigger: requests >= options.roundLimit, siteId: apiSite(ctx.provider?.origin, options.apiUrls).id };
  ctx.state.contextGuard = guard;
  return guard;
}

function hasPendingToolCalls(response) {
  const output = Array.isArray(response?.output) ? response.output : [];
  return output.some((item) => typeof item?.type === "string" &&
    (item.type === "computer_call" || item.type.endsWith("_call")));
}

// Magpie selects the upstream provider before this hook and supplies its
// origin in ctx.provider. Middleware state is request-local; round counts are
// therefore derived from this session's Responses history.
export function onProvider(body, ctx) {
  const guard = markFor(body, ctx, optionsOf(ctx.options));
  if (guard) return body;
}

function annotate(response, ctx) {
  const guard = ctx.state.contextGuard;
  const signalTokens = compactionSignalTokens(ctx.options);
  if (!guard || !signalTokens || response?.status !== "completed" || !response.usage) return;
  response.usage.x_magpie_xingchi_progress = {
    version: 1,
    siteId: guard.siteId,
    rounds: guard.requests,
    limit: optionsOf(ctx.options).roundLimit,
    signalSent: false,
  };
  const actualTotal = response.usage.total_tokens;
  if (!guard.trigger || !signalTokens || typeof actualTotal !== "number") return response;
  // Codex can continue the same turn through several tool/model calls. Wait
  // for the final response so the raised usage triggers compaction after the
  // complete turn, rather than interrupting its pending tool sequence.
  if (hasPendingToolCalls(response)) return response;
  response.usage.x_magpie_xingchi_progress.signalSent = true;
  if (actualTotal >= signalTokens) return response;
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
  if (event.type === "response.completed" && annotate(event.response, ctx)) return event;
}

export function onResponse(response, ctx) {
  if (ctx.status >= 200 && ctx.status < 300) return annotate(response, ctx);
}
