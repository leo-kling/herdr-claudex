"""Exercise the UI sandbox paths without starting Herdr."""
import json
import os
import subprocess
from pathlib import Path


SCRIPT = Path(__file__).resolve().parents[1] / "scripts/ui-sandbox"


def sandbox_env(folder):
    env = dict(os.environ, DIRECTOR_UI_SANDBOX=str(folder), HC_SESSION="inherited",
               HC_TERMINAL_SOCKET="/inherited/socket", XDG_RUNTIME_DIR="/inherited/run")
    exports = subprocess.check_output([SCRIPT, "env"], env=env, text=True)
    values = subprocess.check_output(["bash", "-c", exports + """
        test -z "${HC_TERMINAL_SOCKET:-}" || exit 1
        printf '%s\\n' "$HOME" "$HERDR_APP_HOME" "$XDG_RUNTIME_DIR" "$HC_SESSION"
    """], env=env, text=True)
    home, app, runtime, session = values.splitlines()
    return Path(home), Path(app), Path(runtime), session


def test_long_sandbox_socket_paths(tmp_path):
    folder = tmp_path / ("long sandbox " + "é" * 60)
    home, app, runtime, session = sandbox_env(folder)
    assert home == folder.resolve() / "userhome"
    assert session != "inherited"
    assert runtime != Path("/inherited/run")
    assert (home, app, runtime, session) == sandbox_env(folder)
    assert runtime != sandbox_env(tmp_path / "other")[2]
    for path in (app / "herdr-app.sock", runtime / "herdr-core" / f"{session}.sock",
                 runtime / "herdr-core" / f"{session}.holder.12345678.sock"):
        assert len(os.fsencode(path)) <= 103
    assert not folder.exists()
    assert not runtime.parent.is_symlink()


def test_stop_only_removes_matching_link(tmp_path):
    folder = tmp_path / "sandbox"
    link = sandbox_env(folder)[2].parent
    env = dict(os.environ, DIRECTOR_UI_SANDBOX=str(folder))
    folder.mkdir()
    link.symlink_to(tmp_path)
    try:
        result = subprocess.run([SCRIPT, "stop"], env=env, capture_output=True, text=True)
        assert result.returncode == 1 and "does not belong" in result.stderr
        assert link.is_symlink() and folder.exists()
        link.unlink()
        link.symlink_to(folder.resolve())
        subprocess.run([SCRIPT, "stop"], env=env, check=True)
        assert not link.is_symlink() and not folder.exists()
    finally:
        link.unlink(missing_ok=True)


def test_director_sandbox_env(tmp_path):
    new = tmp_path / "new"
    env = dict(os.environ, DIRECTOR_UI_SANDBOX=str(new), DIRECTOR_CODEX="wrong", DIRECTOR_BIN="/wrong")
    out = subprocess.check_output([SCRIPT, "env"], env=env, text=True)
    assert f"export HOME={new.resolve()}/userhome" in out and "unset DIRECTOR_CODEX" in out
    assert f"export DIRECTOR_BIN={new.resolve()}/bin" in out


def start_without_herdr(tmp_path, check):
    """Run start with a stand-in Herdr: no window opens, so start always stops there at the latest."""
    stubs = tmp_path / "stubs"
    stubs.mkdir()
    for name, body in (("herdr-app", f'case "${{1:-}}" in check) {check} ;; esac'), ("hc", "exit 0")):
        (stubs / name).write_text(f"#!/bin/sh\n{body}\n")
        (stubs / name).chmod(0o755)
    folder = tmp_path / "sandbox"
    env = dict(os.environ, DIRECTOR_UI_SANDBOX=str(folder), PATH=f"{stubs}:{os.environ['PATH']}")

    def sandbox(*args):
        return subprocess.run([SCRIPT, *args], env=env, capture_output=True, text=True, timeout=120)

    first = sandbox("start", "--no-devs")
    assert first.returncode
    return folder, sandbox, first


def test_start_after_a_failed_start_points_to_stop(tmp_path):
    folder, sandbox, first = start_without_herdr(tmp_path, "exit 1")
    try:
        assert "install failed" in first.stderr
        again = sandbox("start", "--no-devs")
        assert again.returncode and "scripts/ui-sandbox stop" in again.stderr
        assert "choose an unused" not in again.stderr
    finally:
        assert sandbox("stop").returncode == 0
    assert not folder.exists()
    folder.mkdir()  # not a sandbox: nothing to stop
    assert "choose an unused" in sandbox("start").stderr


def test_sandbox_offers_the_newer_release(tmp_path):
    folder, sandbox, first = start_without_herdr(tmp_path, "exit 0")
    try:
        assert "could not confirm the window" in first.stderr, first.stderr
        env = dict(os.environ, HOME=str(folder / "userhome"), HERDR_APP_HOME=str((folder / "home").resolve()))
        update = SCRIPT.parents[1] / "mods/director/bin/director-update"
        result = json.loads(subprocess.check_output([update, "check", "--max-age", "0"], env=env, text=True))
        assert result["current"] == (SCRIPT.parents[1] / "VERSION").read_text().strip()
        assert result["available"] and result["error"] is None
        team = subprocess.check_output([update.with_name("director-team"), "--root", folder / "acme-shop", "list", "--json"],
                                       env=env, text=True)
        connect = [update.with_name("director-connect"), "--json"]
        rows = json.loads(subprocess.check_output([*connect, "list"], env=env, text=True))["connections"]
        assert [(r["provider"], r["state"], r["enabled"]) for r in rows] == [
            ("n8n", "ok", True), ("postgres", "failed", True), ("mcp", "ok", True), ("mcp", "unchecked", True), ("linear", "unchecked", True), ("http", "ok", False)]
        assert (folder / "home/data/director/secrets/shop-automations.json").exists()
        env.update(DIRECTOR_SECRETS="file", CODEX_HOME="", CLAUDE_CONFIG_DIR="")
        assert json.loads(subprocess.check_output([*connect, "check", "local-catalog"], env=env, text=True))["detail"].startswith("Shop tools 2.4.0 · 3 tools")
        found = json.loads(subprocess.check_output([*connect, "found"], env=env, text=True, cwd=folder / "acme-shop"))["servers"]
        assert [(r["name"], bool(r["problem"])) for r in found] == [("catalog", False), ("orders", False), ("reports", True)]
        members = json.loads(team)["members"]
        assert [m["active"] for m in members] == [True, True, True, False]
        assert [[a["engine"] for a in m["agents"]] for m in members] == [["claude", "acp:opencode", "codex"], ["claude"], [], ["agy"]]
    finally:
        assert sandbox("stop").returncode == 0
