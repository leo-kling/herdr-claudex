// The loading screen over the whole Director tab: from the first pane to the last size, then until each part has something
// to show. The bar draws it in a layer above the window, from its own corner. So it sits exactly on the tab, goes with it
// behind another tab, and nothing is left of it after a reload, a crash or a closed tab.
// view is the main class's instance. Never import main.js.
import { div } from "gpui-kit";
import { h_flex, v_flex, Popup } from "gpui-base";
import { appHome, exec, focused, layout, run, settings, shared, window } from "herdr";
import { headState } from "./common.js";
import { directorMark, menuOpen, popoverOpen, transition } from "./components.js";
import { motionMs } from "./director.js";

export const COVER_MAX = 25000;              // ms on screen at most, whatever happens
const COVER_MIN = 400, CONTENT_MAX = 3000;   // ms on screen at least, and to wait for the first content once the panes are ready
const TOAST = { width: 340, height: 88, gap: 8, edge: 16 }; // a notification of Herdr, at the bottom right of the window
const INSET = 12;                            // Herdr keeps a layer some points away from the edge of the window: start further in, then draw back
const COVER_TICK = 80, ASK_EVERY = 200, SIZE_WAIT = 1500, REPAIR_WAIT = 3000;

// How Herdr draws the panes of a tab: gap, the space between them, veil, how much it fades those without the keyboard, and header.
export function paneLook(node = layout()) {
  if (!node || typeof node !== "object") return null;
  if (node.tab && node.pane && typeof node.pane === "object") return node.pane; // the block that shows the tab
  for (const child of Object.values(node)) { const found = paneLook(child); if (found) return found; }
  return null;
}

const pixels = value => Number.isFinite(value) ? Math.max(0, value) : 0;
// What the layout draws around the tab, added up from its tree: a rough size, for the first picture only. right, bottom: its share on those sides.
// null: a neighbor has no fixed size.
function around(node, look = paneLook(node)) {
  if (!node || typeof node !== "object") return null;
  if (node.tab || node.content?.tab) {
    const [y, x] = pad(node.padding), edge = pixels(look?.border?.width);
    return { width: 2 * (x + edge), height: 2 * (y + edge) + titleOf(look), right: x + edge, bottom: y + edge };
  }
  const list = (node.children || []).filter(child => !child.hidden), main = list.find(holdsTab), inner = main && around(main, look);
  if (!inner) return null;
  const [y, x] = pad(node.padding), column = node.type === "column";
  const total = { width: inner.width + 2 * x, height: inner.height + 2 * y, right: inner.right + x, bottom: inner.bottom + y };
  if (node.type === "stack") return total;
  for (const [i, child] of list.entries()) if (child !== main) {
    if (!Number.isFinite(child.size?.px)) return null;
    const px = child.size.px + pixels(node.gap) + pixels(node.divider?.width);
    total[column ? "height" : "width"] += px;
    if (i > list.indexOf(main)) total[column ? "bottom" : "right"] += px;
  }
  return total;
}
const holdsTab = node => Boolean(node.content?.tab) || (node.children || []).some(child => !child.hidden && holdsTab(child));
const pad = value => Array.isArray(value) ? value.map(pixels) : [pixels(value), pixels(value)];
const titleOf = look => look?.header && look.header.position !== "bottom" && look.header.reveal !== "hover" ? pixels(look.header.height) : 0;
// The round corners of the tab: top left, top right, bottom right, bottom left. Those of a box around it count where the tab touches them.
function roundness(node, look = paneLook(node)) {
  const own = node.corners?.radii?.map(pixels) || [0, 0, 0, 0];
  if (node.tab || node.content?.tab) {
    const pane = look?.corners?.radii?.map(pixels) || Array(4).fill(pixels(look?.radius));
    return pane.map((r, i) => Math.max(r, own[i]));
  }
  const list = (node.children || []).filter(child => !child.hidden), main = list.find(holdsTab);
  if (!main) return own;
  const first = list[0] === main, last = list.at(-1) === main, padded = pad(node.padding).some(Boolean);
  const touches = node.type === "column" ? [first, first, last, last] : node.type === "row" ? [first, last, last, first] : [true, true, true, true];
  return roundness(main, look).map((r, i) => Math.max(r, touches[i] && !padded ? own[i] : 0));
}
// A measure is only good for the layout it was made in, with the same sidebar.
const layoutKey = size => `${shared("layout")} ${size?.width} ${size?.height}`;
function chrome(view) {
  const rough = around(layout()), key = layoutKey(rough);
  if (view.chrome?.key === key) return view.chrome;
  try {
    const saved = JSON.parse(localStorage.getItem("director.chrome"));
    if (saved.key === key && Number.isFinite(saved.width) && Number.isFinite(saved.height)) return saved;
  } catch {}
  return rough;
}
// size: of the bar's pane, alone in the tab or zoomed over it. The window minus this is what Herdr draws around a tab.
export function measureTab(view, size) {
  view.measureWindow();
  const all = view.viewport, zoom = settings().zoom || 1;
  if (!all || size.height < all.height / 2 || size.height > all.height || size.width > all.width) return;
  view.chrome = { key: layoutKey(around(layout())), width: (all.width - size.width) / zoom, height: (all.height - size.height) / zoom };
  const now = JSON.stringify(view.chrome);
  if (now !== localStorage.getItem("director.chrome")) localStorage.setItem("director.chrome", now);
}

// ── When it shows ──
// A layout that failed does not cover the tab again by itself: only the user can ask for that.
// title: when something else than the whole tab is made.
export function startCover(view, cx, { asked = false, size = false, title } = {}) {
  if (asked) view.coverOff = false;
  if (view.coverOff) return;
  if (view.cover) {
    Object.assign(view.cover, { ready: null, leaving: false, size, title });
    return;
  }
  const cover = view.cover = { seen: 0, tick: Date.now(), progress: 0, size, title, ready: null, over: false, toasts: 0 };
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
// A notification only needs its own place. For anything else the whole screen goes.
function probe(view, cover, cx) {
  if (cover.asking || Date.now() - (cover.asked || 0) < ASK_EVERY) return;
  cover.asking = true;
  cover.asked = Date.now();
  cx.spawn(async cx => {
    let over = false, toasts = 0;
    try {
      const r = await exec("env", [`HERDR_APP_HOME=${appHome()}`, "herdr-app", "status"], { timeout: 2000 });
      const shown = r.code === 0 && JSON.parse(r.stdout).overlays || [];
      toasts = shown.filter(name => name === "toast").length;
      over = shown.length > toasts;
    } catch {} finally { cover.asking = false; }
    if (view.cover !== cover || over === cover.over && toasts === cover.toasts) return;
    Object.assign(cover, { over, toasts });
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
  if (view.live?.reducedMotion || !covers(view)) { endCover(view); return cx.notify(); }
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
  const head = view.headOf(tab, "feed"), read = review?.cards !== undefined && (!head || headState(view).devs === head.pane);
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
  const title = cover?.title || "Setting up Director…";
  return (compact ? h_flex() : v_flex()).id("director-loader").size_full().overflow_hidden().items_center().justify_center().gap(10).when(!view.layer, el => el.bg(t.backdrop)).text_color(t.text)
    .role("progress_indicator").accessibility_label(`${title.replace("…", "")}, ${percent(share)}. ${phase}`)
    .child(directorMark(t, { compact, size: 40 }))
    .child(div().text_size(compact ? 13 : 15).font_semibold().child(compact ? "Director" : title))
    .when(!cover?.title, el => el.child(div().text_size(12).text_color(t.muted).child(phase))) // the panel takes a second: one line is enough
    .child(div().relative().overflow_hidden().flex_none().w(width).h(5).rounded(3).bg(t.selected).child(bar));
}
// In the bar's pane alone: before the tab has other panes, and under the layer. The launcher shows it too.
export function loaderPane(t, view) {
  const [, , br, bl] = roundness(layout() || {});
  const alone = view.part === "launcher" || view.inTab().length <= 1;
  return div().id("director-loader-pane").relative().size_full().on_size_change((size, cx) => {
    if (alone) { measureTab(view, size); cx.notify(); }
    const small = size.height < 140;
    if (small !== Boolean(view.compactLoader)) { view.compactLoader = small; cx.notify(); }
  }).child(renderLoader(t, view).rounded_br(br).rounded_bl(bl));
}
export function launcherCover(t, view) {
  const pane = loaderPane(t, view), layer = coverLayer(t, view);
  return layer ? div().relative().size_full().child(pane).child(layer) : pane;
}
// The title Herdr gives the bar's pane is under it too: its text and its line change with each pane that is made.
export function coverLayer(t, view) {
  view.measureWindow();
  const zoom = settings().zoom || 1, all = view.viewport, space = chrome(view), look = paneLook();
  if (!all || !space) return null; // better no screen than one over Herdr
  const title = titleOf(look), edge = Math.max(pixels(look?.border?.width), pixels(look?.focus?.width)); // the line around a pane goes under it too
  const width = (view.barWidth ? view.barWidth / zoom : all.width / zoom - space.width) + 2 * edge, height = all.height / zoom - space.height + title + 2 * edge;
  const stop = (_, cx) => cx.stop_propagation(), shown = { cover: view.cover, building: view.building, layer: true };
  const [tl, tr, br, bl] = roundness(layout() || {}), part = id => div().id(id).absolute().bg(t.backdrop).on_mouse_down("left", stop).on_mouse_down("right", stop).on_scroll_wheel(stop);
  // Notifications: their corner of the tab stays free, to read and to click.
  const { toasts = 0 } = view.cover || {}, outside = around(layout());
  const free = toasts && outside && { width: Math.max(0, TOAST.width + TOAST.edge - outside.right + edge), height: Math.max(0, TOAST.edge + toasts * (TOAST.height + TOAST.gap) - TOAST.gap - outside.bottom + edge) };
  const backdrop = free ? [part("director-cover-top").top(0).left(0).w(width).h(Math.max(0, height - free.height)).rounded_tl(tl).rounded_tr(tr),
    part("director-cover-side").bottom(0).left(0).w(Math.max(0, width - free.width)).h(Math.min(height, free.height)).rounded_bl(bl)]
    : [part("director-cover-all").top(0).left(0).w(width).h(height).rounded_tl(tl).rounded_tr(tr).rounded_br(br).rounded_bl(bl)];
  // Inside a box without a size: the layer would move a large content, or count its margins twice.
  const screen = div().id("director-cover").absolute().top(-title - edge - INSET).left(-edge - INSET).w(width).h(height).font_family(t.type.ui).opacity(view.cover?.leaving ? 0 : 1)
    .children(backdrop).child(div().absolute().top(title + edge).left(0).w(width).h(height - title - 2 * edge).child(renderLoader(t, shown)));
  return div().absolute().top(INSET).left(INSET).child(Popup.new("director-cover-popup", div().size(0)).anchor("top_left").content(div().relative().size(0).child(transition(t, screen, "opacity", "view"))));
}
