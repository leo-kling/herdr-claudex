"""Small, read-only projection of local lead files for the Director Brief."""
import json
import os
from pathlib import Path
import re
import runpy
import stat
import sys

DATA = Path(os.environ.get("HERDR_APP_HOME") or Path.home() / ".config/herdr-app") / "data/director"
HELPER = DATA / "migration/runtime.py"
runtime = runpy.run_path(str(HELPER)) if HELPER.is_file() else {}

TAIL = 1024 * 1024
LINE = 128 * 1024
SECRET = re.compile(
    r"(?i)private key|password|passwd|secret|api[_ -]?key|access[_ -]?key|credentials?|"
    r"token\s*[:=]|(?:access|auth|refresh)[_ -]?token|bearer\s+|authorization:|cookie:|://[^\s/]+@|"
    r"\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|AIza|eyJ[\w-]+\.)|[A-Za-z0-9_+/=-]{44,}"
)
HIDDEN = "Hidden: it may contain a credential."


def clip(text, limit):
    text = " ".join(text.split()) if isinstance(text, str) else ""
    return text if len(text) <= limit else text[:limit - 1] + "…"


def plain(text, limit):
    """Say when text is withheld, so older text never looks like the latest."""
    return HIDDEN if isinstance(text, str) and SECRET.search(text) else clip(text, limit)


def regular(root, path):
    """Pin each directory. A checkout can replace files or links between polls."""
    parent = os.open(root, os.O_RDONLY | os.O_DIRECTORY)
    try:
        for name in path.relative_to(root).parts[:-1]:
            child = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=parent)
            os.close(parent)
            parent = child
        fd = os.open(path.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
    finally:
        os.close(parent)
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise ValueError()
    return os.fdopen(fd, "rb")


def read(root, path, limit):
    with regular(root, path) as stream:
        info = os.fstat(stream.fileno())
        if info.st_size > limit:
            raise ValueError()
        return stream.read(limit).decode(), int(info.st_mtime * 1000)


def message(entry, engine):
    if not isinstance(entry, dict):
        return
    kind = entry.get("type")
    if engine == "claude":
        if kind not in ("user", "assistant") or any(entry.get(k) for k in
                ("isMeta", "isSidechain", "isCompactSummary", "toolUseResult", "sourceToolAssistantUUID")):
            return
        role, msg, block_type = kind, entry.get("message"), "text"
    else:
        msg = entry.get("payload")
        if not isinstance(msg, dict):
            return
        if kind == "event_msg" and msg.get("type") in ("user_message", "agent_message"):
            role = "user" if msg["type"] == "user_message" else "assistant"
            msg = {"content": msg.get("message")}
        elif kind == "response_item" and msg.get("type") == "message":
            role = msg.get("role")
        else:
            return
        block_type = "input_text" if role == "user" else "output_text"
    if role not in ("user", "assistant") or not isinstance(msg, dict) or msg.get("role", role) != role:
        return
    content = msg.get("content")
    if isinstance(content, list):
        if role == "user" and any(isinstance(b, dict) and b.get("type") == "tool_result" for b in content):
            return
        content = " ".join(b["text"] for b in content if isinstance(b, dict)
                           and b.get("type") == block_type and isinstance(b.get("text"), str))
    # Recognize injected prompts before the credential filter replaces them.
    text = clip(content, 480)
    if runtime and runtime["historical_message"](text):
        return
    if not text or text.startswith(("<", "# AGENTS.md", "Director:", "[Request interrupted",
                                    "You are the Director lead for ", "You are the Director tech lead of ")):
        return
    stamp = entry.get("timestamp")
    return {"role": role, "text": plain(content, 480), "at": stamp if isinstance(stamp, str) and len(stamp) < 48 else None}


def transcript(session, cwd):
    sid, engine = session["session_id"], session["engine"]
    directory = Path(session["account"]["dir"])
    if not directory.is_absolute() or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", sid):
        return []
    if engine == "claude":
        path = directory / "projects" / re.sub("[^A-Za-z0-9]", "-", cwd) / (sid + ".jsonl")
    elif engine == "codex":
        # Resumes can update old date folders. Never guess from the newest file.
        paths = (p for p in (directory / "sessions").glob("*/*/*/rollout-*" + sid + ".jsonl")
                 if p.name.endswith("-" + sid + ".jsonl"))
        path = next(paths, None)
        if not path or next(paths, None):
            return []
    else:
        return []
    turns = []
    with regular(directory, path) as stream:
        size = os.fstat(stream.fileno()).st_size
        if engine == "codex":
            meta = json.loads(stream.readline(LINE))
            payload = meta["payload"]
            if (meta["type"] != "session_meta" or (payload.get("id") or payload.get("session_id")) != sid
                    or os.path.realpath(payload["cwd"]) != os.path.realpath(cwd)):
                return []
        start = max(0, size - TAIL)
        stream.seek(max(0, start - 1))
        lines = stream.read(TAIL + 1).split(b"\n")
        for line in reversed(lines[1:] if start else lines):
            if not line or len(line) > LINE:
                continue
            try:
                entry = json.loads(line)
            except (ValueError, RecursionError):
                continue
            if engine == "claude" and isinstance(entry, dict) and entry.get("sessionId", sid) != sid:
                continue
            turn = message(entry, engine)
            if turn and (not turns or (turn["role"], turn["text"]) != (turns[-1]["role"], turns[-1]["text"])):
                turns.append(turn)
                if len(turns) == 6:
                    break
    return turns[::-1]


def last_checks(meta):
    runs = meta / "runs"
    if runs.is_symlink():
        return
    latest = None
    for folder in runs.iterdir():
        if folder.is_symlink() or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]*", folder.name):
            continue
        path = folder / "report.json"
        try:
            info = path.lstat()
            if not stat.S_ISREG(info.st_mode):
                continue
            stamp = info.st_mtime
        except OSError:
            continue
        if not latest or stamp > latest[0]:
            latest = stamp, path
    if not latest:
        return
    _, path = latest
    body, at = read(meta.parent, path, 256 * 1024)
    checks = json.loads(body).get("checks")
    if not isinstance(checks, list):
        return
    # Commands, notes and logs can contain credentials. Only return numeric evidence.
    exits = [c["exit"] for c in checks if isinstance(c, dict) and type(c.get("exit")) is int]
    if exits:
        return {"slug": path.parent.name, "at": at, "passed": exits.count(0),
                "failed": len(exits) - exits.count(0), "unknown": len(checks) - len(exits)}


def snapshot(root, cwd, session):
    if runtime:
        runtime["migrate"](DATA.parents[1], Path(root))
    meta = Path(root) / ".director"
    result = {}
    errors = (OSError, ValueError, TypeError, KeyError, AttributeError, RecursionError)
    if session:
        try:
            result["turns"] = transcript(session, cwd)
        except errors:
            pass
    if not meta.is_symlink():
        try:
            path = meta / "lead-state.md"
            body, at = read(meta.parent, path, 8192)
            result["handoff"] = {"text": plain(re.sub(r"^updated_at: .*\nengine: .*\n\n", "", body), 640),
                                 "at": at}
        except errors:
            pass
        try:
            result["checks"] = last_checks(meta)
        except errors:
            pass
    return result


if __name__ == "__main__":
    print(json.dumps(snapshot(sys.argv[1], sys.argv[2], json.loads(sys.argv[3]))))
