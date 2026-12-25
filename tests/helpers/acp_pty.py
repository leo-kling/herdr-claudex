"""director-acp in a pseudo-terminal: what a person sees, what `hc` would send and the states Herdr would read."""
import codecs
import fcntl
import json
import os
import re
import select
import shutil
import signal
import struct
import subprocess
import sys
import termios
import time
import unicodedata
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
AGENT = Path(__file__).with_name("acp_agent.py")
TOKENS = re.compile(r"\x1b\[([?<=>]?)([\d;]*)([@-~])|\x1b\]([^\x07\x1b]*)(?:\x07|\x1b\\)|([\x00-\x1a\x1c-\x1f\x7f-\x9f])|([^\x00-\x1f\x7f-\x9f]+)")

# What director-agents does for the runner: one JSON per version, newest first, and a log of the reports.
STAND_IN = '''#!/usr/bin/env python3
import json, os, sys, time
home = os.path.dirname(os.path.abspath(__file__))
versions = json.load(open(home + "/versions.json"))
log = home + "/reports.jsonl"
done = [json.loads(line) for line in open(log)] if os.path.exists(log) else []
failed = {r[2].split("=", 1)[1] for r in done if r[3].startswith("--failed")}
if sys.argv[1] == "report":
    with open(log, "a") as f:
        f.write(json.dumps(sys.argv[1:]) + "\\n")
elif os.path.exists(home + "/resolve.py"):  # the test plays director-agents itself
    exec(open(home + "/resolve.py").read())
elif sys.argv[2] == "unknown":
    sys.stderr.write("director-agents: No agent has this id.\\n"); sys.exit(3)
else:
    left = [v for v in versions if v["version"] not in failed]
    if not left:
        sys.stderr.write("director-agents: no version works\\n"); sys.exit(1)
    print(json.dumps({"id": sys.argv[2], "engine": "acp:" + sys.argv[2], "name": "Fake", "source": "registry",
                      "previous": versions[-1]["version"] if len(versions) > 1 else None, **left[0]}))
'''


def width(c):
    return 0 if unicodedata.category(c) in ("Mn", "Me", "Cf") else 2 if unicodedata.east_asian_width(c) in "WF" else 1


class Vt:
    """The part of a terminal director-acp uses. Anything else it receives is an error."""

    def __init__(self, rows, cols):
        self.rows, self.cols = rows, cols
        self.lines, self.top, self.y, self.x = [[] for _ in range(rows)], 0, 0, 0
        self.states, self.pending, self.modes = [], "", set()

    def put(self, c):
        w = width(c)
        if self.x + w > self.cols:
            raise AssertionError(f"a row is too long: {''.join(self.lines[self.top + self.y])!r}")
        line = self.lines[self.top + self.y]
        line += [" "] * (self.x - len(line))
        line[self.x:self.x + max(w, 0)] = [c] + [""] * (w - 1) if w else []
        self.x += w

    def feed(self, text):
        text = self.pending + text
        at = 0
        while at < len(text):
            m = TOKENS.match(text, at)
            if not m:
                break
            at = m.end()
            private, args, final, osc, control, plain = m.groups()
            n = int(args.split(";")[0] or 0) if args else 0
            if plain:
                for c in plain:
                    self.put(c)
            elif control == "\r":
                self.x = 0
            elif control == "\n":
                self.y += 1
                if self.y == self.rows:
                    self.y, self.top = self.y - 1, self.top + 1
                    self.lines.append([])
            elif osc is not None:
                assert osc.startswith("7501;state="), osc
                self.states.append(osc[11:].replace(":app=director-acp", ""))
            elif final == "A":
                self.y = max(0, self.y - (n or 1))
            elif final == "C":
                self.x = min(self.cols - 1, self.x + (n or 1))
            elif final == "H":
                self.y, self.x = max(0, n - 1), 0
            elif final == "J" and n == 0:
                del self.lines[self.top + self.y][self.x:]
                self.lines[self.top + self.y + 1:] = [[] for _ in range(self.rows - self.y - 1)]
            elif final == "J" and n == 2:
                self.lines[self.top:] = [[] for _ in range(self.rows)]
            elif final == "J" and n == 3:
                del self.lines[:self.top]
                self.top = 0
            elif final in "hl" and private:
                (self.modes.add if final == "h" else self.modes.discard)(n)
            else:
                assert final == "m", repr(m[0])
        self.pending = text[at:]
        assert len(self.pending) < 100, repr(self.pending)

    def text(self, screen_only=False):
        lines = self.lines[self.top:] if screen_only else self.lines
        return "\n".join("".join(line).rstrip() for line in lines).strip("\n")


class Acp:
    """One run. versions: [(version, flags of acp_agent.py)], newest first."""

    def __init__(self, tmp, *versions, args=(), rows=30, cols=100, python=sys.executable, agent_id="fake", patch=(), resolve="", command="run"):
        self.tmp, self.bin, self.work = tmp, tmp / "bin", tmp / "work"
        self.log = tmp / "received.jsonl"
        for folder in (self.bin, self.work):
            folder.mkdir(exist_ok=True)
        source = (REPO / "mods/director/bin/director-acp").read_text()
        for name, value in dict(patch).items():
            source, count = re.subn(rf"(?m)^{name} = [\d.]+", f"{name} = {value}", source)
            assert count == 1, name
        (self.bin / "director-acp").write_text(source)
        (self.bin / "director-agents").write_text(STAND_IN)
        (self.bin / "versions.json").write_text(json.dumps([
            {"version": v, "argv": f if isinstance(f, list) else [sys.executable, str(AGENT), *f.split()], "env": {"ACP_LOG": str(self.log)}}
            for v, f in versions or [("1.0", "")]]))
        if resolve:
            (self.bin / "resolve.py").write_text(resolve)
        self.env = {**os.environ, "HERDR_APP_HOME": str(tmp / "app"), "HC_TERMINAL_ID": "t1"}
        self.argv = [python, str(self.bin / "director-acp")]
        self.vt = Vt(rows, cols)
        self.fd, tty = os.openpty()
        self.size(rows, cols, fresh=True)
        # A new session whose controlling terminal is tty, like a terminal of Herdr.
        self.process = subprocess.Popen(
            [python, "-c", "import fcntl, os, sys, termios; fcntl.ioctl(0, termios.TIOCSCTTY, 0); os.execv(sys.argv[1], sys.argv[1:])",
             *self.argv, command, agent_id, *args], cwd=self.work, env=self.env, stdin=tty, stdout=tty, stderr=tty, start_new_session=True)
        os.close(tty)
        self.code = None
        self.decode = codecs.getincrementaldecoder("utf-8")("strict").decode

    def __enter__(self):
        return self

    def __exit__(self, *_):
        if self.code is None:
            self.kill(signal.SIGTERM)
        os.close(self.fd)

    def size(self, rows, cols, fresh=False):
        if not fresh:
            self.pump(0.05)
            kept = self.vt
            self.vt = Vt(rows, cols)
            self.vt.states, self.vt.modes = kept.states, kept.modes
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))

    def pump(self, seconds):
        """Read for this long, or until the program ends."""
        end = time.monotonic() + seconds
        while (left := end - time.monotonic()) > 0:
            if select.select([self.fd], [], [], left)[0]:
                try:
                    data = os.read(self.fd, 65536)
                except OSError:
                    data = b""
                if not data:
                    self.code = self.process.wait(5)
                    return False
                self.vt.feed(self.decode(data))
        return True

    def until(self, check, seconds=15, what=""):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            if check():
                return
            if self.code is None:
                self.pump(0.05)
            else:
                time.sleep(0.05)  # what the program left running, its last report for one, can still end
        assert check(), f"{what or 'not seen'} (exit {self.code}, states {self.vt.states})\n{self.vt.text()}"

    def see(self, text, seconds=15):
        self.until(lambda: text in self.vt.text(), seconds, f"no {text!r}")

    def state(self, state, seconds=15):
        self.until(lambda: self.vt.states and self.vt.states[-1] == state, seconds, f"never {state}")

    def type(self, data):
        os.write(self.fd, data.encode() if isinstance(data, str) else data)

    def send(self, text):
        """What `hc send` does: a bracketed paste, a pause, Enter."""
        assert 2004 in self.vt.modes
        data = f"\x1b[200~{text}\x1b[201~".encode()
        while data:
            _, ready, _ = select.select([], [self.fd], [], 0.05)
            data = data[os.write(self.fd, data[:1000]):] if ready else data
            self.pump(0.001)
        self.pump(0.1)
        self.type("\r")

    def turn(self, text, seconds=20):
        """Send, then wait for the end of the turn."""
        self.until(lambda: self.vt.states[-1] != "working")
        count = len(self.vt.states)
        self.send(text)
        self.until(lambda: "working" in self.vt.states[count:] and self.vt.states[-1] != "working", seconds, "the turn did not end")

    def received(self, method=None):
        rows = [json.loads(line) for line in self.log.read_text().splitlines()] if self.log.exists() else []
        return [r.get("params") for r in rows if r.get("method") == method] if method else rows

    def prompts(self):
        return [p["prompt"][0]["text"] for p in self.received("session/prompt")]

    def reports(self):
        path = self.bin / "reports.jsonl"
        return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []

    def kill(self, sig):
        self.process.send_signal(sig)
        self.until(lambda: self.code is not None, 8, "did not leave")


def alive(marker):
    """Processes whose command line contains marker."""
    ps = shutil.which("ps") or "/bin/ps"
    rows = os.popen(f"{ps} -axo pid=,stat=,command=").read().splitlines()
    return [r for r in rows if marker in r and r.split()[1][0] != "Z"]
