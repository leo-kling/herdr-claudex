"""The official ACP v1 schema: check a message against it, make a random valid one, or damage one."""
import json
import random
import string
from pathlib import Path

ROOT = json.loads((Path(__file__).with_name("v1.json")).read_text(encoding="utf-8"))
DEFS = ROOT["$defs"]
TYPES = {"object": dict, "array": list, "string": str, "boolean": bool, "null": type(None)}
NASTY = ["", " ", "é", "日本語", "🙂", "\u200b", "\u202e", "\x1b[2J", "\x07", "\x00", "a\nb", "\r", "1", "-", "x" * 5000, "\ud800"]


def problems(value, schema, path="$"):
    """Why value does not fit schema, as a list of sentences. Empty when it does."""
    if schema is True:
        return []
    found = []
    if "$ref" in schema:
        found += problems(value, DEFS[schema["$ref"].rsplit("/", 1)[1]], path)
    kinds = schema.get("type")
    if kinds and not any(is_type(value, kind) for kind in ([kinds] if isinstance(kinds, str) else kinds)):
        return found + [f"{path}: {type(value).__name__} instead of {kinds}"]
    if "const" in schema and value != schema["const"]:
        found.append(f"{path}: not {schema['const']!r}")
    if "enum" in schema and value not in schema["enum"]:
        found.append(f"{path}: not one of {schema['enum']}")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if value < schema.get("minimum", value) or value > schema.get("maximum", value):
            found.append(f"{path}: {value} out of range")
    if isinstance(value, str) and len(value) < schema.get("minLength", 0):
        found.append(f"{path}: too short")
    if isinstance(value, dict):
        found += [f"{path}: no {name}" for name in schema.get("required", []) if name not in value]
        known, extra = schema.get("properties", {}), schema.get("additionalProperties", True)
        for name, item in value.items():
            if name in known:
                found += problems(item, known[name], f"{path}.{name}")
            elif extra is False:
                found.append(f"{path}: unexpected {name}")
            elif isinstance(extra, dict):
                found += problems(item, extra, f"{path}.{name}")
    if isinstance(value, list) and "items" in schema:
        for index, item in enumerate(value):
            found += problems(item, schema["items"], f"{path}[{index}]")
    for part in schema.get("allOf", []):
        found += problems(value, part, path)
    for key in ("anyOf", "oneOf"):
        if key in schema:
            tries = [problems(value, part, path) for part in schema[key]]
            if all(tries):
                found += min(tries, key=len)
    if "not" in schema and not problems(value, schema["not"], path):
        found.append(f"{path}: matches a refused form")
    return found


def is_type(value, kind):
    if kind in ("integer", "number"):
        return not isinstance(value, bool) and isinstance(value, int if kind == "integer" else (int, float))
    return isinstance(value, TYPES[kind])


def side(name):
    """{method: definition} of the messages that side receives: agent or client."""
    return {body["x-method"]: key for key, body in DEFS.items()
            if body.get("x-side") == name and not key.endswith("Response")}


def client_problems(message):
    """Is this message, sent by director-acp, a valid v1 one?"""
    if message.get("jsonrpc") != "2.0":
        return ["no jsonrpc 2.0"]
    if "method" not in message:
        return problems(message, DEFS["ClientResponse"])
    if message["method"] == "$/cancel_request":
        return problems(message.get("params"), DEFS["CancelRequestNotification"])
    name = side("agent").get(message["method"])
    if name is None:
        return [f"no method {message['method']} in v1"]
    if name.endswith("Notification") == ("id" in message):
        return [f"{message['method']}: request and notification mixed up"]
    return problems(message.get("params"), DEFS[name])


class Fuzz:
    def __init__(self, seed):
        self.random = random.Random(seed)

    def text(self):
        if self.random.random() < .3:
            return self.random.choice(NASTY[:-1])  # a lone surrogate is not valid JSON text
        return "".join(self.random.choices(string.ascii_letters + " ", k=self.random.randint(1, 20)))

    def make(self, schema, depth=0):
        """A random value that fits schema."""
        rnd = self.random
        if schema is True or not schema:
            return rnd.choice([None, 1, "x", {}, []])
        if "$ref" in schema:
            return self.make(DEFS[schema["$ref"].rsplit("/", 1)[1]], depth)
        if "const" in schema:
            return schema["const"]
        if "enum" in schema:
            return rnd.choice(schema["enum"])
        parts = list(schema.get("allOf", []))
        for key in ("anyOf", "oneOf"):
            if key in schema:
                parts.append(rnd.choice(schema[key]))
        value = self.plain(schema, depth)
        for part in parts:
            more = self.make({**part, "type": part.get("type", schema.get("type"))} if "type" in schema else part, depth)
            value = {**value, **more} if isinstance(value, dict) and isinstance(more, dict) else more
        return value

    def plain(self, schema, depth):
        rnd, kind = self.random, schema.get("type")
        if isinstance(kind, list):
            kind = rnd.choice(kind)
        if kind == "string":
            return self.text() + "x" * schema.get("minLength", 0)
        if kind in ("integer", "number"):
            low = schema.get("minimum", -5)
            return rnd.choice([low, low + 1, min(schema.get("maximum", 2 ** 53), 2 ** 53)])
        if kind == "boolean":
            return rnd.random() < .5
        if kind == "array":
            return [self.make(schema.get("items", {}), depth + 1) for _ in range(rnd.randint(0, 2 if depth < 5 else 0))]
        if kind == "null":
            return None
        value = {}
        for name, item in schema.get("properties", {}).items():
            if name in schema.get("required", []) or depth < 5 and rnd.random() < .5:
                value[name] = self.make(item, depth + 1)
        return value

    def valid(self, name):
        """A value of that definition. The rare choice that clashes with a sibling is drawn again."""
        for _ in range(200):
            value = self.make(DEFS[name])
            if not problems(value, DEFS[name]):
                return value
        raise AssertionError(f"no valid {name}")

    def damage(self, value):
        """The same value with one thing wrong, somewhere."""
        rnd = self.random
        value = json.loads(json.dumps(value))
        spots = []

        def walk(node):
            for key in (node if isinstance(node, dict) else range(len(node))) if isinstance(node, (dict, list)) else ():
                spots.append((node, key))
                walk(node[key])
        walk(value)
        if not spots:
            return rnd.choice([None, 0, [], "?"])
        node, key = rnd.choice(spots)
        action = rnd.randrange(4)
        if action == 0:
            del node[key]
        elif action == 1 and isinstance(node, dict):
            node["surprise"] = {"deep": [node.pop(key)]}
        else:
            node[key] = rnd.choice([None, True, -1, 1e308, 2 ** 70, [], {}, [[[]]], {"type": "future"}, *NASTY[:-1]])
        return value
