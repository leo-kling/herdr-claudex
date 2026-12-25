/*
 * The Chat page: the conversations of the agents of a project, and the user's place in them. Every read and write goes
 * through director-chat, which knows that the page speaks for the user. See CONTRACT.md, "Agent chat".
 * Keep one ChatPart per Board tab. Call poll(cx) every 500 ms while the page shows (every 2 s it compares one file and
 * runs the command only when it changed), render(t, cx) and close().
 * Titles, names and messages are written by agents: they are only ever drawn as text.
 */
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, ScrollHandle, Textarea, TextareaState } from "gpui-base";
import { appHome, exec, readTextFile, settings } from "herdr";
import { buttonSize, radius, type } from "./director.js";
import { avatar, button, directorIcon, emptyState, iconButton, initControls, pressable, releaseControls, smallButton, syncControls } from "./components.js";
import { readTeam, teamOf, teammate, teamPath } from "./team.js";
import { ago } from "./terms.js";

const POLL_MS = 2000, AGENTS_MS = 10000;
const WIDE = 900, LIST = 340, READ = 720; // under WIDE, one part at a time
const PAGE = 150; // messages drawn at first
const TOGETHER_MS = 5 * 60000; // messages of one speaker under one name
const LIMITS = { title: 120, text: 8000 };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const message = e => String(e?.message ?? e).slice(0, 240);
const length = text => [...text].length;
// What the user typed and did not send, by project and conversation. It outlives the page.
const drafts = new Map();

export const chatPath = root => teamPath(root).replace("/team/", "/chat/").replace(/\.json$/, "/index.json");
export async function chatCommand(root, args, run = exec) {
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
  .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, "");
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
export const excerpt = text => {
  const all = blocks(text), words = all.filter(block => !block.code).flatMap(block => block.lines).join(" ");
  return oneLine(words || (all.length ? "Code" : "")).replace(/`/g, "").slice(0, 120);
};
// Mia → mia, Zoé Martin → zoe-martin, as director-chat names people.
const handle = name => String(name || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
export function handlesOf(chat) {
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
      add(found[2], name === "user" ? "you" : "mention");
      last = at + found[2].length;
    }
    add(part.slice(last));
  }
  return marked ? words : null;
}

// ── Order ──
const day = at => { const d = new Date(at); return d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate(); };
export function dayName(at, now = Date.now()) {
  const d = new Date(at), today = new Date(now);
  if (day(at) === day(now)) return "Today";
  if (day(at) === day(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1))) return "Yesterday";
  return `${MONTHS[d.getMonth()]} ${d.getDate()}` + (d.getFullYear() === today.getFullYear() ? "" : `, ${d.getFullYear()}`);
}
const clock = at => { const d = new Date(at); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; };

// What the conversation shows from top to bottom. from: how many older messages stay folded. fresh: the first new one.
export function rowsOf(messages, { from = 0, fresh = 0 } = {}) {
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
  return [["you", "Waiting for you"], ["new", "New"], ["open", "Open"], ["closed", "Closed"]]
    .map(([key, title]) => ({ key, title, items: chats.filter(c => place(c) === key).sort((a, b) => b.updated_at - a.updated_at) }))
    .filter(section => section.items.length);
}
export const listed = names => names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

// The word after an @ being typed, and who it can become.
export function mentionAt(text, cursor) {
  const found = /(^|[\s(])@([^\s@]*)$/.exec(text.slice(0, cursor));
  return found && { text, start: cursor - found[2].length - 1, end: cursor, word: found[2].toLowerCase() };
}

export class ChatPart {
  // owner: the Herdr view this page is drawn in. root: the main checkout.
  constructor(root, owner) {
    Object.assign(this, { root, owner, chats: null, error: null, failed: null, notice: null, saving: false,
      selected: null, mode: null, logs: new Map(), agents: null, turn: 0, showClosed: false });
  }

  static loading(t) { return div().p(24).text_size(type.control).text_color(t.muted).child("Loading conversations…"); }

  init(cx) {
    initControls(this, cx, [], true);
    this.listScroll = ScrollHandle.new();
    const area = (placeholder, value, rows, change, send) => {
      const state = TextareaState.new({ placeholder, value, rows });
      state.set_auto_grow(rows, 10);
      state.on("change", (_e, cx) => change(state.value(), cx));
      // Enter adds a line and Cmd or Ctrl with Enter sends.
      state.on("submit", (e, cx) => { if (e?.secondary) send(cx); else if (this.suggest) this.takeSuggestion(cx); });
      for (const name of ["focus", "blur"]) state.on(name, (_e, cx) => { this.typing = name === "focus" ? state : null; cx.notify(); });
      return state;
    };
    this.composer = area("Write a message. Type @ to wake someone.", "", 1, (text, cx) => this.typed(text, cx), cx => this.send(cx));
    this.summary = area("What came out of it (optional)", "", 1, () => {}, cx => this.finish(cx));
    const form = drafts.get(this.root + "\nnew") || { title: "", text: "", ticket: "", picked: [] };
    this.form = { picked: new Set(form.picked) };
    const changed = (_e, cx) => { this.form.error = null; cx.notify(); };
    for (const [key, placeholder] of [["title", "What it is about"], ["ticket", "T-12"]]) {
      this.form[key] = InputState.new({ placeholder, value: form[key] });
      this.form[key].on("change", changed);
      this.form[key].on("submit", (_e, cx) => this.start(cx));
    }
    this.form.text = area("Your question, or what they should agree on", form.text, 3, () => {}, cx => this.start(cx));
  }
  close() {
    if (!this.directorFocus) return;
    drafts.set(this.root + "\nnew", { ...Object.fromEntries(["title", "text", "ticket"].map(key => [key, this.form[key].value()])),
      picked: [...this.form.picked] });
    for (const state of [this.composer, this.summary, this.form.title, this.form.ticket, this.form.text]) { state.blur(); state.release(); }
    for (const log of this.logs.values()) log.scroll.release();
    this.listScroll.release();
    this.logs.clear();
    releaseControls(this);
    this.directorFocus = this.composer = null;
  }
  get busy() { return this.saving; } // a project switch waits for this
  get wide() { return (this.width || 1000) >= WIDE; }
  get chat() { return this.chats?.find(c => c.id === this.selected) ?? null; }
  get log() { return this.logs.get(this.selected); }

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
    this.offer();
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
    this.kept = { id: chat.id, place: placeOf(chat) };
    let log = this.logs.get(chat.id);
    if (!log) this.logs.set(chat.id, log = { items: [], rows: [], last: 0, from: 0, fresh: 0, below: 0, scroll: ScrollHandle.new() });
    const fresh = chat.unread && chat.unread < chat.messages ? chat.messages - chat.unread + 1 : 0;
    if (fresh !== log.fresh) { log.fresh = fresh; log.rows = rowsOf(log.items, log); }
    const draft = drafts.get(this.key(chat.id)) || "";
    this.composer.set_value(draft);
    this.composer.set_selected_range({ start: draft.length, end: draft.length });
    this.summary.set_value("");
  }
  select(chat, cx) {
    if (this.selected === chat.id && this.mode !== "new") return;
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
    this.mode = mode;
    this.suggest = this.failed = null;
    if (mode === "close") this.summary.focus();
    if (mode === "new") this.form.title.focus();
    if (mode === "new" || mode === "invite") cx.spawn(cx => this.loadAgents(cx));
    cx.notify();
  }
  back(cx) {
    if (this.suggest) this.suggest = null;
    else if (this.mode) this.mode = null;
    else if (!this.wide && this.selected) {
      const id = this.selected;
      this.keepDraft();
      this.selected = this.kept = null;
      this.directorFocus.get("chat-row-" + id)?.focus();
    } else return false;
    cx.notify();
    return true;
  }
  step(by, cx) {
    const items = sections(this.chats, this.kept).filter(s => s.key !== "closed" || this.closedOpen).flatMap(s => s.items);
    const next = items[items.findIndex(c => c.id === this.selected) + by];
    if (!next) return;
    this.select(next, cx);
    this.directorFocus.get("chat-row-" + next.id)?.focus();
  }
  get closedOpen() { return this.showClosed || !this.chats.some(c => c.state === "open"); }

  // ── Mentions ──
  typed(text, cx) {
    const had = Boolean(this.hasText);
    this.hasText = Boolean(text.trim());
    const was = this.suggest, shown = was?.items.length;
    // Enter chooses the name. The text area can add its line before it says so.
    if (shown && text === was.text.slice(0, was.end) + "\n" + was.text.slice(was.end)) return this.takeSuggestion(cx);
    const at = mentionAt(text, this.composer.selected_range().end);
    this.suggest = at && { ...at, at: 0, items: [] };
    if (at) { this.offer(); cx.spawn(cx => this.loadAgents(cx)); }
    if (had !== this.hasText || shown || this.suggest?.items.length) cx.notify();
  }
  offer() {
    const { suggest } = this;
    if (!suggest || !this.agents) return;
    const twice = word => this.agents.filter(a => a.handle === word).length > 1;
    const rows = this.agents.map(a => ({ ...a, handle: twice(a.handle) ? a.number_handle : a.handle }));
    suggest.items = [...rows, { id: "all", handle: "all", label: "Everyone here" }].filter(a =>
      [a.handle, a.number_handle, a.label].some(name => String(name || "").toLowerCase().startsWith(suggest.word))).slice(0, 8);
    suggest.at = 0;
  }
  takeSuggestion(cx, item = this.suggest?.items[this.suggest.at]) {
    const { suggest } = this;
    this.suggest = null;
    if (!item) return cx.notify();
    const before = suggest.text.slice(0, suggest.start) + "@" + item.handle + " ";
    // Enter is still adding its line now: write once it is done.
    cx.spawn(async cx => {
      await cx.sleep(0);
      this.composer.set_value(before + suggest.text.slice(suggest.end).replace(/^ /, ""));
      this.composer.set_selected_range({ start: before.length, end: before.length });
      this.composer.focus();
      this.hasText = true;
      this.suggest = null;
      cx.notify();
    });
  }

  // ── Writing ──
  // Nothing is drawn as sent before the command has answered. What was typed stays until then.
  write(cx, action) {
    if (this.saving) return;
    this.saving = true;
    this.turn++;
    this.failed = this.notice = null;
    cx.notify();
    cx.spawn(async cx => {
      try { await action(cx); } catch (e) { this.failed = message(e); }
      const seen = await this.stamp();
      if (seen !== this.seen) await this.load(cx, seen);
      this.saving = false;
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
    this.write(cx, async cx => {
      this.sent(await chatCommand(this.root, ["send", chat.id, "--", text]), log, cx);
      drafts.delete(this.key(chat.id));
      if (this.selected !== chat.id || this.composer.value().trim() !== text.trim()) return;
      this.composer.set_value("");
      this.hasText = this.suggest = null;
    });
  }
  // Any message of the user starts the count again. The mention wakes the ones who were stopped.
  goOn(cx) {
    const { chat, log } = this;
    this.write(cx, async cx => {
      const agents = await chatCommand(this.root, ["agents"]);
      const names = chat.held.ids.map(id => agents.find(a => a.id === id)).filter(Boolean).map(a => "@" + (a.number_handle || a.handle));
      if (chat.held.reason === "conversation") names.push("@all");
      this.sent(await chatCommand(this.root, ["send", chat.id, "--", [...names, "Go on."].join(" ")]), log, cx);
    });
  }
  invite(agent, cx) {
    const { chat } = this;
    this.write(cx, async () => {
      this.after(await chatCommand(this.root, ["invite", chat.id, agent.number_handle || agent.handle]));
      this.mode = null;
    });
  }
  finish(cx) {
    const { chat } = this, text = this.summary.value().trim();
    if (this.mode !== "close" || !chat) return;
    this.write(cx, async () => {
      await chatCommand(this.root, ["close", chat.id, ...(text ? ["--summary=" + text] : [])]);
      this.mode = null;
      this.summary.set_value("");
      if (this.log) this.log.follow = true;
    });
  }
  reopen(cx) {
    const { chat } = this;
    this.write(cx, async () => { await chatCommand(this.root, ["reopen", chat.id]); });
  }
  start(cx) {
    const { form } = this, title = form.title.value().trim(), text = form.text.value().trim(), ticket = form.ticket.value().trim();
    const picked = (this.agents || []).filter(a => form.picked.has(a.id));
    form.error = !title ? "Say what it is about." : length(title) > LIMITS.title ? `Keep the subject to ${LIMITS.title} characters or fewer.`
      : !picked.length ? "Choose who takes part." : length(text) > LIMITS.text ? `Keep a message to ${LIMITS.text} characters or fewer.` : null;
    if (form.error) { cx.notify(); return; }
    this.write(cx, async () => {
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
    const p = chat?.people?.find(p => p.id === id) || {}, number = p.number ? "Dev " + String(p.number).padStart(2, "0") : "";
    const name = oneLine(p.name) || number || oneLine(id.slice(4));
    const face = p.member && teammate(this.root, p.member);
    return { id, name, note: name === number ? "" : number, face: face && !face.unknown ? face : { id, name: p.name ? name : String(p.number || name) } };
  }
  // The user last: "Mia, Dev 02 and you".
  names(chat, ids = chat.people.filter(p => !p.left).map(p => p.id)) {
    const you = ids.includes("user");
    return listed([...ids.filter(id => id !== "user").map(id => this.who(id, chat).name), ...(you ? ["you"] : [])]);
  }
  faces(t, chat, size, bg) {
    const people = chat.people.filter(p => !p.left).sort((a, b) => (a.id === "user") - (b.id === "user"));
    const shown = people.length > 5 ? people.slice(0, 4) : people;
    return h_flex().flex_none().items_center().tooltip(this.names(chat))
      .children(shown.map((p, i) => div().flex_none().p(1).rounded_full().bg(bg).when(i > 0, el => el.ml(-6))
        .child(avatar(t, this.who(p.id, chat).face, size))))
      .when(people.length > shown.length, el => el.child(div().pl(4).text_size(12).text_color(t.muted).child("+" + (people.length - shown.length))));
  }

  // ── Drawing ──
  render(t, cx) {
    const root = v_flex().id("chat-page").relative().size_full().min_h(0).min_w(0).overflow_hidden()
      .bg(t.backdrop).text_color(t.text).font_family(t.type.ui).text_size(type.control)
      .on_size_change(({ width }, cx) => {
        const logical = Math.round(width / (settings().zoom || 1));
        if (this.width !== logical) { this.width = logical; cx.notify(); }
      });
    if (!this.chats || !this.directorFocus) return root.child(this.error
      ? emptyState(t, "The conversations cannot be read", this.error, button(t, this, "chat-retry", "Try again", (_, cx) => this.retry(cx)))
      : ChatPart.loading(t));
    root.on_key_down((e, cx) => { if (e.key === "escape" && this.back(cx)) cx.stop_propagation(); });
    if (!this.chats.length && this.mode !== "new") root.child(v_flex().size_full().items_center().justify_center().child(
      emptyState(t, "No conversations yet", "Your lead and devs ask each other things here. Read along, step in or start one.",
        button(t, this, "chat-new", "New conversation", (_, cx) => this.setMode("new", cx), "primary", directorIcon(t, "plus", t.ink)))));
    else {
      const open = this.mode === "new" || this.chat, wide = this.wide;
      root.child(h_flex().size_full().min_h(0).min_w(0).items_stretch()
        .when(wide || !open, el => el.child(this.list(t, wide)))
        .when(wide || open, el => el.child(v_flex().id("chat-main").flex_1().min_w(0).min_h(0)
          .child(this.mode === "new" ? this.newForm(t, wide) : this.chat ? this.conversation(t, wide)
            : v_flex().size_full().items_center().justify_center().text_color(t.muted).child("Choose a conversation")))));
    }
    syncControls(this, cx);
    return root;
  }
  strip(t, id, text, color, clear) {
    return h_flex().id(id).flex_none().w_full().max_w(READ).gap(8).items_center().px(12).py(8).rounded(radius.action).bg(color + "18")
      .child(div().flex_1().min_w(0).whitespace_normal().text_color(color).child(oneLine(text)))
      .child(iconButton(t, this, id + "-close", directorIcon(t, "close"), "Dismiss", (_, cx) => { clear(); cx.notify(); }));
  }
  bar(t) { return h_flex().flex_none().h(44).min_w(0).items_center().gap(8).px(16).border_b_1().border_color(t.divider); }

  list(t, wide) {
    const box = v_flex().id("chat-list").min_h(0).min_w(0).bg(t.panel).when(wide, el => el.flex_none().w(LIST).border_r_1().border_color(t.divider))
      .when(!wide, el => el.flex_1())
      .on_key_down((e, cx) => {
        const by = { down: 1, up: -1 }[e.keystroke];
        if (by && !this.typing) { cx.stop_propagation(); this.step(by, cx); }
      })
      .child(this.bar(t).child(div().flex_1().min_w(0).text_size(15).font_semibold().child("Chat"))
        .child(iconButton(t, this, "chat-new", directorIcon(t, "plus", t.text), "New conversation", (_, cx) => this.setMode("new", cx))));
    if (this.error) box.child(div().p(8).child(this.strip(t, "chat-error", `Showing what was read last. ${this.error}`, t.attention, () => { this.error = null; })));
    const all = sections(this.chats, this.kept);
    return box.child(v_flex().id("chat-list-scroll").flex_1().min_h(0).min_w(0).track_scroll(this.listScroll).overflow_y_scrollbar().p(8).gap(2)
      .children(all.flatMap(({ key, title, items }) => {
        const fold = key === "closed" && all.length > 1, shown = !fold || this.closedOpen;
        const head = h_flex().id("chat-section-" + key).flex_none().h(28).px(8).gap(6).items_center().rounded(radius.action)
          .text_size(12).font_medium().text_color(t.muted);
        if (fold) pressable(t, this, head.hover(s => s.bg(t.hover)), "chat-section-" + key, (_, cx) => { this.showClosed = !this.showClosed; cx.notify(); },
          `${items.length} closed ${items.length > 1 ? "conversations" : "conversation"}, ${shown ? "shown" : "hidden"}`);
        head.child(title).child(div().font_normal().child(fold ? `${items.length} ${shown ? "▾" : "▸"}` : String(items.length)));
        return [...(all.length > 1 || key !== "open" ? [head] : []), ...(shown ? items.map(chat => this.listRow(t, chat)) : [])];
      })));
  }
  listRow(t, chat) {
    const id = "chat-row-" + chat.id, on = this.selected === chat.id && this.mode !== "new", closed = chat.state !== "open";
    const fresh = on ? 0 : chat.unread, names = this.names(chat), title = oneLine(chat.title);
    const state = closed ? "" : chat.held ? "Paused" : !on && chat.asks ? "Asks you" : fresh ? `${fresh} new` : "";
    const el = v_flex().id(id).flex_none().w_full().min_w(0).h(56).justify_center().gap(4).px(8).rounded(radius.action)
      .when(on, el => el.bg(t.selected)).when(!on, el => el.hover(s => s.bg(t.hover)));
    return pressable(t, this, el, id, (_, cx) => this.select(chat, cx), [title, names, state, closed && "Closed"].filter(Boolean).join(". "))
      .child(h_flex().min_w(0).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().tooltip(title).when(fresh > 0, el => el.font_semibold()).when(!fresh, el => el.font_medium())
          .text_color(closed && !on ? t.secondary : t.text).child(title))
        .child(div().flex_none().text_size(12).text_color(t.muted).child(ago(chat.updated_at) || "")))
      .child(h_flex().min_w(0).gap(6).items_center().text_size(12).text_color(t.muted)
        .child(this.faces(t, chat, 16, on ? t.selected : t.panel))
        .child(div().flex_1().min_w(0).truncate().child(names))
        .when(chat.ticket, el => el.child(div().flex_none().child(oneLine(chat.ticket))))
        // The words always come with the color.
        .when(state, el => el.child(h_flex().flex_none().gap(4).items_center().font_medium().text_color(chat.held ? t.attention : t.doing)
          .child(div().size(6).rounded_full().bg(chat.held ? t.attention : t.doing)).child(state))));
  }

  backButton(t, wide) {
    return wide ? null : iconButton(t, this, "chat-back", div().text_size(18).child("‹"), "Back to the conversations", (_, cx) => {
      this.mode = null;
      if (!this.selected) cx.notify();
      else this.back(cx);
    });
  }
  conversation(t, wide) {
    const { chat, log } = this, title = oneLine(chat.title), open = chat.state === "open", back = this.backButton(t, wide);
    const toggle = mode => (_, cx) => this.setMode(this.mode === mode ? null : mode, cx);
    return v_flex().id("chat-conversation").size_full().min_h(0).min_w(0)
      .child(this.bar(t).when(back, el => el.pl(8).child(back))
        .child(div().min_w(0).truncate().text_size(15).font_semibold().tooltip(title).child(title))
        .when(chat.ticket, el => el.child(smallButton(t, this, "chat-ticket", oneLine(chat.ticket),
          (_, cx) => this.owner.openItem?.({ id: chat.ticket, folder: this.owner.boardFolder }, cx), "ghost").text_color(t.secondary).tooltip("Open the ticket")))
        .child(div().flex_1())
        .child(this.faces(t, chat, 22, t.backdrop))
        .when(open, el => el
          .child(smallButton(t, this, "chat-invite", "Invite", this.saving ? null : toggle("invite"), "ghost"))
          .child(smallButton(t, this, "chat-close", "Close", this.saving ? null : toggle("close"), "ghost").tooltip("End this conversation"))))
      .child(div().relative().flex_1().min_h(0).min_w(0).child(this.messages(t, chat, log))
        .when(log.below > 0 && !this.suggest?.items.length, el => el.child(h_flex().absolute().left(0).right(0).bottom(8).justify_center()
          .child(smallButton(t, this, "chat-below", `${log.below} new ${log.below > 1 ? "messages" : "message"} ↓`,
            (_, cx) => { this.toEnd(log, cx); cx.notify(); }).shadow_md())))
        .when(this.suggest?.items.length > 0, el => el.child(this.suggestions(t))))
      .child(this.foot(t, chat, open));
  }
  messages(t, chat, log) {
    const known = handlesOf(chat);
    const list = v_flex().id("chat-messages-" + chat.id).size_full().min_h(0).min_w(0).track_scroll(log.scroll).overflow_y_scrollbar()
      // The part under it grows while the user writes. Who was at the end stays there.
      .on_size_change((_size, cx) => { if (log.pinned) { this.toEnd(log, cx); cx.notify(); } })
      .items_center().px(16).pt(8).gap(16)
      .children(log.rows.map(row => div().flex_none().w_full().max_w(READ).min_w(0).child(this.row(t, chat, row, known))))
      .child(div().flex_none().h(1).w_full());
    if (log.error) return v_flex().size_full().items_center().justify_center().child(
      emptyState(t, "This conversation cannot be read", log.error, button(t, this, "chat-retry", "Try again", (_, cx) => this.retry(cx))));
    return list;
  }
  row(t, chat, row, known) {
    const line = (text, color) => h_flex().w_full().gap(8).items_center().text_size(12).text_color(color)
      .child(div().flex_1().h(1).bg(t.divider)).child(text).child(div().flex_1().h(1).bg(t.divider));
    if (row.kind === "earlier") return h_flex().justify_center().child(smallButton(t, this, "chat-earlier",
      `Show earlier messages (${row.count})`, (_, cx) => this.earlier(cx), "ghost"));
    if (row.kind === "day") return line(dayName(row.at), t.muted);
    if (row.kind === "new") return line("New", t.doing);
    if (row.kind === "event") return this.event(t, chat, row, known);
    const who = this.who(row.by, chat), mine = row.by === "user";
    const texts = row.items.map(m => this.text(t, chat, m, known, mine));
    if (mine) return v_flex().w_full().items_end().gap(4)
      .child(h_flex().gap(8).text_size(12).text_color(t.muted).child("You").child(clock(row.at)))
      .children(texts.map(text => div().max_w("85%").min_w(0).px(12).py(8).rounded(radius.action).bg(t.selected).child(text)));
    return h_flex().w_full().min_w(0).gap(12).items_start()
      .child(avatar(t, who.face, 28))
      .child(v_flex().flex_1().min_w(0).gap(6)
        .child(h_flex().min_w(0).gap(8).items_center().text_size(12).text_color(t.muted)
          .child(div().min_w(0).truncate().text_size(type.control).font_semibold().text_color(t.text).child(who.name))
          .when(who.note, el => el.child(who.note)).child(clock(row.at)))
        .children(texts));
  }
  event(t, chat, { m, event }, known) {
    const { from, who = [], at } = m.metadata, by = this.who(from.id, chat).name, others = this.names(chat, who);
    const text = { opened: `${by} started this with ${others}`, invited: `${by} invited ${others}`, joined: `${by} brought in ${others}`,
      left: `${by} left`, closed: `${by} closed this`, reopened: `${by} opened this again` }[event] || `${by}: ${oneLine(event)}`;
    return v_flex().w_full().items_center().gap(8)
      .child(div().max_w("100%").text_center().whitespace_normal().text_size(12).text_color(t.muted).child(`${text} · ${clock(at)}`))
      .when(event === "closed" && m.parts[0].text, el => el.child(v_flex().w_full().gap(4).px(12).py(8).rounded(radius.action).bg(t.tile)
        .child(div().text_size(12).text_color(t.muted).child("Summary")).child(this.text(t, chat, m, known))));
  }
  text(t, chat, m, known, mine) {
    const { n, reply_to: reply } = m.metadata, answered = reply && this.log.items[reply - 1];
    m.blocks ??= blocks(m.parts[0]?.text).map(block => block.code ? block : { lines: block.lines.map(line => ({ text: line, words: pieces(line, known) })) });
    const box = v_flex().min_w(0).gap(8).text_size(14).line_height("22px");
    if (answered) box.child(div().min_w(0).truncate().text_size(12).text_color(t.muted)
      .child(`↩ ${this.who(answered.metadata.from.id, chat).name}: ${excerpt(answered.parts[0]?.text)}`));
    return box.children(m.blocks.map((block, i) => block.code ? this.code(t, block, `chat-copy-${n}-${i}`, mine)
      : v_flex().min_w(0).children(block.lines.map(line => this.line(t, line)))));
  }
  line(t, { text, words }) {
    if (!text.trim()) return div().h(10);
    if (!words) return div().min_w(0).whitespace_normal().child(text);
    const name = el => el.font_semibold().px(3).rounded(4).bg(t.doing + "26");
    const look = { mention: name, you: el => name(el).text_color(t.doing),
      code: el => el.font_family(t.type.data).text_size(13) };
    return h_flex().min_w(0).flex_wrap().gap_x(3).items_center().pl(/^ */.exec(text)[0].length * 4)
      .children(words.map(word => h_flex().min_w(0).max_w("100%").children(word.map(({ text, kind }) => {
        const el = div().min_w(0).whitespace_normal().child(text);
        return kind ? look[kind](el) : el;
      }))));
  }
  code(t, { lang, lines }, id, mine) {
    const done = this.copied === id;
    return v_flex().w_full().min_w(0).rounded(radius.action).bg(mine ? t.panel : t.tile).overflow_hidden()
      .child(h_flex().h(28).pl(12).pr(4).items_center().text_size(12).text_color(t.muted)
        .child(div().flex_1().min_w(0).truncate().child(lang || "Code"))
        .child(smallButton(t, this, id, done ? "Copied" : "Copy", (_, cx) => {
          cx.write_to_clipboard(lines.join("\n"));
          this.copied = id;
          cx.notify();
          cx.timer.after(1500, cx => { if (this.copied === id) { this.copied = null; cx.notify(); } });
        }, "ghost").text_color(t.secondary)))
      .child(div().id(id + "-lines").w_full().min_w(0).overflow_x_scroll().px(12).pb(8)
        .child(v_flex().flex_none().font_family(t.type.data).text_size(13).line_height("20px")
          .children(lines.map(line => div().flex_none().whitespace_nowrap().child(line || " ")))));
  }

  // ── Under the messages ──
  foot(t, chat, open) {
    const box = v_flex().id("chat-foot").flex_none().w_full().min_w(0).items_center().gap(8).px(16).pt(8).pb(16);
    if (this.failed) box.child(this.strip(t, "chat-failed", this.failed, t.danger, () => { this.failed = null; }));
    if (this.notice) box.child(this.strip(t, "chat-notice", this.notice, t.attention, () => { this.notice = null; }));
    const inside = el => el.flex_none().w_full().max_w(READ).min_w(0);
    if (!open) return box.child(inside(h_flex()).gap(12).items_center().px(12).py(8).rounded(radius.action).bg(t.panel)
      .child(div().flex_1().min_w(0).whitespace_normal().text_color(t.secondary)
        .child(`Closed by ${this.names(chat, [chat.closed_by || "lead"])} · ${ago(chat.closed_at) || ""}`))
      .child(button(t, this, "chat-reopen", "Reopen", this.saving ? null : (_, cx) => this.reopen(cx))));
    if (this.mode === "invite") return box.child(inside(this.inviter(t, chat)));
    if (this.mode === "close") return box.child(inside(v_flex()).gap(8)
      .child(div().font_medium().child("Close this conversation"))
      .child(this.area(t, this.summary))
      .child(h_flex().gap(8).justify_end()
        .child(button(t, this, "chat-close-cancel", "Cancel", (_, cx) => this.setMode(null, cx), "ghost"))
        .child(button(t, this, "chat-close-confirm", "Close conversation", this.saving ? null : (_, cx) => this.finish(cx), "primary"))));
    if (chat.held) box.child(this.heldStrip(t, chat));
    const ready = this.composer.value().trim() && !this.saving;
    return box.child(inside(v_flex()).gap(8).child(this.area(t, this.composer))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child("Cmd or Ctrl + Enter sends"))
        .child(button(t, this, "chat-send", this.saving ? "Sending…" : "Send", ready ? (_, cx) => this.send(cx) : null, "primary"))));
  }
  // The arrows, Tab and Escape belong to the names offered while there are some.
  areaKey(state, e, cx) {
    if (e.keystroke === "cmd-enter") {
      cx.stop_propagation();
      return state === this.composer ? this.send(cx) : state === this.summary ? this.finish(cx) : this.start(cx);
    }
    const { suggest } = this, count = suggest?.items.length;
    if (!count) return;
    const by = { down: 1, up: -1 }[e.keystroke];
    if (by) suggest.at = (suggest.at + by + count) % count;
    else if (e.keystroke === "tab") this.takeSuggestion(cx);
    else if (e.keystroke === "escape") this.suggest = null;
    else return;
    cx.stop_propagation();
    cx.notify();
  }
  area(t, state) {
    return div().on_key_down((e, cx) => this.areaKey(state, e, cx)).w_full().min_w(0).px(8).py(6).rounded(radius.action).border_1().border_color(this.typing === state ? t.action : t.stroke)
      .bg(t.tile).text_size(14).line_height("22px").child(Textarea.new(state));
  }
  heldStrip(t, chat) {
    const { reason, limit, ids } = chat.held;
    const text = reason === "conversation" ? `Paused after ${limit} messages without you.`
      : `Paused: ${this.names(chat, ids)} sent ${limit} messages${ids.length > 1 ? " each" : ""} without you or the lead.`;
    return h_flex().id("chat-held").flex_none().w_full().max_w(READ).gap(12).items_center().px(12).py(8).rounded(radius.action).bg(t.attention + "18")
      .child(div().flex_1().min_w(0).whitespace_normal().text_color(t.attention).child(text))
      .child(button(t, this, "chat-go-on", "Let them go on", this.saving ? null : (_, cx) => this.goOn(cx)));
  }
  suggestions(t) {
    const { items, at } = this.suggest;
    return h_flex().absolute().left(0).right(0).bottom(0).px(16).justify_center().child(v_flex().id("chat-suggestions").w_full().max_w(READ)
      .p(4).rounded(radius.action).bg(t.panel).border_1().border_color(t.stroke).shadow_md()
      .children(items.map((agent, i) => this.agentRow(t, agent, "chat-suggest-" + agent.id, (_, cx) => this.takeSuggestion(cx, agent),
        { on: i === at, note: "@" + agent.handle }))));
  }
  agentRow(t, agent, id, click, { on = false, note = "", check = null } = {}) {
    const who = agent.id === "all" ? { name: agent.label, note: "", face: null } : this.who(agent.id, { people: [agent] });
    const state = agent.state ? agent.state[0].toUpperCase() + agent.state.slice(1) : "";
    const doing = [who.note, state, agent.ticket?.id].filter(Boolean).join(" · ");
    return pressable(t, this, h_flex().id(id).flex_none().w_full().min_w(0).h(36).px(8).gap(8).items_center().rounded(radius.action)
      .when(on, el => el.bg(t.selected)).when(!on, el => el.hover(s => s.bg(t.hover))), id, click,
    [who.name, doing, check == null ? "" : check ? "chosen" : "not chosen"].filter(Boolean).join(", "))
      .when(check != null, el => el.child(h_flex().flex_none().size(16).items_center().justify_center().rounded(4).border_1()
        .border_color(check ? t.primary : t.muted).when(check, el => el.bg(t.primary).text_color(t.ink).text_size(12).child("✓"))))
      .child(who.face ? avatar(t, who.face, 20) : directorIcon(t, "team", t.secondary, 20))
      .child(div().flex_none().font_medium().child(who.name))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(doing))
      .when(note, el => el.child(div().flex_none().text_size(12).text_color(t.muted).child(oneLine(note))));
  }
  waiting(t, agents, none) {
    return agents?.length ? null : div().py(8).whitespace_normal().text_color(this.agentsError ? t.danger : t.muted)
      .child(this.agentsError || (this.agents ? none : "Looking for who is running…"));
  }
  inviter(t, chat) {
    const inside = new Set(chat.people.filter(p => !p.left).map(p => p.id)), free = this.agents?.filter(a => !inside.has(a.id));
    const none = this.waiting(t, free, "Everyone who is running is already here.");
    return v_flex().gap(4)
      .child(h_flex().items_center().child(div().flex_1().font_medium().child("Invite to this conversation"))
        .child(button(t, this, "chat-invite-cancel", "Cancel", (_, cx) => this.setMode(null, cx), "ghost")))
      .when(none, el => el.child(none))
      .child(v_flex().id("chat-invite-list").max_h(220).overflow_y_scroll()
        .children((free || []).map(agent => this.agentRow(t, agent, "chat-invite-" + agent.id, (_, cx) => this.invite(agent, cx)))));
  }

  newForm(t, wide) {
    const { form } = this, back = this.backButton(t, wide), field = (name, hint, content) => v_flex().w_full().min_w(0).gap(6)
      .child(h_flex().gap(8).items_center().child(div().font_medium().child(name)).when(hint, el => el.child(div().text_size(12).text_color(t.muted).child(hint)))).child(content);
    const input = state => h_flex().items_center().w_full().min_w(0).h(32).px(8).rounded(radius.action).border_1().border_color(t.stroke).bg(t.tile).child(div().flex_1().min_w(0).child(Input.new(state)));
    const none = this.waiting(t, this.agents, "Nobody is running now.");
    const people = v_flex().w_full().when(none, el => el.child(none)).children((this.agents || []).map(agent => {
      const on = form.picked.has(agent.id);
      return this.agentRow(t, agent, "chat-pick-" + agent.id, (_, cx) => {
        if (on) form.picked.delete(agent.id); else form.picked.add(agent.id);
        form.error = null;
        cx.notify();
      }, { check: on });
    }));
    return v_flex().id("chat-new-form").size_full().min_h(0).min_w(0)
      .child(this.bar(t).when(back, el => el.pl(8).child(back)).child(div().text_size(15).font_semibold().child("New conversation")))
      .child(v_flex().id("chat-new-scroll").flex_1().min_h(0).min_w(0).overflow_y_scrollbar().items_center().p(16)
        .child(v_flex().flex_none().w_full().max_w(READ).min_w(0).gap(16)
          .child(field("Subject", "", input(form.title)))
          .child(field("With", "Everyone you choose is woken", people))
          .child(field("Ticket", "Optional", input(form.ticket)))
          .child(field("First message", "Optional", this.area(t, form.text)))
          .when(form.error || this.failed, el => el.child(div().id("chat-new-error").whitespace_normal().text_color(t.danger).child(oneLine(form.error || this.failed))))
          .child(h_flex().gap(8).justify_end()
            .child(button(t, this, "chat-new-cancel", "Cancel", (_, cx) => this.setMode(null, cx), "ghost"))
            .child(button(t, this, "chat-start", this.saving ? "Starting…" : "Start conversation", this.saving ? null : (_, cx) => this.start(cx), "primary")))));
  }
}
