"""Disposable migration inputs. No application, credentials, shared hooks or network."""
import hashlib
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
BASE = HERE / "baseline"
REVISION = json.loads((BASE / "install.json").read_text())["revision"]


def write(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(value if isinstance(value, str) else json.dumps(value, ensure_ascii=False) + "\n")
    path.chmod(0o600)


class Lab:
    kept = tempfile.TemporaryDirectory(prefix="director-migration-")
    TIMEOUT = 300  # a full install on a busy machine; only a hang takes longer

    def __init__(self, base):
        self.base = base
        self.home = base / "home"
        self.app = self.home / "Herdr app"
        self.data = self.app / "data/claudex"
        self.tools = self.home / "custom bin"
        self.skills = self.home / "custom skills"
        self.account = self.home / "Claude's account"
        self.root = base / "Démo project"
        self.meta = self.root / ".claudex"
        self.work = self.meta / "worktrees/trace"
        self.source = base / "old clone"
        self.core = base / "fake core"
        self.bin = base / "stub bin"
        for path in (self.bin, self.core, self.account, self.root):
            path.mkdir(parents=True)
        (self.bin / "python3").symlink_to(sys.executable)
        shutil.copyfile(HERE / "fake_hc.py", self.bin / "hc")
        (self.bin / "hc").chmod(0o700)
        write(self.bin / "herdr-app", '#!/bin/sh\ntest "$1" = check && test -f "$2/mod.json"\n')
        (self.bin / "herdr-app").chmod(0o700)
        self.env = dict(HOME=str(self.home), HERDR_APP_HOME=str(self.app), HC_SESSION="test-migration",
                        PATH=os.pathsep.join([str(self.bin), os.defpath]), MIGRATION_TEST_CORE=str(self.core),
                        DIRECTOR_BIN=str(self.tools), CLAUDE_SKILLS=str(self.skills),
                        GIT_CONFIG_NOSYSTEM="1", GIT_CONFIG_GLOBAL=os.devnull, GIT_ALLOW_PROTOCOL="file",
                        GIT_TERMINAL_PROMPT="0", GIT_AUTHOR_NAME="Fixture", GIT_COMMITTER_NAME="Fixture",
                        GIT_AUTHOR_EMAIL="test@example.invalid", GIT_COMMITTER_EMAIL="test@example.invalid")
        for key in ("CACHE", "CONFIG", "STATE", "DATA"):
            self.env["XDG_" + key + "_HOME"] = str(base / key.lower())
        self.env["XDG_RUNTIME_DIR"] = str(base / "runtime")
        (base / "runtime").mkdir(mode=0o700)

    def run(self, *args, cwd=None, **options):
        return subprocess.run(args, cwd=cwd or self.root, env=self.env, capture_output=True,
                              text=True, timeout=self.TIMEOUT, check=True, **options).stdout

    def git(self, *args, cwd=None):
        return self.run("git", *args, cwd=cwd).rstrip("\n")

    def fixture(self, name):
        raw = (BASE / (name + ".json")).read_text()
        # Substitute in JSON string literals, including keys and stringified store values.
        for marker, path in (("@ROOT@", self.root), ("@ACCOUNT@", self.account), ("@APP@", self.app)):
            raw = raw.replace(marker, json.dumps(str(path), ensure_ascii=False)[1:-1])
        return json.loads(raw)

    def seed(self):
        self.git("init", "-q", "-b", "main")
        write(self.root / "file", "base\n")
        self.git("add", "file")
        self.git("commit", "-qm", "base")
        write(self.root / ".git/info/exclude", "# keep\n/other/\n/.claudex/\n*.ignored\n")
        for slug in ("trace", "dr-beta"):
            self.git("worktree", "add", "-q", "-b", "claudex/" + slug, self.meta / "worktrees" / slug)
        self.git("branch", "--set-upstream-to=main", cwd=self.work)
        write(self.work / "file", "staged\n")
        self.git("add", "file", cwd=self.work)
        write(self.work / "file", "unstaged\n")
        write(self.work / "new", "untracked\n")
        write(self.work / "local.ignored", "ignored\n")
        write(self.meta / "tickets.json", self.fixture("tickets"))
        write(self.meta / "dev-number.lock", "")
        for name in ("lead-state.md", "learned.md", "memory.md", "runs/trace/brief.md", "runs/trace/log.txt"):
            write(self.meta / name, f"Keep {name} and historical claudex-dev text.\n")
        write(self.meta / "runs/trace/report.json", self.fixture("report"))
        write(self.meta / "runs/trace/audit notes.md", "# Evidence\n")
        for path, obj in self.fixture("home").items():
            write(self.app / path, obj)
        key = hashlib.sha256(str(self.root).encode()).hexdigest()
        write(self.data / "ticket-queue.json", self.fixture("queue"))
        write(self.data / "events" / (key + ".json"), self.fixture("events"))
        write(self.data / "inboxes" / key / "trace.json", self.fixture("inbox"))
        file = str(self.work / "file")
        prefix = hashlib.sha256(os.fsencode(file)).hexdigest()
        for revision in (1, 2):
            write(self.data / "drafts" / f"{prefix}.{revision}",
                  {"file": file, "base": "unstaged\n", "text": f"unsaved {revision}\n"})
        write(self.core / "core.json", self.fixture("core"))
        write(self.core / "terminals.json", [])

    made = {}  # name: the folders a first test made, kept for the next ones of this process

    def repositories(self, name, make, *args):
        """Run make(*args) once. It returns the folders it created, and later tests get a copy of them."""
        if name not in Lab.made:
            folders = make(*args)
            keep = Path(tempfile.mkdtemp(dir=Lab.kept.name))
            for folder in folders:
                if (folder / ".git").exists() or (folder / "HEAD").exists():
                    self.git("repack", "-adq", cwd=folder)
                shutil.copytree(folder, keep / folder.name, symlinks=True)
            Lab.made[name] = keep
        else:
            for folder in Lab.made[name].iterdir():
                shutil.copytree(folder, self.base / folder.name, symlinks=True)

    def fetch_old(self, revision):
        repo = HERE.parents[1]
        if subprocess.run(["git", "cat-file", "-e", revision + "^{commit}"], cwd=repo,
                          env=self.env, capture_output=True).returncode:
            pytest.skip("old installation requires local history at " + revision)
        origin = self.base / "origin.git"
        self.git("init", "-q", "--bare", "-b", "main", origin)
        self.git("fetch", "-q", "--depth=1", "--no-tags", repo, revision + ":refs/heads/main", cwd=origin)
        self.git("clone", "-q", "--no-local", origin, self.source)
        return origin, self.source

    def install(self, mode="copy", *, revision=REVISION):
        """Materialize the pinned Git object in a private clone, even after the source moves."""
        assert mode in ("copy", "link")
        self.repositories("old-" + revision, self.fetch_old, revision)
        self.git("remote", "set-url", "origin", self.base / "origin.git", cwd=self.source)
        self.git("update-index", "-q", "--refresh", cwd=self.source)
        assert self.git("rev-parse", "HEAD", cwd=self.source) == revision
        self.run("./install.sh", "--hooks", *(["--link"] if mode == "link" else []), cwd=self.source)
        return json.loads((self.data / "install.json").read_text())

    def git_inventory(self, work):
        """Capture Git state separately from file contents, without refreshing the index."""
        def query(*args):
            return self.git("--no-optional-locks", *args, cwd=work)

        return {
            "head": query("rev-parse", "HEAD"),
            "branch": query("branch", "--show-current"),
            "refs": query("for-each-ref", "--format=%(refname) %(objectname) %(upstream)", "refs/heads"),
            "worktrees": query("worktree", "list", "--porcelain", "-z"),
            "index": query("ls-files", "--stage", "-z"),
            "status": query("status", "--porcelain", "--ignored", "-z"),
        }

    def inventory(self, root):
        """Relative path -> (mode including type, symlink text or content digest)."""
        result = {}
        for path in root.rglob("*"):
            if ".git" in path.relative_to(root).parts:
                continue
            mode = path.lstat().st_mode
            value = None
            if stat.S_ISLNK(mode):
                value = os.readlink(path)
            elif stat.S_ISREG(mode):
                value = hashlib.sha256(path.read_bytes()).hexdigest()
            result[str(path.relative_to(root))] = (mode, value)
        return result


@pytest.fixture
def lab(tmp_path, monkeypatch):
    sandbox = Lab(tmp_path.resolve())
    for key in list(os.environ):
        if key.startswith(("HC_", "GIT_", "HERDR_", "XDG_", "CLAUDE", "CODEX_", "DIRECTOR_", "_DIRECTOR_")):
            monkeypatch.delenv(key)
    for key, value in sandbox.env.items():
        monkeypatch.setenv(key, value)
    monkeypatch.chdir(sandbox.root)
    sandbox.seed()
    return sandbox
