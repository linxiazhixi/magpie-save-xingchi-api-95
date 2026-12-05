# Changelog

## 0.1.0

- Add API-origin matching for `https://api.xingchiapi.com/v1` instead of model-name matching.
- Trigger Codex Responses native compaction at a configurable round count (95 by default).
- Derive the guard count from the current request's history so separate sessions never share counters.
- Normalize API origins with plain JavaScript compatible with Magpie's middleware runtime.
- Verify streaming and JSON signals against isolated Magpie 0.1.5655 and local upstreams.
- Keep the plugin disabled by default and scope it to Codex Responses.
