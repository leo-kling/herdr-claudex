"""Transactional home changes on disposable fixtures only."""
import json
import os
import stat

import pytest

from migration import home
from migration.home import journal


def transaction(lab, *, actions=None, **options):
    adapter = home.Adapter(lab.app)
    return home.run(lab.data.parent / ".director-migration", scope="home", root=lab.app,
                    actions=actions or [], inspect=adapter.inspect, apply=adapter.apply,
                    check=options.pop("check", lambda: None), **options)


def test_home_round_trip(lab):
    shared = lab.app / "shared.json"
    shared.write_text(' { "claudex.rev" : 8, "unknown" : "private test value", "claudex.editor.wrap": true }\n')
    store = next(lab.data.glob("store-*.json"))
    original = json.loads(store.read_text())
    root = lab.data.parent / "director"
    before = lab.inventory(lab.app)
    inode = lab.data.stat().st_ino
    ops = home.plan(lab.app)
    assert lab.inventory(lab.app) == before
    assert len(ops) == 3
    assert "private test value" not in json.dumps(ops)
    record = transaction(lab, actions=ops)
    assert record["phase"] == "committed"
    assert not lab.data.exists() and root.stat().st_ino == inode
    converted = json.loads((root / store.name).read_text())
    assert converted["director.layout"] == "director-8"
    assert converted["director.files.view"] == original["claudex.files.view"]
    assert converted["director.panes"] == original["claudex.panes"]
    assert converted["director.tickets.view." + str(lab.root)] == original["claudex.tickets.view." + str(lab.root)]
    assert converted["unrelated"] == "claudex"
    assert json.loads(shared.read_text()) == {"director.rev": 8, "unknown": "private test value",
                                              "director.editor.wrap": True}
    assert home.plan(lab.app) == []
    journal = root.parent / ".director-migration/journal.json"
    assert stat.S_IMODE(journal.stat().st_mode) == 0o600
    assert stat.S_IMODE(journal.parent.stat().st_mode) == 0o700
    stamp = journal.stat().st_mtime_ns
    assert transaction(lab, actions=ops, check=lambda: pytest.fail("unexpected mutation")) == record
    assert journal.stat().st_mtime_ns == stamp
    assert transaction(lab, reverse=True)["phase"] == "rolled_back"
    assert transaction(lab, reverse=True, check=lambda: pytest.fail("unexpected undo"))["phase"] == "rolled_back"
    restored = lab.inventory(lab.app)
    assert {k: v for k, v in restored.items() if not k.startswith("data/.director-migration")} == before


@pytest.mark.parametrize("point", ["intent", "applied", "done", "undo_intent", "undo_applied", "undone"])
def test_crash_and_resume(lab, point):
    reverse = point.startswith("undo")
    ops = home.plan(lab.app)
    if reverse:
        transaction(lab, actions=ops)

    def interrupt(i, event):
        if i == 1 and event == point:
            raise RuntimeError("interrupted")

    with pytest.raises(RuntimeError, match="interrupted"):
        transaction(lab, actions=ops, reverse=reverse, checkpoint=interrupt)
    if reverse:
        with pytest.raises(ValueError):
            transaction(lab)
    result = transaction(lab, reverse=reverse)
    assert result["phase"] == ("rolled_back" if reverse else "committed")
    assert lab.data.exists() == reverse
    assert all(step["state"] == ("undone" if reverse else "done") for step in result["steps"])


@pytest.mark.parametrize("point", ["intent", "applied"])
def test_reverse_in_flight_without_finishing_forward(lab, point):
    def interrupt(index, event):
        if index == 0 and event == point:
            raise RuntimeError

    with pytest.raises(RuntimeError):
        transaction(lab, actions=home.plan(lab.app), checkpoint=interrupt)
    state = transaction(lab, reverse=True)
    assert state["steps"][0]["state"] == ("pending" if point == "intent" else "undone")
    assert lab.data.exists()


def test_writer_appears_between_steps(lab):
    def check():
        if not lab.data.exists():
            raise BlockingIOError

    with pytest.raises(BlockingIOError):
        transaction(lab, actions=home.plan(lab.app), check=check)
    store = next((lab.data.parent / "director").glob("store-*.json"))
    store.write_text('{"custom":true}')
    with pytest.raises(ValueError, match="conflict"):
        transaction(lab)
    assert store.read_text() == '{"custom":true}'


def test_reject_bad_journal_and_changed_root(lab):
    record = transaction(lab, actions=home.plan(lab.app))
    path = lab.data.parent / ".director-migration/journal.json"
    with pytest.raises(ValueError):
        transaction(lab, actions=[record["steps"][0]["action"]])
    for change in ({"version": 2}, {"scope": "project"}, {"identity": {"dev": 1, "ino": 0}},
                   {"root": str(lab.home)}, {"phase": "planned"}):
        path.write_text(json.dumps({**record, **change}))
        with pytest.raises(ValueError):
            transaction(lab)
    path.unlink()
    path.symlink_to(lab.app / "shared.json")
    with pytest.raises(ValueError):
        transaction(lab)


def test_conflicts_and_untrusted_paths(lab, monkeypatch):
    dst = lab.data.parent / "director"
    dst.mkdir()
    with pytest.raises(ValueError):
        home.plan(lab.app)
    dst.rmdir()
    shared = lab.app / "shared.json"
    shared.write_text('{"director.rev":2,"claudex.rev":1}')
    with pytest.raises(ValueError):
        home.plan(lab.app)
    shared.unlink()
    shared.symlink_to(lab.meta / "tickets.json")
    with pytest.raises(ValueError):
        home.plan(lab.app)
    shared.unlink()
    ops = home.plan(lab.app)
    adapter = home.Adapter(lab.app)
    ops[1]["args"]["path"] = str(lab.meta / "tickets.json")
    with pytest.raises(ValueError):
        adapter.apply(ops[1], reverse=False)
    ops[0]["args"]["dst"] = str(lab.home / "other")
    with pytest.raises(ValueError):
        adapter.apply(ops[0], reverse=False)
    monkeypatch.setattr(os, "geteuid", lambda: -1)
    with pytest.raises(ValueError):
        home.plan(lab.app)


def observation(**fields):
    return {"complete": True, "window_closed": True, "blockers": [], "terminals": [], "leads": {}, **fields}


def test_gate_scopes_and_returned_shell(lab):
    shell, dev = lab.fixture("terminals")
    other = lab.base / "other"
    other.mkdir()
    evidence = observation(terminals=[shell, dev])
    for project in (None, lab.root):
        with pytest.raises(BlockingIOError):
            home.gate(lab.app, project=project, probe=lambda: evidence)
    home.gate(lab.app, project=other, probe=lambda: evidence)
    dev["status"]["state"] = "idle"
    with pytest.raises(BlockingIOError):
        home.gate(lab.app, project=None, probe=lambda: evidence)
    evidence["terminals"] = [shell]
    home.gate(lab.app, project=None, probe=lambda: evidence)
    shell["pending_send"] = True
    with pytest.raises(BlockingIOError):
        home.gate(lab.app, project=lab.root, probe=lambda: evidence)
    evidence = observation(window_closed=False, blockers=[{"project": str(other), "reason": "saving"}])
    home.gate(lab.app, project=lab.root, probe=lambda: evidence)
    evidence["blockers"][0]["project"] = None
    with pytest.raises(BlockingIOError):
        home.gate(lab.app, project=lab.root, probe=lambda: evidence)


@pytest.mark.parametrize("fields", [
    {"complete": False}, {"complete": 1}, {"window_closed": False}, {"stale": True},
    {"leads": None}, {"terminals": [{}]}, {"blockers": [{}]},
    {"leads": {"t7": {"project": "/demo"}}},
    {"terminals": [{"address": "t2", "state": "live", "labels": {"director.role": "dev"}}]},
])
def test_gate_defers_unverified_home(tmp_path, fields):
    with pytest.raises(BlockingIOError):
        home.gate(tmp_path.resolve(), project=None, probe=lambda: observation(**fields))


def test_defer_before_any_writes_and_before_reversing(lab):
    def busy():
        home.gate(lab.app, project=None, probe=lambda: observation(terminals=lab.fixture("terminals")))

    actions = home.plan(lab.app)
    before = lab.inventory(lab.app)
    with pytest.raises(BlockingIOError):
        transaction(lab, actions=actions, check=busy)
    assert lab.inventory(lab.app) == before
    transaction(lab, actions=actions)
    after = lab.inventory(lab.app)
    with pytest.raises(BlockingIOError):
        transaction(lab, reverse=True, check=busy)
    assert lab.inventory(lab.app) == after


def test_journal_never_replays_a_completed_prefix(lab):
    # The next operation moves the same item again. Only the current step is inspectable.
    position = [0]
    steps = [{"kind": "project.move", "args": {"index": i}, "before": {"n": i}, "after": {"n": i + 1}}
             for i in range(3)]

    def inspect(action):
        i = action["args"]["index"]
        assert position[0] in (i, i + 1)
        return "before" if position[0] == i else "after"

    def apply(action, *, reverse):
        position[0] = action["before" if reverse else "after"]["n"]

    def interrupt(i, event):
        if i == 2 and event == "intent":
            raise RuntimeError

    def run(**kwargs):
        return home.run(lab.root / ".git/director-migration", root=lab.root, scope="project",
                        inspect=inspect, apply=apply, check=lambda: None, **kwargs)

    with pytest.raises(RuntimeError):
        run(actions=steps, checkpoint=interrupt)
    assert position == [2]
    assert run(actions=[])["phase"] == "committed"
    assert position == [3]
    assert run(actions=[], reverse=True)["phase"] == "rolled_back"
    assert position == [0]


def test_preserve_json_bytes_and_reject_tampered_patch(lab):
    store = next(lab.data.glob("store-*.json"))
    original = b' { "claudex.\\u006cayout" : "claudex-8", "claudex.files" : "do not edit" }\n'
    store.write_bytes(original)
    operations = home.plan(lab.app)
    adapter = home.Adapter(lab.app)
    adapter.apply(operations[0], reverse=False)
    adapter.apply(operations[1], reverse=False)
    moved = lab.data.parent / "director" / store.name
    assert moved.read_bytes() == b' { "director.layout" : "director-8", "director.files" : "do not edit" }\n'
    adapter.apply(operations[1], reverse=True)
    assert moved.read_bytes() == original
    operations[1]["args"]["changes"][0][2] = "YQ=="
    with pytest.raises(ValueError):
        adapter.apply(operations[1], reverse=False)
    assert moved.read_bytes() == original


def test_gate_registry_and_unlabelled_cwd(lab):
    info = observation(leads={"t4": {"project": str(lab.root)}})
    with pytest.raises(BlockingIOError):
        home.gate(lab.app, project=lab.root, probe=lambda: info)
    info["leads"]["t4"]["ended_at"] = 100
    home.gate(lab.app, project=lab.root, probe=lambda: info)
    info["terminals"] = [{"address": "t8", "state": "live", "cwd": str(lab.work), "argv": ["bash", "-i"]}]
    with pytest.raises(BlockingIOError):
        home.gate(lab.app, project=None, probe=lambda: info)


def test_saved_identity_survives_a_renumbered_device(tmp_path):
    now = journal.identity(tmp_path)
    assert journal.same_identity(dict(now, dev=now["dev"] + 1), now)
    assert not journal.same_identity(dict(now, ino=now["ino"] + 1), now)
    assert not journal.same_identity(None, now)
