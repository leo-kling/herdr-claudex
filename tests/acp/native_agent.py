#!/usr/bin/env python3
"""A stand-in for an agent with its own terminal, such as Antigravity. It plays the same scripts as fake_agent.py
(say, sleep, write, run and a permission), so a scenario can be compared between the two.

    native_agent.py SCRIPT.json [the engine's flags, logged]
"""
import json
import os
import re
import subprocess
import sys
import termios
import time
import tty

SCRIPT = json.load(open(sys.argv[1], encoding="utf-8"))


def log(**entry):
    with open(SCRIPT["log"], "a", encoding="utf-8") as file:
        file.write(json.dumps({"t": time.time(), "pid": os.getpid(), **entry}) + "\n")


def show(text):
    os.write(1, text.replace("\n", "\r\n").encode())


def report(state):
    show(f"\x1b]7501;state={state}:app=antigravity\x07")


def message():
    """One submitted line or paste."""
    data = b""
    while True:
        data += os.read(0, 65536)
        if b"\x03" in data:
            sys.exit(0)
        pasted = data.count(b"\x1b[200~") - data.count(b"\x1b[201~")
        if data.endswith(b"\r") and not pasted:
            text = re.sub(r"\x1b\[20[01]~", "", data.decode()).strip()
            return re.sub(r"^<hc from=[^>]*>(.*)</hc>$", r"\1", text, flags=re.S)


def play(step):
    if "say" in step:
        show(step["say"] + "\n")
    elif "sleep" in step:
        time.sleep(step["sleep"])
    elif "write" in step:
        with open(step["write"], "w") as file:
            file.write(step.get("text", ""))
    elif "run" in step:
        ran = subprocess.run(step["run"], capture_output=True, text=True, stdin=subprocess.DEVNULL)
        log(event="ran", code=ran.returncode, out=ran.stdout[-2000:], err=ran.stderr[-500:])
    elif "ask" in step:
        show(step["params"]["toolCall"]["title"] + "\n")
        for number, option in enumerate(step["params"]["options"], 1):
            show(f"  {number}. {option['name']}\n")
        report("blocked")
        picked = message()
        while picked not in [str(number + 1) for number in range(len(step["params"]["options"]))]:
            picked = message()
        report("working")
        log(answer={"outcome": {"outcome": "selected", "optionId": step["params"]["options"][int(picked) - 1]["optionId"]}})
    elif "exit" in step:
        sys.exit(step["exit"])


def main():
    old = termios.tcgetattr(0)
    tty.setraw(0)
    try:
        log(event="start", argv=sys.argv[2:], cwd=os.getcwd())
        show("\x1b[?2004hNative stand-in\n")
        report("idle")
        turn, turns = 0, SCRIPT["turns"]
        while True:
            text = message()
            log(**{"in": {"method": "session/prompt", "params": {"prompt": [{"type": "text", "text": text}]}}})
            report("working")
            for step in turns[min(turn, len(turns) - 1)]:
                play(step)
            turn += 1
            report("idle")
    finally:
        termios.tcsetattr(0, termios.TCSADRAIN, old)


if __name__ == "__main__":
    main()
