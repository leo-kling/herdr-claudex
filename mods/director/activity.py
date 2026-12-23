"""Report project activity from the Dev team pane, independently of agent turns."""
from dataclasses import dataclass
import json
import sys


@dataclass
class Terminal:
    """Only keep routing and activity facts, never commands, messages or titles."""
    parent: str = ""
    launched_lead: bool = False
    lead_tab: str = ""
    dev: bool = False
    project: str = ""
    working: bool = False
    background: bool = False
    plain: bool = False

    def labels(self, data):
        labels = data.get("labels") or {}
        self.dev = labels.get("director.role") == "dev"
        self.project = labels.get("director.project", "")
        lead = self.launched_lead or labels.get("director.marker", "").startswith("director-lead-")
        self.lead_tab = labels.get("herdr.tab", "") if lead and not self.dev else ""

    def status(self, data):
        self.working = (data.get("status") or {}).get("state") == "working"
        self.background = any(r.get("state") == "working" for r in (data.get("records") or {}).values())
        self.plain = not data.get("reported") and not data.get("status")

    @classmethod
    def read(cls, data):
        # The marker label can arrive later than the split, especially off screen.
        argv = data.get("argv") or []
        lead = len(argv) == 4 and argv[:2] == ["bash", "-c"] and argv[-1].startswith("director-lead-")
        term = cls(data.get("parent"), lead)
        term.labels(data)
        term.status(data)
        return term


def update(live, message):
    # hc events starts with a snapshot and can replace it after a gap.
    if "terminals" in message:
        live.clear()
        for term in message["terminals"]:
            if term["state"] == "live" and "/" not in term["address"]:
                live[term["address"]] = Terminal.read(term)
        return True
    event = message.get("params", {})
    address, kind = event.get("terminal"), event.get("type")
    if not address or "/" in address:
        return False
    if kind == "created":
        live[address] = Terminal.read(event["data"])
    elif kind in ("finished", "removed"):
        live.pop(address, None)
    elif kind == "status" and address in live:
        live[address].status(event["data"])
    elif kind == "labels" and address in live:
        live[address].labels(event["data"])
    else:
        return False
    return True


def busy(live, tab, root):
    # Follow the same project switch as the bar. Devs can outlive their lead.
    for address, lead in live.items():
        if lead.lead_tab != tab:
            continue
        # Herdr already shows the space as working through the lead's own row.
        if lead.working:
            return False
        if lead.project.startswith("/"):
            root = lead.project
        # Plain hc commands have no agent report and run until exit.
        if lead.background or any(
                child.parent == address and not child.dev and (child.working or child.plain)
                for child in live.values()):
            return True
        break
    return any(t.dev and t.project == root and t.working for t in live.values())


def monitor(lines, tab, root):
    live = {}
    previous = None
    for line in lines:
        if not update(live, json.loads(line)):
            continue
        active = busy(live, tab, root)
        if active != previous:
            state = "working" if active else "clear"
            print(f"\033]7501;state={state}:app=director\007", end="", flush=True)
            previous = active


if __name__ == "__main__":
    monitor(sys.stdin, *sys.argv[1:])
