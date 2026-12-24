"""GitHub CI entirely offline. The only gh on the test path is our stand-in."""
import json
import os
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from types import SimpleNamespace

import pytest

BIN = Path(__file__).resolve().parents[1] / "mods/director/bin"
SHA, OTHER = "a" * 40, "b" * 40
PR = "https://github.com/acme/shop/pull/42"
LINK = "https://github.com/acme/shop/actions/runs/10/job/1"


def check(run=1, conclusion="failure", **fields):
    return dict(id=run, status="completed" if conclusion else "in_progress", conclusion=conclusion,
                name="unit tests", html_url=LINK, head_sha=SHA, **fields)


@pytest.fixture
def ci(tmp_path, monkeypatch):
    root, data = tmp_path / "project", tmp_path / "home/data/director"
    root.mkdir()
    data.mkdir(parents=True)
    (tmp_path / "git").symlink_to(shutil.which("git"))
    (tmp_path / "python3").symlink_to(sys.executable)
    (tmp_path / "cat").symlink_to(shutil.which("cat"))
    (tmp_path / "sh").symlink_to(shutil.which("sh"))
    monkeypatch.setenv("PATH", str(tmp_path))
    monkeypatch.setenv("HERDR_APP_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", os.devnull)
    subprocess.run(["git", "init", "-q", root], check=True)
    subprocess.run(["git", "-C", root, "remote", "add", "origin", "git@github.com:acme/shop.git"], check=True)
    gh = tmp_path / "gh"
    gh.write_text("""#!/bin/sh
echo "$*" >> calls
case "$1 $2" in
  'auth status') test ! -f logged-out ;;
  'api repos/acme/shop/pulls/42') cat pull ;;
  'api repos/acme/shop/commits/'*)
    if test -f replace; then sh replace || exit 1; fi
    cat checks ;;
  *) exit 2 ;;
esac
""")
    gh.chmod(0o755)
    (root / "pull").write_text(json.dumps({"head": {"sha": SHA}}))

    def ticket(*args):
        return subprocess.check_output([BIN / "director-ticket", "--root", root, *args], text=True)

    def watch(cmd="ci", *args):
        return json.loads(subprocess.check_output([BIN / "director-watch", cmd, "--root", root,
                                                   "--data", data, "--devs", "[]", *args], timeout=10))

    def settings(enabled=True, wake=True):
        (data / "state.json").write_text(json.dumps({"projects": {
            str(root): {"lead": {"follow_ci": enabled, "watch": wake}}}}))

    def due():
        path = next((data / "events").glob("*.json"))
        events = json.loads(path.read_text())
        for entry in events["watch"]["ci"].values():
            entry["next_at"] = 0
        path.write_text(json.dumps(events))
        return events["watch"]["ci"]

    def checks(*runs):
        (root / "checks").write_text(json.dumps([{"check_runs": list(runs)}]))

    def show():
        return json.loads(ticket("show", "T-1", "--json"))

    ticket("add", "Fix", "--status", "review")
    return SimpleNamespace(root=root, data=data, ticket=ticket, watch=watch, settings=settings,
                           due=due, checks=checks, show=show, gh=gh)


def test_opt_in_and_registration(ci):
    original = ci.show()
    ci.ticket("ci", "T-1", "--revision", SHA.upper(), "--pr", PR)
    registered = ci.show()
    assert registered.pop("ci")["revision"] == SHA and registered == original
    assert ci.watch() == {"enabled": False}
    for enabled, wake in [(False, True), ("true", True), (True, False)]:
        ci.settings(enabled, wake)
        assert not ci.watch()["enabled"]
        assert not ci.watch("scan").get("ci_due")
    assert not (ci.root / "calls").exists()
    for args in [("HEAD",), (SHA, "--pr", "https://github.com.evil/acme/shop/pull/1")]:
        with pytest.raises(subprocess.CalledProcessError):
            ci.ticket("ci", "T-1", "--revision", *args)
    assert ci.show()["ci"]["pr"] == PR


def test_pending_then_new_failures_dedup_final_and_close(ci):
    ci.settings()
    ci.ticket("set", "T-1", "--ci-revision", SHA, "--ci-pr", PR, "--by", "user")
    ci.checks()
    assert ci.watch("scan")["ci_due"]
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda _: ci.watch(), range(4)))
    assert ci.show()["ci"]["state"] == "pending"
    calls = (ci.root / "calls").read_text()
    assert calls.count("check-runs") == 1 and calls.count("pulls/42") == 1
    assert "auth status --hostname github.com" in calls and SHA in calls
    assert "ci_due" not in ci.watch("scan")
    ci.due()
    ci.checks(check(), check(2, None), dict(check(3), head_sha=OTHER))
    ci.watch()
    batch = ci.watch("scan", "--claim")
    event, = batch["events"]
    assert (event["kind"], event["sha"], event["name"], event["link"]) == ("ci-failed", SHA, "unit tests", LINK)
    assert ci.show()["ci"]["state"] == "failed" and not ci.show()["ci"]["final"]
    assert LINK in ci.ticket("show", "T-1")
    ci.watch("ack", "--token", batch["token"])
    ci.ticket("ci", "T-1", "--revision", SHA, "--pr", PR)
    ci.due()
    ci.watch()
    assert ci.watch("scan", "--claim")["pending"] == 0
    ci.checks(check(), check(2, "timed_out"))
    ci.due()
    ci.watch()
    assert ci.show()["ci"]["final"]
    event, = ci.watch("scan", "--claim")["events"]
    assert event["instance"] == "2"
    ci.due()
    ci.watch()
    assert (ci.root / "calls").read_text().count("check-runs") == 4
    ci.ticket("done", "T-1")
    assert not ci.watch("scan")["pending"]
    assert ci.show()["ci"]["failures"][0]["link"] == LINK


def test_stale_ticket_or_pr_and_in_flight_revision_change(ci):
    ci.settings()
    ci.ticket("ci", "T-1", "--revision", SHA, "--pr", PR)
    ci.checks(check())
    (ci.root / "pull").write_text(json.dumps({"head": {"sha": OTHER}}))
    ci.watch()
    assert ci.show()["ci"]["final"] and not ci.watch("scan")["pending"]
    ci.ticket("ci", "T-1", "--revision", SHA)
    (ci.root / "replace").write_text(f'"{BIN}/director-ticket" ci T-1 --revision {OTHER} >/dev/null')
    ci.watch()
    assert ci.show()["ci"]["revision"] == OTHER and ci.show()["ci"]["checked_at"] is None
    assert not ci.watch("scan")["pending"]
    (ci.root / "replace").unlink()
    ci.checks(dict(check(), head_sha=OTHER, html_url="file:///tmp/evil"))
    ci.watch()
    assert ci.show()["ci"]["failures"][0]["link"].startswith("https://github.com/acme/shop/commit/")
    ci.ticket("ci", "T-1", "--revision", SHA)
    assert not ci.watch("scan", "--claim")["pending"]


def test_backoff_auth_origin_expiry_and_stop(ci):
    ci.settings()
    ci.ticket("ci", "T-1", "--revision", SHA)
    (ci.root / "logged-out").touch()
    ci.watch()
    ci.watch()
    assert ci.show()["ci"]["state"] == "not_followed"
    assert (ci.root / "calls").read_text().splitlines() == ["auth status --hostname github.com"]
    assert next(iter(ci.due().values()))["delay"] == 240
    subprocess.run(["git", "-C", ci.root, "remote", "set-url", "origin", "https://github.com.bad/owner/repo"], check=True)
    ci.watch()
    assert next(iter(ci.due().values()))["delay"] == 480
    path = ci.root / ".director/tickets.json"
    store = json.loads(path.read_text())
    store["tickets"][0]["ci"]["started_at"] = "2024-01-01T00:00:00Z"
    path.write_text(json.dumps(store))
    ci.watch()
    assert ci.show()["ci"]["final"]
    ci.ticket("ci", "T-1", "--revision", OTHER)
    ci.ticket("done", "T-1")
    ci.watch()
    assert ci.show()["ci"]["final"]
    assert (ci.root / "calls").read_text().count("auth") == 1


def test_polling_continues_after_the_clock_moves_back(ci):
    ci.settings()
    ci.ticket("ci", "T-1", "--revision", SHA)
    ci.checks(check(conclusion=None))
    ci.watch()
    path = next((ci.data / "events").glob("*.json"))
    events = json.loads(path.read_text())
    target, = events["watch"]["ci"].values()
    assert "ci_due" not in ci.watch("scan")  # the current reservation holds
    target["next_at"] += 86400
    path.write_text(json.dumps(events))
    assert ci.watch("scan")["ci_due"]


def test_shared_target_passed_and_paused(ci):
    ci.settings()
    ci.ticket("add", "Other", "--status", "review")
    for tid in ("T-1", "T-2"):
        ci.ticket("ci", tid, "--revision", SHA)
    ci.ticket("set", "T-1", "--paused", "yes")
    ci.checks(check(1, "success"), check(2, "skipped"))
    ci.watch()
    assert ci.show()["ci"]["checked_at"] is None
    assert json.loads(ci.ticket("show", "T-2", "--json"))["ci"]["state"] == "passed"
    ci.ticket("set", "T-1", "--paused", "no")
    ci.due()
    ci.watch()
    assert ci.show()["ci"]["state"] == "passed"
    assert not ci.watch("scan")["pending"]


def test_missing_gh_and_disabled_board_never_claim_pending(ci):
    ci.settings()
    registered = json.loads(ci.ticket("ci", "T-1", "--revision", SHA))
    assert registered["enabled"] and registered["state"] == "pending"
    ci.settings(False)
    board = json.loads(ci.ticket("board", "--queue", ci.data / "ticket-queue.json"))
    assert board["tickets"][0]["ci"]["state"] == "not_followed"
    ci.settings()
    ci.gh.unlink()
    ci.watch()
    assert ci.show()["ci"]["state"] == "not_followed"
    assert not ci.watch("scan", "--claim")["pending"]


def test_disable_during_fetch_and_closed_ticket_reject_result(ci):
    ci.settings()
    ci.ticket("ci", "T-1", "--revision", SHA)
    ci.checks(check())
    (ci.root / "replace").write_text(f'echo "{{}}" > "{ci.data}/state.json"')
    assert ci.watch() == {"enabled": False}
    assert ci.show()["ci"]["checked_at"] is None
    ci.settings()
    ci.due()
    (ci.root / "replace").write_text(f'"{BIN}/director-ticket" done T-1')
    ci.watch()
    assert ci.show()["ci"]["final"] and ci.show()["ci"]["checked_at"] is None
    assert not ci.watch("scan", "--claim")["pending"]


def test_matching_non_origin_remote_and_shared_lookup(ci):
    ci.settings()
    subprocess.run(["git", "-C", ci.root, "remote", "rename", "origin", "upstream"], check=True)
    subprocess.run(["git", "-C", ci.root, "remote", "add", "origin", "https://github.com/me/fork.git"], check=True)
    ci.ticket("add", "Second task", "--status", "review")
    for tid in ("T-1", "T-2"):
        ci.ticket("ci", tid, "--revision", SHA, "--pr", PR)
    ci.checks(check())
    ci.watch()
    assert (ci.root / "calls").read_text().count("check-runs") == 1
    assert {e["id"] for e in ci.watch("scan", "--claim")["events"]} == {"T-1", "T-2"}


def test_mismatched_pr_never_contacts_github(ci):
    ci.settings()
    ci.ticket("ci", "T-1", "--revision", SHA, "--pr", "https://github.com/elsewhere/shop/pull/42")
    ci.watch()
    assert ci.show()["ci"]["state"] == "not_followed"
    assert not (ci.root / "calls").exists()
