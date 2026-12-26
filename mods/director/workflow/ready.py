"""The workflows and the chains of steps that come with Director, in n8n's own format: examples/ and pieces/."""
from __future__ import annotations

import json
from pathlib import Path

from . import graph

HERE = Path(__file__).parent
GROUPS = {"day": "Every day", "week": "Every week", "event": "When something happens", "tool": "From another tool"}
# What an example needs from this computer, in the words shown while it is not there.
NEEDS = {"commands": "Commands allowed in this project", "gh": "GitHub's gh command, installed and signed in"}


def files(kind: str) -> dict[str, dict]:
    found = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in (HERE / f"{kind}s").glob("*.json")}
    return dict(sorted(found.items(), key=lambda kv: kv[1]["meta"]["director"]["order"]))


def one(kind: str, name: str) -> dict:
    found = files(kind).get(name)
    if not found:
        raise graph.Unknown(f"Unknown {kind}: {graph.one_line(name, 40)}. See director-workflow {kind}s.")
    return found


def example(name: str) -> dict:
    return one("example", name)


def piece(name: str) -> dict:
    return one("piece", name)


def left_to_do(about: dict, here: dict[str, bool], left: list[str]) -> list[str]:
    return [NEEDS.get(x, x) for x in about["needs"] if not here.get(x)] + left


def examples(known: dict[str, str], here: dict[str, bool]) -> list[dict]:
    """By group, those that can be used as they are first. known: what the project says. here: which NEEDS are met."""
    rows = []
    for name, flow in files("example").items():
        about = flow["meta"]["director"]
        flow, filled, left = graph.fill(flow, known)
        needs = left_to_do(about, here, left)
        rows.append({"name": name, "title": flow["name"], "description": about["description"], "group": GROUPS[about["group"]], "ready": not needs,
                     "needs": needs, "filled": filled, "trigger": graph.trigger_sentence(flow), "steps": len(graph.graph(flow)["nodes"])})
    order = list(GROUPS.values())
    return sorted(rows, key=lambda r: (order.index(r["group"]), not r["ready"]))


def pieces() -> list[dict]:
    return [{"name": name, "title": flow["name"], "description": flow["meta"]["director"]["description"], "steps": [n["name"] for n in flow["nodes"]]}
            for name, flow in files("piece").items()]
