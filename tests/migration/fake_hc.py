#!/usr/bin/env -S python3 -IS
"""Only the local, read-only terminal API and versioned herdr-app test document.

A migration starts it about 75 times: no site packages and no pathlib, for the time they take."""
import json
import os
import sys

state = os.environ["MIGRATION_TEST_CORE"]


def read(name):
    with open(state + "/" + name) as f:
        return json.load(f)


args = [a for a in sys.argv[1:] if a != "--json"]
terms = read("terminals.json")
if args == ["server", "status"]:
    print(json.dumps({"core": {"id": "test-" + os.environ["HC_SESSION"]}}))
elif args == ["ls"]:
    print(json.dumps({"terminals": [{"address": t["address"], "state": t["state"]} for t in terms]}))
elif len(args) == 2 and args[0] == "get":
    print(json.dumps(next(t for t in terms if t["address"] == args[1])))
elif args == ["connect"]:
    for line in sys.stdin:
        request = json.loads(line)
        method, params = request["method"], request["params"]
        if params.get("name") != "herdr-app" or params.get("on") is not None:
            sys.exit("unexpected document or machine")
        doc = read("core.json")
        response = {"jsonrpc": "2.0", "id": request["id"]}
        if method == "doc.get":
            response["result"] = doc
        elif method == "doc.set":
            if params["version"] != doc["version"]:
                response["error"] = {"code": -32000, "message": "stale version", "data": {"kind": "conflict"}}
            else:
                doc = {"version": doc["version"] + 1, "value": params["value"]}
                with open(state + "/core.json", "w") as f:
                    json.dump(doc, f)
                response["result"] = {"version": doc["version"]}
        else:
            sys.exit("unexpected method")
        print(json.dumps(response), flush=True)
else:
    sys.exit("unexpected hc command")
