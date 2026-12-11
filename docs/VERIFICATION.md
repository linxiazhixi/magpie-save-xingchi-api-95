# Verification

Date: 2026-12-11, Asia/Shanghai.

The package was loaded by an isolated Windows Magpie `0.1.6133` instance. An executable copy, temporary HOME/XDG directories and loopback upstreams kept validation separate from the user's active installation.

## Checks

- Node syntax checks and 16 middleware/panel regression tests.
- Five Bun tests covering identity filtering, out-of-order responses,
  early compaction, persistence, catalog deletion, file deletion, archive,
  trash, read failures, and guard startup when the dashboard port is occupied.
- Installation of the npm-packed source into the isolated Magpie instance.
- Two independent request histories at 50 and 45 rounds.
- No signal at 89 history rounds and a signal at 90.
- A tool-call response at round 90 is allowed to finish; the signal is sent on the final response at round 91.
- Streaming and JSON completion usage signals.
- Native compaction prompt excluded.
- Two subsequent shortened-history windows return to a low count.
- A different API origin remains unaffected at 90 history rounds.
- Upstream input text preserved.
- Actual Magpie Bun completion callbacks populate the per-session panel.
- Codex catalog deletion removes a row even when an orphan rollout exists.
- A Magpie trash manifest removes the corresponding row.
- Token-free API reads and unrelated website origins are rejected.

The isolated host initially exposed a runtime mismatch: its middleware runtime had no global `URL` constructor, although Node tests passed. Origin normalization now uses plain JavaScript compatible with the tested host. No Node API or process-global counter is used in the middleware.

The mock upstream received `client_metadata["x-codex-window-id"]` in this direct Responses route. This demonstrates that a server can read the field when it is forwarded, but does not establish whether a provider uses it for counting.

## Reproduce

Python 3.12+ and npm are needed by the verification script.

```powershell
python scripts/verify-magpie.py --binary "D:\magpie\magpie.exe" --bun "C:\Users\35397\.bun\bin\bun.exe"
```

Reports are written under ignored `evidence/`. The script substitutes four local API origins for the providers. It performs requests with synthetic histories, rather than live provider calls.

Version 0.1.1 was also checked using only an API-origin override. Enablement,
the then-current round limit, the 1,000,000-token capacity preset and the
the client-visible token signal came from the package defaults. Explicit saved options
still override them.

Version 0.2.0 extends the host script to 14 checks and adds the local panel
service. Browser checks cover desktop and 420px layouts, title search, sandboxed
`allow-scripts` iframes, and automatic disappearance after deleting a fixture
catalog row. Preview screenshots under `evidence/` use synthetic session data.
The source catalog is opened read-only. Neither a locked catalog nor an I/O
failure is interpreted as a successful empty listing. The panel lists only
requests it observed after this version was installed.

Version 0.2.1 added four entry-script regression tests.
The previous browser test entered the dashboard directly and missed the
desktop WebView2 bootstrap origin. The corrected bootstrap was exercised
from `http://wails.localhost` with the bridge's desktop response. It reached
the loopback dashboard and rendered an existing local session. The Bun tests
and 14 isolated-host checks also passed.

Version 0.2.2 was validated with Magpie `0.1.5959` and Bun `1.4.5`. The package
passed 16 Node tests, five Bun tests and all 14 isolated-host checks. An occupied
dashboard port logged a warning but did not prevent the guard middleware from
loading and signaling at 90 rounds.

Version 0.2.4 adds three Node dashboard recovery tests (19 total) and a Bun
host-overlap test (six total). The host test occupies a loopback port, releases
it, verifies automatic binding, then replaces the host and verifies that the
previous token is rejected. The page test verifies credential renewal and
resumed reads while ordinary forbidden responses remain forbidden.

Version 0.2.5 adds cleanup beside Refresh and panel-only row deletion. Tests
exercise the actual inline button handlers, authenticated mutations, cleanup
of pending records, retention of active and archived sessions, failure without
data loss, and restoration of a removed session at its current history count.

Version 0.3.0 adds the four-site matcher, per-site/session progress and
site filters. Node tests passed 24 cases; Bun panel tests passed 10. The
isolated Magpie `0.1.6133` run passed 30 checks, including 89/90 boundaries,
tool-call deferral for all sites, same-conversation site separation, row
restoration and unmatched-record cleanup.

Version 0.3.1 fixes the reported compaction signal at 10,000,000 for every
matched site, including when legacy saved options still contain a 1,000,000
context preset and old ratio. Tests verify real input/output usage remains
unchanged and totals already above the signal are preserved. Updated defaults
and examples no longer advertise a ratio-derived signal.

## Limits

The isolated tests verify the Magpie middleware's client-visible signal and the host's
tolerance of an occupied panel port. They do not run a live Codex conversation
through its native auto-compaction lifecycle, so a real client compaction remains
to be observed after updating the installed plugin.

The guard counts assistant/tool history plus the current response. Parallel calls and reasoning-only entries can make this more conservative than actual HTTP request count. Full history is required. It cannot recover server-side history represented only by `previous_response_id`.

Matching uses scheme, hostname and port from `ctx.provider.origin`. The API path is not exposed by this field. All paths under the same origin share the match.

The reference project's local persistent counter distinguishes windows using agent/protocol/model/thread/window information. That does not establish how Xingchi's server counts rounds. Only the provider can confirm its server implementation.
