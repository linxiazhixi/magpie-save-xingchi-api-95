"""Exercise the installed package against an isolated Magpie and local upstreams."""

import argparse
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--binary", required=True)
    parser.add_argument("--bun", required=True)
    args = parser.parse_args()
    project = Path(__file__).resolve().parents[1]
    root = Path(tempfile.mkdtemp(prefix="magpie-api95-validation-"))
    binary_dir = root / "bin"
    binary_dir.mkdir()
    binary = binary_dir / ("magpie.exe" if os.name == "nt" else "magpie")
    # A portable install beside its real data folder ignores XDG isolation.
    shutil.copy2(args.binary, binary)
    env = os.environ.copy()
    env.update(
        HOME=str(root / "home"),
        USERPROFILE=str(root / "home"),
        APPDATA=str(root / "roaming"),
        LOCALAPPDATA=str(root / "local"),
        XDG_CONFIG_HOME=str(root / "config"),
        XDG_CACHE_HOME=str(root / "cache"),
        XDG_DATA_HOME=str(root / "data"),
        CODEX_HOME=str(root / "home" / ".codex"),
        MAGPIE_BUN=str(Path(args.bun).resolve()),
        MAGPIE_NO_ACCOUNTS="1",
        MAGPIE_PLUGIN_MARKET="off",
    )
    (root / "home").mkdir()
    config = root / "config" / "magpie"
    config.mkdir(parents=True)
    captured = []
    checks = []

    class Upstream(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"data":[{"id":"test-model"}]}')

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            captured.append(body)
            index = len(captured)
            reply = {
                "id": f"resp_{index}",
                "object": "response",
                "status": "completed",
                "model": body["model"],
                "output": [{
                    "id": f"msg_{index}",
                    "type": "message",
                    "role": "assistant",
                    "status": "completed",
                    "content": [{"type": "output_text", "text": "OK", "annotations": []}],
                }],
                "usage": {"input_tokens": 10, "output_tokens": 2, "total_tokens": 12},
            }
            self.send_response(200)
            if body.get("stream"):
                self.send_header("Content-Type", "text/event-stream")
                self.end_headers()
                event = {"type": "response.completed", "response": reply}
                self.wfile.write(
                    ("event: response.completed\ndata: " + json.dumps(event) + "\n\n").encode()
                )
            else:
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps(reply).encode())

    upstream = ThreadingHTTPServer(("127.0.0.1", 0), Upstream)
    threading.Thread(target=upstream.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{upstream.server_port}"
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        gateway_port = probe.getsockname()[1]
    env["MAGPIE_ADDR"] = f"127.0.0.1:{gateway_port}"
    gateway_url = f"http://127.0.0.1:{gateway_port}"
    http = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def cli(*words):
        result = subprocess.run(
            [str(binary), *words], cwd=root, env=env,
            capture_output=True, text=True, encoding="utf8", timeout=40,
        )
        if result.returncode:
            raise RuntimeError(result.stdout + result.stderr)
        return result.stdout

    report = {"root": str(root), "checks": checks, "upstream": "local mock only"}
    gateway = None
    log = (root / "host.log").open("w", encoding="utf8")
    try:
        data = cli("data")
        assert str(config).lower() in data.lower(), data
        report["magpieVersion"] = cli("--version").strip()
        npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
        packed = subprocess.run(
            [npm, "pack", "--ignore-scripts", "--json", "--pack-destination", str(root)],
            cwd=project, capture_output=True, text=True, encoding="utf8", timeout=40,
        )
        assert packed.returncode == 0, packed.stderr
        archive = root / json.loads(packed.stdout)[0]["filename"]
        import tarfile
        with tarfile.open(archive) as tar:
            tar.extractall(root, filter="data")
        installed = str(root / "package")
        cli("plugin", "add", installed)
        loaded = json.loads(cli("plugin", "list", "--json"))
        assert loaded["middleware"][installed]["failures"] == 0, loaded
        assert loaded["middleware"][installed]["hooks"] == ["onProvider", "onEvent", "onResponse"]
        options = {
            "enabled": True, "apiUrl": origin + "/v1", "roundLimit": 95,
            "contextWindowTokens": 1000, "compactionRatio": 0.9,
        }
        cli("plugin", "options", installed, json.dumps(options))
        (config / "providers.json").write_text(json.dumps({
            "noAutoGroups": True,
            "providers": [
                {"id": "primary", "name": "Mock matched", "key": "test-only",
                 "responses": origin + "/v1", "baseAPI": "responses", "models": ["test-model"]},
                # localhost and 127.0.0.1 share a server but have different origins.
                {"id": "other", "name": "Mock unrelated", "key": "test-only",
                 "responses": origin.replace("127.0.0.1", "localhost") + "/v1",
                 "baseAPI": "responses", "models": ["test-model"]},
            ],
        }), encoding="utf8")
        (config / "settings.json").write_text(
            json.dumps({"proxy": "direct", "stats": False}), encoding="utf8"
        )
        gateway = subprocess.Popen(
            [str(binary), "serve"], cwd=root, env=env,
            stdin=subprocess.DEVNULL, stdout=log, stderr=log,
        )
        for _ in range(100):
            if gateway.poll() is not None:
                raise RuntimeError((root / "host.log").read_text(encoding="utf8"))
            try:
                with http.open(gateway_url, timeout=0.5):
                    break
            except (OSError, urllib.error.URLError):
                time.sleep(0.1)
        else:
            raise RuntimeError("Isolated gateway did not start")

        def send(name, rounds, session, stream=False, model="primary/test-model",
                 compact=False, expected=12):
            history = []
            for i in range(rounds - 1):
                history.extend([
                    {"role": "user", "content": f"Question {i}"},
                    {"role": "assistant", "content": f"Answer {i}"},
                ])
            history.append({
                "role": "user",
                "content": "You are performing a CONTEXT CHECKPOINT COMPACTION." if compact else "Continue",
            })
            body = {
                "model": model, "stream": stream, "input": history,
                "prompt_cache_key": session,
                "client_metadata": {"x-codex-window-id": "same-window", "thread_id": session},
            }
            request = urllib.request.Request(
                gateway_url + "/v1/responses",
                data=json.dumps(body).encode(),
                headers={
                    "Content-Type": "application/json",
                    "Authorization": "Bearer magpie-codex",
                    "User-Agent": "codex_cli_rs/api95-validation",
                },
            )
            before = len(captured)
            with http.open(request, timeout=20) as response:
                raw = response.read().decode()
            if stream:
                events = [json.loads(line[6:]) for line in raw.splitlines() if line.startswith("data: {")]
                reply = next(e["response"] for e in events if e.get("type") == "response.completed")
            else:
                reply = json.loads(raw)
            assert reply["usage"]["total_tokens"] == expected, (name, reply)
            assert reply["usage"]["input_tokens"] == 10, name
            assert reply["usage"]["output_tokens"] == 2, name
            assert len(captured) == before + 1, (name, "unexpected upstream attempts")
            assert captured[-1]["input"] == history, (name, "history was modified")
            assert captured[-1].get("client_metadata", {}).get("x-codex-window-id") == "same-window"
            checks.append({"name": name, "rounds": rounds, "totalTokens": expected})

        send("Session A at 50", 50, "A")
        send("Session B at 45", 45, "B")
        send("Session A at 94", 94, "A")
        send("Session A at 95 streaming", 95, "A", stream=True, expected=901)
        send("Session B remains at 45", 45, "B")
        send("Native compact excluded", 96, "A", compact=True)
        send("First request after compact", 1, "A")
        send("Second cycle at 94", 94, "A")
        send("Second cycle at 95 JSON", 95, "A", expected=901)
        send("Second recovery", 1, "A")
        send("Unrelated API at 95", 95, "C", model="other/test-model")
        report["windowMetadataForwardedToMock"] = True
        report["success"] = True
    except Exception as error:
        report["success"] = False
        report["error"] = repr(error)
        raise
    finally:
        if gateway and gateway.poll() is None:
            gateway.terminate()
            try:
                gateway.wait(timeout=5)
            except subprocess.TimeoutExpired:
                gateway.kill()
                gateway.wait(timeout=5)
        upstream.shutdown()
        upstream.server_close()
        log.close()
        evidence = project / "evidence"
        evidence.mkdir(exist_ok=True)
        (evidence / "isolated-host-report.json").write_text(
            json.dumps(report, indent=2), encoding="utf8"
        )
        shutil.copy2(root / "host.log", evidence / "isolated-host.log")
        print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
