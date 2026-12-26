// node --test tests/cover.test.mjs — the loading screen over the Director tab, with real timers of the mod and a fake clock.
import test from "node:test";
import assert from "node:assert/strict";
import { host, space, engine, elapse, openPage } from "./helpers/panes.mjs";

// What Herdr's own layout has around a tab.
const tabBlock = { content: { tab: "active", pane: { gap: 1, border: { width: 1 }, focus: { width: 1 }, header: { height: 34 } } } };
const herdr = ({ sidebar = true, panel = false } = {}) => ({ type: "row", children: [
  { type: "column", size: { px: 268 }, hidden: !sidebar },
  { type: "column", children: [
    { size: { px: 46 } },
    { type: "row", children: [
      { type: "row", corners: { radii: [11, 11, 11, 11] }, divider: { width: 1 }, children: [tabBlock, { size: { px: 368 }, hidden: !panel }] },
      { size: { px: 8 } }] },
    { size: { px: 8 } }] }] });

// A host that applies pane commands. stuck: Herdr never makes the pane asked for. broken: the command throws.
function covered({ files = false, stuck = false, broken = false, prepare } = {}) {
  const h = host();
  let n = 0;
  h.layout = herdr();
  h.moves = [];
  h.files["/app/mods/director/lead/LEAD.md"] = "playbook";
  h.storage["director.files"] = JSON.stringify({ "/project": files });
  h.run = (name, a) => {
    if (/^pane\.(resize|close|split)$/.test(name)) h.moves.push([name, a]);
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
  h.fill = view => {
    const head = view.headOf(view.inTab(), "feed");
    if (head) h.heads(view).devs = head.pane;
    Object.assign(view.live, { batch: {}, review: { cards: [], files: { local: {}, tab: "files" } } });
  };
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

test("a notification keeps its corner of the tab, and the screen stays on the rest", async () => {
  const h = covered(), view = await h.start();
  await until(h, () => view.building?.i > 1);
  h.git = (args) => args.includes("status") && args.includes("herdr-app") ? { code: 0, stdout: '{"overlays":["toast"]}' } : { code: 0, stdout: "/project/.git\n" };
  await elapse(h, 500);
  delete h.controls["director-cover-all"];
  assert.ok(h.drawn(view));
  const { "director-cover": all, "director-cover-all": whole, "director-cover-top": top, "director-cover-side": side } = h.controls;
  assert.ok(!whole);
  assert.equal(top.h + side.h, all.h);
  assert.equal(all.w - side.w, 340 + 16 - 8, "up to the edge of the tab, 8 points from the window's");
  assert.equal(side.h, 88 + 16 - 8);
  h.git = null;
  await elapse(h, 500);
  h.drawn(view);
  assert.ok(h.controls["director-cover-all"]);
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
  await until(h, () => view.building);
  assert.ok(await until(h, () => view.coverOff) < 1000, "at once, not at its limit");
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
  const h = covered({ prepare: h => { h.files["/app/data/director/config.json"] = '{"reduced_motion":true}'; } }), view = await h.start();
  h.fill(view);
  let faded = false;
  await until(h, () => {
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

// Built, filled and calm. The bar is 1000 points wide, the lead 400.
async function finished(files) {
  const h = covered({ files }), view = await h.start();
  await until(h, () => { h.fill(view); return view.builtAt && !view.building && !view.cover; });
  view.barWidth = 1000;
  h.heads(view).leadW = files ? 330 : 500;
  await elapse(h, 1000);
  h.moves.length = 0;
  return { h, view };
}

test("hiding the side panel is one move, without a screen: the lead takes its half, then the pane goes", async () => {
  const { h, view } = await finished(true), panel = view.filesOf(view.inTab()).pane;
  view.scoped(() => view.toggleFiles(h.cx));
  assert.ok(!view.building && !view.cover && !h.drawn(view));
  assert.deepEqual(JSON.parse(JSON.stringify(h.moves)), [
    ["pane.resize", { pane: lead(h, view).pane, direction: "right", px: 170 }], ["pane.close", { pane: panel }]]);
  await elapse(h, 5000);
  assert.ok(!view.building && !view.cover && !view.filesOf(view.inTab()), "it stays closed");
});

test("the button of the side panel itself closes it the same way, and the bar remembers it", async () => {
  const { h, view } = await finished(true);
  view.scoped(() => assert.ok(view.hideFiles()));
  assert.deepEqual(h.moves.map(([name]) => name), ["pane.resize", "pane.close"]);
  await elapse(h, 5000);
  assert.ok(!view.scoped(() => view.filesWanted()));
  assert.ok(!view.building && !view.cover);
});

test("before the header of the lead has told its width, the side panel closes without a guess", async () => {
  const { h, view } = await finished(true);
  delete h.heads(view).leadW;
  view.scoped(() => view.toggleFiles(h.cx));
  assert.deepEqual(h.moves.map(([name]) => name), ["pane.close"]);
});

test("showing the side panel only makes what is missing, behind a short screen with its own words", async () => {
  const { h, view } = await finished(false), bar = view.mine().pane, before = lead(h, view).pane;
  const from = h.now;
  view.scoped(() => view.toggleFiles(h.cx));
  assert.ok(h.drawn(view));
  assert.ok(h.labels.includes("Opening the Inspector…") && !h.labels.includes("Setting up Director…"));
  await until(h, () => { h.fill(view); return !view.cover; });
  assert.ok(h.now - from < 2000, String(h.now - from));
  assert.ok(view.filesOf(view.inTab()));
  assert.equal(lead(h, view).pane, before, "the lead keeps its terminal");
  const resized = h.moves.filter(([name]) => name === "pane.resize").map(([, a]) => a);
  assert.ok(!resized.some(a => a.pane === bar), "the bar keeps its height");
  assert.ok(!resized.some(a => a.pane === before && /up|down/.test(a.direction)), "so does the lead");
});

test("the header of the devs is made again: the screen waits for the new one", async () => {
  const { h, view } = await finished(false);
  view.scoped(() => view.toggleFiles(h.cx));
  Object.assign(view.live.review, { files: { local: {}, tab: "files" } });
  await until(h, () => !view.building);
  await elapse(h, 1000);
  assert.ok(view.cover, "the list is still the one of the closed header");
  h.fill(view);
  await until(h, () => !view.cover);
});

test("the first screen covers the tab and nothing else, whatever Herdr draws around it", async () => {
  const at = (h, view) => { delete h.controls["director-cover-all"]; h.drawn(view); const c = h.controls["director-cover-all"]; return c && [c.w, c.h, c.rounded_tl, c.rounded_br]; };
  const terminals = { type: "column", padding: [6, 6], gap: 8, children: [{ size: { px: 38 } },
    { content: { tab: "active", pane: { header: { height: 38 }, border: { width: 1 }, focus: { width: 1 }, radius: 12, gap: 8 } } }] };
  for (const [name, layout, zoom, expected] of [
    ["Herdr's own", herdr(), 1, [1004, 746, 11, 11]],
    ["zoomed in", herdr(), 1.25, [748, 586, 11, 11]],
    ["zoomed out", herdr(), 0.8, [1324, 946, 11, 11]],
    ["without the sidebar", herdr({ sidebar: false }), 1, [1272, 746, 11, 11]],
    ["with Herdr's files", herdr({ panel: true }), 1, [635, 746, 11, 0]],
    ["terminals", terminals, 1, [1268, 742, 12, 12]],
    ["a neighbor without a size", { type: "row", children: [{ size: { weight: 1 } }, tabBlock] }, 1, undefined]]) {
    const h = covered({ prepare: h => { h.layout = layout; h.zoom = zoom; } }), view = await h.start();
    assert.deepEqual(at(h, view), expected, name);
  }
  // A measure made with the sidebar is not used without it.
  const h = covered({ prepare: h => { h.storage["director.chrome"] = JSON.stringify({ key: " 278 88", width: 300, height: 100 }); } }), view = await h.start();
  const [wide] = at(h, view);
  h.layout = herdr({ sidebar: false });
  assert.equal(at(h, view)[0], 1272);
  assert.ok(wide > 900 && wide < 1010);
});
