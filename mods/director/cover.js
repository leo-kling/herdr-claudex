// The loading screen over the whole Director tab: from the first pane to the last size, then until each part has something
// to show. The bar draws it in a layer above the window, from its own corner. So it sits exactly on the tab, goes with it
// behind another tab, and nothing is left of it after a reload, a crash or a closed tab.
// view is the main class's instance. Never import main.js.
import { div } from "gpui-kit";
import { h_flex, v_flex, Popup } from "gpui-base";
import { appHome, exec, focused, layout, run, settings, window } from "herdr";
import { directorMark, menuOpen, popoverOpen, transition } from "./components.js";
import { motionMs } from "./director.js";

export const COVER_MAX = 25000;              // ms on screen at most, whatever happens
const COVER_MIN = 400, CONTENT_MAX = 3000;   // ms on screen at least, and to wait for the first content once the panes are ready
const COVER_TICK = 80, ASK_EVERY = 200, SIZE_WAIT = 1500, REPAIR_WAIT = 3000;
const CHROME = { width: 284, height: 84 };   // what Herdr's own layout draws around a tab, until this one has been measured
const EDGE = 1;                              // the line Herdr draws around a pane that has the keyboard

// How Herdr draws the panes of a tab: gap, the space between them, veil, how much it fades those without the keyboard, and header.
export function paneLook(node = layout()) {
  if (!node || typeof node !== "object") return null;
  if (node.tab && node.pane && typeof node.pane === "object") return node.pane; // the block that shows the tab
  for (const child of Object.values(node)) { const found = paneLook(child); if (found) return found; }
  return null;
}

const pixels = value => Number.isFinite(value) && value >= 0;
function chrome(view) {
  if (view.chrome) return view.chrome;
  try {
    const { width, height } = JSON.parse(localStorage.getItem("director.chrome"));
    return pixels(width) && pixels(height) ? { width, height } : CHROME;
  } catch { return CHROME; }
}
// size: of the bar's pane, alone in the tab or zoomed over it. The window minus this is what Herdr draws around a tab.
export function measureTab(view, size) {
  view.measureWindow();
  const all = view.viewport, zoom = settings().zoom || 1;
  if (!all || size.height < all.height / 2 || size.height > all.height || size.width > all.width) return;
  view.chrome = { width: (all.width - size.width) / zoom, height: (all.height - size.height) / zoom };
  const now = JSON.stringify(view.chrome);
  if (now !== localStorage.getItem("director.chrome")) localStorage.setItem("director.chrome", now);
}

// ── When it shows ──
// A layout that failed does not cover the tab again by itself: only the user can ask for that.
export function startCover(view, cx, { asked = false, size = false } = {}) {
  if (asked) view.coverOff = false;
  if (view.coverOff) return;
  if (view.cover) {
    Object.assign(view.cover, { ready: null, leaving: false, size });
    return;
  }
  const cover = view.cover = { seen: 0, tick: Date.now(), progress: 0, size, ready: null, over: false };
  cover.timer = cx.timer.every(COVER_TICK, cx => follow(view, cover, cx));
  probe(view, cover, cx);
}
export function endCover(view) {
  view.cover?.timer.cancel();
  view.cover = null;
}
// Something went wrong: the tab is the user's again at once.
export function dropCover(view, cx) {
  view.coverOff = true;
  if (!view.cover) return;
  endCover(view);
  cx.notify();
}
export function covers(view) {
  const { cover } = view;
  // Back from a page in a window of another size: from the first picture, before the bar's timer has seen it.
  const back = !cover && view.wasPaged && !view.coverOff && view.sizedFor && view.sizeChanged();
  return Boolean((cover ? !cover.over : back) && !view.closed && !view.exiting && !view.paged && view.onScreen() && !menuOpen(view) && !popoverOpen(view));
}
// Its layer is also above Herdr's dialogs, menus and notifications, and no call of a mod lists those: ask Herdr itself.
function probe(view, cover, cx) {
  if (cover.asking || Date.now() - (cover.asked || 0) < ASK_EVERY) return;
  cover.asking = true;
  cover.asked = Date.now();
  cx.spawn(async cx => {
    let over = false;
    try {
      const r = await exec("env", [`HERDR_APP_HOME=${appHome()}`, "herdr-app", "status"], { timeout: 2000 });
      over = r.code === 0 && JSON.parse(r.stdout).overlays?.length > 0;
    } catch {} finally { cover.asking = false; }
    if (view.cover !== cover || over === cover.over) return;
    cover.over = over;
    cx.notify();
  });
}
function follow(view, cover, cx) {
  const now = Date.now(), passed = Math.min(now - cover.tick, 1000);
  cover.tick = now;
  if (view.closed || view.exiting || view.projectBlocked || view.unavailable) return dropCover(view, cx);
  const me = view.mine();
  // Behind another tab, a page or a hidden window, nothing is drawn and no time counts.
  if (!me || !view.onScreen() || view.paged || cover.leaving) return;
  cover.seen += passed;
  probe(view, cover, cx);
  const { building } = view, creating = building && building.i < building.shownAt;
  if (creating && building.back !== undefined) holdKeyboard(view);
  // Still to come: the settings, the first panes, a layout to make or to go on with, or the sizes of another window.
  const early = !view.ready || view.barAlone() || (!view.builtAt && cover.seen < REPAIR_WAIT && view.unfinished()) || (cover.size && cover.seen < SIZE_WAIT && view.sizeChanged());
  if (building || early) cover.ready = null;
  else cover.ready ??= cover.seen;
  const parts = content(view), filled = parts.filter(Boolean).length;
  if (cover.seen >= COVER_MAX) return dropCover(view, cx);
  if (cover.ready !== null && cover.seen >= COVER_MIN && (filled === parts.length || cover.seen - cover.ready >= CONTENT_MAX)) return leave(view, cover, cx);
  const share = building ? 0.05 + 0.8 * building.i / building.n : early ? 0.02 : 0.85 + 0.15 * filled / parts.length;
  const phase = building ? building.phase : early ? "Starting" : "Loading the project";
  if (share <= cover.progress && phase === cover.phase) return;
  cover.progress = Math.max(cover.progress, share);
  cover.phase = phase;
  cx.notify();
}
function leave(view, cover, cx) {
  if (view.config?.reduced_motion === true || !covers(view)) { endCover(view); return cx.notify(); }
  cover.leaving = true;
  cx.timer.after(motionMs.view + 20, cx => {
    if (view.cover !== cover || !cover.leaving) return; // a new layout has started meanwhile
    endCover(view);
    cx.notify();
  });
  cx.notify();
}
// The bar, the header of the lead, the one of the devs and the side panel: each has its first content, or its first error.
function content(view) {
  const { batch, review } = view.live, tab = view.inTab(), files = review?.files, wanted = view.filesOf(tab);
  const read = review?.cards !== undefined;
  const panel = files && (files.error || (files.tab === "tickets" ? files.tickets?.items || files.tickets?.error : files.local || files.stats));
  return [view.settingsError || read, batch || view.statusMissing || view.statusLate, read, ...(wanted ? [panel] : [])].map(Boolean);
}

// ── The keyboard ──
// Herdr gives it to each pane it makes. While they are made it stays with the bar, where typing does nothing.
export function holdKeyboard(view) {
  const me = view.mine(), at = focused();
  if (me && at?.pane && at.tab === me.tab && at.pane !== me.pane && covers(view)) run("pane.focus", { pane: me.pane });
}

// ── What it looks like ──
const percent = value => `${Math.round(value * 100)}%`;
export function renderLoader(t, view) {
  const compact = view.compactLoader, cover = view.cover, width = compact ? 120 : 240, share = cover?.progress || 0;
  const phase = window()?.visible === false ? "Waiting for this window to be on screen to set up Director…" : `${view.building?.phase || cover?.phase || "Starting"}…`;
  const bar = transition(t, div().id("director-loader-bar").h_full().rounded(3).w(Math.max(5, Math.round(width * share))).bg(t.action), "width", "move");
  return (compact ? h_flex() : v_flex()).id("director-loader").size_full().overflow_hidden().items_center().justify_center().gap(10).bg(t.backdrop).text_color(t.text)
    .role("progress_indicator").accessibility_label(`Setting up Director, ${percent(share)}. ${phase}`)
    .child(directorMark(t, { compact, size: 40 }))
    .child(div().text_size(compact ? 13 : 15).font_semibold().child(compact ? "Director" : "Setting up Director…"))
    .child(div().text_size(12).text_color(t.muted).child(phase))
    .child(div().relative().overflow_hidden().flex_none().w(width).h(5).rounded(3).bg(t.selected).child(bar));
}
// In the bar's pane alone: before the tab has other panes, and under the layer. The launcher shows it too.
export function loaderPane(t, view) {
  const alone = view.part === "launcher" || view.inTab().length <= 1;
  return div().id("director-loader-pane").relative().size_full().on_size_change((size, cx) => {
    if (alone) measureTab(view, size);
    const small = size.height < 140;
    if (small !== Boolean(view.compactLoader)) { view.compactLoader = small; cx.notify(); }
  }).child(renderLoader(t, view));
}
export function launcherCover(t, view) {
  const pane = loaderPane(t, view), layer = coverLayer(t, view);
  return layer ? div().relative().size_full().child(pane).child(layer) : pane;
}
// The title Herdr gives the bar's pane is under it too: its text and its line change with each pane that is made.
export function coverLayer(t, view) {
  view.measureWindow();
  const zoom = settings().zoom || 1, all = view.viewport, around = chrome(view), header = paneLook()?.header;
  if (!all) return null;
  const title = header && header.position !== "bottom" && header.reveal !== "hover" && Number(header.height) || 0;
  const width = view.barWidth ? view.barWidth / zoom : all.width / zoom - around.width, height = all.height / zoom - around.height;
  const stop = (_, cx) => cx.stop_propagation(), look = { cover: view.cover, building: view.building };
  // Inside a box without a size: the layer would move a large content, or count its margins twice.
  const screen = div().id("director-cover").absolute().top(-title - EDGE).left(-EDGE).w(width + 2 * EDGE).h(height + title + 2 * EDGE).pt(title + EDGE).pb(EDGE).bg(t.backdrop)
    .font_family(t.type.ui).opacity(view.cover?.leaving ? 0 : 1)
    .on_mouse_down("left", stop).on_mouse_down("right", stop).on_scroll_wheel(stop).child(renderLoader(t, look));
  return div().absolute().top(0).left(0).child(Popup.new("director-cover-popup", div().size(0)).anchor("top_left").content(div().relative().size(0).child(transition(t, screen, "opacity", "view"))));
}
