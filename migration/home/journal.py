"""Version 1 migration journal. The coordinator holds the scope locks throughout run()."""
import json
import os
import re
import secrets
import stat
import tempfile
from pathlib import Path


def owned(path, *, directory=False):
    """Check all ancestors for redirection, then the owner and type of the leaf."""
    if not isinstance(path, Path) or not path.is_absolute() or path.resolve() != path:
        raise ValueError(f"Expected a canonical path: {path}")
    info = path.lstat()
    valid = stat.S_ISDIR(info.st_mode) if directory else stat.S_ISREG(info.st_mode) and info.st_nlink == 1
    if not valid or info.st_uid != os.geteuid():
        raise ValueError(f"Unsafe owner or file type: {path}")
    return info


def sync_directory(path):
    fd = os.open(path, os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def atomic_write(path, data, mode, verify):
    fd, name = tempfile.mkstemp(dir=path.parent, prefix=".director-")
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fchmod(fd, mode)
            os.fsync(fd)
        verify()
        os.replace(name, path)
        sync_directory(path.parent)
    finally:
        Path(name).unlink(missing_ok=True)


def encode(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()


def decode(raw, path):
    def unique(pairs):
        obj = dict(pairs)
        if len(obj) != len(pairs):
            raise ValueError
        return obj

    try:
        obj = json.loads(raw.decode("utf-8"), object_pairs_hook=unique)
        if not isinstance(obj, dict):
            raise ValueError
        encode(obj)  # Reject non-finite numbers and lone surrogates.
        return obj
    except (ValueError, RecursionError):
        raise ValueError(f"Invalid JSON object: {path}") from None


def identity(path):
    info = owned(path, directory=True)
    return {"dev": info.st_dev, "ino": info.st_ino}


def same_identity(saved, current):
    """Compare an identity read from disk. macOS can renumber a volume's device
    on reboot, so only the inode of the already known path is stable."""
    return isinstance(saved, dict) and saved.get("ino") == current["ino"]


def _read(path):
    if not os.path.lexists(path):
        return None
    if stat.S_IMODE(owned(path).st_mode) != 0o600:
        raise ValueError(f"Unsafe journal permissions: {path}")
    return path.read_bytes()


def _validate(record, binding, actions):
    for key, value in binding.items():
        saved = record.get(key)
        if not (same_identity(saved, value) if key == "identity" else encode(saved) == encode(value)):
            raise ValueError(f"Journal {key} mismatch for {binding['root']}")
    steps = record.get("steps")
    if (not isinstance(steps, list) or not isinstance(record.get("id"), str)
            or not re.fullmatch(r"[a-f0-9]{32}", record["id"])):
        raise ValueError("Invalid journal header")
    states = []
    for i, step in enumerate(steps):
        if not isinstance(step, dict) or set(step) != {"state", "action"}:
            raise ValueError(f"Invalid journal step {i}")
        action = step["action"]
        if (not isinstance(action, dict) or set(action) != {"kind", "args", "before", "after"}
                or not isinstance(action["kind"], str) or not action["kind"].startswith(binding["scope"] + ".")
                or not all(isinstance(action[k], dict) for k in ("args", "before", "after"))):
            raise ValueError(f"Invalid action at step {i}")
        states.append(step["state"])
    patterns = {
        "planned": "p*", "applying": "d*i?p*", "committed": "d*",
        "reversing": "d*r?u*p*", "rolled_back": "u*p*",
    }
    try:
        sequence = "".join({"pending": "p", "intent": "i", "done": "d",
                            "undo_intent": "r", "undone": "u"}[s] for s in states)
        if not re.fullmatch(patterns[record["phase"]], sequence):
            raise ValueError
    except (KeyError, TypeError, ValueError):
        raise ValueError("Inconsistent migration phase or step sequence") from None
    if actions and encode(actions) != encode([s["action"] for s in steps]):
        raise ValueError("Cannot replace a saved migration plan")


def run(directory: Path, *, scope: str, root: Path, actions: list, inspect, apply,
        check, reverse: bool = False, checkpoint=None) -> dict:
    if scope not in ("home", "project") or not isinstance(actions, list) or type(reverse) is not bool:
        raise ValueError("Invalid migration scope, actions or direction")
    if not callable(check) or not callable(inspect) or not callable(apply):
        raise ValueError("Missing migration callbacks")
    binding = {"version": 1, "scope": scope, "root": str(root), "identity": identity(root)}
    if not isinstance(directory, Path) or not directory.is_absolute() or directory.resolve() != directory:
        raise ValueError(f"Unsafe journal location: {directory}")
    if any(p == directory or p in directory.parents for p in
           (root / ".claudex", root / ".director", root / "data/claudex", root / "data/director")):
        raise ValueError(f"Journal inside a migration target: {directory}")
    path = directory / "journal.json"
    owner = None
    if os.path.lexists(directory):
        owner = identity(directory)
        if stat.S_IMODE(directory.stat().st_mode) != 0o700:
            raise ValueError(f"Unsafe journal permissions: {directory}")
    raw = _read(path) if owner else None
    if raw is None:
        if reverse:
            raise ValueError(f"No journal to undo: {path}")
        # Detach the plan from its caller before invoking any callback.
        try:
            frozen = json.loads(encode(actions))
        except (ValueError, TypeError, RecursionError):
            raise ValueError(f"Invalid migration plan for {root}") from None
        if actions != frozen:
            raise ValueError(f"Expected JSON actions for {root}")
        record = {**binding, "id": secrets.token_hex(16), "phase": "planned",
                  "steps": [{"state": "pending", "action": action} for action in frozen]}
    else:
        record = decode(raw, path)
    _validate(record, binding, actions)
    steps = record["steps"]
    if not reverse and record["phase"] in ("reversing", "rolled_back"):
        raise ValueError(f"Cannot resume forward during or after rollback: {path}")
    final = "rolled_back" if reverse else "committed"
    if record["phase"] == final:
        return record

    # Do not publish even a plan or change direction while clients are still live.
    check()
    if owner is None:
        owned(directory.parent, directory=True)
        directory.mkdir(mode=0o700)
        sync_directory(directory.parent)
        owner = identity(directory)

    def verify():
        if (identity(root) != binding["identity"] or identity(directory) != owner
                or stat.S_IMODE(directory.stat().st_mode) != 0o700 or _read(path) != raw):
            raise ValueError(f"Migration scope or journal changed: {path}")

    def save():
        nonlocal raw
        data = encode(record) + b"\n"
        atomic_write(path, data, 0o600, verify)
        raw = data

    if raw is None:
        save()
    # Resolve a forward crash before reversing. Never finish a write just to undo it.
    if reverse:
        for step in steps:
            if step["state"] == "intent":
                check()
                position = inspect(step["action"])
                if position not in ("before", "after"):
                    raise ValueError(f"Unresolved migration intent: {path}")
                step["state"] = "done" if position == "after" else "pending"
    phase = "reversing" if reverse else "applying"
    if record["phase"] != phase:
        record["phase"] = phase
        save()

    start, end = ("after", "before") if reverse else ("before", "after")
    intent, applied, done = ("undo_intent", "undo_applied", "undone") if reverse else ("intent", "applied", "done")
    for i in (reversed(range(len(steps))) if reverse else range(len(steps))):
        step = steps[i]
        if step["state"] == done or (reverse and step["state"] == "pending"):
            continue
        action = step["action"]
        check()
        verify()
        position = inspect(action)
        if position == start:
            if step["state"] != intent:
                step["state"] = intent
                save()
                if checkpoint:
                    checkpoint(i, intent)
            apply(action, reverse=reverse)
            if checkpoint:
                checkpoint(i, applied)
            position = inspect(action)
        if step["state"] != intent or position != end:
            raise ValueError(f"Migration conflict at step {i} ({action['kind']})")
        step["state"] = done
        save()
        if checkpoint:
            checkpoint(i, done)
    record["phase"] = final
    save()
    return record
