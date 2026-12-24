#!/usr/bin/env python3
"""An ACP agent that does exactly what a JSON script says, including everything a real one should not do.

    fake_agent.py SCRIPT.json [any arguments, logged]

The script is an object. Every key is optional:
  log        file that gets one JSON line per message received, answer, signal and start
  ignore     signal names to ignore, for example ["SIGTERM"]
  deaf       true: never read stdin
  keep       true: stay alive after stdin closes
  start      steps run before anything is read
  session    fields added to the session/new and session/load results (modes, configOptions, models)
  on         {method: steps} replaces the usual answer to that request
  turns      list of step lists, one per prompt. The last one repeats

A step is an object with one of these keys:
  say, think: text chunk        update: a session/update body         send: a whole JSON-RPC message
  raw: text written as is       hex: bytes written as is              fill: N, one JSON line of N bytes
  ask: method (with params, and nowait to go on without the answer)   stderr: text
  sleep: seconds                cancel: seconds to wait for session/cancel
  reply: result                 error: {code, message}                quiet: end without answering
  exit: code                    signal: name, sent to itself          spawn: true, start a child that ignores signals
  close: true, close stdout but stay alive
  write: path, with text        run: argv, run in the current folder (output goes to the log)
  after: steps run after the turn has ended
Any step takes times: N. In a text, {n} is the repeat number and {prompt} the text received.
"""
import json
import os
import signal
import subprocess
import sys
import threading
import time

SCRIPT = json.load(open(sys.argv[1], encoding="utf-8"))
OUT, ERR = sys.stdout.buffer, sys.stderr.buffer
write_lock, log_lock = threading.Lock(), threading.Lock()
answers, answered, cancelled = {}, threading.Condition(), threading.Event()
state = {"turn": 0, "ask": 0, "session": f"s-{os.getpid()}", "config": SCRIPT.get("session", {}).get("configOptions")}


def log(**entry):
    if SCRIPT.get("log"):
        with log_lock, open(SCRIPT["log"], "a", encoding="utf-8") as file:
            file.write(json.dumps({"t": time.time(), "pid": os.getpid(), **entry}) + "\n")


def put(data):
    with write_lock:
        OUT.write(data)
        OUT.flush()


def send(message):
    put(json.dumps({"jsonrpc": "2.0", **message}, ensure_ascii=False).encode("utf-8", "surrogatepass") + b"\n")


def update(body):
    send({"method": "session/update", "params": {"sessionId": state["session"], "update": body}})


def chunk(kind, text):
    update({"sessionUpdate": kind, "content": {"type": "text", "text": text}})


def ask(step):
    state["ask"] += 1
    ident = step.get("id", f"ask-{state['ask']}")
    params = {"sessionId": state["session"], **step.get("params", {})}
    send({"id": ident, "method": step["ask"], "params": params})
    if step.get("nowait"):
        return
    with answered:
        answered.wait_for(lambda: ident in answers, step.get("timeout", 600))
    log(answer=answers.get(ident), to=ident)


def run(steps, ident=None, prompt=""):
    """Play steps. True when the request has been answered, or must not be."""
    done = False
    for step in steps:
        for number in range(step.get("times", 1)):
            text = lambda key: step[key].replace("{n}", str(number)).replace("{prompt}", prompt)
            if "say" in step:
                chunk("agent_message_chunk", text("say"))
            elif "think" in step:
                chunk("agent_thought_chunk", text("think"))
            elif "update" in step:
                update(step["update"])
            elif "send" in step:
                send(json.loads(json.dumps(step["send"]).replace("$SESSION", state["session"])))
            elif "raw" in step:
                put(text("raw").encode("utf-8", "surrogatepass"))
            elif "hex" in step:
                put(bytes.fromhex(step["hex"]))
            elif "fill" in step:
                chunk("agent_message_chunk", step.get("of", "x") * step["fill"])
            elif "ask" in step:
                ask(step)
            elif "stderr" in step:
                ERR.write(text("stderr").encode())
                ERR.flush()
            elif "sleep" in step:
                time.sleep(step["sleep"])
            elif "cancel" in step:
                log(event="cancel seen" if cancelled.wait(step["cancel"]) else "no cancel")
            elif "reply" in step:
                send({"id": ident, "result": step["reply"]})
                done = True
            elif "error" in step:
                send({"id": ident, "error": step["error"]})
                done = True
            elif "quiet" in step:
                done = True
            elif "exit" in step:
                log(event="exit")
                os._exit(step["exit"])
            elif "write" in step:
                with open(step["write"], "w") as file:
                    file.write(step.get("text", ""))
            elif "run" in step:
                ran = subprocess.run(step["run"], capture_output=True, text=True, stdin=subprocess.DEVNULL)
                log(event="ran", code=ran.returncode, out=ran.stdout[-2000:], err=ran.stderr[-500:])
            elif "close" in step:
                os.close(1)
            elif "signal" in step:
                os.kill(os.getpid(), getattr(signal, step["signal"]))
            elif "spawn" in step:
                code = ("import signal,time\nfor s in (1,2,15): signal.signal(s, signal.SIG_IGN)\ntime.sleep(600)")
                child = subprocess.Popen([sys.executable, "-c", code], stdin=subprocess.DEVNULL,
                                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                log(event="child", child=child.pid)
            elif "after" in step:
                threading.Timer(step.get("delay", 0), run, (step["after"],)).start()
    return done


def handle(message):
    method, ident, params = message["method"], message.get("id"), message.get("params") or {}
    if method in SCRIPT.get("on", {}):
        if run(SCRIPT["on"][method], ident):
            return
    if method == "initialize":
        result = {"protocolVersion": 1, "agentCapabilities": SCRIPT.get("capabilities", {}),
                  "agentInfo": {"name": "fake", "version": SCRIPT.get("version", "1.0.0")}}
    elif method in ("session/new", "session/load", "session/resume"):
        if method != "session/new":
            state["session"] = params.get("sessionId")
        result = {**({"sessionId": state["session"]} if method == "session/new" else {}), **SCRIPT.get("session", {})}
    elif method == "session/prompt":
        cancelled.clear()
        text = "".join(block.get("text", "") for block in params.get("prompt", []))
        turns = SCRIPT.get("turns") or [[{"say": "You said: {prompt}"}]]
        steps = turns[min(state["turn"], len(turns) - 1)]
        state["turn"] += 1
        later = [step for step in steps if "after" in step]
        if not run([step for step in steps if "after" not in step], ident, text):
            send({"id": ident, "result": {"stopReason": "cancelled" if cancelled.is_set() else "end_turn"}})
        run(later)
        return
    elif method == "session/set_config_option":
        for option in state["config"] or []:
            if option["id"] == params.get("configId"):
                option["currentValue"] = params.get("value")
        result = {"configOptions": state["config"] or []}
    elif method in ("session/set_mode", "session/set_model", "session/close", "authenticate"):
        result = {}
    else:
        send({"id": ident, "error": {"code": -32601, "message": f"no {method}"}})
        return
    send({"id": ident, "result": result})


def on_signal(number, _frame):
    log(event="signal", name=signal.Signals(number).name)
    os._exit(128 + number)


def main():
    for name in ("SIGTERM", "SIGHUP", "SIGINT"):
        signal.signal(getattr(signal, name), signal.SIG_IGN if name in SCRIPT.get("ignore", []) else on_signal)
    log(event="start", argv=sys.argv[2:], cwd=os.getcwd(), env=dict(os.environ))
    run(SCRIPT.get("start", []))
    while SCRIPT.get("deaf"):
        time.sleep(60)
    for line in sys.stdin.buffer:
        try:
            message = json.loads(line)
        except ValueError:
            log(event="not json", line=line[:200].decode(errors="replace"))
            continue
        log(**{"in": message})
        if "method" not in message:
            with answered:
                answers[message.get("id")] = message.get("result", message.get("error"))
                answered.notify_all()
        elif message["method"] == "session/cancel":
            cancelled.set()
        elif "id" in message:
            threading.Thread(target=handle, args=(message,), daemon=True).start()
    log(event="eof")
    while SCRIPT.get("keep"):
        time.sleep(60)
    os._exit(0)


if __name__ == "__main__":
    main()
