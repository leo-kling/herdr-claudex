#!/usr/bin/env python3
"""The same day of work on a native stand-in and on an ACP agent, side by side, on a private herdr-core without a window.

    parity.py [FOLDER]    prints one line per step, and the differences. Exit 1 when they differ.

DIRECTOR_BATTLE_BIN=DIR uses another checkout's commands. Needs hc. The user's own core is never contacted.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from world import BIN, FAKE, HERE

QUESTION = {"ask": "session/request_permission", "params": {"toolCall": {"toolCallId": "t", "title": "Run the migration?"}, "options": [
    {"optionId": "yes", "name": "Yes, once", "kind": "allow_once"}, {"optionId": "no", "name": "No", "kind": "reject_once"}]}}


class Core:
    """A herdr-core of our own: another session, home and socket folder."""

    def __init__(self, folder, **env):
        self.folder = folder
        for name in ("home", "run", "bin"):
            (folder / name).mkdir(parents=True, exist_ok=True)
        # Terminals get this PATH too. No real agent, npx or uvx is on it.
        (folder / "bin/hc").symlink_to(shutil.which("hc"))
        self.env = {"HOME": str(folder / "home"), "HC_SESSION": f"axp-{os.getpid()}", "XDG_RUNTIME_DIR": str(folder / "run"),
                    "PATH": f"{folder}/bin:{Path(sys.executable).parent}:/usr/bin:/bin", "LANG": "en_US.UTF-8", "USER": "test",
                    "SHELL": "/bin/sh", "PYTHONDONTWRITEBYTECODE": "1", "GIT_CONFIG_GLOBAL": "/dev/null", **env}
        for name in ("claude", "codex", "agy", "npx", "uvx"):
            found = shutil.which(name, path=self.env["PATH"])
            assert found is None or found.startswith(str(folder)), f"the real {found} would run"
        self.hc("server", "start")

    def hc(self, *args):
        return subprocess.run(["hc", *args], env=self.env, capture_output=True, text=True, timeout=60, cwd=self.folder)

    def close(self):
        for row in json.loads(self.hc("ls", "--json").stdout or "{}").get("terminals", []):
            self.hc("kill", row["address"])
        self.hc("server", "stop")


class Side:
    def __init__(self, core, name):
        self.core, self.name, self.steps = core, name, []
        self.folder = core.folder / name
        self.app, self.root = self.folder / "app", self.folder / "acme-shop"
        self.data = self.app / "data/director"
        self.data.mkdir(parents=True)
        self.root.mkdir()
        self.bin = self.folder / "bin"
        self.bin.mkdir()
        self.log = self.folder / "agent.log"
        self.env = {**core.env, "HERDR_APP_HOME": str(self.app), "DIRECTOR_ACP_REGISTRY": "http://127.0.0.1:9/none.json",
                    "PATH": f"{self.bin}:{BIN}:{core.env['PATH']}"}
        git = ["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-C", str(self.root)]
        for args in (["init", "-qb", "main"], ["commit", "-qm", "start", "--allow-empty"]):
            subprocess.run([*git, *args], check=True, env=self.env, capture_output=True)
        for slug in ("orders", "search", "crash", "short"):
            subprocess.run([*git, "worktree", "add", "-qb", f"director/{slug}", f".director/worktrees/{slug}"], check=True, env=self.env,
                           capture_output=True)
        self.engine = "agy" if name == "native" else "acp:fake"
        # The core has its own PATH, from the login shell: only absolute paths keep the real programs out.
        for program in ("claude", "codex", "agy"):
            (self.bin / program).write_text("#!/bin/sh\nexit 0\n")
            (self.bin / program).chmod(0o755)
        (self.data / "config.json").write_text(json.dumps({program: str(self.bin / program) for program in ("claude", "codex", "agy")}))

    def play(self, *turns):
        path = self.folder / "script.json"
        path.write_text(json.dumps({"log": str(self.log), "turns": turns}))
        if self.name == "native":
            program = self.bin / "agy"
            program.write_text(f"#!/bin/sh\ncase $1 in models|usage|--version|--help) echo 'agy 1.6.4'; exit 0;; esac\n"
                               f"exec '{sys.executable}' '{HERE}/native_agent.py' '{path}' \"$@\"\n")
            program.chmod(0o755)
        elif not (self.data / "acp/agents.json").exists():
            self.tool("director-agents", "add", "--custom", "Fake", "--", sys.executable, FAKE, path)

    def settings(self, **dev):
        (self.data / "state.json").write_text(json.dumps({"projects": {str(self.root): {"dev": {
            "engine": self.engine, "engines": [self.engine], **dev}}}}))

    def tool(self, tool, *args, cwd=None):
        return subprocess.run([sys.executable, str(BIN / tool), *map(str, args)], env=self.env, cwd=cwd or self.root, capture_output=True,
                              text=True, timeout=200, stdin=subprocess.DEVNULL)

    def clean(self, text):
        """The text without what must differ: paths, addresses, times and the engine's own name."""
        for found, word in ((str(self.folder), "<side>"), (str(BIN), "<bin>"), (self.engine, "<engine>"), ("Antigravity", "<Engine>"),
                            ("Fake", "<Engine>")):
            text = text.replace(found, word)
        # Two agents never draw the same screen: compare what is said around it.
        text = re.sub(r"((?:Its screen|without writing [^\n]*):\n).*?(?=\nAnswer with|\nprevious report|\Z)", r"\1<screen>", text, flags=re.S)
        text = re.sub(r"\bt\d[0-9a-z]*\b", "<t>", text)
        return re.sub(r"\b[0-9a-f]{12,64}\b", "<hash>", re.sub(r"\d+(\.\d+)? ?s\b", "<s>", text))

    def step(self, name, tool, *args, cwd=None, show=True):
        start = time.monotonic()
        result = self.tool(tool, *args, cwd=cwd)
        text = self.clean(result.stdout) + ("\n[stderr] " + self.clean(result.stderr) if result.stderr.strip() else "")
        self.steps.append((name, result.returncode, text.strip() if show else "", time.monotonic() - start))
        return result

    def fact(self, name, value):
        self.steps.append((name, 0, self.clean(value if isinstance(value, str) else json.dumps(value, sort_keys=True, indent=1)), 0))

    def heard(self):
        entries = [json.loads(line) for line in self.log.read_text().splitlines()] if self.log.exists() else []
        return entries, [entry["in"]["params"]["prompt"][0]["text"] for entry in entries
                         if entry.get("in", {}).get("method") == "session/prompt"]

    def labels(self, slug):
        info = json.loads(self.core.hc("get", f"dr-{slug}", "--json").stdout or "{}")
        labels = info.get("labels", {})
        return {key: value if key not in ("director.instance", "director.launch", "director.wrapper") else "<set>" for key, value in labels.items()}


def scenario(side):
    dev, ticket = "director-dev", "director-ticket"
    runs = side.root / ".director/runs/orders"
    runs.mkdir(parents=True)
    tree = side.root / ".director/worktrees/orders"
    brief = runs / "brief.md"
    brief.write_text("# Sort the orders\n\nSort them by date.\n")
    report, log = runs / "report.json", runs / "log.txt"
    write = {"write": str(report), "text": "{}"}
    side.play([{"say": "Reading the brief"}, {"sleep": 1}, write, {"say": "Sorted."}],
              [{"say": "One question"}, QUESTION, write, {"say": "Migrated."}],
              [QUESTION, write],
              [{"run": [sys.executable, str(BIN / "director-dev"), "inbox", "--mine"]},
               {"run": [sys.executable, str(BIN / "director-dev"), "inbox", "--mine", "--done", "1"]}, write],
              [{"say": "I forgot the report"}],
              [{"say": "Slow"}, {"sleep": 8}, write],
              [{"say": "Paused work"}],
              [write])
    side.settings(agents={side.engine: {"mode": "safe"}})
    step = side.step
    rows = {row["key"]: row for row in json.loads(step("engines", dev, "engines", "--json", show=False).stdout or "[]")}
    row = rows.get(side.engine, {})
    side.fact("engine row", {key: row.get(key) for key in ("installed", "allowed", "default")})
    step("ls, empty", dev, "ls")
    step("add a teammate", "director-team", "add", "Mia", "--role", "Backend", "--instructions", "Keep it short.", show=False)
    step("add a ticket", ticket, "add", "Sort the orders", "--dev", "orders", "--member", "mia", "--status", "doing", show=False)
    step("dry run", dev, "start", "orders", "--cwd", tree, "--dry-run", show=False)
    step("start", dev, "start", "orders", "--cwd", tree, "--task", "Sort the orders")
    if not any(entry.get("event") == "start" for entry in side.heard()[0]):
        raise RuntimeError("the scripted agent is not what started: " + side.steps[-1][2])
    step("ls", dev, "ls")
    side.fact("labels", side.labels("orders"))
    step("first brief", dev, "ask", "orders", "--file", brief, "--expect", report, "--log", log, "--timeout", "60")
    side.fact("log has the answer", "Sorted." in log.read_text() if log.exists() else "no log")
    side.fact("what the agent got", side.heard()[1])
    side.fact("labels after the brief", side.labels("orders"))
    step("start again", dev, "start", "orders", "--cwd", tree)
    step("ticket after the turn", ticket, "show", "T-1", show=False)
    step("a question", dev, "ask", "orders", "--file", brief, "--expect", report, "--timeout", "60")
    step("ask while it waits", dev, "ask", "orders", "--file", brief)
    step("reply with keys", dev, "reply", "orders", "--keys", "2", "enter", "--expect", report, "--timeout", "60")
    step("a second question", dev, "ask", "orders", "--file", brief, "--expect", report, "--timeout", "60")
    step("reply with text", dev, "reply", "orders", "1", "--expect", report, "--timeout", "60")
    side.fact("the choices", [entry["answer"] for entry in side.heard()[0] if "answer" in entry])
    step("note", dev, "note", "orders", "Keep the café totals")
    step("the agent reads its inbox", dev, "ask", "orders", "--file", brief, "--expect", report, "--timeout", "60")
    side.fact("inbox commands", [[entry["code"], entry["out"]] for entry in side.heard()[0] if entry.get("event") == "ran"])
    step("inbox", dev, "inbox", "orders")
    step("no report", dev, "ask", "orders", "--file", brief, "--expect", report, "--timeout", "60")
    step("too slow", dev, "ask", "orders", "--file", brief, "--expect", report, "--timeout", "3")
    step("wait for it", dev, "wait", "orders", "--expect", report, "--timeout", "60")
    step("pause", ticket, "set", "T-1", "--paused", "yes", show=False)
    step("no report while paused", dev, "ask", "orders", "--file", brief, "--expect", report, "--timeout", "60")
    step("resume", ticket, "set", "T-1", "--paused", "no", show=False)
    step("reply when idle", dev, "reply", "orders", "Vérifie aussi\nles étés", "--timeout", "60")
    side.fact("the last message", side.heard()[1][-1])
    side.fact("messages received", len(side.heard()[1]))
    side.settings(agents={side.engine: {"mode": "safe"}}, max_concurrent=1)
    step("no slot left", dev, "start", "search", "--cwd", side.root / ".director/worktrees/search")
    step("stop", dev, "stop", "orders", "--log", log)
    side.fact("log after stop", "Vérifie aussi" in log.read_text() or "Sorted." in log.read_text())
    step("ls after stop", dev, "ls")
    side.play([write, {"say": "Quick."}])
    step("one run", dev, "run", "short", "--cwd", side.root / ".director/worktrees/short", "--file", brief, "--expect", report, "--timeout", "60")
    step("ls after run", dev, "ls")
    side.play([{"say": "half"}, {"exit": 3}])
    step("a crash", dev, "run", "crash", "--cwd", side.root / ".director/worktrees/crash", "--file", brief, "--expect", report, "--timeout", "60")
    step("stop the crashed", dev, "stop", "crash")
    side.settings(spread_load=True, engines=[side.engine, "codex"])
    step("spread load", dev, "start", "search", "--cwd", side.root / ".director/worktrees/search", "--dry-run", show=False)
    step("a wrong model", dev, "start", "search", "--cwd", side.root / ".director/worktrees/search", "--account", "/nowhere")


def main():
    folder = Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp(prefix="axp", dir="/tmp")).resolve()
    core, sides = Core(folder), []
    try:
        for name in os.environ.get("PARITY_SIDES", "native,acp").split(","):
            side = Side(core, name)
            sides.append(side)
            try:
                scenario(side)
            except Exception as error:  # show what was compared so far
                side.fact("scenario stopped", f"{type(error).__name__}: {error}")
    finally:
        core.close()
    native, acp = ([{name: rest for name, *rest in side.steps} for side in sides] * 2)[:2]
    different = 0
    for name in dict.fromkeys([*native, *acp]):
        (code, text, took), (other, words, long) = native.get(name, ("-", "", 0)), acp.get(name, ("-", "", 0))
        same = (code, text) == (other, words)
        different += not same
        print(f"{'same' if same else 'DIFF'}  {name}: exit {code} / {other}  ({took:.1f} s / {long:.1f} s)")
        if not same or os.environ.get("PARITY_ALL"):
            print("    native | " + text.replace("\n", "\n           | "))
            print("    acp    | " + words.replace("\n", "\n           | "))
    print(f"{different} differences in {len(native)} steps. Files: {folder}")
    if len(sys.argv) < 2 and not different:
        shutil.rmtree(folder)
    return bool(different)


if __name__ == "__main__":
    sys.exit(main())
