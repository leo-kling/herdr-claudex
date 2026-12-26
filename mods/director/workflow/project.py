"""What a project says about itself, so that an example has less to fill in: its test command, its GitHub repository, its
main branch, and this machine's time zone. It only reads files and Git: nothing of the project is run."""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

from .n8n import timezone_name

MISE = ("mise.toml", ".mise.toml", "mise/config.toml", ".mise/config.toml", ".config/mise.toml", ".config/mise/config.toml")
MISE_TASKS = ("mise-tasks", ".mise-tasks", "mise/tasks", ".mise/tasks", ".config/mise/tasks")
LOCKS = (("pnpm-lock.yaml", "pnpm test"), ("yarn.lock", "yarn test"), ("bun.lock", "bun run test"), ("bun.lockb", "bun run test"))
REMOTE = re.compile(r"(?:https://(?:[^/@\s]+@)?github\.com/|(?:ssh://)?git@github\.com[:/])([\w.-]+/[\w.-]+?)(?:\.git)?/?")


def read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8")[:1_000_000]
    except (OSError, ValueError):
        return ""


def mise_task(root: Path, name: str) -> bool:
    """A task of mise (https://mise.jdx.dev), in its TOML or as a file."""
    for text in filter(None, (read(root / path) for path in MISE)):
        section = ""
        for line in text.splitlines():
            head = re.match(r"\s*\[([^\[\]]+)\]", line)
            if head:
                section = re.sub(r"[\s\"']", "", head[1])
                if section == f"tasks.{name}":
                    return True
            elif re.match({"tasks": rf"\s*[\"']?{name}[\"']?\s*[.=]", "": rf"\s*tasks\.{name}\s*[.=]"}.get(section, "(?!)"), line):
                return True
    return any((root / folder / name).is_file() for folder in MISE_TASKS)


def npm_test(root: Path) -> str | None:
    try:
        package = json.loads(read(root / "package.json"))
        script = package["scripts"]["test"]
    except (ValueError, KeyError, TypeError):
        return None
    if not isinstance(script, str) or "no test specified" in script:  # what npm init writes
        return None
    chosen = str(package.get("packageManager") or "").split("@")[0]
    return next((run for lock, run in LOCKS if (root / lock).is_file() or run.split()[0] == chosen), "npm test")


def pytest(root: Path) -> str | None:
    if not ((root / "pytest.ini").is_file() or (root / "conftest.py").is_file() or "[tool.pytest" in read(root / "pyproject.toml")
            or any((root / "tests").glob("test_*.py"))):
        return None
    return "uv run pytest" if (root / "uv.lock").is_file() else "poetry run pytest" if (root / "poetry.lock").is_file() else "python3 -m pytest"


def test_command(root: Path) -> str | None:
    """The command that a developer of this project would type."""
    for name in ("test", "check"):
        if mise_task(root, name):
            return f"mise run {name}"
    found = npm_test(root)
    if found:
        return found
    rules = "\n".join(read(root / name) for name in ("GNUmakefile", "makefile", "Makefile"))
    for name in ("test", "check"):
        if re.search(rf"^{name}\s*:(?!=)", rules, re.M):
            return f"make {name}"
    return pytest(root)


def git(root: Path, *args: str) -> str:
    try:
        done = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True, check=False, timeout=10)
    except (OSError, subprocess.TimeoutExpired):
        return ""
    return done.stdout.strip() if done.returncode == 0 else ""


def repository(root: Path) -> str | None:
    """owner/name on GitHub: of origin, else of the first remote that is there."""
    rows = [line.split(None, 1) for line in git(root, "config", "--get-regexp", r"^remote\..*\.url$").splitlines()]
    rows = sorted((r for r in rows if len(r) == 2), key=lambda r: r[0] != "remote.origin.url")
    return next((match[1] for match in (REMOTE.fullmatch(url.strip()) for _, url in rows) if match), None)


def main_branch(root: Path) -> str | None:
    """The branch that origin calls its main one, else main or master when there is one."""
    known = git(root, "symbolic-ref", "--short", "refs/remotes/origin/HEAD").partition("/")[2]
    found = known or next((b for b in ("main", "master") if git(root, "rev-parse", "--verify", "-q", f"refs/heads/{b}")), "")
    return found if re.fullmatch(r"[\w][\w./-]*", found) else None


def facts(root: Path | None) -> dict[str, str]:
    """What is known, by the name an example uses for it."""
    if not root:
        return {}
    found = {"test": test_command(root), "repository": repository(root), "branch": main_branch(root), "timezone": timezone_name()}
    return {key: value for key, value in found.items() if value}


def gh_ready() -> bool:
    """Whether GitHub's own command is here and signed in. It asks nobody: gh only looks for its key."""
    if not shutil.which("gh"):
        return False
    try:
        return subprocess.run(["gh", "auth", "token", "--hostname", "github.com"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                              stderr=subprocess.DEVNULL, check=False, timeout=5).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False
