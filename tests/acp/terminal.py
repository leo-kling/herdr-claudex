"""Run a program in a pseudo terminal, type like a person or like `hc send`, and read its screen and OSC 7501 states."""
import codecs
import fcntl
import os
import pty
import re
import select
import signal
import struct
import termios
import threading
import time
import unicodedata

STATE = re.compile(rb"\x1b\]7501;([^\x07\x1b]*)(?:\x07|\x1b\\)")
KEYS = {"enter": "\r", "esc": "\x1b", "ctrl+c": "\x03", "ctrl+d": "\x04", "up": "\x1b[A", "down": "\x1b[B", "tab": "\t",
        "left": "\x1b[D", "right": "\x1b[C", "backspace": "\x7f"}


class Screen:
    """A small terminal emulator: enough to know what a person sees."""

    def __init__(self, cols, rows):
        self.cols, self.rows, self.history, self.cells = cols, rows, [], [[] for _ in range(rows)]
        self.x = self.y = 0
        self.top, self.bottom, self.saved, self.pending = 0, rows - 1, (0, 0), ""
        self.unknown = set()

    def feed(self, text):
        text, self.pending = self.pending + text, ""
        at = 0
        while at < len(text):
            char = text[at]
            if char == "\x1b":
                match = re.compile(r"\x1b(?:\[([0-?]*)([ -/]*)([@-~])|[\]P_^X](?:[^\x07\x1b]|\x1b(?!\\))*(?:\x07|\x1b\\)"
                                   r"|[ -/]+[0-~]|[0-OQ-WYZ\\`-~])", re.S).match(text, at)
                if not match:
                    if len(text) - at < 100000:
                        self.pending = text[at:]
                        return
                    at += 1
                    continue
                self.escape(match)
                at = match.end()
                continue
            at += 1
            if char == "\n":
                self.down()
            elif char == "\r":
                self.x = 0
            elif char == "\b":
                self.x = max(0, self.x - 1)
            elif char == "\t":
                self.x = min(self.cols - 1, self.x // 8 * 8 + 8)
            elif char >= " " and char != "\x7f":
                self.put(char)

    def put(self, char):
        if unicodedata.combining(char) or char in "\u200d\ufe0f\u200b":
            return
        width = 2 if unicodedata.east_asian_width(char) in "WF" else 1
        if self.x + width > self.cols:
            self.x = 0
            self.down()
        line = self.cells[self.y]
        line.extend(" " * (self.x + width - len(line)))
        line[self.x] = char
        if width == 2:
            line[self.x + 1] = ""
        self.x += width

    def down(self):
        if self.y == self.bottom:
            gone = self.cells.pop(self.top)
            if self.top == 0:
                self.history.append("".join(gone).rstrip())
            self.cells.insert(self.bottom, [])
        else:
            self.y = min(self.rows - 1, self.y + 1)

    def escape(self, match):
        final = match.group(3)
        if final is None:
            kind = match.group(0)[1:]
            if kind == "7":
                self.saved = self.x, self.y
            elif kind == "8":
                self.x, self.y = self.saved
            elif kind == "M":
                if self.y == self.top:
                    self.cells.pop(self.bottom)
                    self.cells.insert(self.top, [])
                else:
                    self.y = max(0, self.y - 1)
            return
        raw = match.group(1)
        if raw[:1] in "?><=" and raw:
            return
        numbers = [int(part or 0) for part in raw.replace(":", ";").split(";")]
        count = max(1, numbers[0])
        line = self.cells[self.y]
        if final == "A":
            self.y = max(0, self.y - count)
        elif final == "B":
            self.y = min(self.rows - 1, self.y + count)
        elif final == "C":
            self.x = min(self.cols - 1, self.x + count)
        elif final == "D":
            self.x = max(0, self.x - count)
        elif final == "E":
            self.x, self.y = 0, min(self.rows - 1, self.y + count)
        elif final == "F":
            self.x, self.y = 0, max(0, self.y - count)
        elif final == "G":
            self.x = min(self.cols, count) - 1
        elif final == "d":
            self.y = min(self.rows, count) - 1
        elif final in "Hf":
            self.y = min(self.rows, count) - 1
            self.x = min(self.cols, max(1, numbers[1] if len(numbers) > 1 else 1)) - 1
        elif final == "J":
            if numbers[0] == 0:
                del line[self.x:]
                self.cells[self.y + 1:] = [[] for _ in range(self.rows - self.y - 1)]
            elif numbers[0] == 1:
                self.cells[:self.y] = [[] for _ in range(self.y)]
            elif numbers[0] == 2:
                self.cells = [[] for _ in range(self.rows)]
            else:
                self.history.clear()
        elif final == "K":
            if numbers[0] == 0:
                del line[self.x:]
            elif numbers[0] == 1:
                line[:self.x + 1] = " " * min(len(line), self.x + 1)
            else:
                line.clear()
        elif final == "P":
            del line[self.x:self.x + count]
        elif final == "@":
            line[self.x:self.x] = " " * count
        elif final == "X":
            line[self.x:self.x + count] = " " * count
        elif final in "LM":
            for _ in range(count):
                self.cells.pop(self.bottom if final == "L" else self.y)
                self.cells.insert(self.y if final == "L" else self.bottom, [])
        elif final == "S":
            for _ in range(count):
                self.history.append("".join(self.cells.pop(self.top)).rstrip())
                self.cells.insert(self.bottom, [])
        elif final == "r":
            self.top = count - 1
            self.bottom = (numbers[1] if len(numbers) > 1 and numbers[1] else self.rows) - 1
            self.x = self.y = 0
        elif final not in "mhlnctqu":
            self.unknown.add(match.group(0))

    def lines(self):
        return ["".join(line).rstrip() for line in self.cells]


class Terminal:
    starting = threading.Lock()

    def __init__(self, argv, env, cwd, cols=100, rows=30, reading=True):
        self.started = time.monotonic()
        with Terminal.starting:
            self.pid, self.fd = pty.fork()
            if self.pid == 0:
                try:
                    os.chdir(cwd)
                    os.execve(argv[0], [str(arg) for arg in argv], {key: str(value) for key, value in env.items()})
                finally:
                    os._exit(127)
            os.set_inheritable(self.fd, False)  # else the next terminal keeps this one open and it never hangs up
        self.size(cols, rows, tell=False)
        self.screen = Screen(cols, rows)
        self.raw, self.states, self.code = bytearray(), [], None
        self.reading, self.closed, self.scanned = threading.Event(), False, 0
        self.decode = codecs.getincrementaldecoder("utf-8")("replace").decode
        self.lock = threading.Lock()
        if reading:
            self.reading.set()
        self.thread = threading.Thread(target=self.read, daemon=True)
        self.thread.start()

    def size(self, cols, rows, tell=True):
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
        if tell:
            with self.lock:
                old = self.screen
                self.screen = Screen(cols, rows)
                self.screen.history = old.history + [line for line in old.lines() if line]

    def read(self):
        while not self.closed:
            self.reading.wait()
            try:
                if not select.select([self.fd], [], [], .1)[0]:
                    continue
                data = os.read(self.fd, 65536)
            except (OSError, ValueError):
                break
            if not data:
                break
            now = time.monotonic()
            with self.lock:
                self.raw += data
                for match in STATE.finditer(self.raw, self.scanned):
                    fields = dict(part.split("=", 1) for part in match.group(1).decode(errors="replace").split(":") if "=" in part)
                    self.states.append((now, fields.get("state"), fields))
                    self.scanned = match.end()
                self.scanned = max(self.scanned, len(self.raw) - 4096)
                self.screen.feed(self.decode(data))

    # What a person or hc does
    def write(self, text):
        data = text.encode("utf-8", "surrogatepass") if isinstance(text, str) else text
        end = time.monotonic() + 30
        os.set_blocking(self.fd, False)
        while data:
            assert time.monotonic() < end, f"the terminal stopped taking input, {len(data)} bytes left"
            try:
                data = data[os.write(self.fd, data):]
            except BlockingIOError:
                time.sleep(.01)

    def key(self, *names):
        for name in names:
            self.write(KEYS.get(name, name))
            time.sleep(.05)

    def send(self, text, sender="t1 lead"):
        """Like hc send: one bracketed paste, then Enter."""
        if sender:
            text = f'<hc from="{sender}">{text}</hc>'
        self.write(f"\x1b[200~{text}\x1b[201~")
        time.sleep(.03)
        self.write("\r")

    # What they see
    @property
    def state(self):
        return self.states[-1][1] if self.states else None

    def text(self):
        with self.lock:
            return "\n".join(self.screen.history + self.screen.lines())

    def visible(self):
        with self.lock:
            return "\n".join(self.screen.lines())

    def flat(self):
        """All text without line ends or spaces, to find words whatever the wrapping."""
        return re.sub(r"\s+", "", self.text())

    def until(self, check, timeout=20, what="that"):
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            value = check()
            if value:
                return value
            time.sleep(.02)
        raise AssertionError(f"{what} did not happen in {timeout} s. States: {self.names()[-12:]}. Exit: {self.poll()}. "
                             f"Screen:\n{self.text()[-3000:]}")

    def wait(self, *states, timeout=20, since=0):
        """Wait for one of these states, reported after the first `since` reports."""
        self.until(lambda: self.state in states and len(self.states) > since, timeout, f"state {'/'.join(states)}")
        return self.state

    def shows(self, text, timeout=20):
        self.until(lambda: re.sub(r"\s+", "", text) in self.flat(), timeout, f"text {text!r}")

    def names(self):
        return [name for _, name, _ in self.states]

    # The end
    def poll(self):
        if self.code is None:
            try:
                pid, status = os.waitpid(self.pid, os.WNOHANG)
            except ChildProcessError:
                self.code = -1
                return self.code
            if pid:
                self.code = os.waitstatus_to_exitcode(status) if hasattr(os, "waitstatus_to_exitcode") else status >> 8
        return self.code

    def gone(self, timeout=10):
        self.until(lambda: self.poll() is not None, timeout, "exit")
        return self.code

    def hang_up(self):
        """Close the terminal, as when its window or its core ends."""
        self.closed = True
        self.reading.set()
        self.thread.join(2)
        os.close(self.fd)
        self.fd = -1

    def close(self):
        if self.fd >= 0:
            self.hang_up()
        for number in (signal.SIGTERM, signal.SIGKILL):
            for _ in range(200):
                if self.poll() is not None:
                    return
                time.sleep(.01)
            os.kill(self.pid, number)
        self.poll()
