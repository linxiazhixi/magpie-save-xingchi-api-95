# Magpie magpie-xingchi-90-autocompact

Signal native Codex compaction every 90 assistant/tool response rounds in each context window when Magpie's selected upstream API matches `https://api.xingchiapi.com/v1`. Compaction requests are excluded from the count. After compaction, the new context window starts a fresh cycle, so the next 90 rounds trigger another signal.

The plugin matches the upstream API origin. The default is enabled, with a 90-round limit, a 1,000,000-token capacity preset and a 950,001-token compaction signal. The signal must exceed Codex's effective `model_auto_compact_token_limit`; the active Codex config during this update sets it to 700,000. Codex performs native compaction at its next turn boundary, subject to its own settings and provider behavior.

## API matching

The middleware reads `ctx.provider.origin` during Magpie's `onProvider` stage and compares scheme, hostname, and port. The configured `/v1` path is omitted because this hook exposes an origin without the API path. Other API paths on the same host also match; a different host or port does not. Requests are skipped when a provider plugin does not expose an `origin`.

## Install and configure

Add the local directory in Magpie's plugin page, or run in PowerShell:

```powershell
magpie plugin add "C:\Users\35397\Desktop\codex-work\01-projects\magpie-save-xingchi-api-95"
```

Installation uses the defaults when no saved options override them. To apply these values to an existing installation, update the plugin and save these options in **Plugins → Installed → magpie-xingchi-90-autocompact → Options**:

```json
{
  "enabled": true,
  "apiUrl": "https://api.xingchiapi.com/v1",
  "agents": ["codex"],
  "protocols": ["responses"],
  "roundLimit": 90,
  "contextWindowTokens": 1000000,
  "compactionRatio": 0.95
}
```

To set options with the Magpie CLI:

```powershell
magpie plugin options "C:\Users\35397\Desktop\codex-work\01-projects\magpie-save-xingchi-api-95" '{"enabled":true,"apiUrl":"https://api.xingchiapi.com/v1","agents":["codex"],"protocols":["responses"],"roundLimit":90,"contextWindowTokens":1000000,"compactionRatio":0.95}'
```

Ensure `floor(contextWindowTokens × compactionRatio) + 1` is above Codex's effective auto-compaction threshold. The example `1000000` and `0.95` produce `950001`, above the active Codex threshold of `700000`. The plugin changes the completion's reported `usage.total_tokens` to send the signal; it does not rewrite the upstream request or generated response. Codex runs native compaction at the next turn boundary.

Disable the older `magpie-save-xingchi-100` plugin if it is also enabled, to avoid duplicate compaction signals.

## Counting and validation

The plugin counts assistant messages and tool calls in the current request's `input`, then includes the pending response. Reasoning-only history uses the reference project's conservative correction. There is no shared counter across requests. Session A's 50 rounds and session B's 45 rounds remain separate even when they share an API key, model, or window ID. After compaction, the shortened history starts the next cycle. Repeating identical history does not increase the count. The guard can signal only when the request contains full Responses history; incremental history or `previous_response_id` alone cannot establish an accurate count.

## Session progress panel

Version 0.2.0 adds a sidebar page and a **Settings → Plugins** panel. Each row shows a local Codex session's title, ID, latest completed Xingchi history count, limit, signal state and response time. The view refreshes every two seconds and supports search.

Only successful matched local requests observed after installation are recorded. The panel associates them with the read-only Codex catalog (`$CODEX_HOME/state_*.sqlite`), rollout files under `sessions` and `archived_sessions`, and Magpie's session trash manifests. Catalog deletion or moving a session to Magpie's trash removes its row at the next synchronization. Archiving preserves it. Read errors retain existing rows with a warning. Unknown session identities remain pending until a local session can be matched. Remote/WSL session stores require an instance in the corresponding environment.

The **Clean deleted sessions** button beside Refresh removes deleted and unmatched local panel records, including stale pending records. Active and archived sessions remain. Scan or save failures preserve records. Each row's **Delete** button removes only panel metadata, leaving the Codex conversation and compaction calculation intact. A later successful Xingchi response restores the row using the full history count from that request; after compaction it reflects the shortened history.

After early compaction, the next completed Xingchi response updates the displayed history count. “Signal sent” reports the plugin's signal, not confirmed client compaction.

The 90-round guard count includes assistant responses and tool calls. If round 90 is a tool call, the plugin waits for the call sequence to finish and signals on the final response, even if that is round 91 or later. It differs from user-message count and does not establish a universal Xingchi limit.

Run local checks with:

```powershell
npm test
npm run test:panel
npm run pack:check
```

Local tests verify the 89/90 boundary, tool-call deferral, streaming/JSON signals and history reset behavior. The isolated Magpie test also confirms the middleware still loads when its optional panel port is occupied. See [verification](docs/VERIFICATION.md).

## Options

| Option | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Enabled on installation; set to `false` to disable. |
| `apiUrl` | `https://api.xingchiapi.com/v1` | Upstream API origin to match; path is ignored. |
| `agents` | `["codex"]` | Only Codex is matched by default. |
| `protocols` | `["responses"]` | Only Responses is matched by default. |
| `roundLimit` | `90` | Response round threshold for each post-compaction window. |
| `contextWindowTokens` | `1000000` | Capacity preset used to calculate the client signal. |
| `compactionRatio` | `0.95` | Ratio used to create the client-side compaction signal. |
| `compactionPrompt` | Codex default prompt | Identifies native compaction requests so they are excluded from counting. |
| `panelPort` | `3499` | Loopback dashboard service port. |

The middleware examines request history and replies. The dashboard persists only session ID, title, rollout path, counts, signal state and timestamps in `<Magpie data>/xingchi-api-95/progress.json`, capped at 512 entries. Message bodies and API keys are not persisted. The local catalog and rollout paths are read to match titles and deletions. Its token-protected service listens only on loopback.

At 90 rounds the middleware raises client-visible `usage.total_tokens` to 950001 by default, records the original under `usage.x_magpie_context_guard.actual_total_tokens`, and preserves the input/output fields. If that response contains tool calls, the middleware waits until the final response before sending the signal. Matched replies also carry `usage.x_magpie_xingchi_progress` for the completion observer.

## GitHub distribution

Keep `package.json` and `src/` at the repository root, then install the published repository with `magpie plugin add github:OWNER/magpie-xingchi-90-autocompact`. See the [publishing guide](docs/PUBLISHING.zh-CN.md) for commands.

Adapted from [Moonofweisheng/magpie-save-xingchi-100](https://github.com/Moonofweisheng/magpie-save-xingchi-100) under MIT. Middleware follows the [Magpie plugin documentation](https://usemagpie.ai/docs/zh/plugins), using synchronous JavaScript and request-local `ctx.state`.

When upgrading from 0.1.0, previously saved explicit options still apply. Clear old overrides with `magpie plugin options github:linxiazhixi/magpie-xingchi-90-autocompact off` to use the new defaults, or save the updated options above.
