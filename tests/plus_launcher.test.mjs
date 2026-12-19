// node --test tests/plus_launcher.test.mjs: New tab "+" -> Claudex opens a launcher copy, which opens the real tab and
// closes itself. Herdr can publish the real tab after the main copy's init, when the launcher's pane is the only Claudex
// pane of the space: the main copy must not take it as its bar. Real mod callbacks, a fake clock, no Herdr process.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../mods/claudex/main.js", import.meta.url), "utf8")
  .replace(/^import .*$/gm, "").replace("export default class", "class");
const space = { space: "s", folder: "/project" };

function host() {
  const timers = [], tasks = [], calls = [], storage = {}, shared = {};
  const files = { "/app/mods/claudex/lead/LEAD.md": "playbook" };
  const h = {
    now: 10000, calls, timers, props: {},
    // The "+" launcher tab: the launcher copy alone in it.
    spaces: [{ id: "s", active: true, folder: space.folder, tabs: [{ id: "launch", active: true, panes: 1 }] }],
    panes: [{ pane: "lp", tab: "launch", mod: "claudex" }],
    focus: { pane: "lp", tab: "launch" },
    async drain() { while (tasks.length) await tasks.shift(); },
    tick(ms) { for (const t of timers.filter((t) => t.ms === ms && !t.done)) t.fn(cx); },
    // Herdr publishes the real tab, then the launcher's tab goes.
    publish() {
      h.spaces[0].tabs.push({ id: "tab", active: true, panes: 1 });
      h.spaces[0].tabs[0].active = false;
      h.panes.push({ pane: "bar", tab: "tab", mod: "claudex" });
      h.focus = { pane: "bar", tab: "tab" };
    },
    async closeLauncher(view) {
      h.spaces[0].tabs = h.spaces[0].tabs.filter((t) => t.id !== "launch");
      h.panes = h.panes.filter((p) => p.tab !== "launch");
      await view.close(cx);
    },
  };
  function register(ms, fn) {
    const t = { ms, fn, cancel() { this.done = true; } };
    timers.push(t);
    return t;
  }
  const cx = h.cx = {
    timer: { every: register, after(ms, fn) { const t = register(ms, (cx) => { t.cancel(); fn(cx); }); return t; } },
    notify() {},
    spawn(fn) { tasks.push(Promise.resolve().then(() => fn(cx))); },
    async sleep(ms) { h.now += ms; },
  };
  const { Claudex } = vm.runInNewContext(source + "\n({ Claudex })", {
    View: class {}, checking: () => false, props: () => h.props,
    spaces: () => h.spaces, terminals: () => [], panes: () => h.panes, focused: () => h.focus,
    window: () => ({ visible: true }), Date: { now: () => h.now }, redraw() {},
    home: () => "/home/test", appHome: () => "/app",
    shared: (k) => shared[k], setShared(k, v) { shared[k] = v; },
    localStorage: { getItem: (k) => storage[k] ?? null, setItem(k, v) { storage[k] = v; } },
    run(name, args) { calls.push([name, args]); },
    async hc() { return { code: 0 }; },
    async exec(cmd, args) {
      if (cmd === "env") return { code: 0, stdout: "/project/.git\n" };
      if (cmd === "python3" && args[0] === "-I") return { code: 0, stdout: JSON.stringify([[args[4]], "", []]) };
      if (cmd === "mktemp") return { code: 0, stdout: "/tmp/claudex.0000000000" };
      return { code: 0, stdout: "{}" };
    },
    async readTextFile(path) { return files[path] ?? null; },
    async writeTextFile(path, text) { files[path] = text; },
  });
  h.init = (props) => {
    h.props = props;
    const view = new Claudex();
    view.init(props, h.cx);
    return view;
  };
  return h;
}
const splits = (h) => h.calls.filter(([cmd]) => cmd === "pane.split");

test("a main copy born before its tab is published never takes the launcher's pane as its bar", async () => {
  const h = host();
  const launcher = h.init({});
  h.tick(250); // the launcher opens the real tab
  assert.equal(JSON.stringify(h.calls.find(([cmd]) => cmd === "tab.new")?.[1]?.props), JSON.stringify({ space: "s", folder: "/project" }));
  // Herdr runs the main copy's init before it lists the new tab: only the launcher's pane is there.
  const main = h.init(space);
  assert.equal(main.mine(), null);
  h.publish();
  await h.closeLauncher(launcher);
  await h.drain();
  assert.equal(main.mine()?.pane, "bar");
  assert.equal(main.onScreen(), true);
  for (let i = 0; i < 3; i++) { h.tick(150); await h.drain(); } // the first build starts, then its first split
  assert.ok(splits(h).length >= 1, "the lead pane is split off the real tab's bar");
  assert.equal(splits(h)[0][1].pane, "bar");
});

test("a bar whose pane has gone is forgotten, and the tab's own pane is found again", async () => {
  const h = host();
  // Another Claudex pane, not a registered launcher, is the only one when the main copy starts.
  const main = h.init(space);
  assert.equal(main.mine()?.pane, "lp");
  h.publish();
  h.spaces[0].tabs = h.spaces[0].tabs.filter((t) => t.id !== "launch");
  h.panes = h.panes.filter((p) => p.tab !== "launch");
  assert.equal(main.mine()?.pane, "bar");
  await h.drain();
  assert.equal(main.onScreen(), true);
});

test("+ passes the space folder to the main copy, which keeps it when the space folder changes", async () => {
  const h = host();
  h.spaces[0].folder = "/home/max/";
  const launcher = h.init({});
  h.tick(250);
  const props = h.calls.find(([cmd]) => cmd === "tab.new")[1].props;
  assert.equal(props.folder, "/home/max");
  h.publish();
  await h.closeLauncher(launcher);
  h.spaces[0].folder = "/home/max/Dev/babytrack";
  const main = h.init(props);
  await h.drain();
  assert.equal(main.folder(), "/home/max");
});

test("+ opens Claudex in the folder of the tab it was opened from, like a new Claude or zsh tab", async () => {
  const h = host();
  h.focus = { space: "s", pane: "t1", tab: "other", cwd: "/home/max/Dev/babytrack/" };
  h.init({});
  h.tick(250);
  assert.equal(h.calls.find(([cmd]) => cmd === "tab.new")[1].props.folder, "/home/max/Dev/babytrack");
});

test("claudex-open's folder wins over the focus, and a focus in another space is ignored", async () => {
  let h = host();
  h.focus = { space: "s", pane: "lp", tab: "launch", cwd: null };
  h.init({ from: "/home/max/Dev/app" });
  h.tick(250);
  assert.equal(h.calls.find(([cmd]) => cmd === "tab.new")[1].props.folder, "/home/max/Dev/app");
  h = host();
  h.focus = { space: "elsewhere", pane: "t9", tab: "x", cwd: "/tmp/other" };
  h.init({});
  h.tick(250);
  assert.equal(h.calls.find(([cmd]) => cmd === "tab.new")[1].props.folder, "/project");
});
