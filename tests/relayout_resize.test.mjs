import test from "node:test";
import { directorHost, moduleSource } from "./director-host.js";
import assert from "node:assert/strict";
import vm from "node:vm";
import { strict } from "./helpers/strict.mjs";

const source = moduleSource("main");

// A restored tab. Herdr reports visibility, GPUI measures the entire window,
// and the root size callback only knows the size of the bar pane.
function host({ files = true, detail = false, zoom, sized } = {}) {
  const win = { visible: true, zoom }, viewport = { width: 1280, height: 820 };
  const tab = { id: "tab", active: true };
  const mod = (pane, name) => ({ tab: tab.id, pane, name, mod: "director" });
  const panes = [mod("bar", "Director"), mod("a", "🧑‍💼 Tech Lead Dev"), mod("b", "🧑‍💻 Dev Team"),
    { tab: tab.id, pane: "lead", terminal: "l" },
    { tab: tab.id, pane: "feed", terminal: "f", name: detail ? "Director · Task" : "Director" }];
  if (files) panes.push(mod("files", "Director files"));
  const terms = ["l", "f"].map((address) => ({ address, state: "live", created_ms: 1, argv: [address] }));
  if (detail) terms.push({ address: "d", state: "live", cwd: "/p",
    labels: { "director.role": "dev", "director.task": "Task" } });
  const storage = {
    "director.layout": "director-9", "director.files": JSON.stringify({ "/p": files }),
    "director.panes": JSON.stringify({ lead: { marker: "l", tab: tab.id }, feed: { marker: "f", tab: tab.id } }),
  };
  if (sized !== undefined) storage["director.sized"] = sized;
  let now = 10000, onSize;
  const timers = [], calls = [], tasks = [], measured = [];
  const cx = {
    notify() {}, spawn() {}, async sleep() {},
    timer: { every(ms, fn) {
      const t = { ms, fn, cancel() { this.done = true; }, is_done() { return this.done; } };
      timers.push(t);
      return t;
    } },
  };
  function element() {
    const el = strict({}, { get: (_, method) => (...args) => {
      if (method === "on_size_change") onSize = args[0];
      return el;
    } });
    return el;
  }
  const Director = vm.runInNewContext(source + "\nDirector", {
    View: class {}, checking: () => false, props: () => ({ space: "s", folder: "/p" }),
    spaces: () => [{ id: "s", active: true, tabs: [tab] }], focused: () => ({ pane: "lead" }),
    window: () => win, globalThis: { window: { viewport_size: () => viewport } },
    panes: () => panes, terminals: () => terms, Date: { now: () => now },
    ...directorHost(element), TicketsPart: { decisionTab: () => element() }, settings: () => ({ zoom: win.zoom }), div: element, h_flex: element, v_flex: element, image: element, Popover: { new: element },
    shared() {}, setShared() {}, localStorage: { getItem: (k) => storage[k], setItem(k, v) { storage[k] = v; } },
    openOverlay(spec) { calls.push(spec); },
    run(cmd, args) { calls.push([cmd, args.pane, args.direction, args.px]); },
    async exec(cmd, args) {
      measured.push([cmd, ...args]);
      const cols = args[1] === "l" && !calls.some(([, pane, way]) => pane === "lead" && way === "right") ? 40 : 50;
      return { stdout: JSON.stringify({ cols }) };
    },
  });
  const view = new Director();
  view.init({}, cx);
  // Settings and feed are settled. Run the real balancing task during sizing.
  Object.assign(view, { ready: true, feedPane: "feed", feedSize: detail ? "detail" : "overview",
    pick: detail ? "d" : null, feedShows: detail ? "d" : null, devSet: new Set(detail ? ["d"] : []) });
  cx.spawn = (fn) => tasks.push(fn(cx));
  function bar(width = 1000, height = 60) {
    onSize = null;
    view.render(cx);
    onSize({ width, height }, cx);
  }
  bar();
  function sample(ms = 200) {
    now += ms;
    timers.find((t) => t.ms === 200).fn(cx);
  }
  async function step() {
    now += 150;
    timers.filter((t) => t.ms === 150 && !t.done).at(-1).fn(cx);
    await Promise.all(tasks.splice(0));
  }
  async function finish() {
    assert.ok(view.building);
    for (let i = 0; i < 100 && view.building; i++) await step();
    assert.ok(!view.building);
  }
  // The check that runs every 1.5 s.
  function check(ms = 6000) {
    now += ms;
    timers.filter(t => t.ms === 1500 && !t.done).forEach(t => t.fn(cx));
  }
  return { view, viewport, win, tab, panes, calls, storage, measured, bar, sample, step, finish, cx, check,
    layout() { view.ensure(true, cx); } };
}

test("a move between screens debounces, sizes existing panes and balances the columns once", async () => {
  const h = host();
  h.viewport.width = 1450;
  h.bar(1170);
  h.sample(400);
  Object.assign(h.viewport, { width: 1491, height: 1080 });
  h.bar(1211);
  h.sample(400);
  assert.ok(!h.view.building);
  h.sample();
  await h.finish();
  assert.deepEqual(h.calls, [
    ["bar", "up", 3000], ["bar", "down", 54], ["lead", "up", 3000], ["lead", "down", 46],
    ["files", "right", 3000], ["files", "left", 320], ["feed", "down", 3000], ["feed", "up", 12],
    ["lead", "right", 40],
  ].map((args) => ["pane.resize", ...args]));
  h.bar(1211, 90);
  h.sample(2000);
  assert.ok(!h.view.building);
});

test("a tab laid out by an older version gets the height of the new bar, once, and keeps its terminals", async () => {
  const h = host();
  h.storage["director.layout"] = "director-8";
  h.panes.find(p => p.pane === "a").name = "Tech lead";
  h.panes.find(p => p.pane === "b").name = "Dev team";
  h.panes.find(p => p.pane === "files").name = "Inspector";
  h.check();
  await h.finish();
  assert.equal(h.storage["director.layout"], "director-9");
  const sizes = h.calls.filter(([cmd]) => cmd === "pane.resize").map(([, ...args]) => args);
  assert.deepEqual(sizes.slice(0, 4), [["bar", "up", 3000], ["bar", "down", 54], ["lead", "up", 3000], ["lead", "down", 46]]);
  assert.ok(!sizes.some(([pane, way, px]) => pane === "lead" && way === "down" && px > 46), "the lead's terminal is never pushed away");
  assert.ok(!h.calls.some(([cmd]) => /^(pane\.(split|close|swap)|terminal\.(close|new|send|kill|restart))/.test(cmd)));
  h.calls.length = 0;
  h.check();
  assert.ok(!h.view.building && !h.calls.some(([cmd]) => cmd === "pane.resize"), "once");
});

test("a layout pass in Brief mode gives both attached terminals identical title strips", async () => {
  const h = host();
  h.view.live.brief = { root: "/p" };
  h.layout();
  await h.finish();
  for (const slot of ["lead", "feed"]) {
    const sizes = h.calls.filter(([, pane, direction]) => pane === slot && ["up", "down"].includes(direction));
    assert.deepEqual(sizes, [["pane.resize", slot, "down", 3000], ["pane.resize", slot, "up", 12]]);
  }
  assert.ok(!h.calls.some(([cmd, pane]) => pane === "lead" && cmd.startsWith("terminal.")));
});

test("zoom alone resizes the bar without rebuilding the terminal panes", async () => {
  const h = host();
  h.win.zoom = 0.56;
  h.sample();
  h.sample(600);
  await h.finish();
  assert.ok(h.calls.every(([cmd]) => cmd === "pane.resize"));
  assert.deepEqual(h.calls[1], ["pane.resize", "bar", "down", 54]);
  h.sample(1000);
  assert.ok(!h.view.building);
});

test("a tab reopened at another zoom or window size gets its sizes back by itself, once", async () => {
  for (const [zoom, sized] of [[0.8, { width: 1280, height: 820, zoom: 0.56 }], [1, { width: 1920, height: 820, zoom: 1 }],
    [1, { width: 1280, height: 1400, zoom: 1 }]]) {
    const h = host({ zoom, sized: JSON.stringify(sized) });
    h.sample(400);
    assert.ok(!h.view.building, "the window may still be settling");
    h.sample(600);
    await h.finish();
    assert.ok(h.calls.every(([cmd]) => cmd === "pane.resize"));
    assert.deepEqual(h.calls[1], ["pane.resize", "bar", "down", 54]);
    assert.deepEqual(JSON.parse(h.storage["director.sized"]), { width: 1280, height: 820, zoom });
    h.sample(1000);
    assert.ok(!h.view.building);
  }
});

test("a tab reopened in the same window keeps the panes the user dragged", () => {
  // Without a usable size, from a first start or an earlier version, the window counts as the same.
  for (const sized of [JSON.stringify({ width: 1280, height: 820, zoom: 1 }), JSON.stringify({ width: 1300, height: 800, zoom: 1 }),
    undefined, "", "{", "null", "{}", '{"width":0,"height":0,"zoom":0}', '{"width":"1","height":820,"zoom":1}']) {
    const h = host({ sized });
    for (let i = 0; i < 5; i++) { h.bar(700, 400); h.sample(1000); }
    assert.ok(!h.view.building, String(sized));
    assert.deepEqual(h.calls, []);
    assert.ok(JSON.parse(h.storage["director.sized"]).width > 1000, "known at the next opening");
  }
});

test("sizing cut by a close starts again at the next opening", async () => {
  const sized = JSON.stringify({ width: 1280, height: 820, zoom: 0.56 });
  const h = host({ zoom: 1, sized });
  h.sample(1000);
  for (let i = 0; i < 10; i++) await h.step();
  assert.ok(h.calls.length && h.view.building);
  assert.equal(h.storage["director.sized"], sized);
  const again = host({ zoom: 1, sized: h.storage["director.sized"] });
  again.sample(1000);
  await again.finish();
  assert.deepEqual(again.calls[1], ["pane.resize", "bar", "down", 54]);
});

test("pane and sidebar drags, small changes and a drag back below threshold leave the layout alone", () => {
  const h = host();
  h.bar(700, 400);
  h.sample(1000);
  h.viewport.width += 119;
  h.viewport.height -= 119;
  h.bar();
  h.sample(1000);
  h.viewport.width += 100;
  h.bar();
  h.sample(400);
  h.viewport.width -= 100;
  h.sample(200);
  h.sample(1000);
  assert.ok(!h.view.building);
  assert.deepEqual(h.calls, []);
});

test("height alone triggers sizing with Files hidden and keeps the selected dev attached", async () => {
  const h = host({ files: false, detail: true });
  h.viewport.height -= 120;
  h.sample();
  h.sample(600);
  await h.finish();
  assert.ok(h.calls.every(([cmd, pane]) => cmd === "pane.resize" && pane !== "files"));
  assert.deepEqual(h.calls.filter(([, pane]) => pane === "feed").map((a) => a.slice(2)), [["up", 3000], ["down", 102]]);
  assert.ok(h.measured.some(([cmd, op, address]) => cmd === "hc" && op === "get" && address === "d"));
});

test("wait for a visible, active and unzoomed tab, including during sizing", async () => {
  const h = host();
  h.viewport.width -= 200;
  h.bar();
  h.win.visible = false;
  h.sample(1000);
  assert.ok(!h.view.building);
  h.tab.active = false;
  h.win.visible = true;
  h.sample();
  assert.ok(!h.view.building);
  h.tab.active = true;
  h.panes[0].zoomed = true;
  h.sample();
  assert.ok(!h.view.building);
  h.panes[0].zoomed = false;
  h.sample();
  assert.ok(h.view.building);
  h.win.visible = false;
  for (let i = 0; i < 15; i++) await h.step();
  assert.deepEqual(h.calls, []);
  h.win.visible = true;
  await h.finish();
});

test("switching tabs during the balance task defers the measurement until the tab returns", async () => {
  const h = host();
  h.viewport.width += 200;
  h.bar();
  h.sample(600);
  h.cx.sleep = async () => { h.tab.active = false; };
  for (let i = 0; i < 80 && h.tab.active; i++) await h.step();
  assert.equal(h.tab.active, false);
  assert.deepEqual(h.measured, []);
  h.cx.sleep = async () => {};
  h.tab.active = true;
  await h.finish();
  assert.deepEqual(h.calls.at(-1), ["pane.resize", "lead", "right", 40]);
});

test("Layout absorbs an early change and a later one waits until the build ends", async () => {
  const h = host();
  h.layout();
  const build = h.view.building;
  h.viewport.width += 200;
  h.bar();
  h.sample(800);
  assert.equal(h.view.building, build);
  for (let i = 0; i < 15 && !h.calls.length; i++) await h.step();
  assert.ok(h.calls.length);
  h.viewport.width -= 200;
  h.bar();
  h.sample(800);
  assert.equal(h.view.building, build);
  await h.finish();
  h.sample();
  await h.finish();
  h.sample(1000);
  assert.ok(!h.view.building);
  assert.equal(h.calls.filter(([, pane, dir]) => pane === "bar" && dir === "up").length, 2);
});

test("a resize never repairs missing panes or undoes a manual Files close", () => {
  for (const id of ["lead", "a", "files"]) {
    const h = host();
    h.panes.splice(h.panes.findIndex((p) => p.pane === id), 1);
    h.viewport.width += 200;
    h.bar();
    h.sample(1000);
    assert.ok(!h.view.building);
    assert.deepEqual(h.calls, []);
  }
});

test("Settings opens at 960 x 680 and never fills a smaller window", () => {
  const h = host();
  for (const [width, height, expected] of [[1000, 700, [0.9, 0.86]], [2560, 1400, [960, 680]], [1300, 760, [960, 0.86]]]) {
    Object.assign(h.viewport, { width, height });
    h.view.openSettings("agents", "codex");
    const { width: w, height: hh, props } = h.calls.at(-1);
    assert.deepEqual([w, hh], expected);
    assert.deepEqual([props.part, props.section, props.target], ["settings", "agents", "codex"]);
  }
});
