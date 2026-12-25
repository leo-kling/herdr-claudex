/*
 * The Chat page: the conversations of the agents of a project, and the user's place in them. Every read and write goes
 * through director-chat, which knows that the page speaks for the user. See CONTRACT.md, "Agent chat".
 * Keep one ChatPart per bar. Call poll(cx) every 500 ms while the page shows (every 2 s it compares one file and
 * runs the command only when it changed), render(t, cx) and close().
 * Titles, names and messages are written by agents: they are only ever drawn as text.
 */
import { div } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { appHome, exec, readTextFile, settings } from "herdr";
import { lineHeight, radius, size, type } from "./director.js";
import { avatar, button, checkMark, closeMenu, createInput, createList, emptyState, iconButton, initControls, input, keycap, keyRouter, line, menu, menuKey, menuOpen, openMenu, own, releaseControls, row, rowList, rowText, rowTitle, smallButton, statusName, syncControls, text, textarea, uiIcon } from "./components.js";
import { readTeam, teamOf, teammate, teamPath } from "./team.js";
import { viewHeader } from "./shell.js";
import { ago, shortDate } from "./terms.js";

const POLL_MS = 2000, AGENTS_MS = 10000;
const WIDE = 900, LIST = 340, ROW = 56; // under WIDE, one part at a time
const MENTION = "chat-mention", INVITE = "chat-invite"; // the menus
const PAGE = 150; // messages drawn at first
const TOGETHER_MS = 5 * 60000; // messages of one speaker under one name
const LIMITS = { title: 120, text: 8000 };
const message = e => String(e?.message ?? e).slice(0, 240);
const length = text => [...text].length;
// What the user typed and did not send, by project and conversation. It outlives the page.
const drafts = new Map();
// For the question of Update, as [key, words], where key is the project and the conversation. See unsavedTexts in main.js.
export const leftChats = () => [...drafts].map(([key, left]) => [key, typeof left === "string" ? left : left.title + left.text]);

const chatPath = root => teamPath(root).replace("/team/", "/chat/").replace(/\.json$/, "/index.json");
async function chatCommand(root, args, run = exec) {
  const r = await run("env", [`HERDR_APP_HOME=${appHome()}`, "python3", `${appHome()}/mods/director/bin/director-chat`,
    "--root", root, "--json", ...args], { timeout: 20000 });
  if (r?.code === 0) return JSON.parse(r.stdout);
  // argparse prints its usage first and Python its traceback: the last line says what went wrong.
  throw new Error((r?.stderr || "").trim().split("\n").at(-1).replace(/^director-chat(?: \w+)?: (?:error: )?/, "")
    || `director-chat stopped with code ${r?.code}.`);
}

// ── Text ──
// No control character and no hidden direction mark, which could make a line read as another one.
export const plain = text => String(text ?? "").replace(/\r\n?/g, "\n").replace(/\t/g, "    ")
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, "");
const oneLine = text => plain(text).replace(/\s+/g, " ").trim();
// A message is lines of text and code between ``` fences. Nothing else has a meaning.
export function blocks(text) {
  const out = [];
  let code = null;
  for (const line of plain(text).split("\n")) {
    const fence = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/.exec(line);
    if (code) {
      if (fence && !fence[2] && fence[1].startsWith(code.fence)) code = null;
      else code.lines.push(line);
    } else if (fence) out.push(code = { code: true, fence: fence[1], lang: fence[2], lines: [] });
    else {
      if (!out.length || out.at(-1).code) out.push({ lines: [] });
      out.at(-1).lines.push(line);
    }
  }
  return out.map(({ code, lang, lines }) => {
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines.at(-1).trim()) lines.pop();
    return code ? { code, lang, lines } : { lines };
  }).filter(block => block.lines.length);
}
// The words of a message in one line, without its code.
const excerpt = text => {
  const all = blocks(text), words = all.filter(block => !block.code).flatMap(block => block.lines).join(" ");
  return oneLine(words || (all.length ? "Code" : "")).replace(/`/g, "").slice(0, 120);
};
// Mia → mia, Zoé Martin → zoe-martin, as director-chat names people.
const handle = name => String(name || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
function handlesOf(chat) {
  const known = new Set(["all", "lead", "user"]);
  for (const p of chat.people) {
    if (p.number) known.add("dev-" + p.number);
    if (p.name) known.add(handle(p.name));
    if (p.id.startsWith("dev:")) known.add(p.id.slice(4));
  }
  return known;
}
// One line as words, each made of plain, mention and code pieces. null when it is only text.
export function pieces(line, known) {
  if (!/[@`]/.test(line)) return null;
  const words = [];
  let word = null, marked = false;
  const add = (text, kind) => {
    for (const part of text.split(/( +)/)) {
      if (!part) continue;
      if (/^ +$/.test(part)) { word = null; continue; }
      if (!word) words.push(word = []);
      word.push(kind ? { text: part, kind } : { text: part });
    }
    if (kind) marked = true;
  };
  for (const part of line.split(/(`[^`]+`)/)) {
    if (/^`[^`]+`$/.test(part)) { add(part.slice(1, -1), "code"); continue; }
    let last = 0;
    for (const found of part.matchAll(/(^|[^\p{L}\p{N}_@.])(@[\p{L}\p{N}_][\p{L}\p{N}_-]*)/gu)) {
      const name = found[2].slice(1).toLowerCase();
      if (!known.has(name)) continue;
      const at = found.index + found[1].length;
      add(part.slice(last, at));
      name === "user" ? add("@you", "you") : add(found[2], "mention");
      last = at + found[2].length;
    }
    add(part.slice(last));
  }
  return marked ? words : null;
}

// ── Order ──
const day = at => { const d = new Date(at); return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate(); };
function dayName(at, now = Date.now()) {
  const today = new Date(now);
  if (day(at) === day(now)) return "Today";
  if (day(at) === day(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1))) return "Yesterday";
  return shortDate(at, now);
}
const clock = at => { const d = new Date(at); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

// What the conversation shows from top to bottom. from: how many older messages stay folded. fresh: the first new one.
function rowsOf(messages, { from = 0, fresh = 0 } = {}) {
  const rows = from ? [{ kind: "earlier", count: from }] : [];
  let group = null, last = null;
  for (const m of messages.slice(from)) {
    const { n, at, event, who, from: by } = m.metadata;
    if (day(at) !== last) { rows.push({ kind: "day", at }); last = day(at); group = null; }
    if (n === fresh) { rows.push({ kind: "new" }); group = null; }
    if (event) { rows.push({ kind: "event", m, event }); group = null; continue; }
    if (group?.by === by.id && at - group.last < TOGETHER_MS) group.items.push(m);
    else rows.push(group = { kind: "group", by: by.id, name: by.name, at, items: [m] });
    group.last = at;
    if (who?.length) { rows.push({ kind: "event", m, event: "joined" }); group = null; } // brought in by a mention
  }
  return rows;
}

// What needs the user first. kept: the conversation on screen stays where it was clicked although it is read by now.
const placeOf = c => c.asks ? "you" : c.unread ? "new" : "open";
export function sections(chats, kept = null) {
  const place = c => c.state !== "open" ? "closed" : c.held ? "you" : kept?.id === c.id ? kept.place : placeOf(c);
  return [["you", "Needs you"], ["new", "New"], ["open", "Open"], ["closed", "Closed"]]
    .map(([key, title]) => ({ key, title, items: chats.filter(c => place(c) === key).sort((a, b) => b.updated_at - a.updated_at) }))
    .filter(section => section.items.length);
}
export const listed = names => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

// The word after an @ being typed, and who it can become.
function mentionAt(text, cursor) {
  const found = /(^|[\s(])@([^\s@]*)$/.exec(text.slice(0, cursor));
  return found && { text, start: cursor - found[2].length - 1, end: cursor, word: found[2].toLowerCase() };
}

export class ChatPart {
  // owner: the Herdr view this page is drawn in. root: the main checkout.
  constructor(root, owner) {
    Object.assign(this, { root, owner, chats: null, error: null, failed: null, notice: null, saving: null,
      selected: null, mode: null, logs: new Map(), agents: null, turn: 0, folds: new Map() });
  }

  static loading(t) { return text(t, "Loading conversations…", "control", t.muted).p(24); }

  init(cx) {
    initControls(this, cx, [], true);
    this.rows = createList(this, "chat-rows");
    this.keys = keyRouter(this, cx, { list: () => this.rows.shown().length && (this.wide || !this.open) ? this.rows : null,
      page: { escape: cx => this.back(cx), "mod-enter": cx => this.submit(cx) } });
    // Enter adds a line and Cmd or Ctrl with Enter sends.
    const area = (id, placeholder, options) => {
      const field = createInput(this, id, { placeholder, ...options });
      field.on("submit", (e, cx) => { if (e?.secondary) this.submit(cx); else if (menuOpen(this) === MENTION) menuKey(this, "enter", cx); });
      return field;
    };
    this.composer = area("chat-composer", "Write a message. Type @ to wake someone.", { rows: [1, 10], onChange: (text, cx) => this.typed(text, cx) });
    this.summary = area("chat-summary", "What came out of it (optional)", { rows: [1, 10] });
    const form = drafts.get(this.root + "\nnew") || { title: "", text: "", ticket: "", picked: [] };
    const field = (key, placeholder) => createInput(this, "chat-new-" + key, { placeholder, value: form[key], onChange: () => { this.form.error = null; }, onSubmit: (_, cx) => this.start(cx) });
    this.form = { picked: new Set(form.picked), title: field("title", "What it is about"), ticket: field("ticket", "T-12"),
      text: area("chat-new-text", "Your question, or what they should agree on", { rows: [3, 10], value: form.text }) };
  }
  close() {
    if (!this.directorFocus) return;
    this.keepDraft();
    drafts.set(this.root + "\nnew", { ...Object.fromEntries(["title", "text", "ticket"].map(key => [key, this.form[key].value()])),
      picked: [...this.form.picked] });
    this.directorInputs.get(this.directorTyping)?.blur();
    this.logs.clear();
    releaseControls(this);
    this.directorFocus = this.composer = null;
  }
  get busy() { return Boolean(this.saving); } // a project switch waits for this
  // What is in the fields now, newer than what a closed copy left.
  get texts() {
    if (!this.composer) return [];
    return [[this.key("new"), this.form.title.value() + this.form.text.value()], ...(this.selected ? [[this.key(this.selected), this.composer.value() + this.summary.value()]] : [])];
  }
  nameOf(id) { return this.chats?.find(chat => chat.id === id)?.title; }
  get wide() { return (this.width || 1000) >= WIDE; }
  get chat() { return this.chats?.find(c => c.id === this.selected) ?? null; }
  get log() { return this.logs.get(this.selected); }
  get open() { return this.mode === "new" || Boolean(this.chat); } // something beside the list

  // ── Reading ──
  poll(cx) {
    if (!this.directorFocus) this.init(cx);
    const now = Date.now(), minute = Math.floor(now / 60000);
    if (this.minute !== minute) { this.minute = minute; if (this.chats) cx.notify(); } // "5 min ago"
    const { log } = this;
    if (log) log.pinned = this.atEnd(log);
    if (log?.below && log.pinned) { log.below = 0; cx.notify(); }
    if (this.reading || this.saving || (this.lastAt != null && now - this.lastAt < POLL_MS)) return;
    this.lastAt = now;
    this.reading = true;
    cx.spawn(async cx => {
      try {
        const seen = await this.stamp();
        if (seen !== this.seen) await this.load(cx, seen);
      } finally { this.reading = false; }
    });
  }
  // Every write of director-chat changes this file. "" when nobody ever talked here: no command to run at all.
  async stamp() {
    try { return await readTextFile(chatPath(this.root)) ?? ""; }
    catch { return `unreadable ${Math.floor(Date.now() / AGENTS_MS)}`; } // more than Herdr reads: ask now and then
  }
  async load(cx, seen) {
    const { turn } = this;
    try {
      const chats = seen ? await chatCommand(this.root, ["list", "--all"]) : [];
      if (!Array.isArray(chats)) throw new Error("The conversations are not readable.");
      if (turn !== this.turn) return; // a write started while this read was in flight
      await readTeam(this.root); // pictures
      this.seen = seen;
      // Marking a conversation read changes the file too, and nothing on screen.
      if (this.chats && !this.error && JSON.stringify(chats) === JSON.stringify(this.chats)) return await this.loadMessages(cx);
      this.chats = chats;
      this.error = null;
      if (menuOpen(this) && this.chat?.state !== "open") this.shut(cx); // closed by someone meanwhile
      if (this.selected && !this.chat) this.selected = this.mode = null;
      if (!this.selected && this.wide && this.mode !== "new") {
        const first = sections(chats).find(section => section.key !== "closed")?.items[0];
        if (first) this.show(first);
      }
      cx.notify();
      await this.loadMessages(cx);
    } catch (e) {
      this.error = message(e);
      this.seen = seen; // the same file gives the same answer: wait for a change or Try again
      cx.notify();
    }
  }
  // Only what is not here yet. Reading marks it as read: it is on screen.
  async loadMessages(cx) {
    const { chat, log } = this;
    if (!chat || log.loading || (log.last >= chat.messages && !chat.unread)) return;
    log.loading = true;
    try {
      const got = await chatCommand(this.root, ["read", chat.id, "--after", String(log.last)]);
      const fresh = got.messages.filter(m => m.metadata.n > log.last);
      const stay = log.last && !this.atEnd(log) && !log.follow;
      if (!log.last) log.from = Math.max(0, fresh.length - PAGE);
      log.items.push(...fresh);
      log.last = Math.max(log.last, got.chat.messages);
      // Followed for hours: what is far above folds again.
      if (!stay && log.items.length - log.from > PAGE * 2) log.from = log.items.length - PAGE;
      log.rows = rowsOf(log.items, log);
      log.error = null;
      if (stay) log.below += fresh.filter(m => m.metadata.from.id !== "user").length;
      else this.toEnd(log, cx);
      chat.unread = 0;
      chat.asks = false;
    } catch (e) { log.error = message(e); }
    log.loading = log.follow = false;
    cx.notify();
  }
  retry(cx) {
    this.error = null;
    if (this.log) this.log.error = null;
    this.seen = this.lastAt = null;
    cx.notify();
    this.poll(cx);
  }
  async loadAgents(cx) {
    if (this.loadingAgents || Date.now() - (this.agentsAt || 0) < AGENTS_MS) return;
    this.loadingAgents = true;
    try { this.agents = await chatCommand(this.root, ["agents"]); this.agentsError = null; }
    catch (e) { this.agentsError = message(e); }
    this.agentsAt = Date.now();
    this.loadingAgents = false;
    this.offer(cx);
    cx.notify();
  }

  // The last row is an empty one, so its number is the way to the end.
  toEnd(log, cx) {
    log.below = 0;
    log.pinned = true;
    log.scroll.scroll_to_item(log.rows.length);
    // Herdr can drop a request made while the rows are still new to it. Look once they are drawn, and ask again.
    const turn = log.asked = (log.asked || 0) + 1;
    const again = tries => cx.timer.after(60, cx => {
      if (log.asked !== turn || !this.directorFocus || this.log !== log) return;
      if (!this.atEnd(log, 2)) { log.scroll.scroll_to_item(log.rows.length); cx.notify(); }
      if (tries > 1) again(tries - 1);
    });
    again(3);
  }
  atEnd({ scroll }, near = 48) {
    return scroll.offset().y + scroll.viewport_size().height >= scroll.content_size().height - near;
  }
  earlier(cx) {
    const { log } = this, before = log.rows.length;
    log.from = Math.max(0, log.from - PAGE);
    log.rows = rowsOf(log.items, log);
    // What was first stays in sight.
    log.scroll.scroll_to_item(Math.min(log.rows.length - before + 1, log.rows.length));
    cx.notify();
  }

  // ── Moving around ──
  show(chat) {
    this.keepDraft();
    this.selected = chat.id;
    this.mode = this.suggest = null;
    this.rows.cursor = chat.id;
    this.kept = { id: chat.id, place: placeOf(chat) };
    let log = this.logs.get(chat.id);
    if (!log) this.logs.set(chat.id, log = { items: [], rows: [], last: 0, from: 0, fresh: 0, below: 0, scroll: own(this, ScrollHandle.new()) });
    const fresh = chat.unread && chat.unread < chat.messages ? chat.messages - chat.unread + 1 : 0;
    if (fresh !== log.fresh) { log.fresh = fresh; log.rows = rowsOf(log.items, log); }
    const draft = drafts.get(this.key(chat.id)) || "";
    this.composer.set_value(draft);
    this.composer.set_selected_range({ start: draft.length, end: draft.length });
    this.summary.set_value("");
  }
  select(chat, cx) {
    if (this.selected === chat.id && this.mode !== "new") return;
    this.shut(cx);
    this.show(chat);
    this.failed = this.notice = null;
    cx.notify();
    cx.spawn(cx => this.loadMessages(cx));
  }
  key(id) { return this.root + "\n" + id; }
  keepDraft() {
    if (!this.selected) return;
    const text = this.composer.value();
    if (text.trim()) drafts.set(this.key(this.selected), text);
    else drafts.delete(this.key(this.selected));
  }
  setMode(mode, cx) {
    this.shut(cx);
    this.mode = mode;
    this.failed = null;
    if (mode === "close") this.summary.focus();
    else if (mode === "new") { this.form.title.focus(); cx.spawn(cx => this.loadAgents(cx)); }
    else this.keys.focus();
    cx.notify();
  }
  // Escape and the arrow of a narrow page. False when there is nothing to leave.
  back(cx) {
    if (this.mode) this.mode = null;
    else if (!this.wide && this.selected) {
      this.keepDraft();
      this.selected = this.kept = null;
    } else return false;
    this.keys.focus();
    cx.notify();
    return true;
  }
  submit(cx) { return this.mode === "new" ? this.start(cx) : this.mode === "close" ? this.finish(cx) : this.send(cx); }
  shut(cx) {
    this.suggest = null;
    closeMenu(this, cx, false);
  }
  // The closed ones are folded, unless there is nothing else or one of them is on screen.
  unfolded(key) { return this.folds.get(key) ?? (key !== "closed" || this.chat?.state === "closed" || !this.chats.some(c => c.state === "open")); }

  // ── Mentions ──
  typed(text, cx) {
    const was = menuOpen(this) === MENTION && this.suggest;
    // Enter chooses the name. The text area can add its line before it says so.
    if (was && text === was.text.slice(0, was.end) + "\n" + was.text.slice(was.end)) return void menuKey(this, "enter", cx);
    this.suggest = mentionAt(text, this.composer.selected_range().end);
    this.offer(cx);
    if (this.suggest) cx.spawn(cx => this.loadAgents(cx));
  }
  // Who the word after the @ can become. The menu shows them, the keyboard stays in the composer.
  offer(cx) {
    const { suggest } = this, open = menuOpen(this) === MENTION;
    if (!suggest || !this.agents) { if (open) closeMenu(this, cx, false); return; }
    const twice = word => this.agents.filter(a => a.handle === word).length > 1;
    const rows = this.agents.map(a => ({ ...a, handle: twice(a.handle) ? a.number_handle : a.handle }));
    const items = [...rows, { id: "all", handle: "all", label: "Everyone here" }].filter(a =>
      [a.handle, a.number_handle, a.label].some(name => String(name || "").toLowerCase().startsWith(suggest.word))).slice(0, 8);
    const same = open && items.map(a => a.id).join() === this.offered.map(a => a.id).join();
    this.offered = items;
    if (!items.length) closeMenu(this, cx, false);
    else if (!same) openMenu(this, MENTION, cx, { beside: true });
  }
  takeSuggestion(item, cx) {
    const { suggest } = this;
    this.suggest = null;
    if (!suggest) return;
    const before = suggest.text.slice(0, suggest.start) + "@" + item.handle + " ";
    // Enter is still adding its line now: write once it is done.
    cx.spawn(async cx => {
      await cx.sleep(0);
      this.composer.set_value(before + suggest.text.slice(suggest.end).replace(/^ /, ""));
      this.composer.set_selected_range({ start: before.length, end: before.length });
      this.composer.focus();
      this.suggest = null;
      cx.notify();
    });
  }

  // ── Writing ──
  // Nothing is drawn as sent before the command has answered. What was typed stays until then.
  // button: the ID of the one that shows it.
  write(cx, button, action) {
    if (this.saving) return;
    this.saving = button;
    this.turn++;
    this.shut(cx);
    this.failed = this.notice = null;
    cx.notify();
    cx.spawn(async cx => {
      try { await action(cx); } catch (e) { this.failed = message(e); }
      const seen = await this.stamp();
      if (seen !== this.seen) await this.load(cx, seen);
      this.saving = null;
      cx.notify();
    });
  }
  // The answer has the user's own message: show it with the emptied composer, not a moment later.
  sent(result, log, cx) {
    this.after(result);
    log.follow = true;
    if (result.message?.metadata.n !== log.last + 1) return; // others wrote meanwhile: the next read brings them all
    log.items.push(result.message);
    log.last++;
    log.rows = rowsOf(log.items, log);
    this.toEnd(log, cx);
  }
  after(result) {
    const away = (result.asleep || []).map(id => this.who(id, result.chat).name);
    if (away.length) this.notice = `${listed(away)} ${away.length > 1 ? "are" : "is"} not running, so nobody will answer yet.`;
  }
  send(cx) {
    const { chat, log } = this, text = this.composer.value();
    if (!chat || chat.state !== "open" || !text.trim() || this.saving) return;
    if (length(text) > LIMITS.text) { this.failed = `Keep a message to ${LIMITS.text} characters or fewer.`; cx.notify(); return; }
    this.write(cx, "chat-send", async cx => {
      this.sent(await chatCommand(this.root, ["send", chat.id, "--", text]), log, cx);
      drafts.delete(this.key(chat.id));
      if (this.selected !== chat.id || this.composer.value().trim() !== text.trim()) return;
      this.composer.set_value("");
    });
  }
  // Any message of the user starts the count again. The mention wakes the ones who were stopped.
  goOn(cx) {
    const { chat, log } = this;
    this.write(cx, "chat-go-on", async cx => {
      const agents = await chatCommand(this.root, ["agents"]);
      const names = chat.held.ids.map(id => agents.find(a => a.id === id)).filter(Boolean).map(a => "@" + (a.number_handle || a.handle));
      if (chat.held.reason === "conversation") names.push("@all");
      this.sent(await chatCommand(this.root, ["send", chat.id, "--", [...names, "Go on."].join(" ")]), log, cx);
    });
  }
  invite(agent, cx) {
    const { chat } = this;
    this.write(cx, INVITE, async () => { this.after(await chatCommand(this.root, ["invite", chat.id, agent.number_handle || agent.handle])); });
  }
  finish(cx) {
    const { chat } = this, text = this.summary.value().trim();
    if (this.mode !== "close" || !chat) return;
    this.write(cx, "chat-close-confirm", async () => {
      await chatCommand(this.root, ["close", chat.id, ...(text ? ["--summary=" + text] : [])]);
      this.mode = null;
      this.summary.set_value("");
      if (this.log) this.log.follow = true;
    });
  }
  reopen(cx) {
    const { chat } = this;
    this.write(cx, "chat-reopen", async () => { await chatCommand(this.root, ["reopen", chat.id]); });
  }
  start(cx) {
    const { form } = this, title = form.title.value().trim(), text = form.text.value().trim(), ticket = form.ticket.value().trim();
    const picked = (this.agents || []).filter(a => form.picked.has(a.id));
    form.error = !title ? "Say what it is about." : length(title) > LIMITS.title ? `Keep the subject to ${LIMITS.title} characters or fewer.`
      : !picked.length ? "Choose who takes part." : length(text) > LIMITS.text ? `Keep a message to ${LIMITS.text} characters or fewer.` : null;
    if (form.error) { cx.notify(); return; }
    this.write(cx, "chat-start", async () => {
      const made = await chatCommand(this.root, ["open", "--with=" + picked.map(a => a.number_handle || a.handle).join(","),
        ...(ticket ? ["--ticket=" + ticket.toUpperCase()] : []), ...(text ? ["--text=" + text] : []), "--", title]);
      this.after(made);
      for (const key of ["title", "text", "ticket"]) form[key].set_value("");
      form.picked.clear();
      this.show(made.chat);
    });
  }

  // ── People ──
  // Who an id is: a name, what to add in small, and what avatar() draws.
  who(id, chat) {
    if (id === "user") return { id, name: "You", note: "", face: { id, name: "You" } };
    if (id === "lead") {
      const lead = teamOf(this.root)?.lead, name = lead?.name;
      return { id, name: name || "Lead", note: name ? "Lead" : "", face: { id, name: name || "Lead", avatar: lead?.avatar } };
    }
    const p = chat?.people?.find(p => p.id === id) || {}, number = p.number ? `Dev #${p.number}` : "";
    const name = oneLine(p.name) || number || oneLine(id.slice(4));
    const face = p.member && teammate(this.root, p.member);
    return { id, name, note: name === number ? "" : number, face: face && !face.unknown ? face : { id, name: p.name ? name : String(p.number || name) } };
  }
  // The user last: "Mia, Dev #2 and you".
  names(chat, ids = chat.people.filter(p => !p.left).map(p => p.id)) {
    const you = ids.includes("user");
    return listed([...ids.filter(id => id !== "user").map(id => this.who(id, chat).name), ...(you ? ["you"] : [])]);
  }
  faces(t, chat, high, bg) {
    const people = chat.people.filter(p => !p.left).sort((a, b) => (a.id === "user") - (b.id === "user"));
    const shown = people.length > 5 ? people.slice(0, 4) : people;
    return line(0).flex_none()
      .children(shown.map((p, i) => div().flex_none().p(1).rounded_full().bg(bg).when(i > 0, el => el.ml(-6))
        .child(avatar(t, this.who(p.id, chat).face, high))))
      .when(people.length > shown.length, el => el.child(text(t, "+" + (people.length - shown.length), "small", t.muted).pl(4)));
  }

  // ── Drawing ──
  render(t, cx) {
    const root = v_flex().id("chat-page").relative().size_full().min_h(0).min_w(0).overflow_hidden()
      .bg(t.panel).text_color(t.text).font_family(t.type.ui).text_size(type.control).line_height(lineHeight.control)
      .on_size_change(({ width }, cx) => {
        const logical = Math.round(width / (settings().zoom || 1));
        if (this.width !== logical) { this.width = logical; cx.notify(); }
      });
    if (!this.chats || !this.directorFocus) return root.child(this.framed(t, this.error
      ? this.problem(t, "The conversations cannot be read", this.error) : ChatPart.loading(t)));
    const { wide, open } = this, body = !this.chats.length && this.mode !== "new"
      ? this.framed(t, this.middle(emptyState(t, { icon: "chat", title: "No conversations yet", text: "Your lead and devs ask each other things here. Read along, step in or start one.",
        action: button(t, this, "chat-new", "New conversation", (_, cx) => this.setMode("new", cx), "secondary", uiIcon(t, "plus")) })))
      : h_flex().size_full().min_h(0).min_w(0).items_stretch()
        .when(wide || !open, el => el.child(this.list(t, wide)))
        .when(wide || open, el => el.child(v_flex().id("chat-main").flex_1().min_w(0).min_h(0)
          .child(this.mode === "new" ? this.newForm(t, wide) : this.chat ? this.conversation(t, wide)
            : this.middle(text(t, "Choose a conversation", "control", t.muted)))));
    // The keys around this page look at the bar's own view for a field being typed in. Tell it.
    this.keys.root(root).child(div().size_full().min_h(0).min_w(0).child(body)
      .on_key_down(e => { if (this.directorTyping || menuOpen(this)) this.owner.directorTyped = { key: e.keystroke, at: Date.now() }; }));
    syncControls(this, cx);
    return root;
  }
  middle(el) { return v_flex().size_full().items_center().justify_center().child(el); }
  problem(t, title, words) {
    return this.middle(emptyState(t, { title, text: words, action: button(t, this, "chat-retry", "Try again", (_, cx) => this.retry(cx)) }));
  }
  strip(t, id, words, color, clear) {
    return line().id(id).flex_none().w_full().max_w(size.readMax).pl(12).pr(6).py(6).rounded(radius.card).bg(color + "18")
      .child(text(t, oneLine(words), "control", color).flex_1().min_w(0).whitespace_normal())
      .child(iconButton(t, this, id + "-close", uiIcon(t, "close", 14), "Dismiss", (_, cx) => { clear(); cx.notify(); }, { small: true }));
  }
  // On top of the list, or of the page while there is no list.
  head(t) {
    return viewHeader(t, this, { right: [this.chats && iconButton(t, this, "chat-new", uiIcon(t, "plus"), "New conversation", (_, cx) => this.setMode("new", cx))] });
  }
  framed(t, body) { return v_flex().size_full().min_h(0).min_w(0).child(this.head(t)).child(div().flex_1().min_h(0).min_w(0).child(body)); }

  list(t, wide) {
    const box = v_flex().id("chat-list").min_h(0).min_w(0).bg(t.panel).when(wide, el => el.flex_none().w(LIST).border_r_1().border_color(t.divider))
      .when(!wide, el => el.flex_1())
      .child(this.head(t));
    if (this.error) box.child(div().p(8).child(this.strip(t, "chat-error", `Showing what was read last. ${this.error}`, t.attention, () => { this.error = null; })));
    const all = sections(this.chats, this.kept), find = id => this.chats.find(c => c.id === id);
    const items = all.flatMap(({ key, title, items }) => {
      const open = this.unfolded(key), head = { group: key, label: title, count: items.length, open };
      return all.length === 1 && key === "open" ? items : [head, ...open ? items : []];
    });
    return box.child(rowList(t, this, "chat-rows", { items, height: ROW, label: "Conversations", selected: this.mode === "new" ? null : this.selected,
      row: chat => this.listRow(t, chat), onOpen: (id, cx) => this.select(find(id), cx),
      // Beside the list, the conversation follows the arrows.
      onMove: (id, cx) => { if (this.wide) this.select(find(id), cx); },
      onToggle: (key, cx) => { this.folds.set(key, !this.unfolded(key)); cx.notify(); } }));
  }
  listRow(t, chat) {
    const on = this.selected === chat.id && this.mode !== "new", closed = chat.state !== "open", fresh = on ? 0 : chat.unread;
    // The words always come with the color.
    const state = closed ? "" : chat.held ? "Paused" : !on && chat.asks ? "Asks you" : fresh ? `${fresh} new` : "", color = chat.held ? t.attention : t.doing;
    return [v_flex().flex_1().min_w(0).gap(4)
      .child(line().child(rowTitle(t, oneLine(chat.title), closed && !on ? t.secondary : t.text).when(fresh > 0, el => el.font_semibold()))
        .child(rowText(t, ago(chat.updated_at) || "").flex_none()))
      .child(line(6).child(this.faces(t, chat, 16, on ? t.selected : t.panel))
        .child(rowText(t, this.names(chat)).flex_1().min_w(0))
        .when(chat.ticket, el => el.child(rowText(t, oneLine(chat.ticket)).flex_none()))
        .when(state, el => el.child(line(4).flex_none().child(div().size(6).rounded_full().bg(color)).child(rowText(t, state, color).font_medium()))))];
  }

  // The bar of the right part. On a narrow page an arrow goes back to the list.
  topBar(t, title, wide, parts) {
    return viewHeader(t, this, { title, back: wide ? null : cx => { this.mode = null; if (!this.back(cx)) cx.notify(); }, ...parts });
  }
  conversation(t, wide) {
    const { chat, log } = this, open = chat.state === "open", free = !this.saving;
    return v_flex().id("chat-conversation").size_full().min_h(0).min_w(0)
      .child(this.topBar(t, oneLine(chat.title), wide, {
        left: [chat.ticket && smallButton(t, this, "chat-ticket", oneLine(chat.ticket),
          (_, cx) => this.owner.openItem?.({ id: chat.ticket, folder: this.owner.boardFolder }, cx), "ghost", null, { tip: "Open the ticket" }).text_color(t.secondary)],
        right: [this.faces(t, chat, 20, t.panel).id("chat-members").tooltip(this.names(chat)), open && line(4).flex_none().child(this.inviter(t, chat, free))
          .child(iconButton(t, this, "chat-close", uiIcon(t, "check"), "Close this conversation",
            free ? (_, cx) => this.setMode(this.mode === "close" ? null : "close", cx) : null, { active: this.mode === "close" }))] }))
      .child(div().relative().flex_1().min_h(0).min_w(0).child(this.messages(t, chat, log))
        .when(log.below > 0 && menuOpen(this) !== MENTION, el => el.child(line(0).absolute().left(0).right(0).bottom(8).justify_center()
          .child(smallButton(t, this, "chat-below", `${log.below} new ${log.below > 1 ? "messages" : "message"} ↓`,
            (_, cx) => { this.toEnd(log, cx); cx.notify(); })))))
      .child(this.foot(t, chat, open));
  }
  messages(t, chat, log) {
    const known = handlesOf(chat);
    const list = v_flex().id("chat-messages-" + chat.id).size_full().min_h(0).min_w(0).track_scroll(log.scroll).overflow_y_scrollbar()
      // The part under it grows while the user writes. Who was at the end stays there.
      .on_size_change((_size, cx) => { if (log.pinned) { this.toEnd(log, cx); cx.notify(); } })
      .items_center().px(16).pt(8).gap(16)
      .children(log.rows.map(row => div().flex_none().w_full().max_w(size.readMax).min_w(0).child(this.part(t, chat, row, known))))
      .child(div().flex_none().h(1).w_full());
    return log.error ? this.problem(t, "This conversation cannot be read", log.error) : list;
  }
  part(t, chat, row, known) {
    const rule = (words, color) => line().w_full().child(div().flex_1().h(1).bg(t.divider)).child(text(t, words, "small", color)).child(div().flex_1().h(1).bg(t.divider));
    if (row.kind === "earlier") return line(0).justify_center().child(smallButton(t, this, "chat-earlier",
      `Show earlier messages (${row.count})`, (_, cx) => this.earlier(cx), "ghost"));
    if (row.kind === "day") return rule(dayName(row.at), t.muted);
    if (row.kind === "new") return rule("New", t.doing);
    if (row.kind === "event") return this.event(t, chat, row, known);
    const who = this.who(row.by, chat), mine = row.by === "user";
    const said = row.items.map(m => this.said(t, chat, m, known, mine)), small = words => text(t, words, "small", t.muted).flex_none();
    if (mine) return v_flex().w_full().items_end().gap(4).child(line().child(small("You")).child(small(clock(row.at))))
      .children(said.map(el => div().max_w("85%").min_w(0).px(12).py(8).rounded(radius.card).bg(t.selected).child(el)));
    return h_flex().w_full().min_w(0).gap(12).items_start()
      .child(avatar(t, who.face, 28))
      .child(v_flex().flex_1().min_w(0).gap(4)
        .child(line().child(text(t, who.name, "control", t.text).font_semibold().min_w(0).truncate()).when(who.note, el => el.child(small(who.note))).child(small(clock(row.at))))
        .children(said));
  }
  event(t, chat, { m, event }, known) {
    const { from, who = [], at } = m.metadata, by = this.who(from.id, chat).name, others = this.names(chat, who);
    const words = { opened: `${by} started this with ${others}`, invited: `${by} invited ${others}`, joined: `${by} added ${others}`,
      left: `${by} left`, closed: `${by} closed this`, reopened: `${by} opened this again` }[event] || `${by}: ${oneLine(event)}`;
    return v_flex().w_full().items_center().gap(8)
      .child(text(t, `${words} · ${clock(at)}`, "small", t.muted).max_w("100%").text_center().whitespace_normal())
      .when(event === "closed" && m.parts[0].text, el => el.child(v_flex().w_full().gap(4).px(12).py(8).rounded(radius.card).bg(t.tile)
        .child(text(t, "Summary", "small", t.muted)).child(this.said(t, chat, m, known))));
  }
  said(t, chat, m, known, mine) {
    const { n, reply_to: reply } = m.metadata, answered = reply && this.log.items[reply - 1];
    m.blocks ??= blocks(m.parts[0]?.text).map(block => block.code ? block : { lines: block.lines.map(words => ({ text: words, words: pieces(words, known) })) });
    const box = v_flex().min_w(0).gap(8).text_size(type.body).line_height(lineHeight.body);
    if (answered) box.child(text(t, `↩ ${this.who(answered.metadata.from.id, chat).name}: ${excerpt(answered.parts[0]?.text)}`, "small", t.muted).min_w(0).truncate());
    return box.children(m.blocks.map((block, i) => block.code ? this.code(t, block, `chat-copy-${n}-${i}`, mine)
      : v_flex().min_w(0).children(block.lines.map(words => this.words(t, words)))));
  }
  words(t, { text, words }) {
    if (!text.trim()) return div().h(10);
    if (!words) return div().min_w(0).whitespace_normal().child(text);
    const name = el => el.font_semibold().px(3).rounded(radius.mark).bg(t.doing + "26");
    const look = { mention: name, you: el => name(el).text_color(t.doing),
      code: el => el.font_family(t.type.data).text_size(type.code) };
    return h_flex().min_w(0).flex_wrap().gap_x(3).items_center().pl(/^ */.exec(text)[0].length * 4)
      .children(words.map(word => h_flex().min_w(0).max_w("100%").children(word.map(({ text, kind }) => {
        const el = div().min_w(0).whitespace_normal().child(text);
        return kind ? look[kind](el) : el;
      }))));
  }
  code(t, { lang, lines }, id, mine) {
    const done = this.copied === id;
    return v_flex().w_full().min_w(0).rounded(radius.card).bg(mine ? t.panel : t.tile).overflow_hidden()
      .child(line(0).h(28).pl(12).pr(4).child(text(t, lang || "Code", "small", t.muted).flex_1().min_w(0).truncate())
        .child(smallButton(t, this, id, done ? "Copied" : "Copy", (_, cx) => {
          cx.write_to_clipboard(lines.join("\n"));
          this.copied = id;
          cx.notify();
          cx.timer.after(1500, cx => { if (this.copied === id) { this.copied = null; cx.notify(); } });
        }, "ghost").text_color(t.secondary)))
      .child(div().id(id + "-lines").w_full().min_w(0).overflow_x_scroll().px(12).pb(8)
        .child(v_flex().flex_none().font_family(t.type.data).text_size(type.code).line_height("20px")
          .children(lines.map(words => div().flex_none().whitespace_nowrap().child(words || " ")))));
  }

  // ── Under the messages ──
  foot(t, chat, open) {
    const box = v_flex().id("chat-foot").flex_none().w_full().min_w(0).items_center().gap(8).px(16).pt(8).pb(16);
    if (this.failed) box.child(this.strip(t, "chat-failed", this.failed, t.danger, () => { this.failed = null; }));
    if (this.notice) box.child(this.strip(t, "chat-notice", this.notice, t.attention, () => { this.notice = null; }));
    const inside = el => el.flex_none().w_full().max_w(size.readMax), free = !this.saving;
    if (!open) return box.child(inside(line(12)).pl(12).pr(8).py(8).rounded(radius.card).bg(t.panel)
      .child(text(t, `Closed by ${this.names(chat, [chat.closed_by || "lead"])} · ${ago(chat.closed_at) || ""}`, "control", t.secondary).flex_1().min_w(0).whitespace_normal())
      .child(this.action(t, "chat-reopen", "Reopen", free, cx => this.reopen(cx))));
    if (this.mode === "close") return box.child(inside(v_flex()).min_w(0).gap(8)
      .child(text(t, "Close this conversation", "control", t.text).font_medium())
      .child(textarea(t, this, "chat-summary", { label: "Summary, optional" }))
      .child(line().child(div().flex_1())
        .child(button(t, this, "chat-close-cancel", "Cancel", (_, cx) => this.setMode(null, cx), "ghost"))
        .child(this.action(t, "chat-close-confirm", "Close conversation", free, cx => this.finish(cx)))));
    if (chat.held) box.child(this.heldStrip(t, chat, free));
    return box.child(inside(v_flex()).min_w(0).gap(8)
      .child(div().relative().w_full().min_w(0).child(div().absolute().top(0).left(0).child(this.mentions(t)))
        .on_key_down((e, cx) => {
          // The arrows, Tab and Escape belong to the names offered while there are some. Enter comes with the field's own event.
          if (menuOpen(this) === MENTION && ["up", "down", "tab", "escape"].includes(e.keystroke) && menuKey(this, e.keystroke, cx)) cx.stop_propagation();
        }).child(textarea(t, this, "chat-composer", { label: "Message" })))
      .child(line().child(line(6).flex_1().child(keycap(t, "mod-enter")).child(text(t, "sends", "small", t.muted)))
        .child(this.action(t, "chat-send", "Send", free && this.composer.value().trim(), cx => this.send(cx), "primary"))));
  }
  // A button that writes: it turns while its own write runs, and rests while another one does.
  action(t, id, words, ready, run, variant) {
    return button(t, this, id, words, ready ? (_, cx) => run(cx) : null, variant, null, { loading: this.saving === id });
  }
  heldStrip(t, chat, free) {
    const { reason, limit, ids } = chat.held;
    const words = reason === "conversation" ? `Paused after ${limit} messages without you.`
      : `Paused: ${this.names(chat, ids)} sent ${limit} messages${ids.length > 1 ? " each" : ""} without you or the lead.`;
    return line(12).id("chat-held").flex_none().w_full().max_w(size.readMax).pl(12).pr(8).py(8).rounded(radius.card).bg(t.attention + "18")
      .child(text(t, words, "control", t.attention).flex_1().min_w(0).whitespace_normal())
      .child(this.action(t, "chat-go-on", "Let them go on", free, cx => this.goOn(cx)));
  }
  // Someone who can be reached, for the menus and the form.
  person(agent) {
    const { name, note, face } = agent.id === "all" ? { name: agent.label } : this.who(agent.id, { people: [agent] });
    const state = agent.state ? statusName(agent.state === "blocked" ? "waiting" : agent.state) : "";
    return { name, face, doing: [note, state, agent.ticket?.id].filter(Boolean) };
  }
  personItem(agent, hint, run) {
    const { name, face, doing } = this.person(agent);
    return { id: agent.id, label: name, hint, tip: doing.join(" · "), keywords: agent.handle, icon: face ? t => avatar(t, face, 16) : "team", run };
  }
  mentions(t) {
    return menu(t, this, MENTION, { label: "Who to wake", search: false, above: true, width: 280,
      items: () => (this.offered || []).map(agent => this.personItem(agent, "@" + oneLine(agent.handle), cx => this.takeSuggestion(agent, cx))) });
  }
  inviter(t, chat, free) {
    const inside = new Set(chat.people.filter(p => !p.left).map(p => p.id));
    return menu(t, this, INVITE, { label: "Invite", anchor: "right", width: 280, loading: !this.agents && !this.agentsError, error: this.agentsError,
      onRetry: cx => { this.agentsAt = 0; this.agentsError = null; this.loadAgents(cx); }, empty: "Everyone who is running is already here",
      items: () => (this.agents || []).filter(agent => !inside.has(agent.id))
        .map(agent => this.personItem(agent, this.person(agent).doing.slice(0, 2).join(" · "), cx => this.invite(agent, cx))),
      trigger: (toggle, open) => iconButton(t, this, INVITE, uiIcon(t, "invite"), "Invite someone",
        free ? (e, cx) => { toggle(e, cx); cx.spawn(cx => this.loadAgents(cx)); } : null, { active: open }) });
  }

  newForm(t, wide) {
    const { form } = this, free = !this.saving, field = (name, hint, content) => v_flex().w_full().min_w(0).gap(6)
      .child(line().child(text(t, name, "control", t.text).font_medium()).when(hint, el => el.child(text(t, hint, "small", t.muted)))).child(content);
    const people = this.agents?.length ? this.agents.map(agent => {
      const { name, face, doing } = this.person(agent), id = "chat-pick-" + agent.id, checked = form.picked.has(agent.id);
      return row(t, this, id, { checked, label: `${name}, ${doing.join(", ")}, ${checked ? "chosen" : "not chosen"}`, onOpen: (_, cx) => {
        if (checked) form.picked.delete(agent.id); else form.picked.add(agent.id);
        form.error = null;
        cx.notify();
      } }).child(checkMark(t, checked)).child(avatar(t, face, 20)).child(rowTitle(t, name).flex_none()).child(rowText(t, doing.join(" · ")).flex_1().min_w(0));
    }) : [text(t, this.agentsError || (this.agents ? "Nobody is running now." : "Looking for who is running…"), "control", this.agentsError ? t.danger : t.muted).py(8).whitespace_normal()];
    const wrong = form.error || this.failed;
    return v_flex().id("chat-new-form").size_full().min_h(0).min_w(0).child(this.topBar(t, "New conversation", wide))
      .child(v_flex().id("chat-new-scroll").flex_1().min_h(0).min_w(0).overflow_y_scrollbar().items_center().px(wide ? 32 : 16).py(24)
        .child(v_flex().flex_none().w_full().max_w(size.readMax).min_w(0).gap(16)
          .child(field("Subject", "", input(t, this, "chat-new-title", { label: "Subject" })))
          .child(field("With", "Everyone you choose is woken", v_flex().w_full().children(people)))
          .child(field("Ticket", "Optional", input(t, this, "chat-new-ticket", { label: "Ticket, optional" })))
          .child(field("First message", "Optional", textarea(t, this, "chat-new-text", { label: "First message, optional" })))
          .when(wrong, el => el.child(text(t, oneLine(wrong), "control", t.danger).id("chat-new-error").whitespace_normal()))
          .child(line().child(div().flex_1())
            .child(button(t, this, "chat-new-cancel", "Cancel", (_, cx) => this.setMode(null, cx), "ghost"))
            .child(this.action(t, "chat-start", "Start conversation", free, cx => this.start(cx), "primary")))));
  }
}
