"""Feed activity uses hc events and manages lead helper terminals without reporting on its own pane."""
import json
import os
from pathlib import Path
import pty
import re
import runpy
import signal
import subprocess
import sys
import termios
import textwrap
import time

import pytest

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
        self.states.append((lead_addr, {k: (v.lead, v.base_name, v.working, v.message) for k, v in desired.items()}))


def trace(capsys, messages):
    mgr = FakeManager()
    monitor(map(json.dumps, messages), "tab", "/repo", manager=mgr)
    assert capsys.readouterr().out == ""
    return mgr.states


def test_working_lead_keeps_dev_helpers_without_background_helper(capsys):
    states = trace(capsys, [
        {"terminals": [lead(state="working")]},
        event("t1", "status", status={"state": "working"}, records={"shell": {"state": "working"}}),
        event("t2", "created", **dict(terminal("t2", None), parent="t1")),
        event("t3", "created", **dev("t3", "working", number="1", slug="alpha")),
        event("t4", "created", **dev("t4", "idle", number="2", slug="beta")),
    ])
    assert states[0][1] == {}
    assert states[1][1] == {}
    assert states[2][1] == {}
    assert list(states[3][1]) == ["t3"]
    assert list(states[4][1]) == ["t3", "t4"]
    assert [v[2] for v in states[4][1].values()] == [True, False]


def test_every_live_dev_keeps_a_helper_in_number_order(capsys):
    states = trace(capsys, [
        {"terminals": [
            lead(),
            dev("t6", "error", number="5", slug="eps"),
            dev("t3", "blocked", number="2", slug="beta"),
            dev("t5", "idle", number="4", slug="delta"),
            dev("t2", "working", number="1", slug="alpha"),
            dev("t4", "done", number="3", slug="gamma"),
        ]},
        event("t3", "status", status={"state": "working"}),
        event("t2", "status", status={"state": "blocked"}),
        event("t3", "finished"),
    ])
    # Ordered by dev number.
    assert list(states[0][1]) == ["t2", "t3", "t4", "t5", "t6"]
    assert [v[1] for v in states[0][1].values()] == [
        "dev1-alpha", "dev2-beta", "dev3-gamma", "dev4-delta", "dev5-eps",
    ]
    # Blocked, done, error and idle devs are all just "not working".
    assert [v[2] for v in states[0][1].values()] == [True, False, False, False, False]
    assert states[0][1]["t2"][3] == "Dev #1 (alpha) — open it in Director's Dev team column."
    assert states[1][1]["t3"][2] is True
    assert states[2][1]["t2"][2] is False
    assert list(states[3][1]) == ["t2", "t4", "t5", "t6"]


def test_background_helper_only_when_lead_and_all_devs_are_not_working(capsys):
    states = trace(capsys, [
        {"terminals": [lead(), dev("t2", "idle", number="1", slug="fix"), dict(terminal("t9", None), parent="t1")]},
        event("t2", "status", status={"state": "working"}),
        event("t2", "status", status={"state": "done"}),
        event("t1", "status", status={"state": "working"}),
        event("t1", "status", status={"state": "done"}),
        event("t9", "finished"),
        event("t2", "finished"),
    ])
    assert list(states[0][1]) == ["t2", "background"]
    assert states[0][1]["t2"][2] is False
    assert list(states[1][1]) == ["t2"]
    assert list(states[2][1]) == ["t2", "background"]
    assert list(states[3][1]) == ["t2"]
    assert list(states[4][1]) == ["t2", "background"]
    assert list(states[5][1]) == ["t2"]
    assert states[6][1] == {}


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
        {"terminals": [lead(), dev("t8", "idle", number="3", slug="ok")]},
        {"terminals": []},
    ])
    assert states[0][1] == {}
    assert list(states[1][1]) == ["t3"]
    assert states[2][1] == {}
    assert states[3][1] == {}
    assert list(states[4][1]) == ["t8"]
    assert states[4][1]["t8"][2] is False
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
        event("t4", "created", **dict(dev("t4", "idle", project="/elsewhere"), parent="t1")),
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


def test_dev_label_fallbacks_and_number_order():
    live = {}
    update(live, {"terminals": [
        lead(),
        dev("t5", "idle"),
        dev("t4", "idle", name="dr-from-name"),
        dev("t3", "idle", slug="only-slug"),
        dev("t2", "idle", number="2"),
        dev("t10", "working", number="10", slug="ten"),
    ]})
    _, desired = desired_helpers(live, "tab", "/repo")
    assert list(desired) == ["t2", "t10", "t4", "t5", "t3"]
    assert {k: v.base_name for k, v in desired.items()} == {
        "t2": "dev2",
        "t10": "dev10-ten",
        "t3": "dev-only-slug",
        "t4": "dev-from-name",
        "t5": "dev-t5",
    }


def test_a_number_int_cannot_read_falls_back_to_the_slug():
    live = {}
    update(live, {"terminals": [lead(), dev("t2", number="\u00b2", slug="odd"), dev("t3", number="3", slug="ok")]})
    _, desired = desired_helpers(live, "tab", "/repo")
    assert [v.base_name for v in desired.values()] == ["dev3-ok", "dev-odd"]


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


def test_fake_hc_updates_state_in_place_cleans_orphans_and_exits_cleanly(tmp_path):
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
        # Snapshot includes an orphan, a taken name, and two devs (out of order in snapshot).
        proc.stdin.write(json.dumps({"terminals": [
            lead(),
            helper("h-orphan", parent="t1", tab="tab", watcher="dead-1", target="t2", name="dev1-alpha"),
            terminal("t99", "idle", name="dev1-alpha-2"),
            dev("t3", "idle", number="2", slug="beta"),
            dev("t2", "working", number="1", slug="alpha"),
        ]}) + "\n")
        proc.stdin.flush()

        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            calls = _read_log(log)
            if len([c for c in calls if c[0] == "run"]) >= 2:
                break
            time.sleep(0.05)

        calls = _read_log(log)
        assert ["kill", "h-orphan"] in calls
        runs = [c for c in calls if c[0] == "run"]
        assert len(runs) == 2

        # Spawned in dev number order.
        ordered = []
        flags = {}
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
            name = cmd[cmd.index("--name") + 1]
            ordered.append((labels["director.for"], name))
            bash_idx = cmd.index("bash")
            assert cmd[bash_idx + 5] == str(proc.pid)
            flags[labels["director.for"]] = Path(cmd[bash_idx + 6])

        # The killed orphan's name is free again.
        assert ordered == [("t2", "dev1-alpha"), ("t3", "dev2-beta")]
        assert flags["t2"].exists()
        assert not flags["t3"].exists()

        # State flips only toggle the flag file: no extra hc run/kill calls.
        proc.stdin.write(json.dumps(event("t2", "status", status={"state": "blocked"})) + "\n")
        proc.stdin.write(json.dumps(event("t3", "status", status={"state": "working"})) + "\n")
        proc.stdin.flush()

        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            if not flags["t2"].exists() and flags["t3"].exists():
                break
            time.sleep(0.05)

        assert not flags["t2"].exists()
        assert flags["t3"].exists()
        assert len([c for c in _read_log(log) if c[0] == "run"]) == 2
        assert [c for c in _read_log(log) if c[0] == "kill"] == [["kill", "h-orphan"]]

        # Closing stdin removes both helpers and the flag directory.
        flag_dir = flags["t3"].parent
        out, err = proc.communicate(timeout=5)  # closes stdin
        assert proc.returncode == 0
        assert out == ""
        assert err == ""
        assert not flag_dir.exists()

        kills = [c[1] for c in _read_log(log) if c[0] == "kill"]
        assert "h101" in kills
        assert "h102" in kills
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()


@pytest.mark.parametrize("sig", [signal.SIGHUP, signal.SIGTERM])
def test_closing_the_pane_removes_helpers_and_the_flag_folder(tmp_path, sig):
    bin_dir, log = _fake_hc(tmp_path)
    temp = tmp_path / "tmp"
    temp.mkdir()
    proc = subprocess.Popen([sys.executable, "-I", str(ACTIVITY), "tab", "/repo"], stdin=subprocess.PIPE, text=True,
                            stderr=subprocess.PIPE,
                            env={**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}", "TMPDIR": str(temp)})
    try:
        proc.stdin.write(json.dumps({"terminals": [lead(), dev("t2", number="1", slug="alpha")]}) + "\n")
        proc.stdin.flush()
        deadline = time.monotonic() + 20
        while not any(c[0] == "run" for c in _read_log(log)) and time.monotonic() < deadline:
            time.sleep(0.05)
        assert len(list(temp.iterdir())) == 1
        proc.send_signal(sig)
        assert proc.wait(timeout=20) == 0
        assert proc.stderr.read() == ""
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
    assert list(temp.iterdir()) == []
    assert ["kill", "h101"] in _read_log(log)


def test_helper_bash_follows_flag_in_place_safely(tmp_path):
    """Run the actual bash command: one process reports idle, working, idle as the flag changes."""
    flag = tmp_path / "flag"
    spec = MOD["HelperSpec"](key="t2", lead="t1", base_name="dev1-alpha", message="Dev #1 (a; $(touch nope))")
    watcher = subprocess.Popen(["sleep", "30"])
    cmd = MOD["_helper_args"](spec, "dev1-alpha", "tab", "w1", watcher.pid, str(flag))
    proc = subprocess.Popen(cmd[cmd.index("--") + 1:], stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            text=True, cwd=tmp_path)
    try:
        time.sleep(0.3)
        flag.touch()
        time.sleep(1.3)
        flag.unlink()
        time.sleep(1.3)
        watcher.kill()
        watcher.wait()
        out, err = proc.communicate(timeout=5)
    finally:
        for p in (proc, watcher):
            if p.poll() is None:
                p.kill()
                p.wait()
    assert proc.returncode == 0
    assert err == ""
    idle, working = (f"\033]7501;state={state}:app=director\007" for state in ("idle", "working"))
    assert out == f"{spec.message}\n{idle}{working}{idle}"
    assert not (tmp_path / "nope").exists()


@pytest.mark.parametrize("stdin", ["terminal", "typing", "closed", "empty"])
def test_helper_waits_without_spinning_or_starting_processes(tmp_path, stdin):
    """In its terminal the helper waits on its own. Any input that ends the wait early costs one sleep, never a spin."""
    log, flag = tmp_path / "sleeps", tmp_path / "flag"
    fake = tmp_path / "sleep"
    fake.write_text(f'#!/bin/sh\necho x >> "{log}"\nexec /bin/sleep "$@"\n')
    fake.chmod(0o755)
    trace = tmp_path / "trace"
    spec = MOD["HelperSpec"](key="t2", lead="t1", base_name="dev1-alpha", message="Dev #1")
    watcher = subprocess.Popen(["/bin/sleep", "60"])
    command = MOD["_helper_args"](spec, "dev1-alpha", "tab", "w1", watcher.pid, str(flag))
    command = command[command.index("--") + 1:]
    assert command[:2] == ["bash", "-c"]
    # Count loop turns through the liveness check, on the oldest supported bash when there is one.
    script = f'kill() {{ echo x >> "{trace}"; builtin kill "$@"; }}; ' + command[2]
    bash = "/bin/bash" if os.path.exists("/bin/bash") else "bash"
    master, slave = pty.openpty()
    os.set_blocking(master, False)
    settings = termios.tcgetattr(slave)
    settings[3] &= ~termios.ECHO
    termios.tcsetattr(slave, termios.TCSANOW, settings)
    argv = [bash, "-c", 'exec "$@" <&-', "x"] if stdin == "closed" else []
    source = subprocess.DEVNULL if stdin == "empty" else slave
    proc = subprocess.Popen([*argv, bash, "-c", script, *command[3:]], stdin=source, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, text=True, env={**os.environ, "PATH": f"{tmp_path}:{os.environ['PATH']}"})
    try:
        began = time.monotonic()
        while time.monotonic() < began + 4:
            if stdin == "typing":
                try:
                    os.write(master, b"hello\n" * 20)
                except BlockingIOError:
                    pass  # the terminal buffer is full, so input is always waiting
            if time.monotonic() > began + 2:
                flag.touch()
            time.sleep(0.05)
        elapsed = time.monotonic() - began
        turns = len(trace.read_text().splitlines())
        sleeps = len(log.read_text().splitlines()) if log.exists() else 0
        watcher.kill()
        watcher.wait()
        died = time.monotonic()
        out, err = proc.communicate(timeout=20)
        assert time.monotonic() - died < 2 + 3  # two seconds, with room for a loaded machine
    finally:
        for p in (proc, watcher):
            if p.poll() is None:
                p.kill()
                p.wait()
        os.close(master)
        os.close(slave)
    assert proc.returncode == 0 and err == ""
    idle, working = (f"\033]7501;state={state}:app=director\007" for state in ("idle", "working"))
    assert out == f"Dev #1\n{idle}{working}"
    # A wait cut short may straddle one second, so allow two turns for each.
    assert 2 <= turns <= 2 * elapsed + 3
    if stdin == "terminal":
        assert sleeps <= 1
    else:
        assert sleeps >= 2


def test_reused_dev_number_recreates_later_helpers_in_order():
    calls, names, serial = [], {}, iter(range(100, 200))

    def fake_hc(args):
        calls.append(args)
        if args[0] == "kill":
            return subprocess.CompletedProcess(args, 0, "", "")
        address = f"h{next(serial)}"
        names[address] = args[args.index("--name") + 1]
        return subprocess.CompletedProcess(args, 0, json.dumps({"address": address}), "")

    live = {}
    update(live, {"terminals": [lead(), dev("t2", number="2", slug="b"), dev("t3", number="3", slug="c")]})
    mgr = MOD["HelperManager"]("tab", hc_call=fake_hc)

    def sync_until(count):
        lead_addr, desired = desired_helpers(live, "tab", "/repo")
        mgr.sync(desired, live, lead_addr)
        deadline = time.monotonic() + 3
        while len(calls) < count and time.monotonic() < deadline:
            time.sleep(0.01)
        time.sleep(0.05)
        assert len(calls) == count

    try:
        sync_until(2)
        # The helpers reach the inventory, then a new dev takes the free number 1.
        for address, name in list(names.items()):
            update(live, event(address, "created", **helper(address, watcher=mgr.watcher_id, name=name)))
        update(live, event("t4", "created", **dev("t4", number="1", slug="a")))
        sync_until(7)
    finally:
        mgr.stop()
    done = [c[c.index("--name") + 1] if c[0] == "run" else c[1] for c in calls[2:7]]
    # Appended first, then the older rows are removed and recreated after it, under the same names.
    assert done == ["dev1-a", "h101", "h100", "dev2-b", "dev3-c"]


def test_a_helper_whose_creation_got_no_answer_is_removed():
    """hc created it, then answered too late: Herdr would show two rows for one dev until the lead's tab closes."""
    live, kills, serial = {}, [], iter(range(100, 200))
    update(live, {"terminals": [lead(), dev("t2", number="1", slug="a")]})

    def fake_hc(args):
        if args[0] == "kill":
            kills.append(args[1])
            live.pop(args[1])
            return subprocess.CompletedProcess(args, 0, "", "")
        address = f"h{next(serial)}"
        name = args[args.index("--name") + 1]
        update(live, event(address, "created", **helper(address, watcher=mgr.watcher_id, name=name)))
        return None if address == "h100" else subprocess.CompletedProcess(args, 0, json.dumps({"address": address}), "")

    mgr = MOD["HelperManager"]("tab", hc_call=fake_hc, retry_delay=0.05)
    try:
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline and not (kills and "h101" in live):
            lead_addr, desired = desired_helpers(dict(live), "tab", "/repo")
            mgr.sync(desired, dict(live), lead_addr)
            time.sleep(0.02)
        assert kills == ["h100"] and [a for a, term in live.items() if term.helper] == ["h101"]
    finally:
        mgr.stop()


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
    start = time.monotonic()
    proc.stdin.write(json.dumps(event("t2", "finished")) + "\n")
    proc.stdin.flush()
    elapsed_write = time.monotonic() - start
    assert elapsed_write < 0.3
    out, err = proc.communicate(timeout=5)  # closes stdin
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
        # Flipping state during backoff must not defeat the retry delay.
        update(live, event("t2", "status", status={"state": "idle"}))
        lead_addr, desired = desired_helpers(live, "tab", "/repo")
        mgr.sync(desired, live, lead_addr)
        time.sleep(0.05)
        assert len(calls) == 1
        time.sleep(0.25)
        assert len(calls) >= 2
        assert calls[1][calls[1].index("--name") + 1] == "dev1-flaky-2"
    finally:
        mgr.stop()
