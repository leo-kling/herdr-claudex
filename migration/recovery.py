"""Verify an installed generation, journal its link pins and advance only an inspected ref."""
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import stat
import subprocess

from home import journal


def read_record(path):
    if stat.S_IMODE(journal.owned(path).st_mode) != 0o600:
        raise ValueError(f"Unsafe record: {path}")
    obj = journal.decode(path.read_bytes(), path)
    if obj.get("version") != 1:
        raise ValueError(f"Unknown record: {path}")
    return obj


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def blobs(source, revision):
    """Read Git objects without filters, checkout, archive attributes or user-supplied paths."""
    def git(*args, raw=b""):
        proc = subprocess.run(["git", "--no-replace-objects", "-C", source, *args], input=raw,
                              timeout=30, capture_output=True)
        if proc.returncode:
            raise ValueError(f"Cannot recover installed revision {revision}")
        return proc.stdout

    tree = git("ls-tree", "-rz", revision, "--", "mods/claudex", "skill", "hooks", "VERSION", "install.sh")
    entries = {}
    for item in tree.split(b"\0")[:-1]:
        meta, name = item.decode().split("\t", 1)
        mode, kind, oid = meta.split()
        if (mode not in ("100644", "100755", "120000") or kind != "blob" or name in entries
                or name != str(Path(name)) or ".." in Path(name).parts or name.startswith("/")):
            raise ValueError(f"Unsafe recovery entry: {name}")
        entries[name] = (mode, oid)
    if "mods/claudex/mod.json" not in entries:
        raise ValueError("Missing installed mod in revision")
    raw = git("cat-file", "--batch", raw=b"".join(oid.encode() + b"\n" for _, oid in entries.values()))
    result = {}
    for name, (mode, oid) in entries.items():
        header, _, raw = raw.partition(b"\n")
        actual, kind, size = header.decode().split()
        content, raw = raw[:int(size)], raw[int(size) + 1:]
        check = hashlib.new("sha1" if len(oid) == 40 else "sha256", b"blob " + size.encode() + b"\0" + content)
        if actual != oid or kind != "blob" or check.hexdigest() != oid:
            raise ValueError(f"Git object mismatch: {name}")
        if mode == "120000":
            target = content.decode()
            sibling = Path(name).with_name(target) if re.fullmatch(r"claudex-[a-z-]+", target) else None
            if not sibling or entries.get(str(sibling), [None])[0] != "100755":
                raise ValueError(f"Unsafe recovery symlink: {name}")
        result[name] = (mode, content)
    return result


def inventory(path, *, installed=False):
    """Match the installer's copy fingerprints, including executable bits and relative aliases."""
    def fingerprint(file):
        if file.is_symlink():
            return "link:" + os.readlink(file)
        info = journal.owned(file)
        return digest(file.read_bytes()) + ("+x" if info.st_mode & 0o111 else "")

    journal.owned(path, directory=True)
    files = {}
    for entry in path.rglob("*"):
        rel = entry.relative_to(path)
        if installed and ("__pycache__" in rel.parts or entry.name.endswith((".pyc", ".d.ts"))):
            continue
        if entry.is_symlink() or not entry.is_dir():
            files[str(rel)] = fingerprint(entry)
    return files


def payload_files(objects):
    return {name: "link:" + content.decode() if mode == "120000"
            else digest(content) + ("+x" if mode == "100755" else "")
            for name, (mode, content) in objects.items()}


def freeze(path, objects):
    if shutil.disk_usage(path.parent).free < sum(len(content) + 8192 for _, content in objects.values()) + 1048576:
        raise ValueError(f"Insufficient recovery space in {path.parent}")
    path.mkdir(mode=0o700)
    for name, (mode, content) in objects.items():
        file = path / name
        file.parent.mkdir(parents=True, exist_ok=True)
        if mode == "120000":
            file.symlink_to(content.decode())
        else:
            journal.atomic_write(file, content, 0o500 if mode == "100755" else 0o400, lambda: None)
    for folder in [p for p in path.rglob("*") if not p.is_symlink() and p.is_dir()] + [path]:
        folder.chmod(0o500)
        journal.sync_directory(folder)
    if inventory(path) != payload_files(objects):
        raise ValueError("Failed to verify recovery generation")


def destinations(info, home):
    """Derive exact source/destination pairs, including manifests predating destinations."""
    roots = dict(info.get("destinations", {}))
    mod = Path("mods/claudex")
    seen = set()
    for entry in info["files"]:
        label = entry["label"]
        dest = Path(entry["path"])
        if label in ("account/claudex", "account/director"):
            continue  # These point to the skill root, which stays in place.
        if not dest.is_absolute() or dest.parent.resolve() != dest.parent or dest in seen:
            raise ValueError(f"Unsafe destination: {dest}")
        seen.add(dest)
        if label == "mods/claudex":
            expected, rel = home / mod, mod
        elif label == "data/claudex/lead":
            expected, rel = home / label, mod / "lead"
        elif re.fullmatch("bin/(claudex|director)-[a-z-]+", label) and info["options"]["bin"] is True:
            expected = Path(roots.setdefault("bin", str(dest.parent))) / Path(label).name
            rel = mod / label
        elif re.fullmatch(r"skills/(claudex|director)/(SKILL|LEAD)\.md", label):
            _, family, name = label.split("/")
            expected = Path(roots.setdefault("skills", str(dest.parent.parent))) / family / name
            rel = mod / "lead" / name if name == "LEAD.md" else Path("skill", "director" if family == "director" else "", name)
        else:
            raise ValueError(f"Unknown installed path: {dest}")
        if expected != dest or dest == Path(info["source"]) or Path(info["source"]) in dest.parents:
            raise ValueError(f"Destination mismatch: {dest}")
        yield entry, dest, rel
    if home / mod not in seen or home / "data/claudex/lead" not in seen:
        raise ValueError("Incomplete installation manifest")


def linked_source(home, info, files):
    """After rollback at a newer HEAD the live links can belong to a prior verified generation."""
    source = Path(info["source"])
    mod = next((e for e in info["files"] if e["label"] == "mods/claudex"), None)
    if not mod or info["mode"] != "link":
        return source
    target = Path(mod["fp"]["target"])
    if target == source / "mods/claudex":
        return source
    root = home / "data/.director-migration"
    payload = target.parent.parent
    generation = payload.parent
    if (generation.parent != root or payload.name != "payload" or target != payload / "mods/claudex"
            or not re.fullmatch("generation-[a-f0-9]{32}", generation.name)):
        raise ValueError(f"Unproven mod target: {target}")
    record = read_record(generation / "record.json")
    if (not journal.same_identity(record["home"], journal.identity(home))
            or not journal.same_identity(record["data"], journal.identity(home / "data/claudex"))
            or record["source"] != str(source) or record["generation"] != generation.name
            or not record["revision"].startswith(info["commit"]) or record["files"] != files
            or inventory(payload) != files):
        raise ValueError(f"Invalid previous recovery generation: {payload}")
    return payload


def pins(home, original, payload, files):
    info = journal.decode(original, "install.json")
    linked = info["mode"] == "link"
    origin = linked_source(home, info, files)
    actions = []
    for entry, dest, rel in destinations(info, home):
        old = entry["fp"]
        name = str(rel)
        children = {p[len(name)+1:]: fp for p, fp in files.items() if p.startswith(name + "/")}
        if not children and name not in files:
            raise ValueError(f"Missing payload for {dest}")
        if linked:
            if old != {"kind": "link", "target": str(origin / rel)}:
                raise ValueError(f"Unproven link: {dest}")
            new = {"kind": "link", "target": str(payload / rel)}
            actions.append(dict(kind="home.pin", args={"path": str(dest)}, before=old, after=new))
            entry["fp"] = new
        else:
            if children:
                expected = {"kind": "dir", "files": children}
                actual = {"kind": "dir", "files": inventory(dest, installed=True)}
            elif files[name].startswith("link:"):
                expected = {"kind": "link", "target": files[name][5:]}
                actual = {"kind": "link", "target": os.readlink(dest)}
            else:
                expected = {"kind": "file", "digest": files[name]}
                mode = journal.owned(dest).st_mode
                actual = {"kind": "file", "digest": digest(dest.read_bytes()) + ("+x" if mode & 0o111 else "")}
            if old != expected or actual != expected:
                raise ValueError(f"Changed installed copy: {dest}")
    updated = (json.dumps(info, indent=2) + "\n").encode() if linked else original
    if linked:
        actions.append(dict(kind="home.manifest", args={"path": str(home / "data/claudex/install.json")},
                            before={"sha256": digest(original)}, after={"sha256": digest(updated)}))
    return actions, updated


def inspect(action):
    path = Path(action["args"]["path"])
    journal.owned(path.parent, directory=True)
    if action["kind"] == "home.pin":
        if not path.is_symlink():
            raise ValueError(f"Missing installed link: {path}")
        value = {"kind": "link", "target": os.readlink(path)}
    else:
        journal.owned(path)
        value = {"sha256": digest(path.read_bytes())}
    for side in ("before", "after"):
        if value == action[side]:
            return side
    raise ValueError(f"Unexpected change: {path}")


def publish(action, reverse, original, updated):
    path = Path(action["args"]["path"])
    start, end = ("after", "before") if reverse else ("before", "after")

    def verify():
        if inspect(action) != start:
            raise ValueError(f"Changed during upgrade: {path}")

    if action["kind"] == "home.manifest":
        journal.atomic_write(path, original if reverse else updated, stat.S_IMODE(path.stat().st_mode), verify)
    else:
        tmp = path.with_name(".director-" + secrets.token_hex(16))
        tmp.symlink_to(action[end]["target"])
        try:
            verify()
            os.replace(tmp, path)
            journal.sync_directory(path.parent)
        finally:
            tmp.unlink(missing_ok=True)


def protect_metadata(git, source):
    """Keep local worktrees and handoffs hidden if the tracked ignore goes away."""
    meta = source / ".claudex"
    if not os.path.lexists(meta):
        return
    journal.owned(meta, directory=True)
    if git(source, "ls-files", "--", ".claudex"):
        raise ValueError(f"Tracked project metadata in {source}")
    common = Path(git(source, "rev-parse", "--path-format=absolute", "--git-common-dir"))
    journal.owned(common, directory=True)
    path = common / "info/exclude"
    path.parent.mkdir(exist_ok=True)
    journal.owned(path.parent, directory=True)

    def read():
        if not os.path.lexists(path):
            return None, 0o600
        mode = stat.S_IMODE(journal.owned(path).st_mode)
        return path.read_bytes(), mode

    original, mode = read()
    raw = original or b""
    if b"/.claudex/" not in raw.splitlines():
        newline = b"\r\n" if b"\r\n" in raw else b"\n"
        if raw and not raw.endswith(b"\n"):
            raw += newline

        def verify():
            if read() != (original, mode):
                raise ValueError(f"Exclude file changed: {path}")

        journal.atomic_write(path, raw + b"/.claudex/" + newline, mode, verify)
    git(source, "check-ignore", "-q", "--", ".claudex/")


def checkout(api, source):
    api["require_clone"](str(source))
    git = api["git"]
    branch = git(source, "branch", "--show-current")
    if not branch or git(source, "status", "--porcelain", "--untracked-files=no"):
        raise ValueError(f"Detached or modified checkout: {source}")
    hooks = Path(git(source, "rev-parse", "--absolute-git-dir")) / "claudex-install"
    if os.path.lexists(hooks):
        journal.owned(hooks)
        hook_state = digest(hooks.read_bytes())
    else:
        hook_state = None
    remote = git(source, "config", "--get", f"branch.{branch}.remote")
    # Compare the endpoint without recording possibly credential-bearing URLs.
    endpoint = "." if remote == "." else digest(git(source, "remote", "get-url", remote).encode())
    return dict(branch=branch, head=git(source, "rev-parse", "HEAD"),
                remote=remote, endpoint=endpoint, hooks=hook_state, identity=journal.identity(source),
                upstream=git(source, "rev-parse", "--symbolic-full-name", "@{upstream}"),
                tip=git(source, "rev-parse", "@{upstream}^{commit}"))


def prepare(home, api, request, retry, *, plan, rollback):
    data = home / "data/claudex"
    manifest = data / "install.json"
    root = data.parent / ".director-migration"
    marker = root / "active"
    git = api["git"]
    journal.owned(manifest)
    if os.path.lexists(root):
        if stat.S_IMODE(journal.owned(root, directory=True).st_mode) != 0o700:
            raise ValueError(f"Unsafe recovery directory: {root}")
    if os.path.lexists(root / "journal.json"):
        raise ValueError("Home migration already started. Use its recovery coordinator.")
    active = os.path.lexists(marker)
    if active:
        record = read_record(marker)
        if (not journal.same_identity(record["home"], journal.identity(home))
                or not journal.same_identity(record["data"], journal.identity(data))
                or not re.fullmatch("generation-[a-zA-Z0-9_-]+", record["generation"])):
            raise ValueError(f"Installation identity changed: {marker}")
        generation = root / record["generation"]
        journal.owned(generation, directory=True)
        if read_record(generation / "record.json") != record:
            raise ValueError("Upgrade record changed")
        backup = generation / "install.json"
        journal.owned(backup)
        original = backup.read_bytes()
        files = record["files"]
        if digest(original) != record["manifest"] or inventory(generation / "payload") != files:
            raise ValueError(f"Damaged recovery generation: {generation}")
    elif rollback:
        raise ValueError("No active upgrade preparation")
    else:
        original = manifest.read_bytes()
    info = journal.decode(original, manifest)
    source = Path(info["source"])
    if (not source.is_absolute() or source in root.parents or root in source.parents or source == root
            or data in source.parents or source == data
            or info.get("dirty") is not False or info.get("mode") not in ("copy", "link")
            or not re.fullmatch("[0-9a-f]{4,64}", info["commit"])
            or request.get("source", str(source)) != str(source)):
        raise ValueError(f"Unverified installation source: {source}")
    if not active:
        journal.owned(source, directory=True)
        state = checkout(api, source)
        revision = git(source, "rev-parse", "--verify", info["commit"] + "^{commit}")
        git(source, "merge-base", "--is-ancestor", revision, state["head"])
        git(source, "merge-base", "--is-ancestor", state["head"], state["tip"])
        target = request.get("target") or state["head"]
        if target != state["head"] and (target != state["tip"] or not api["namespace_change"](source, revision, target)):
            raise ValueError("The inspected upstream changed. Run update again.")
        if info["mode"] == "link" and revision != state["head"] and not api["namespace_change"](source, revision, state["head"]):
            raise ValueError("Linked checkout no longer matches the installed revision")
        if data.stat().st_dev != data.parent.stat().st_dev:
            raise ValueError("Cannot rename installation across devices")
        objects = blobs(source, revision)
        files = payload_files(objects)
        generation = root / ("generation-" + secrets.token_hex(16))
        record = dict(version=1, home=journal.identity(home), data=journal.identity(data), revision=revision,
                      generation=generation.name, manifest=digest(original), files=files, source=str(source),
                      checkout=state, target=target)
    if record["source"] != str(source) or request.get("target") not in (None, record["target"]):
        raise ValueError("Different upgrade already in progress")
    state, target = record["checkout"], record["target"]
    payload = generation / "payload"
    actions, updated = pins(home, original, payload, files)
    for action in actions:
        if inspect(action) != "before" and not active:
            raise ValueError(f"Unexpected installed target: {action['args']['path']}")
    if plan:
        print(json.dumps(dict(mode=info["mode"], source=str(source), installed=record["revision"],
                              target=target, links=max(0, len(actions)-1), active=active)))
        return

    def idle():
        api["require_idle"](data, no_sessions=True)

    idle()
    if not active:
        record["retry"] = str(retry(source, target))
        generation.mkdir(mode=0o700)
        freeze(payload, objects)
        journal.atomic_write(generation / "install.json", original, 0o600, lambda: None)
        journal.atomic_write(generation / "record.json", journal.encode(record), 0o600, lambda: None)

        def verify():
            if os.path.lexists(marker) or original != manifest.read_bytes() or checkout(api, source) != state:
                raise ValueError("Installation changed during preparation")

        journal.atomic_write(marker, journal.encode(record), 0o600, verify)
    log = generation / "pins"
    # Never point links back into a moved, missing or dirty checkout. A direct skip
    # can already be on the new revision even before the very first pin.
    reverse = rollback
    if rollback and actions:
        try:
            reverse = checkout(api, source)["head"] == record["revision"]
        except (ValueError, OSError):
            reverse = False
    if actions and (not reverse or os.path.lexists(log / "journal.json")):
        journal.run(log, scope="home", root=home, actions=actions, inspect=inspect, reverse=reverse, check=idle,
                    apply=lambda action, reverse: publish(action, reverse, original, updated))
    for action in actions:
        if inspect(action) != ("before" if reverse else "after"):
            raise ValueError(f"Incomplete recovery: {action['args']['path']}")
    if read_record(marker) != record or (not actions and manifest.read_bytes() != original):
        raise ValueError("Installation or transaction changed during preparation")
    if rollback:
        marker.unlink()
        journal.sync_directory(root)
        print("Preparation reversed." if reverse else "Checkout changed. Verified recovery links remain pinned.")
        return

    current = checkout(api, source)
    if current not in (state, {**state, "head": target}):
        raise ValueError("Checkout or upstream changed. Recovery generation retained.")
    if api["namespace_change"](source, record["revision"], target):
        protect_metadata(git, source)
    if current["head"] != target:
        idle()
        if checkout(api, source) != state:
            raise ValueError("Checkout changed before fast-forward")
        git(source, "merge", "--ff-only", "--no-overwrite-ignore", target)
        if git(source, "rev-parse", "HEAD") != target:
            raise ValueError("Unexpected revision after fast-forward")
    print(f"Prepared {record['revision']} in {generation}. Home and project data have not moved. "
          f"Recovery helper: {record['retry']}")
