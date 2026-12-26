// node --test tests/cover.test.mjs — the loading screen over the Director tab, with real timers of the mod and a fake clock.
import test from "node:test";
import assert from "node:assert/strict";
import { host, space, engine, elapse, openPage } from "./helpers/panes.mjs";

// A host that applies pane commands. stuck: Herdr never makes the pane asked for. broken: the command throws.
function covered({ files = false, stuck = false, broken = false, prepare } = {}) {
  const h = host();
  let n = 0;
  h.files["/app/mods/director/lead/LEAD.md"] = "playbook";
  h.storage["director.files"] = JSON.stringify({ "/project": files });
  h.run = (name, a) => {
    if (name === "pane.split") {
      if (broken) throw Error("no such pane");
      if (stuck) return;
      const pane = { pane: "p" + ++n, tab: "tab" };
      if (a.mod) pane.mod = a.mod;
      else {
        Object.assign(pane, { terminal: "t-" + pane.pane, program: engine });
        h.terms.push({ address: pane.terminal, created_ms: h.now, state: "live", status: null, argv: a.argv });
      }
      h.panes.push(pane);
      h.focus = { pane: pane.pane, tab: "tab", terminal: pane.terminal ?? null }; // as Herdr does
    }
    if (name === "pane.rename") h.panes.find(p => p.pane === a.pane).name = a.name;
    if (name === "pane.close") h.panes.splice(h.panes.findIndex(p => p.pane === a.pane), 1);
  };
  prepare?.(h);
  h.drawn = view => {
    delete h.childIds["director-cover"];
    delete h.controls["director-cover"];
    h.labels.length = 0;
    view.render(h.cx);
    return "director-cover" in h.childIds;
  };
  // What the headers and the side panel put in the store they share with the bar.
  h.fill = view => { Object.assign(view.live, { batch: {}, review: { cards: [], files: { local: {}, tab: "files" } } }); };
  h.start = async () => {
    const view = h.init(space);
    view.viewport = view.sizedFor = { width: 1280, height: 800, zoom: 1 }; // no GPUI window here to measure
    await h.drain();
    return view;
  };
  return h;
}
const lead = (h, view) => h.panes.find(p => p.pane === view.owned.lead?.pane) ?? view.leadOf(view.inTab());
const until = async (h, ok, ms = 30000) => {
  const from = h.now;
  while (!ok() && h.now - from < ms) await elapse(h, 50);
  assert.ok(ok(), "never happened");
  return h.now - from;
};

test("one screen covers the tab from the first pane to the last size, then fades once everything has something to show", async () => {
  const h = covered({ files: true }), view = await h.start();
  assert.ok(h.drawn(view), "from the first picture");
  assert.ok(h.labels.includes("Setting up Director…"));
  const seen = [];
  await until(h, () => {
    if (view.building) assert.ok(h.drawn(view), `step ${view.building.i}`);
    if (view.cover) seen.push(view.cover.progress);
    return view.builtAt && !view.building;
  });
  assert.deepEqual(seen, [...seen].sort((a, b) => a - b), "progress never goes back");
  await elapse(h, 1000);
  assert.ok(h.drawn(view), "the headers and the side panel are still empty");
  assert.ok(h.labels.includes("Loading the project…"));
  h.fill(view);
  await until(h, () => view.cover?.leaving);
  assert.ok(h.drawn(view));
  assert.equal(h.controls["director-cover"].opacity, 0);
  await elapse(h, 400);
  assert.equal(view.cover, null);
  assert.ok(!h.drawn(view));
  await elapse(h, 20000);
  assert.ok(!view.cover, "it does not come back by itself");
});

test("the first content has about three seconds, then the tab shows as it is", async () => {
  const h = covered(), view = await h.start();
  await until(h, () => view.cover?.ready != null);
  const waited = await until(h, () => !view.cover);
  assert.ok(waited > 2500 && waited < 3600, String(waited));
});

test("the keyboard waits on the bar while panes are made, and ends in the lead's terminal", async () => {
  const h = covered(), view = await h.start(), typed = new Set();
  h.fill(view);
  await until(h, () => {
    if (view.cover) typed.add(h.focus.pane);
    return !view.cover && view.builtAt && !view.building;
  });
  assert.equal(h.focus.pane, lead(h, view).pane);
  assert.deepEqual([...typed].filter(pane => pane !== "bar" && pane !== lead(h, view).pane), []);
});

test("behind another tab, a page or a dialog nothing is drawn, and the screen comes back while the panes are not ready", async () => {
  const h = covered(), view = await h.start();
  await until(h, () => view.building?.i > 1);
  h.spaces[0].tabs[0].active = false;
  assert.ok(!h.drawn(view));
  const { seen } = view.cover;
  await elapse(h, 40000);
  assert.ok(view.cover.seen - seen < 200, "that time does not count");
  h.spaces[0].tabs[0].active = true;
  assert.ok(h.drawn(view));
  h.git = (args) => args.includes("status") && args.includes("herdr-app") ? { code: 0, stdout: '{"overlays":["frame-palette"]}' } : { code: 0, stdout: "/project/.git\n" };
  await elapse(h, 500);
  assert.ok(!h.drawn(view), "the palette stays in front");
  h.git = null;
  await elapse(h, 500);
  assert.ok(h.drawn(view));
});

test("it never stays longer than its limit, even if a pane never comes", async () => {
  const h = covered({ stuck: true }), view = await h.start();
  const waited = await until(h, () => !view.cover, 60000);
  assert.ok(waited <= 25500, String(waited));
  assert.ok(!h.drawn(view));
  await elapse(h, 90000);
  assert.ok(!view.cover, "the automatic repairs do not cover the tab again");
  assert.ok(!h.drawn(view));
});

test("a pane command that throws gives the tab back, and only the user covers it again", async () => {
  const h = covered({ broken: true }), view = await h.start();
  await until(h, () => view.coverOff);
  assert.equal(view.cover, null);
  assert.ok(!h.drawn(view));
  await elapse(h, 20000);
  assert.ok(!view.cover);
  await until(h, () => !view.building);
  view.scoped(() => view.ensure(true, h.cx));
  assert.ok(view.cover, "Reset the layout");
});

test("a reload in the middle goes on covered, one of a finished tab shows nothing", async () => {
  const h = covered();
  let view = await h.start();
  await until(h, () => view.building?.i > 2);
  const reload = async () => {
    for (const t of h.timers) t.done = true; // close() is not called
    view = await h.start();
  };
  await reload();
  assert.ok(h.drawn(view));
  h.fill(view);
  await until(h, () => view.builtAt && !view.building);
  await until(h, () => !view.cover);
  assert.ok(view.leadOf(view.inTab()) && view.feedOf(view.inTab()));
  await reload();
  assert.ok(!view.cover && !h.drawn(view));
  await elapse(h, 8000);
  assert.ok(!view.cover && !view.building);
});

test("with reduced motion it goes without a fade", async () => {
  const h = covered(), view = await h.start();
  h.fill(view);
  let faded = false;
  await until(h, () => {
    view.config = { ...view.config, reduced_motion: true };
    faded ||= Boolean(view.cover?.leaving);
    return view.builtAt && !view.building && !view.cover;
  });
  assert.ok(!faded);
});

test("nothing to move: no screen. Once shown, it stays long enough to be read", async () => {
  const h = covered();
  let view = await h.start();
  h.fill(view);
  await until(h, () => view.builtAt && !view.building && !view.cover);
  view.scoped(() => view.ensure(false, h.cx));
  assert.ok(!view.cover, "a complete layout");
  await openPage(h, view, "board");
  h.panes[0].zoomed = false;
  view.turning = null;
  await elapse(h, 1000);
  assert.ok(!view.cover, "back from a page in the same window");
  // Herdr was closed: the panes are there, and their content comes at once.
  for (const t of h.timers) t.done = true;
  h.bars.clear();
  view = await h.start();
  const from = h.now;
  h.fill(view);
  await until(h, () => !view.cover);
  assert.ok(h.now - from >= 400, String(h.now - from));
});

test("closing the tab or leaving Director takes the screen away", async () => {
  for (const leave of [view => view.close({ notify() {} }), view => { view.exiting = true; }]) {
    const h = covered(), view = await h.start();
    await until(h, () => view.building?.i > 1);
    leave(view);
    assert.ok(!view.cover || !h.drawn(view));
    await elapse(h, 200);
    assert.ok(!view.cover);
  }
});

test("back from a page in a window of another size: covered from the first picture", async () => {
  const h = covered(), view = await h.start();
  h.fill(view);
  await until(h, () => view.builtAt && !view.building && !view.cover);
  await openPage(h, view, "board");
  view.viewport = { width: 1900, height: 1100, zoom: 1 };
  assert.ok(!h.drawn(view), "a page has no terminal to move");
  h.panes[0].zoomed = false;
  view.turning = null;
  assert.ok(h.drawn(view), "before any timer");
  await until(h, () => view.building);
  await until(h, () => !view.building && !view.cover);
  assert.ok(!h.drawn(view));
});

test("a screen reader hears what the screen is, how far it is and what happens now", async () => {
  const h = covered(), view = await h.start();
  await until(h, () => view.building?.i > 1);
  assert.ok(h.drawn(view));
  const { role, accessibility_label: label } = h.controls["director-loader"];
  assert.equal(role, "progress_indicator");
  assert.match(label, /^Setting up Director, \d+%\. .+…$/);
});
