"""Feed activity uses hc events and manages lead helper terminals without reporting on its own pane."""
import json
import os
from pathlib import Path
import re
import runpy
import subprocess
import sys
import textwrap
import time

ACTIVITY = Path(__file__).resolve().parents[1] / "mods/director/activity.py"
MOD = runpy.run_path(str(ACTIVITY))
monitor = MOD["monitor"]
desired_helpers = MOD["desired_helpers"]
unique_name = MOD["unique_name"]
update = MOD["update"]


def terminal(address, state="idle", name="", **labels):
    return {"address": address, "state": "live", "name": name, "labels": labels,
            "reported": bool(state), "status": {"state": state} if state else None}


def dev(address, state="working", project="/repo", number="", slug="", name=""):
    labels = {"director.role": "dev", "director.project": project}
    if number:
        labels["director.number"] = number
    if slug:
        labels["director.slug"] = slug
    return terminal(address, state, name=name or (f"dr-{slug}" if slug else ""), **labels)


def lead(tab="tab", state="idle", address="t1"):
    return terminal(address, state, **{"director.marker": "director-lead-1", "herdr.tab": tab})


def helper(address, parent="t1", tab="tab", watcher="old-1", target="t2", name="dev1-a"):
    return dict(
        terminal(address, "working", name=name, **{
            "director.role": "activity",
            "director.tab": tab,
            "director.watcher": watcher,
            "director.for": target,
        }),
        parent=parent,
    )


def event(address, kind, /, **data):
    return {"method": "event", "params": {"terminal": address, "type": kind, "data": data}}


class FakeManager:
    def __init__(self):
        self.states = []

    def sync(self, desired, live, lead_addr, is_snapshot=False):
        self.states.append((lead_addr, {k: (v.lead, v.base_name, v.message) for k, v in desired.items()}))


def trace(capsys, messages):
    mgr = FakeManager()
    monitor(map(json.dumps, messages), "tab", "/repo", manager=mgr)
    assert capsys.readouterr().out == ""
    return mgr.states


def test_working_lead_never_creates_helpers(capsys):
    states = trace(capsys, [
        {"terminals": [lead(state="working")]},
        event("t1", "status", status={"state": "working"}, records={"shell": {"state": "working"}}),
        event("t2", "created", **dict(terminal("t2", None), parent="t1")),
        event("t3", "created", **dev("t3", number="1", slug="alpha")),
    ])
    assert states
    assert all(desired == {} for _, desired in states)


def test_per_dev_helpers_and_only_working_state(capsys):
    states = trace(capsys, [
        {"terminals": [
            lead(),
            dev("t2", "working", number="1", slug="alpha"),
            dev("t3", "blocked", number="2", slug="beta"),
            dev("t4", "done", number="3", slug="gamma"),
            dev("t5", "idle", number="4", slug="delta"),
            dev("t6", "error", number="5", slug="eps"),
        ]},
        event("t3", "status", status={"state": "working"}),
        event("t2", "status", status={"state": "blocked"}),
        event("t3", "finished"),
    ])
    assert list(states[0][1]) == ["t2"]
    assert states[0][1]["t2"][1] == "dev1-alpha"
    assert "Dev #1 (alpha)" in states[0][1]["t2"][2]
    assert "Dev team column" in states[0][1]["t2"][2]
    assert list(states[1][1]) == ["t2", "t3"]
    assert states[1][1]["t3"][1] == "dev2-beta"
    assert list(states[2][1]) == ["t3"]
    assert states[3][1] == {}


def test_yields_to_lead_and_resumes_for_devs_or_background(capsys):
    for worker, key, expected_name in (
        (dev("t2", number="1", slug="fix"), "t2", "dev1-fix"),
        (dict(terminal("t2", None), parent="t1"), "background", "background-t1"),
    ):
        states = trace(capsys, [
            {"terminals": [lead(), worker]},
            event("t1", "status", status={"state": "working"}),
            event("t1", "status", status={"state": "done"}),
            event("t2", "finished"),
        ])
        assert list(states[0][1]) == [key]
        assert states[0][1][key][1] == expected_name
        assert states[1][1] == {}
        assert list(states[2][1]) == [key]
        assert states[3][1] == {}


def test_generic_helper_only_when_no_dev_is_working(capsys):
    states = trace(capsys, [
        {"terminals": [lead(), dict(terminal("t2", None), parent="t1")]},
        event("t3", "created", **dev("t3", number="2", slug="two")),
        event("t3", "status", status={"state": "done"}),
        event("t2", "finished"),
    ])
    assert list(states[0][1]) == ["background"]
    assert list(states[1][1]) == ["t3"]
    assert list(states[2][1]) == ["background"]
    assert states[3][1] == {}


def test_helpers_never_keep_themselves_alive(capsys):
    states = trace(capsys, [
        {"terminals": [lead(), helper("t9")]},
        event("t1", "status", status={"state": "idle"}, records={}),
        event("t10", "created", **helper("t10", target="background")),
    ])
    assert all(desired == {} for _, desired in states)


def test_no_lead_means_no_helpers(capsys):
    states = trace(capsys, [
        {"terminals": [dev("t2", number="1", slug="orphan")]},
        {"terminals": [lead("other", "working"), dev("t2", number="1", slug="orphan")]},
        {"terminals": [dict(lead(state="idle"), address="remote/t1"), dev("t2", number="1", slug="orphan")]},
    ])
    assert states == [(None, {}), (None, {}), (None, {})]


def test_project_switch_and_local_only(capsys):
    other = dev("t3", project="/repo/other", number="1", slug="sub")
    states = trace(capsys, [
        {"terminals": [
            lead(),
            dev("remote/t2", number="9", slug="rem"),
            other,
            dict(dev("t4", number="8", slug="dead"), state="finished"),
            terminal("t5", "working"),
        ]},
        event("t1", "labels", labels={**lead()["labels"], "director.project": "/repo/other"}),
        event("t3", "labels", labels={"director.role": "dev", "director.project": "/outside"}),
        event("t3", "status", status={"state": "working"}),
        {"terminals": [lead(), dev("t8", number="3", slug="ok")]},
        {"terminals": []},
    ])
    assert states[0][1] == {}
    assert list(states[1][1]) == ["t3"]
    assert states[2][1] == {}
    assert states[3][1] == {}
    assert list(states[4][1]) == ["t8"]
    assert states[5] == (None, {})


def test_background_work_and_split_marker_before_labels(capsys):
    split = dict(terminal("t1", **{"herdr.tab": "tab"}), argv=["bash", "-c", "run", "director-lead-1"])
    states = trace(capsys, [
        {"terminals": [split, dict(terminal("t2", None), parent="t1")]},
        event("t2", "status", reported=True, status=None),
        event("t1", "status", status={"state": "idle"}, records={"shell": {"state": "working"}}),
        event("t1", "status", status={"state": "idle"}, records={}),
        event("t3", "created", **dict(terminal("t3", "idle"), parent="t1")),
        event("t3", "status", status={"state": "working"}),
        event("t3", "removed"),
        event("t4", "created", **dict(dev("t4", project="/elsewhere"), parent="t1")),
        event("t1", "labels", labels={"herdr.tab": "elsewhere"}),
    ])
    assert [list(d) for _, d in states] == [
        ["background"], [], ["background"], [], [], ["background"], [], [], [],
    ]


def test_unique_name_constraints():
    assert unique_name("dev1-feed-helper", set()) == "dev1-feed-helper"
    assert unique_name("dev1-feed-helper", {"dev1-feed-helper"}) == "dev1-feed-helper-2"
    long_name = unique_name("dev12-" + "a" * 40, {"dev12-" + "a" * 26})
    assert re.fullmatch(r"[a-z0-9_-]{1,32}", long_name)
    assert long_name.endswith("-2")
    assert unique_name("DEV 1/Weird Name!!", set()) == "dev-1-weird-name"
    assert unique_name("dev1-a", set(), attempt=1) == "dev1-a-2"


def test_dev_label_fallbacks():
    live = {}
    update(live, {"terminals": [
        lead(),
        dev("t2", number="1"),
        dev("t3", slug="only-slug"),
        dev("t4", name="dr-from-name"),
        dev("t5"),
    ]})
    _, desired = desired_helpers(live, "tab", "/repo")
    assert {k: v.base_name for k, v in desired.items()} == {
        "t2": "dev1",
        "t3": "dev-only-slug",
        "t4": "dev-from-name",
        "t5": "dev-t5",
    }


def _fake_hc(tmp_path):
    log = tmp_path / "hc.log"
    counter = tmp_path / "seq"
    counter.write_text("100")
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    script = bin_dir / "hc"
    script.write_text(textwrap.dedent(f"""\
        #!/usr/bin/env python3
        import json, sys
        from pathlib import Path

        args = sys.argv[1:]
        log = Path({str(log)!r})
        with log.open("a") as f:
            f.write(json.dumps(args) + "\\n")
        if args[0] == "run":
            seq_file = Path({str(counter)!r})
            n = int(seq_file.read_text()) + 1
            seq_file.write_text(str(n))
            print(json.dumps({{"address": f"h{{n}}", "state": "live"}}))
            sys.exit(0)
        if args[0] == "kill":
            sys.exit(0)
        sys.exit(1)
    """))
    script.chmod(0o755)
    return bin_dir, log


def _read_log(log):
    if not log.exists():
        return []
    return [json.loads(line) for line in log.read_text().splitlines() if line.strip()]


def test_fake_hc_spawns_cleans_orphans_and_exits_cleanly(tmp_path):
    bin_dir, log = _fake_hc(tmp_path)
    env = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}"}
    proc = subprocess.Popen(
        [sys.executable, "-I", str(ACTIVITY), "tab", "/repo"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env=env,
    )
    try:
        # Snapshot includes a stale orphan from a dead watcher, a taken name, and two working devs.
        messages = [
            {"terminals": [
                lead(),
                helper("h-orphan", parent="t1", tab="tab", watcher="dead-1", target="t2", name="dev1-alpha"),
                terminal("t99", "idle", name="dev1-alpha-2"),
                dev("t2", "working", number="1", slug="alpha"),
                dev("t3", "working", number="2", slug="beta"),
            ]},
        ]
        for msg in messages:
            proc.stdin.write(json.dumps(msg) + "\n")
            proc.stdin.flush()

        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            calls = _read_log(log)
            runs = [c for c in calls if c[0] == "run"]
            if len(runs) >= 2:
                break
            time.sleep(0.05)

        calls = _read_log(log)
        assert ["kill", "h-orphan"] in calls
        runs = [c for c in calls if c[0] == "run"]
        assert len(runs) == 2

        by_for = {}
        for cmd in runs:
            assert "--bg" in cmd
            assert "--rm" in cmd
            assert "--no-notify" in cmd
            assert cmd[cmd.index("--parent") + 1] == "t1"
            labels = {
                cmd[i + 1].split("=", 1)[0]: cmd[i + 1].split("=", 1)[1]
                for i, tok in enumerate(cmd) if tok == "--label"
            }
            assert labels["director.role"] == "activity"
            assert labels["director.tab"] == "tab"
            assert labels["director.watcher"].startswith(f"{proc.pid}-")
            by_for[labels["director.for"]] = (cmd[cmd.index("--name") + 1], cmd)

        assert by_for["t2"][0] == "dev1-alpha-3"  # avoids orphan's name and t99's name
        assert by_for["t3"][0] == "dev2-beta"
        assert "7501;state=working:app=director" in by_for["t2"][1][by_for["t2"][1].index("bash") + 2]
        assert "kill -0" in by_for["t2"][1][by_for["t2"][1].index("bash") + 2]
        assert "Dev #1 (alpha)" in by_for["t2"][1][-2]
        assert by_for["t2"][1][-1] == str(proc.pid)

        # Closing stdin simulates hc events stream loss: watcher removes both helpers and prints nothing.
        proc.stdin.close()
        out, err = proc.communicate(timeout=5)
        assert proc.returncode == 0
        assert out == ""
        assert err == ""

        calls = _read_log(log)
        kills = [c[1] for c in calls if c[0] == "kill"]
        assert "h101" in kills
        assert "h102" in kills
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()


def test_fake_hc_handles_helper_screen_output_safely(tmp_path):
    """Run the actual bash command generated by _helper_args with a bogus PID so it exits at once."""
    helper_args = MOD["_helper_args"]
    spec = MOD["HelperSpec"](
        key="t2",
        lead="t1",
        base_name="dev1-alpha",
        message="Dev #1 (alpha; $(touch nope)) is working — open it in Director's Dev team column.",
    )
    cmd = helper_args(spec, "dev1-alpha", "tab", "w1", 999999)
    bash_argv = cmd[cmd.index("--") + 1:]
    res = subprocess.run(bash_argv, capture_output=True, text=True, timeout=5, cwd=tmp_path)
    assert res.returncode == 0
    assert res.stdout == f"\033]7501;state=working:app=director\007{spec.message}\n"
    assert not (tmp_path / "nope").exists()


def test_fake_hc_does_not_block_on_slow_hc(tmp_path):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    log = tmp_path / "hc.log"
    script = bin_dir / "hc"
    script.write_text(textwrap.dedent(f"""\
        #!/usr/bin/env python3
        import json, sys, time
        from pathlib import Path
        args = sys.argv[1:]
        with Path({str(log)!r}).open("a") as f:
            f.write(json.dumps(args) + "\\n")
        if args[0] == "run":
            time.sleep(0.6)
            print(json.dumps({{"address": "h1", "state": "live"}}))
        sys.exit(0)
    """))
    script.chmod(0o755)

    env = {**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}"}
    start = time.monotonic()
    proc = subprocess.Popen(
        [sys.executable, "-I", str(ACTIVITY), "tab", "/repo"],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env=env,
    )
    proc.stdin.write(json.dumps({"terminals": [lead(), dev("t2", "working", number="1", slug="slow")]}) + "\n")
    proc.stdin.flush()
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline and not any(c[0] == "run" for c in _read_log(log)):
        time.sleep(0.02)
    assert any(c[0] == "run" for c in _read_log(log))
    # Immediately feed a clearing event while hc run is sleeping.
    start = time.monotonic()
    proc.stdin.write(json.dumps(event("t2", "finished")) + "\n")
    proc.stdin.flush()
    proc.stdin.close()
    elapsed_write = time.monotonic() - start
    assert elapsed_write < 0.3
    out, err = proc.communicate(timeout=5)
    assert proc.returncode == 0
    assert out == ""
    assert err == ""
    calls = _read_log(log)
    assert any(c[0] == "run" for c in calls)
    assert ["kill", "h1"] in calls


def test_fake_hc_retries_failed_spawn_without_tight_loop():
    calls = []

    def fake_hc(args):
        calls.append(args)
        return subprocess.CompletedProcess(["hc", *args], 1, "", "name taken")

    mgr = MOD["HelperManager"]("tab", hc_call=fake_hc, retry_delay=0.25, pid=1234)
    try:
        live = {}
        update(live, {"terminals": [lead(), dev("t2", "working", number="1", slug="flaky")]})
        lead_addr, desired = desired_helpers(live, "tab", "/repo")
        mgr.sync(desired, live, lead_addr, is_snapshot=True)
        time.sleep(0.1)
        assert len(calls) == 1
        assert calls[0][calls[0].index("--name") + 1] == "dev1-flaky"
        time.sleep(0.25)
        assert len(calls) >= 2
        assert calls[1][calls[1].index("--name") + 1] == "dev1-flaky-2"
    finally:
        mgr.stop()
