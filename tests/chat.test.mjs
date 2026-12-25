// The Chat page against a fake director-chat that follows CONTRACT.md, "Agent chat".
import test from "node:test";
import assert from "node:assert/strict";
import { palette } from "../mods/director/director.js";
import { directorHost } from "./director-host.js";
import { strict } from "./helpers/strict.mjs";

// An element records its calls: node.calls.id holds the arguments of .id(...), node.kids the drawn children.
function element(...args) {
  const node = { calls: {}, keys: [], kids: args.filter(arg => arg?.kids) };
  const proxy = strict(node, { get(_, key) {
    if (key in node || typeof key === "symbol" || key === "then") return node[key];
    return (...values) => {
      if (key === "child" || key === "content") node.kids.push(values[0]);
      else if (key === "children") node.kids.push(...values[0]);
      else node.calls[key] = values;
      if (key === "on_key_down") node.keys.push(values[0]);
      return proxy;
    };
  } });
  return proxy;
}
const walk = node => node?.kids ? [node, ...node.kids.flatMap(walk)] : [node];
const texts = node => walk(node).filter(item => typeof item === "string" || typeof item === "number").map(String);
// A key pressed in the element with this ID goes up to the page until something stops it. Returns whether something did.
const press = (root, id, key, mods = {}) => {
  const above = (node, path) => node?.calls?.id?.[0] === id ? [node, ...path] : (node?.kids || []).map(kid => above(kid, [node, ...path])).find(Boolean);
  const names = { platform: "cmd" }, on = Object.keys(mods);
  const e = { key, keystroke: [...on.map(name => names[name] || name), key].join("-"), key_char: key.length === 1 && !on.length ? key : null, modifiers: mods, is_held: false };
  let stopped = false;
  for (const el of above(root, []) || assert.fail(id + " is not drawn")) {
    for (const run of el.keys) run(e, { ...cx, stop_propagation() { stopped = true; } });
    if (stopped) return true;
  }
  return false;
};
const byId = (node, id) => walk(node).find(item => item?.calls?.id?.[0] === id);

class State {
  constructor({ value = "", placeholder }) { Object.assign(this, { text: value, placeholder, on_: {}, at: 0 }); }
  static new(options) { return new State(options); }
  value() { return this.text; }
  set_value(text) { this.text = text; this.at = 0; }
  set_selected_range({ end }) { this.at = end; }
  selected_range() { return { start: this.at, end: this.at }; }
  set_auto_grow() {}
  type(text) { this.text = text; this.at = text.length; this.on_.change?.(null, cx); }
  submit(event = {}) { this.on_.submit?.(event, cx); }
  on(name, run) { this.on_[name] = run; }
  focus() { State.focused = this; this.on_.focus?.(null, cx); }
  blur() { this.on_.blur?.(null, cx); }
  release() { this.released = true; }
}
// end: whether the last row is in sight. to: the row asked for.
class Scroll {
  static new() { return new Scroll(); }
  constructor() { this.end = true; this.to = null; }
  offset() { return { x: 0, y: this.end ? 500 : 0 }; }
  viewport_size() { return { width: 700, height: 500 }; }
  content_size() { return { width: 700, height: 1000 }; }
  scroll_to_item(row) { this.to = row; }
  release() { this.released = true; }
}
let jobs = [], timers = [], notified = 0, copied = null;
const handle = () => ({ focus() {}, release() {} });
const cx = { notify() { notified++; }, focus_handle: handle, timer: { after(_ms, run) { timers.push(run); } }, stop_propagation() {}, sleep: async () => {},
  write_to_clipboard(text) { copied = text; }, spawn(run) { jobs.push(Promise.resolve().then(() => run(cx))); } };
const settle = async () => { while (jobs.length) { const now = jobs; jobs = []; await Promise.all(now); } };

const T0 = new Date(2026, 11, 8, 10, 0).getTime();
const PEOPLE = { user: { id: "user" }, lead: { id: "lead" }, mia: { id: "dev:auth", name: "Mia", number: 1, member: "mia" }, two: { id: "dev:docs", name: null, number: 2 } };
const AGENTS = [{ id: "lead", handle: "lead", label: "Lead", state: "idle", ticket: null },
  { id: "dev:auth", slug: "auth", handle: "mia", number_handle: "dev-1", name: "Mia", member: "mia", number: 1, label: "Mia · Dev #1", state: "working", ticket: { id: "T-4" } },
  { id: "dev:docs", slug: "docs", handle: "dev-2", number_handle: "dev-2", name: null, number: 2, label: "Dev #2", state: "idle", ticket: null }];
const said = (n, from, text, extra = {}) => ({ messageId: "m" + n, role: from === "user" ? "ROLE_USER" : "ROLE_AGENT", parts: [{ text }],
  metadata: { n, chat: "C-1", at: T0 + n * 60000, from: { id: PEOPLE[from].id, name: from }, ...extra } });

function host(logs = {}, chats = {}) {
  const h = { logs, calls: [], opened: [], fail: () => null, agents: AGENTS, rev: 1, reads: 0 };
  h.chats = Object.keys(logs).map(id => ({ id, title: "About " + id, ticket: null, state: "open", by: "dev:auth", updated_at: T0, closed_at: null, closed_by: null,
    held: null, unread: 0, asks: false, people: [PEOPLE.mia, PEOPLE.two], ...chats[id] }));
  const shape = c => ({ ...c, messages: logs[c.id].length });
  h.say = (id, ...args) => { logs[id].push(said(logs[id].length + 1, ...args)); h.chats.find(c => c.id === id).unread++; h.rev++; };
  h.exec = async (command, argv) => {
    assert.equal(command, "env");
    assert.deepEqual(argv.slice(argv.indexOf("--root"), argv.indexOf("--json") + 1), ["--root", "/work/acme-shop", "--json"]);
    const [verb, id, ...rest] = argv.slice(argv.indexOf("--json") + 1);
    h.calls.push([verb, id, ...rest].filter(arg => arg !== undefined));
    const failed = h.fail(verb);
    if (failed) return { code: 4, stdout: "", stderr: `director-chat: ${failed}\n` };
    const chat = h.chats.find(c => c.id === id), done = result => ({ code: 0, stdout: JSON.stringify(result), stderr: "" });
    if (verb === "list") return done(h.chats.map(shape));
    if (verb === "agents") return done(h.agents);
    if (verb === "read") {
      if (chat.unread) h.rev++;
      chat.unread = 0;
      chat.asks = false;
      return done({ chat: shape(chat), messages: logs[id].filter(m => m.metadata.n > Number(rest[1])) });
    }
    h.rev++;
    if (verb === "open") {
      const made = { id: "C-9", title: argv.at(-1), state: "open", people: [PEOPLE.user, PEOPLE.lead], unread: 0, held: null, updated_at: T0, ticket: null };
      logs["C-9"] = [said(1, "user", "", { event: "opened", who: ["lead"] })];
      h.chats.push(made);
      return done({ chat: shape(made), woken: ["lead"], asleep: [] });
    }
    if (verb === "send") { logs[id].push(said(logs[id].length + 1, "user", argv.at(-1))); chat.held = null; }
    if (verb === "close") Object.assign(chat, { state: "closed", closed_at: T0, closed_by: "user" });
    if (verb === "reopen") chat.state = "open";
    return done({ chat: shape(chat), message: logs[id].at(-1), woken: [], asleep: h.asleep || [] });
  };
  Object.assign(h, directorHost(element, () => null, { height: 800, zoom: 1 }, { ui: { InputState: State, TextareaState: State }, ScrollHandle: Scroll,
    exec: (...args) => h.exec(...args), readTextFile: async path => {
      if (!path.includes("/chat/")) return null;
      h.reads++;
      return h.chats.length || h.rev > 1 ? `revision ${h.rev}` : null;
    } }));
  h.part = new h.ChatPart("/work/acme-shop", { openItem: target => h.opened.push(target), boardFolder: "/work/acme-shop" });
  h.t = h.directorTheme(palette("dark"));
  h.draw = () => h.part.render(h.t, cx);
  h.tick = async () => { h.part.lastAt = null; h.part.poll(cx); await settle(); return h.draw(); };
  h.click = async id => {
    const el = byId(h.draw(), id);
    assert.ok(el?.calls.on_click, id + " answers a click");
    el.calls.on_click[0]({}, cx);
    await settle();
    return h.draw();
  };
  // The list reports the clicks of its rows, "r" and the ID, and of its headers, "g" and the group.
  h.pick = async name => {
    byId(h.draw(), "chat-rows").calls.on_item_click[0](name, cx);
    await settle();
    return h.draw();
  };
  h.press = async (id, ...key) => { const taken = press(h.draw(), id, ...key); await settle(); return taken; };
  h.size = width => { h.draw().calls.on_size_change[0]({ width }, cx); return h.draw(); };
  h.ran = verb => h.calls.filter(call => call[0] === verb);
  return h;
}
const talk = () => ({ "C-1": [said(1, "mia", "", { event: "opened", who: ["dev:docs"] }), said(2, "mia", "Hi"), said(3, "two", "Hello")] });

test("the page runs nothing without a conversation and says what it is for", async () => {
  const h = host();
  h.part.poll(cx);
  assert.ok(texts(h.draw()).includes("Loading conversations…"));
  await settle();
  const root = h.draw();
  assert.ok(texts(root).includes("No conversations yet"));
  assert.ok(texts(root).some(text => text.includes("Your lead and devs ask each other things here")));
  assert.ok(byId(root, "chat-new"));
  assert.deepEqual(h.calls, []);
});

test("one file is compared per tick and a command only runs after a change", async () => {
  const h = host(talk());
  await h.tick();
  assert.deepEqual(h.calls.map(call => call[0]), ["list", "read"]);
  await h.tick();
  await h.tick();
  assert.equal(h.calls.length, 2);
  assert.equal(h.reads, 3);
  h.part.poll(cx); // two seconds are not over
  await settle();
  assert.equal(h.reads, 3);
  h.say("C-1", "two", "One more");
  await h.tick();
  assert.deepEqual(h.calls.slice(2), [["list", "--all"], ["read", "C-1", "--after", "3"]], "only what is new");
  await h.tick();
  await h.tick();
  assert.equal(h.calls.length, 5, "reading it changed the file once");
  assert.ok(texts(h.draw()).includes("One more"));
});

test("a refused command shows its reason, keeps the page and waits for a change or a new try", async () => {
  const h = host(talk());
  h.fail = () => "invalid conversations file";
  let root = await h.tick();
  assert.ok(texts(root).includes("invalid conversations file"));
  await h.tick();
  assert.equal(h.calls.length, 1);
  h.fail = () => null;
  root = await h.click("chat-retry");
  assert.ok(texts(root).includes("Hello"));
  h.fail = () => "busy";
  h.rev++;
  root = await h.tick();
  assert.ok(texts(root).includes("Hello") && texts(root).some(text => text.includes("busy")));
});

test("what waits for the user comes first, then what is new, and closed ones stay reachable", async () => {
  const rows = Object.fromEntries(["C-1", "C-2", "C-3", "C-4", "C-5"].map(id => [id, talk()["C-1"]]));
  const h = host(rows, { "C-1": { updated_at: T0 + 9 }, "C-2": { unread: 2 }, "C-3": { state: "closed" },
    "C-4": { held: { reason: "agents", limit: 20, ids: ["dev:auth"] } }, "C-5": { unread: 1, asks: true, updated_at: T0 + 1 } });
  h.part.selected = "C-1";
  h.part.width = 1200;
  const { sections } = h, keys = (kept = null) => sections(h.chats, kept).map(s => [s.key, ...s.items.map(c => c.id)]);
  assert.deepEqual(keys(), [["you", "C-5", "C-4"], ["new", "C-2"], ["open", "C-1"], ["closed", "C-3"]]);
  h.part.selected = null;
  let root = await h.tick();
  assert.equal(h.part.selected, "C-5", "the first one that waits is opened");
  assert.deepEqual(keys(h.part.kept)[0], ["you", "C-5", "C-4"], "reading it does not move it under the pointer");
  assert.ok(texts(root).includes("Paused") && texts(root).includes("2 new"));
  assert.ok(!byId(root, "chat-rows-r-C-3"));
  root = await h.pick("gclosed");
  root = await h.pick("rC-3");
  assert.ok(byId(root, "chat-reopen") && !byId(root, "chat-send"));
  assert.deepEqual(keys(h.part.kept), [["you", "C-4"], ["new", "C-2"], ["open", "C-1", "C-5"], ["closed", "C-3"]]);
});

test("messages are grouped by speaker and time, with days, news and events between them", () => {
  const h = host(), late = said(5, "mia", "Later");
  late.metadata.at = T0 + 40 * 60000;
  const next = said(6, "two", "Tomorrow");
  next.metadata.at = T0 + 26 * 3600000;
  const rows = h.rowsOf([said(1, "mia", "", { event: "opened" }), said(2, "mia", "a"), said(3, "mia", "b"), said(4, "two", "@user c", { who: ["user"] }), late, next], { fresh: 4 });
  assert.deepEqual(rows.map(row => row.kind + (row.items ? row.items.length : "")),
    ["day", "event", "group2", "new", "group1", "event", "group1", "day", "group1"]);
  assert.equal(rows[5].event, "joined");
  assert.deepEqual(h.rowsOf([said(1, "mia", "a"), said(2, "mia", "b")], { from: 1 }).map(row => row.kind), ["earlier", "day", "group"]);
  assert.equal(h.dayName(T0, T0 + 1000), "Today");
  assert.equal(h.dayName(T0, T0 + 86400000), "Yesterday");
  assert.equal(h.dayName(T0, T0 + 3 * 86400000), "Dec 8");
  assert.equal(h.dayName(T0, T0 + 200 * 86400000), "Dec 8, 2026");
});

test("a message is only ever text", async () => {
  const text = "# Title\n<b>x</b> [go](herdr://settings) https://example.com ![p](file:///etc/hosts)\n\u202eev\u061cil\u202c \u001b[31mred\u0000";
  const h = host({ "C-1": [said(1, "mia", text)] }, { "C-1": { title: "<i>A</i>\n\u202eB", ticket: "T-4" } });
  const root = await h.tick(), shown = texts(root);
  assert.ok(shown.includes("# Title") && shown.includes("<b>x</b> [go](herdr://settings) https://example.com ![p](file:///etc/hosts)"));
  assert.ok(shown.includes("evil [31mred") && shown.includes("<i>A</i> B"));
  const inside = walk(byId(root, "chat-messages-C-1")).filter(el => el?.calls);
  assert.ok(!inside.some(el => el.calls.on_click), "nothing in a message can be clicked");
  await h.click("chat-ticket");
  assert.deepEqual(h.opened, [{ id: "T-4", folder: "/work/acme-shop" }]);
});

test("code stays as written, can be copied, and mentions stand out", async () => {
  const code = "Look:\n```js\nconst a = 1;\n\n  @mia <b>\n```\nand `x @two` for @mia, @user and @nobody. me@mia.test";
  const h = host({ "C-1": [said(1, "two", code)] });
  assert.deepEqual(h.blocks(code).map(b => [Boolean(b.code), b.lines]), [[false, ["Look:"]], [true, ["const a = 1;", "", "  @mia <b>"]],
    [false, ["and `x @two` for @mia, @user and @nobody. me@mia.test"]]]);
  assert.deepEqual(h.blocks("```\nnever closed").map(b => b.lines), [["never closed"]]);
  const words = h.pieces(h.blocks(code)[2].lines[0], h.handlesOf({ people: [PEOPLE.mia, PEOPLE.two] }));
  assert.deepEqual(words.flat().filter(piece => piece.kind).map(piece => [piece.kind, piece.text]),
    [["code", "x"], ["code", "@two"], ["mention", "@mia"], ["you", "@you"]]);
  assert.deepEqual(words.map(word => word.map(piece => piece.text).join("")).join(" "), "and x @two for @mia, @you and @nobody. me@mia.test");
  assert.equal(h.pieces("no mention", new Set()), null);
  assert.equal(h.excerpt("```\nx\n```"), "Code");
  await h.tick();
  const root = await h.click("chat-copy-1-1");
  assert.equal(copied, "const a = 1;\n\n  @mia <b>");
  assert.ok(texts(root).includes("Copied"));
});

test("each conversation keeps its draft, over a page change too", async () => {
  const h = host({ ...talk(), "C-2": talk()["C-1"] });
  await h.tick();
  const first = h.part.selected, other = first === "C-1" ? "C-2" : "C-1";
  h.part.composer.type("Not sent yet");
  await h.pick("r" + other);
  assert.equal(h.part.composer.value(), "");
  h.part.composer.type("Another one");
  await h.pick("r" + first);
  assert.equal(h.part.composer.value(), "Not sent yet");
  h.part.close();
  const next = new h.ChatPart("/work/acme-shop", {});
  h.part = next;
  await h.tick();
  await h.pick("r" + other);
  assert.equal(next.composer.value(), "Another one");
  next.composer.type("");
  await h.pick("r" + first);
  next.composer.type("");
  next.keepDraft();
});

test("a message being written survives the page closing under it", async () => {
  const h = host(talk());
  await h.tick();
  h.part.composer.type("Half a thou");
  h.part.close();
  h.part = new h.ChatPart("/work/acme-shop", {});
  await h.tick();
  assert.equal(h.part.composer.value(), "Half a thou");
  h.part.composer.type("");
  h.part.keepDraft();
});

test("Cmd or Ctrl with Enter sends once, Enter alone does not, and a refusal keeps the text", async () => {
  const h = host(talk());
  await h.tick();
  const { composer } = h.part;
  assert.equal(byId(h.draw(), "chat-send").calls.on_click, undefined, "nothing to send");
  composer.type("--help @mia");
  composer.submit({});
  await settle();
  assert.equal(h.ran("send").length, 0);
  h.fail = verb => verb === "send" && "C-1 is closed.";
  composer.submit({ secondary: true });
  await settle();
  assert.equal(composer.value(), "--help @mia");
  assert.ok(texts(h.draw()).includes("C-1 is closed."));
  h.fail = () => null;
  h.asleep = ["dev:auth"];
  composer.submit({ secondary: true });
  assert.ok(press(h.draw(), "chat-composer", "enter", { platform: true }), "the same press, seen by the page");
  await settle();
  assert.deepEqual(h.ran("send").slice(1), [["send", "C-1", "--", "--help @mia"]]);
  assert.equal(h.ran("read").length, 1, "the answer of send already has the message");
  assert.deepEqual(h.part.log.items.map(m => m.metadata.n), [1, 2, 3, 4]);
  assert.equal(composer.value(), "");
  const shown = texts(h.draw());
  assert.ok(shown.includes("Mia is not running, so nobody will answer yet."));
  assert.ok(shown.includes("You"));
});

test("an @ offers who can be reached, by keyboard or pointer, while the composer keeps the keyboard", async () => {
  const h = host(talk());
  await h.tick();
  const { part } = h, { composer } = part, names = () => h.menuOpen(part) === "chat-mention" ? part.offered.map(item => item.handle) : null;
  composer.focus();
  composer.type("Hello @");
  await settle();
  assert.deepEqual(names(), ["lead", "mia", "dev-2", "all"]);
  assert.equal(State.focused, composer);
  h.draw();
  assert.ok(await h.press("chat-composer", "up"));
  h.draw();
  assert.ok(await h.press("chat-composer", "tab"));
  assert.equal(composer.value(), "Hello @all ", "up from the first goes to the last");
  composer.type("Hello @m");
  assert.deepEqual(names(), ["mia"]);
  h.draw();
  composer.type("Hello @m\n"); // Enter
  await settle();
  assert.equal(composer.value(), "Hello @mia ");
  assert.equal(composer.at, 11);
  composer.type("Hello @mia @de");
  await settle();
  const row = walk(h.draw()).find(el => el?.calls?.role?.[0] === "menu_item" && texts(el).includes("@dev-2"));
  row.calls.on_click[0]({}, cx);
  await settle();
  assert.equal(composer.value(), "Hello @mia @dev-2 ");
  assert.equal(h.mentionAt("mail me@mia", 11), null);
  assert.equal(h.ran("agents").length, 1, "asked once for a while");
  h.agents = [...AGENTS, { ...AGENTS[1], id: "dev:cart", number: 3, number_handle: "dev-3" }];
  part.agentsAt = 0;
  composer.type("@mi");
  await settle();
  assert.deepEqual(names(), ["dev-1", "dev-3"], "two devs of one teammate go by number");
  assert.ok(await h.press("chat-composer", "escape"));
  assert.equal(names(), null);
  composer.type("@nobody");
  await settle();
  assert.equal(names(), null);
  composer.type("");
});

test("the arrows follow the list, Esc goes back, and letters typed here never reach the page around it", async () => {
  const h = host({ ...talk(), "C-2": talk()["C-1"] }, { "C-1": { updated_at: T0 + 1 } }), { part } = h;
  part.width = 1200;
  await h.tick();
  assert.equal(part.selected, "C-1");
  assert.ok(await h.press("chat-page", "down"));
  assert.equal(part.selected, "C-2", "beside the list, the conversation follows");
  assert.equal(byId(h.draw(), "chat-rows-r-C-2-fill").calls.bg[0], h.t.selected);
  part.composer.focus();
  assert.ok(!await h.press("chat-composer", "c"));
  assert.equal(part.owner.directorTyped.key, "c");
  assert.ok(!await h.press("chat-composer", "down"), "the arrows stay in the text");
  part.composer.blur();
  part.owner.directorTyped = null;
  assert.ok(!await h.press("chat-page", "c"));
  assert.equal(part.owner.directorTyped, null, "a letter pressed on the page is for the application");
  h.size(700);
  assert.ok(await h.press("chat-page", "escape"));
  assert.equal(part.selected, null);
  await h.press("chat-page", "up");
  assert.equal(part.selected, null, "on a narrow page the arrows only move");
  assert.ok(await h.press("chat-page", "enter"));
  assert.equal(part.selected, "C-1");
  part.setMode("close", cx);
  assert.ok(await h.press("chat-page", "escape"));
  assert.deepEqual([part.mode, part.selected], [null, "C-1"]);
});

test("new messages leave a reader in place and follow one who is at the end", async () => {
  const h = host(talk());
  await h.tick();
  const { log } = h.part;
  assert.equal(log.scroll.to, log.rows.length, "opens on the last message");
  log.scroll.end = false;
  log.scroll.to = null;
  timers.splice(0).forEach(run => run(cx));
  assert.equal(log.scroll.to, log.rows.length, "Herdr dropped the request: it is made again");
  timers = [];
  log.scroll.to = null;
  h.say("C-1", "two", "While you read");
  let root = await h.tick();
  assert.equal(log.scroll.to, null);
  assert.ok(texts(root).includes("1 new message ↓"));
  root = await h.click("chat-below");
  assert.equal(log.scroll.to, log.rows.length);
  assert.ok(!byId(root, "chat-below"));
  log.scroll.end = true;
  h.say("C-1", "two", "At the end");
  await h.tick();
  assert.equal(log.scroll.to, log.rows.length);
  await h.tick(); // reading it changed the file
  const before = notified;
  await h.tick();
  assert.equal(notified, before, "nothing is drawn again when nothing changed");
});

test("a long conversation starts with its last messages", async () => {
  const h = host({ "C-1": Array.from({ length: 200 }, (_, i) => said(i + 1, i % 2 ? "mia" : "two", "Line " + (i + 1))) });
  let shown = texts(await h.tick());
  assert.ok(shown.includes("Show earlier messages (50)") && shown.includes("Line 51") && !shown.includes("Line 50"));
  shown = texts(await h.click("chat-earlier"));
  assert.ok(shown.includes("Line 1") && shown.includes("Line 200"));
  assert.equal(h.ran("read").length, 1);
});

test("a conversation followed for hours does not draw all of itself", async () => {
  const h = host(talk());
  await h.tick();
  for (let i = 0; i < 1000; i++) {
    h.say("C-1", i % 2 ? "mia" : "two", "Line " + i);
    if (i % 100 === 99) await h.tick();
  }
  const lines = root => texts(root).filter(words => words.startsWith("Line ")).length;
  assert.ok(lines(h.draw()) <= 300, `${lines(h.draw())} messages drawn`);
  assert.ok(texts(h.draw()).includes("Line 999"));
  // Who reads above the end keeps what is on screen.
  h.part.log.scroll.end = false;
  const before = lines(h.draw());
  h.say("C-1", "mia", "Line 1000");
  await h.tick();
  assert.equal(lines(h.draw()), before + 1);
});

test("a conversation closed while it is read stays the one shown in the list", async () => {
  const h = host({ ...talk(), "C-2": talk()["C-1"] });
  await h.tick();
  const id = h.part.selected, list = h.part.directorLists.get("chat-rows");
  assert.equal(list.cursor, id);
  Object.assign(h.chats.find(c => c.id === id), { state: "closed", closed_at: T0, closed_by: "lead" });
  h.rev++;
  await h.tick();
  assert.equal(h.part.selected, id);
  assert.equal(list.cursor, id); // not the next one, which nobody opened
  await h.pick("gclosed"); // it still folds
  assert.ok(!list.shown().includes(id));
});

test("a held conversation says so plainly and one button lets them go on", async () => {
  const h = host(talk(), { "C-1": { held: { reason: "agents", limit: 20, ids: ["dev:auth", "dev:docs"] } } });
  const shown = texts(await h.tick());
  assert.ok(shown.includes("Paused: Mia and Dev #2 sent 20 messages each without you or the lead."));
  h.agents = AGENTS.slice(0, 2); // Dev 02 has stopped
  await h.click("chat-go-on");
  assert.deepEqual(h.ran("send"), [["send", "C-1", "--", "@dev-1 Go on."]]);
  assert.ok(!byId(h.draw(), "chat-held"));
  h.chats[0].held = { reason: "conversation", limit: 200, ids: [] };
  h.rev++;
  assert.ok(texts(await h.tick()).includes("Paused after 200 messages without you."));
  await h.click("chat-go-on");
  assert.equal(h.ran("send")[1].at(-1), "@all Go on.");
});

test("start, invite, close with a summary and reopen", async () => {
  const h = host(talk());
  await h.tick();
  let root = await h.click("chat-new");
  assert.equal(State.focused, h.part.form.title);
  root = await h.click("chat-start");
  assert.ok(texts(root).includes("Say what it is about."));
  h.part.form.title.type("--Release");
  root = await h.click("chat-start");
  assert.ok(texts(root).includes("Choose who takes part."));
  await h.click("chat-pick-lead");
  await h.click("chat-pick-dev:auth");
  h.part.form.ticket.type("t-4");
  h.part.form.text.type("-- When?");
  await h.click("chat-start");
  assert.deepEqual(h.ran("open"), [["open", "--with=lead,dev-1", "--ticket=T-4", "--text=-- When?", "--", "--Release"]]);
  assert.equal(h.part.selected, "C-9");
  assert.equal(h.part.form.title.value(), "");
  await h.pick("rC-1");
  root = await h.click("chat-invite");
  const items = walk(root).filter(el => el?.calls?.role?.[0] === "menu_item");
  assert.deepEqual(items.map(el => el.calls.accessibility_label[0]), ["Lead, Idle"], "only who is not in it");
  items[0].calls.on_click[0]({}, cx);
  await settle();
  assert.deepEqual(h.ran("invite"), [["invite", "C-1", "lead"]]);
  await h.click("chat-close");
  assert.equal(State.focused, h.part.summary);
  h.part.summary.type("-- All good");
  root = await h.click("chat-close-confirm");
  assert.deepEqual(h.ran("close"), [["close", "C-1", "--summary=-- All good"]]);
  assert.ok(texts(root).some(text => text.startsWith("Closed by you")));
  root = await h.click("chat-reopen");
  assert.ok(byId(root, "chat-send"));
});

test("a narrow page shows one part at a time and never opens a conversation by itself", async () => {
  const h = host(talk());
  await h.tick();
  h.part.selected = null;
  let root = h.size(700);
  assert.ok(byId(root, "chat-list") && !byId(root, "chat-main"));
  h.rev++;
  root = await h.tick();
  assert.ok(!byId(root, "chat-main"));
  root = await h.pick("rC-1");
  assert.ok(!byId(root, "chat-list") && byId(root, "chat-conversation"));
  await h.press("chat-page", "escape");
  root = h.draw();
  assert.ok(byId(root, "chat-list"));
  await h.pick("rC-1");
  root = await h.click("view-back");
  assert.ok(byId(root, "chat-list"));
  root = h.size(1200);
  assert.ok(byId(root, "chat-list") && byId(root, "chat-main"));
});

test("every control of the page has a focus handle, a tab stop and a name", async () => {
  const held = { reason: "agents", limit: 20, ids: ["dev:auth"] };
  const h = host({ ...talk(), "C-2": [said(1, "mia", "```\nx\n```")], "C-3": talk()["C-1"] }, { "C-2": { held, ticket: "T-4" }, "C-3": { state: "closed" } });
  h.part.folds.set("closed", true);
  await h.tick();
  const seen = new Set();
  const check = async name => {
    h.draw();
    await settle(); // handles are created right after a draw, never during it
    for (const el of walk(h.draw()).filter(el => el?.calls?.on_click && el.calls.role?.[0] !== "menu_item")) {
      const id = el.calls.id[0], key = byId(el, id + "-key") || el, where = `${name}: ${id}`;
      seen.add(id);
      assert.equal(key.calls.track_focus?.[0], h.part.directorFocus.get(id), where);
      assert.ok(key.calls.track_focus?.[0] && key.calls.tab_index && key.calls.on_key_down, where);
      assert.ok(key.calls.accessibility_label?.[0] || texts(el).join(""), where + " has no name");
      if (key !== el) assert.ok(!el.calls.track_focus, where + ": a click would take the keyboard");
    }
  };
  await check("held");
  h.part.composer.type("@");
  await settle();
  await check("mentions");
  h.part.composer.type("");
  for (const mode of ["close", "new"]) { h.part.setMode(mode, cx); await settle(); await check(mode); }
  await h.pick("rC-3");
  await check("closed");
  h.size(600);
  await check("narrow");
  for (const id of ["chat-new", "chat-go-on", "chat-copy-1-0", "chat-ticket", "chat-invite", "chat-close", "chat-send", "chat-close-confirm",
    "chat-pick-lead", "chat-start", "chat-reopen", "view-back"]) assert.ok(seen.has(id), id + " was drawn");
  const { part } = h, log = part.log;
  part.close();
  assert.ok(part.form.title.released && log.scroll.released && !part.directorFocus);
});
