"""Both sides of the pull boundary, using the released updater and a local-only origin."""
import fcntl
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys

import pytest

REPO = Path(__file__).resolve().parents[2]
HELPER = REPO / "migration/upgrade.py"
PREPARATION = "ace38212ec579e0ec1d62d5d27f07994dbffdf94"


def failed(lab, *args, **kwargs):
    proc = subprocess.run(args, cwd=lab.source, env=lab.env, text=True, capture_output=True, timeout=lab.TIMEOUT, **kwargs)
    assert proc.returncode, proc.stdout
    assert "Traceback" not in proc.stderr, proc.stderr
    return proc.stderr


def publish(lab, *, rename, revision=None):
    # Synthetic post-rename commit in another checkout. Never touch the live clone or any remote.
    origin = lab.base / "origin.git"
    seed = lab.base / (revision or ("future" if rename else "preparation"))
    head = lab.git("rev-parse", "main", cwd=origin)
    lab.repositories(f"{seed.name} after {head}", commit_release, lab, origin, seed, rename, revision)
    lab.git("fetch", "-q", seed, "main:main", cwd=origin)
    return lab.git("rev-parse", "HEAD", cwd=seed)


def commit_release(lab, origin, seed, rename, revision):
    lab.git("clone", "--no-local", "-q", origin, seed)
    if revision:
        lab.git("fetch", "-q", "--depth=1", "--no-tags", REPO, revision, cwd=seed)
        lab.git("restore", "--source=" + revision, "--staged", "--worktree", "--",
                "install.sh", "hooks", "migration", "mods", "skill", "VERSION", cwd=seed)
    elif rename:
        # Use the actual moved sources. Simulate a later removal of the temporary tracked ignore.
        lab.git("rm", "-qr", "mods", "skill", cwd=seed)
        for name in ("migration", "hooks", "mods/director", "skill"):
            shutil.copytree(REPO / name, seed / name, dirs_exist_ok=True, symlinks=True,
                            ignore=shutil.ignore_patterns("__pycache__", "*.d.ts"))
        shutil.copy2(REPO / "install.sh", seed)
        (seed / ".gitignore").write_text("__pycache__/\n")
    else:
        # Freeze the last two-family updater, hook and installer, even as the new tree evolves.
        lab.git("fetch", "-q", "--depth=1", "--no-tags", REPO, PREPARATION, cwd=seed)
        lab.git("restore", "--source=" + PREPARATION, "--staged", "--worktree", "--",
                "install.sh", "hooks", "migration", "mods/claudex", "skill", cwd=seed)
    lab.git("add", ".", cwd=seed)
    lab.git("commit", "-qm", seed.name, cwd=seed)
    return [seed]


def preparation(lab, mode="link"):
    lab.install(mode)
    head = publish(lab, rename=False)
    lab.git("pull", "--ff-only", cwd=lab.source)
    lab.run("./install.sh", "--hooks", *(["--link"] if mode == "link" else []), cwd=lab.source)
    (lab.data / "ticket-queue.json").write_text('{"events":[]}')
    return head


def helper(lab):
    return next((lab.app / "data/.director-migration").glob("retry-*/upgrade.py"))


@pytest.mark.parametrize("mode", ["copy", "link"])
@pytest.mark.parametrize("skip", [True, False])
def test_pull_boundary_and_independent_retry(lab, mode, skip):
    if skip:
        lab.install(mode)
        (lab.data / "ticket-queue.json").write_text('{"events":[]}')
    else:
        preparation(lab, mode)
    head = lab.git("rev-parse", "HEAD", cwd=lab.source)
    manifest = lab.data / "install.json"
    old = json.loads(manifest.read_bytes())
    state = lab.source / ".git/claudex-install"
    hook = state.read_bytes()
    target = publish(lab, rename=True)
    metadata = lab.source / ".claudex"
    metadata.mkdir()
    (metadata / "tickets.json").write_text("keep")
    command = lab.tools / ("claudex-update" if skip else "director-update")
    message = failed(lab, command, "apply")
    assert "Maintenance required" in message and "--resume" in message
    assert lab.git("rev-parse", "HEAD", cwd=lab.source) == (target if skip else head)
    assert command.is_file() == (mode == "copy" or not skip)
    assert not (lab.data / "update.json").exists()
    assert not (lab.app / "data/director").exists()
    retry = helper(lab)
    assert str(retry) in message
    assert stat.S_IMODE(retry.parent.stat().st_mode) == 0o700
    assert stat.S_IMODE((retry.parent / "request.json").stat().st_mode) == 0o600
    args = (sys.executable, "-B", retry)
    plan = json.loads(lab.run(*args, "--plan"))
    assert plan["target"] == target and plan["installed"] == head
    assert not plan["active"] and plan["mode"] == mode
    for _ in range(2):
        lab.run(*args, "--resume")
        assert lab.git("rev-parse", "HEAD", cwd=lab.source) == target
        assert state.read_bytes() == hook
        assert command.is_file() and os.access(command, os.X_OK)
        assert (lab.app / "mods/claudex/bin/director-update").samefile(lab.app / "mods/claudex/bin/claudex-update")
        assert (lab.skills / "director/LEAD.md").read_bytes() == (lab.data / "lead/LEAD.md").read_bytes()
        assert (lab.account / "skills/director").samefile(lab.skills / "director")
        saved = json.loads(manifest.read_bytes())
        assert {k: v for k, v in old.items() if k != "files"} == {k: v for k, v in saved.items() if k != "files"}
        assert not (lab.app / "mods/director").exists()
        assert (metadata / "tickets.json").read_text() == "keep"
        lab.git("check-ignore", "-q", ".claudex/tickets.json", cwd=lab.source)
    assert "Upgrade in progress" in failed(lab, "./install.sh")
    result = lab.run("./install.sh", "--rollback", cwd=lab.source)
    if mode == "link":
        assert "remain pinned" in result and command.is_file()
        # A retained pin is provable on the next attempt without a reset.
        assert not json.loads(lab.run(*args, "--plan"))["active"]
    assert lab.git("rev-parse", "HEAD", cwd=lab.source) == target
    assert not (lab.app / "data/.director-migration/active").exists()


def test_link_pin_undo_no_bin_and_idle_guard(lab):
    preparation(lab)
    lab.run("./install.sh", "--link", "--no-bin", "--no-hooks", cwd=lab.source)
    before = lab.inventory(lab.data)
    original = os.readlink(lab.app / "mods/claudex")
    args = (sys.executable, "-B", HELPER)
    terms = lab.core / "terminals.json"
    terms.write_text(json.dumps([{"address": "t1", "state": "live", "labels": {"claudex.role": "lead"},
                                  "status": {"state": "idle"}}]))
    assert "session is running" in failed(lab, *args, "--resume")
    assert lab.inventory(lab.data) == before
    terms.write_text("[]")
    lab.run(*args, "--resume")
    assert not (lab.tools / "director-update").exists()
    assert not (lab.source / ".git/claudex-install").exists()
    assert original != os.readlink(lab.app / "mods/claudex")
    hook = lab.source / ".git/hooks/post-merge"
    assert not hook.exists()
    assert "Upgrade in progress" in failed(lab, lab.app / "mods/claudex/bin/director-update", "check")
    lab.run("./install.sh", "--rollback", cwd=lab.source)
    assert lab.inventory(lab.data) == before and os.readlink(lab.app / "mods/claudex") == original


def test_mixed_and_forged_locks_are_refused(lab):
    preparation(lab)
    gate = lab.app / "data/.director-install.lock"
    with gate.open("a") as first, (lab.data / "install.lock").open("a") as second:
        lab.env.update(_DIRECTOR_GATE_FD=str(second.fileno()), _DIRECTOR_LOCK_FD=str(first.fileno()))
        assert "Wrong installation lock" in failed(lab, "./install.sh", pass_fds=(first.fileno(), second.fileno()))
        # Old updater already holds the movable lock while a new client owns the gate.
        # Taking the gate in the child would deadlock.
        del lab.env["_DIRECTOR_GATE_FD"]
        lab.env["_DIRECTOR_LOCK_FD"] = str(second.fileno())
        fcntl.flock(first, fcntl.LOCK_EX)
        fcntl.flock(second, fcntl.LOCK_EX)
        assert "After it exits" in failed(lab, "./install.sh", pass_fds=(second.fileno(),))


def test_direct_manual_skip_and_hook_review(lab):
    preparation(lab)
    before = (lab.data / "install.json").read_bytes()
    target = publish(lab, rename=True)
    proc = subprocess.run(["git", "pull", "--ff-only"], cwd=lab.source, env=lab.env, text=True,
                          capture_output=True, check=True, timeout=lab.TIMEOUT)
    assert "nothing was run" in proc.stderr
    assert "Maintenance required" in failed(lab, "./install.sh")
    assert (lab.data / "install.json").read_bytes() == before
    assert not (lab.app / "data/director").exists()
    retry = helper(lab)
    lab.run(sys.executable, "-B", retry, "--resume")
    assert lab.git("rev-parse", "HEAD", cwd=lab.source) == target
    lab.source.rename(lab.base / "unavailable")
    assert "remain pinned" in lab.run(sys.executable, "-B", retry, "--rollback")
    assert (lab.tools / "director-update").is_file()


@pytest.mark.parametrize("problem", ["tamper", "dirty", "detached", "foreign", "both", "symlink", "edited-copy"])
def test_preflight_leaves_uncertain_installation_alone(lab, problem):
    lab.install("copy" if problem == "edited-copy" else "link")
    if problem == "tamper":
        path = lab.data / "install.json"
        info = json.loads(path.read_bytes())
        next(f for f in info["files"] if f["label"] == "mods/claudex")["fp"]["target"] = str(lab.home)
        path.write_text(json.dumps(info))
    elif problem == "dirty":
        (lab.source / "VERSION").write_text("dirty")
    elif problem == "detached":
        lab.git("checkout", "--detach", cwd=lab.source)
    elif problem == "foreign":
        tool = lab.tools / "director-update"
        tool.unlink()
        tool.symlink_to(lab.home)
    elif problem == "both":
        (lab.app / "data/director").mkdir()
    elif problem == "symlink":
        (lab.app / "data/.director-migration").symlink_to(lab.account)
    else:
        (lab.app / "mods/claudex/main.js").write_text("edited")
    before = lab.inventory(lab.home)
    failed(lab, sys.executable, "-B", HELPER, "--plan")
    assert lab.inventory(lab.home) == before
    failed(lab, sys.executable, "-B", HELPER, "--resume")
    after = lab.inventory(lab.home)
    assert {k: after[k] for k in before} == before
    assert not (lab.app / "data/.director-migration/active").exists()


@pytest.mark.parametrize("undo", [False, True])
def test_interrupted_pin_reconciles_real_links(lab, undo):
    lab.install("link")
    original = (lab.data / "install.json").read_bytes()
    # Terminate after the first symlink replacement but before its completion checkpoint.
    code = """
import os, sys
sys.path.insert(0, sys.argv[1])
import upgrade
publish = upgrade.recovery.publish
def crash(*args, **kwargs):
    publish(*args, **kwargs)
    os._exit(73)
upgrade.recovery.publish = crash
sys.argv = ["upgrade.py", "--resume"]
upgrade.main()
"""
    proc = subprocess.run([sys.executable, "-B", "-c", code, str(HELPER.parent)], cwd=lab.source,
                          env=lab.env, capture_output=True, timeout=lab.TIMEOUT)
    assert proc.returncode == 73, proc.stderr
    retry = helper(lab)
    if not undo:
        lab.run(sys.executable, "-B", retry, "--resume")
        assert original != (lab.data / "install.json").read_bytes()
    lab.run(sys.executable, "-B", retry, "--rollback")
    assert original == (lab.data / "install.json").read_bytes()
    for entry in json.loads(original)["files"]:
        assert os.readlink(entry["path"]) == entry["fp"]["target"]


def test_recovery_refuses_modified_generation(lab):
    lab.install("link")
    lab.run(sys.executable, "-B", HELPER, "--resume")
    file = (lab.app / "mods/claudex/main.js").resolve()
    file.chmod(0o600)
    file.write_text("changed")
    before = lab.inventory(lab.home)
    for mode in ("--resume", "--rollback"):
        assert "Damaged recovery generation" in failed(lab, sys.executable, "-B", helper(lab), mode)
    assert lab.inventory(lab.home) == before


def test_gate_serializes_updates_and_preserves_old_lock_inode(lab):
    preparation(lab)
    gate = lab.app / "data/.director-install.lock"
    lock = lab.data / "install.lock"
    original = lock.stat().st_ino
    with gate.open("a") as first:
        fcntl.flock(first, fcntl.LOCK_EX)
        proc = subprocess.Popen([lab.tools / "director-update", "check"], cwd=lab.source,
                                env=lab.env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            with pytest.raises(subprocess.TimeoutExpired):
                proc.wait(timeout=0.4)
            # Simulate another coordinator completing its directory rename under the gate.
            lab.data.rename(lab.app / "data/director")
        finally:
            fcntl.flock(first, fcntl.LOCK_UN)
            stdout, stderr = proc.communicate(timeout=10)
    assert proc.returncode and b"Director data already exists" in stderr and not stdout
    assert (lab.app / "data/director/install.lock").stat().st_ino == original
    assert not lab.data.exists()


def test_stale_inspected_revision_is_not_merged(lab):
    head = preparation(lab)
    publish(lab, rename=True)
    assert "Maintenance required" in failed(lab, lab.tools / "director-update", "apply")
    lab.git("commit", "--allow-empty", "-qm", "later", cwd=lab.base / "future")
    lab.git("fetch", "-q", lab.base / "future", "main:main", cwd=lab.base / "origin.git")
    lab.git("fetch", "-q", cwd=lab.source)
    message = failed(lab, sys.executable, "-B", helper(lab), "--resume")
    assert "inspected upstream changed" in message
    assert lab.git("rev-parse", "HEAD", cwd=lab.source) == head
    assert not (lab.app / "data/.director-migration/active").exists()
