// Exercise Tickets with the Files panel's real segment buttons and a fake Herdr host.
import test from "node:test";
import { boardPages, devEngine, devTerminalName, validDevSlug } from "../mods/director/director.js";
import { directorHost } from "./director-host.js";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

function load(name, result, imports = {}) {
  const source = readFileSync(new URL("../mods/director/" + name + ".js", import.meta.url), "utf8")
    .replace(/^import .*$/gm, "").replace(/^export /gm, "");
  return Function(...Object.keys(imports), source + "\nreturn " + result)(...Object.values(imports));
}

const { saveArgs, sortTickets, ticketColumns, ticketView, listTickets, formatMinutes, overEstimate, ticketProgress,
  commentRequired, commentError } = load("tickets", `({ saveArgs, sortTickets, ticketColumns, ticketView, listTickets,
    formatMinutes, overEstimate, ticketProgress, commentRequired, commentError })`, { boardPages });
const today = "2026-12-19T10:00:00Z", earlier = "2026-12-18T10:00:00Z";
const ticket = (n, status, extra = {}) => ({ id: "T-" + n, title: "Task " + n, status,
  created_at: today, updated_at: today, assignee: "lead", ...extra });
const tickets = [
  ticket(1, "backlog", { assignee: "user" }),
  ticket(2, "todo"),
  ticket(3, "todo", { priority: "now", created_at: earlier, assignee: "dev", dev: "fix", paused_at: today }),
  ticket(4, "done"),
  ticket(10, "todo"),
  ticket(11, "todo", { created_at: earlier }),
  ticket(12, "review", { assignee: "user", priority: "now" }),
];
const ids = items => items.map(item => item.id);
const descendants = node => [node, ...node.children.flatMap(descendants)];

test("durations hide zero spent, shorten whole hours, pad remaining minutes and flag only time over a known estimate", () => {
  assert.deepEqual([undefined, null, 0, 1, 59, 60, 65, 125].map(formatMinutes),
    ["", "", "", "1m", "59m", "1h", "1h 05m", "2h 05m"]);
  for (const [estimate_min, spent_min] of [[undefined, 14], [null, 14], [20, null], [20, 19], [20, 20]])
    assert.equal(overEstimate({ estimate_min, spent_min }), false);
  assert.equal(overEstimate({ estimate_min: 20, spent_min: 21 }), true);
});

const devReport = { assignee: "dev", dev: "fix", progress_by: "dev", progress_dev: "fix", progress_round: 1 };

test("only doing and blocked show numeric progress from the current dev and round, including zero", () => {
  for (const status of ["doing", "blocked"]) {
    for (const progress of [0, 40, 100]) assert.equal(ticketProgress({ ...devReport, status, progress }), progress);
    for (const progress of ["40", undefined, null]) assert.equal(ticketProgress({ ...devReport, status, progress }), null);
  }
  for (const status of ["backlog", "todo", "review", "done", "canceled"])
    assert.equal(ticketProgress({ ...devReport, status, progress: 40 }), null);
  for (const change of [{ dev: "other" }, { dev: null }, { assignee: "lead" }, { progress_by: undefined },
    { progress_dev: undefined }, { progress_round: undefined }, { dev_round: 2 }])
    assert.equal(ticketProgress({ ...devReport, status: "doing", progress: 100, ...change }), null);
  assert.equal(ticketProgress({ ...devReport, status: "doing", progress: 35, dev_round: 2, progress_round: 2 }), 35);
});

test("only moving into blocked or canceled requires a fresh comment", () => {
  for (const target of ["blocked", "canceled"]) {
    assert.ok(commentRequired("doing", target));
    assert.ok(commentError("  \n ", "doing", target));
    assert.equal(commentError(" reason ", "doing", target), null);
    assert.equal(commentRequired(target, target), false);
    assert.equal(commentRequired(target, "todo"), false);
  }
  assert.ok(commentRequired("blocked", "canceled"));
  assert.equal(commentError("  " + "😀".repeat(4000)), null);
  assert.ok(commentError("a".repeat(4001)));
});

test("Board layout starts on Auto and respects versioned width choices", () => {
  assert.equal(ticketView().boardWidth, "auto");
  assert.equal(ticketView({ boardWidth: "default" }).boardWidth, "auto");
  assert.equal(ticketView({ boardWidth: "auto" }).boardWidth, "auto");
  assert.equal(ticketView({ widthVersion: 1, boardWidth: "default" }).boardWidth, "default");
  assert.equal(ticketView({ widthVersion: 1, boardWidth: "auto" }).boardWidth, "auto");
  assert.equal(ticketView({ widthVersion: 1, boardWidth: "wide" }).boardWidth, "auto");
});

test("migrate saved columns once and keep canceled hidden independently of done", () => {
  assert.equal(ticketView().boardView, "board");
  assert.equal(ticketView({ boardView: "unknown" }).boardView, "board");
  assert.deepEqual(ticketView().columns, ["backlog", "todo", "doing", "blocked", "review"]);
  const legacy = ticketView({ board: true, columns: ["done", "review", "todo"], owners: ["dev"], onlyNow: true });
  assert.deepEqual(legacy.columns, ["todo", "blocked", "review", "done"]);
  assert.deepEqual(legacy.owners, ["dev"]);
  assert.ok(legacy.onlyNow);
  assert.ok(!("board" in legacy));
  assert.deepEqual(ticketView({ ...legacy, columns: ["todo"] }).columns, ["todo"]);
  assert.deepEqual(ticketView({ ...legacy, columns: ["canceled", "done"] }).columns, ["done", "canceled"]);
});

test("List keeps pending cancellations until delivery, excluding unqueued events", () => {
  const items = sortTickets([ticket(1, "blocked"), ticket(2, "canceled"), ticket(3, "done"),
    ticket(4, "canceled", { notify_lead: "cancel", notify_queued: true }),
    ticket(5, "canceled", { notify_lead: "cancel", notify_queued: false })]);
  assert.deepEqual(ids(listTickets(items, false)), ["T-1", "T-4"]);
  assert.deepEqual(ids(listTickets(items, true)), ["T-1", "T-5", "T-4", "T-3", "T-2"]);
});

test("NOW first, then status group, newest creation and numeric ID first, without changing input", () => {
  const input = [...tickets, ticket(5, "done", { priority: "now" }),
    ticket(6, "review"), ticket(7, "doing"), ticket(8, "blocked", { created_at: earlier }), ticket(9, "blocked")];
  const sorted = sortTickets(Object.freeze(input));
  assert.deepEqual(ids(sorted), ["T-12", "T-3", "T-5", "T-9", "T-8", "T-6", "T-7",
    "T-10", "T-2", "T-11", "T-1", "T-4"]);
});

test("filtered columns skip empty groups and keep status and ticket order", () => {
  const sorted = sortTickets(tickets);
  const filters = { columns: ["done", "doing", "todo", "backlog"], owners: ["lead", "dev"] };
  const columns = ticketColumns(sorted, filters);
  assert.deepEqual([...columns.keys()], ["todo", "done"]);
  assert.deepEqual(ticketColumns(sorted, ticketView()).get("blocked"), []);
  assert.deepEqual(ids(columns.get("todo")), ["T-3", "T-10", "T-2", "T-11"]);
  assert.deepEqual(ids(columns.get("done")), ["T-4"]);
  assert.deepEqual(ids(ticketColumns(sorted, { ...filters, onlyNow: true }).get("todo")), ["T-3"]);
  assert.deepEqual(ticketColumns(sorted, { ...filters, onlyNow: true, hidePaused: true }).size, 0);
  assert.equal(ticketColumns(sorted, { ...filters, columns: [] }).size, 0);
});

const boardFile = "/repo/.director/tickets.json", privateDir = "/app/data/director";
const eventsFile = `${privateDir}/events/${createHash("sha256").update("/repo").digest("hex")}.json`;

function host() {
  const storage = new Map(), clicks = new Map(), labels = [], colors = [], scroll = [], commands = [], tasks = [];
  const icons = [], pulses = [], tips = [], styles = [], widths = [], sizes = new Map(), fields = new Map(), jumps = [];
  const timers = [], keys = new Map(), elements = new Map(), nodes = new WeakMap();
  function element(state, direction) {
    let id, color;
    const node = { direction, children: [] };
    if (typeof state === "string" && state.endsWith(".svg")) {
      icons.push(state);
      node.icon = state;
    }
    const el = new Proxy({}, { get: (_, method) => (...args) => {
      if (method === "transition") (node.transitions ??= {})[args[0]] = args[1].duration;
      if (method === "gap" || method === "accessibility_label") node[method] = args[0];
      if (method === "flex_wrap") node.flexWrap = true;
      if (method === "left" || method === "top" || method === "checked") node[method] = args[0];
      if (method === "on_change") clicks.set(id, args[0]);
      if (method === "id") {
        id = args[0];
        elements.set(id, node);
      }
      if (method === "children") node.children.push(...args[0].map(child => nodes.get(child)).filter(Boolean));
      if (method === "child" && nodes.has(args[0])) node.children.push(nodes.get(args[0]));
      if (method === "when" && args[0]) args[1](el);
      if (method === "text_color") { color = node.color = args[0]; if (node.text) styles.push([node.text, color]); }
      if (method === "tooltip") { tips.push(args[0]); node.tooltip = args[0]; }
      if (method === "on_size_change") sizes.set(id, args[0]);
      if (method === "max_w") node.maxWidth = args[0];
      if (method === "min_w") node.minWidth = args[0];
      if (["p", "h", "min_h", "max_h", "track_scroll"].includes(method)) node[method] = args[0];
      if (method === "h_auto") node.autoHeight = true;
      if (method === "whitespace_normal") node.wrap = true;
      if (method === "flex_basis") node.basis = args[0];
      if (method === "truncate") node.truncate = true;
      if (method === "overflow_hidden" || method === "overflow_x_scrollbar") node.overflowX = method;
      if (method === "flex_none" || method === "flex_1") node.flex = method;
      if (method === "text_color" && state?.placeholder) fields.set(state.placeholder, color);
      if (method === "w") { widths.push(args[0]); node.width = args[0]; }
      if (method === "child" && typeof args[0] === "string") {
        node.text = args[0];
        labels.push(args[0]);
        styles.push([args[0], color]);
      }
      if (method === "bg") { colors.push(args[0]); node.bg = args[0]; }
      if (method === "loop") pulses.push(args[1].period);
      if (method === "on_click") clicks.set(id, args[0]);
      if (method === "on_key_down") keys.set(id, args[0]);
      if (method === "on_key_up") node.keyUp = args[0];
      if (method === "on_mouse_down" || method === "on_window_mouse_up") node[method] = args[1];
      if (method === "on_window_mouse_move" || method === "opacity") node[method] = args[0];
      if (method === "track_focus") node.focus = args[0];
      if (method === "tab_index" || method === "tab_stop") node.tab = true;
      if (method === "on_confirm") keys.set(state, args[0]);
      if (method === "overflow_x_scrollbar" || method === "overflow_y_scrollbar") scroll.push([id, method]);
      return el;
    } });
    nodes.set(el, node);
    return el;
  }
  const cx = { timer: { after(ms, fn) { timers.push({ ms, fn }); } }, notify() {}, stop_propagation() {}, spawn(fn) { tasks.push(fn(cx)); }, focus_handle: () => ({ release() {}, focus() {} }) };
  const input = { new: ({ value, placeholder }) => {
    const handlers = {};
    return {
      placeholder, value: () => value, on(event, handler) { handlers[event] = handler; },
      set_value(next) { value = next; handlers.change?.({}, cx); }, submit() { handlers.submit({}, cx); },
      set_step() {}, focus() {}, blur() {}, release() {},
    };
  } };
  const imports = {
    ...directorHost(element, undefined, undefined, { readTextFile: async path => h.teams?.[path] ?? null }),
    h_flex: () => element(null, "row"), v_flex: () => element(null, "column"), div: element,
    InputState: input, TextareaState: input,
    props: () => ({ space: "s" }), openEditor: (path, ctx) => { h.editor = { path, ctx }; },
    Input: { new: element }, NumberInput: { new: element }, Textarea: { new: element }, appHome: () => "/app",
    Radio: { new: id => element().id(id) }, Popup: { new: element }, Select: { new: element },
    ScrollHandle: { new: () => ({ offset: () => ({ x: 0, y: 0 }), viewport_size: () => ({ width: 1200, height: 660 }), scroll_to_item: i => jumps.push(i), release() {} }) },
    settings: () => ({ zoom: h.zoom }), terminals: () => h.terminals, createHash,
    window: { is_window_active: () => h.active },
    readTextFile: async path => {
      if (h.files[path] instanceof Error) throw h.files[path];
      return h.files[path] ?? null;
    },
    Date: class extends Date { static now() { return h.now; } },
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    async exec(cmd, args) {
      if (args[1] === "show") {
        h.reads.push(args);
        const item = h.items.find(t => t.id === args[2]);
        const revision = args.includes("--with-revision") ? h.revision : undefined;
        return item ? { code: 0, stdout: JSON.stringify({ ...item, revision }) } : { code: 3, stderr: "unknown ticket" };
      }
      commands.push([cmd, ...args]);
      if (args[1] === "set" && args.includes("--if-revision")) {
        h.beforeSet?.();
        if (args[args.indexOf("--if-revision") + 1] !== h.revision)
          return { code: 4, stderr: args[2] + " no longer matches the requested conditions" };
        if (h.refusal) return { code: 4, stderr: h.refusal };
      }
      if (args[1] === "set" && args.includes("--if-status") && h.refusal) return { code: 4, stderr: h.refusal };
      if (cmd === "hc") return { code: h.interruptError ? 1 : 0 };
      if (args[1] === "set" && args.includes("--paused") && args.includes("yes")) return { code: 0,
        stdout: JSON.stringify({ notify: { kind: "pause", revision: 3 }, root: "/repo", dev: "fix" }) };
      if (args[1] === "decide" && h.refuseDecision && args.includes(h.refuseDecision)) return { code: 4, stderr: "changed" };
      if (args[1] !== "board" && h.saveError) return { code: 2, stderr: h.saveError };
      if (args[1] === "report") return { code: 0, stdout: JSON.stringify({
        root: "/repo", report: "/repo/.director/runs/fix/audit.md", token: "snapshot"
      }) };
      return { code: 0, stdout: JSON.stringify(args[1] === "board"
        ? { ...(h.files && { root: "/repo", path: boardFile, watch: h.watch }), tickets: h.items, omitted_dependencies: h.omitted } : args[1] === "add" ? { id: h.added } : {}) };
    },
  };
  const TicketsPart = load("tickets", "TicketsPart", imports);
  const seg = load("files", "FilesPart.prototype.seg", imports);
  const newPart = () => new TicketsPart("/repo", { layout: "board" });
  const live = new Map([["fix", { engine: "codex", state: "idle", tint: "#4E8DEB" }]]);
  const h = {
    newPart, teamPath: imports.teamPath, icons, labels, colors, scroll, tips, styles, widths, fields, jumps, terminals: [], zoom: 1, active: true, commands, clicks, storage, items: tickets,
    elements, live, cx, pulses, keys, timers, reads: [], revision: "opaque-1", now: Date.parse(today) + 300000,
    async open(layout, root = "/repo") {
      h.part = new TicketsPart(root, layout && { layout });
      h.part.poll(cx);
      await h.render();
    },
    async render() {
      while (tasks.length) await tasks.shift();
      h.draw();
    },
    draw() {
      icons.length = pulses.length = labels.length = colors.length = scroll.length = tips.length = styles.length = widths.length = 0;
      sizes.clear(); fields.clear(); keys.clear();
      clicks.clear(); elements.clear();
      h.part.render({ ...imports.directorTheme(null, h.reducedMotion), muted: "dim", danger: "red", working: "green", doing: "blue", attention: "warning", review: "purple", ansi1: "red", ansi3: "warning", ansi5: "purple", foreground: "fg", dim: "dim", accent: "accent" }, seg, live);
    },
    async resize(size, id = "viewport") {
      sizes.get("director-tickets-" + id)(size, cx);
      await h.render();
    },
    async statusKey(key) {
      keys.get(key === "enter" ? "director-tickets-status" : "director-tickets-status-options")({ key }, cx);
      await h.render();
    },
    async status(status) {
      await h.click("status-trigger");
      await h.click("form-" + status);
    },
    async click(id) {
      assert.ok(clicks.has("director-tickets-" + id), id);
      clicks.get("director-tickets-" + id)({}, cx);
      await h.render();
    },
    // Real events are in window pixels, x and y here in the pixels of the layout.
    async press(id, x = 20, y = 20) {
      const card = elements.get("director-tickets-card-" + id), z = h.zoom, box = h.part.cardPosition(id);
      h.grab = { x: box.left + x, y: box.top + y };
      card.on_mouse_down({ position: { x: h.grab.x * z, y: h.grab.y * z }, local_position: { x: x * z, y: y * z },
        bounds: { width: box.width * z, height: h.part.cardHeight(id) * z } }, cx);
      await h.render();
    },
    pointer(x, y, pressed = "left") {
      const z = h.zoom, at = { x: x * z, y: y * z };
      return { position: at, local_position: at, bounds: { width: h.part.width * z, height: 800 * z }, pressed_button: pressed };
    },
    async move(x, y, pressed) {
      h.now += 40;
      elements.get("director-tickets-viewport").on_window_mouse_move(h.pointer(x, y, pressed), cx);
      await h.render();
    },
    async drop(x, y) {
      elements.get("director-tickets-viewport").on_window_mouse_up(h.pointer(x, y), cx);
      await h.render();
    },
    // The middle of a column, wherever it is scrolled.
    column(status) { const c = h.part.columns().find(c => c.status === status); return c.left + c.width / 2; },
    lit() { return [...elements].filter(([k, n]) => k.startsWith("director-tickets-drop-") && n.opacity === 1).map(([k]) => k.slice(22)); },
    writes() { return commands.filter(c => c[2] === "set"); },
    // The navigation's Decisions tab opens this page.
    async decisions() {
      h.part.setView({ boardView: "decisions" }, cx);
      await h.render();
    },
    cards() { return [...elements.keys()].filter(k => k.startsWith("director-tickets-card-")).map(k => k.slice("director-tickets-card-".length)); },
    rows() { return [...elements.keys()].filter(k => /^director-tickets-T-\d+-edit$/.test(k)).map(k => k.slice("director-tickets-".length, -5)); },
  };
  return h;
}

test("Files always shows the list and replaces it with the editor even with a saved Board selection", async () => {
  const h = host();
  h.storage.set("director.tickets.view./repo", JSON.stringify({ board: true, columns: [], onlyNow: true }));
  for (const layout of [undefined, "panel"]) {
    await h.open(layout);
    assert.deepEqual(h.labels.slice(0, 3), ["6 open", "+ New", "Show done"]);
    assert.ok(!h.labels.includes("List") && !h.labels.includes("Board"));
    assert.ok(!h.elements.has("director-tickets-filters") && !h.elements.has("director-tickets-viewport"));
    assert.deepEqual(h.scroll, [["director-tickets-list", "overflow_y_scrollbar"]]);
    assert.ok(!h.labels.includes("T-4"));
    await h.click("T-1-edit");
    assert.ok(h.labels.includes("Edit T-1"));
    assert.ok(!h.elements.has("director-tickets-drawer") && !h.elements.has("director-tickets-list"));
    await h.click("cancel");
  }
  await h.click("done");
  assert.ok(h.labels.includes("T-4"));
  assert.ok(!("board" in JSON.parse(h.storage.get(h.part.viewKey))));
});

test("Board, List, Inspector and Assign to use the pane icons for roles and a dot for You", async () => {
  for (const layout of ["board", "list", "panel"]) {
    const h = host();
    h.items = [ticket(1, "doing"), ticket(2, "todo", { assignee: "dev" }), ticket(3, "todo", { assignee: "user" }),
      ticket(4, "review", { activity: { by: "lead", phase: "reviewing", at: today } })];
    await h.open(layout === "panel" ? "panel" : "board");
    if (layout === "list") await h.click("view-list");
    const item = n => layout === "board" ? "card-T-" + n : "T-" + n + "-edit";
    const check = (id, icon) => {
      const nodes = descendants(h.elements.get("director-tickets-" + id));
      assert.deepEqual(nodes.map(n => n.icon).filter(Boolean), icon ? [`mods/director/brand/${icon}.svg`] : [], id);
      assert.equal(nodes.some(n => n.bg === "green"), !icon, id);
    };
    check(item(1), "lead");
    check(item(2), "team");
    check(item(3), null);
    check(item(4), "lead"); // The activity pill shares the adjacent owner's icon.
    await h.click(item(1));
    check("form-lead", "lead");
    check("form-dev", "team");
    check("form-user", null);
  }
});

test("an unnumbered dev uses the engine badge when known and the team icon otherwise", async () => {
  const h = host();
  h.items = [ticket(1, "doing", devReport)];
  await h.open("panel");
  assert.ok(h.icons.includes("mods/director/brand/slashes.svg"));
  Object.assign(h.live.get("fix"), { engine: null, state: "working" });
  h.draw();
  assert.ok(h.icons.includes("mods/director/brand/team.svg"));
  assert.ok(!h.icons.includes("mods/director/brand/grid.svg"));
  assert.ok(h.pulses.includes(1200));
});

test("List, Board and editor prefer the live dev number and keep the ticket number after exit", async () => {
  for (const layout of ["panel", "board"]) {
    const h = host();
    h.items = [ticket(1, "doing", { ...devReport, dev_number: 2, progress: 40, progress_at: today })];
    const terminal = h.live.get("fix");
    Object.assign(terminal, { number: "7", task: "Fix login" });
    await h.open(layout);
    assert.ok(h.labels.includes("Dev 07"));
    assert.ok(!h.labels.includes("Dev 02") && !h.labels.includes("fix") && !h.labels.includes("Fix login"));
    assert.ok(h.tips.includes("Owner: Dev\nNow: unknown\nLast dev: Dev #7 · fix · idle\nFix login\nEngine: Codex"));
    assert.ok(h.tips.includes("Reported by Dev #7 5 min ago"));
    await h.click(layout === "panel" ? "T-1-edit" : "card-T-1");
    const copies = layout === "board" ? 2 : 1;
    assert.equal(h.labels.filter(s => s === "Dev 07").length, copies);
    assert.equal(h.icons.filter(path => path.endsWith("/slashes.svg")).length, copies);
    assert.equal(h.tips.filter(s => s === "Owner: Dev\nNow: unknown\nLast dev: Dev #7 · fix · idle\nFix login\nEngine: Codex").length, copies);
    terminal.number = "0";
    await h.render();
    assert.equal(h.labels.filter(s => s === "Dev 02").length, copies);
    assert.equal(h.icons.filter(path => path.endsWith("/slashes.svg")).length, copies);
    h.live.clear();
    await h.render();
    assert.ok(h.tips.includes("Owner: Dev\nNow: unknown\nlast: Dev #2 · fix · stopped"));
    assert.equal(h.icons.filter(path => path.endsWith("/grid.svg")).length, copies);
    await h.click("cancel");
    assert.ok(h.labels.includes("Last Dev #2"));
    assert.ok(h.tips.includes("Reported by Dev #2 5 min ago"));
  }
});

test("Dev numbers preserve other owners and legacy tickets fall back to their slug", async () => {
  const h = host();
  h.items = [
    ticket(1, "review", { assignee: "user", dev: "fix", dev_number: 4 }),
    ticket(2, "review", { assignee: "dev", dev: "old", dev_number: -1 }),
    ticket(3, "done", { assignee: "dev", dev: "archive", dev_number: 9 }),
  ];
  await h.open();
  assert.ok(h.tips.includes("Owner: You\nNow: unknown\nLast dev: Dev #4 · fix · idle\nEngine: Codex"));
  assert.ok(h.tips.includes("Owner: Dev\nNow: unknown\nLast dev: Dev · old · stopped"));
  assert.ok(!h.labels.some(s => s.startsWith("Dev #")));
  await h.click("done");
  assert.ok(h.labels.includes("Last Dev #9"));
  assert.ok(h.tips.includes("Owner: Dev\nNow: unknown\nlast: Dev #9 · archive · stopped"));
  await h.click("T-2-edit");
  assert.ok(h.labels.includes("Dev"));
  assert.ok(h.tips.includes("Owner: Dev\nNow: unknown\nLast dev: Dev · old · stopped"));
});

test("Board stacks collapsible groups and switches to fixed columns at 700 logical px", async () => {
  const h = host();
  await h.open("board");
  await h.click("width-default");
  assert.deepEqual(h.labels.slice(0, 5), ["Director Board", "6 open", "Board", "List", "Board layout"]);
  assert.equal(h.elements.get("director-tickets-header").direction, "row");
  assert.ok(!h.labels.includes("T-4"));
  assert.ok(!h.clicks.has("director-tickets-T-1-edit"));
  assert.deepEqual(h.scroll, [["director-tickets-stack", "overflow_y_scrollbar"]]);
  assert.ok(h.labels.includes("Filters · 0"));
  assert.ok(!h.clicks.has("director-tickets-now"));
  assert.equal(h.labels.filter(label => label === "▸").length, 2);
  await h.click("section-todo");
  assert.deepEqual(h.cards(), ["T-1", "T-12"]);
  await h.click("section-todo");
  h.zoom = 1.5;
  await h.resize({ width: 1049 });
  assert.equal(h.scroll[0][0], "director-tickets-stack");
  await h.resize({ width: 1050 });
  const columns = () => h.elements.get("director-tickets-board").children.map(group => [group.width, group.flex]);
  assert.deepEqual(columns(), Array(5).fill([300, "flex_none"]));
  assert.deepEqual(h.scroll, [["director-tickets-board", "overflow_x_scrollbar"],
    ...["backlog", "todo", "doing", "blocked", "review"].map(s => ["director-tickets-column-" + s, "overflow_y_scrollbar"])]);
  assert.deepEqual(h.cards(), ["T-1", "T-3", "T-10", "T-2", "T-11", "T-12"]);
  for (const label of ["Task 3", "NOW", "PAUSED"]) assert.ok(h.labels.includes(label), label);
  assert.ok(h.tips.includes("Owner: Dev\nNow: unknown\nLast dev: Dev · fix · idle\nEngine: Codex"));
  assert.equal(h.tips.filter(label => label === "Owner: You\nNow: unknown").length, 2);
  assert.ok(h.labels.includes("You"));
  assert.ok(!h.colors.includes("#4E8DEB14"));
  assert.equal(h.labels[h.labels.lastIndexOf("To do") + 1], "4");
  await h.click("filters");
  await h.click("now");
  await h.click("filters");
  assert.deepEqual(h.scroll.map(([id]) => id), ["director-tickets-board", "director-tickets-column-todo", "director-tickets-column-review"]);
  await h.resize({ width: 3600 });
  assert.deepEqual(columns(), Array(2).fill([300, "flex_none"]));
  assert.ok(h.labels.includes("Filters · 1"));
  await h.resize({ width: 352 });
  assert.deepEqual(h.cards(), ["T-3", "T-12"]);
  assert.ok(!h.labels.includes("Backlog"));
  assert.equal(h.labels[h.labels.lastIndexOf("To do") + 1], "1");
  assert.equal(h.commands.length, 1, "filtering reuses the polling snapshot");
});

test("Board List keeps the same groups, counts and filters and restores the mode per project", async () => {
  const h = host();
  await h.open("panel");
  const panel = h.part;
  await h.open("board");
  await h.resize({ width: 2400 });
  const cards = h.cards();
  await h.click("view-list");
  assert.deepEqual(h.scroll, [["director-tickets-board-list", "overflow_y_scrollbar"]]);
  assert.equal(h.elements.get("director-tickets-board-list").maxWidth, undefined);
  assert.deepEqual(h.rows(), cards);
  assert.deepEqual(h.cards(), []);
  assert.deepEqual([...h.elements.keys()].filter(k => k.startsWith("director-tickets-section-") && !k.endsWith("-key")),
    ["backlog", "todo", "doing", "blocked", "review"].map(s => "director-tickets-section-" + s));
  assert.equal(h.labels[h.labels.indexOf("To do") + 1], "4");
  assert.ok(h.labels.includes("Filters · 0"));
  await h.click("section-todo");
  assert.deepEqual(h.rows(), ["T-1", "T-12"]);
  await h.click("section-todo");
  await h.click("done");
  assert.deepEqual(h.rows(), [...cards, "T-4"]);
  await h.click("filters");
  await h.click("now");
  assert.deepEqual(h.rows(), ["T-3", "T-12"]);
  assert.ok(!h.elements.has("director-tickets-section-done"));
  await h.click("view-board");
  assert.deepEqual(h.cards(), h.labels.filter(s => /^T-\d+$/.test(s)));
  assert.deepEqual(h.cards(), ["T-3", "T-12"]);
  await h.click("view-list");
  assert.equal(h.commands.length, 2, "changing modes and filters does not poll");
  h.part = panel;
  await h.render();
  await h.click("done");
  await h.open("board", "/other");
  assert.deepEqual(h.cards(), cards);
  await h.open("board");
  assert.deepEqual(h.rows(), ["T-3", "T-12"]);
  assert.ok(h.labels.includes("✓ Show done") && h.labels.includes("Filters · 3"));
  await h.click("view-board");
  await h.open("board");
  assert.deepEqual(h.cards(), ["T-3", "T-12"]);
});

test("the Board toolbar keeps New ticket on its first line in a 1280 px window", async () => {
  const h = await idleBoard();
  // The panel is 1003 px wide there with the sidebar open, 1163 px in a 1440 px window.
  const at = async (width, watch, limit) => {
    h.part.watch = { enabled: true, pending: 0, last_woken: h.now / 1000 - 300, ...watch };
    h.part.limit = limit;
    await h.resize({ width, height: 700 }, "panel");
    h.draw();
    const count = h.elements.get("director-tickets-open");
    return { shown: h.elements.has("director-tickets-watch"), layout: h.elements.has("director-tickets-width"), count };
  };
  let bar = await at(1003);
  assert.ok(!bar.shown && bar.layout);
  assert.match(bar.count.tooltip, /tickets\.json\n0 pending events · lead woken 5 min ago\nSettings → Tech lead → Wake on events$/);
  const calm = bar.count.color;
  bar = await at(1003, { pending: 2 });
  assert.ok(!bar.shown && bar.count.color !== calm, "waiting events still show");
  assert.ok((await at(1003, { error: true })).shown, "a short status fits");
  assert.ok(!(await at(1163, {}, 4)).shown, "the dev slots take their place too");
  bar = await at(1163);
  assert.ok(bar.shown && bar.count.color === calm);
  assert.doesNotMatch(bar.count.tooltip, /pending/);
  await h.click("view-list");
  bar = await at(1003);
  assert.ok(bar.shown && !bar.layout, "Board layout belongs to the Board view");
  assert.ok(!(await at(820)).shown);
});

test("the time of the last good read is written like the other dates", async () => {
  const h = host();
  h.now = new Date(2026, 11, 4, 9, 5, 7).getTime();
  await h.open("board");
  h.items = null;
  h.part.refresh(h.cx);
  await h.render();
  assert.match(h.part.error, /^Cannot read tickets\.json: .* · Last sync Dec 4, 09:05$/);
});

test("Board width Auto fits columns and the list to the space left by the drawer and is remembered per project", async () => {
  const h = host();
  await h.open("board");
  const header = h.labels.slice(0, 10);
  assert.deepEqual(header.slice(-6), ["Board layout", "Default", "Auto", "Filters · 0", "Show done", "New ticket"]);
  assert.ok(h.styles.some(([s, color]) => s === "Board layout" && color === "dim"));
  assert.ok(h.tips.includes("Fixed-width columns") && h.tips.includes("Fit columns to the window"));
  assert.equal(h.elements.get("director-tickets-header").children.at(-1), h.elements.get("director-tickets-new"));
  assert.ok(h.elements.get("director-tickets-header").children.includes(h.elements.get("director-tickets-width")));
  await h.resize({ width: 2400 });
  const columns = () => h.elements.get("director-tickets-board").children.map(g => [g.width, g.flex, g.minWidth]);
  assert.deepEqual(columns(), Array(5).fill([undefined, "flex_1", 0]));
  await h.click("width-auto");
  assert.equal(h.commands.length, 1);
  assert.ok(!("boardWidth" in JSON.parse(h.storage.get(h.part.viewKey) || "{}")));
  await h.click("width-default");
  assert.deepEqual(columns(), Array(5).fill([300, "flex_none", undefined]));
  await h.click("width-auto");
  assert.equal(JSON.parse(h.storage.get(h.part.viewKey)).boardWidth, "auto");
  assert.deepEqual(columns(), Array(5).fill([undefined, "flex_1", 0]));
  assert.ok(!h.scroll.some(([, method]) => method === "overflow_x_scrollbar"));
  assert.equal(h.elements.get("director-tickets-board").overflowX, "overflow_hidden");
  await h.click("new");
  assert.equal(h.elements.get("director-tickets-drawer").width, 420);
  assert.deepEqual(columns(), Array(5).fill([undefined, "flex_1", 0]));
  await h.click("cancel");
  await h.click("view-list");
  assert.equal(h.elements.get("director-tickets-board-list").maxWidth, undefined);
  await h.resize({ width: 500 });
  assert.equal(h.elements.get("director-tickets-board-list").maxWidth, undefined);
  await h.click("view-board");
  const stack = h.elements.get("director-tickets-stack").children;
  assert.ok(stack.length && stack.every(g => g.flex === "flex_none" && g.width === undefined && g.minWidth === undefined));
  await h.open("board", "/other");
  await h.click("width-default");
  assert.equal(JSON.parse(h.storage.get(h.part.viewKey)).widthVersion, 1);
  await h.open("board", "/other");
  assert.equal(h.part.view.boardWidth, "default");
  await h.click("view-list");
  assert.equal(h.elements.get("director-tickets-board-list").maxWidth, 1060);
  await h.open("board");
  await h.resize({ width: 2400 });
  assert.deepEqual(columns(), Array(5).fill([undefined, "flex_1", 0]));
});

// A small flex solver for one row: fixed children keep their width (within min and max), flex_1 children
// share what is left from their basis and never go below their minimum, which is their content width
// (taken as a 300 px card) unless min_w is set. A horizontal scroller does not constrain its content.
const CONTENT_WIDTH = 300;
function rowWidths(row, width) {
  const percent = (value) => typeof value === "string" ? width * parseFloat(value) / 100 : value;
  const fixed = row.children.map(child => child.flex === "flex_none"
    ? Math.max(child.minWidth ?? 0, Math.min(child.width, percent(child.maxWidth) ?? Infinity)) : null);
  const grow = row.children.filter((_, i) => fixed[i] == null);
  const floor = child => child.minWidth ?? CONTENT_WIDTH, basis = child => child.basis ?? floor(child);
  const free = width - fixed.reduce((sum, w) => sum + (w ?? 0), 0) - grow.reduce((sum, c) => sum + basis(c), 0);
  return row.children.map((child, i) => fixed[i] ?? Math.max(floor(child), basis(child) + free / grow.length));
}

test("Board width Auto fits 3, 5 and 7 columns in the window at 1280 and 900 px, beside the drawer too", async () => {
  const h = host();
  const STATUSES = ["backlog", "todo", "doing", "blocked", "review", "done", "canceled"];
  h.items = STATUSES.map((status, i) => ticket(i + 1, status,
    { title: "A long ticket title that cannot fit in a narrow column " + i }));
  await h.open("board");
  for (const editing of [false, true]) {
    for (const window of [1280, 900]) {
      for (const count of [3, 5, 7]) {
        h.part.setView({ columns: STATUSES.slice(0, count) }, { notify() {} });
        await h.render();
        if (editing) await h.click("new");
        const body = h.elements.get("director-tickets-panel").children.at(-1);
        const [viewport, drawer = 0] = rowWidths(body, window);
        assert.equal(viewport + drawer, window);
        await h.resize({ width: viewport });
        const where = `${count} columns at ${window} px${editing ? " with the drawer" : ""}`;
        if (viewport < 700) {
          assert.ok(h.elements.has("director-tickets-stack"), where);
          assert.ok(!h.scroll.some(([, method]) => method === "overflow_x_scrollbar"), where);
        } else {
          const board = h.elements.get("director-tickets-board");
          assert.equal(board.overflowX, "overflow_hidden", where);
          assert.equal(board.children.length, count, where);
          const widths = rowWidths(board, viewport), sum = widths.reduce((a, b) => a + b, 0);
          assert.ok(sum <= window - drawer + 1e-9, `${where}: ${sum} > ${window - drawer}`);
          assert.ok(widths.every(w => Math.abs(w - viewport / count) < 1e-9), where);
          const titles = h.part.items.filter(item => h.cards().includes(item.id));
          assert.equal(titles.length, count, where);
          for (const item of titles) {
            const title = h.elements.get(`director-tickets-card-${item.id}`).children[1];
            assert.ok(title.children.length > 0 && title.children.length <= 2, where);
            assert.ok(title.children.every(line => line.truncate && line.minWidth === 0), where);
          }
        }
        if (editing) await h.click("cancel");
      }
    }
  }
  // The same solver shows why Default overflows: fixed 300 px columns in a horizontal scroller.
  await h.click("width-default");
  await h.resize({ width: 1280 });
  const board = h.elements.get("director-tickets-board");
  assert.equal(board.overflowX, "overflow_x_scrollbar");
  assert.ok(rowWidths(board, 1280).reduce((a, b) => a + b, 0) > 1280);
});

test("Board List shows timing alongside progress, comments, owners and dependency warnings", async () => {
  const h = host();
  h.items = [
    ticket(1, "blocked", { ...devReport, dev_number: 2, estimate_min: 20, spent_min: 65,
      progress: 0, comments: thread, waiting_on: ["T-5"] }),
    ticket(2, "review", { assignee: "user", waiting_on: ["T-1"] }),
    ticket(3, "todo", { priority: "now", paused_at: today }),
  ];
  h.live.get("fix").number = "7";
  h.omitted = { "T-5": { title: "Discarded", status: "canceled" } };
  await h.open("board");
  await h.click("view-list");
  for (const width of [1200, 350]) {
    await h.resize({ width });
    assert.equal(h.elements.get("director-tickets-T-1-edit").direction, width >= 700 ? "row" : "column");
    for (const label of ["Task 1", "Dev 07", "Lead", "You", "Est. 20m", "0%", "💬 2", "waits T-1", "NOW", "Ⅱ"])
      assert.ok(h.labels.includes(label), label);
    assert.ok(h.styles.some(([s, color]) => s === "in doing 1h 05m" && color === "warning"));
    assert.ok(h.styles.some(([s, color]) => s === "T-5 canceled" && color === "red"));
  }
  h.live.clear();
  await h.render();
  assert.ok(h.labels.includes("Last Dev #2"));
  await h.click("filters");
  await h.click("waiting");
  assert.deepEqual(h.rows(), ["T-3"]);
});

test("Board List uses the same drawer and keeps an edit across mode switches", async () => {
  const h = host();
  await h.open("board");
  await h.click("view-list");
  for (const action of ["new", "T-2-edit"]) {
    await h.click(action);
    assert.equal(h.elements.get("director-tickets-drawer").width, 420);
    assert.ok(h.labels.includes(action === "new" ? "New ticket" : "Edit T-2"));
    assert.ok(!h.clicks.has("director-tickets-new") && !h.clicks.has("director-tickets-T-1-edit"));
    h.part.form.title.set_value("Draft");
    await h.click("view-board");
    assert.ok(h.elements.has("director-tickets-stack"));
    await h.click("view-list");
    assert.equal(h.part.form.title.value(), "Draft");
    await h.click("cancel");
    assert.ok(!h.elements.has("director-tickets-drawer") && h.clicks.has("director-tickets-T-1-edit"));
  }
});

test("Board keeps cards to the left of the New and Edit drawer and adapts to the remaining width", async () => {
  const h = host();
  await h.open("board");
  for (const action of ["new", "card-T-2"]) {
    await h.resize({ width: 1100 });
    const cards = h.cards();
    await h.click(action);
    const body = h.elements.get("director-tickets-panel").children.at(-1), drawer = h.elements.get("director-tickets-drawer");
    assert.equal(body.direction, "row");
    assert.equal(body.children[0], h.elements.get("director-tickets-viewport"));
    assert.equal(body.children[1], drawer);
    assert.equal(drawer.width, 420);
    assert.equal(drawer.children[0], h.elements.get("director-tickets-form"));
    assert.ok(h.elements.has("director-tickets-board") && h.elements.has("director-tickets-header"));
    assert.deepEqual(h.cards(), cards);
    assert.ok(!h.clicks.has("director-tickets-new") && !h.clicks.has("director-tickets-card-T-1"));
    h.part.form.title.set_value("Draft");
    await h.resize({ width: 680 });
    assert.ok(h.elements.has("director-tickets-stack"));
    assert.deepEqual(h.cards(), cards);
    assert.equal(h.part.form.title.value(), "Draft");
    await h.click("cancel");
    assert.ok(!h.elements.has("director-tickets-drawer") && h.clicks.has("director-tickets-card-T-1"));
  }
});

test("Show done controls both closed columns and simultaneous views preserve each other's settings", async () => {
  const h = host();
  h.items = [ticket(1, "done"), ticket(2, "canceled"), ticket(3, "todo")];
  await h.open("panel");
  const panel = h.part;
  await h.open("board");
  const board = h.part;
  await h.click("done");
  assert.deepEqual(h.cards(), ["T-3", "T-1", "T-2"]);
  assert.ok(h.labels.includes("✓ Show done") && h.labels.includes("Filters · 2"));
  await h.click("filters");
  await h.click("columns-canceled");
  h.part = panel;
  await h.render();
  assert.ok(!h.labels.includes("T-1"));
  await h.click("done");
  await h.open("board");
  assert.deepEqual(h.cards(), ["T-3", "T-1"]);
  h.part = board;
  await h.render();
  await h.click("done");
  assert.deepEqual(h.cards(), ["T-3"]);
  assert.ok(h.labels.includes("Filters · 0"));
  await h.open("panel");
  assert.ok(h.labels.includes("T-1") && h.labels.includes("T-2"));
  await h.open("panel", "/other");
  assert.ok(!h.labels.includes("T-1") && !h.labels.includes("T-2"));
});

test("filters survive reload per project without changing the open count or list actions", async () => {
  const h = host();
  await h.open("board");
  for (const key of ["filters", "columns-backlog", "columns-done", "owners-lead", "now", "paused"]) await h.click(key);
  await h.open("board", "/other");
  assert.ok(h.labels.includes("Filters · 0") && h.cards().includes("T-1"));
  await h.open("board");
  assert.deepEqual(h.cards(), ["T-12"]);
  assert.ok(h.labels.includes("6 open"));
  assert.ok(h.labels.includes("Filters · 5"));
  await h.click("filters");
  await h.click("paused");
  assert.deepEqual(h.cards(), ["T-3", "T-12"]);
  await h.click("now");
  assert.deepEqual(h.cards(), ["T-3", "T-12"]);
  await h.click("owners-lead");
  assert.deepEqual(h.cards(), ["T-3", "T-10", "T-2", "T-11", "T-12", "T-4"]);
  await h.open("panel");
  await h.click("done");
  await h.open();
  assert.ok(h.clicks.has("director-tickets-T-1-edit"));
  assert.ok(h.clicks.has("director-tickets-T-4-edit"));
  h.storage.set(h.part.viewKey, "{");
  await h.open();
  assert.ok(!h.labels.includes("T-4"));
});

test("the status menu responds to arrows and Enter without submitting the ticket", async () => {
  const h = host();
  await h.open();
  await h.click("new");
  await h.click("status-trigger");
  await h.statusKey("up");
  assert.equal(h.jumps.at(-1), 6);
  assert.equal(h.elements.get("director-tickets-status-options").track_scroll, h.part.form.statusScroll);
  await h.statusKey("down");
  assert.equal(h.jumps.at(-1), 0);
  await h.statusKey("down");
  assert.equal(h.part.form.status, "backlog");
  await h.statusKey("enter");
  assert.equal(h.part.form.status, "todo");
  assert.ok(!h.clicks.has("director-tickets-form-review"));
  await h.click("status-trigger");
  await h.statusKey("up");
  await h.statusKey("enter");
  assert.equal(h.part.form.status, "backlog");
  assert.equal(h.commands.length, 1);
});

test("Board and List move only backlog tickets to todo without opening the drawer", async () => {
  for (const view of ["board", "list"]) {
    const h = host();
    h.items = [...tickets, ticket(5, "backlog", { assignee: "dev", waiting_on: ["T-2"] })];
    await h.open("board");
    await h.click("view-" + view);
    await h.click("done");
    for (const width of [400, 1200]) {
      await h.resize({ width });
      assert.deepEqual([...h.elements.keys()].filter(k => /^director-tickets-T-\d+-todo$/.test(k)), ["director-tickets-T-5-todo", "director-tickets-T-1-todo"]);
      assert.equal(h.tips.filter(t => t === "Move to todo").length, 2);
    }
    await h.click("new");
    assert.ok(!h.clicks.has("director-tickets-T-5-todo"));
    await h.click("cancel");
    let stopped = false;
    h.cx.stop_propagation = () => { stopped = true; };
    h.items = h.items.map(t => t.id === "T-5" ? { ...t, status: "todo" } : t);
    h.clicks.get("director-tickets-T-5-todo")({}, h.cx);
    assert.ok(stopped);
    h.draw();
    assert.ok(!h.elements.has("director-tickets-drawer") && !h.clicks.has("director-tickets-T-5-todo"));
    await h.render();
    assert.deepEqual(h.commands[1], ["python3", "/app/mods/director/bin/director-ticket", "set", "T-5",
      "--root", "/repo", "--by", "user", "--json", "--if-status", "backlog", "--status=todo",
      "--queue", "/app/data/director/ticket-queue.json"]);
    assert.deepEqual(h.commands.map(cmd => cmd[2]), ["board", "set", "board"]);
    assert.ok(!h.elements.has("director-tickets-drawer") && !h.elements.has("director-tickets-T-5-todo"));
    assert.ok(h.clicks.has("director-tickets-T-1-todo"));
  }
});

test("Move to todo leaves a ticket that already left the backlog alone and says so", async () => {
  const h = host();
  h.items = [ticket(5, "backlog", { assignee: "dev" })];
  await h.open("board");
  h.items = [ticket(5, "doing", { assignee: "dev" })];
  h.refusal = "T-5 no longer matches the requested conditions";
  await h.click("T-5-todo");
  const set = h.commands.find(c => c[2] === "set");
  assert.equal(set[set.indexOf("--if-status") + 1], "backlog");
  assert.ok(h.labels.includes("T-5 already left the backlog. Nothing was changed."));
  assert.ok(!h.labels.includes(h.refusal));
  assert.equal(h.part.byId.get("T-5").status, "doing");
  assert.equal(h.commands.filter(c => c[2] === "set").length, 1);
});

test("a failed move shows the error and keeps the backlog shortcut available", async () => {
  const h = host();
  await h.open("board");
  h.saveError = "Cannot save tickets";
  await h.click("T-1-todo");
  assert.ok(h.labels.includes(h.saveError));
  assert.ok(h.clicks.has("director-tickets-T-1-todo") && !h.elements.has("director-tickets-drawer"));
});

test("a card opens the existing editor, offers backlog and saves a status-only change through the CLI", async () => {
  const h = host();
  await h.open("board");
  await h.click("card-T-2");
  assert.ok(h.labels.includes("Edit T-2"));
  assert.ok(!h.clicks.has("director-tickets-form-backlog"));
  await h.click("status-trigger");
  assert.ok(h.clicks.has("director-tickets-form-backlog"));
  await h.click("form-doing");
  await h.click("save");
  h.items = tickets.map(t => t.id === "T-2" ? { ...t, status: "doing" } : t);
  h.part.refresh(h.cx);
  await h.render();
  assert.deepEqual(h.commands[1], ["python3", "/app/mods/director/bin/director-ticket", "set", "T-2",
    "--root", "/repo", "--by", "user", "--json", "--if-revision", "opaque-1", "--status=doing",
    "--queue", "/app/data/director/ticket-queue.json"]);
  assert.equal(h.commands[2][2], "board");
  assert.deepEqual(h.cards(), ["T-1", "T-3", "T-10", "T-11", "T-2", "T-12"]);
});

test("the editor keeps the draft and reports a CLI that does not support backlog yet", async () => {
  const h = host();
  await h.open("board");
  await h.click("card-T-2");
  await h.status("backlog");
  h.saveError = "Unsupported status";
  await h.click("save");
  assert.ok(h.commands[1].includes("--status=backlog"));
  assert.ok(h.labels.includes(h.saveError));
  assert.equal(h.part.form.status, "backlog");
  await h.click("cancel");
  assert.ok(h.cards().includes("T-2"));
});

test("an empty filter selection offers a way back after reload", async () => {
  const h = host();
  await h.open("board");
  await h.click("filters");
  for (const owner of ["lead", "dev", "user"]) await h.click("owners-" + owner);
  await h.open("board");
  assert.ok(h.labels.includes("Select an assignee to show tickets."));
  assert.ok(!h.labels.includes("To do"));
  await h.click("filters");
  for (const status of ["todo", "backlog", "doing", "blocked", "review"]) await h.click("columns-" + status);
  await h.open("board");
  assert.ok(h.labels.includes("Select a status to show tickets."));
  await h.click("filters");
  await h.click("columns-backlog");
  await h.click("owners-user");
  assert.deepEqual(h.cards(), ["T-1"]);
});

test("a pending close stays in the list while done is hidden on the board", async () => {
  const h = host();
  h.items = [ticket(1, "done", { notify_lead: "close", notify_queued: true })];
  await h.open();
  assert.ok(h.labels.includes("queued"));
  await h.open("board");
  assert.deepEqual(h.cards(), []);
  await h.click("filters");
  await h.click("columns-done");
  assert.deepEqual(h.cards(), ["T-1"]);
  assert.ok(h.labels.includes("queued"));
});

const thread = [
  { by: "lead", at: earlier, text: "Check the build" },
  { by: "dev", at: today, text: "Missing key\nSee logs" },
];

test("List keeps progress inline and timing on hover, Board shows a compact footer and reason", async () => {
  const h = host();
  h.items = [
    ticket(1, "blocked", { ...devReport, estimate_min: 20, spent_min: 65, progress: 40, progress_at: today, comments: thread }),
    ticket(2, "doing", { ...devReport, progress_by: "lead", estimate_min: 20, spent_min: 14, progress: 0 }),
    ticket(3, "review", { spent_min: 0, progress: 90, comments: thread.slice(0, 1) }),
  ];
  for (const board of [false, true]) {
    await h.open(board ? "board" : "panel");
    for (const label of ["40%", "0%"]) assert.ok(h.labels.includes(label), label);
    assert.ok(!h.labels.includes("90%") && !h.labels.includes("0m"));
    assert.ok(h.tips.includes("Reported by the dev 5 min ago"));
    assert.ok(h.tips.includes("Reported by Lead"));
    for (const [label, expected] of [["blocked", "warning"], ["review", "purple"]])
      assert.ok(board ? h.colors.includes(expected) : h.styles.some(([s, color]) => s === label && color === expected), label);
    if (board) {
      assert.ok(h.tips.includes("Time in doing (excluding pauses)"));
      for (const label of ["Est. 20m", "💬 2", "💬 1", "Missing key"])
        assert.ok(h.labels.includes(label), label);
      for (const [label, expected] of [["14m", "dim"], ["1h 05m", "warning"], ["Missing key", "warning"]])
        assert.ok(h.styles.some(([s, color]) => s === label && color === expected), label);
    } else {
      assert.ok(h.tips.some(t => t.includes("est 20m · Time in doing 1h 05m (excluding pauses) · 2 comments")));
      assert.ok(!h.labels.includes("Missing key"));
    }
    assert.equal(h.widths.includes("40%"), board);
    assert.equal(h.widths.includes("0%"), board);
    assert.equal(h.colors.includes("blue"), board);
  }
});

test("canceled tickets are closed and independently filterable on the board", async () => {
  const h = host();
  h.items = [ticket(1, "canceled", { comments: thread }), ticket(2, "blocked")];
  await h.open();
  assert.ok(h.labels.includes("1 open"));
  assert.ok(!h.labels.includes("T-1"));
  await h.click("done");
  assert.ok(h.labels.includes("T-1"));
  assert.ok(h.tips.some(t => t.includes("Missing key")));
  assert.ok(!h.clicks.has("director-tickets-T-1-pause") && !h.clicks.has("director-tickets-T-1-force"));
  await h.open("board");
  assert.deepEqual(h.cards(), ["T-2"]);
  await h.click("filters");
  await h.click("columns-canceled");
  await h.click("columns-blocked");
  await h.open("board");
  assert.deepEqual(h.cards(), ["T-1"]);
  assert.ok(h.labels.includes("Missing key"));
  await h.open("panel");
  await h.click("T-1-edit");
  assert.ok(!h.labels.includes("Pause") && !h.labels.includes("Force now"));
  await h.status("todo");
  await h.click("save");
  assert.ok(h.commands.at(-2).includes("--status=todo"));
});

test("List and Board show waits, including canceled dependencies beyond the closed ticket limit", async () => {
  const h = host();
  h.items = [
    ticket(1, "doing"), ticket(2, "done"),
    ticket(3, "todo", { depends_on: ["T-1"], waiting_on: ["T-1"] }),
    ticket(4, "todo", { depends_on: ["T-1", "T-2", "T-5"], waiting_on: ["T-1", "T-5"], priority: "now" }),
    ticket(6, "todo", { depends_on: ["T-2"], waiting_on: [] }),
  ];
  h.omitted = { "T-5": { title: "Discarded", status: "canceled" } };
  for (const board of [false, true]) {
    await h.open(board ? "board" : "panel");
    assert.ok(h.styles.some(([label, color]) => label === "waits T-1" && color === "dim"));
    assert.ok(h.styles.some(([label, color]) => label === "T-5 canceled" && color === "red"));
    assert.ok(h.tips.includes("Remove the dependency or reopen T-5"));
    assert.ok(!h.labels.includes("waits T-2"));
  }
  await h.click("filters");
  assert.ok(h.labels.includes("Hide waiting"));
  await h.click("waiting");
  assert.deepEqual(h.cards(), ["T-6", "T-1"]);
  await h.open("board");
  assert.deepEqual(h.cards(), ["T-6", "T-1"]);
  await h.open("panel");
  assert.ok(h.labels.includes("waits T-1"));
});

test("Depends on sends edits to the CLI, keeps invalid drafts and clears with none", async () => {
  const h = host();
  h.items = [ticket(1, "todo"), ticket(2, "todo", { depends_on: ["T-1"], waiting_on: ["T-1"] })];
  await h.open();
  await h.click("new");
  assert.ok(h.labels.includes("Depends on"));
  h.part.form.title.set_value("Ship");
  h.part.form.dependsOn.set_value("T-1,T-2");
  await h.click("save");
  assert.equal(h.commands.at(-2)[2], "add");
  assert.ok(h.commands.at(-2).includes("--depends-on=T-1,T-2"));
  await h.click("T-2-edit");
  const form = h.part.form;
  assert.equal(form.dependsOn.value(), "T-1");
  form.dependsOn.set_value("T-2");
  h.saveError = "director-ticket: T-2 cannot depend on itself";
  await h.click("save");
  assert.ok(h.commands.at(-2).includes("--depends-on=T-2"));
  assert.ok(h.labels.includes("T-2 cannot depend on itself"));
  assert.equal(h.part.form.dependsOn.value(), "T-2");
  h.saveError = null;
  form.dependsOn.set_value("");
  await h.click("save");
  assert.ok(h.commands.at(-2).includes("--depends-on=none"));
  assert.equal(h.part.form, null);
});

test("estimate is optional, uses integer minutes on add and clears explicitly on set", async () => {
  const h = host();
  h.items = [ticket(1, "todo", { estimate_min: 20 })];
  await h.open();
  await h.click("new");
  assert.ok(h.labels.includes("Estimate (min)"));
  h.part.form.title.set_value("New job");
  for (const value of ["0", "-2", "1.5", "1e2"]) {
    h.part.form.estimate.set_value(value);
    await h.click("save");
    assert.equal(h.commands.length, 1);
    assert.match(h.part.saveError, /whole minutes/);
  }
  h.part.form.estimate.set_value("65");
  await h.click("save");
  const add = h.commands.at(-2);
  assert.equal(add[2], "add");
  assert.equal(add[add.indexOf("--estimate") + 1], "65");
  assert.deepEqual(add.slice(-2), ["--", "New job"]);
  await h.click("T-1-edit");
  assert.equal(h.part.form.estimate.value(), "20");
  h.part.form.estimate.set_value("");
  await h.click("save");
  assert.deepEqual(h.commands.at(-2).slice(-4), ["--estimate", "none", "--queue", "/app/data/director/ticket-queue.json"]);
});

test("a required reason gates both Save and Enter and goes with the status in one queued edit", async () => {
  for (const status of ["blocked", "canceled"]) {
    const h = host();
    h.items = [ticket(1, "doing", { comments: thread })];
    await h.open();
    await h.click("T-1-edit");
    await h.status(status);
    assert.ok(!h.clicks.has("director-tickets-save"));
    assert.ok(h.tips.some(tip => tip.includes("comment") && tip.includes(status)));
    h.part.form.comment.set_value(" \n ");
    h.part.form.title.submit();
    await h.render();
    assert.equal(h.commands.length, 1);
    assert.ok(!h.clicks.has("director-tickets-save"));
    h.part.form.comment.set_value(" --reason\nmore ");
    h.part.form.estimate.set_value("12");
    await h.render();
    await h.click("save");
    assert.deepEqual(h.commands[1].slice(2), ["set", "T-1", "--root", "/repo", "--by", "user", "--json",
      "--if-revision", "opaque-1", "--estimate", "12", "--comment=--reason\nmore", "--status=" + status,
      "--queue", "/app/data/director/ticket-queue.json"]);
    assert.equal(h.commands.length, 3);
    assert.equal(h.part.form, null);
  }
});

test("posting a standalone comment refreshes the thread and preserves other edits, including on retry", async () => {
  const h = host();
  const original = ticket(1, "blocked", { comments: thread });
  h.items = [original];
  await h.open();
  await h.click("T-1-edit");
  assert.ok(h.scroll.some(([id, method]) => id === "director-tickets-thread-T-1" && method === "overflow_y_scrollbar"));
  assert.ok(h.labels.includes("5 min ago"));
  assert.ok(!h.clicks.has("director-tickets-post"));
  const form = h.part.form;
  form.title.set_value("Local edit");
  form.comment.set_value("  --hello\nworld  ");
  await h.render();
  h.saveError = "Try again";
  await h.click("post");
  assert.ok(h.labels.includes(h.saveError));
  assert.equal(form.comment.value().trim(), "--hello\nworld");
  h.saveError = null;
  h.items = [{ ...original, comments: [...thread, { by: "user", at: today, text: "--hello\nworld" }] }];
  await h.click("post");
  assert.deepEqual(h.commands.at(-2).slice(2), ["comment", "T-1", "--root", "/repo", "--by", "user", "--json",
    "--queue", "/app/data/director/ticket-queue.json", "--", "--hello\nworld"]);
  assert.equal(h.part.form, form);
  assert.equal(form.comment.value(), "");
  assert.equal(form.title.value(), "Local edit");
  const start = h.labels.indexOf("Check the build") - 2;
  assert.deepEqual(h.labels.slice(start, start + 9), ["Lead", "1 d ago", "Check the build",
    "Dev", "5 min ago", "Missing key\nSee logs", "You", "5 min ago", "--hello\nworld"]);
  await h.click("save");
  assert.deepEqual(h.commands.at(-2).slice(-3), ["--title=Local edit", "--queue", "/app/data/director/ticket-queue.json"]);
});

test("List only offers row clicks, Show done and New, and only flags undelivered Lead and Dev tickets", async () => {
  const h = host();
  h.items = ["lead", "dev", "user"].map((assignee, i) => ticket(i + 1, "todo", {
    assignee, notify_lead: "new", notify_queued: false, estimate_min: 60, spent_min: 0,
  }));
  await h.open();
  assert.ok(h.labels.includes("Show done"));
  assert.deepEqual([...h.clicks.keys()].filter(k => k.startsWith("director-tickets-T-")),
    ["director-tickets-T-3-edit", "director-tickets-T-2-edit", "director-tickets-T-1-edit"]);
  for (const board of [false, true]) {
    if (board) await h.open("board");
    assert.equal(h.labels.filter(s => s === "not sent").length, 2);
    assert.ok(h.labels.includes(board ? "Est. 1h" : "est 1h") && !h.labels.includes("0m"));
    assert.ok(h.tips.includes("Owner: You\nNow: unknown"));
    assert.equal(h.labels.includes("You"), board);
  }
});

test("empty List and Board agree when all tickets are closed or none exist", async () => {
  for (const items of [[], [ticket(1, "done"), ticket(2, "canceled")]]) {
    const h = host();
    h.items = items;
    await h.open();
    const hint = h.labels.find(s => s.startsWith(items.length ? "No open tickets" : "No tickets yet"));
    assert.ok(hint);
    await h.open("board");
    assert.ok(h.labels.includes(hint));
    assert.ok(!h.labels.includes("No tickets match these filters."));
  }
});

const worker = { name: "dr-fix", state: "live", status: "working", address: "t2",
  labels: { "director.role": "dev", "director.project": "/repo", "director.task": "Fix login",
    "director.slug": "fix", "director.instance": "first" } };

test("Save and Enter both require explicit confirmation to close a live dev's ticket", async () => {
  for (const status of ["done", "canceled"]) {
    const h = host();
    h.items = [ticket(1, "doing", { dev: "fix", assignee: "dev" })];
    await h.open();
    await h.click("T-1-edit");
    await h.status(status);
    h.terminals.push(worker);
    const form = h.part.form;
    form.comment.set_value("Finished");
    form.title.submit();
    await h.render();
    assert.ok(h.labels.includes("Close T-1? Its dev keeps running"));
    await h.click("keep");
    assert.equal(form.status, "doing");
    assert.equal(form.comment.value(), "Finished");
    await h.status(status);
    await h.click("save");
    form.title.submit();
    await h.render();
    assert.equal(h.commands.length, 1);
    await h.click("confirm");
    assert.ok(h.commands[1].includes("--status=" + status));
    assert.ok(h.commands[1].includes("--comment=Finished"));
    assert.equal(h.commands.length, 3);
    assert.equal(h.part.form, null);
  }
});

test("a same-named dev in another project does not trigger a close prompt", async () => {
  const h = host();
  h.items = [ticket(1, "doing", { dev: "fix", assignee: "dev" })];
  h.terminals.push({ ...worker, labels: { ...worker.labels, "director.project": "/other" } });
  await h.open();
  await h.click("T-1-edit");
  await h.status("done");
  await h.click("save");
  assert.ok(h.commands[1].includes("--status=done"));
});

test("editor stages assignment and pause until Save and preserves the comment through enqueue", async () => {
  const h = host();
  h.items = [ticket(1, "doing", { dev: "fix", assignee: "dev" })];
  h.terminals.push(worker);
  await h.open();
  await h.click("T-1-edit");
  assert.equal(h.part.form.assignee, "dev");
  await h.click("form-user");
  await h.click("T-1-pause");
  h.part.form.comment.set_value("Need a decision");
  await h.render();
  assert.equal(h.commands.length, 1);
  await h.click("save");
  const [, set, interrupt, enqueue] = h.commands;
  assert.ok(set.includes("--assignee=user"));
  assert.ok(set.includes("--comment=Need a decision"));
  assert.deepEqual(set.slice(-2), ["--paused", "yes"]);
  assert.deepEqual(interrupt, ["hc", "interrupt", "t2"]);
  assert.equal(enqueue[2], "enqueue");
  assert.ok(enqueue.includes("--comment=Need a decision"));
  assert.ok(enqueue.includes("interrupted"));
});

test("a failed interrupt reports the committed pause without offering to resend its comment", async () => {
  const h = host();
  h.items = [ticket(1, "doing", { dev: "fix", assignee: "dev" })];
  h.terminals.push(worker);
  h.interruptError = true;
  await h.open();
  await h.click("T-1-edit");
  h.part.form.comment.set_value("Hold");
  await h.click("T-1-pause");
  await h.click("save");
  assert.ok(h.labels.some(label => label.includes("paused, but its dev could not be interrupted")));
  assert.ok(!h.clicks.has("director-tickets-save"));
  assert.equal(h.part.form, null);
  assert.ok(h.commands[3].includes("failed"));
});

test("editor offers Resume for paused tickets, hides Force now on NOW, and can force backlog", async () => {
  const h = host();
  await h.open();
  await h.click("T-3-edit");
  assert.ok(h.labels.includes("Resume") && !h.labels.includes("Force now"));
  await h.click("T-3-pause");
  await h.click("save");
  assert.ok(h.commands[1].includes("no"));
  await h.click("T-1-edit");
  assert.ok(!h.labels.includes("Pause"));
  await h.click("T-1-force");
  await h.click("save");
  assert.deepEqual(h.commands.at(-2).slice(-4), ["--priority", "now", "--queue", "/app/data/director/ticket-queue.json"]);
});

test("add without a status leaves the default to the CLI", () => {
  const args = saveArgs("/repo", null, { title: "Ship", assignee: "dev" }, "/queue");
  assert.ok(!args.some(arg => arg.startsWith("--status")));
});

test("Board and List add to backlog by default and allow an explicit todo", async () => {
  for (const view of ["board", "list"]) {
    const h = host();
    await h.open("board");
    await h.click("view-" + view);
    for (const status of ["backlog", "todo"]) {
      await h.click("new");
      assert.equal(h.part.form.status, "backlog");
      h.part.form.title.set_value("Ship");
      if (status === "todo") await h.status(status);
      await h.render();
      await h.click("save");
      assert.ok(h.commands.at(-2).includes("--status=" + status));
    }
  }
});

test("New defaults to Dev and backlog, has dim hints and uses Detail for required reasons only", async () => {
  for (const status of ["backlog", "todo", "blocked", "canceled"]) {
    const h = host();
    await h.open();
    await h.click("new");
    const form = h.part.form;
    assert.equal(form.assignee, "dev");
    assert.equal(form.status, "backlog");
    assert.ok(!h.fields.has("Comment") && !h.labels.includes("Comment"));
    for (const hint of ["Title (required)", "Detail", "Optional", "e.g. T-4, T-7"])
      assert.equal(h.fields.get(hint), "dim");
    form.title.set_value("Ship");
    await h.click("form-user");
    assert.equal(h.fields.get("Title (required)"), "fg");
    if (status !== "backlog") await h.status(status);
    const reason = ["blocked", "canceled"].includes(status);
    assert.equal(h.clicks.has("director-tickets-save"), !reason);
    if (reason) {
      form.title.submit();
      await h.render();
      assert.equal(h.commands.length, 1);
    }
    form.detail.set_value("Waiting for signoff");
    await h.render();
    await h.click("save");
    const add = h.commands[1];
    assert.equal(add[2], "add");
    assert.ok(add.includes("--status=" + status));
    assert.equal(add[add.indexOf("--assignee") + 1], "user");
    assert.ok(add.includes("--detail=Waiting for signoff"));
    assert.equal(add.includes("--comment=Waiting for signoff"), reason);
  }
});

test("dependency summaries follow the draft including omitted tickets, without extra reads", async () => {
  const h = host();
  h.items = [ticket(1, "blocked"), ticket(2, "todo", { depends_on: ["T-1", "T-5"] })];
  h.omitted = { "T-5": { title: "Discarded", status: "canceled" } };
  await h.open();
  await h.click("T-2-edit");
  for (const label of ["T-1 Task 1", "· blocked", "T-5 Discarded", "· canceled"])
    assert.ok(h.labels.includes(label), label);
  assert.equal(h.fields.get("e.g. T-4, T-7"), "fg");
  h.part.form.dependsOn.set_value("T-3");
  await h.render();
  assert.ok(h.labels.includes("· unknown") && !h.labels.includes("T-1 Task 1"));
  assert.equal(h.commands.length, 1);
});

test("thread counts comments and offers a jump to the beginning only on overflow", async () => {
  const h = host();
  h.items = [ticket(1, "blocked", { comments: thread })];
  await h.open();
  await h.click("T-1-edit");
  assert.ok(h.labels.includes("2 comments"));
  await h.resize({ height: 190 }, "thread-T-1");
  await h.resize({ height: 320 }, "comments-T-1");
  await h.click("earlier");
  assert.deepEqual(h.jumps, [0]);
  await h.resize({ height: 400 }, "thread-T-1");
  assert.ok(!h.clicks.has("director-tickets-earlier"));
});

const decision = { id: "D-1", question: "Which format?", kind: "user_choice", status: "open", revision: 3,
  options: [{ label: "CSV", cost: "Plain text" }, { label: "XLSX", cost: "Two days" }],
  recommended: "CSV", why: "Already supported", linked_tickets: ["T-4"], wait: true };

test("a question names its ticket once, keeps its own ID quiet and the dialog title tracks letters inside words", async () => {
  const h = host();
  h.items = [ticket(4, "doing", { decisions: [decision, { ...decision, id: "D-2", kind: "external_wait" }] })];
  await h.open("board");
  await h.decisions();
  await h.resize({ width: 320 });
  const texts = id => descendants(h.elements.get("director-tickets-decision-" + id)).filter(node => node.text);
  assert.deepEqual(texts("D-1").filter(node => node.text.includes("T-4")).map(node => node.text), ["T-4 Task 4 (Doing)"]);
  assert.equal(texts("D-1").find(node => node.text === "D-1").color, "dim");
  assert.ok(!texts("D-1").some(node => node.text === "External wait") && texts("D-2").some(node => node.text === "External wait"));
  assert.ok(h.elements.get("director-tickets-decision-D-1").children[0].flexWrap);
  await h.click("D-1-make");
  const label = descendants(h.elements.get("director-tickets-answer")).find(node => node.accessibility_label === "Your decision / T-4");
  assert.equal(label.children.map(word => word.children.map(letter => letter.text).join("")).join(" "), "YOUR DECISION / T-4");
  assert.ok(label.children.every(word => word.gap === 1));
});

test("Decisions bounds long text and grows answer buttons without changing the saved option", async () => {
  const h = host();
  const label = "/src/" + "LongFileName".repeat(30) + ".ts";
  const cost = "Rebase onto main and resolve the conflict. ".repeat(6);
  const open = { ...decision, question: "Keep " + label, options: [{ label, cost }], recommended: label, why: cost };
  const lead = { ...open, id: "D-2", status: "decided_by_lead", answer: label, answered_at: today };
  h.items = [ticket(4, "doing", { title: label, decisions: [open, lead] })];
  await h.open("board");
  await h.decisions();
  await h.resize({ width: 320 });
  await h.click("D-2-details");
  for (const id of ["D-1", "D-2"]) {
    const texts = descendants(h.elements.get("director-tickets-decision-" + id)).filter(n => n.text?.includes(label) || n.text === cost);
    assert.equal(texts.length, id === "D-1" ? 3 : 5); // Linked ticket, question, recommendation/choice, option, cost.
    for (const node of texts) {
      assert.equal(node.minWidth, 0);
      assert.equal(node.maxWidth, "100%");
      assert.ok(node.wrap && !node.truncate);
    }
  }
  await h.click("D-1-make");
  const button = h.elements.get("director-tickets-D-1-option-0");
  assert.ok(descendants(button).some(node => node.text === label && node.wrap));
  assert.ok(descendants(button).some(node => node.text === cost && node.wrap));
  assert.equal(button.maxWidth, "100%");
  assert.ok(button.autoHeight);
  await h.click("D-1-option-0");
  assert.equal(h.commands.filter(c => c[2] === "decide").length, 0);
  await h.click("answer-send");
  assert.ok(h.commands.find(c => c[2] === "decide").includes("--option=" + label));
});

test("decision dialogs keep actions outside the scrolling options and follow focus across resizes", async () => {
  const h = host(), path = "https://example.test/" + "x".repeat(300);
  const options = Array.from({ length: 4 }, (_, i) => ({ label: i + path, cost: "Extra work ".repeat(40) }));
  const d = { ...decision, question: "Keep " + path, options, recommended: options[0].label, why: path };
  h.items = [ticket(4, "doing", { decisions: [d] })];
  await h.open("board");
  await h.decisions();
  await h.click("D-1-make");
  const get = id => h.elements.get("director-tickets-" + id);
  const dialog = get("answer");
  assert.equal(dialog.h, undefined);
  assert.equal(dialog.max_h, "100%");
  assert.ok(dialog.width > 512);
  const { scroll } = h.part.decisionDraft;
  for (const [width, height] of [[1100, 900], [680, 210], [280, 600]]) {
    await h.resize({ width, height }, "panel");
    const [head, body, actions] = get("answer").children;
    assert.equal(body, get("answer-body"));
    assert.equal(body.min_h, 0);
    assert.equal(body.track_scroll, scroll);
    assert.ok(h.scroll.some(([id]) => id === "director-tickets-answer-body"));
    assert.ok(!h.scroll.some(([id]) => id === "director-tickets-answer"));
    assert.ok(head.flex === "flex_none" && head.children.includes(get("answer-close")));
    assert.equal(actions.flex, "flex_none");
    assert.deepEqual(actions.children, [get("decision-cancel"), get("answer-send")]);
    assert.equal(body.children[0].text, d.question);
    assert.ok(body.children.every(child => child.flex === "flex_none"));
    for (let i = 0; i < options.length; i++) {
      const radio = get("D-1-option-" + i);
      assert.equal(body.children[i + 1], radio);
      assert.ok(radio.autoHeight && radio.children.every(child => child.flex === "flex_none"));
    }
  }
  assert.ok(get("answer").p < dialog.p);
  h.keys.get("director-tickets-D-1-option-0")({ key: "up" }, h.cx);
  assert.equal(h.part.decisionDraft.selected, options[3].label);
  assert.equal(h.jumps.at(-1), 4);
  get("D-1-option-1").keyUp({ key: "tab" }, h.cx);
  assert.equal(h.jumps.at(-1), 2);
  await h.resize({ width: 165, height: 95 }, "panel");
  assert.ok(get("answer-body").children.includes(get("D-1-option-3")));
  assert.ok(get("answer-body").children.at(-1).children.includes(get("answer-send")));
  await h.click("answer-close");
  await h.click("new-decision");
  await h.resize({ width: 280, height: 300 }, "panel");
  await h.click("add-option");
  assert.ok(get("answer").children.at(-1).children.includes(get("create-decision")));
  assert.ok(get("answer-body").children.every(row => row.flex === "flex_none"));
  await h.click("decision-cancel");
});

test("another card's Later, Drop or Revert never removes the open question's actions", async () => {
  for (const action of ["later", "drop", "revert"]) {
    const h = host();
    const other = { ...decision, id: "D-2", status: action === "revert" ? "decided_by_lead" : "open" };
    h.items = [ticket(4, "doing", { decisions: [decision, other] })];
    await h.open("board");
    await h.decisions();
    await h.click("D-2-" + action);
    assert.ok(h.clicks.has("director-tickets-decision-cancel"));
    await h.click("D-1-make");
    assert.equal(h.part.decisionDraft.d.id, "D-1");
    assert.ok(h.clicks.has("director-tickets-D-1-option-1"));
    await h.click("decision-cancel");
    assert.ok(h.clicks.has("director-tickets-D-1-make"));
    assert.ok(!h.commands.some(c => c[2] === "decide"));
  }
});

test("returning to Decisions cannot strand an inline form or lose a typed answer", async () => {
  const h = host();
  h.items = [ticket(4, "doing", { decisions: [decision] })];
  await h.open("board");
  await h.decisions();
  await h.click("D-1-later");
  h.part.showTickets(h.cx);
  await h.render();
  assert.equal(h.part.decisionDraft, null);
  await h.decisions();
  await h.click("D-1-text");
  h.part.decisionDraft.text.set_value("My answer");
  h.part.setView({ boardView: "board" }, h.cx);
  await h.render();
  assert.equal(h.part.decisionDraft.text.value(), "My answer");
  await h.click("decision-cancel");
  assert.ok(h.clicks.has("director-tickets-D-1-make"));
});

test("a missing or changed decision leaves current questions actionable and stale writes unavailable", async () => {
  for (const status of ["missing", "open", "decided_by_lead"]) {
    const h = host();
    const other = { ...decision, id: "D-2", status: status === "missing" ? "open" : status };
    h.items = [ticket(4, "doing", { decisions: [decision, other] })];
    await h.open("board");
    await h.decisions();
    await h.click(status === "decided_by_lead" ? "D-2-revert" : "D-2-drop");
    h.items[0].decisions = status === "missing" ? [decision] : [decision, { ...other, status: "open", revision: 4 }];
    h.part.refresh(h.cx);
    await h.render();
    assert.ok(!h.clicks.has("director-tickets-D-2-confirm"));
    assert.ok(h.clicks.has("director-tickets-decision-cancel"));
    assert.ok(h.clicks.has("director-tickets-D-1-make"));
    if (status !== "missing") assert.ok(h.clicks.has("director-tickets-D-2-make"));
    await h.click("decision-cancel");
    assert.ok(!h.commands.some(c => c[2] === "decide"));
  }
});

test("Decisions bypasses filters and sends a single revision-bound answer with exact optional text", async () => {
  const h = host();
  h.items = [ticket(4, "done", { decisions: [decision] })];
  await h.open("board");
  await h.decisions();
  assert.ok(h.labels.includes("Which format?") && h.labels.includes("Make decision"));
  assert.ok(h.labels.includes("Recommended · CSV — Already supported"));
  await h.click("D-1-text");
  assert.ok(h.labels.includes("Two days"));
  h.part.decisionDraft.text.set_value("   extra  detail ");
  h.saveError = "D-1 changed";
  await h.click("D-1-option-0");
  assert.equal(h.commands.filter(c => c[2] === "decide").length, 0);
  await h.click("answer-send");
  assert.ok(h.labels.includes("D-1 changed"));
  assert.deepEqual(h.commands[1].slice(2), ["decide", "answer", "--root", "/repo", "--json", "D-1",
    "--revision", "3", "--queue", "/app/data/director/ticket-queue.json", "--text=   extra  detail ", "--option=CSV"]);
  assert.equal(h.commands.filter(c => c[2] === "decide").length, 1);
  h.items[0].decisions = [{ ...decision, revision: 4 }];
  h.saveError = null;
  await h.click("decision-cancel");
  await h.open("board");
  await h.click("D-1-make");
  await h.click("D-1-option-1");
  await h.click("answer-send");
  assert.ok(h.commands.at(-2).includes("4"));
  assert.ok(h.commands.at(-2).includes("--option=XLSX"));
});

test("Later, deferred history, dropping, closing and comments are separate from answering", async () => {
  const h = host();
  h.items = [ticket(4, "todo", { decisions: [decision], waiting_on: ["D-1"] })];
  await h.open("board");
  assert.ok(h.tips.some(x => x?.includes("Which format?")));
  await h.click("card-T-4");
  await h.status("done");
  assert.ok(h.labels.some(s => s.includes("Closing leaves") && s.includes("D-1")));
  await h.click("cancel");
  await h.decisions();
  await h.click("D-1-later");
  h.part.decisionDraft.date.set_value("2028-12-08");
  h.items[0].decisions = [{ ...decision, revision: 4, status: "deferred", defer_until: "2028-12-08" }];
  await h.click("D-1-defer");
  assert.ok(h.commands.at(-2).includes("--defer-until=2028-12-08"));
  assert.ok(h.labels.includes("Nothing needs you") && !h.labels.includes(decision.question));
  await h.click("all-decisions");
  assert.ok(h.labels.some(x => x.startsWith("Later · Dec 8")));
  await h.click("D-1-drop");
  await h.click("D-1-confirm");
  assert.equal(h.commands.at(-2)[3], "drop");
});

test("the Board shows the categories and exact user limit on a decision", async () => {
  const h = host();
  h.items = [ticket(4, "doing", { decisions: [{ ...decision, categories: ["public", "integration"],
    integration: "push", user_limit: "Wait until Friday" }] })];
  await h.open("board");
  await h.decisions();
  assert.ok(h.labels.includes("Categories · public, integration (push)"));
  assert.ok(h.labels.includes("User limit · Wait until Friday"));
});

test("the Board can ask a linked decision without the CLI terminal", async () => {
  const h = host();
  await h.open("board");
  await h.decisions();
  await h.click("new-decision");
  const draft = h.part.decisionDraft;
  draft.tickets.set_value("T-2, T-3");
  draft.question.set_value("Format?");
  draft.why.set_value("Ready");
  for (const [i, pair] of draft.options.entries()) {
    pair[0].set_value(["CSV", "JSON"][i]);
    pair[1].set_value("Free");
  }
  await h.click("kind-1");
  await h.click("recommend-1");
  await h.click("create-decision");
  const args = h.commands.at(-2);
  assert.deepEqual(args.slice(2, 4), ["decide", "add"]);
  assert.equal(args[args.indexOf("--by") + 1], "user");
  for (const flag of ["--link=T-3", "--wait", "--recommend=JSON", "external_wait", "T-2", "Format?"])
    assert.ok(args.includes(flag), flag);
  assert.equal(h.part.decisionDraft, null);
});

test("Board and panel let the user create and edit the ticket kind", async () => {
  for (const layout of ["board", "panel"]) {
    const h = host();
    await h.open(layout);
    await h.click("new");
    assert.equal(h.part.form.kind, "change");
    h.part.form.title.set_value("Diagnose");
    await h.click("kind-investigation");
    await h.click("save");
    assert.ok(h.commands.find(args => args[2] === "add").includes("--kind=investigation"));
    await h.click(layout === "board" ? "card-T-2" : "T-2-edit");
    await h.click("kind-investigation");
    await h.click("save");
    assert.ok(h.commands.find(args => args[2] === "set").includes("--kind=investigation"));
  }
});

test("investigation review opens the report and requires a separate go in the Board or panel", async () => {
  for (const layout of ["board", "panel"]) {
    const h = host();
    h.items = [ticket(1, "review", { kind: "investigation", dev: "fix" })];
    await h.open(layout);
    if (layout === "panel") {
      await h.click("T-1-edit");
      assert.ok(!h.clicks.has("director-tickets-kind-change"));
    }
    await h.click("T-1-report");
    assert.deepEqual(h.editor, { path: "/repo/.director/runs/fix/audit.md", ctx: { root: "/repo", folder: "/repo", space: "s" } });
    await h.click("T-1-implement");
    assert.ok(h.labels.includes("Implement T-1 as a change?"));
    await h.click("T-1-cancel-implement");
    assert.ok(!h.commands.some(args => args[2] === "implement"));
    await h.click("T-1-implement");
    await h.click("T-1-confirm-implement");
    assert.deepEqual(h.commands.filter(args => args[2] === "implement").map(args => args.slice(3)),
      [["T-1", "--root", "/repo", "--confirm", "snapshot", "--queue", "/app/data/director/ticket-queue.json"]]);
  }
});

test("missing report cannot trigger implementation and a paused investigation stays readable", async () => {
  const h = host();
  h.items = [ticket(1, "review", { kind: "investigation", dev: "fix" })];
  await h.open("board");
  h.saveError = "Missing report";
  await h.click("T-1-implement");
  assert.ok(h.labels.includes("Missing report"));
  assert.ok(!h.clicks.has("director-tickets-T-1-confirm-implement"));
  h.items[0].paused_at = today;
  await h.open("board");
  assert.ok(!h.clicks.has("director-tickets-T-1-implement") && h.clicks.has("director-tickets-T-1-report"));
});

test("Board names pending wake-ups and shows the age of the last delivery", () => {
  const watchLabel = load("tickets", "watchLabel");
  assert.equal(watchLabel({ enabled: true, pending: 1 }), "1 pending event");
  assert.equal(watchLabel({ enabled: false, pending: 0 }), "Wake off · 0 pending events");
  assert.equal(watchLabel({ enabled: true, pending: 2, last_woken: Date.now() / 1000 - 125 }),
    "2 pending events · lead woken 2 min ago");
});

test("CI targets save atomically with edits and GitHub failures stay linked in review and done", async () => {
  const h = host(), revision = "a".repeat(40), pr = "https://github.com/acme/shop/pull/42";
  const link = "https://github.com/acme/shop/actions/runs/312";
  const ci = { revision, pr, state: "failed", checked_at: today, failures: [
    { id: 8, name: "Unit tests", link }, { id: 9, name: "Other", link: "file:///tmp/evil" },
  ] };
  h.items = [ticket(1, "review"), ticket(2, "done", { ci })];
  await h.open("board");
  await h.click("card-T-1");
  await h.click("ci-toggle");
  h.part.form.revision.set_value(revision);
  h.part.form.pr.set_value(pr);
  h.part.form.title.set_value("Updated");
  await h.click("save");
  h.items[0] = ticket(1, "review", { ci });
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(h.commands[1].includes("--ci-revision=" + revision));
  assert.ok(h.commands[1].includes("--ci-pr=" + pr));
  assert.ok(h.commands[1].includes("--title=Updated"));
  await h.click("done");
  assert.equal(h.styles.filter(([label, color]) => label === "CI failed" && color === "red").length, 2);
  assert.ok(h.tips.some(t => t.includes("Unit tests") && t.includes(link)));
  await h.click("T-2-ci-card");
  assert.equal(h.commands.at(-1).at(-1), link);
  assert.equal(h.part.form, null);
  await h.click("card-T-1");
  assert.ok(h.labels.includes("↗ Unit tests"));
  assert.ok(!h.clicks.has("director-tickets-T-1-check-9"));
  await h.click("T-1-check-8");
  assert.equal(h.commands.at(-1).at(-1), link);
  await h.click("cancel");
  await h.open("panel");
  assert.ok(h.labels.includes("CI failed"));
});

test("lead choices have read-only options, one-click OK and a revision-bound Revert confirmation", async () => {
  const h = host();
  const choice = { ...decision, status: "decided_by_lead", answer: "CSV", answered_at: today, wait: false };
  h.items = [ticket(4, "done", { decisions: [choice] })];
  await h.open("board");
  await h.decisions();
  assert.ok(h.labels.includes("Nothing needs you") && !h.labels.includes("No questions or choices to review"));
  assert.ok(h.labels.includes("Decided by your lead") && h.labels.includes("Chosen · CSV — Already supported"));
  assert.ok(!h.labels.includes("XLSX") && !h.clicks.has("director-tickets-ack-all"));
  await h.click("D-1-details");
  assert.ok(h.labels.includes("XLSX") && h.labels.includes("Two days") && !h.clicks.has("director-tickets-D-1-option-1"));
  await h.click("D-1-details");
  assert.ok(!h.labels.includes("XLSX"));
  await h.click("D-1-revert");
  assert.ok(h.labels.includes("Confirm revert"));
  await h.click("decision-cancel");
  assert.equal(h.commands.filter(c => c[2] === "decide").length, 0);
  h.items[0].decisions = [{ ...choice, acknowledged_at: today, revision: 4 }];
  await h.click("D-1-ack");
  assert.equal(h.commands.at(-2)[3], "ack");
  assert.ok(!h.labels.includes(decision.question));
  await h.click("all-decisions");
  assert.ok(h.labels.includes("Acknowledged") && !h.clicks.has("director-tickets-D-1-ack"));
  await h.click("D-1-revert");
  h.items[0].decisions = [{ ...choice, status: "reverted", revision: 5, revert_ticket: "T-5" }];
  await h.click("D-1-confirm");
  assert.deepEqual(h.commands.at(-2).slice(2), ["decide", "revert", "--root", "/repo", "--json",
    "D-1", "--revision", "4", "--queue", "/app/data/director/ticket-queue.json"]);
  assert.ok(h.labels.includes("Reverted · Follow-up T-5") && !h.clicks.has("director-tickets-D-1-revert"));
});

const leadChoice = (n, extra = {}) => ({ ...decision, id: "D-" + n, question: "Choice " + n, status: "decided_by_lead",
  answer: "CSV", answered_at: today, wait: false, ...extra });

test("Decisions puts what needs the user first and names the owner once per section", async () => {
  const h = host();
  h.items = [ticket(4, "doing", { decisions: [leadChoice(2), { ...decision, id: "D-3", status: "answered", answer: "CSV", answered_at: today },
    leadChoice(5, { acknowledged_at: today }), decision, leadChoice(6)] })];
  await h.open("board");
  await h.decisions();
  const at = text => h.labels.indexOf(text);
  assert.ok(at("Needs you") >= 0 && at("Needs you") < at("Which format?"));
  assert.ok(at("Which format?") < at("Decided by your lead") && at("Decided by your lead") < at("Choice 2"));
  assert.ok(!h.labels.includes("Nothing needs you") && !h.labels.includes("Postponed or closed") && !h.labels.includes("Choice 5"));
  assert.ok(!h.labels.some(label => /by lead|User choice|open$/.test(label)));
  await h.click("all-decisions");
  assert.ok(at("Choice 6") < at("Choice 5") && at("Choice 5") < at("Postponed or closed"));
  assert.ok(h.clicks.has("director-tickets-D-5-revert") && !h.clicks.has("director-tickets-D-5-ack"));
});

test("Decisions has its own header and leads back to the Board or List used last, even after a reload", async () => {
  const h = host();
  h.items = [ticket(4, "doing", { decisions: [decision, { ...decision, id: "D-2" }] })];
  await h.open("board");
  for (const last of ["list", "board"]) {
    await h.click("view-" + last);
    await h.decisions();
    assert.deepEqual(h.labels.slice(0, 4), ["Decisions", "2 questions need you", "Show all", "Decision"]);
    assert.ok(!h.clicks.has("director-tickets-view-board") && !h.clicks.has("director-tickets-view-list"));
    await h.click("all-decisions"); // another change of the view keeps the way back
    await h.click("all-decisions");
    await h.open("board");
    assert.equal(h.part.view.boardView, "decisions");
    h.part.showTickets(h.cx);
    await h.render();
    assert.equal(h.part.view.boardView, last);
  }
  await h.decisions();
  await h.click("D-1-later"); // the header keeps its place while a form is open
  assert.ok(h.labels.includes("Show all") && !h.clicks.has("director-tickets-all-decisions"));
  h.items[0].decisions = [];
  h.part.refresh(h.cx);
  await h.render();
  await h.click("decision-cancel");
  assert.ok(h.labels.includes("Nothing needs you") && h.labels.includes("No questions or choices to review"));
  h.items = null;
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(!h.labels.includes("Nothing needs you"), "an unreadable board is not calm");
});

test("a wide Decisions page shows questions and lead choices side by side, one centred column otherwise", async () => {
  const h = host();
  const show = async (width, decisions) => {
    h.items = [ticket(4, "doing", { decisions })];
    await h.open("board");
    await h.decisions();
    await h.resize({ width });
    const body = h.elements.get("director-tickets-decisions").children.at(-1).children[0];
    const columns = body.children.find(node => node.children.some(child => child.flex === "flex_1"
      && descendants(child).includes(h.elements.get("director-tickets-lead-choices"))));
    return { width: body.maxWidth, columns: columns?.children.map(node => descendants(node).some(n => n.text === "Needs you")) };
  };
  assert.deepEqual(await show(1100, [decision, leadChoice(2)]), { width: 1360, columns: [true, false] });
  assert.deepEqual(await show(1099, [decision, leadChoice(2)]), { width: 820, columns: undefined });
  assert.deepEqual(await show(1800, [decision]), { width: 820, columns: undefined });
  assert.deepEqual(await show(1800, [leadChoice(2)]), { width: 820, columns: undefined });
});

test("OK to all sends the revision on screen for each lead choice and lists the refused ones", async () => {
  const h = host();
  h.items = [ticket(4, "doing", { decisions: [decision, leadChoice(2), leadChoice(3, { revision: 7 }), leadChoice(5, { acknowledged_at: today })] })];
  await h.open("board");
  await h.decisions();
  await h.click("all-decisions");
  await h.click("D-2-revert");
  assert.ok(!h.clicks.has("director-tickets-ack-all"));
  await h.click("decision-cancel");
  h.refuseDecision = "D-2";
  await h.click("ack-all");
  assert.deepEqual(h.commands.filter(c => c[2] === "decide").map(c => c.slice(3, 9)), [
    ["ack", "--root", "/repo", "--json", "D-2", "--revision"], ["ack", "--root", "/repo", "--json", "D-3", "--revision"]]);
  assert.deepEqual(h.commands.filter(c => c[2] === "decide").map(c => c[9]), ["3", "7"]);
  assert.ok(h.labels.includes("Changed meanwhile, review again: D-2"));
});

test("the side panel's Decisions entry is plain until a question waits and opens the page", async () => {
  const h = host(), opened = [];
  const entry = () => h.elements.get("director-tickets-decisions-open");
  h.items = [ticket(4, "doing", { decisions: [leadChoice(2)] })];
  await h.open("panel");
  assert.equal(entry(), undefined);
  h.part.owner = { openBoard: page => opened.push(page) };
  h.draw();
  assert.equal(entry().tooltip, "Decisions · Nothing needs you");
  assert.ok(!entry().bg && !entry().children.some(child => child.bg === entry().color));
  h.items = [ticket(4, "doing", { decisions: [leadChoice(2), decision] })];
  h.part.refresh(h.cx);
  await h.render();
  assert.equal(entry().tooltip, "1 decision needs you");
  assert.equal(entry().accessibility_label, "Decisions · 1 decision needs you");
  assert.ok(entry().bg && entry().children.some(child => child.bg === entry().color)); // a dot, never colour alone
  await h.click("decisions-open");
  assert.deepEqual(opened, ["decisions"]);
});

test("Board and List keep the lead flag visible after other comments", async () => {
  const h = host();
  const flag = { by: "lead", text: "Flagged: Deleted old.js", at: today };
  const comment = { ...flag, by: "user" };
  h.items = [ticket(1, "review", { comments: [flag, comment] }), ticket(2, "todo", { comments: [comment] })];
  await h.open("board");
  for (const view of ["board", "list"]) {
    await h.click("view-" + view);
    assert.equal(h.labels.filter(x => x === "Flagged").length, 1);
    assert.ok(h.tips.includes(flag.text));
  }
});

test("a refreshed decision cannot silently retarget an open Revert confirmation", async () => {
  const h = host();
  const choice = { ...decision, status: "decided_by_lead", answer: "CSV", answered_at: today, wait: false };
  h.items = [ticket(4, "review", { decisions: [choice] })];
  await h.open("board");
  await h.decisions();
  await h.click("all-decisions");
  await h.click("D-1-revert");
  h.items[0].decisions = [{ ...choice, acknowledged_at: today, revision: 4 }];
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(h.labels.includes("This decision has changed.") && !h.labels.includes("Confirm revert"));
  await h.click("decision-cancel");
  assert.ok(h.labels.includes("Revert"));
  assert.equal(h.commands.filter(c => c[2] === "decide").length, 0);
});

test("Pause snapshots a verified full slug and launch, then rechecks both at the same address", async () => {
  const { devTerminal, interruptPaused, TicketsPart } = load("tickets", "({ devTerminal, interruptPaused, TicketsPart })", { devEngine, devTerminalName, validDevSlug });
  const expected = devTerminal("fix", "/repo", [worker], "first");
  const calls = [];
  const pause = async (term, dev = "fix") => interruptPaused(expected, dev, ["/repo"], {
    list: () => [term], run: async (...args) => { calls.push(args); return { code: 0 }; },
  });
  assert.equal(devTerminal("dr-fix", "/repo", [worker]), null);
  assert.equal(devTerminal("fix", "/repo", [worker], "other"), null);
  assert.equal(devTerminal("fix", "/repo", [worker, { ...worker, address: "t3" }]), null);
  for (const labels of [{ "director.slug": "dr-fix" }, { "director.slug": "" }, { "director.project": "" },
    { "director.project": "/other" }, { "director.task": "" }, { "director.role": "lead" },
    { "director.instance": "second" }, { "director.instance": undefined }]) {
    const changed = { ...worker, labels: { ...worker.labels, ...labels } };
    assert.equal(await pause(changed), "unverified");
  }
  assert.equal(await pause(worker, "dr-fix"), "unverified");
  assert.equal(await pause({ ...worker, status: "idle" }), "not-working");
  assert.equal(await pause({ ...worker, address: "t3" }), "not-running");
  for (const invalid of ["-test", "test-", "x".repeat(30)]) {
    const term = { ...worker, name: "dr-" + invalid, labels: { ...worker.labels, "director.slug": invalid } };
    assert.equal(devTerminal(invalid, "/repo", [term]), null);
  }
  const slug = "x".repeat(29);
  const term = { ...worker, name: "dr-" + slug, labels: { ...worker.labels, "director.slug": slug } };
  const live = TicketsPart.liveDevs("/repo", [term]);
  assert.equal(devTerminal(slug, "/repo", [term]).address, "t2");
  assert.equal(TicketsPart.matchDev({ dev: slug + "a" }, live), null);
  assert.equal(TicketsPart.matchDev({ dev: slug, dev_instance: "second" }, live), null);
  const alias = { ...worker, labels: { ...worker.labels, "director.slug": "dr-fix" } };
  assert.equal(devTerminal("dr-fix", "/repo", [alias]), null);
  const prefixed = { ...alias, name: "dr-dr-fix" };
  assert.equal(devTerminal("dr-fix", "/repo", [prefixed]).address, "t2");
  assert.equal(calls.length, 0);
  assert.equal(await pause(worker), "interrupted");
  assert.deepEqual(calls, [["hc", ["interrupt", "t2"]]]);
});

test("the lead chip expires at 30 minutes even without a ticket write, including in the editor", async () => {
  for (const layout of ["panel", "board"]) {
    const h = host();
    h.now = Date.parse(today) + 1800000 - 1;
    const activity = { by: "lead", phase: "reviewing", at: today };
    h.items = [ticket(1, "review", { assignee: "dev", dev: "gone", dev_number: 3, activity })];
    await h.open(layout);
    assert.ok(h.styles.some(([s, color]) => s === "Lead · reviewing" && color === "purple"));
    assert.ok(h.icons.includes("mods/director/brand/lead.svg"));
    assert.ok(h.styles.some(([s, color]) => s === "Last Dev #3" && color === "dim") && !h.pulses.length);
    assert.ok(h.tips.includes("Owner: Dev\nNow: Lead · reviewing\nlast: Dev #3 · gone · stopped"));
    await h.click(layout === "panel" ? "T-1-edit" : "card-T-1");
    assert.ok(h.labels.includes("Lead · reviewing"));
    let redraws = 0;
    h.now++;
    h.part.poll({ notify() { redraws++; } });
    assert.equal(redraws, 1);
    h.draw();
    assert.ok(h.styles.some(([s, color]) => s === "Lead · reviewing?" && color === "dim"));
    assert.ok(h.tips.some(s => s.includes("Now: unknown") && s.includes("set 30 min ago")));
    assert.equal(h.part.nextDevDeadline, h.now + 60000);
  }
});

test("working overrides lead activity without hiding the owner, and warns about conflicts on each view", async () => {
  for (const layout of ["board", "list", "panel"]) {
    const h = host();
    const activity = { by: "lead", phase: "fixing", at: today };
    h.items = [{ paused_at: today }, { waiting_on: ["D-4"] }, { waiting_on: ["T-5"] }, { status: "blocked" }]
      .map((fields, i) => ticket(i + 1, "doing", { dev: "fix", assignee: i % 2 ? "user" : "lead", activity, ...fields }));
    Object.assign(h.live.get("fix"), { state: "working", number: 7 });
    await h.open(layout === "panel" ? "panel" : "board");
    if (layout === "list") await h.click("view-list");
    assert.equal(h.pulses.filter(ms => ms === 1200).length, 4);
    for (const owner of ["Lead", "You"]) {
      assert.ok(h.labels.includes(owner));
      assert.ok(h.labels.includes(`Dev working on a ${owner} ticket`));
      assert.ok(h.tips.some(t => t.includes(`Owner: ${owner}\nNow: Dev #7`)));
    }
    assert.equal(h.labels.filter(s => s === "still working").length, 4);
    assert.ok(h.tips.some(s => s.includes("interrupt may have failed")));
    assert.ok(!h.labels.includes("Lead · fixing"));
    await h.click(layout === "board" ? "card-T-1" : "T-1-edit");
    assert.ok(h.labels.includes("Dev 07") && h.labels.includes("still working"));
    h.live.get("fix").state = "idle";
    h.draw();
    assert.ok(!h.labels.includes("still working") && !h.labels.some(s => s.startsWith("Dev working")));
    assert.ok(h.labels.includes("Lead · fixing") && !h.pulses.length);
  }
});

test("an open draft follows every untouched field and live action while preserving a local comment", async () => {
  for (const layout of ["panel", "board"]) {
    const h = host();
    h.items = [ticket(1, "doing", { dev: "fix", assignee: "dev" })];
    await h.open(layout);
    await h.click(layout === "panel" ? "T-1-edit" : "card-T-1");
    const form = h.part.form;
    form.comment.set_value("My local comment");
    await h.click("T-1-pause");
    h.items = [ticket(1, "review", { title: "Revised", detail: "Details", estimate_min: 60, depends_on: ["T-2"],
      kind: "investigation", paused_at: today, priority: "now", ci: { revision: "a".repeat(40), pr: "url" } })];
    h.part.refresh(h.cx);
    await h.render();
    assert.equal(form.title.value(), "Revised");
    assert.equal(form.detail.value(), "Details");
    assert.equal(form.estimate.value(), "60");
    assert.equal(form.dependsOn.value(), "T-2");
    assert.equal(form.kind, "investigation");
    assert.equal(form.status, "review");
    assert.equal(form.assignee, "lead");
    assert.equal(form.revision.value(), "a".repeat(40));
    assert.equal(form.pr.value(), "url");
    assert.equal(form.comment.value(), "My local comment");
    assert.ok(h.labels.includes("Resume") && !h.labels.includes("Force now") && !form.action);
    assert.ok(!h.labels.some(s => s.startsWith("Changed by")));
    await h.click("save");
    const set = h.commands.find(c => c[2] === "set");
    assert.deepEqual(set.slice(9), ["--if-revision", "opaque-1", "--comment=My local comment",
      "--queue", "/app/data/director/ticket-queue.json"]);
    assert.ok(!h.commands.some(c => c[0] === "hc"));
  }
});

test("conflicts name each writer, survive unrelated refreshes and require a second Save against the latest values", async () => {
  const h = host();
  h.items = [ticket(1, "doing", { assignee: "dev" })];
  await h.open("board");
  await h.click("card-T-1");
  const form = h.part.form;
  form.title.set_value("My title");
  await h.click("form-user");
  await h.status("review");
  const other = ticket(1, "todo", { title: "Other", history: [
    { field: "title", by: "user", to: "Other" }, { field: "assignee", by: "lead", to: "lead" },
    { field: "status", by: "lead", to: "todo" },
  ] });
  h.items = [other];
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(h.labels.includes("Changed by You meanwhile: title"));
  assert.ok(h.labels.includes("Changed by Lead meanwhile: status"));
  assert.ok(h.labels.includes("Changed by Lead meanwhile: assignee"));
  assert.equal(form.title.value(), "My title");
  assert.equal(form.status, "review");
  assert.equal(form.assignee, "user");
  assert.ok(h.reads.length);
  form.title.submit();
  await h.render();
  assert.ok(h.labels.includes("Save again to overwrite these changes."));
  assert.ok(!h.commands.some(c => c[2] === "set"));
  // A second concurrent edit between polls invalidates the first confirmation.
  h.items = [{ ...other, status: "backlog", history: [...other.history, { field: "status", by: "user", to: "backlog" }] }];
  await h.click("save");
  assert.ok(h.labels.includes("Changed by You meanwhile: status"));
  assert.ok(!h.commands.some(c => c[2] === "set"));
  h.items[0].detail = "Fresh";
  h.part.refresh(h.cx);
  await h.render();
  await h.click("save");
  const writes = h.commands.filter(c => c[2] === "set");
  assert.equal(writes.length, 1);
  assert.ok(writes[0].includes("--title=My title") && writes[0].includes("--assignee=user"));
  assert.ok(writes[0].includes("--status=review") && !writes[0].some(s => s.startsWith("--detail")));
});

test("Save detects a change before polling, merges CI fields separately and skips convergent edits", async () => {
  const h = host();
  h.items = [ticket(1, "review", { ci: { revision: "a".repeat(40), pr: "old" } })];
  await h.open();
  await h.click("T-1-edit");
  const form = h.part.form;
  form.title.set_value("Same");
  form.detail.set_value("Mine");
  form.revision.set_value("b".repeat(40));
  h.items[0] = { ...h.items[0], title: "Same", detail: "New", ci: { ...h.items[0].ci, pr: "updated" } };
  await h.click("save");
  assert.ok(h.labels.includes("Changed by someone else meanwhile: detail"));
  assert.ok(!h.labels.some(s => s.endsWith("meanwhile: title")));
  assert.ok(!h.commands.some(c => c[2] === "set"));
  assert.equal(form.pr.value(), "updated");
  form.detail.set_value("New");
  await h.click("save");
  const set = h.commands.find(c => c[2] === "set");
  assert.ok(set.includes("--ci-pr=updated") && set.includes("--ci-revision=" + "b".repeat(40)));
  assert.ok(!set.some(s => /^--(title|detail)=/.test(s)));
});

test("Force now survives a new sorting level and stops only when the ticket is already NOW", async () => {
  for (const [priority, kept] of [["high", true], ["now", false]]) {
    const h = host();
    h.items = [ticket(1, "todo")];
    await h.open();
    await h.click("T-1-edit");
    await h.click("T-1-force");
    h.items[0] = { ...h.items[0], priority };
    await h.click("save");
    assert.equal(h.labels.includes("Ticket changed. Check the on-save action again."), !kept);
    assert.equal(h.commands.some(c => c[2] === "set" && c.includes("--priority")), kept);
  }
});

test("Save fails closed on a disappeared ticket and cancels Pause when the binding changed between polls", async () => {
  const h = host();
  h.terminals.push(worker);
  h.items = [ticket(1, "doing", { dev: "fix" })];
  await h.open();
  await h.click("T-1-edit");
  await h.click("T-1-pause");
  h.items[0].dev = "replacement";
  await h.click("save");
  assert.ok(h.labels.includes("Ticket changed. Check the on-save action again."));
  assert.equal(h.part.form.action, null);
  h.part.form.title.set_value("Draft");
  h.items = [];
  await h.click("save");
  assert.ok(h.labels.includes("unknown ticket"));
  assert.equal(h.part.form.title.value(), "Draft");
  assert.ok(!h.commands.some(c => c[0] === "hc" || c[2] === "set"));
});

test("activity alone updates an open editor and invalid or cleared signals are ignored", async () => {
  const h = host();
  h.items = [ticket(1, "todo", { assignee: "dev" })];
  await h.open();
  await h.click("T-1-edit");
  const fresh = { by: "lead", phase: "preparing", at: today };
  for (const activity of [fresh, { ...fresh, by: "user" }, { ...fresh, at: "bad" }, { ...fresh, phase: "other" }, null]) {
    h.items[0].activity = activity;
    h.part.refresh(h.cx);
    await h.render();
    assert.equal(h.labels.some(s => s.startsWith("Lead · ")), activity === fresh);
  }
  assert.equal(h.reads.length, 0);
});

test("a reused slug at the same address during Pause cannot receive the interrupt", async () => {
  const h = host();
  h.terminals.push({ ...worker, labels: { ...worker.labels } });
  h.items = [ticket(1, "doing", { dev: "fix", dev_instance: "first" })];
  await h.open();
  await h.click("T-1-edit");
  await h.click("T-1-pause");
  h.part.submit(h.cx);
  h.terminals[0].labels["director.instance"] = "new";
  await h.render();
  assert.ok(!h.commands.some(c => c[0] === "hc"));
  assert.ok(h.commands.some(c => c[2] === "enqueue" && c.includes("unverified")));
  assert.ok(h.labels.some(s => s.includes("nothing was interrupted")));
});

test("a write between show and set keeps the draft, warns and guards the next Save with the new revision", async () => {
  const h = host();
  h.items = [ticket(1, "doing", { dev: "fix", assignee: "dev" })];
  h.terminals.push(worker);
  await h.open("board");
  await h.click("card-T-1");
  await h.click("form-user");
  await h.click("T-1-pause");
  const form = h.part.form;
  form.comment.set_value("Hold");
  h.beforeSet = () => {
    h.beforeSet = null;
    h.revision = "opaque-2";
    h.items[0] = { ...h.items[0], detail: "Fresh", assignee: "lead",
      history: [{ field: "assignee", by: "lead", from: "dev", to: "lead" }] };
  };
  await h.click("save");
  assert.ok(h.labels.includes("Changed by Lead meanwhile: assignee"));
  assert.ok(h.labels.includes("Save again to overwrite these changes."));
  assert.equal(form.assignee, "user");
  assert.equal(form.detail.value(), "Fresh");
  assert.equal(form.comment.value(), "Hold");
  assert.equal(h.part.saveError, null);
  assert.deepEqual(h.commands.map(c => c[2]), ["board", "set", "board"]);
  assert.equal(h.reads.length, 2);
  assert.ok(h.reads.every(args => args.includes("--with-revision")));
  await h.click("save");
  const sets = h.commands.filter(c => c[2] === "set");
  assert.deepEqual(sets.map(c => c[c.indexOf("--if-revision") + 1]), ["opaque-1", "opaque-2"]);
  assert.ok(sets[1].includes("--assignee=user") && !sets[1].some(s => s.startsWith("--detail")));
  assert.equal(h.commands.filter(c => c[0] === "hc").length, 1);
  assert.equal(h.commands.filter(c => c[2] === "enqueue").length, 1);
  assert.equal(h.part.form, null);
});

test("a revision race on untouched fields asks for review without overwriting them or retrying automatically", async () => {
  const h = host();
  h.items = [ticket(1, "doing")];
  await h.open();
  await h.click("T-1-edit");
  h.part.form.detail.set_value("My draft");
  h.beforeSet = () => {
    h.beforeSet = null;
    h.items[0].title = "Updated elsewhere";
    h.revision = "new";
  };
  await h.click("save");
  assert.equal(h.part.form.title.value(), "Updated elsewhere");
  assert.equal(h.part.form.detail.value(), "My draft");
  assert.ok(h.labels.some(s => s.includes("Review the updated fields")));
  assert.equal(h.commands.filter(c => c[2] === "set").length, 1);
  await h.click("save");
  assert.ok(h.commands.at(-2).includes("--detail=My draft"));
  assert.ok(!h.commands.at(-2).some(s => s.startsWith("--title")));
  assert.equal(h.part.form, null);
});

test("an absent revision prevents a blind write and exit 4 on the same revision keeps the CLI error", async () => {
  const h = host();
  h.items = [ticket(1, "doing")];
  await h.open();
  await h.click("T-1-edit");
  h.part.form.title.set_value("Draft");
  h.revision = null;
  await h.click("save");
  assert.ok(h.labels.includes("Cannot verify T-1. Try again."));
  assert.ok(!h.commands.some(c => c[2] === "set"));
  h.revision = "same";
  h.refusal = "Use Implement to approve this investigation";
  await h.click("save");
  assert.ok(h.labels.includes(h.refusal));
  assert.ok(!h.labels.some(s => s.includes("meanwhile")));
  assert.equal(h.part.form.title.value(), "Draft");
});

test("startup uses the latest dev assignment, survives comments and ends on the first observed exit", async () => {
  const h = host();
  const recent = new Date(h.now - 20000).toISOString();
  const item = ticket(1, "doing", { dev: "other", assignee: "dev", created_at: earlier, updated_at: recent,
    history: [{ field: "dev", to: "other", at: earlier }] });
  h.items = [item];
  await h.open("board");
  assert.ok(h.labels.includes("dev stopped"));
  item.dev = "next";
  item.history.push({ field: "dev", to: "next", at: recent });
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(h.labels.includes("dev starting"));
  assert.equal(h.part.nextDevDeadline, Date.parse(recent) + 120000);
  const reads = h.reads.length;
  item.comments = [{ by: "lead", text: "checking", at: new Date(h.now).toISOString() }];
  item.updated_at = item.comments[0].at;
  h.part.refresh(h.cx);
  await h.render();
  assert.equal(h.reads.length, reads);
  assert.equal(h.part.nextDevDeadline, Date.parse(recent) + 120000);
  h.live.set("next", { state: null, instance: "one" });
  h.draw();
  assert.ok(!h.labels.includes("dev starting"));
  h.live.clear();
  h.draw();
  assert.ok(h.labels.includes("dev stopped"));
  assert.ok(!h.pulses.length);
  item.dev_instance = "two";
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(h.labels.includes("dev starting"));
});

test("unknown live status is dim on the Board and closed numbers stay historical despite a reused slug", async () => {
  const h = host();
  Object.assign(h.live.get("fix"), { state: null, number: 7 });
  h.items = [ticket(1, "doing", { dev: "fix", assignee: "dev" })];
  await h.open("board");
  assert.ok(h.styles.some(([label, color]) => label === "Dev #7" && color === "dim"));
  assert.ok(h.tips.some(tip => tip.includes("Dev #7 · fix · unknown")));
  assert.ok(!h.colors.some(color => color?.startsWith("#4E8DEB")) && !h.pulses.length);
  assert.ok(!h.labels.includes("dev stopped"));
  Object.assign(h.live.get("fix"), { state: "working", task: "Replacement" });
  h.items = ["done", "canceled"].map((status, i) => ticket(i + 1, status, { dev: "fix", assignee: "dev", dev_number: 3 }));
  await h.open("board");
  await h.click("done");
  for (const view of ["board", "list"]) {
    await h.click("view-" + view);
    assert.equal(h.styles.filter(([label, color]) => label === "Last Dev #3" && color === "dim").length, 2);
    assert.equal(h.tips.filter(tip => tip.includes("last: Dev #3 · fix")).length, 2);
    assert.ok(!h.labels.includes("Dev 07") && !h.tips.some(tip => tip.includes("Replacement")));
    assert.ok(!h.colors.includes("#4E8DEB14") && !h.pulses.length);
  }
  await h.click("T-1-edit");
  assert.ok(!h.labels.includes("Dev #3") && !h.labels.includes("Dev 07"));
});

test("CI distinguishes a target from a checked SHA and explains review only while in review", async () => {
  const h = host();
  const ci = { revision: "1234567" + "a".repeat(33), started_at: today, state: "pending" };
  h.items = [ticket(1, "review", { ci })];
  await h.open("board");
  assert.ok(h.tips.some(t => t.includes("Target 1234567 · not checked yet · added 5 min ago") && t.includes("Waiting for GitHub checks")));
  ci.checked_at = earlier;
  for (const [state, reason] of [["pending", "Waiting for GitHub checks"], ["failed", "failing checks"],
    ["passed", "close the ticket"], ["not_followed", "verify CI manually"]]) {
    ci.state = state;
    h.part.refresh(h.cx);
    await h.render();
    assert.ok(h.tips.some(t => t.includes("Checked 1234567 · 1 d ago") && t.includes("In review") && t.includes(reason)));
  }
  h.items[0].status = "done";
  await h.open("panel");
  await h.click("done");
  assert.ok(h.tips.some(t => t.includes("Checked 1234567 · 1 d ago") && !t.includes("In review")));
});

test("column add selects its status, Esc returns and history is loaded only on demand", async () => {
  const h = host();
  h.items = [ticket(1, "backlog", { history: [{ by: "lead", at: today, field: "status", from: "todo", to: "backlog" }] })];
  await h.open("board");
  for (const status of ["todo", "backlog"]) {
    await h.click("add-" + status);
    assert.equal(h.part.form.status, status);
    const drawer = h.elements.get("director-tickets-drawer");
    assert.equal(drawer.transitions.left, 220);
    assert.equal(drawer.left, 420);
    h.timers.shift().fn(h.cx);
    h.draw();
    assert.equal(h.elements.get("director-tickets-drawer").left, 0);
    h.keys.get("director-tickets-form")({ key: "escape" }, h.cx);
    h.draw();
    assert.ok(!h.part.form && h.elements.has("director-tickets-card-T-1"));
  }
  await h.click("T-1-more");
  await h.click("menu-comment");
  h.part.form.comment.set_value("My unsaved comment");
  assert.equal(h.reads.length, 0);
  await h.click("history");
  assert.equal(h.reads.length, 1);
  assert.ok(h.labels.includes("todo → backlog"));
  await h.click("history");
  assert.ok(!h.labels.includes("todo → backlog"));
  assert.equal(h.part.form.comment.value(), "My unsaved comment");
});

test("only a saved move animates between scrolled columns, unless motion is reduced", async () => {
  for (const reduced of [false, true]) {
    const h = host();
    h.reducedMotion = reduced;
    h.items = [ticket(1, "backlog"), ticket(2, "todo")];
    await h.open("board");
    await h.resize({ width: 1200 });
    const handles = new Map(h.part.scroll);
    handles.get("todo").offset = () => ({ x: 0, y: 40 });
    await h.resize({ height: 190 }, "card-T-2");
    await h.click("card-T-1");
    assert.equal(Boolean(h.elements.get("director-tickets-drawer").transitions), !reduced);
    await h.status("todo");
    h.part.form.title.set_value("Edited");
    h.saveError = "Disk full";
    await h.click("save");
    assert.equal(h.part.form.title.value(), "Edited");
    assert.ok(h.labels.includes("Retry"));
    assert.ok(!h.part.move && h.part.byId.get("T-1").status === "backlog");
    h.saveError = null;
    h.beforeSet = () => { h.items[0] = ticket(1, "todo", { title: "Edited" }); };
    await h.click("save");
    assert.equal(h.part.byId.get("T-1").status, "todo");
    for (const [key, handle] of handles) assert.equal(h.part.scroll.get(key), handle);
    const key = "director-tickets-move-T-1";
    if (reduced) {
      assert.ok(!h.elements.has(key) && !h.part.move);
      continue;
    }
    const start = h.elements.get(key);
    assert.equal(start.top, 52);
    assert.equal(start.transitions.left, 260);
    h.timers.at(-1).fn(h.cx);
    h.draw();
    assert.ok(h.elements.get(key).left > start.left);
    assert.equal(h.elements.get(key).top, 52 + 190 + 8 - 40);
    assert.equal(h.timers.at(-1).ms, 260);
    h.timers.at(-1).fn(h.cx);
    h.draw();
    assert.ok(!h.elements.has(key) && h.elements.has("director-tickets-card-T-1"));
  }
});

test("decision cards link other tickets, preserve a pending answer across a stale revision and cancel via Esc", async () => {
  const h = host();
  h.items = [ticket(4, "review", { decisions: [{ ...decision, linked_tickets: ["T-4", "T-5"] }] }), ticket(5, "doing")];
  await h.open("board");
  assert.equal(h.labels.filter(label => label === "Decision").length, 2);
  await h.click("T-5-more");
  await h.click("menu-decision");
  await h.click("D-1-open");
  assert.equal(h.part.form.ticket.id, "T-4");
  await h.click("cancel");
  await h.click("D-1-make");
  assert.ok(h.elements.get("director-tickets-D-1-option-0").checked);
  assert.ok(h.labels.includes("This answers the product question only. No merge or push."));
  await h.click("D-1-option-1");
  assert.ok(!h.elements.get("director-tickets-D-1-option-0").checked && h.elements.get("director-tickets-D-1-option-1").checked);
  h.part.decisionDraft.text.set_value("Still editing");
  h.items[0].decisions = [{ ...decision, revision: 4 }];
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(!h.clicks.has("director-tickets-answer-send"));
  assert.equal(h.part.decisionDraft.text.value(), "Still editing");
  const escape = () => { h.keys.get("director-tickets-answer")({ key: "escape" }, h.cx); h.draw(); };
  escape();
  assert.equal(h.part.decisionDraft.text.value(), "Still editing");
  escape();
  assert.equal(h.part.decisionDraft, null);
  assert.ok(!h.commands.some(c => c[2] === "decide"));
});

test("text-only answers omit the recommendation and confirm after success", async () => {
  const h = host();
  h.items = [ticket(4, "review", { decisions: [decision] })];
  await h.open("board");
  await h.decisions();
  await h.click("D-1-make");
  await h.click("answer-custom");
  assert.ok(!h.clicks.has("director-tickets-answer-send"));
  h.part.decisionDraft.text.set_value("Neither");
  h.draw();
  h.items[0].decisions = [{ ...decision, status: "answered", answer: "Neither", revision: 4 }];
  await h.click("answer-send");
  const [cmd] = h.commands.filter(c => c[2] === "decide");
  assert.ok(cmd.includes("--text=Neither") && !cmd.some(s => s.startsWith("--option=")));
  assert.equal(h.elements.get("director-tickets-sent").transitions.opacity, 320);
  assert.ok(h.labels.includes("Nothing needs you") && h.labels.includes("Decision sent"));
});

test("the Board uses the comment from the latest block, even after a later note", async () => {
  const h = host();
  const blocked = ticket(1, "blocked", { comments: [
    { at: earlier, text: "Waiting for a quote", by: "lead" },
    { at: today, text: "Reminder", by: "lead" },
  ], history: [{ field: "status", from: "doing", to: "blocked", at: earlier }] });
  h.items = [blocked];
  await h.open("board");
  for (let i = 0; i < 2; i++) { h.part.poll(h.cx); await h.render(); }
  assert.equal(h.reads.length, 1);
  assert.ok(h.styles.some(([label, color]) => label === "Waiting for a quote" && color === "warning"));
});

test("a note of only spaces does not block the selected option, and other notes stay exact", async () => {
  for (const [note, expected] of [["   ", []], [" Keep it ", ["--text= Keep it "]]]) {
    const h = host();
    h.items = [ticket(4, "review", { decisions: [decision] })];
    await h.open("board");
    await h.decisions();
    await h.click("D-1-make");
    h.part.decisionDraft.text.set_value(note);
    h.draw();
    await h.click("answer-send");
    const cmd = h.commands.find(c => c[2] === "decide");
    assert.ok(cmd.some(s => s.startsWith("--option=")));
    assert.deepEqual(cmd.filter(s => s.startsWith("--text")), expected);
  }
});

test("a comment from an unknown author keeps the editor open and shows the stored name", async () => {
  const h = host();
  h.items = [ticket(1, "todo", { comments: [{ at: today, by: "bot", text: "Imported note" }] })];
  await h.open();
  await h.click("T-1-edit");
  assert.ok(h.labels.includes("bot") && h.labels.includes("Imported note"));
});

test("a failed read of the block reason is retried after a pause and List shows the same reason", async () => {
  const h = host();
  const blocked = ticket(1, "blocked", { comments: [
    { at: earlier, text: "Waiting for a quote", by: "lead" }, { at: today, text: "Reminder", by: "lead" },
  ], history: [{ field: "status", from: "doing", to: "blocked", at: earlier }] });
  h.items = [blocked];
  await h.open("board");
  const read = h.part.readTicket;
  let failed = 0;
  h.part.readTicket = async () => { failed++; throw new Error("timed out"); };
  for (let i = 0; i < 4; i++) { h.part.poll(h.cx); await h.render(); }
  assert.equal(failed, 1);
  h.part.readTicket = read;
  h.now += 10000;
  for (let i = 0; i < 2; i++) { h.part.poll(h.cx); await h.render(); }
  assert.equal(h.reads.length, 1);
  assert.ok(h.labels.includes("Waiting for a quote") && !h.labels.includes("Reminder"));
  await h.click("view-list");
  const tip = h.tips.find(s => s.startsWith("Task 1\n"));
  assert.ok(tip.endsWith("\nWaiting for a quote"));
});

test("a failed read keeps the last tickets under the error and disables edits until it recovers", async () => {
  for (const layout of ["board", "list", "panel"]) {
    const h = host(), items = [ticket(1, "backlog"), ticket(2, "todo")];
    h.items = items;
    await h.open(layout === "panel" ? "panel" : "board");
    if (layout === "list") await h.click("view-list");
    const shown = () => layout === "board" ? h.cards() : h.rows();
    const edits = layout === "board" ? ["card-T-1", "T-1-todo", "T-1-more", "new", "add-todo"]
      : layout === "list" ? ["T-1-edit", "T-1-todo", "new", "add-todo"] : ["T-1-edit", "new"];
    const before = shown();
    for (const id of edits) assert.ok(h.clicks.has("director-tickets-" + id), id);
    h.items = null;
    h.part.refresh(h.cx);
    await h.render();
    assert.deepEqual(shown(), before);
    assert.ok(h.labels.some(s => s.startsWith("Cannot read tickets.json:")));
    for (const id of edits) assert.ok(!h.clicks.has("director-tickets-" + id), id);
    h.part.startForm(items[0], h.cx);
    assert.equal(h.part.form ?? null, null);
    h.items = items;
    h.part.refresh(h.cx);
    await h.render();
    assert.ok(!h.labels.some(s => s.startsWith("Cannot read")));
    for (const id of edits) assert.ok(h.clicks.has("director-tickets-" + id), id);
  }
});

test("an open draft survives a failed read and cannot be saved until tickets can be read", async () => {
  const h = host(), items = [ticket(1, "todo")];
  h.items = items;
  await h.open("board");
  await h.click("card-T-1");
  h.part.form.title.set_value("Draft");
  h.part.form.comment.set_value("Note");
  h.items = null;
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(!h.clicks.has("director-tickets-save") && !h.clicks.has("director-tickets-post"));
  h.part.form.title.submit();
  await h.render();
  assert.ok(!h.commands.some(c => c[2] === "set"));
  h.items = items;
  h.part.refresh(h.cx);
  await h.render();
  await h.click("save");
  assert.ok(h.commands.some(c => c[2] === "set" && c.includes("--title=Draft")));
});

test("decision actions wait for a readable board", async () => {
  const h = host();
  h.items = [ticket(4, "review", { decisions: [decision] })];
  await h.open("board");
  await h.decisions();
  h.items = null;
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(h.labels.includes(decision.question));
  for (const id of ["D-1-make", "D-1-text", "D-1-later", "D-1-drop", "D-1-open", "new-decision"])
    assert.ok(!h.clicks.has("director-tickets-" + id), id);
  assert.ok(h.clicks.has("director-tickets-all-decisions"));
});

test("save errors and close notices can be dismissed", async () => {
  for (const layout of ["board", "panel"]) {
    const h = host();
    h.items = [ticket(1, "backlog")];
    await h.open(layout);
    h.part.saveError = "Disk full";
    h.part.closeNotice = "T-9 closed";
    h.draw();
    assert.ok(h.labels.includes("Disk full") && h.labels.includes("T-9 closed"));
    await h.click("dismiss-error");
    assert.ok(!h.labels.includes("Disk full") && h.labels.includes("T-9 closed"));
    await h.click("dismiss-notice");
    assert.ok(!h.labels.includes("T-9 closed"));
  }
});

const discardHint = "Discard changes? Press Esc again to discard them.";

test("Esc closes an untouched editor at once and asks before discarding each kind of change", async () => {
  for (const layout of ["board", "panel"]) {
    const h = host();
    h.items = [ticket(1, "todo", { detail: "Details", estimate_min: 5, ci: { revision: "a".repeat(40), pr: "url", state: "passed" } })];
    await h.open(layout);
    const open = () => h.click(layout === "board" ? "card-T-1" : "T-1-edit");
    const escape = () => { h.keys.get("director-tickets-form")({ key: "escape" }, h.cx); h.draw(); };
    await open();
    escape();
    assert.equal(h.part.form, null);
    const edits = {
      ...Object.fromEntries(["title", "detail", "estimate", "dependsOn", "revision", "pr", "comment"]
        .map(key => [key, () => h.part.form[key].set_value("9")])),
      kind: () => h.click("kind-investigation"), assignee: () => h.click("form-user"),
      status: () => h.status("review"), action: () => h.click("T-1-force"),
    };
    for (const [name, edit] of Object.entries(edits)) {
      await open();
      await edit();
      h.draw();
      assert.ok(!h.labels.includes(discardHint));
      escape();
      assert.ok(h.part.form && h.labels.includes(discardHint), name);
      h.part.form.comment.set_value("More text");
      h.draw();
      assert.ok(!h.labels.includes(discardHint), name);
      escape();
      assert.ok(h.part.form, name);
      escape();
      assert.equal(h.part.form, null, name);
    }
    await h.click("new");
    escape();
    assert.equal(h.part.form, null);
    await h.click("new");
    h.part.form.title.set_value("Idea");
    escape();
    assert.equal(h.part.form.title.value(), "Idea");
    await h.click("cancel");
    assert.equal(h.part.form, null);
    assert.equal(h.commands.length, 1);
  }
});

test("Esc in a decision dialog asks only after an answer or question was changed", async () => {
  const h = host();
  h.items = [ticket(4, "review", { decisions: [decision] })];
  await h.open("board");
  await h.decisions();
  const escape = () => { h.keys.get("director-tickets-answer")({ key: "escape" }, h.cx); h.draw(); };
  for (const id of ["D-1-make", "D-1-text", "new-decision"]) {
    await h.click(id);
    escape();
    assert.equal(h.part.decisionDraft, null, id);
  }
  const edits = { "D-1-make": () => h.click("D-1-option-1"), "D-1-text": () => h.part.decisionDraft.text.set_value("Neither"),
    "new-decision": () => h.click("add-option") };
  for (const [id, edit] of Object.entries(edits)) {
    await h.click(id);
    await edit();
    h.draw();
    escape();
    assert.ok(h.part.decisionDraft && h.labels.includes(discardHint), id);
    escape();
    assert.equal(h.part.decisionDraft, null, id);
  }
  assert.ok(!h.commands.some(c => c[2] === "decide"));
});

test("clearing a CI target explains that it can only be replaced and keeps the other edits", async () => {
  const h = host(), hint = "Enter a commit SHA. A CI target can be replaced, not removed.";
  h.items = [ticket(1, "review", { ci: { revision: "a".repeat(40), pr: "url", state: "passed" } })];
  await h.open();
  await h.click("T-1-edit");
  assert.ok(h.labels.includes("A CI target can be replaced, not removed."));
  h.part.form.title.set_value("Renamed");
  h.part.form.revision.set_value(" ");
  await h.click("save");
  assert.ok(h.labels.includes(hint));
  assert.ok(!h.commands.some(c => c[2] === "set"));
  assert.equal(h.part.form.title.value(), "Renamed");
  h.part.form.revision.set_value("b".repeat(40));
  await h.click("save");
  assert.ok(h.commands.some(c => c[2] === "set" && c.includes("--ci-revision=" + "b".repeat(40))));
});

test("conflicts and history name fields as the editor does", async () => {
  const h = host();
  const history = [{ at: today, by: "lead", field: "estimate_min", from: 5, to: 7 },
    { at: today, by: "lead", field: "depends_on", from: [], to: ["T-2"] }];
  h.items = [ticket(1, "todo", { estimate_min: 5 })];
  await h.open();
  await h.click("T-1-edit");
  h.part.form.estimate.set_value("9");
  h.part.form.dependsOn.set_value("T-3");
  h.items = [ticket(1, "todo", { estimate_min: 7, depends_on: ["T-2"], history })];
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(h.labels.includes("Changed by Lead meanwhile: estimate"));
  assert.ok(h.labels.includes("Changed by Lead meanwhile: dependencies"));
  await h.click("history");
  assert.ok(h.labels.some(s => s.startsWith("Lead · estimate · ")) && h.labels.some(s => s.startsWith("Lead · dependencies · ")));
  assert.ok(!h.labels.some(s => /estimate_min|depends_on/.test(s)));
});

test("a new ticket hidden by the filters says so, a visible one does not", async () => {
  for (const layout of ["board", "panel"]) for (const hidden of [true, false]) {
    const h = host();
    h.items = [ticket(1, "todo")];
    await h.open(layout);
    if (hidden && layout === "board") { await h.click("filters"); await h.click("owners-dev"); }
    await h.click("new");
    h.part.form.title.set_value("Mine");
    h.added = "T-2";
    h.items = [...h.items, ticket(2, hidden && layout === "panel" ? "done" : "backlog", { title: "Mine", assignee: "dev" })];
    await h.click("save");
    assert.equal(h.labels.includes("T-2 created. The current filters hide it."), hidden, layout);
  }
});

test("every control in List, Filters and the editor can be reached and pressed from the keyboard", async () => {
  const reachable = (h, scope) => {
    const missing = [...h.clicks.keys()].filter(id => {
      // Rows and headings keep their handle on a child, see pressable.
      const key = h.elements.has(id + "-key") ? id + "-key" : id, node = h.elements.get(key);
      // The status Popup handles its own keys.
      return !(node.focus && node.tab && h.keys.has(key)) && id !== "director-tickets-status-trigger";
    });
    assert.deepEqual(missing, [], scope);
  };
  const h = host();
  h.items = [ticket(1, "backlog"), ticket(2, "doing", { assignee: "dev", dev: "fix" }),
    ticket(3, "review", { kind: "investigation", dev: "audit" })];
  await h.open("board");
  await h.click("view-list");
  await h.click("filters");
  reachable(h, "List and Filters");
  for (const id of ["T-2-edit", "T-3-edit"]) {
    await h.click(id);
    h.part.form.comment.set_value("Note");
    h.draw();
    reachable(h, id);
    await h.click("cancel");
  }
  const panel = host();
  panel.items = [h.items[2]];
  await panel.open();
  await panel.click("T-3-edit");
  reachable(panel, "Inspector editor");
});

test("a click on a List row or a section heading never takes the keyboard", async () => {
  const h = host();
  h.items = [ticket(1, "backlog"), ticket(2, "todo")];
  await h.open("board");
  await h.click("view-list");
  for (const [id, name] of [["section-todo", "To do, open"], ["T-2-edit", "Edit T-2 · Task 2"]]) {
    const node = h.elements.get("director-tickets-" + id), key = h.elements.get(`director-tickets-${id}-key`);
    assert.ok(!node.focus && !node.tab && !h.keys.has("director-tickets-" + id), id);
    assert.ok(node.children.includes(key) && key.focus && key.tab, id);
    assert.equal(key.width, 0);
    assert.equal(key.accessibility_label, name);
  }
  // The Inspector gives its rows no focus handle: no tab stop that would do nothing.
  await h.open("panel");
  assert.ok(h.clicks.has("director-tickets-T-2-edit"));
  assert.ok(!h.elements.has("director-tickets-T-2-edit-key") && !h.elements.get("director-tickets-T-2-edit").tab);
});

test("Enter and Space act like a click on a List row, its shortcut, a section and an editor choice", async () => {
  for (const keystroke of ["enter", "space"]) {
    const h = host();
    h.items = [ticket(1, "backlog"), ticket(2, "todo")];
    await h.open("board");
    await h.click("view-list");
    const press = async (id, event = {}) => {
      let stopped = false;
      const stop = h.cx.stop_propagation;
      h.cx.stop_propagation = () => { stopped = true; };
      const key = "director-tickets-" + id;
      (h.keys.get(key + "-key") ?? h.keys.get(key))({ keystroke, ...event }, h.cx);
      h.cx.stop_propagation = stop;
      await h.render();
      return stopped;
    };
    assert.ok(await press("section-todo"));
    assert.deepEqual(h.rows(), ["T-1"]);
    await press("section-todo");
    assert.ok(!await press("T-2-edit", { keystroke: "down" }));
    await press("T-2-edit", { is_held: true });
    assert.equal(h.part.form ?? null, null);
    assert.ok(await press("T-2-edit"));
    assert.equal(h.part.form.ticket.id, "T-2");
    await press("form-user");
    assert.equal(h.part.form.assignee, "user");
    await h.click("cancel");
    // A nested shortcut must not also open its row.
    assert.ok(await press("T-1-todo"));
    assert.equal(h.part.form ?? null, null);
    assert.ok(h.commands.some(c => c[2] === "set" && c[3] === "T-1"));
  }
});

// The Board on real files: the CLI output comes from h.items, the change signals from h.files.
async function idleBoard(items = [ticket(1, "todo")]) {
  const h = host();
  h.items = items;
  h.watch = { enabled: true, pending: 0, last_woken: null };
  h.files = { [boardFile]: JSON.stringify({ tickets: items }), [`${privateDir}/ticket-queue.json`]: "{}",
    [`${privateDir}/state.json`]: "{}", [eventsFile]: "{}" };
  h.boardReads = () => h.commands.filter(c => c[2] === "board").length;
  // Reads started during the given time, polled every 500 ms like the real views.
  h.during = async ms => {
    const before = h.boardReads();
    for (let t = 0; t < ms; t += 500) { h.now += 500; h.part.poll(h.cx); await h.render(); }
    return h.boardReads() - before;
  };
  await h.open("board");
  await h.during(2000);
  return h;
}

test("an idle Board leaves the CLI alone for 30 seconds, then reads everything again", async () => {
  const h = await idleBoard();
  assert.equal(await h.during(28000), 0);
  assert.equal(await h.during(4000), 1);
  assert.equal(await h.during(60000), 2);
});

test("a change in any file behind the Board shows at the next poll", async () => {
  for (const file of [boardFile, `${privateDir}/ticket-queue.json`, `${privateDir}/state.json`, eventsFile]) {
    const h = await idleBoard();
    h.files[file] = h.files[file].replace("{", "{ ");
    h.items = [ticket(1, "todo", { title: "Renamed" })];
    assert.equal(await h.during(2000), 1, file);
    assert.ok(h.labels.includes("Renamed"));
    assert.equal(await h.during(10000), 0);
    delete h.files[file];
    assert.ok(await h.during(2000) >= 1, file);
  }
});

test("a write is followed by a full read even when the files look unchanged", async () => {
  const h = await idleBoard([ticket(1, "backlog")]);
  h.items = [ticket(1, "todo")];
  const before = h.boardReads();
  await h.click("T-1-todo");
  assert.equal(h.boardReads(), before + 1);
  assert.equal(h.part.byId.get("T-1").status, "todo");
});

test("a file that cannot be read whole sends every poll back to the CLI", async () => {
  for (const file of [boardFile, `${privateDir}/ticket-queue.json`, `${privateDir}/state.json`, eventsFile])
    for (const bad of [new Error("denied"), '{"tickets": [{"id": "T-1", "ti']) {
      const h = await idleBoard();
      h.files[file] = bad;
      assert.equal(await h.during(10000), 5, `${file} ${bad}`);
      assert.ok(!h.part.error);
    }
  const h = await idleBoard();
  delete h.files[boardFile];
  assert.equal(await h.during(10000), 5);
});

test("a project without a ticket file stays quiet until the file appears", async () => {
  const h = await idleBoard([]);
  delete h.files[boardFile];
  await h.during(2000);
  assert.equal(await h.during(28000), 0);
  h.items = [ticket(1, "todo", { title: "First ticket" })];
  h.files[boardFile] = JSON.stringify({ tickets: h.items });
  assert.equal(await h.during(2000), 1);
  assert.ok(h.labels.includes("First ticket"));
  // The file can also appear between the look at the files and the command.
  const late = await idleBoard([]);
  delete late.files[boardFile];
  late.items = [ticket(1, "todo")];
  await late.during(2000);
  late.files[boardFile] = JSON.stringify({ tickets: late.items });
  assert.equal(await late.during(2000), 1);
});

test("time in doing is read again as each minute completes, and only while it runs", async () => {
  const start = new Date(Date.parse(today) + 300000 - 95000).toISOString();
  const history = [{ field: "status", from: "todo", to: "doing", at: start }];
  // 97 s in doing after the opening polls: minute 2 completes 23 s later.
  const h = await idleBoard([ticket(1, "doing", { created_at: earlier, history })]);
  assert.equal(await h.during(22000), 0);
  assert.equal(await h.during(2500), 1);
  const paused = [...history, { field: "paused", at: new Date(Date.parse(start) + 40000).toISOString() },
    { field: "resumed", at: new Date(Date.parse(start) + 80000).toISOString() }];
  // 40 s before the pause and 17 s after it: minute 1 completes 3 s later.
  const resumed = await idleBoard([ticket(1, "doing", { created_at: earlier, history: paused })]);
  assert.equal(await resumed.during(4000), 1);
  const held = await idleBoard([ticket(1, "doing", { created_at: earlier, history, paused_at: today })]);
  assert.equal(await held.during(27000), 0);
});

test("a deferred decision opens at local midnight without waiting for the next full read", async () => {
  const h = host();
  const midnight = new Date(h.now);
  midnight.setHours(24, 0, 0, 0);
  const idle = await idleBoard([ticket(4, "review", { decisions: [{ ...decision, status: "deferred", defer_until: "2099-01-01" }] })]);
  idle.now = midnight.getTime() - 10000;
  await idle.during(2000);
  assert.equal(await idle.during(7000), 0);
  assert.equal(await idle.during(3000), 1);
});

test("views of one project share a read, and a write outdates the one in flight", async () => {
  const h = await idleBoard(), other = h.newPart();
  h.now += 40000;
  const before = h.boardReads();
  h.part.poll(h.cx);
  other.poll(h.cx);
  await h.render();
  assert.equal(h.boardReads(), before + 1);
  assert.equal(other.text, h.part.text);
  h.now += 40000;
  other.poll(h.cx);
  h.part.startForm(h.part.byId.get("T-1"), h.cx);
  h.part.form.comment.set_value("Hi");
  h.part.postComment(h.cx);
  await h.render();
  assert.equal(h.boardReads(), before + 3);
});

async function dragBoard(items, setup = {}) {
  const h = Object.assign(host(), { items }, setup);
  await h.open("board");
  await h.resize({ width: 1200 * h.zoom });
  // The CLI's answer to a saved move.
  h.beforeSet = () => {
    const args = h.commands.at(-1), status = args.find(a => a.startsWith("--status=")).slice(9);
    if (!h.refusal && !h.saveError) h.items = h.items.map(t => t.id === args[3] ? { ...t, status } : t);
  };
  return h;
}

test("dragging a card to another column saves only its status, like the editor", async () => {
  for (const zoom of [0.56, 1, 1.5]) for (const boardWidth of ["auto", "default"]) {
    const h = await dragBoard([ticket(1, "backlog"), ticket(2, "todo", { paused_at: today })], { zoom });
    await h.click("width-" + boardWidth);
    if (boardWidth === "default") h.part.scroll.get("horizontal").offset = () => ({ x: 120, y: 0 });
    await h.press("T-2");
    assert.ok(!h.elements.has("director-tickets-lifted"));
    await h.move(h.column("doing"), 300);
    const lifted = h.elements.get("director-tickets-lifted");
    assert.ok(Math.abs(lifted.left - (h.column("doing") - 20)) < 0.01 && Math.abs(lifted.top - 280) < 0.01);
    assert.deepEqual([h.lit(), h.cards(), h.elements.has("director-tickets-ghost")], [["doing"], ["T-1"], true]);
    await h.drop(h.column("doing"), 300);
    assert.deepEqual(h.writes(), [["python3", "/app/mods/director/bin/director-ticket", "set", "T-2",
      "--root", "/repo", "--by", "user", "--json", "--if-revision", "opaque-1", "--status=doing",
      "--queue", "/app/data/director/ticket-queue.json"]]);
    assert.equal(h.part.byId.get("T-2").status, "doing");
    // It slides from the drop to its place.
    assert.ok(Math.abs(h.elements.get("director-tickets-move-T-2").top - 280) < 0.01);
    assert.ok(!h.elements.has("director-tickets-lifted") && !h.elements.has("director-tickets-ghost"));
    assert.ok(!h.elements.get("director-tickets-viewport").on_window_mouse_move);
  }
});

test("a press that barely moves stays a click, and a drag that ends on its card is not one", async () => {
  const h = await dragBoard([ticket(1, "backlog"), ticket(2, "todo")]);
  await h.press("T-2");
  await h.move(h.grab.x + 3, h.grab.y + 3);
  assert.ok(!h.elements.has("director-tickets-lifted"));
  await h.drop(h.grab.x + 3, h.grab.y + 3);
  await h.click("card-T-2");
  assert.ok(h.labels.includes("Edit T-2"));
  await h.click("cancel");
  await h.press("T-2");
  await h.move(h.grab.x + 60, h.grab.y);
  assert.ok(h.elements.has("director-tickets-lifted"));
  await h.drop(h.grab.x, h.grab.y);
  await h.click("card-T-2");
  assert.ok(!h.elements.has("director-tickets-drawer"));
  assert.deepEqual(h.writes(), []);
  await h.press("T-2");
  await h.drop(h.grab.x, h.grab.y);
  await h.click("card-T-2");
  assert.ok(h.elements.has("director-tickets-drawer"));
});

test("a press on a control of the card never starts a drag", async () => {
  const h = await dragBoard([ticket(1, "backlog", { ci: { state: "pending" } })]);
  let stopped = 0;
  h.cx.stop_propagation = () => { stopped++; };
  const card = h.elements.get("director-tickets-card-T-1");
  // The third one holds the menu, whose popup keeps its trigger to itself here.
  const own = descendants(card).filter(n => n.on_mouse_down && n !== card);
  for (const id of ["T-1-todo", "T-1-ci-card"])
    assert.ok(own.some(n => descendants(n).includes(h.elements.get("director-tickets-" + id))), id);
  for (const n of own) n.on_mouse_down({}, h.cx);
  assert.equal(stopped, 3);
});

test("Esc, a drop outside the columns, a lost release and a lost window cancel a drag without a write", async () => {
  const cancel = {
    esc: h => h.keys.get("director-tickets-viewport")({ key: "escape" }, h.cx),
    outside: h => h.drop(h.column("doing"), -10),
    home: h => h.drop(h.column("todo"), 500),
    release: h => h.move(h.column("doing"), 300, null),
    window: h => {
      const step = () => h.timers.filter(t => t.ms === 200).at(-1).fn(h.cx);
      step();
      h.active = false;
      step();
    },
    list: h => h.click("view-list"),
    narrow: h => h.resize({ width: 500 }),
    close: h => h.part.close(),
  };
  for (const [name, action] of Object.entries(cancel)) for (const reducedMotion of [false, true]) {
    const h = await dragBoard([ticket(1, "backlog"), ticket(2, "todo")], { reducedMotion });
    await h.press("T-2");
    await h.move(h.column("doing"), 300);
    assert.ok(h.part.drag.active);
    await action(h);
    assert.ok(!h.part.drag && !h.part.landing, name);
    assert.equal(Boolean(h.part.move), !reducedMotion && !["list", "narrow", "close"].includes(name), name);
    if (name === "close") continue;
    h.draw();
    assert.ok(!h.elements.has("director-tickets-lifted") && !h.elements.has("director-tickets-ghost"));
    assert.deepEqual(h.writes(), [], name);
  }
});

test("Blocked and Canceled ask for the comment first, and Cancel puts the card back", async () => {
  const h = await dragBoard([ticket(1, "backlog"), ticket(2, "todo"), ticket(3, "canceled")]);
  const drag = async () => {
    await h.press("T-2");
    await h.move(h.column("blocked"), 300);
    await h.drop(h.column("blocked"), 300);
  };
  await drag();
  assert.ok(h.labels.includes("Move T-2 to Blocked") && h.labels.includes("Add a comment to mark this ticket blocked"));
  assert.ok(h.elements.has("director-tickets-lifted") && !h.clicks.has("director-tickets-move-save"));
  assert.equal(h.part.locked, "Finish editing the current ticket first");
  await h.click("move-cancel");
  assert.ok(!h.part.prompt && !h.part.landing && h.part.move);
  assert.deepEqual(h.writes(), []);
  await drag();
  h.part.prompt.comment.set_value(" Waiting for the API key ");
  const esc = async () => { h.keys.get("director-tickets-move-prompt")({ key: "escape" }, h.cx); await h.render(); };
  await esc();
  assert.ok(h.labels.includes("Discard changes? Press Esc again to discard them."));
  h.saveError = "Disk full";
  h.part.prompt.comment.submit();
  await h.render();
  assert.ok(h.labels.includes("Disk full") && h.labels.includes("Retry"));
  assert.equal(h.part.prompt.comment.value(), " Waiting for the API key ");
  h.saveError = null;
  await h.click("move-save");
  const set = h.writes().at(-1);
  assert.ok(set.includes("--comment=Waiting for the API key") && set.includes("--status=blocked"));
  assert.ok(!h.part.prompt && !h.part.landing && h.part.byId.get("T-2").status === "blocked");
});

const liveFix = { address: "t9", name: devTerminalName("fix"), state: "live", status: "working", created_ms: 1,
  labels: { "director.role": "dev", "director.project": "/repo", "director.task": "fix", "director.slug": "fix" } };

test("dropping a ticket with a live dev on Done asks the editor's question, even if the dev just started", async () => {
  for (const late of [false, true]) {
    const h = await dragBoard([ticket(2, "review", { assignee: "dev", dev: "fix" }), ticket(4, "done")]);
    await h.click("done");
    if (!late) h.terminals = [liveFix];
    await h.press("T-2");
    await h.move(h.column("done"), 300);
    if (late) {
      const read = h.part.readTicket.bind(h.part);
      h.part.readTicket = async id => { h.terminals = [liveFix]; return read(id); };
    }
    await h.drop(h.column("done"), 300);
    assert.ok(h.labels.some(s => /^Close T-2\? .+ keeps running$/.test(s)));
    assert.deepEqual(h.writes(), []);
    await h.click("move-save");
    assert.equal(h.writes().length, 1);
    assert.equal(h.part.byId.get("T-2").status, "done");
  }
});

test("a ticket that moved meanwhile stays where it is and says so", async () => {
  const message = "T-2 already left the todo. Nothing was changed.";
  // Seen by a poll during the drag.
  let h = await dragBoard([ticket(1, "backlog"), ticket(2, "todo")]);
  await h.press("T-2");
  await h.move(h.column("doing"), 300);
  h.items = [ticket(1, "backlog"), ticket(2, "review")];
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(!h.part.drag && h.labels.includes(message));
  assert.deepEqual([h.part.byId.get("T-2").status, h.writes()], ["review", []]);
  // Between two polls, at the drop.
  h = await dragBoard([ticket(1, "backlog"), ticket(2, "todo")]);
  await h.press("T-2");
  await h.move(h.column("doing"), 300);
  h.items = [ticket(1, "backlog"), ticket(2, "review")];
  await h.drop(h.column("doing"), 300);
  assert.ok(h.labels.includes(message) && !h.part.landing);
  assert.deepEqual([h.part.byId.get("T-2").status, h.writes()], ["review", []]);
  // Between the check and the write.
  h = await dragBoard([ticket(1, "backlog"), ticket(2, "todo")]);
  h.beforeSet = () => { h.revision = "opaque-2"; };
  await h.press("T-2");
  await h.move(h.column("doing"), 300);
  await h.drop(h.column("doing"), 300);
  assert.ok(h.labels.includes("Ticket changed meanwhile. Nothing was changed."));
  assert.deepEqual([h.part.byId.get("T-2").status, h.writes().length, h.part.landing], ["todo", 1, null]);
  // Gone from the Board.
  h = await dragBoard([ticket(1, "backlog"), ticket(2, "todo")]);
  await h.press("T-2");
  await h.move(h.column("doing"), 300);
  h.items = [ticket(1, "backlog")];
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(!h.part.drag && h.labels.includes("T-2 is no longer on this Board."));
});

test("a poll during a drag updates the card without dropping, doubling or freezing it", async () => {
  const h = await dragBoard([ticket(1, "backlog"), ticket(2, "todo")]);
  await h.press("T-2");
  await h.move(h.column("doing"), 300);
  h.items = [ticket(1, "backlog"), ticket(2, "todo", { title: "Renamed" }), ticket(7, "todo")];
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(h.part.drag && h.labels.includes("Renamed"));
  assert.deepEqual(h.cards(), ["T-1", "T-7"]);
  await h.move(h.column("review"), 200);
  assert.deepEqual(h.lit(), ["review"]);
  await h.drop(h.column("review"), 200);
  assert.equal(h.part.byId.get("T-2").status, "review");
});

test("a Board that cannot be edited refuses a drag with the reason, before the drop", async () => {
  const h = await dragBoard([ticket(1, "backlog"), ticket(2, "todo")]);
  await h.click("new");
  h.part.directorFocus.get("director-tickets-drag").focus = () => assert.fail("the form keeps the keyboard");
  await h.press("T-2");
  await h.move(h.column("doing"), 300);
  assert.ok(h.labels.includes("Finish editing the current ticket first"));
  assert.ok(!h.elements.has("director-tickets-lifted") && h.cards().includes("T-2"));
  await h.drop(h.column("doing"), 300);
  assert.ok(!h.elements.has("director-tickets-drag-hint"));
  h.part.directorFocus.get("director-tickets-drag").focus = () => {};
  await h.click("cancel");
  // The tickets become unreadable during the drag: every other column dims and the drop does nothing.
  await h.press("T-2");
  await h.move(h.column("doing"), 300);
  h.part.error = "Cannot read tickets.json";
  h.draw();
  assert.ok(h.labels.includes("Wait until tickets can be read again"));
  assert.deepEqual([h.lit(), h.elements.get("director-tickets-group-doing").opacity, h.elements.get("director-tickets-group-todo").opacity],
    [[], 0.45, undefined]);
  await h.drop(h.column("doing"), 300);
  assert.deepEqual(h.writes(), []);
});

test("a drag redraws at most about 30 times a second and always shows the last position", async () => {
  const h = await dragBoard([ticket(1, "backlog"), ticket(2, "todo")]);
  await h.press("T-2");
  await h.move(h.column("doing"), 300);
  let draws = 0;
  h.cx.notify = () => { draws++; };
  const move = h.elements.get("director-tickets-viewport").on_window_mouse_move;
  for (let i = 1; i <= 100; i++) { h.now += 1; move(h.pointer(h.column("doing"), 300 + i), h.cx); if (h.part.drag.waiting && i % 34 === 0) h.timers.at(-1).fn(h.cx); }
  assert.ok(draws >= 2 && draws <= 4, String(draws));
  assert.ok(h.timers.filter(t => t.ms <= 34).length <= 4);
  h.timers.at(-1).fn(h.cx);
  h.draw();
  assert.equal(h.elements.get("director-tickets-lifted").top, 380);
});

test("a drag near the edges scrolls a tall column and the columns of the default width", async () => {
  const h = await dragBoard([ticket(1, "backlog"), ...[2, 3, 4, 5, 6, 7].map(n => ticket(n, "doing"))]);
  await h.click("width-default");
  const doing = h.part.scroll.get("doing"), across = h.part.scroll.get("horizontal"), jumps = [];
  Object.assign(doing, { viewport_size: () => ({ height: 400 }), scroll_to_item: i => jumps.push(["doing", i]) });
  across.scroll_to_item = i => jumps.push(["across", i]);
  for (const s of ["backlog", "review"]) h.part.scroll.get(s).viewport_size = () => ({ height: 400 });
  const step = () => h.timers.filter(t => t.ms === 200).at(-1).fn(h.cx);
  await h.press("T-1");
  await h.move(h.column("doing"), 440);
  step(); // cards of 152 px and gaps of 8: the third one is cut at 400
  doing.offset = () => ({ x: 0, y: 200 });
  await h.move(h.column("doing"), 60);
  step();
  await h.move(1190, 200);
  step();
  across.offset = () => ({ x: 372, y: 0 });
  await h.move(10, 200);
  step();
  assert.deepEqual(jumps, [["doing", 2], ["doing", 1], ["across", 3], ["across", 1]]);
});

test("stacked cards and List rows do not drag, and the card menu moves a ticket to any status", async () => {
  const h = await dragBoard([ticket(1, "backlog"), ticket(2, "todo")]);
  await h.resize({ width: 500 });
  h.elements.get("director-tickets-card-T-2").on_mouse_down({ position: { x: 5, y: 5 }, local_position: { x: 5, y: 5 },
    bounds: { width: 300, height: 150 } }, h.cx);
  assert.ok(!h.part.drag);
  for (const width of [500, 1200]) {
    await h.resize({ width });
    h.items = [ticket(1, "backlog"), ticket(2, "todo")];
    h.part.lastAt = null; h.part.refresh(h.cx);
    await h.render();
    await h.click("T-2-more");
    await h.click("menu-move");
    assert.deepEqual([...h.clicks.keys()].filter(k => k.includes("menu-to-")).map(k => k.split("menu-to-")[1]),
      ["backlog", "doing", "blocked", "review", "done", "canceled"]);
    assert.ok([...h.clicks.keys()].filter(k => k.includes("menu-to-")).every(k => h.keys.has(k)));
    await h.click("menu-to-review");
    assert.ok(h.writes().at(-1).includes("--status=review"));
    assert.equal(h.part.byId.get("T-2").status, "review");
  }
  await h.click("T-1-more");
  await h.click("menu-move");
  await h.click("menu-to-blocked");
  assert.ok(h.labels.includes("Move T-1 to Blocked"));
});

test("a ticket names its teammate, and only a project with a team offers the choice", async () => {
  const h = host();
  h.items = [ticket(1, "doing", { assignee: "dev", dev: "fix", dev_number: 2, member: "mia" }), ticket(2, "todo", { assignee: "dev" })];
  await h.open("board");
  await h.click("card-T-2");
  assert.ok(!h.labels.includes("Teammate"));
  await h.click("cancel");

  // The terminal says who runs, the ticket who should.
  h.live.get("fix").member = "mia";
  const file = (members, retired = []) => ({ [h.teamPath("/repo")]: JSON.stringify({ revision: 1, members, retired }) });
  const mia = { id: "mia", name: "Mia", role: "Frontend" }, sam = { id: "sam", name: "Sam", role: "Backend", active: false };
  h.teams = file([mia, sam]);
  h.now += 40000;
  h.part.poll(h.cx);
  await h.render();
  assert.ok(h.labels.some(text => text.startsWith("Mia · ")), h.labels.join("|"));
  await h.click("card-T-2");
  assert.ok(h.labels.includes("Teammate") && h.labels.includes("Lead decides"));
  assert.ok(!h.clicks.has("director-tickets-member-sam"));
  for (const id of ["", "mia"]) assert.ok(h.part.form.directorFocus.has("director-tickets-member-" + id), "Tab keeps its place on every teammate");
  await h.click("member-mia");
  await h.click("save");
  assert.ok(h.commands.some(c => c[2] === "set" && c.includes("--member=mia")));

  h.teams = file([sam], [{ id: "mia", name: "Mia" }]);
  h.now += 40000;
  h.part.poll(h.cx);
  await h.render();
  assert.ok(h.labels.some(text => text.startsWith("Mia · ")));
});
