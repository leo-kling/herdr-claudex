"""A private home with Director's commands, a loopback registry, fake npx and uvx, and scripted agents."""
import json
import os
import re
import signal
import subprocess
import sys
import time
from pathlib import Path

from registry import Registry
from terminal import Terminal

HERE = Path(__file__).resolve().parent
# DIRECTOR_BATTLE_BIN points the same tests at another checkout.
BIN = Path(os.environ.get("DIRECTOR_BATTLE_BIN") or HERE.parents[1] / "mods/director/bin")
FAKE = HERE / "fake_agent.py"

RUNNER = """#!{python}
# Stands in for npx and uvx: runs the scripted agent of the exact package asked for.
import json, os, sys
folder = {folder!r}
words = [w for w in sys.argv[1:] if not w.startswith("-") or w == "--"]
with open(folder + "/runs.log", "a") as log:
    log.write(json.dumps([os.path.basename(sys.argv[0]), *sys.argv[1:]]) + "\\n")
for at, word in enumerate(sys.argv[1:], 1):
    word = word.split("--package=")[-1]
    path = folder + "/" + word.replace("/", "_") + ".json"
    if os.path.exists(path):
        os.execv({python!r}, [{python!r}, {fake!r}, path, *sys.argv[at + 1:]])
sys.exit("npm error 404 Not Found: " + " ".join(sys.argv[1:]))
"""


class World:
    def __init__(self, tmp):
        self.tmp = tmp.resolve()
        self.home, self.project, self.path = self.tmp / "home", self.tmp / "acme-shop", self.tmp / "bin"
        self.packages, self.data = self.tmp / "packages", self.home / "data/director"
        for folder in (self.home, self.project, self.path, self.packages):
            folder.mkdir()
        self.registry, self.terminals = Registry(self.tmp), []
        self.env = {"HOME": str(self.home), "HERDR_APP_HOME": str(self.home), "LANG": "en_US.UTF-8", "TERM": "xterm-256color",
                    "PATH": f"{self.path}:{Path(sys.executable).parent}:/usr/bin:/bin", "SSL_CERT_FILE": str(self.registry.cert),
                    "DIRECTOR_ACP_REGISTRY": self.registry.url, "TMPDIR": str(self.tmp), "PYTHONDONTWRITEBYTECODE": "1"}
        for name in ("npx", "uvx"):
            self.program(name, RUNNER.format(python=sys.executable, folder=str(self.packages), fake=str(FAKE)))

    def program(self, name, text, folder=None):
        path = (folder or self.path) / name
        path.write_text(text)
        path.chmod(0o755)
        return path

    # Agents
    def script(self, name, **script):
        """Write a script. Its log is what the agent saw."""
        path = self.tmp / f"{name}.json"
        path.write_text(json.dumps({"log": str(self.tmp / f"{name}.log"), **script}))
        return path

    def log(self, name):
        path = self.tmp / f"{name}.log"
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def received(self, name, method=None):
        found = [entry["in"] for entry in self.log(name) if "in" in entry]
        return [message for message in found if message.get("method") == method] if method else found

    def prompts(self, name):
        return ["".join(block.get("text", "") for block in message["params"]["prompt"])
                for message in self.received(name, "session/prompt")]

    def pids(self, name):
        return [entry.get("child") or entry["pid"] for entry in self.log(name) if entry.get("event") in ("start", "child")]

    def package(self, spec, **script):
        """What npx or uvx runs for that exact package. Logs as `name@version` with / as _."""
        name = spec.replace("/", "_")
        (self.packages / f"{name}.json").write_text(json.dumps({"log": str(self.tmp / f"{name}.log"), **script}))
        return name

    def runs(self):
        path = self.packages / "runs.log"
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def custom(self, name="Fake", **script):
        """An added custom agent playing that script. Returns its id."""
        path = self.script(name.lower(), **script)
        added = self.agents("add", "--custom", name, "--", sys.executable, FAKE, path)
        return next((row["id"] for row in [added, *added.get("added", [])] if row.get("id")), name.lower())

    # Commands
    def raw(self, tool, *args, timeout=60, env=None, cwd=None):
        return subprocess.run([sys.executable, str(BIN / tool), *map(str, args)], cwd=cwd or self.project, timeout=timeout,
                              env={**self.env, **(env or {})}, capture_output=True, text=True, stdin=subprocess.DEVNULL)

    def agents(self, *args, code=0, **more):
        words = list(map(str, args))
        at = words.index("--") if "--" in words else len(words)
        result = self.raw("director-agents", *words[:at], "--json", *words[at:], **more)
        assert "Traceback" not in result.stderr, result.stderr
        assert result.returncode == code, f"exit {result.returncode}: {result.stderr or result.stdout}"
        return json.loads(result.stdout) if code == 0 and result.stdout.strip() else result.stderr

    def added(self, ident):
        return next(row for row in self.agents("list")["added"] if row["id"] == ident)

    def fetch(self):
        """Read the registry now, as when the user opens the agent list."""
        return self.agents("list", "--refresh")

    def acp(self, ident, *args, env=None, **terminal):
        shown = Terminal([sys.executable, str(BIN / "director-acp"), "run", ident, *args],
                         {**self.env, "HC_TERMINAL_ID": f"t{len(self.terminals) + 1}", **(env or {})}, self.project, **terminal)
        self.terminals.append(shown)
        return shown

    def close(self):
        for shown in self.terminals:
            shown.close()
        self.registry.close()
        left = []
        for path in self.tmp.glob("*.log"):
            for line in path.read_text(errors="replace").splitlines():
                entry = json.loads(line) if line.startswith("{") else {}
                pid = entry.get("child") or entry.get("pid") if entry.get("event") in ("start", "child") else None
                if pid and alive(pid) and "fake_agent.py" in command(pid) + command(entry["pid"]) or pid and alive(pid) and "SIG_IGN" in command(pid):
                    left.append(pid)
                    os.kill(pid, signal.SIGKILL)
        return left


def alive(pid):
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    return not re.match(r"Z", subprocess.run(["ps", "-o", "stat=", "-p", str(pid)], capture_output=True, text=True).stdout.strip() or "Z")


def command(pid):
    return subprocess.run(["ps", "-o", "command=", "-p", str(pid)], capture_output=True, text=True).stdout


def ended(pids, timeout=10):
    """Those of pids still alive after that time."""
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        left = [pid for pid in pids if alive(pid)]
        if not left:
            return []
        time.sleep(.1)
    return left
