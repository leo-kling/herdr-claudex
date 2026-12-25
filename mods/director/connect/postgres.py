"""One query on a Postgres server, with the standard library only (see CONTRACT.md, "Connections").

Protocol 3.0 with TLS, SCRAM-SHA-256, MD5 and clear-text sign-in. pg8000 was considered: its current release needs
Python 3.11, and with its dependencies the last one for 3.9 is about 30,000 lines.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import math
import re
import secrets
import socket
import ssl
import stringprep
import struct
import unicodedata

MAX_BYTES = 5 * 1024 * 1024
READS = ("select", "with", "values", "table", "show", "explain")
INTEGERS, FLOATS, JSONS, BOOLEAN = (20, 21, 23, 26), (700, 701), (114, 3802), 16


class TooLarge(ValueError):
    """The answer is over MAX_BYTES."""


class ServerError(ValueError):
    """What the server refused, in its own words."""

    def __init__(self, fields: dict[str, str]):
        self.code = fields.get("C", "")
        super().__init__(fields.get("M") or "the server gave no reason")


def first_word(sql: str) -> str:
    """The statement's first word, after spaces, parentheses and comments (which nest)."""
    at, depth = 0, 0
    while at < len(sql):
        if sql.startswith("/*", at):
            depth, at = depth + 1, at + 2
        elif depth:
            depth, at = (depth - 1, at + 2) if sql.startswith("*/", at) else (depth, at + 1)
        elif sql.startswith("--", at):
            at = min((i for i in (sql.find("\n", at), sql.find("\r", at)) if i >= 0), default=len(sql))
        elif sql[at].isspace() or sql[at] == "(":
            at += 1
        else:
            break
    return re.match(r"\w*", sql[at:]).group().lower()


def prepared(password: str) -> str:
    """SASLprep (RFC 4013). Like the server, a password it forbids is used as it is."""
    text = "".join(" " if stringprep.in_table_c12(c) else c for c in password if not stringprep.in_table_b1(c))
    text = unicodedata.normalize("NFKC", text)
    bad = (stringprep.in_table_c12, stringprep.in_table_c21_c22, stringprep.in_table_c3, stringprep.in_table_c4, stringprep.in_table_c5,
           stringprep.in_table_c6, stringprep.in_table_c7, stringprep.in_table_c8, stringprep.in_table_c9, stringprep.in_table_a1)
    return password if not text or any(test(c) for c in text for test in bad) else text


class Scram:
    """SCRAM-SHA-256 (RFC 7677), without channel binding. It also proves that the server knows the password."""

    def __init__(self, password: str):
        self.password = prepared(password).encode()
        self.nonce = base64.b64encode(secrets.token_bytes(18)).decode()
        self.first = f"n=,r={self.nonce}"
        self.signature = None

    def answer(self, challenge: str) -> str:
        parts = dict(part.split("=", 1) for part in challenge.split(",") if "=" in part)
        nonce, salt, rounds = parts.get("r", ""), base64.b64decode(parts.get("s", "")), int(parts.get("i", "0"))
        if not nonce.startswith(self.nonce) or nonce == self.nonce or not salt or not 1 <= rounds <= 10_000_000:
            raise ValueError("the server's sign-in answer is not valid")
        salted = hashlib.pbkdf2_hmac("sha256", self.password, salt, rounds)
        key = hmac.digest(salted, b"Client Key", "sha256")
        last = f"c=biws,r={nonce}"
        signed = f"{self.first},{challenge},{last}".encode()
        proof = bytes(a ^ b for a, b in zip(key, hmac.digest(hashlib.sha256(key).digest(), signed, "sha256")))
        self.signature = base64.b64encode(hmac.digest(hmac.digest(salted, b"Server Key", "sha256"), signed, "sha256")).decode()
        return f"{last},p={base64.b64encode(proof).decode()}"

    def verify(self, final: str) -> None:
        if not self.signature or not hmac.compare_digest(final.split(",")[0].encode(), f"v={self.signature}".encode()):
            raise ValueError("the server could not prove that it knows this password")
        self.signature = "proven"


class Connection:
    """tls: the context to use, or None for a connection in clear."""

    def __init__(self, config: dict, password: str | None, tls: ssl.SSLContext | None, timeout: float):
        self.user, self.password, self.size = config["user"], password, 0
        self.sock = socket.create_connection((config["host"], config["port"]), timeout)
        try:
            if tls:
                self.sock.sendall(struct.pack("!ii", 8, 80877103))
                if self.sock.recv(1) != b"S":  # exactly one byte: nothing sent in clear can pass for an encrypted answer
                    raise ValueError("the server does not offer an encrypted connection")
                self.sock = tls.wrap_socket(self.sock, server_hostname=config["host"])
            self.input = self.sock.makefile("rb")
            start = {"user": config["user"], "database": config["database"], "client_encoding": "UTF8", "application_name": "Director"}
            body = struct.pack("!i", 196608) + b"".join(text(k) + text(v) for k, v in start.items()) + b"\0"
            self.sock.sendall(struct.pack("!i", len(body) + 4) + body)
            self.sign_in()
        except BaseException:
            self.sock.close()
            raise

    def close(self) -> None:
        try:
            self.send((b"X", b""))
        except OSError:
            pass
        self.input.close()
        self.sock.close()

    def send(self, *messages: tuple[bytes, bytes]) -> None:
        self.sock.sendall(b"".join(kind + struct.pack("!i", len(body) + 4) + body for kind, body in messages))

    def take(self, size: int) -> bytes:
        data = self.input.read(size)
        if len(data) != size:
            raise ValueError("the server closed the connection")
        return data

    def receive(self) -> tuple[bytes, bytes]:
        kind, size = struct.unpack("!ci", self.take(5))
        self.size += size
        if size < 4 or self.size > MAX_BYTES:
            raise TooLarge(f"the answer is larger than {MAX_BYTES >> 20} MB")
        return kind, self.take(size - 4)

    def sign_in(self) -> None:
        scram = None
        while True:
            kind, body = self.receive()
            if kind == b"E":
                raise ServerError(fields(body))
            if kind == b"Z":
                return
            if kind != b"R":  # parameters, the key to cancel, notices
                continue
            step, rest = struct.unpack("!i", body[:4])[0], body[4:]
            if step == 0:
                if scram and scram.signature != "proven":
                    raise ValueError("the server could not prove that it knows this password")
                continue
            if step in (3, 5, 10) and self.password is None:
                raise ValueError("the server asks for a password")
            if step == 3:
                self.send((b"p", text(self.password)))
            elif step == 5:
                inner = hashlib.md5(self.password.encode() + self.user.encode()).hexdigest().encode()
                self.send((b"p", text("md5" + hashlib.md5(inner + rest[:4]).hexdigest())))
            elif step == 10 and b"SCRAM-SHA-256" in rest.split(b"\0"):
                scram = Scram(self.password)
                first = f"n,,{scram.first}".encode()
                self.send((b"p", text("SCRAM-SHA-256") + struct.pack("!i", len(first)) + first))
            elif step == 11 and scram:
                self.send((b"p", scram.answer(rest.decode()).encode()))
            elif step == 12 and scram:
                scram.verify(rest.decode())
            else:
                raise ValueError("the server asks for a way to sign in that Director does not know")

    def run(self, *messages: tuple[bytes, bytes]) -> dict:
        """Send, then read until the server is ready again."""
        self.send(*messages)
        out: dict = {"columns": [], "rows": [], "command": "", "truncated": False}
        kinds, error = [], None
        while True:
            kind, body = self.receive()
            if kind == b"Z":
                if error:
                    raise error
                return out
            if kind == b"E":
                error = error or ServerError(fields(body))
            elif kind == b"T":
                out["columns"], kinds = columns(body)
            elif kind == b"D":
                out["rows"].append(row(body, kinds))
            elif kind == b"C":
                out["command"] = body[:-1].decode()
            elif kind == b"s":
                out["truncated"] = True
            elif kind in (b"G", b"H"):
                raise ValueError("COPY is not supported here")


def text(value: str) -> bytes:
    if "\0" in value:
        raise ValueError("a value contains a null character")
    return value.encode() + b"\0"


def fields(body: bytes) -> dict[str, str]:
    return {part[:1].decode(): part[1:].decode(errors="replace") for part in body.split(b"\0") if part}


def columns(body: bytes) -> tuple[list[str], list[int]]:
    names, kinds, at = [], [], 2
    for _ in range(struct.unpack("!h", body[:2])[0]):
        end = body.index(b"\0", at)
        names.append(body[at:end].decode())
        kinds.append(struct.unpack("!i", body[end + 7:end + 11])[0])
        at = end + 19
    return names, kinds


def row(body: bytes, kinds: list[int]) -> list:
    values, at = [], 2
    for kind in kinds:
        size = struct.unpack("!i", body[at:at + 4])[0]
        at += 4
        values.append(None if size < 0 else value(body[at:at + size].decode(), kind))
        at += max(size, 0)
    return values


def value(raw: str, kind: int):
    """Exact numbers and dates stay text, as Postgres writes them."""
    if kind == BOOLEAN:
        return raw == "t"
    if kind in INTEGERS:
        return int(raw)
    if kind in FLOATS:
        return float(raw) if math.isfinite(float(raw)) else raw
    return json.loads(raw) if kind in JSONS else raw


def parameter(given) -> bytes:
    if given is None:
        return struct.pack("!i", -1)
    raw = (given if isinstance(given, str) else json.dumps(given, ensure_ascii=False)).encode()
    return struct.pack("!i", len(raw)) + raw


def query(config: dict, password: str | None, tls: ssl.SSLContext | None, sql: str, params: list, limit: int, seconds: int) -> dict:
    """Run one statement in its own transaction, read-only unless the connection allows writes."""
    writes = config["writes"]
    if not writes and first_word(sql) not in READS:
        raise ValueError("this connection only reads, so the query must start with " + ", ".join(w.upper() for w in READS[:-1])
                         + f" or {READS[-1].upper()}")
    connection = Connection(config, password, tls, seconds + 5)
    try:
        # A query before the user's one: from there Postgres refuses to turn a read-only transaction into another kind.
        connection.run((b"Q", text(f"BEGIN{'' if writes else ' READ ONLY'}; SET LOCAL statement_timeout = {seconds * 1000}; SELECT 1")))
        try:
            out = connection.run(
                (b"P", b"\0" + text(sql) + struct.pack("!h", 0)),
                (b"B", b"\0\0" + struct.pack("!hh", 0, len(params)) + b"".join(map(parameter, params)) + struct.pack("!h", 0)),
                (b"D", b"P\0"), (b"E", b"\0" + struct.pack("!i", limit)), (b"S", b""))
        except TooLarge as exc:
            raise ValueError(f"{exc}. Ask for fewer rows or columns{', nothing was changed' if writes else ''}") from exc
        if connection.run((b"Q", text("COMMIT" if writes else "ROLLBACK")))["command"] != ("COMMIT" if writes else "ROLLBACK"):
            raise ValueError("the server did not keep the change")
        return out
    finally:
        connection.close()
