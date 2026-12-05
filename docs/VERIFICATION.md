# Verification

Date: 2026-12-06, Asia/Shanghai.

The package was loaded by an isolated Windows Magpie `0.1.5655` instance. An executable copy, temporary HOME/XDG directories and loopback upstreams kept validation separate from the user's active installation.

## Checks

- Node syntax checks and 9 regression tests.
- Installation of the npm-packed source into the isolated Magpie instance.
- Two independent request histories at 50 and 45 rounds.
- No signal at 94 history rounds and a signal at 95.
- Streaming and JSON completion usage signals.
- Native compaction prompt excluded.
- Two subsequent shortened-history windows return to a low count.
- A different API origin remains unaffected at 95 history rounds.
- Upstream input text preserved.

The isolated host initially exposed a runtime mismatch: its middleware runtime had no global `URL` constructor, although Node tests passed. Origin normalization now uses plain JavaScript compatible with the tested host. No Node API or process-global counter is used in the middleware.

The mock upstream received `client_metadata["x-codex-window-id"]` in this direct Responses route. This demonstrates that a server can read the field when it is forwarded, but does not establish whether Xingchi uses it for counting.

## Reproduce

Python 3.12+ and npm are needed by the verification script.

```powershell
python scripts/verify-magpie.py --binary "D:\magpie\magpie.exe" --bun "C:\Users\35397\.bun\bin\bun.exe"
```

Reports are written under ignored `evidence/`. The script substitutes a local API origin for the real Xingchi origin. It performs requests with synthetic histories, rather than 190 live provider calls.

## Limits

The tests verify the Magpie middleware's client-visible signal, not the full Codex automatic-compaction lifecycle. No live Xingchi account limit or two real Codex compactions were validated.

The guard counts assistant/tool history plus the current response. Parallel calls and reasoning-only entries can make this more conservative than actual HTTP request count. Full history is required. It cannot recover server-side history represented only by `previous_response_id`.

Matching uses scheme, hostname and port from `ctx.provider.origin`. The API path is not exposed by this field. All paths under the same origin share the match.

The reference project's local persistent counter distinguishes windows using agent/protocol/model/thread/window information. That does not establish how Xingchi's server counts rounds. Only the provider can confirm its server implementation.
