// GPUI builders. The owning view holds hover and keyboard focus. See RECIPE.md.
import { settings } from "herdr";
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, Switch } from "gpui-base";
import { agentIdentity, buttonSize, motionMs, paneHeader, radius, type } from "./director.js";

const row = () => h_flex().items_center().gap(8).min_w(0);
export const directorMarkPath = "mods/director/brand/Director.svg";
export function directorMark(t, { compact = false, size = 28, tint = t.mark } = {}) {
  const mark = tint ? svg("mods/director/brand/Director-mono.svg").text_color(tint) : image(directorMarkPath);
  return mark.size(compact ? 16 : size).flex_none();
}
export const directorIcon = (t, name, color = t.secondary, size = buttonSize.icon) =>
  svg("mods/director/brand/" + name + ".svg").flex_none().size(size).text_color(color);
export const paneIcon = (t, name) => directorIcon(t, name, t.secondary, 18);
const label = (t, text, size = type.control) => div().font_family(t.type.ui).text_size(size).child(String(text));
export const data = (t, text, size = type.code) => label(t, text, size).font_family(t.type.data);
export function sectionLabel(t, text) {
  // GPUI has no tracking, and Menlo renders even a thin space at full width.
  // Keep the spoken label intact and use a 1px gap only inside each word.
  return h_flex().gap(7).font_family(t.type.data).text_size(12).font_semibold().text_color(t.muted)
    .accessibility_label(text).children(text.toUpperCase().split(" ").map(word =>
      h_flex().flex_none().gap(1).children([...word].map(letter => div().child(letter)))));
}

export function transition(t, el, property, timing) {
  // GPUI accepts named easing curves and numeric properties only.
  if (!t.reducedMotion && el.transition) el.transition(property, { duration: motionMs[timing], easing: "ease-out" });
  return el;
}

// Create handles once in init, never during render. Do not steal focus from terminals.
// A view whose controls depend on its data passes dynamic and ends each render with syncControls.
export function initControls(view, cx, ids, dynamic = false) {
  view.directorFocus = new Map(ids.map(id => [id, cx.focus_handle()]));
  view.directorFixed = new Set(ids);
  view.directorDrawn = dynamic ? new Set() : null;
}
export function releaseControls(view) {
  for (const handle of view.directorFocus.values()) handle.release();
  view.directorFocus.clear();
  view.directorDrawn = null;
}
// Render cannot create a handle, and Herdr runs the body of cx.spawn at once, still inside the render. Wait for the
// render to end, then give a handle to each control last drawn without one and release those no longer drawn.
export function syncControls(view, cx) {
  const drawn = view.directorDrawn, focus = view.directorFocus;
  if (!drawn || !cx?.spawn) return;
  view.directorDrawn = new Set();
  view.directorShown = drawn;
  const added = () => [...view.directorShown].filter(id => !focus.has(id));
  const gone = () => [...focus.keys()].filter(id => !view.directorShown.has(id) && !view.directorFixed.has(id));
  if (!added().length && !gone().length) return;
  cx.spawn(async cx => {
    await cx.sleep(0);
    if (!view.directorDrawn) return; // released meanwhile
    // Another render can have come meanwhile. Only the latest one counts.
    for (const id of gone()) {
      focus.get(id).release();
      focus.delete(id);
    }
    const fresh = added();
    for (const id of fresh) focus.set(id, cx.focus_handle());
    if (fresh.length) cx.notify();
  });
}

export function focusRing(t, el, color = t.action) {
  return el.tab_index(0).focus(s => s.border_2().border_color(color));
}

// Tab stop, Enter and Space. The focus handle comes from the view (initControls, syncControls).
function keyboard(view, el, id, click) {
  view?.directorDrawn?.add(id);
  const handle = view?.directorFocus?.get(id);
  if (handle) el.track_focus(handle);
  return el.tab_index(0).role("button").on_key_down((e, cx) => {
    if (e.keystroke !== "enter" && e.keystroke !== "space") return;
    cx.stop_propagation();
    if (!e.is_held) click(e, cx);
  });
}

// Make any element with an id a button that never takes the keyboard on a click, so a user typing in a terminal keeps
// typing there. GPUI focuses a tracked element when it is pressed and the host has no way to refuse. The handle sits on
// a child with no size, out of the pointer's reach. It covers the element with the focus ring once Tab gets to it.
export function pressable(t, view, el, id, click, name, rounding = radius.action) {
  const key = div().id(id + "-key").absolute().top(0).left(0).w(0).h(0).accessibility_label(name)
    .focus(s => s.w_full().h_full().border_2().border_color(t.action).rounded(rounding));
  return el.relative().cursor_pointer().on_click(click).child(keyboard(view, key, id, click));
}

// Cross-fade a passive layer behind the children. The native hover style is the immediate fallback.
export function hover(t, el, view, id, color = t.hover, rounding = radius.action) {
  if (t.reducedMotion || !view || !el.transition) return el.hover(s => s.bg(color));
  const layer = div().id(id + "-hover").absolute().inset_0().rounded(rounding).bg(color)
    .opacity(view.directorHover === id ? 1 : 0);
  return el.relative().child(transition(t, layer, "opacity", "hover")).on_hover((over, cx) => {
    if (!over && view.directorHover !== id) return;
    view.directorHover = over ? id : null;
    cx.notify();
  });
}

function control(t, view, id, click, variant, trigger = false) {
  const primary = variant === "primary", danger = variant === "danger";
  const el = row().id(id).flex_none().h(buttonSize.height).gap(buttonSize.gap).whitespace_nowrap()
    .rounded(radius.action).border_1().justify_center()
    .border_color(primary ? t.primary : danger ? t.danger : variant === "ghost" ? "#00000000" : t.stroke)
    .text_color(primary ? t.ink : danger ? t.danger : t.text).font_family(t.type.ui).text_size(type.control).font_semibold();
  if (primary) el.bg(t.primary);
  if (variant === "secondary") el.bg(t.tile);
  if (!click) return el.opacity(0.6);
  hover(t, el, view, id, primary ? t.primaryHover : t.hover);
  // Popover owns pointer presses and dismissal. Only add keyboard activation to its trigger.
  return keyboard(view, focusRing(t, el, primary ? t.ink : t.action), id, click).cursor_pointer()
    .when(!trigger, el => el.on_click(click));
}

// A popup clamps its position, but the list must fit inside the window at the current zoom.
// Leave room for the frame and edge insets. Keep frame padding outside the scrolling children.
export function menuList(id, rows, rowHeight) {
  const available = Math.max(1, window.viewport_size().height / (settings().zoom || 1) - 48);
  const list = v_flex().id(id).min_w(0);
  // GPUI's scrollbar needs an explicit viewport height in an anchored surface. For wrapping
  // menus let native overflow measure the children and cap their combined height instead.
  if (!rowHeight) return list.max_h(available).overflow_y_scroll();
  const visible = Math.min(rows, Math.floor(available / rowHeight));
  return list.h(visible ? visible * rowHeight : available).overflow_y_scrollbar();
}

export function popoverTrigger(t, view, id, tip, toggle, icon, text) {
  return control(t, view, id, toggle, "ghost", true).tooltip(tip).accessibility_label(tip)
    .when(icon, el => el.child(icon)).when(text, el => el.px(buttonSize.padding).child(text)).when(!text, el => el.w(buttonSize.height));
}

export function button(t, view, id, text, click, variant = "secondary", icon) {
  return control(t, view, id, click, variant).px(buttonSize.padding).when(icon, el => el.child(icon)).child(text);
}
export function smallButton(t, view, id, text, click, variant, icon) {
  return button(t, view, id, text, click, variant, icon).h(buttonSize.small).px(buttonSize.smallPadding).text_size(12);
}
export function iconButton(t, view, id, icon, tip, click) {
  return control(t, view, id, click, "ghost").w(buttonSize.height).tooltip(tip).accessibility_label(tip).child(icon);
}
export function navTab(t, view, id, text, active, click, count, { icon, compact, waiting } = {}) {
  // waiting asks for the user: the tint always comes with a dot, never colour alone.
  return control(t, view, id, click, "ghost").px(compact ? buttonSize.smallPadding : buttonSize.padding).role("tab").aria_selected(active)
    .accessibility_label(text).when(icon, el => el.child(icon)).when(!compact, el => el.child(text))
    .text_color(waiting ? t.action : active ? t.text : t.secondary)
    .when(waiting, el => el.bg(t.action + "22").child(div().flex_none().size(6).rounded_full().bg(t.action)))
    .when(count != null, el => el.child(countPill(t, count).px(6).py(1)))
    .when(active, el => el.relative().child(div().absolute().bottom(0).left(8).right(8).h(2).rounded(1).bg(t.action)));
}

export const badge = (t, text, color = t.secondary) => label(t, text, 12).flex_none().rounded(6).px(8).py(4)
  .bg(t.tile).text_color(color).font_semibold();
export const chip = (t, text, selected = false) => badge(t, text, selected ? t.action : t.secondary)
  .rounded(radius.action).border_1().border_color(selected ? t.action : t.stroke);
export const countPill = (t, count) => data(t, count, 12).flex_none().px(8).py(4).rounded_full().bg(t.selected).text_color(t.text);

export function toggle(t, id, text, checked, change, disabled = false) {
  return Switch.new(id).accessibility_label(text).checked(checked).disabled(disabled)
    .on_change((value, cx) => {
      if (disabled) return;
      change(value, cx);
      cx.notify();
    })
    .child(row().when(disabled, el => el.opacity(0.6)).when(!disabled, el => el.cursor_pointer())
      .child(h_flex().flex_none().w(32).h(18).p(2).rounded_full().bg(checked ? t.primary : t.muted)
        .when(checked, el => el.justify_end()).child(div().size(14).rounded_full().bg(checked ? t.ink : t.panel)))
      .child(div().min_w(0).whitespace_normal().child(text)));
}

// A ring that turns only during work. Herdr turns it without redrawing the window.
export function activitySignal(t, state) {
  const active = state === "working" || state === "doing";
  const ring = svg("mods/director/brand/spinner.svg").size(14).flex_none().text_color(active ? statusPillColor(t, state) : t.muted);
  return active && !t.reducedMotion && ring.spin ? ring.spin(motionMs.activityCycle) : ring;
}

const statuses = {
  idle: ["muted", "○", "Idle"], done: ["working", "✓", "Done"],
  working: ["working", "", "Working"], doing: ["doing", "▶", "Doing"],
  waiting: ["attention", "Ⅱ", "Waiting"], blocked: ["attention", "Ⅱ", "Needs lead"],
  queued: ["muted", "…", "Queued"], starting: ["doing", "▷", "Starting"],
  stopped: ["muted", "■", "Stopped"], disconnected: ["danger", "×", "Disconnected"],
  quota: ["danger", "!", "Quota reached"], external: ["attention", "Ⅱ", "Waiting external"],
  review: ["review", "eye", "In review"], error: ["danger", "!", "Error"],
  decision: ["action", "◇", "Decision"], success: ["working", "✓", "Done"],
};
const statusStyle = state => Object.hasOwn(statuses, state) ? statuses[state] : ["muted", "?", "Unknown"];
export const statusPillColor = (t, state) => t[statusStyle(state)[0]];
export function statusPill(t, state, text) {
  const [role, icon, title] = statusStyle(state);
  return row().flex_none().px(8).py(4).rounded_full().bg(t.tile).text_color(t[role])
    .child(icon === "eye" ? svg("mods/director/brand/eye.svg").size(16).text_color(t[role])
      : icon ? label(t, icon) : activitySignal(t, state)).child(label(t, text || title, 13).font_semibold());
}

export function engineIcon(t, engine, size = 16) {
  const { symbol, color } = agentIdentity(t, engine);
  return directorIcon(t, symbol, color, size);
}

export function agentTile(t, number, size = 36, { engine, caption, history } = {}) {
  const { symbol, color } = agentIdentity(t, engine);
  const tile = row().flex_none().size(size).justify_center().rounded(Math.round(size * 0.3))
    .bg(color + "22").child(directorIcon(t, symbol, color, size));
  const numbered = /^[1-9]\d*$/.test(String(number)) && Number.isSafeInteger(Number(number));
  if (!numbered && !caption) return tile;
  const name = (history ? "Last " : "") + "Dev " + String(number).padStart(2, "0");
  if (!caption) return row().flex_none().child(tile).child(data(t, name).text_color(t.text));
  return row().child(tile).child(v_flex().min_w(0)
    .when(numbered, el => el.child(label(t, name).truncate().font_semibold().text_color(history ? t.muted : t.text)))
    .child(label(t, caption, 12).truncate().text_color(t.secondary)));
}

export const card = (t, selected = false) => v_flex().min_w(0).gap(12).p(16).rounded(radius.card)
  .border_1().border_color(selected ? t.action : t.stroke).bg(t.tile).text_color(t.text).font_family(t.type.ui);
// All three panes reserve the same header height, even while status is loading.
export function paneBanner(t, id, stacked) {
  return v_flex().id(id).w_full().h(paneHeader.height).max_h("100%").flex_none().overflow_hidden()
    .px(paneHeader.inset).pt(stacked ? paneHeader.gap : 0).gap(paneHeader.gap)
    .bg(t.panel).text_color(t.text).text_size(11.5).border_b_1().border_color(t.stroke);
}
export function panelHeader(t, title, { icon, subtitle, actions = [], compact = false, branded = false } = {}) {
  // A single row for native pane headers with a separate line of metrics.
  if (compact) return row().h(paneHeader.title).gap(buttonSize.gap).flex_none().text_color(t.text).font_family(t.type.ui)
    .when(icon, el => el.child(icon))
    .child(label(t, title, type.body).flex_none().font_semibold())
    .when(subtitle, el => el.child(label(t, subtitle, type.code).min_w(0).truncate().text_color(t.secondary)))
    .children(actions);
  return row().flex_none().px(16).py(12).border_b_1().border_color(t.divider).text_color(t.text)
    .when(branded, el => el.child(directorMark(t)))
    .when(icon, el => el.child(icon))
    .child(v_flex().flex_1().min_w(0).gap(4).child(label(t, title, type.section).font_semibold().truncate())
      .when(subtitle, el => el.child(label(t, subtitle).text_color(t.secondary).truncate())))
    .children(actions);
}
// Each full-height hit area owns half of the track on either side of its tick.
// This keeps the pointer, fill and thumb aligned at any width or zoom.
export function effortSlider(t, view, role, name, levels, value, fallback, change, defaultTip) {
  const id = `s-${role}-effort`, focus = view.directorFocus.get(id);
  const steps = ["", ...levels], index = steps.indexOf(value);
  const current = index < 0 ? `Saved: ${value}` : value || fallback;
  const choose = (i, cx) => {
    focus.focus();
    change(steps[i]);
    cx.notify();
  };
  if (!levels.length && !value) return row().h(buttonSize.height).text_color(t.muted).child(fallback);
  const slider = levels.length > 1;
  const track = h_flex().id(id).role(slider ? "slider" : "group").track_focus(focus).tab_stop(true)
    .accessibility_label(`${role} ${name}, ${current}`).h(buttonSize.height).items_center().min_w(0)
    .rounded(radius.action).border_1().border_color("#00000000").focus(s => s.border_color(t.action))
    .on_key_down((e, cx) => {
      const next = { left: index - 1, down: index - 1, right: index + 1, up: index + 1, home: 0, end: levels.length }[e.key];
      if (!Number.isInteger(next)) return;
      cx.stop_propagation();
      choose(Math.max(0, Math.min(levels.length, next)), cx);
    });
  if (slider) track.flex_1()
    .on_mouse_down("left", () => { view.dragEffort = id; })
    .on_window_mouse_up("left", () => { view.dragEffort = null; });
  else track.gap(4);
  steps.forEach((level, i) => {
    const active = i === index, label = level || fallback;
    const step = h_flex().id(`s-${role}-f-${level || "def"}`).h_full().items_center()
      .cursor_pointer().rounded(5).hover(s => s.bg(t.hover)).tooltip(level || `${label} · ${defaultTip}`)
      .on_click((_e, cx) => choose(i, cx));
    if (slider) {
      const half = (visible, filled) => div().flex_1().h(4).when(visible, el => el.bg(filled ? t.action : t.stroke));
      step.flex_1().min_w(0).on_mouse_move((e, cx) => {
        if (view.dragEffort === id && e.pressed_button === "left" && !active) choose(i, cx);
      }).child(half(i > 0, i <= index))
        .child(div().size(active ? 14 : 8).flex_none().rounded_full().bg(i <= index ? t.action : t.muted))
        .child(half(i < levels.length, i < index));
    } else step.role("button").aria_selected(active).child(chip(t, label, active));
    track.child(step);
  });
  return row().w_full().max_w(360).child(track)
    .when(slider || index < 0, el => el.child(div().w(106).min_w(0).truncate().tooltip(current)
      .font_semibold().text_color(index < 0 ? t.attention : t.action).child(current)));
}

export function progressBar(t, percent, color = t.working) {
  const value = Math.min(100, Math.max(0, Number(percent) || 0));
  return div().w_full().h(5).rounded(3).bg(t.stroke).overflow_hidden().tooltip(value + "%")
    .child(div().h_full().rounded(3).w(value + "%").bg(color));
}
export const emptyState = (t, title, hint, action) => v_flex().items_center().justify_center().p(24).gap(8)
  .child(label(t, title, type.body).text_color(t.text).font_semibold())
  .child(label(t, hint).text_color(t.secondary)).when(action, el => el.child(action));
export const toast = (t, text, failed = false) => row().px(16).py(12).rounded(radius.card).bg(t.panel)
  .border_1().border_color(failed ? t.danger : t.working).text_color(failed ? t.danger : t.working)
  .child(label(t, failed ? "!" : "✓")).child(label(t, text));
