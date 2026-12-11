# Magpie 90-auto-compact

Signal native Codex compaction every 90 assistant/tool response rounds in each context window for Xingchi, OmniAI, APIKey Casa, or ChatflowsAI. Xingchi's origin is `https://api.xingchiapi.com` with no `/v1` suffix. Compaction requests are excluded from the count. After compaction, the new context window starts a fresh cycle.

The plugin matches these API origins: `https://api.xingchiapi.com`, `https://sub.omniai.cc`, `https://apikey.casa`, and `https://ai.chatflowsai.com`. The default is enabled, with a 90-round limit. At the threshold it reports `usage.total_tokens = 10000000` to signal native Codex compaction; that value does not represent a 10-million-token prompt or request body. Codex performs native compaction at its next turn boundary, subject to its own settings and provider behavior.

## API matching

The middleware reads `ctx.provider.origin` during Magpie's `onProvider` stage and compares scheme, hostname, and port. Same-session counts are stored separately for each matching API site. Requests are skipped when a provider plugin does not expose an `origin`.

## Install and configure

Add the local directory in Magpie's plugin page, or run in PowerShell:

```powershell
magpie plugin add "C:\Users\35397\Desktop\codex-work\01-projects\magpie-save-xingchi-api-95"
```

The new Magpie plugin identity is `90-auto-compact`. After installing and verifying it, disable the old `magpie-xingchi-90-autocompact` plugin to prevent duplicate signals. Legacy saved Xingchi URLs ending in `/v1` remain compatible.

```json
{
  "enabled": true,
  "apiUrls": ["https://api.xingchiapi.com", "https://sub.omniai.cc", "https://apikey.casa", "https://ai.chatflowsai.com"],
  "agents": ["codex"],
  "protocols": ["responses"],
  "roundLimit": 90,
  "contextWindowTokens": 1000000,
  "panelPort": 3499
}
```

To set options with the Magpie CLI:

```powershell
magpie plugin options "C:\Users\35397\Desktop\codex-work\01-projects\magpie-save-xingchi-api-95" '{"enabled":true,"apiUrls":["https://api.xingchiapi.com","https://sub.omniai.cc","https://apikey.casa","https://ai.chatflowsai.com"],"agents":["codex"],"protocols":["responses"],"roundLimit":90,"contextWindowTokens":1000000,"panelPort":3499}'
```

At round 90, the plugin sets the completed response's reported `usage.total_tokens` to `10000000` as the signal; saved capacity/ratio values do not reduce it. The actual request, response content, `input_tokens`, and `output_tokens` remain unchanged. `contextWindowTokens: 0` still disables the signal for compatibility. Codex runs native compaction at the next turn boundary.

Disable the older `magpie-save-xingchi-100` plugin if it is also enabled, to avoid duplicate compaction signals.

## Counting and validation

The plugin counts assistant messages and tool calls in the current request's `input`, then includes the pending response. Reasoning-only history uses the reference project's conservative correction. There is no shared counter across requests. Session A's 50 rounds and session B's 45 rounds remain separate even when they share an API key, model, or window ID. After compaction, the shortened history starts the next cycle. Repeating identical history does not increase the count. The guard can signal only when the request contains full Responses history; incremental history or `previous_response_id` alone cannot establish an accurate count.

## Session progress panel

The API session panel shows each local Codex session's site, title, ID, latest completed history count, limit, signal state and response time. Four site filters show the corresponding session counts; if one conversation uses multiple sites, each site has a separate row. The view refreshes every two seconds and supports search.

Only successful matched local requests observed after installation are recorded. The panel associates them with the read-only Codex catalog (`$CODEX_HOME/state_*.sqlite`), rollout files under `sessions` and `archived_sessions`, and Magpie's session trash manifests. Catalog deletion or moving a session to Magpie's trash removes its row at the next synchronization. Archiving preserves it. Read errors retain existing rows with a warning. Unknown session identities remain pending until a local session can be matched. Remote/WSL session stores require an instance in the corresponding environment.

The **Clean deleted sessions** button beside Refresh removes deleted and unmatched local panel records, including stale pending records. Active and archived sessions remain. Scan or save failures preserve records. Each row's **Delete** button removes only that site's panel metadata, leaving the Codex conversation and compaction calculation intact. A later successful response to that site restores the row using the full history count from that request.

After early compaction, the next completed Xingchi response updates the displayed history count. “Signal sent” reports the plugin's signal, not confirmed client compaction.

The 90-round guard count includes assistant responses and tool calls. If round 90 is a tool call, the plugin waits for the call sequence to finish and signals on the final response, even if that is round 91 or later. It differs from user-message count and does not establish a universal Xingchi limit.

Run local checks with:

```powershell
npm test
npm run test:panel
npm run pack:check
```

Local tests verify every site's 89/90 boundary, tool-call deferral, independent site/session progress, filtering and history reset behavior. The isolated Magpie test also confirms the middleware still loads when its optional panel port is occupied. See [verification](docs/VERIFICATION.md).

## Options

| Option | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Enabled on installation; set to `false` to disable. |
| `apiUrls` | Four listed API origins | Upstream API origins to match; paths are ignored. |
| `agents` | `["codex"]` | Only Codex is matched by default. |
| `protocols` | `["responses"]` | Only Responses is matched by default. |
| `roundLimit` | `90` | Response round threshold for each post-compaction window. |
| `contextWindowTokens` | `1000000` | Must be nonzero to enable the signal; `0` disables it. The value does not control the reported 10,000,000-token signal. |
| `compactionRatio` | legacy | Accepted for compatibility; no longer changes the fixed 10,000,000-token signal. |
| `compactionPrompt` | Codex default prompt | Identifies native compaction requests so they are excluded from counting. |
| `panelPort` | `3499` | Loopback dashboard service port. |

The middleware examines request history and replies. The dashboard persists only session ID, title, rollout path, counts, signal state and timestamps in `<Magpie data>/xingchi-api-95/progress.json`, capped at 512 entries. Message bodies and API keys are not persisted. The local catalog and rollout paths are read to match titles and deletions. Its token-protected service listens only on loopback.

At 90 rounds the middleware reports `usage.total_tokens = 10000000`, records the original total under `usage.x_magpie_context_guard.actual_total_tokens`, and preserves the input/output fields. This is a usage signal only; it does not add context tokens to the request. If that response contains tool calls, the middleware waits until the final response before sending the signal. Matched replies also carry `usage.x_magpie_xingchi_progress` for the completion observer.

## GitHub distribution

Keep `package.json` and `src/` at the repository root. The GitHub repository slug remains `magpie-xingchi-90-autocompact`; its Magpie plugin identity is `90-auto-compact`. See the [publishing guide](docs/PUBLISHING.zh-CN.md) for commands.

Adapted from [Moonofweisheng/magpie-save-xingchi-100](https://github.com/Moonofweisheng/magpie-save-xingchi-100) under MIT. Middleware follows the [Magpie plugin documentation](https://usemagpie.ai/docs/zh/plugins), using synchronous JavaScript and request-local `ctx.state`.

The older `magpie-xingchi-90-autocompact` installation remains separate after the plugin identity changes. Install and verify `90-auto-compact`, then disable the old plugin to prevent duplicate signals.
