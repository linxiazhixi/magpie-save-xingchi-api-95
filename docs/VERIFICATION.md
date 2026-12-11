# 90-auto-compact verification

Date: 2026-12-11, Asia/Shanghai.

Validation uses an isolated Windows Magpie instance, temporary HOME/XDG directories and four loopback upstreams. It does not use a provider account or modify the active Magpie installation.

## Local checks

```powershell
npm run check
npm run test:panel
npm run pack:check
```

The 25 Node tests cover the four API origins, default configuration, 89/90 boundaries, compaction-request exclusion, deferred signals during tool calls, history reset behavior, dashboard token renewal, site filters and row actions. The signal is fixed at `10000000`, including with legacy saved options. Actual input/output usage remains unchanged and totals already above the signal are preserved.

The 10 Bun tests cover progress collection, independent site/session records, persistence, out-of-order responses, catalog and rollout deletion, archive/trash handling, read failures, cleanup, panel-only removal, restoration and dashboard port recovery.

## Isolated Magpie checks

Python 3.12+, npm, Magpie and Bun are needed. Set `MAGPIE_BINARY` and `MAGPIE_BUN` to the corresponding executables in the test environment, then run:

```powershell
python scripts/verify-magpie.py --binary "$env:MAGPIE_BINARY" --bun "$env:MAGPIE_BUN"
```

The Magpie `0.1.6133` run passes 30 checks. The script packs and installs the plugin in a temporary environment and substitutes four local API origins for the production providers. It verifies:

- No signal at 89 history rounds; `usage.total_tokens = 10000000` at 90.
- JSON and streaming responses, native compaction exclusion and shortened-history recovery.
- Tool calls defer the signal until the final response.
- Four site rows can coexist for the same Codex conversation.
- Removing one site's panel row preserves the other sites and a later successful response restores it with its current history count.
- Cleanup removes an unmatched record while preserving matched conversations.
- Catalog deletion and Magpie trash remove panel records.
- API authentication and unrelated-origin rejection.

Reports are written under ignored `evidence/`. They contain local test information and are not included in the published package.

## Limits

These tests verify the middleware's client-visible signal. They do not execute a live Codex conversation through native auto-compaction, so they do not prove a real client's full compaction lifecycle.

The guard counts assistant/tool history plus the current response. This is not a persistent HTTP request-attempt counter. Full history is required; server-side history represented only by `previous_response_id` cannot be recovered. The dashboard stores the latest observed history count separately for each site/session pair.

Matching uses scheme, hostname and port from `ctx.provider.origin`. The API path is not available in that field. Providers that do not expose an origin cannot be matched reliably.
