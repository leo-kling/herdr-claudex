import test from "node:test";
import { directorHost } from "./director-host.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../mods/director/main.js", import.meta.url), "utf8")
  .replace(/^import .*$/gm, "").replace("export default class", "class");
const waiting = "Waiting for this window to be on screen to set up Director…";

function host() {
  const win = { visible: false }, tab = { id: "tab", active: true };
  const panes = [{ tab: tab.id, pane: "bar", mod: "director" }], terms = [];
  const timers = [], calls = [], labels = [];
  let now = 10000;
  const cx = {
    notify() {}, spawn() {}, // Settings and prompts are already loaded below.
    timer: { every(ms, fn) {
      const task = { ms, fn, cancel() { this.done = true; }, is_done() { return this.done; } };
      timers.push(task);
      return task;
    } },
  };
  function element() {
    const el = new Proxy({}, { get: (_, method) => (...args) => {
      if (method === "child" && typeof args[0] === "string") labels.push(args[0]);
      if (method === "when" && args[0]) args[1](el);
      return el;
    } });
    return el;
  }
  const Director = vm.runInNewContext(source + "\nDirector", {
    View: class {}, checking: () => false, props: () => ({ space: "s", folder: "/project" }),
    spaces: () => [{ id: "s", active: true, tabs: [tab] }], window: () => win,
    panes: () => panes, terminals: () => terms, Date: { now: () => now },
    ...directorHost(element), TicketsPart: { decisionTab: () => element() }, div: element, h_flex: element, v_flex: element, image: element, Popover: { new: element },
    shared() {}, localStorage: { getItem() {}, setItem() {} },
    run(cmd, args) { calls.push([cmd, args]); },
  });
  const view = new Director();
  view.init({}, cx);
  view.ready = true;
  return {
    win, tab, panes, terms, view, calls,
    render() { labels.length = 0; view.render(cx); return [...labels]; },
    tick() {
      now += 150;
      for (const t of timers.filter((t) => t.ms === 150 && !t.done)) t.fn(cx);
    },
  };
}

test("a hidden window waits for visibility, then starts the first build on the short timer", () => {
  const h = host();
  assert.deepEqual(h.render(), ["Setting up Director…", waiting]);
  h.tick();
  h.tick();
  assert.ok(!h.view.building);
  assert.deepEqual(h.calls, []);
  h.win.visible = true;
  assert.ok(h.render().includes("Starting…"));
  h.tick();
  assert.ok(h.render().includes("Creating panes…"));
  h.tick();
  assert.deepEqual(h.calls.map(([cmd, args]) => [cmd, args.pane]), [["pane.split", "bar"]]);
});

test("waiting also covers a partial tab without a lead, but leaves an existing lead alone", () => {
  const h = host();
  const bar = h.panes.pop();
  assert.ok(h.render().includes(waiting));
  h.panes.push(bar);
  h.panes.push({ tab: "tab", pane: "files", mod: "director", name: "Director files" });
  assert.ok(h.render().includes(waiting));
  h.panes.push({ tab: "tab", pane: "lead", terminal: "t1" });
  h.terms.push({ address: "t1", state: "live", created_ms: 1, argv: ["lead-marker"] });
  h.view.owned.lead = { tab: "tab", marker: "lead-marker" };
  assert.ok(h.render().includes("⋯"));
  h.win.visible = true;
  h.tick();
  assert.ok(!h.view.building);
});

test("a hidden mid-build window keeps its progress and resumes only in the active tab", () => {
  const h = host();
  h.win.visible = true;
  h.tick();
  const build = h.view.building;
  assert.ok(build);
  h.win.visible = false;
  h.view.compactLoader = true;
  assert.deepEqual(h.render(), ["Director", waiting]);
  for (let i = 0; i < 420; i++) h.tick();
  h.tab.active = false;
  h.win.visible = true;
  h.tick();
  assert.deepEqual(h.calls, []);
  h.tab.active = true;
  h.tick();
  assert.equal(h.view.building, build);
  assert.deepEqual(h.render(), ["Director", "Creating panes…"]);
  assert.deepEqual(h.calls.map(([cmd]) => cmd), ["pane.split"]);
});

test("hiding the window after a stalled split does not cover Layout again", () => {
  const h = host();
  h.win.visible = true;
  for (let i = 0; i < 180; i++) h.tick(); // No terminal appears before the loader expires.
  assert.ok(h.render().includes("⋯"));
  h.win.visible = false;
  assert.ok(h.render().includes("⋯"));
});
