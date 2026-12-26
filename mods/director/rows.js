// Rows, group headers, cards and the list that draws thousands of them. Rows of a list take no handler: Herdr
// refuses one there, so the list reports the clicks and its keys. See docs/DESIGN.md.
import { settings } from "herdr";
import { div } from "gpui-kit";
import { v_flex, v_virtual_list, Scrollbar, VirtualListScrollHandle } from "gpui-base";
import { buttonSize, radius, size, type } from "./director.js";
import { uiIcon } from "./icons.js";
import { checkMark, focusKey, iconButton, line, otherMods, own, text } from "./controls.js";

const INSET = 4, GROUP_GAP = 4, EDGE = 12, CHECK_WIDTH = 32, ADD_WIDTH = 36;

// A fixed part of a row, so that every title starts at the same x. align: "left", "center" or "right".
export const cell = (width, align = "left") => line(4).flex_none().w(width).overflow_hidden()
  .when(align === "right", el => el.justify_end()).when(align === "center", el => el.justify_center());
export const rowTitle = (t, words, color = t.text) => text(t, words, "control", color).font_medium().flex_1().min_w(0).truncate();
export const rowText = (t, words, color = t.muted) => text(t, words, "small", color).truncate();

const ringLayer = (t, rounding, inset = 0) => div().absolute().top(0).bottom(0).left(inset).right(inset).rounded(rounding).border_2().border_color(t.action);

// A line of a list: add its cells with child(). active: the keyboard is there (ring draws it). checked and selected fill it.
// onOpen makes it a button, outside a rowList only.
export function row(t, view, id, { active = false, ring = active, checked = false, selected = false, height = size.row, onOpen, label } = {}) {
  const fill = checked || selected ? t.selected : active ? t.hover : null;
  const el = line().id(id).relative().w_full().flex_none().h(height).pl(EDGE).pr(16).text_color(t.text)
    .child(div().id(id + "-fill").absolute().top(0).bottom(0).left(INSET).right(INSET).rounded(radius.action)
      .when(fill, el => el.bg(fill)).when(!fill, el => el.hover(s => s.bg(t.hover))));
  if (ring) el.child(ringLayer(t, radius.action, INSET));
  if (!onOpen) return el;
  return el.cursor_pointer().on_click(onOpen).child(focusKey(t, view, id, onOpen, label, { inset: INSET }));
}

// In a list, a group can have a word instead of the + at its end. The list knows a click on it by its width.
const actionWidth = words => Math.ceil(words.length * 6.5) + 16;

// The title of a group: click to fold it. adding shows the + while the pointer or the keyboard is on it.
export function groupHeader(t, view, id, { icon, label, count, open = true, onToggle, onAdd, adding, action }) {
  const over = adding ?? (view?.directorHover === id || Boolean(view?.directorFocus?.get(id + "-add")?.is_focused?.()));
  const el = line().id(id).relative().w_full().flex_none().h(size.group).px(EDGE - INSET).rounded(radius.action).bg(t.tile)
    .child(line(0).flex_none().size(16).justify_center().child(uiIcon(t, open ? "chevron-down" : "chevron-right", 12, t.muted)))
    .when(icon, el => el.child(icon)).child(text(t, label, "control", t.text).font_medium().min_w(0).truncate())
    .when(count != null, el => el.child(text(t, count, "small", t.muted).flex_none())).child(div().flex_1());
  if (onToggle) {
    const name = `${label}, ${count ?? 0}, ${open ? "open" : "folded"}`;
    el.cursor_pointer().on_click(onToggle).child(focusKey(t, view, id, onToggle, name));
    if (onAdd) el.on_hover((inside, cx) => {
      if (!inside && view.directorHover !== id) return;
      view.directorHover = inside ? id : null;
      cx.notify();
    }).child(iconButton(t, view, id + "-add", uiIcon(t, "plus", buttonSize.smallIcon), `Add to ${label}`,
      (e, cx) => { cx.stop_propagation(); onAdd(e, cx); }, { small: true }).opacity(over ? 1 : 0));
  } else if (action) el.child(line(0).flex_none().h(buttonSize.small).w(actionWidth(action)).justify_center().rounded(radius.mark).hover(s => s.bg(t.selected))
    .child(text(t, action, "small", t.secondary).font_medium()));
  else if (onAdd) el.child(line(0).flex_none().size(buttonSize.small).justify_center().rounded(radius.mark).hover(s => s.bg(t.selected))
    .opacity(over ? 1 : 0).child(uiIcon(t, "plus", buttonSize.smallIcon)));
  return el;
}

// card(t, view, id, options): a ticket of the board, as tall as what it holds. card(t, selected) is the older padded group.
export function card(t, view, id, { active = false, ring = active, checked = false, onOpen, label } = {}) {
  if (id == null) return v_flex().min_w(0).gap(12).p(16).rounded(radius.card).border_1().border_color(view ? t.action : t.stroke)
    .bg(t.raised).text_color(t.text).font_family(t.type.ui);
  const el = v_flex().id(id).relative().w_full().min_w(0).flex_none().px(12).py(10).gap(6).rounded(radius.card)
    .border_1().border_color(t.divider).bg(checked ? t.selected : active ? t.hover : t.raised).text_color(t.text).font_family(t.type.ui)
    .text_size(type.control);
  if (!checked) el.hover(s => s.bg(t.hover));
  if (ring) el.child(ringLayer(t, radius.card));
  if (!onOpen) return el;
  return el.cursor_pointer().on_click(onOpen).child(focusKey(t, view, id, onOpen, label, { rounding: radius.card }));
}

/* Where the keyboard is in a list or a board, and what is checked. IDs only, so it survives a refresh, a sort and a filter.
 * Make it with createList in init. rowList feeds it. A board calls list.set([[ids of a column], ...]) in its render and
 * fills list.on itself: { open, peek, menu, move } called with (id, cx). */
class ListState {
  constructor(view, id) {
    Object.assign(this, { view, id, columns: [[]], cursor: null, spot: [0, 0], ring: false, from: null, checked: new Set(), on: {},
      width: 0, height: 0, over: null, press: null, start: 0, folding: null, scroll: VirtualListScrollHandle.new() });
  }
  release() { return this.scroll.release(); }
  set(columns) {
    this.columns = columns;
    const place = this.place(this.cursor);
    if (place) { this.spot = place; return; }
    // The row went away: stay at the same height.
    if (this.cursor == null) return;
    const near = this.near(...this.spot);
    this.cursor = near ?? null;
    this.from = this.range = null;
  }
  place(id) {
    if (id == null) return null;
    for (const [i, column] of this.columns.entries()) {
      const at = column.indexOf(id);
      if (at >= 0) return [i, at];
    }
    return null;
  }
  near(column, at) {
    const list = this.columns[Math.min(column, this.columns.length - 1)] || [];
    return list[Math.max(0, Math.min(at, list.length - 1))];
  }
  shown() { return this.columns.flat(); }
  // What a letter acts on: the checked rows, else the one under the cursor.
  targets() {
    const shown = this.shown().filter(id => this.checked.has(id));
    return shown.length ? shown : this.cursor != null ? [this.cursor] : [];
  }
  focus(id, cx, { ring = true } = {}) {
    if (id == null) return;
    Object.assign(this, { cursor: id, ring, spot: this.place(id) || this.spot, folding: null });
    this.on.move?.(id, cx);
    cx.notify();
  }
  move(across, down, cx) {
    if (!this.place(this.cursor)) return this.focus(this.columns.flat()[0], cx);
    let [column, at] = this.spot;
    if (across) {
      // Skip the empty columns.
      do { column += across; } while (this.columns[column] && !this.columns[column].length);
      if (!this.columns[column]) return;
    }
    this.from = this.range = null;
    this.focus(this.near(column, at + down), cx);
  }
  edge(last, cx) {
    const column = this.columns[this.spot[0]] || [];
    this.from = this.range = null;
    this.focus(column.at(last ? -1 : 0), cx);
  }
  toggle(id, cx) {
    if (id == null) return;
    if (!this.checked.delete(id)) this.checked.add(id);
    this.from = id;
    this.range = null; // the next one starts here, and this one stays checked
    cx.notify();
  }
  // From the row where the selection began to this one, in one column.
  extend(id, cx, ring = true) {
    const [column] = this.spot, list = this.columns[column] || [], from = list.indexOf(this.from ?? this.cursor), to = list.indexOf(id);
    // From another column, or from nowhere: this row alone, and the next range starts there.
    if (from < 0 || to < 0) { if (this.place(id)) { this.focus(id, cx, { ring }); this.checked.add(id); this.from = id; this.range = null; } return; }
    const start = list[from];
    for (const other of this.range || []) this.checked.delete(other);
    this.range = list.slice(Math.min(from, to), Math.max(from, to) + 1);
    for (const other of this.range) this.checked.add(other);
    this.focus(id, cx, { ring });
    this.from = start;
  }
  all(cx) { this.checked = new Set(this.shown()); cx.notify(); }
  clear(cx) { this.checked = new Set(); this.from = this.range = null; cx.notify(); }
  // True when the key was for the list. The page's router calls it, and the list itself when Tab brought the keyboard there.
  key(e, cx) {
    const { cursor, on } = this, mods = e.modifiers || {}, plain = !otherMods(e), letter = plain && !e.is_held ? (e.key_char || e.key || "").toLowerCase() : "";
    const move = { down: 1, j: 1, up: -1, k: -1 }[e.key];
    const run = act => { cx.stop_propagation(); act(); return true; };
    if (!this.shown().length && !on.toggle) return false;
    if (move && plain) return run(() => this.move(0, move, cx));
    if (this.checks && (e.key === "down" || e.key === "up") && mods.shift && !mods.control && !mods.alt && !mods.platform) return run(() => {
      if (cursor == null) return this.move(0, move, cx);
      const list = this.columns[this.spot[0]] || [];
      if (!this.range || this.from == null) this.from = cursor;
      this.extend(list[Math.max(0, Math.min(this.spot[1] + move, list.length - 1))], cx);
    });
    if ((e.key === "left" || e.key === "right") && plain && this.columns.length > 1) return run(() => this.move(e.key === "left" ? -1 : 1, 0, cx));
    if ((e.key === "home" || e.key === "end") && plain) return run(() => this.edge(e.key === "end", cx));
    if (this.checks && e.key === "a" && (mods.platform || mods.control) && !mods.shift && !mods.alt) return run(() => this.all(cx));
    if (e.key === "escape" && this.checked.size) return run(() => this.clear(cx));
    if (letter === "t" && on.toggle) return run(() => {
      const group = this.folding ?? this.groups?.get(cursor);
      if (group == null) return;
      on.toggle(group, cx);
      this.folding = group;
    });
    if (cursor == null) return false;
    if (e.key === "enter" && plain && on.open) return run(() => { if (!e.is_held) on.open(cursor, cx, null); });
    if (e.key === "space" && plain && on.peek) return run(() => { if (!e.is_held) on.peek(cursor, cx); });
    if (letter === "x" && this.checks) return run(() => this.toggle(cursor, cx));
    return false;
  }
}
export function createList(view, id) {
  const list = own(view, new ListState(view, id));
  (view.directorLists ??= new Map()).set(id, list);
  return list;
}

/* items: rows { id, ... } and group headers { group, label, icon, count, open, action }, in order, with the rows of open groups only.
 * row(item, { active, checked, hovered }) returns the cells of one row. It runs for the visible rows only.
 * onOpen(id, cx, click): click is null from the keyboard, else { x, right }, how far it was from each edge of the row, so that a
 * switch drawn there can act by itself. onPeek(id, cx), onMenu(id, cx) for the right button, onToggle(group, cx), onAdd(group, cx).
 * action: the words at the end of a group, in place of the + that shows under the pointer. null for a group without any.
 * selected: the ID of the row shown beside the list. onMove(id, cx): the cursor got there, by a key or a click.
 * checks: a first cell to check rows. menus: menus without a trigger, drawn at the cursor. fit: as tall as its rows, in a page
 * that scrolls. surface: the color behind the list. */
export function rowList(t, view, id, { items, row: cells, height = size.row, label = "List", onOpen, onPeek, onMenu, onMove, onToggle, onAdd, checks = false,
  selected = null, menus = [], fit = false, surface = t.panel }) {
  const list = view.directorLists.get(id), zoom = settings().zoom || 1, tops = [], heads = [];
  let total = 0, group = null;
  list.groups = new Map();
  const heights = items.map((item, i) => {
    tops.push(total);
    const isGroup = item.group != null;
    if (isGroup) { heads.push(i); group = item.group; } else list.groups.set(item.id, group);
    const high = isGroup ? size.group + (i ? GROUP_GAP : 0) : height;
    total += high;
    return high;
  });
  const ids = items.filter(item => item.group == null).map(item => item.id), indexOf = rowId => items.findIndex(item => item.group == null && item.id === rowId);
  list.set([ids]);
  Object.assign(list, { checks, on: { open: onOpen, peek: onPeek, toggle: onToggle, move(rowId, cx) {
    onMove?.(rowId, cx);
    const at = indexOf(rowId);
    if (at < 0 || fit) return;
    // Going up, the pinned header would cover the row: show the one above it too.
    if (heads.length && at > 0 && tops[at] - size.group < list.scroll.offset().y) list.scroll.scroll_to_item(at - 1);
    else list.scroll.scroll_to_item(at);
  } } });
  const inner = list.width || 0, tall = fit ? total : Math.max(1, list.height), ring = list.ring || Boolean(view.directorFocus?.get(id)?.is_focused?.());
  const key = i => items[i].group != null ? "g" + items[i].group : "r" + items[i].id;
  const headOf = i => heads.filter(at => at <= i).at(-1); // the header above row i
  const header = i => {
    const { group, label, icon, count, open, action } = items[i];
    return groupHeader(t, null, `${id}-g-${group}`, { label, count, open, icon: typeof icon === "function" ? icon(t) : icon,
      onAdd: action === null ? null : onAdd, action, adding: list.over === "g" + group });
  };
  const draw = i => {
    const item = items[i];
    if (item.group != null) return div().w_full().h(heights[i]).px(INSET).pt(i ? GROUP_GAP : 0).child(header(i));
    const state = { active: list.cursor === item.id, checked: list.checked.has(item.id), hovered: list.over === "r" + item.id };
    const el = row(t, null, `${id}-r-${item.id}`, { ...state, ring: state.active && ring, selected: item.id === selected, height })
      .role("list_box_option").aria_selected(state.checked || item.id === selected);
    if (state.active) el.aria_active_descendant();
    if (checks) el.child(cell(16).child(state.checked || state.hovered || list.checked.size ? checkMark(t, state.checked) : div()));
    return el.children(cells(item, state).filter(Boolean));
  };
  const clicked = (name, cx) => {
    const press = list.press || { x: EDGE + CHECK_WIDTH, modifiers: {} }, target = name.slice(1);
    list.press = null;
    if (name[0] === "g") {
      const item = items.find(item => item.group != null && String(item.group) === target);
      if (!item) return;
      if (onAdd && item.action !== null && inner && press.x > inner - (item.action ? actionWidth(item.action) + EDGE : ADD_WIDTH)) onAdd(item.group, cx);
      else onToggle?.(item.group, cx);
      return;
    }
    const item = items.find(item => item.group == null && String(item.id) === target);
    if (!item) return;
    const mods = press.modifiers || {};
    if (checks && mods.shift) return list.extend(item.id, cx, false);
    if (checks && (press.x < CHECK_WIDTH || mods.platform || mods.control)) { list.focus(item.id, cx, { ring: false }); return list.toggle(item.id, cx); }
    list.focus(item.id, cx, { ring: false });
    onOpen?.(item.id, cx, { x: press.x, right: inner ? inner - press.x : Infinity });
  };
  const secondary = (name, _, cx) => {
    const item = name[0] === "r" && items.find(item => item.group == null && String(item.id) === name.slice(1));
    if (!item) return;
    list.focus(item.id, cx, { ring: false });
    onMenu(item.id, cx);
  };
  const rows = v_virtual_list(id, items.length, heights, key, ({ start, end }) => {
    list.start = start;
    return Array.from({ length: Math.max(0, end - start) }, (_, i) => draw(start + i));
  }).w_full().h(tall).flex_none().track_scroll(list.scroll).on_item_click(clicked);
  if (onMenu) rows.on_item_secondary_click(secondary);
  const el = v_flex().id(id + "-list").relative().w_full().overflow_hidden().role("list_box").accessibility_label(label)
    .on_size_change(({ width, height }, cx) => {
      if (width / zoom === list.width && height / zoom === list.height) return;
      list.width = width / zoom;
      list.height = height / zoom;
      cx.notify();
    })
    .on_mouse_down("left", e => { list.press = { x: (e.local_position?.x ?? 0) / zoom, modifiers: e.modifiers }; })
    .when(fit, el => el.h(total).flex_none()).when(!fit, el => el.flex_1().min_h(0));
  if (checks || onAdd) el.on_mouse_move((e, cx) => {
    const y = e.local_position.y / zoom, pinned = !fit && heads[0] === 0 && y < size.group;
    const at = pinned ? headOf(list.start) : tops.filter(top => top <= y + (fit ? 0 : list.scroll.offset().y)).length - 1;
    const over = items[at] ? key(at) : null;
    if (over === list.over) return;
    list.over = over;
    cx.notify();
  }).on_hover((inside, cx) => { if (!inside && list.over) { list.over = null; cx.notify(); } });
  el.child(rows);
  // The header of the group on screen stays at the top. A list of one item draws it: Herdr enters its renderer again on each
  // frame, so it follows the wheel without a new render of the view. The next header pushes it away.
  if (!fit && heads[0] === 0) el.child(v_virtual_list(id + "-pin", 1, size.group, () => key(headOf(list.start) ?? 0), () => {
    const now = headOf(Math.min(list.start, items.length - 1)) ?? 0, next = heads[heads.indexOf(now) + 1];
    const room = next == null ? size.group : tops[next] + GROUP_GAP - list.scroll.offset().y;
    return [div().w_full().h(size.group).overflow_hidden().child(div().w_full().h(size.group).px(INSET).bg(surface)
      .mt(Math.min(0, Math.max(-size.group, room - size.group))).child(header(now)))];
  }).absolute().top(0).left(0).w_full().h(size.group).on_item_click(clicked));
  if (!fit) el.child(Scrollbar.vertical(id).absolute().inset_0());
  const at = list.cursor == null ? -1 : indexOf(list.cursor);
  // Scrolled away, the cursor still has its menu: at the nearest edge.
  if (menus.length && at >= 0) el.child(div().absolute().left(48).children(menus)
    .top(fit ? tops[at] + height : Math.max(size.group, Math.min(tall, tops[at] + height - list.scroll.offset().y))));
  // Tab reaches the list as one stop. The keys then move the cursor.
  return el.child(focusKey(t, view, id, () => {}, `${label}, ${ids.length} rows`, { role: "list_box", keys: (e, cx) => list.key(e, cx) }).focus(s => s.border_0()));
}
