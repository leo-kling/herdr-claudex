// Claudex — two AIs at full speed, one in charge. A Herdr mod.
//
// One cockpit per space, plus an optional Board tab:
//   [ bar: Claudex · version · Check for updates or Update · project · status · Start lead · Swap · Board · Side panel · ⋯ (Settings, Layout) ]
//   [ lead header  | Dev Team header               ]
//   [ LEAD session | dev list or dev header + feed ]
// · The LEAD (Claude Code or Codex, your choice) is the only one you talk to. It splits the work, briefs devs,
//   answers their questions, reviews and integrates; it brings you only what is yours to decide.
// · The DEVS (Codex, Claude, Antigravity or another Herdr agent) run in herdr-core terminals without a pane, driven by the lead with `claudex-dev`.
//   Pick one in Devs to watch its feed until you go back or it exits. You never need to talk to a dev.
// · Each header shows its session (from `claudex-status`) in its engine's own words: Claude Code → effort,
//   permission mode, context, cost, usage limits, skill; Codex → reasoning, access preset (approvals + sandbox),
//   context, usage limits with reset times, tokens; Antigravity (agy, devs only) → effort, permission mode, weekly
//   limit; plus the account and working folder. Settings (gear)
//   changes engines, models, effort and mode; the lead is restarted on its session (resume) to apply them; devs take
//   them at their next start.
//
// Contracts (labels, settings files, status JSON): CONTRACT.md in the Claudex repository.
//
// Copies of this mod, told apart by props:
//   {}                                   launcher (palette / New tab): opens the real tab of the shown space, closes
//   {space, folder}                      main: the bar (also shows layout progress), the layout, the status poller
//   {space, folder, part: "head", slot}  header of the lead ("lead") or of the feed ("feed")
//   {space, folder, part: "settings"}    settings popup
//   {space, folder, part: "files"}       the side panel (pane "Claudex files", right): changed files and +/− lines of
//                                        the main checkout or a dev's worktree, tickets, and a Plan usage card
//                                        (files.js, git parsers in gitstat.js)
//   {space, folder, part: "board"}       full-tab ticket board (tickets.js)
//   {space, folder, part: "editor", file, root}  the editor window, one for all tabs (editor.js)
// A tab mod has no props().pane: the space in the props is how a copy finds its tab (one Claudex tab per space).
// Header panes are recognised by their NAME (pane.rename right after their split).
//
// Layout rules learnt the hard way: one pane action per timer turn; pane.resize moves the NEAREST border, so only
// the bar (top), the lead and the feed (their top border = their header) and the lead's right border are resized;
// missing panes are split off their neighbour and swapped into place; nothing is done to a tab that is not on screen.
import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex, Checkbox, Input, InputState, Popover, Popup, ScrollHandle, Select, Switch } from "gpui-base";
import { ago, claudePermission, codexAccess, engineTint, fmtReset, limitTip, tok, usageLevel, usageLimits, usageLine, usagePaceText, usageStatus, usageVerdict } from "./terms.js";
import { exec, hc, home, appHome, knownAgents, readTextFile, writeTextFile, theme, checking, focused, panes, spaces, terminals, run, props, window, shared, setShared, openOverlay, closeOverlay } from "herdr";
import { FilesPart } from "./files.js";
import { TicketsPart, ticketCommand } from "./tickets.js";
import { READ, parseWorktrees } from "./gitstat.js";
import { EditorPart } from "./editor.js";

const MOD = "claudex";
const TAB_NAME = "Claudex";
const FEED = "Claudex";                     // feed pane name: "Claudex" or "Claudex · <task>"
const HEAD = { lead: "🧑‍💼 Tech Lead Dev", feed: "🧑‍💻 Dev Team" };  // header pane names (Herdr draws them)
const OLD_HEAD = { lead: ["Claudex lead info"], feed: ["Claudex dev info"] }; // earlier names, renamed on sight
// Copies of this source share a module. Only the main copy owns the live data for a space.
const live = new Map();
// Panes of New tab launcher copies still open. A main copy born from one must never take that pane as its bar:
// Herdr can publish the new tab after the main copy's init, when the launcher's pane is the only candidate.
const launchers = new Set();
const localTerminal = (t) => t?.state === "live" && !t.machine && t.address && !t.address.includes("/");
const localOnly = "Claudex needs a local space. Remote spaces are not supported.";
const unverified = "Unverified panes. Wait for reconnection or use Layout to create new panes.";
const redraw = () => setShared("claudex.rev", (Number(shared("claudex.rev")) || 0) + 1);
let cleaned = false;
function clearLegacy(cx) {
  const clear = (key) => { if (shared(key) != null) setShared(key, null); };
  clear("claudex.shown");
  for (const s of spaces()) clear(`claudex.status.${s.id}`);
  if (cleaned) return;
  // shared() has no key iterator. Include records for spaces that have since been deleted.
  cx.spawn(async () => {
    try {
      const keys = Object.keys(JSON.parse(await readTextFile(`${appHome()}/shared.json`) || "{}"));
      for (const key of keys) if (key.startsWith("claudex.status.")) clear(key);
      cleaned = true;
    } catch {} // Keep clearing known space ids if the backing file isn't readable.
  });
}
const isHead = (p) => p?.mod === MOD && Object.values(HEAD).includes(p?.name);
const FILES_NAME = "Claudex files";         // the Files column pane (recognised by its name, like the headers)
const isFiles = (p) => p?.mod === MOD && p?.name === FILES_NAME;
const BOARD_TITLE = "Claudex Board";
const openCount = tickets => tickets?.error ? "!" : tickets?.open?.length ?? "…";
// tab.new can publish the tab before the Board copy has named its pane. Never take it for a launcher or bar.
const isBoard = (p, tab) => p?.mod === MOD && (p.name === BOARD_TITLE || p.name === "Claudex board"
  || (!p.name && (tab?.name === BOARD_TITLE || tab?.name === "Board") && (tab.panes ?? 1) === 1));
function boardIn(space) {
  const tabs = new Map(space.tabs.map(tab => [tab.id, tab]));
  const candidates = panes().filter(p => tabs.has(p.tab) && isBoard(p, tabs.get(p.tab)));
  return candidates.find(p => p.name) || candidates[0];
}

// Match Files' main checkout, including spaces opened inside a linked worktree.
async function projectWorktrees(folder) {
  const wt = await exec("env", ["LC_ALL=C", "git", ...READ, "worktree", "list", "--porcelain"], { cwd: folder, timeout: 10000 });
  if (wt.code !== 0 && /not a git repository/i.test(wt.stderr)) return [];
  const list = wt.code === 0 ? parseWorktrees(wt.stdout).filter(w => !w.bare && !w.prunable) : [];
  if (!list.length) throw new Error(wt.stderr?.trim() || "Cannot find the main checkout");
  return list;
}
const ROLE = "claudex.role", TASK = "claudex.task", PROJECT = "claudex.project", ENGINE = "claudex.engine";
// The lead and feed terminals also carry their split marker as a core label. Labels, the address and the creation time
// survive a core restart (the core relaunches a lost terminal as a plain shell); the marker in argv does not.
const MARKER = "claudex.marker";
const LAYOUT = "claudex-7";                 // stamp of the applied layout: change it to re-apply on every tab
const BAR = 46, HEADER_INSET = 10;          // Herdr's pane title extends ~10px below its minimum pane height
const HEAD_H = 52, CARD_W = 640, CARD_H = 76;
const FILES_W = 320;                        // px added to the Files column's minimum width
const FEED_LIFT = 12;                       // px the idle feed's title bar sits above the window's bottom edge
const RESIZE_PX = 120, RESIZE_WAIT = 600;   // window change on either axis, then ms without another change
const POLL_MS = 4000;
const RESTART_WAIT = 60000;
const restartQueued = "Restart queued. Waiting for the lead to be idle.";
const outsideGit = "This folder is not a Git repository. Open a project folder or choose Start anyway.";
const LOADER_MAX = 25000, LOADER_STALE = 6000;  // ms: the loader never covers the window longer / without a heartbeat
const LEAD_ENGINES = ["claude", "codex"];           // can lead; their accounts are folders
const FULL_ENGINES = [...LEAD_ENGINES, "agy"];       // full dev support (agy: Antigravity CLI, one account)
const ENGINE_ALIASES = { antigravity: "agy" };       // Herdr's catalog key → Claudex's engine key
// Herdr catalog agents another engine replaces (Gemini CLI → Antigravity): hidden unless config.json's engines names them.
const SUPERSEDED = { gemini: "agy" };
const superseded = (key, config) => Object.hasOwn(SUPERSEDED, key) && !Object.hasOwn(object(config?.engines) ? config.engines : {}, key);
const validText = (value) => typeof value === "string" && Boolean(value.trim()) && !value.includes("\0");
const validKey = (key) => validText(key) && key !== "claudex";
const engineKey = (key) => (typeof key === "string" && Object.hasOwn(ENGINE_ALIASES, key) ? ENGINE_ALIASES[key] : key);
const fullEngine = (key) => FULL_ENGINES.includes(key);
const leadEngine = (key) => LEAD_ENGINES.includes(key);
// Usage windows each engine reports, in display order: Codex and Antigravity are weekly (Antigravity may add a day).
const limitLabels = (engine) => engine === "claude" ? ["5h", "week"] : engine === "agy" ? ["day", "week"] : ["week"];
let programs = new Map(), refreshingAgents, nextAgentCheck = 0;
const DEFAULT_MODELS = { claude: ["opus", "sonnet", "haiku"], codex: [] };  // agy: `agy models` (agyModels)
const modDir = () => `${appHome()}/mods/claudex`;
const toolPath = (name) => `${modDir()}/bin/${name}`;
const leadTools = ["claudex-dev", "claudex-ticket", "claudex-restart-lead"];
const interpreter = () => "python3"; // every bundled tool is a Python script (bin/*: #!/usr/bin/env python3)
const tool = (name, args, timeout) => exec(interpreter(name), [toolPath(name), ...args], { timeout });

// Herdr keeps the environment it was started with. Started from a terminal, it carries that terminal's
// HC_TERMINAL_ID, and hc then tags each send as a message from it (<hc from="t1">…</hc>): a shell cannot
// parse that, and an agent reads it as a peer's report. Text the mod types speaks for no terminal.
const hcAnon = ["-u", "HC_TERMINAL_ID", "-u", "HC_SCOPE", "hc"];
async function hcSend(terminal, text) {
  const args = ["send", terminal, text];
  const r = await exec("env", [...hcAnon, ...args], { timeout: 120000 });
  return r.code === 127 ? hc(args) : r; // hc missing from PATH: Herdr's own hc still delivers it
}

// One installation for all spaces. Keep the in-flight click across popup closes and mod reloads,
// but never persist an install request. Only the revision used to redraw the views goes to disk.
const updates = globalThis[Symbol.for("claudex.updates")] ??= {};
let nextUpdateCheck = 0;

async function updateTool(command, args = []) {
  const result = await tool("claudex-update", [command, ...args], command === "apply" ? 180000 : 60000);
  if (result.code !== 0) throw new Error(result.stderr?.trim() || `claudex-update ${command} failed`);
  return JSON.parse(result.stdout);
}

async function loadChangelog() {
  const request = updates.loading = {};
  let releases;
  try {
    releases = (await updateTool("changelog")).releases;
  } catch {} // The update action still works without release notes.
  if (updates.loading !== request) return;
  updates.loading = null;
  updates.releases = Array.isArray(releases) ? releases.filter(r => r?.version && Array.isArray(r.entries)) : [];
  redraw();
}

async function checkUpdates() {
  const previous = updates.check;
  let check;
  try { check = await updateTool("check"); } catch {} // No bar warning for an unavailable update service.
  if (updates.busy || previous !== updates.check) return; // A click superseded this read.
  updates.check = check;
  updates.latest = check?.available === true && !check.error ? check.latest : null;
  if (updates.latest) updates.result = null;
  redraw();
  // changelog may fetch origin. Reuse its notes while the CLI returns the same cached check.
  const fresh = check?.checked_at !== previous?.checked_at || check?.latest !== previous?.latest;
  const installed = check?.current && previous?.current !== check.current;
  if ((updates.latest && (fresh || !updates.releases)) || (installed && updates.releases)) await loadChangelog();
}

const CHECK_SHOWN_MS = 5000;
const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);

// Check for updates: a fresh lookup now (--max-age 0), shared with the hourly check. Up to date and
// Check failed stay for CHECK_SHOWN_MS. An available release turns the button into Update to vX.
function checkNow(cx) {
  if (updates.busy || updates.checking) return;
  updates.checking = true;
  updates.result = null;
  redraw();
  cx.spawn(async (cx) => {
    let check, error;
    try { check = await updateTool("check", ["--max-age", "0"]); } catch (e) { error = String(e?.message ?? e); }
    updates.checking = false;
    if (updates.busy) return redraw();
    if (check) {
      updates.check = check;
      updates.latest = check.available === true && !check.error ? check.latest : null;
      error = check.error || null;
    }
    const at = Date.now();
    const result = updates.latest ? null : error
      ? { ok: false, at, tip: error.replace(/^claudex-update:\s*/, "") }
      : { ok: true, at, tip: `Checked ${clock(Number.isInteger(check?.checked_at) ? check.checked_at * 1000 : at)}` };
    updates.result = result;
    redraw();
    if (result) cx.timer?.after?.(CHECK_SHOWN_MS, () => { if (updates.result === result) { updates.result = null; redraw(); } });
    if (updates.latest) await loadChangelog();
  }, { owner: null });
}

function applyUpdate(cx, space, version) {
  if (updates.busy || !version || updates.latest !== version) return;
  updates.busy = true;
  updates.space = space;
  updates.notice = null;
  redraw();
  cx.spawn(async () => {
    try {
      const { to } = await updateTool("apply");
      if (!to) throw new Error("Missing version from claudex-update apply");
      updates.check = { current: to };
      updates.latest = null;
      updates.failed = false;
      updates.notice = `Updated to v${to}. Restart the lead to use it.`;
      updates.releases = null;
    } catch (e) {
      updates.failed = true;
      updates.notice = String(e?.message ?? e);
    } finally { updates.busy = false; redraw(); }
    if (!updates.failed) await loadChangelog();
  }, { owner: null });
}

const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const ACCOUNT_ENV = { claude: "CLAUDE_CONFIG_DIR", codex: "CODEX_HOME" }; // how a role's account (a config folder) is applied

// The overview lives in the header. Keep the feed's own terminal blank at minimum height (exiting closes its pane).
const IDLE = [
  "trap : INT TERM HUP QUIT TSTP; stty -echo 2>/dev/null",
  "printf '\\033[?25l'; while :; do sleep 3600 & wait $!; done",
].join("\n");
const FEED_ARGV = ["bash", "-c", IDLE];

const norm = (p) => (p ?? "").replace(/\/+$/, "");
const tilde = (p) => (p?.startsWith("~/") ? `${home()}${p.slice(1)}` : p);
const cut = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + "…" : s || "");
const oneLine = (s) => String(s).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]+/g, " ");
const base = (f) => norm(f).split("/").pop() || f;
const stateOf = (t) => (typeof t?.status === "string" ? t.status : t?.status?.state) || null;
const devSlug = (d) => d.labels?.["claudex.slug"] || d.name?.replace(/^cx-/, "");
const numberedTitle = (number, title) => number ? `Dev #${number} · ${title}` : title;
const devLabel = (t, cards) => {
  const label = t.labels?.["claudex.number"];
  const number = (label && TicketsPart.devNumber(label)) || cards?.numbers?.[devSlug(t)];
  return numberedTitle(number, t.labels?.[TASK] || t.name || t.address || "?");
};
// "Dev #3", or the dev's task or name before it has a number.
const devShort = (t, cards) => {
  const label = t.labels?.["claudex.number"];
  const number = (label && TicketsPart.devNumber(label)) || cards?.numbers?.[devSlug(t)];
  return number ? `Dev #${number}` : cut(t.labels?.[TASK] || t.name || t.address || "?", 24);
};

const concrete = value => validText(value) && !/^default( model)?$/i.test(value.trim()) ? value : "";
const defaultChoice = value => value ? `Default (${value})` : "Default";
// Account defaults are shared by the dialog, bar and headers. Publish only a redraw, never account data.
const defaultsCache = new Map();
function accountDefaults(cx, engine, account) {
  const dir = tilde(account) || "default", key = JSON.stringify([engine, dir]), now = Date.now();
  const cached = defaultsCache.get(key);
  if (cached?.expires > now) return cached;
  if (!cx || !fullEngine(engine)) return {};
  for (const [k, entry] of defaultsCache) if (entry.expires <= now) defaultsCache.delete(k);
  const entry = { expires: now + 180000 };
  defaultsCache.set(key, entry);
  cx.spawn(async () => {
    try {
      // Match the launch fallback for a saved folder that has disappeared.
      const missing = dir !== "default" && (await exec("test", ["-d", dir], { timeout: 1000 })).code !== 0;
      const r = await tool("claudex-status", ["defaults", "--engine", engine, "--account", missing ? "default" : dir, "--json"], 5000);
      if (r.code !== 0) throw new Error();
      const result = JSON.parse(r.stdout);
      entry.model = concrete(result.model_label) || concrete(result.model);
      entry.effort = concrete(result.effort);
      // Antigravity: one account and how it signed in (claudex-status shows only verified methods).
      entry.auth = validText(result.auth) ? result.auth : "";
      entry.accountLabel = validText(result.account?.label) ? result.account.label : "";
    } catch { entry.expires = Date.now() + 30000; }
    redraw();
  }, { owner: null });
  return entry;
}
// Antigravity's models ([{id, label}] from `claudex-status models`, which caches `agy models` a day). Never waits:
// the first call returns what is known and redraws when the list arrives.
let agyModelCache = null;
function agyModels(cx) {
  const now = Date.now();
  if (agyModelCache?.expires > now || !cx) return agyModelCache?.list || [];
  const entry = agyModelCache = { expires: now + 600000, list: agyModelCache?.list || [] };
  cx.spawn(async () => {
    try {
      const r = await tool("claudex-status", ["models", "--engine", "agy", "--json"], 45000);
      const list = r.code === 0 ? JSON.parse(r.stdout) : null;
      if (!Array.isArray(list)) throw new Error();
      entry.list = list.filter((m) => validText(m?.id)).map((m) => ({ id: m.id, label: validText(m.label) ? m.label : m.id }));
      if (!entry.list.length) entry.expires = Date.now() + 60000;
    } catch { entry.expires = Date.now() + 60000; }
    redraw();
  }, { owner: null });
  return entry.list;
}

const progressWidth = 46;
const devCounts = (devs) => {
  const working = devs.filter((d) => stateOf(d) === "working").length;
  const waiting = devs.filter((d) => stateOf(d) === "blocked").length;
  return { label: `${devs.length}${waiting ? ` · ${waiting} waiting` : working ? ` · ${working} working` : ""}`,
    tip: `${devs.length} dev${devs.length === 1 ? "" : "s"} · ${working} working · ${waiting} waiting` };
};
const devAge = (d) => {
  if (!d.created_ms) return "";
  const m = Math.max(0, Math.floor((Date.now() - d.created_ms) / 60000));
  return m < 1 ? "<1m" : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d`;
};
const quote = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;
const stateDot = (t, tint, state) => div().size(7).flex_none().rounded_full()
  .bg(state === "working" ? tint : state === "blocked" ? t.ansi3 : t.dim)
  .when(state === "working", (el) => el.loop("opacity", { from: 0.4, to: 1, period: 1200 }));
const banner = (t, id) => v_flex().id(id).px(8).gap(2).bg(t.background)
  .text_color(t.foreground).text_size(11.5).overflow_hidden();
const bannerLine = () => h_flex().w_full().min_w(0).gap(6).items_center();

// Only quote text from the private queue. Keep terminal input on a single line.
function ticketMessage(event, status) {
  const { id, kind, assignee, outcome } = event;
  const title = cut(oneLine(event.title), 120);
  const chars = typeof event.comment === "string" ? Array.from(oneLine(event.comment).trim()) : [];
  const clipped = chars.length > 300;
  const text = clipped ? chars.slice(0, 299).join("") + "…" : chars.join("");
  const comment = text ? ` Comment: ${JSON.stringify(text)}.` : "";
  // Tell the lead only what really happened to the dev.
  const dev = {
    __proto__: null,
    interrupted: "Its dev was interrupted",
    "not-working": "Its dev was not working, so it was not interrupted",
    "not-running": "No running dev was found for it",
    unverified: "Its dev's terminal could not be verified, so nothing was interrupted",
    failed: "Claudex could not interrupt its dev, which may still be working: tell the user",
  }[outcome] || "Its dev was not interrupted";
  return {
    __proto__: null,
    now: `Claudex: the user forced ${id} now: "${title}". Do it before anything else (claudex-ticket show ${id}).${comment}`,
    cancel: `Claudex: the user canceled ${id}: "${title}". ${dev}.${comment} Stop its dev, keep the worktree and branch, and ask the user whether to keep or drop the work.`
      + (clipped ? ` Read claudex-ticket show ${id}.` : ""),
    pause: status === "backlog"
      ? `Claudex: the user moved ${id} to the backlog: "${title}". ${dev}; leave the ticket and its dev alone until it is moved back to todo.`
      : `Claudex: the user paused ${id}: "${title}". ${dev}; leave the ticket and its dev alone until it is resumed.`,
    blocked: `Claudex: the user marked ${id} blocked: "${title}". ${dev}.${comment} Stop dispatching it and leave its dev idle; read claudex-ticket show ${id}.`,
    close: `Claudex: the user closed ${id}: "${title}". Stop working on it: stop its dev, remove its worktree once its work is merged; ask the user before dropping unmerged work.`,
    resume: `Claudex: the user resumed ${id}: "${title}". Continue it (claudex-ticket show ${id}); its dev keeps its context.${comment}`,
    reopen: `Claudex: the user reopened ${id}: "${title}". Pick it up again (claudex-ticket show ${id}).${comment}`,
    comment: `Claudex: the user commented on ${id}: "${title}".${comment} Read claudex-ticket show ${id}, then act on it or answer with claudex-ticket comment ${id} --by lead.`,
    new: `Claudex: the user added ${id}: "${title}" (assignee ${assignee}). Pick it up (claudex-ticket show ${id}).${comment}`,
  }[kind];
}

// An agent runs in the pane (not its shell): Claude Code or Codex.
const engineIn = (p) => {
  const k = p?.program?.key, a = p?.app;
  if (p?.program?.shell) return null;
  if (k === "claude" || a === "claude-code") return "claude";
  if (k === "codex" || a === "codex") return "codex";
  return null;
};
const money = (n) => (n == null ? null : `$${Number(n).toFixed(2)}`);
const settingsDir = () => `${appHome()}/data/claudex`;
const commitDate = (iso) => {
  const d = new Date(iso);
  if (!iso || !Number.isFinite(d.getTime())) return "";
  const month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[d.getMonth()];
  const pad = (n) => String(n).padStart(2, "0");
  return `${month} ${d.getDate()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function badgeInk(color, engine) {
  if (fullEngine(engine)) return "#101722";
  // Use contrasting ink for Herdr tiles and the theme's warning red.
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(color.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff";
}

// Sweep hue from 120° to 0° at constant saturation and value. Use darker ink on light backgrounds.
function limitColor(background, used) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16));
  const light = 0.299 * r + 0.587 * g + 0.114 * b > 140;
  const lo = light ? 12 : 72, hi = light ? 128 : 250;
  const channel = (x) => Math.round(lo + (hi - lo) * Math.min(1, x)).toString(16).padStart(2, "0");
  return `#${channel(used * 2)}${channel((1 - used) * 2)}${channel(0)}`;
}

export default class Claudex extends View {
  init(_props, cx) {
    const P = props() || {};
    this.part = P.part || (!P.space && !P.folder ? "launcher" : "main");
    this.config = {};
    this.stateFile = { projects: {} };
    this.pick = null;
    this.pickAt = Date.now();
    this.feedShows = null;
    if (this.part === "launcher") {
      if (checking()) { this.lost = true; return; }
      this.launcherFocus = focused();
      // Open where the tab we came from is (like a new Claude or zsh tab): claudex-open passes its cwd as `from`,
      // the palette leaves focus on the previous terminal for a moment.
      this.launcherFrom = { cwd: norm(P.from || this.launcherFocus?.cwd), space: P.from ? null : this.launcherFocus?.space };
      this.excludedTabs = new Set();
      this.launcher = this.captureLauncher();
      cx.timer.after(250, (cx) => this.launch(cx));
      return;
    }
    if (!checking()) {
      if (this.part === "loader") { this.initLoader(cx); return; }
      const space = this.space();
      if (!space) { this.unavailable = localOnly; return; }
      this.spaceId = space.id;
      if (this.part === "board") {
        this.syncBoard(cx, true);
        cx.timer.every(500, cx => this.syncBoard(cx));
        return;
      }
      if (this.part === "main" || this.part === "settings") {
        // Closing the popup must not strand a shared refresh in progress.
        cx.spawn(() => this.refreshAgents(), { owner: null });
      }
      if (this.part === "main") {
        clearLegacy(cx);
        // Open where this space's terminals are now (focused one first), not where the space was made.
        const ps = panes(), inSpace = new Set((space.tabs ?? []).map((t) => t.id));
        const here = (ps.find((p) => p.focused && inSpace.has(p.tab) && p.cwd) || ps.find((p) => inSpace.has(p.tab) && p.cwd))?.cwd;
        this.spaceFolder = norm(P.folder || here || space.folder || home());
        this.live = { folder: this.spaceFolder };
        live.set(space.id, this.live);
        try { this.owned = JSON.parse(localStorage.getItem("claudex.panes")) || {}; } catch { this.owned = {}; }
        this.mine();
      }
    }
    if (this.part === "files" || this.part === "editor") {
      this.sub = this.part === "files" ? new FilesPart(this) : new EditorPart(this);
      if (!checking()) {
        if (this.part === "files") {
          this.filesFolder = this.panelFolder();
          cx.timer.every(500, (cx) => this.syncFiles(cx));
        }
        this.sub.init(cx);
      }
      return;
    }
    if (checking()) return;
    cx.spawn(async (cx) => {
      await this.loadSettings();
      if (this.part === "settings") {
        await refreshingAgents;
        if (!this.settingsError) await this.loadEngines();
      }
      if (this.part === "main") {
        this.spaceRoot = this.project;
        await this.loadPrompts();
      }
      this.ready = true;
      if (this.part === "main") this.followProject(cx);
      cx.notify();
    });
    if (this.part === "settings") { this.draft = null; this.loadAccounts(cx); return; }
    if (this.part === "head") {
      if (P.slot === "feed") cx.timer.every(2000, (cx) => this.pollDevCards(cx));
      // The status batch from main refreshes the figures; saved settings (roles, multiple account devs) are re-read here.
      this.settingsRev = shared("claudex.settings.rev") || 0;
      this.headFolder = this.folder();
      cx.timer.every(500, (cx) => {
        const rev = shared("claudex.settings.rev") || 0;
        if (rev === this.settingsRev && this.headFolder === this.folder()) return;
        this.headFolder = this.folder();
        this.settingsRev = rev;
        cx.spawn(async (cx) => { await this.loadSettings(); cx.notify(); });
      });
      return;
    }
    // ── main ──
    this.settingsRev = shared("claudex.settings.rev") || 0;
    this.bornAt = Date.now();
    const kick = cx.timer.every(150, (cx) => {
      if (!this.ready || window()?.visible === false) return;
      kick.cancel();
      if (!this.building && this.onScreen() && !this.leadOf(this.inTab())) { this.builtAt = Date.now(); this.ensure(false, cx); }
    });
    // Saved settings and "Save and restart lead" requests: two shared reads, checked often so Save acts at once.
    cx.timer.every(200, (cx) => {
      if (!this.ready || this.building) return;
      if (!this.onScreen()) {
        // The verified lead can change projects while the user is looking at Board.
        if (this.visibleBoard()) this.followProject(cx);
        return;
      }
      if (this.followProject(cx)) return;
      const rev = shared("claudex.settings.rev") || 0;
      const req = shared("claudex.restart");
      const restart = req?.space === (props() || {}).space && req.at > (this.restartAt || this.bornAt);
      if (restart && req.folder && req.folder !== this.folder()) {
        this.restartAt = req.at;
        this.notice = "Settings saved. Restart cancelled because the project changed.";
        cx.notify();
      } else if (restart && this.restartLead(cx, "Settings applied")) {
        this.restartAt = req.at;
        if (this.launching) this.settingsRev = rev; // Start lead already reloads the saved settings.
      }
      this.checkResize(cx);
      if (rev === this.settingsRev) return;
      this.settingsRev = rev;
      cx.spawn(async (cx) => { await this.loadSettings(); cx.notify(); });
    });
    // claudex-restart-lead writes data/claudex/restart.json {terminal, at}; consumed once (marked done) by our lead.
    cx.timer.every(1000, (cx) => {
      if (!this.ready || this.building || !this.onScreen() || this.readingRestart) return;
      const lead = this.leadOf(this.inTab());
      if (!lead) return;
      const target = this.owned.lead;
      this.readingRestart = true;
      cx.spawn(async (cx) => {
        try {
          const path = `${settingsDir()}/restart.json`, text = await readTextFile(path), req = JSON.parse(text ?? "null");
          if (req?.terminal !== lead.terminal || req.done || !Number.isFinite(req.at)
            || Date.now() - req.at >= 600000 || target !== this.owned.lead || !this.currentLead(target)) return;
          // If the expected-text write failed, retry just the acknowledgement for that request.
          if (this.accepted?.target !== target || this.accepted.at !== req.at) {
            if (!this.restartLead(cx, "Restart requested")) return;
            this.accepted = { target, at: req.at };
          }
          await writeTextFile(path, JSON.stringify({ ...req, done: Date.now() }) + "\n", text);
        } catch {} finally { this.readingRestart = false; }
      });
    });
    cx.timer.every(500, (cx) => this.checkRestart(cx));
    cx.timer.every(500, (cx) => this.deliverTickets(cx));
    cx.timer.every(1500, (cx) => {
      if (!this.ready || this.building || !this.onScreen()) return;
      const t = this.inTab();
      // A header pane still under an earlier name takes the current one (one pane action per turn).
      const old = ["lead", "feed"].map((slot) => [slot, this.headOf(t, slot)]).find(([slot, h]) => h && h.name !== HEAD[slot]);
      if (old) { run("pane.rename", { pane: old[1].pane, name: HEAD[old[0]] }); return; }
      const has = Boolean(this.filesOf(t)); // Files column closed by hand: hidden, and kept hidden
      if (this.filesSeen && !has && this.filesWanted()) this.setFilesWanted(false);
      this.filesSeen = has;
      const broken = !this.leadOf(t) || !this.feedOf(t) || !this.headOf(t, "lead") || !this.headOf(t, "feed")
        || localStorage.getItem("claudex.layout") !== LAYOUT || has !== this.filesWanted();
      if (!broken && this.notice === unverified) { this.notice = null; cx.notify(); }
      if (broken && Date.now() - (this.builtAt || 0) > 5000) { this.builtAt = Date.now(); this.ensure(false, cx); }
      this.labelPanes(cx, t);
      if (!broken) this.recoverLead(cx);
    });
    // Respond to picks promptly. Only scan the terminals once a second when the feed is settled.
    cx.timer.every(150, (cx) => {
      if (!this.ready || this.building) return;
      const now = Date.now(), last = this.feedCheck || 0;
      if (now - last < 1000 && (shared("claudex.pick")?.at || 0) < last) return;
      this.feedCheck = this.syncFeed(cx) ? now : 0;
    });
    cx.timer.every(POLL_MS, (cx) => {
      if (!updates.busy && Date.now() >= nextUpdateCheck) {
        nextUpdateCheck = Date.now() + 3600000;
        cx.spawn(checkUpdates, { owner: null });
      }
      if (this.ready && this.onScreen()) {
        if (Date.now() >= nextAgentCheck) cx.spawn(() => this.refreshAgents(), { owner: null });
        this.poll(cx);
      }
    });
  }

  // Herdr calls close() when this copy goes (reload, pane or overlay closed): bounded cleanup per part.
  async close(cx) {
    this.closed = true;
    if (this.live && live.get(this.spaceId) === this.live) {
      live.delete(this.spaceId);
      redraw();
    }
    if (this.launcherPane) launchers.delete(this.launcherPane);
    this.board?.closeForm();
    for (const input of this.commandInputs?.values() || []) input.release();
    this.closeLoader();
    await this.sub?.close?.(cx);
  }

  // ── Settings: config.json (hand-written defaults) + state.json (this popup's choices, per project) ──
  // The local catalog is shared across spaces. Only its launch data goes to disk, never into shared().
  refreshAgents() {
    if (!refreshingAgents) {
      nextAgentCheck = Date.now() + 300000;
      refreshingAgents = this.syncAgents().catch(() => {}).finally(() => { refreshingAgents = null; });
    }
    return refreshingAgents;
  }
  async syncAgents() {
    const dir = settingsDir(), path = `${dir}/agents.json`;
    const text = await readTextFile(path).catch(() => undefined);
    let old;
    try { old = JSON.parse(text); } catch {} // Repair a malformed cache on the next successful check.
    let entries;
    try { entries = await knownAgents(); } catch {
      if (programs.size || !Array.isArray(old?.agents)) return;
      entries = old.agents;
    }
    const next = new Map(), agents = [];
    for (const entry of entries) {
      const { name, run, installed, icon, tint, tile } = entry || {}, key = engineKey(entry?.key);
      if (!validKey(key) || next.has(key) || !Array.isArray(run) || !validText(run[0])
          || !run.every((arg) => typeof arg === "string" && !arg.includes("\0"))) continue;
      if (!fullEngine(key) && FULL_ENGINES.some((e) => this.engineOffset(e, run, true))) continue;
      const label = validText(name) ? name : key;
      next.set(key, { name: label, icon, tint, tile, installed: typeof installed === "boolean" ? installed : undefined });
      agents.push({ key, name: label, run: fullEngine(key) ? [key] : run, installed: installed === true });
    }
    programs = next;
    redraw();
    if (text === undefined || entries === old?.agents || (Number.isFinite(Date.parse(old?.updated_at))
        && JSON.stringify(old.agents) === JSON.stringify(agents))) return;
    const updated = JSON.stringify({ updated_at: new Date().toISOString(), agents }, null, 2) + "\n";
    if (text !== null) return writeTextFile(path, updated, text);
    // writeTextFile guarantees atomic replacement for existing files. Publish a first file only once complete.
    await exec("mkdir", ["-p", dir]);
    const tmp = await exec("mktemp", [`${dir}/.agents.XXXXXXXXXX`]);
    if (tmp.code !== 0) return;
    const stage = tmp.stdout.replace(/\n$/, "");
    try {
      await writeTextFile(stage, updated, "");
      await exec("ln", [stage, path]);
    } finally { await exec("rm", ["-f", stage]); }
  }

  async loadEngines() {
    try {
      const result = await exec("env", [`HERDR_APP_HOME=${appHome()}`, "python3", toolPath("claudex-dev"), "engines", "--json"],
        { cwd: this.folder(), timeout: 5000 });
      const rows = result.code === 0 && JSON.parse(result.stdout);
      if (!Array.isArray(rows) || !rows.some((e) => e.default)) throw new Error();
      if (this.closed) return;
      this.engines = rows.sort((a, b) => Number(b.installed) - Number(a.installed));
      this.draftBase = this.roles();
      this.draft = JSON.parse(JSON.stringify(this.draftBase));
      const dev = this.draft.dev;
      this.selectedAgent = dev.engine = rows.find(e => e.default).key;
      // The CLI resolves legacy lead_as_dev and multi_account permissions until the first explicit save.
      dev.engines ??= rows.filter(e => e.allowed).map(e => e.key);
      if (!dev.engines.includes(dev.engine)) dev.engines.push(dev.engine);
      this.commandInputs = new Map();
      for (const { key, command, settings } of rows) {
        if (fullEngine(key)) continue;
        const agent = dev.agents[key], preview = command || settings?.command || key;
        const placeholder = Array.isArray(preview)
          ? preview.map(arg => /^[\w./:@=+-]+$/.test(arg) ? arg : quote(arg)).join(" ") : preview;
        const input = InputState.new({ placeholder, value: agent.command });
        input.on("change", () => { agent.command = input.value().trim(); });
        this.commandInputs.set(key, input);
      }
    } catch { this.settingsError = "Cannot list dev engines. Check claudex-dev engines --json and reopen Settings."; }
  }
  engineName(key, reported) {
    const configured = this.config?.engines ?? live.get(this.spaceId)?.engines;
    const name = Object.hasOwn(configured || {}, key) && configured[key]?.name;
    return name || programs.get(key)?.name || reported
      || ({ __proto__: null, claude: "Claude", codex: "Codex", agy: "Antigravity" }[key] ?? key);
  }
  engineTint(t, key) { return engineTint(key, programs.get(key), t.accent); }

  // Keep the working directory for launch, even in a subdirectory or a linked worktree.
  async projectRoot() {
    const folder = this.folder();
    if (this.project && this.projectFolder === folder) return this.project;
    const git = await exec("env", ["LC_ALL=C", "git", "-C", folder, "rev-parse", "--path-format=absolute", "--git-common-dir"]);
    const common = git.stdout.replace(/\n$/, "");
    if (folder !== this.folder()) throw new Error("Project changed. Reopen Settings.");
    if (git.code !== 0 && !/not a git repository/i.test(git.stderr)) throw new Error("Cannot resolve the Git project");
    this.nonGit = git.code !== 0;
    this.project = common && git.code === 0 ? common.replace(/\/\.git$/, "") || "/" : folder;
    this.projectFolder = folder;
    return this.project;
  }
  async readSettings() {
    const root = await this.projectRoot();
    const read = async (name) => {
      try {
        const text = await readTextFile(`${settingsDir()}/${name}`);
        const data = JSON.parse(text ?? "{}");
        if (!object(data) || ("projects" in data && !object(data.projects))) throw new Error();
        return { text, data };
      } catch { throw new Error(`Cannot read or parse ${name} in ${settingsDir()}`); }
    };
    const { data: config } = await read("config.json");
    const { text: stateText, data: stateFile } = await read("state.json");
    const key = (table) => table && Object.hasOwn(table, root) ? root
      : Object.keys(table || {}).find((k) => norm(tilde(k)) === root) ?? root;
    const stateKey = key(stateFile.projects), project = stateFile.projects?.[stateKey];
    const commands = config.projects?.[key(config.projects)];
    if (project !== undefined && !object(project)) throw new Error("Invalid project in state.json");
    if ("engines" in config && (!object(config.engines) || Object.entries(config.engines).some(([key, item]) =>
      !validKey(key) || !object(item) || ["name", "command"].some((k) => k in item && !validText(item[k])))))
      throw new Error("Invalid engines in config.json");
    if ("models" in config && (!object(config.models) || FULL_ENGINES.some((e) => e in config.models
        && (!Array.isArray(config.models[e]) || config.models[e].some((m) => typeof m !== "string")))))
      throw new Error("Invalid model list in config.json");
    if (("roles" in config && !object(config.roles)) || (commands !== undefined && !object(commands))
        || ("rules" in config && (!Array.isArray(config.rules) || config.rules.some((r) => !object(r) || typeof r.prefix !== "string")))
        || [config, commands, ...(config.rules || [])].some((c) => c && FULL_ENGINES.some((e) => e in c && typeof c[e] !== "string")))
      throw new Error("Invalid commands or roles in config.json");
    for (const role of ["lead", "dev"]) {
      const r = project?.[role];
      const valid = role === "lead" ? leadEngine : validKey;
      if (config.roles && role in config.roles && !valid(config.roles[role])) throw new Error(`Invalid roles.${role} in config.json`);
      if (r !== undefined && (!object(r) || ("engine" in r && !valid(r.engine))
          || (role === "dev" && "engines" in r && (!Array.isArray(r.engines) || r.engines.some((key) => !validKey(key))))
          || (role === "dev" && "agents" in r && (!object(r.agents) || Object.entries(r.agents).some(([key, a]) =>
            !validKey(key) || !object(a) || ("mode" in a && !["safe", "yolo"].includes(a.mode))
            || (fullEngine(key) ? ["account", "model", "effort"] : ["command"]).some((k) => k in a && typeof a[k] !== "string"))))
          || ("mode" in r && !["safe", "yolo"].includes(r.mode))
          || ["account", "model", "effort"].some((k) => k in r && typeof r[k] !== "string")))
        throw new Error(`Invalid ${role} settings in state.json`);
    }
    return { config, stateFile, stateText, stateKey, commands };
  }
  async loadSettings() {
    // A restart and a settings notification can overlap. Publish only one complete snapshot.
    const request = this.loadingSettings = {};
    try {
      const snapshot = await this.readSettings();
      if (this.part === "main" || this.part === "settings") {
        try { snapshot.install = JSON.parse(await readTextFile(`${settingsDir()}/install.json`) ?? "null"); } catch { snapshot.install = null; }
      }
      if (this.part === "main") await this.prepareLead(snapshot);
      if (request !== this.loadingSettings) return false;
      Object.assign(this, snapshot);
      if (this.live) this.live.engines = snapshot.config.engines;
      this.settingsError = null;
      return true;
    } catch (e) {
      if (request !== this.loadingSettings) return false;
      this.settingsError = `Lead paused. ${e.message}`;
      this.restartPending = null;
      return false;
    } finally { if (request === this.loadingSettings) this.loadingSettings = null; }
  }
  agentSettings(key, dev, lead, resolved) {
    const saved = Object.hasOwn(dev.agents || {}, key) ? dev.agents[key] : null;
    const legacy = dev.engine === key ? dev : null;
    const mode = saved?.mode ?? legacy?.mode ?? resolved?.mode ?? dev.mode ?? "yolo";
    // Resolved commands are redacted launch previews, never project overrides.
    if (!fullEngine(key)) return { mode, command: saved?.command ?? "" };
    const inherit = !legacy && !dev.engines && dev.lead_as_dev && !dev.multi_account?.enabled && key === lead.engine;
    const values = saved ?? { ...resolved, ...legacy };
    return { model: values.model ?? "", effort: values.effort ?? "", mode,
      account: values.account ?? (!saved && inherit ? lead.account : "") };
  }
  roles(snapshot = this) {
    const saved = snapshot.stateFile.projects?.[snapshot.stateKey] || {};
    const def = snapshot.config.roles || {};
    const lead = { engine: def.lead || "claude", model: "", effort: "", mode: "yolo", account: "", ...saved.lead };
    const dev = { engine: def.dev || "codex", lead_as_dev: true, ...saved.dev };
    // Herdr's `antigravity` key is the `agy` engine (claudex-dev reads it the same way); the canonical entry wins.
    dev.engine = engineKey(dev.engine);
    if (Array.isArray(dev.engines)) dev.engines = [...new Set(dev.engines.map(engineKey))];
    // A superseded agent (Gemini CLI) saved as default or allowed is ignored, as claudex-dev ignores it.
    const hidden = (key) => superseded(key, snapshot.config);
    if (hidden(dev.engine)) dev.engine = validKey(def.dev) && !hidden(engineKey(def.dev)) ? engineKey(def.dev) : "codex";
    if (Array.isArray(dev.engines)) dev.engines = dev.engines.filter((key) => !hidden(key));
    if (object(dev.agents)) {
      const agents = { ...dev.agents };
      for (const [alias, key] of Object.entries(ENGINE_ALIASES)) {
        if (Object.hasOwn(agents, alias) && !Object.hasOwn(agents, key)) agents[key] = agents[alias];
        delete agents[alias];
      }
      dev.agents = agents;
    }
    if (dev.multi_account != null) {
      const { enabled, ack_at } = dev.multi_account;
      dev.multi_account = typeof ack_at === "string" && ack_at.trim()
        ? { enabled: enabled === true, ack_at } : { enabled: false };
    }
    // The banner and Swap consume the effective default. Keep the legacy fields on disk untouched.
    const agents = new Map([[dev.engine, null], [lead.engine, null]]);
    // A live card may belong to another allowed engine, even when both roles use the same one.
    if (this.part === "head") for (const key of FULL_ENGINES) agents.set(key, null);
    for (const row of this.engines || []) agents.set(row.key, row.settings);
    dev.agents = Object.fromEntries([...agents].map(([key, resolved]) => [key, this.agentSettings(key, dev, lead, resolved)]));
    Object.assign(dev, { model: "", effort: "", account: "" }, dev.agents[dev.engine]);
    return { lead, dev };
  }
  mergeAgents(next, before, now, edit) {
    const swap = this.part === "main";
    for (const [key, base] of Object.entries(before.agents)) {
      const target = swap ? (key === edit.engine ? edit : base) : edit.agents[key];
      const saved = Object.hasOwn(next.agents || {}, key) ? next.agents[key] : null;
      // Seed the original default even when the first save also changes it. A new default
      // needs its own entry too, so it cannot inherit another engine's legacy fields.
      const seed = !saved && (key === before.engine || key === edit.engine);
      const changed = Object.keys(base).filter(k => target[k] !== base[k]);
      if (!seed && !changed.length) continue;
      const current = now.agents[key];
      if (!current) throw new Error("Dev engines changed elsewhere. Reopen Settings.");
      const agent = { ...(saved || current) };
      for (const k of changed) {
        if (current[k] !== base[k] && current[k] !== target[k])
          throw new Error(`dev.agents.${key}.${k} changed elsewhere. Reopen Settings.`);
        agent[k] = target[k];
      }
      next.agents = { ...next.agents, [key]: agent };
    }
  }
  async saveRoles(roles, original = this.draftBase || this.roles()) {
    const latest = await this.readSettings(), current = this.roles(latest);
    const { stateFile, stateText, stateKey } = latest;
    const project = { ...stateFile.projects?.[stateKey] };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    for (const name of ["lead", "dev"]) {
      const before = original[name], now = current[name], edit = roles[name];
      const next = { ...project[name] };
      const fields = name === "dev" ? ["engine"] : ["engine", "model", "effort", "account", "mode"];
      const devSettings = name === "dev" && this.part === "settings";
      if (devSettings) fields.push("engines", "multi_account");
      for (const k of fields) {
        // The default grants permission too. Save it with the first list, even when inherited from config.
        const saveDefault = devSettings && k === "engine" && edit.engines && !same(edit.engines, before.engines);
        const changed = saveDefault || !same(edit[k], before[k]);
        // A model or account selected for one engine must never migrate to another on merge.
        const paired = ["account", "model", "effort"].includes(k);
        if (!changed && !(paired && edit.engine !== before.engine)) continue;
        if ((paired && now.engine !== before.engine && now.engine !== edit.engine)
            || (!same(now[k], before[k]) && !same(now[k], edit[k])))
          throw new Error(`${name}.${k} changed elsewhere. Reopen Settings.`);
        next[k] = edit[k];
      }
      if (name === "dev") this.mergeAgents(next, before, now, edit);
      if (Object.keys(next).length) project[name] = next;
    }
    const next = { ...stateFile, projects: { ...stateFile.projects, [stateKey]: project } };
    const dir = settingsDir(), text = JSON.stringify(next, null, 2) + "\n";
    await exec("mkdir", ["-p", dir]);
    await writeTextFile(`${dir}/state.json`, text, stateText);
    Object.assign(this, latest, { stateFile: next, stateText: text, leadBase: null });
    const rev = Date.now();
    // Swap reloads before restarting. Avoid a second reload from our own revision during Ctrl-C.
    if (this.part === "main" && this.leadOf(this.inTab()) && !this.restarting) this.settingsRev = rev;
    setShared("claudex.settings.rev", rev);
  }
  // The environment takes precedence over this configured fallback (see prepareLead).
  engineBase(engine, { config: c, commands }) {
    const f = this.project;
    if (commands?.[engine]?.trim()) return commands[engine];
    const rule = (c.rules || [])
      .map((r) => ({ ...r, prefix: norm(tilde(r.prefix)) }))
      .filter((r) => r.prefix && r[engine]?.trim() && (f === r.prefix || f.startsWith(`${r.prefix}/`)))
      .sort((a, b) => b.prefix.length - a.prefix.length)[0];
    return rule?.[engine] || (c[engine]?.trim() ? c[engine] : engine);
  }
  async prepareLead(snapshot) {
    const { lead } = this.roles(snapshot);
    // Herdr's exec inherits the GUI environment. Match claudex-dev's shlex and assignment expansion,
    // without evaluating the command or reading unrelated environment values into the view.
    const result = await exec("python3", ["-I", "-c", `import json, os, re, shlex, sys
engine, fallback, directory, *tools = sys.argv[1:]
words = shlex.split(os.environ.get("CLAUDEX_" + engine.upper()) or fallback)
for i, word in enumerate(words):
    if not re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", word):
        break
    name, value = word.split("=", 1)
    words[i] = name + "=" + os.path.expanduser(os.path.expandvars(value))
directory = os.path.realpath(os.path.expanduser(directory)) if directory and directory != "default" else ""
missing = [os.path.basename(t) for t in tools if not os.path.isfile(t) or not os.access(t, os.R_OK)]
print(json.dumps([words, directory if os.path.isdir(directory) else "", missing, os.environ.get("SHELL") or "bash"]))
`, lead.engine, this.engineBase(lead.engine, snapshot), lead.account,
      ...[...leadTools, "claudex-status", "claudex-accounts", "claudex-statusline"].map(toolPath)])
      .catch(() => { throw new Error("Cannot run python3 to prepare the lead"); });
    if (result.code !== 0) throw new Error(`Cannot parse the ${lead.engine} command. Check config.json and CLAUDEX_${lead.engine.toUpperCase()}.`);
    const [words, dir, missing, shell] = JSON.parse(result.stdout);
    snapshot.leadShellName = base(shell || "bash");
    snapshot.toolError = missing.length ? `Missing ${missing.join(", ")} in ${modDir()}/bin` : null;
    if (lead.account && lead.account !== "default" && !dir) snapshot.notice = `Lead account folder not found: ${lead.account} (the default is used).`;
    snapshot.leadDir = dir;
    snapshot.leadLabel = dir ? base(dir).replace(/^\./, "") : "default";
    if (dir && !missing.includes("claudex-accounts")) {
      try {
        const accounts = JSON.parse((await tool("claudex-accounts", [], 5000)).stdout);
        snapshot.leadLabel = accounts[lead.engine]?.find((a) => a.dir === dir)?.label || snapshot.leadLabel;
      } catch { snapshot.toolError ||= "Cannot read accounts with claudex-accounts"; }
    }
    snapshot.leadBase = this.withAccount(words, lead.engine, dir);
    snapshot.leadBase.argv = this.leadEngineFlags(lead, snapshot.leadBase.argv);
  }
  models(engine, cx, current = "") {
    const list = this.config.models?.[engine] ?? (engine === "agy" ? agyModels(cx).map((m) => m.id) : DEFAULT_MODELS[engine]) ?? [];
    const out = ["", ...list.filter(Boolean)];
    // A saved model stays visible while Antigravity's list loads or after it changes.
    return engine === "agy" && current && !out.includes(current) ? [...out, current] : out;
  }
  modelLabel(engine, model) {
    if (engine !== "agy") return concrete(model);
    return agyModels(null).find((m) => m.id === model)?.label || concrete(model);
  }
  // withAccount has removed the env prefix. Follow known launchers only in command position:
  // an opaque script can take "claude" or "codex" as data and owns its own permission flags.
  engineOffset(engine, argv, catalog = false) {
    let i = 0;
    while (i < argv.length) {
      if (catalog) {
        // Herdr entries may have env prefixes even inside launchers. Mirror claudex-dev's command positions.
        if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i])) { i++; continue; }
        if (base(argv[i]) === "env") {
          i++;
          while (argv[i]?.startsWith("-") || /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i]))
            i += ["-u", "--unset", "-C", "--chdir", "-S", "--split-string", "-P"].includes(argv[i]) ? 2 : 1;
          continue;
        }
      }
      if (argv[i].startsWith("-")) return 0;
      const program = base(argv[i++]);
      if (program === engine) return i;
      if (program === "mise") {
        if (["exec", "x"].includes(argv[i])) {
          const separator = argv.indexOf("--", i + 1);
          if (separator < 0) return 0;
          i = separator + 1;
        } else if (argv[i] === "--") i++;
      } else if (program === "npx" || program === "bunx") {
        while (["-y", "--yes", "--bun"].includes(argv[i])) i++;
        if (argv[i] === "--") i++;
        const pkg = { claude: "@anthropic-ai/claude-code", codex: "@openai/codex" }[engine];
        if (argv[i]?.startsWith("@")) return pkg && (argv[i] === pkg || argv[i].startsWith(pkg + "@")) ? i + 1 : 0;
        if (argv[i]?.startsWith(engine + "@")) return i + 1;
      } else return 0;
    }
    return 0;
  }
  // Normalize only the engine's options, leaving launcher arguments and opaque wrappers alone.
  leadEngineFlags({ engine, mode, model, effort }, argv) {
    const offset = this.engineOffset(engine, argv), claude = engine === "claude";
    const out = argv.slice(0, offset || 1), safe = mode !== "yolo";
    let settings, screen = false, bypass = false;
    for (let i = out.length; i < argv.length; i++) {
      const arg = argv[i];
      const option = arg.match(/^(--[\w-]+|-[acms])(?:=(.*))?$/s) || arg.match(/^(-[acms])(.+)$/s);
      if (!option) { out.push(arg); continue; }
      const [, name, inline] = option;
      const value = inline ?? argv[i + 1];
      const dropValue = () => { if (inline === undefined && value !== undefined) i++; };
      if ((model && ["-m", "--model"].includes(name)) || (effort && name === "--effort")) { dropValue(); continue; }
      if (!claude && ["-c", "--config"].includes(name)) {
        const key = value?.split("=")[0].trim().replace(/['"]/g, "");
        const setting = value?.slice(value.indexOf("=") + 1).trim().replace(/['"]/g, "");
        const unsafe = (key === "approval_policy" && setting === "never") || (key === "sandbox_mode" && setting === "danger-full-access");
        if ((effort && key === "model_reasoning_effort") || (model && key === "model")
            || (offset && safe && unsafe)) {
          dropValue(); continue;
        }
        if (key === "tui.alternate_screen") screen = true;
      }
      if (offset) {
        if (name === "--yolo" || name === "--dangerously-skip-permissions" || name === "--dangerously-bypass-approvals-and-sandbox") continue;
        if (safe && (name.startsWith("--dangerously-") || name === "--allow-dangerously-skip-permissions" || name === "--full-auto")) continue;
        if (safe && !claude && ((["-a", "--ask-for-approval"].includes(name) && value === "never")
            || (["-s", "--sandbox"].includes(name) && value === "danger-full-access"))) { dropValue(); continue; }
        if (claude && name === "--permission-mode" && value === "bypassPermissions") {
          if (safe) { dropValue(); continue; }
          bypass = true;
        }
        if (claude && name === "--settings") {
          if (!value) throw new Error("Missing Claude --settings value");
          settings = value;
          dropValue(); continue;
        }
      }
      out.push(arg);
    }
    if (offset && !safe && !bypass) out.push(claude ? "--dangerously-skip-permissions" : "--dangerously-bypass-approvals-and-sandbox");
    if (offset && !claude) {
      if (!out.includes("--no-daemon")) out.push("--no-daemon");
      if (!out.includes("--no-alt-screen") && !screen) out.push("-c", 'tui.alternate_screen="never"');
    }
    if (offset && claude) {
      // A settings file belongs to the user. For inline JSON, merge our status line into their object.
      if (!settings || settings.trimStart().startsWith("{")) {
        let data;
        try { data = JSON.parse(settings || "{}"); } catch { throw new Error("Invalid Claude --settings JSON"); }
        if (safe && data.permissions?.defaultMode === "bypassPermissions") delete data.permissions.defaultMode;
        data.statusLine = { type: "command", command: `python3 ${quote(toolPath("claudex-statusline"))}`, padding: 0, refreshInterval: 10 };
        settings = JSON.stringify(data);
      }
      out.push("--settings", settings);
    }
    if (model) out.push(claude ? "--model" : "-m", model);
    if (effort) out.push(...(claude ? ["--effort", effort] : ["-c", `model_reasoning_effort=${JSON.stringify(effort)}`]));
    return out;
  }
  leadCommand({ lead }, resume) {
    const { prefix, argv } = this.leadBase;
    const build = (extra) => [...prefix.map(quote), 'PATH="$lead_path"', ...[...argv, ...extra].map(quote)].join(" ");
    const prompt = this.prompts?.[lead.engine];
    const claude = lead.engine === "claude";
    const fresh = build(!prompt ? [] : claude ? ["--append-system-prompt", prompt] : [prompt]);
    return resume ? `${build([claude ? "--resume" : "resume", resume])} || ${fresh}` : fresh;
  }
  async loadPrompts() {
    const dir = `${modDir()}/lead`, legacy = `${settingsDir()}/lead`;
    const fallback = "You are the Claudex tech lead of {{PROJECT}}: read {{LEAD_MD}} now and follow it for the whole session.";
    try {
      const playbook = await readTextFile(`${dir}/LEAD.md`) === null ? legacy : dir;
      if (playbook === legacy && await readTextFile(`${legacy}/LEAD.md`) === null)
        this.notice = `Missing lead playbook in ${dir}`;
      const read = async (engine) => {
        const name = `${engine}-lead-prompt.md`;
        const text = await readTextFile(`${dir}/${name}`) ?? await readTextFile(`${legacy}/${name}`) ?? fallback;
        return text.replaceAll("{{PROJECT}}", () => this.folder()).replaceAll("{{LEAD_MD}}", () => `${playbook}/LEAD.md`).trim();
      };
      this.prompts = { codex: await read("codex"), claude: await read("claude") };
    } catch { this.notice = `Cannot read lead prompts in ${dir}`; }
  }
  // Both entry points run Bash. Only the first one needs to leave a shell behind.
  leadArgv(resume = null, first = true) {
    const shell = 'exec "${SHELL:-bash}" -i';
    if (this.needsConsent() || this.settingsError || this.loadingSettings || !this.leadBase) return ["bash", "-c", shell];
    const cd = `cd -- ${quote(this.folder())} || exit 1`;
    const lines = ["shims="];
    if (!first) lines.push("printf '\\033[999B'");
    // Some gallery copies lose executable bits. Provide short-lived launchers for those tools only.
    const bin = `${modDir()}/bin`;
    lines.push(`lead_path=${quote(bin)}:${this.leadBase.path == null ? '"$PATH"' : quote(this.leadBase.path)}`);
    for (const name of leadTools) {
      const path = quote(toolPath(name));
      lines.push(`if [[ -f ${path} && ! -x ${path} ]]; then`,
        '  if [[ -z ${shims:-} ]]; then',
        '    shims=$(mktemp -d) || exit 1',
        '    trap \'rm -f -- "$shims"/claudex-*; rmdir -- "$shims"\' EXIT',
        '    lead_path="$shims:$lead_path"', '  fi',
        `  printf '%s\\n' '#!/bin/sh' ${quote(`exec ${interpreter(name)} ${path} "$@"`)} > "$shims/${name}" && chmod 700 "$shims/${name}" || exit 1`, "fi");
    }
    lines.push(this.leadCommand(this.roles(), resume));
    const script = lines.join("\n");
    return ["bash", "-c", `${cd}\n${first ? `(\n${script}\n)\n${shell}` : script}`];
  }

  // Account selection wins over both inherited values and quoted env assignments.
  withAccount(w, engine, dir, legacy = false) {
    const v = ACCOUNT_ENV[engine], opts = [], sets = [];
    let i = 0, head, path;
    const assignment = (s) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(s);
    while (i < w.length) {
      const s = w[i++];
      if (assignment(s)) {
        if (s.startsWith("PATH=")) path = s.slice(5);
        else if (!s.startsWith(v + "=")) sets.push(s);
      } else if (/(^|\/)env$/.test(s)) {
        head = s;
        while (w[i]?.startsWith("-")) {
          const opt = w[i++];
          if (opt === "--") break;
          if (["-u", "--unset", "-P"].includes(opt)) {
            if (i >= w.length) throw new Error("Missing env option value");
            if (opt === "-P" || w[i] !== v) opts.push(opt, w[i]);
            i++;
          } else if (/^(?:-S|-C|--split-string|--chdir)/.test(opt)) {
            throw new Error("Lead commands cannot use env --chdir or --split-string");
          } else if (opt !== "-u" + v && opt !== "--unset=" + v) opts.push(opt);
        }
      } else { i--; break; }
    }
    if (!w[i]) throw new Error("Missing lead command");
    if (dir) sets.push(`${v}=${dir}`);
    else opts.push("-u", v);
    if (!legacy && appHome() !== `${home()}/.config/herdr-app`) sets.push(`HERDR_APP_HOME=${appHome()}`);
    return { prefix: [head || "env", ...opts, ...sets], argv: w.slice(i), path };
  }
  loadAccounts(cx) {
    this.accountMenus = {};
    for (const role of ["lead", "dev"]) {
      this.accountMenus[role] = { trigger: cx.focus_handle(), list: cx.focus_handle(), scroll: ScrollHandle.new() };
    }
    cx.spawn(async (cx) => {
      try { const r = await tool("claudex-accounts", [], 5000); this.accounts = JSON.parse(r.stdout || "{}"); } catch { this.accounts = null; }
      cx.notify();
    });
  }
  // The Account choices of a role (Settings): its engine's accounts, the default first ("" = the engine's own folder).
  // A saved folder that is not listed shows as "(missing)" once the list is known (claudex-dev ignores it for devs).
  accountChoices(role, R) {
    const list = Array.isArray(this.accounts?.[R.engine]) ? this.accounts[R.engine] : null;
    const out = (list || []).map((a) => ({ value: a.default ? "" : a.dir, label: a.default ? `${a.label} (default)` : a.label, tip: a.dir }));
    if (!out.length) out.push({ value: "", label: "Default", tip: `${home()}/.${R.engine}` });
    const cur = R.account || "";
    if (cur && !out.some((c) => c.value === cur)) {
      out.push(list?.length
        ? { value: cur, label: `${base(cur)} (missing)`, tip: `${cur}: not found, the default is used` }
        : { value: cur, label: base(cur), tip: cur });
    }
    return out;
  }

  // ── Launcher copy: open (or show) the real tab of the shown space, then close itself ──
  captureLauncher() {
    const all = spaces();
    if (all.some((s) => s.active && s.machine)) { this.unavailable = localOnly; return null; }
    const sole = new Map(), candidates = [];
    for (const p of panes()) sole.set(p.tab, sole.has(p.tab) ? null : p);
    for (const sp of all) {
      if (sp.machine) continue;
      const bar = live.get(sp.id)?.bar;
      for (const tab of sp.tabs || []) {
        const p = sole.get(tab.id);
        // A split or otherwise ineligible tab must not become a launcher during a retry.
        if (tab.id === bar?.tab || tab.panes > 1 || p === null || (p && (p.mod !== MOD || p.name || isBoard(p, tab)))) {
          this.excludedTabs.add(tab.id);
          continue;
        }
        if (p?.pane) candidates.push({ space: sp.id, tab: tab.id, pane: p.pane });
      }
    }
    // Tab mods have no props().pane and focus can stay on the previous terminal.
    if (!candidates.length) return null;
    const f = this.launcherFocus;
    const id = candidates.length === 1 ? candidates[0]
      : candidates.find((id) => id.tab === f?.tab && id.pane === f.pane);
    if (!id || this.excludedTabs.has(id.tab)) { this.lost = true; return null; }
    return id;
  }
  launch(cx, attempt = 1) {
    // Herdr can publish the new tab and pane after init. Wait up to 3 s for both.
    if (this.lost || this.unavailable) return;
    this.launcher ??= this.captureLauncher();
    if (!this.launcher && !this.lost && !this.unavailable && attempt < 12) {
      cx.timer.after(250, (cx) => this.launch(cx, attempt + 1));
      return;
    }
    const id = this.launcher;
    if (id) launchers.add(this.launcherPane = id.pane);
    const current = () => {
      const sp = spaces().find((s) => s.id === id?.space);
      if (sp?.machine) { this.unavailable = localOnly; return null; }
      const tab = sp?.tabs?.find((t) => t.id === id.tab);
      if (!tab || tab.panes > 1 || live.get(sp.id)?.bar?.tab === id.tab) return null;
      const ps = panes().filter((p) => p.tab === id.tab);
      return ps.length === 1 && ps[0].pane === id.pane && ps[0].mod === MOD && !ps[0].name && !isBoard(ps[0], tab) ? sp : null;
    };
    const sp = id && current();
    if (!sp) { this.lost = true; cx.notify(); return; }
    const other = this.barIn(sp, id.tab);
    // barIn's fallback can also match a second launcher on its own.
    if (other && (live.get(sp.id)?.bar || panes().some((p) => p.tab === other.tab && p.pane !== other.pane)))
      run("tab.select", { id: other.tab });
    else {
      const from = this.launcherFrom, folder = from?.cwd && (!from.space || from.space === sp.id) ? from.cwd : norm(sp.folder);
      run("tab.new", { space: sp.id, mod: MOD, name: TAB_NAME, props: { space: sp.id, folder } });
    }
    if (current()) run("tab.close", { id: id.tab });
  }

  // ── Where this copy lives ──
  space() {
    const P = props() || {}, all = spaces();
    const s = all.find((s) => s.id === (this.spaceId || P.space));
    if (!s || s.machine) return null;
    // Restored remote props can still carry the machine-local id. Never resolve those by folder.
    if (all.some((r) => r.machine && r.id === `${r.machine}/${s.id}`
      && r.tabs?.some((t) => panes().some((p) => p.tab === t.id && p.mod === MOD)))) return null;
    return s;
  }
  panelFolder() {
    return live.get(this.spaceId)?.folder || norm((props() || {}).folder || this.space()?.folder || home());
  }
  folder() {
    // Keep an open dialog, editor or in-flight Files refresh bound to its original target.
    if (this.part === "settings" || this.part === "editor") return norm(props().folder);
    return this.filesFolder || this.panelFolder();
  }
  needsConsent() { return this.nonGit && this.allowedFolder !== this.folder(); }
  leadFolder(term) {
    const label = term?.labels?.[PROJECT];
    const root = typeof label === "string" && label.startsWith("/") && !label.includes("\0") ? norm(label) : "";
    return root && root !== this.spaceRoot ? root : this.spaceFolder;
  }
  followProject(cx) {
    const id = this.owned.lead;
    if (!id || this.launching || this.restarting?.stopping) return false;
    const address = id.terminal || this.leadOf(this.inTab())?.terminal;
    const term = terminals().find((t) => t.address === address);
    const folder = this.leadFolder(term);
    // A project label can select a folder only after the pane passes normal ownership checks.
    if (folder === this.live.folder || !this.leadOf(this.inTab())) return false;
    if (this.restartPending || this.restarting) {
      this.restartPending = null;
      if (this.restarting) this.restarting.cancelled = true;
      this.notice = "Restart cancelled. The lead changed projects.";
    }
    this.live.folder = folder;
    this.live.batch = null;
    this.live.review = {};
    this.project = this.leadBase = this.prompts = null;
    this.filesSeen = this.pick = this.ticketIdleSince = null;
    this.ready = false;
    redraw();
    cx.spawn(async (cx) => {
      await this.loadSettings();
      await this.loadPrompts();
      this.ready = true;
      cx.notify();
    });
    return true;
  }
  syncFiles(cx) {
    const folder = this.panelFolder(), files = this.sub;
    if (folder === this.filesFolder || files.closed || files.loading) return;
    // Finish any open ticket edit against the project where it began.
    if (files.tickets?.form || files.tickets?.saving) return;
    this.filesFolder = folder;
    files.cancelWatch();
    files.tickets = files.stats = files.mainPath = files.reviewBranch = null;
    files.local = false;
    files.error = null;
    files.worktrees = [];
    files.loadView();
    files.refresh(cx);
    cx.notify();
  }
  barIn(s, except) {
    const tabs = new Map(s.tabs.map((t) => [t.id, t]));
    const bar = live.get(s.id)?.bar;
    const matches = panes().filter((p) => p.mod === MOD && p.tab !== except && tabs.has(p.tab) && !launchers.has(p.pane)
      && !isHead(p) && !Object.values(OLD_HEAD).flat().includes(p.name) && !isFiles(p) && !isBoard(p, tabs.get(p.tab)));
    if (bar) return matches.find((p) => p.pane === bar.pane && p.tab === bar.tab);
    return matches.length === 1 ? matches[0] : null;
  }
  mine() {
    const s = !this.closed && this.space();
    if (!s || (this.live && live.get(s.id) !== this.live)) return null;
    // A bar whose pane has gone (closed launcher, closed pane) is forgotten, so the tab's own pane is found again.
    if (this.live?.bar && !panes().some((p) => p.pane === this.live.bar.pane)) this.live.bar = null;
    const bar = this.barIn(s);
    if (bar && this.live && !this.live.bar) this.live.bar = { tab: bar.tab, pane: bar.pane };
    return bar;
  }
  inTab() {
    const bar = this.mine();
    return bar ? panes().filter((p) => p.tab === bar.tab) : [];
  }
  onScreen() {
    if (window()?.visible === false) return false;
    const me = this.mine();
    return Boolean(me) && spaces().find((x) => x.active)?.tabs?.find((x) => x.active)?.id === me.tab;
  }
  legacyLead(argv) {
    if (argv?.length !== 3 || argv[0] !== "bash" || argv[1] !== "-c" || typeof argv[2] !== "string") return false;
    // Guarded launches also existed before split markers. Never match the bare shell used on settings errors.
    const prepared = this.ready && this.leadBase && !this.settingsError && !this.loadingSettings;
    if (prepared && argv[2].startsWith("cd -- ") && argv[2] === this.leadArgv()[2]) return true;
    const script = argv[2], end = '; exec "${SHELL:-bash}" -i';
    const prefix = script.match(/^cd '(?:[^']|'\\'')*' \|\| exit 1; /);
    if (!prefix || !script.endsWith(end)) return false;
    // Check the command position, since even an unrelated prompt or path can mention an engine.
    const command = script.slice(prefix[0].length, -end.length);
    const words = (s) => s.match(/(?:[^\s'"\\]+|'[^']*'|"(?:[^"\\]|\\.)*"|\\.)+/g) || [];
    try {
      const { argv: args } = this.withAccount(words(command), "claude", "");
      const unquoted = args.map((w) => w.replace(/^(['"])(.*)\1$/, "$2"));
      if (LEAD_ENGINES.some((engine) => this.engineOffset(engine, unquoted))) return true;
      if (!prepared) return false;
      // Reconstruct the old opaque wrapper invocation for comparison only. Never run these shell words.
      const { lead } = this.roles(), claude = lead.engine === "claude";
      const old = this.withAccount(words(this.engineBase(lead.engine, this)), lead.engine,
        this.leadDir ? quote(lead.account) : "", true);
      const parts = [...old.prefix, ...old.argv];
      if (claude) parts.push("--settings", quote(JSON.stringify({
        statusLine: { type: "command", command: "claudex-statusline", padding: 0, refreshInterval: 10 }
      })));
      if (lead.model) parts.push(claude ? "--model" : "-m", quote(lead.model));
      if (lead.effort) parts.push(claude ? "--effort" : "-c", quote(claude ? lead.effort : `model_reasoning_effort="${lead.effort}"`));
      const prompt = this.prompts?.[lead.engine];
      if (prompt) parts.push(...(claude ? ["--append-system-prompt"] : []),
        quote(prompt.replaceAll(modDir() + "/lead/", () => settingsDir() + "/lead/")));
      return command === parts.join(" ");
    } catch { return false; }
  }
  adoptLegacy(tab, all) {
    const candidates = { lead: [], feed: [] };
    let incomplete = !this.ready || this.loadingSettings; // A configured wrapper may still be loading.
    for (const p of tab) {
      if (p.tab !== this.live.bar.tab || !p.terminal || p.mod) continue;
      const t = all.find((t) => t.address === p.terminal);
      if (!t || (localTerminal(t) && !Number.isFinite(t.created_ms))) { incomplete = true; continue; }
      if (!localTerminal(t)) continue;
      const argv = Array.isArray(t.argv) ? t.argv : [];
      if (Object.values(this.owned).some((id) => id?.pane === p.pane || id?.terminal === p.terminal
        || (id?.marker && argv.includes(id.marker)))) continue;
      const feed = p.name === FEED || p.name?.startsWith(`${FEED} · `)
        || (argv.length === FEED_ARGV.length && FEED_ARGV.every((word, i) => argv[i] === word));
      const slot = feed ? "feed" : "lead";
      if (this.owned[slot] || (!feed && !this.legacyLead(argv))) continue;
      candidates[slot].push({ tab: p.tab, pane: p.pane, terminal: p.terminal, created: t.created_ms, marker: null });
    }
    // A partial terminal snapshot cannot establish uniqueness. Retry on the next lookup.
    const ambiguous = [];
    let adopted = false;
    for (const [slot, matches] of Object.entries(candidates)) {
      if (matches.length > 1) {
        ambiguous.push(`${slot} (${matches.map((p) => p.pane).join(", ")})`);
      } else if (matches.length === 1 && !incomplete) {
        this.owned[slot] = matches[0];
        adopted = true;
      }
    }
    if (adopted) localStorage.setItem("claudex.panes", JSON.stringify(this.owned));
    if (this.legacyIssue && this.notice === this.legacyIssue) this.notice = null;
    this.legacyIssue = ambiguous.length ? `Unverified panes. Ambiguous ${ambiguous.join(" and ")}.`
      : incomplete ? "Unverified panes. Waiting for settings and terminal data." : null;
    if (this.legacyIssue) this.notice = this.legacyIssue;
  }
  ownedPane(tab, slot) {
    if (!this.owned || !tab.length || tab[0].tab !== this.live?.bar?.tab) return;
    const all = terminals();
    if (!this.owned[slot] && !this.building) this.adoptLegacy(tab, all);
    const id = this.owned[slot];
    if (!id || id.tab !== tab[0].tab) return;
    const matches = tab.filter((p) => {
      if (p.tab !== id.tab || !p.terminal || (id.pane && (p.pane !== id.pane || p.terminal !== id.terminal))) return false;
      const t = all.find((t) => t.address === p.terminal);
      // A label only confirms a pinned identity: it never claims a new split.
      const labelled = id.pane && Number.isFinite(id.created) && t?.labels?.[MARKER] === id.marker;
      return localTerminal(t) && (!id.pane || t.created_ms === id.created)
        && (id.marker === null ? id.pane && Number.isFinite(id.created)
          : (Array.isArray(t.argv) && t.argv.includes(id.marker)) || labelled);
    });
    if (matches.length !== 1) return;
    const pane = matches[0];
    if (!id.pane) {
      // Only a split with our own marker can claim an id, even if a user split landed first.
      Object.assign(id, { pane: pane.pane, terminal: pane.terminal,
        created: all.find((t) => t.address === pane.terminal).created_ms });
      localStorage.setItem("claudex.panes", JSON.stringify(this.owned));
    }
    return pane;
  }
  leadOf(tab) { return this.ownedPane(tab, "lead"); }
  feedOf(tab) { return this.ownedPane(tab, "feed"); }
  // Copy each owned split's marker from argv to a core label while argv still proves it, so it survives a core restart.
  labelPanes(cx, tab) {
    const all = terminals();
    for (const slot of ["lead", "feed"]) {
      const id = this.owned[slot], pane = this.ownedPane(tab, slot);
      const t = pane && id?.marker && all.find((t) => t.address === pane.terminal);
      if (!t || t.labels?.[MARKER] === id.marker || !Array.isArray(t.argv) || !t.argv.includes(id.marker)) continue;
      const key = `${t.address} ${id.marker}`;
      if ((this.labelling ??= new Set()).has(key)) continue;
      this.labelling.add(key);
      cx.spawn(async () => {
        try {
          if ((await exec("hc", ["label", t.address, `${MARKER}=${id.marker}`], { timeout: 2000 })).code === 0) return;
        } catch {}
        this.labelling.delete(key); // retried on the next repair check
      });
    }
  }
  // After a core restart the owned lead pane holds a plain shell. Start the lead there once per relaunched shell,
  // as on first open. A shell left by the lead's own launcher (the marker still in argv) waits for Start lead.
  recoverLead(cx) {
    if (this.needsConsent() || this.recovering || this.launching || this.restarting || this.restartPending || this.building || !this.onScreen()) return;
    const id = this.owned.lead, pane = this.currentLead(id);
    const term = pane && id.marker && terminals().find((t) => t.address === pane.terminal);
    if (!term || !Array.isArray(term.argv) || term.argv.includes(id.marker) || !this.leadShell(pane)) return;
    this.recovering = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("hc", ["get", id.terminal, "--json"], { timeout: 500 });
        const pid = r.code === 0 ? JSON.parse(r.stdout)?.pid : null;
        if (!Number.isSafeInteger(pid) || id.recovered === pid || id !== this.owned.lead || this.launching || this.restarting) return;
        // Recorded before trying: a failed start leaves its notice and Start lead, and is never retried on its own.
        id.recovered = pid;
        localStorage.setItem("claudex.panes", JSON.stringify(this.owned));
        this.launching = true;
        try {
          if (await this.loadSettings()) await this.launchLead(id, null, cx);
        } finally { this.launching = false; cx.notify(); }
      } catch {} finally { this.recovering = false; }
    });
  }
  headOf(tab, slot) { return tab.find((p) => p.mod === MOD && (p.name === HEAD[slot] || OLD_HEAD[slot].includes(p.name))); }

  // ── Devs of this project ──
  devs(all) {
    const f = this.board?.root || (this.projectFolder && this.projectFolder !== this.folder() ? null : this.project)
      || this.sub?.mainPath || this.folder();
    const ours = (t) => {
      const proj = norm(t.labels?.[PROJECT]);
      if (proj) return proj === f;
      const cwd = norm(t.cwd || t.foreground?.cwd);
      return cwd === f || cwd.startsWith(`${f}/`);
    };
    return all.filter((t) => t.labels?.[ROLE] === "dev" && localTerminal(t) && ours(t))
      .sort((a, b) => (b.created_ms || 0) - (a.created_ms || 0));
  }

  // The feed header can be rebuilt while opening Files. Keep the click with the space until Files takes it.
  reviewState() {
    if (this.filesFolder && this.filesFolder !== this.panelFolder()) return;
    const data = live.get(this.spaceId);
    return data && (data.review ??= {});
  }
  pollDevCards(cx) {
    if (this.readingCards || !this.onScreen()) return;
    const state = this.reviewState();
    if (!state) return;
    this.readingCards = true;
    cx.spawn(async (cx) => {
      let cards = null, count = "!";
      try {
        const folder = this.folder();
        let files = state.files;
        if (!files) {
          // Share the Devs poll with the bar when Files is closed. Even --done 0 includes pending closures.
          const { tickets } = JSON.parse(await ticketCommand(["board", "--root", folder, "--done", "0"]));
          const open = tickets.filter(t => t.status !== "done" && t.status !== "canceled");
          const worktrees = open.some(t => t.status === "review" && t.dev)
            ? await projectWorktrees(folder).catch(() => []) : [];
          files = { tickets: { open }, worktrees };
        }
        count = openCount(files.tickets);
        cards = await FilesPart.devCards(files, folder);
        cards.numbers = Object.create(null);
        // Older terminals have no number label. Reuse the board that already supplies progress.
        if (!files.tickets?.error) for (const { dev, dev_number } of files.tickets?.open || []) {
          if (typeof dev === "string" && dev) cards.numbers[dev] ??= TicketsPart.devNumber(dev_number);
        }
      } catch {} // Clear stale ticket data and retry on the next poll.
      finally { this.readingCards = false; }
      if (this.reviewState() !== state) return;
      if (count === state.count && JSON.stringify(cards) === JSON.stringify(state.cards)) return;
      state.count = count;
      state.cards = cards;
      cx.notify();
    });
  }
  pickReview(branch) {
    const state = this.reviewState();
    if (state) state.branch = branch;
  }

  // The header requests a pick. Only main changes the pane and publishes what it actually shows.
  pickDev(terminal) {
    setShared("claudex.pick", { space: this.space()?.id, terminal, at: Date.now() });
  }
  shownDev() {
    const shown = live.get(this.space()?.id)?.shown;
    return shown && this.inTab().some((p) => p.pane === shown.pane && p.terminal === shown.terminal)
      ? shown.address : null;
  }
  chosen(devs) {
    // Files visibility belongs to the main copy's localStorage. Files itself consumes the branch.
    if (this.live?.review?.branch && !this.filesWanted()) this.setFilesWanted(true);
    const attached = new Set(panes().map((p) => p.terminal));
    const available = devs.filter((d) => !attached.has(d.address));
    const req = shared("claudex.pick");
    if (req?.at > this.pickAt) {
      this.pickAt = req.at;
      const here = !req.space || req.space === this.space()?.id;
      if (here && (req.terminal === null || available.some((d) => d.address === req.terminal))) this.pick = req.terminal;
    }
    const picked = available.find((d) => d.address === this.pick);
    if (!picked) this.pick = null;
    return picked;
  }

  // Called on screen by the layout builder OR the regular timer. One action per tick, returning true when settled.
  // The bottom pane's nearest vertical resize border is always the one shared with the dev header.
  syncFeed(cx) {
    const tab = this.inTab(), feed = this.feedOf(tab);
    if (this.live.shown && this.live.shown.pane !== feed?.pane) {
      this.feedPane = null;
      delete this.live.shown;
      redraw();
    }
    if (!feed || !this.onScreen() || !this.headOf(tab, "feed")) return true;
    const devs = this.devs(terminals()), pick = this.chosen(devs), addr = pick?.address ?? null;
    if (this.feedPane !== feed.pane) {
      this.feedPane = feed.pane;
      this.feedSize = null;
      this.feedShows = undefined; // unknown after a rebuild or reload, null means the pane's own terminal
    }
    const born = this.devSet && devs.some((d) => !this.devSet.has(d.address));
    if (!this.devSet || born) this.poll(cx, devs);
    this.devSet = new Set(devs.map((d) => d.address));
    // Detach before shrinking so a running dev never gets the minimum-size terminal. On open, size first.
    if ((!addr || this.feedSize === "detail") && addr !== this.feedShows) {
      const was = focused()?.pane;
      run("terminal.show", addr ? { pane: feed.pane, terminal: addr } : { pane: feed.pane });
      // Only undo a synchronous focus jump. After this callback a click is indistinguishable from a jump.
      if (was && was !== feed.pane && focused()?.pane === feed.pane && this.inTab().some((p) => p.pane === was))
        run("pane.focus", { pane: was });
      this.feedShows = addr;
      if (addr) this.live.shown = { pane: feed.pane, terminal: feed.terminal, address: addr };
      else delete this.live.shown;
      redraw();
      return false;
    }
    if (!addr && this.feedSize !== "overview") {
      // Minimum first, then lifted a little so its title bar doesn't sit on the window's bottom edge.
      const lift = this.feedSize === "overview-minimum";
      run("pane.resize", { pane: feed.pane, direction: lift ? "up" : "down", px: lift ? FEED_LIFT : 3000 });
      this.feedSize = lift ? "overview" : "overview-minimum";
      return false;
    }
    if (addr && this.feedSize !== "detail") {
      const reset = this.feedSize !== "header-minimum";
      // Leave room for the team header, the open card and Herdr’s pane title.
      run("pane.resize", { pane: feed.pane, direction: reset ? "up" : "down", px: reset ? 3000 : Math.round(HEADER_INSET + CARD_H + this.teamHeight()) });
      this.feedSize = reset ? "header-minimum" : "detail";
      return false;
    }
    const name = pick ? `${FEED} · ${cut(devLabel(pick, this.live.review?.cards), 60)}` : FEED;
    if (feed.name !== name) run("pane.rename", { pane: feed.pane, name });
    return true;
  }

  // One claudex-status call for the lead and all live project devs, including those in the overview.
  poll(cx, devs = this.devs(terminals())) {
    if (this.polling) return;
    const lead = this.leadOf(this.inTab()), folder = this.folder();
    const addrs = [lead?.terminal, ...devs.map((d) => d.address)].filter(Boolean);
    const roles = this.ready && !this.settingsError ? this.roles() : null;
    // The Dev Team header shows each allowed full engine's account usage, except with multiple account devs.
    const team = roles && !this.teamMulti(roles) ? this.teamEngines(roles).filter((a) => a.allowed && fullEngine(a.key))
      .map((a) => [a.key, this.teamAccount(a.key, roles)]) : [];
    this.polling = true;
    cx.spawn(async (cx) => {
      try {
        // The team header shows even with no dev running: each engine's account and its last known usage.
        const ask = async (args) => {
          const r = await tool("claudex-status", args, 5000);
          if (r.code !== 0 || !r.stdout) throw new Error();
          return JSON.parse(r.stdout);
        };
        const profile = async ([engine, account]) => {
          let dir = tilde(account);
          if (dir && dir !== "default" && (await exec("test", ["-d", dir], { timeout: 1000 })).code !== 0) dir = "";
          return [engine, { account, profile: await ask(["--profile", engine, ...(dir && dir !== "default" ? ["--account", dir] : [])]) }];
        };
        const [got, ...profiles] = await Promise.all([addrs.length ? ask(addrs) : {}, ...team.map(profile)]);
        if (got === null) throw new Error("claudex-status failed");
        if (live.get(this.spaceId) !== this.live || this.folder() !== folder || this.leadOf(this.inTab())?.terminal !== lead?.terminal) return;
        this.live.batch = { lead: lead?.terminal, status: got, profiles: Object.fromEntries(profiles) };
        redraw();
        this.statusMissing = false;
      } catch { this.statusMissing = true; }
      finally { this.polling = false; }
      cx.notify();
    });
  }
  // Plan usage for the side panel's card, from the last poll: the accounts the Dev Team header reads, then the
  // lead's own when it runs on another one. Only rows with usage data: [{engine, name, account, limits, roles}].
  planUsage() {
    const batch = live.get(this.space()?.id)?.batch;
    if (!batch) return null;
    const rows = new Map();
    const add = (engine, account, limits, role) => {
      if (!engine || !usageLimits(limits).length) return;
      const key = `${engine}\0${account?.dir ?? ""}`;
      const row = rows.get(key);
      if (row) { if (!row.roles.includes(role)) row.roles.push(role); return; }
      rows.set(key, { engine, name: this.engineName(engine), roles: [role], limits: usageLimits(limits),
        account: account?.label ? { label: account.label, default: account.default === true } : null });
    };
    for (const [engine, entry] of Object.entries(batch.profiles || {}))
      if (entry?.profile?.engine === engine) add(engine, entry.profile.account, entry.profile.limits, "devs");
    const lead = batch.status?.[batch.lead];
    add(lead?.engine, lead?.account, lead?.limits, "lead");
    return [...rows.values()];
  }
  statusOf(addr) {
    const s = live.get(this.space()?.id)?.batch;
    return addr ? s?.status?.[addr] || null : null;
  }

  // ── Lead control: start, restart on its session with the saved settings, swap roles ──
  deliverTickets(cx) {
    // Only what the user did in this Herdr reaches the lead: claudex-ticket matches its private queue (outside the
    // checkout) against tickets.json, so a file that arrives with a pending notify_lead is never sent.
    const idleLead = () => {
      const lead = this.leadOf(this.inTab()), addr = lead?.terminal;
      const term = addr && terminals().find((t) => t.address === addr);
      const state = stateOf(term);
      if (this.ticketLead !== addr) {
        this.ticketLead = addr;
        this.ticketIdleSince = null;
        this.ticketSent = null;
      }
      // The last message is handled once its turn shows: working seen, the terminal's turn counter moved
      // (a short turn can fall between two samples), or 30 s later at most.
      const sent = this.ticketSent;
      if (sent && (state === "working" || (sent.turn != null && term?.turn !== sent.turn) || Date.now() - sent.at > 30000))
        this.ticketSent = null;
      // Observed idle (or done) only: blocked, working or unknown restarts the 1.5 s wait.
      if ((state !== "idle" && state !== "done") || !engineIn(lead) || this.ticketSent
        || (this.spaceFolder && this.leadFolder(term) !== this.folder())
        || !this.ready || this.building || this.launching || this.restarting || this.restartPending || !this.onScreen()) {
        this.ticketIdleSince = null;
        return null;
      }
      this.ticketIdleSince ??= Date.now();
      return Date.now() - this.ticketIdleSince >= 1500 ? addr : null;
    };
    const terminal = idleLead();
    if (!terminal || this.deliveringTickets) return;
    this.deliveringTickets = true;
    cx.spawn(async () => {
      try {
        const folder = this.folder(), queue = `${appHome()}/data/claudex/ticket-queue.json`;
        const cli = (args) => exec("python3", [`${appHome()}/mods/claudex/bin/claudex-ticket`, ...args,
          "--root", folder, ...(args[0] === "show" ? [] : ["--queue", queue])], { timeout: 15000 }).catch(() => null);
        // Ask the CLI only when the queue holds something it has not already answered for this folder.
        const queued = await readTextFile(queue).catch(() => undefined);
        if (queued === null || (typeof queued === "string" && !/"events":\s*\[\s*\{/.test(queued))) return;
        // A failed answer is asked again after 10 s, not every tick.
        const key = `${folder}\n${queued}`, last = this.ticketNothing;
        if (queued !== undefined && last?.key === key && (last.ok || Date.now() - last.at < 10000)) return;
        const got = await cli(["next"]);
        const next = got?.code === 0 ? JSON.parse(got.stdout || "null") : null;
        if (!next) { this.ticketNothing = { key, ok: got?.code === 0, at: Date.now() }; return; }
        if (idleLead() !== terminal || this.folder() !== folder) return;
        const { id, kind, assignee, revision } = next;
        if (typeof kind !== "string" || !/^T-\d+$/.test(id)
          || !["lead", "dev", "user"].includes(assignee) || !Number.isSafeInteger(revision)) return;
        // Older "next" responses omit status. Read only the matching ticket and keep the private queue's title.
        let status = next.status;
        if (kind === "pause" && !status) {
          const result = await cli(["show", id, "--json"]);
          const ticket = result?.code === 0 && JSON.parse(result.stdout);
          if (!ticket || ticket.notify_rev !== revision || ticket.notify_lead !== kind) {
            this.ticketNothing = { key, ok: false, at: Date.now() };
            return;
          }
          if (idleLead() !== terminal || this.folder() !== folder) return;
          status = ticket.status;
        }
        const message = ticketMessage(next, status);
        if (!message) return;
        // Keep observing turns even while hc send waits for the engine to start working.
        this.ticketSent = { at: Date.now(), turn: terminals().find((t) => t.address === terminal)?.turn ?? null };
        const sent = await hcSend(terminal, message).catch(() => null);
        if (sent?.code !== 0) { this.ticketSent = null; return; }
        // Acknowledge exactly this revision: a newer notification, even of the same kind, stays pending.
        for (let attempt = 0; attempt < 2; attempt++) {
          if ((await cli(["ack", id, "--kind", kind, "--revision", String(revision)]))?.code === 0) return;
        }
      } catch {} finally { this.deliveringTickets = false; }
    });
  }

  leadSummary(lead, cx) {
    const mode = this.modeChoices(lead.engine).find((m) => m.value === lead.mode);
    const model = concrete(lead.model) || accountDefaults(cx, lead.engine, this.leadDir ?? lead.account).model || "Default";
    return `${this.engineName(lead.engine)} · account ${this.leadLabel} · ${mode.label} · model ${model}`;
  }
  leadShell(pane) {
    if (pane?.program?.shell !== true) return false;
    const term = terminals().find((t) => t.address === pane.terminal);
    return localTerminal(term) && (!term.program || term.program.shell === true);
  }
  async interactiveLeadShell(target, launching = false) {
    if (!this.leadShell(this.currentLead(target))) return false;
    try {
      const r = await exec("hc", ["get", target.terminal, "--json"], { timeout: 500 });
      if (r.code !== 0) return false;
      const term = JSON.parse(r.stdout);
      if (!localTerminal(term) || term.address !== target.terminal || !Number.isFinite(target.created)
          || term.created_ms !== target.created || term.status !== null
          || !Number.isSafeInteger(term.pid) || term.pid <= 0
          || term.foreground?.pid !== term.pid) return false;
      // On first launch bash -c execs the interactive shell in place. Even the PID can stay the same.
      // A core restart relaunches a lost terminal as its shell with no arguments: interactive on its terminal too.
      const argv = term.foreground.argv;
      const verified = Array.isArray(argv) && (argv.length === 1 || (argv.length === 2 && argv[1] === "-i")) && typeof argv[0] === "string"
        && ["bash", this.leadShellName].includes(base(argv[0]))
        && this.leadShell(this.currentLead(target));
      // Start anyway can be the first launch after core recovery. Do not recover again on quit.
      if (verified && launching && target.marker && target.recovered !== term.pid
          && Array.isArray(term.argv) && !term.argv.includes(target.marker)) {
        target.recovered = term.pid;
        localStorage.setItem("claudex.panes", JSON.stringify(this.owned));
      }
      return verified;
    } catch { return false; }
  }
  startLead(cx, allowFolder = null) {
    this.restartPending = null;
    if (this.notice === restartQueued || this.notice?.startsWith("Restart cancelled.")) this.notice = null;
    if (this.restarting && !this.restarting.stopping) this.restarting.cancelled = true;
    const l = this.leadOf(this.inTab());
    if (!l) { this.ensure(true, cx); return; }
    const shell = this.leadShell(l);
    if (shell && !this.restarting?.stopping && !this.launching) {
      if (this.needsConsent()) {
        if (allowFolder !== this.folder()) { cx.notify(); return; }
        this.allowedFolder = allowFolder;
      }
      const target = this.owned.lead;
      this.launching = true;
      cx.spawn(async (cx) => {
        try {
          if (await this.loadSettings()) await this.launchLead(target, null, cx);
        } finally { this.launching = false; cx.notify(); }
      });
    } else if (!engineIn(l) && !shell) {
      this.notice = "Return to the lead shell before using Start lead.";
      cx.notify();
    }
    run("pane.focus", { pane: l.pane });
  }
  async launchLead(target, resume, cx) {
    const prepared = this.leadBase;
    if (this.needsConsent() || this.settingsError || this.loadingSettings || !prepared || !this.leadShell(this.currentLead(target))) {
      this.notice = "Could not verify the lead shell and settings. Try Start lead.";
      return;
    }
    const terminal = target.terminal;
    let dir, failure = "Could not send the lead command. Try Start lead.";
    try {
      // Only a one-use path crosses the interactive shell. Never paste prompts or secrets into history.
      const tmp = await exec("mktemp", ["-d", "/tmp/claudex.XXXXXXXXXX"]);
      if (tmp.code !== 0 || !/^\/tmp\/claudex\.[a-zA-Z0-9]{10}$/.test(tmp.stdout.trim())) throw new Error();
      dir = tmp.stdout.trim();
      const path = `${dir}/lead`;
      const script = `rm -f -- ${path} && rmdir -- ${dir} || exit 1\n${this.leadArgv(resume, false)[2]}\n`;
      await writeTextFile(path, script, null);
      if (await this.interactiveLeadShell(target, true) && !this.settingsError && !this.loadingSettings && prepared === this.leadBase) {
        const r = await hcSend(terminal, `bash -c '[[ -O ${dir} && ! -L ${dir} ]] && source ${path}'`);
        if (r.code === 0) {
          // hc confirms delivery to the terminal. The script removes its directory as its first action.
          failure = "The lead did not start. Use Start lead.";
          const deadline = Date.now() + 5000;
          while (true) {
            if ((await exec("test", ["!", "-e", dir], { timeout: 500 })).code === 0) return;
            if (Date.now() >= deadline) break;
            await cx.sleep(200);
          }
        }
      } else failure = "Could not verify the lead shell and settings. Try Start lead.";
    } catch {}
    if (dir) await exec("bash", ["-c", '[[ -O "$1" && ! -L "$1" ]] && rm -f -- "$1/lead" && rmdir -- "$1"', "--", dir]).catch(() => {});
    this.notice = failure;
  }
  async leadSession(terminal, roles) {
    // The header can still describe a previous process in this same pane. Sample before quitting.
    try {
      const r = await tool("claudex-status", [terminal], 1200);
      if (r.code !== 0) return null;
      const st = JSON.parse(r.stdout)[terminal], engine = roles.lead.engine;
      if (st?.engine !== engine || !st.session_id || !st.account?.dir) return null;
      const dir = this.leadDir || `${home()}/.${engine}`;
      // test -ef follows symlinks, including a symlinked default folder.
      const same = await exec("test", [dir, "-ef", st.account.dir], { timeout: 500 });
      return same.code === 0 ? st.session_id : null;
    } catch { return null; }
  }
  currentLead(target) {
    if (!target || target !== this.owned.lead || this.building || !this.onScreen()) return;
    return this.leadOf(this.inTab());
  }
  restartLead(cx, why) {
    const target = this.owned.lead, pane = this.currentLead(target);
    if (!pane || (!engineIn(pane) && !this.leadShell(pane))) return false;
    if (this.needsConsent()) {
      this.notice = outsideGit;
      cx.notify();
      return true;
    }
    if (this.leadShell(pane) && !this.restarting && !this.launching) {
      this.startLead(cx);
      return true;
    }
    // One owned terminal per main copy. Keep its newest request separate from the one in progress.
    this.restartPending = { target, why, deadline: Date.now() + RESTART_WAIT };
    this.notice = restartQueued;
    cx.notify();
    return true;
  }
  restartIdle(req) {
    const pane = this.currentLead(req.target), engine = engineIn(pane);
    const term = engine && terminals().find((t) => t.address === pane.terminal && localTerminal(t));
    if (!term || term.program?.shell || !["idle", "done"].includes(stateOf(term))
        || (this.spaceFolder && this.leadFolder(term) !== this.folder())) {
      req.since = null;
      return false;
    }
    const now = Date.now(), turn = term.turn, pid = term.foreground?.pid;
    if (req.engine !== engine || req.turn !== turn || req.pid !== pid || now - req.last > 1000) req.since = null;
    req.since ??= now;
    Object.assign(req, { engine, turn, pid, last: now });
    return now - req.since >= 1500;
  }
  cancelIfStale(req, cx) {
    if (req.cancelled) return true;
    const shell = this.leadShell(this.leadOf(this.inTab()));
    if (!shell && Date.now() < req.deadline) return false;
    req.cancelled = true;
    if (req === this.restartPending) this.restartPending = null;
    if (!this.restartPending) this.notice = shell
      ? "Restart cancelled. The lead quit. Use Start lead."
      : "Restart cancelled. The lead did not become idle. Quit it, then use Start lead.";
    cx.notify();
    return true;
  }
  checkRestart(cx) {
    // Keep sampling through async settings and session lookup. A blocked interval invalidates the sample.
    if (this.restarting) {
      if (!this.restarting.stopping && !this.cancelIfStale(this.restarting, cx)) this.restartIdle(this.restarting);
      return;
    }
    const req = this.restartPending;
    if (!req || this.launching) return;
    const attached = () => {
      const id = req.target;
      if (id !== this.owned.lead || !this.inTab().some((p) => p.pane === id.pane && p.terminal === id.terminal)) return false;
      const term = terminals().find((t) => t.address === id.terminal);
      return !term || (term.created_ms === id.created && localTerminal(term));
    };
    if (!attached()) {
      this.restartPending = null;
      this.notice = "Restart cancelled. The lead terminal changed.";
      cx.notify();
      return;
    }
    if (this.cancelIfStale(req, cx) || !this.restartIdle(req)) return;
    this.restartPending = null;
    this.restarting = req;
    const { target, engine, since } = req;
    const valid = (cx) => {
      if (this.cancelIfStale(req, cx)) return false;
      if (req.since != null && req.since === since && this.restartIdle(req)) return true;
      if (!this.restartPending && attached()) this.restartPending = { target, why: req.why, deadline: req.deadline };
      return false;
    };
    cx.spawn(async (cx) => {
      try {
        if (req.cancelled || await this.loadSettings() === false || !valid(cx)) return;
        const roles = this.roles(), prepared = this.leadBase;
        const resume = engine === roles.lead.engine ? await this.leadSession(target.terminal, roles) : null;
        if (!valid(cx) || this.settingsError || this.loadingSettings || !prepared || prepared !== this.leadBase) return;
        req.stopping = true;
        this.notice = `${req.why}. Restarting the lead…`;
        cx.notify();
        // One interrupt only. Never retry against a process that may have replaced the idle CLI.
        const result = await hc(["keys", target.terminal, "ctrl+c", "ctrl+c"]);
        if (result.code !== 0) throw new Error("interrupt failed");
        const deadline = Date.now() + 10000;
        let ready = 0;
        while (Date.now() < deadline) {
          if (!this.currentLead(target)) { this.notice = "Restart stopped. Check the lead terminal before using Start lead."; return; }
          ready = await this.interactiveLeadShell(target) ? ready + 1 : 0;
          if (Date.now() >= deadline) break;
          if (ready === 2) {
            if (this.settingsError || this.loadingSettings || prepared !== this.leadBase) {
              this.notice = "Settings changed during restart. Use Start lead.";
              return;
            }
            if (!this.restartPending) this.notice = null;
            await this.launchLead(target, resume, cx);
            return;
          }
          await cx.sleep(75);
        }
        this.notice = "The lead did not return to its shell. Quit it, then use Start lead.";
      } catch { this.notice = "Could not restart the lead. Check its terminal."; }
      finally { this.restarting = null; cx.notify(); }
    });
  }
  swapRoles(cx) {
    if (!leadEngine(this.roles().dev.engine)) return;
    if (!this.swapArmed || Date.now() - this.swapArmed >= 4000) {
      const armed = this.swapArmed = Date.now();
      cx.timer.after(4000, cx => { if (this.swapArmed === armed) { this.swapArmed = 0; cx.notify(); } });
      cx.notify();
      return;
    }
    this.swapArmed = 0;
    this.moreOpen = false;
    cx.notify();
    if (this.settingsError || this.restarting || this.loadingSettings) return;
    const original = this.roles();
    cx.spawn(async (cx) => {
      try { await this.saveRoles({ lead: original.dev, dev: original.lead }, original); }
      catch (e) { this.notice = e.message; cx.notify(); return; }
      this.restartLead(cx, "Roles swapped");
    });
  }
  openSettings() {
    const s = this.space();
    this.measureWindow();
    const width = this.viewport?.width * 0.9 > 1100 ? 1100 : 0.9;
    openOverlay({ mod: MOD, kind: "dialog", width, height: 0.86, props: { part: "settings", space: s?.id, folder: this.folder() } });
  }

  // ── Layout ──
  // GPUI's window is distinct from Herdr's window() (visibility). Pane and sidebar
  // drags change the bar's size, but leave the window viewport alone.
  measureWindow() {
    let size;
    try { size = globalThis.window?.viewport_size?.(); } catch { return; } // no GPUI window in this callback
    if (!size || !(size.width > 0 && size.height > 0)) return;
    if (size.width === this.viewport?.width && size.height === this.viewport.height) return;
    this.viewport = { width: size.width, height: size.height };
    this.sizedFor ??= this.viewport;
    this.resizedAt = Date.now();
  }
  checkResize(cx) {
    // A height-only change need not resize the bar. Sample on the visible tab's existing timer too.
    this.measureWindow();
    const size = this.viewport, base = this.sizedFor;
    if (!size || Date.now() - this.resizedAt < RESIZE_WAIT) return;
    if (Math.abs(size.width - base.width) < RESIZE_PX && Math.abs(size.height - base.height) < RESIZE_PX) return;
    this.ensure(false, cx, true);
  }
  ensure(force, cx, resizeOnly = false) {
    const me = this.mine();
    if (!me || this.building || this.restarting || this.launching) return;
    const t = () => this.inTab();
    const lead = () => this.leadOf(t()), feed = () => this.feedOf(t()), head = (slot) => this.headOf(t(), slot);
    const files = () => this.filesOf(t()), want = this.filesWanted();
    const firstLayout = t().length === 1;
    // Allow time for the terminal list to catch up with restored panes. An older layout may have
    // unmarked sessions. Automatic repair must not start a second lead next to one of those.
    const missing = ["lead", "feed"].filter((slot) => !this.ownedPane(t(), slot));
    if (resizeOnly && (missing.length || this.legacyIssue)) return;
    const waiting = !force && missing.some((slot) => {
      const id = this.owned[slot];
      if (id?.tab === me.tab) return !id.pane || t().some((p) => p.pane === id.pane);
      return head(slot) && t().some((p) => p.terminal);
    });
    if (this.legacyIssue || waiting) {
      this.notice = this.legacyIssue || unverified;
      cx.notify();
      return;
    }
    if (this.notice === unverified) this.notice = null;
    const complete = lead() && feed() && head("lead") && head("feed") && Boolean(files()) === want
      && localStorage.getItem("claudex.layout") === LAYOUT;
    // Leave missing panes and manual Files closures to the normal repair timer.
    const shown = () => this.onScreen() && (!resizeOnly || !t().some((p) => p.zoomed));
    if (resizeOnly ? !complete || !shown() : complete && !force) return;
    const steps = [];
    const P = props() || {};
    if (!resizeOnly) this.filesBirth = this.filesSeen = null; // a build's own pane changes are not a manual close
    if (!want && files()) steps.push(() => { const f = files(); if (f) run("pane.close", { pane: f.pane }); }, () => !files());
    const split = (slot, anchor, direction) => {
      steps.push(() => {
        const pane = anchor(), marker = `claudex-${slot}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const argv = slot === "lead" ? this.leadArgv() : FEED_ARGV;
        // bash -c takes the following argument as $0. It survives in the core's original argv.
        this.owned[slot] = { tab: me.tab, marker };
        localStorage.setItem("claudex.panes", JSON.stringify(this.owned));
        run("pane.split", { direction, pane: pane.pane, argv: [...argv, marker] });
      }, () => {
        const fresh = this.ownedPane(t(), slot);
        if (!fresh) return false;
        if (slot === "feed") run("pane.rename", { pane: fresh.pane, name: FEED });
        return true;
      });
    };
    if (!lead()) {
      if (head("lead")) split("lead", () => head("lead"), "down");
      else if (feed()) {
        split("lead", feed, "right");
        steps.push(() => run("pane.swap", { pane: lead().pane, target: feed().pane }), null);
      } else split("lead", () => me, "down");
    }
    if (!feed()) {
      if (head("feed")) split("feed", () => head("feed"), "down");
      else split("feed", lead, "right");
    }
    // Files column, right of the feed and full height under the bar: the dev header goes first (re-made below).
    const dropFeedHead = want && !files() && Boolean(head("feed"));
    if (want && !files()) {
      if (dropFeedHead) steps.push(() => { const h = head("feed"); if (h) run("pane.close", { pane: h.pane }); }, () => !head("feed"));
      steps.push(() => {
        this.filesBirth = new Set(t().map((p) => p.pane));
        run("pane.split", { direction: "right", pane: feed().pane, mod: MOD, props: { space: P.space, folder: this.folder(), part: "files" } });
      }, () => {
        const fresh = t().find((p) => p.mod === MOD && !this.filesBirth?.has(p.pane));
        if (!fresh) return false;
        run("pane.rename", { pane: fresh.pane, name: FILES_NAME });
        this.filesBirth = null;
        return true;
      });
    }
    // Headers: split below their pane, named at once, then swapped above it.
    for (const slot of ["lead", "feed"]) {
      if (head(slot) && !(slot === "feed" && dropFeedHead)) continue;
      const under = slot === "lead" ? lead : feed;
      steps.push(() => {
        this.headBirth = new Set(t().map((p) => p.pane));
        run("pane.split", { direction: "down", pane: under().pane, mod: MOD, props: { space: P.space, folder: this.folder(), part: "head", slot } });
      }, () => {
        const fresh = t().find((p) => p.mod === MOD && !this.headBirth?.has(p.pane));
        if (!fresh) return false;
        run("pane.rename", { pane: fresh.pane, name: HEAD[slot] });
        this.headBirth = null;
        this.swapping = fresh.pane;
        return true;
      }, () => run("pane.swap", { pane: this.swapping, target: under().pane }), null);
    }
    steps.push("shown",
      () => { if (this.mine()?.zoomed) run("pane.zoom", { pane: me.pane }); }, null,
      () => run("pane.resize", { pane: me.pane, direction: "up", px: 3000 }), null,
      () => run("pane.resize", { pane: me.pane, direction: "down", px: BAR }), null,
      () => run("pane.resize", { pane: lead().pane, direction: "up", px: 3000 }), null,
      () => run("pane.resize", { pane: lead().pane, direction: "down", px: HEADER_INSET + HEAD_H }), null,
      // Files: its only vertical border is its left one (never resize it vertically: its top border is the bar's).
      ...(want ? [() => { const f = files(); if (f) run("pane.resize", { pane: f.pane, direction: "right", px: 3000 }); }, null,
        () => { const f = files(); if (f) run("pane.resize", { pane: f.pane, direction: "left", px: FILES_W }); }, null] : []),
      () => { if (resizeOnly) this.feedSize = null; else this.feedPane = null; }, (cx) => this.syncFeed(cx),
      (cx) => this.balance(cx, shown), () => !this.balancing,
      () => {
        localStorage.setItem("claudex.layout", LAYOUT);
        const l = lead(), current = focused()?.pane;
        if (firstLayout && l && t().some((p) => p.pane === current && p.mod === MOD)) run("pane.focus", { pane: l.pane });
      }, null);
    const d = this.building = { at: Date.now(), i: 0, waiting: 0, n: steps.length, shownAt: steps.indexOf("shown") };
    this.publishBuild(d, cx);
    const task = cx.timer.every(150, (cx) => {
      if (Date.now() - d.at > 60000 || !panes().some((p) => p.pane === me.pane) || d.i >= steps.length) {
        this.building = null; this.headBirth = null; this.filesBirth = null; task.cancel();
        this.closeLoader();
        cx.notify(); return;
      }
      // Pause even between a split and its rename. Keep the timeout budget for visible work.
      if (!shown()) {
        const now = Date.now();
        d.at += now - d.tick;
        d.tick = now;
        d.since = null;
        return;
      }
      this.publishBuild(d, cx);
      const st = steps[d.i];
      if (st === "shown") {
        d.since ??= Date.now();
        if (Date.now() - d.since >= 600) {
          // A later window change during sizing still needs a pass once this build finishes.
          this.measureWindow();
          this.sizedFor = this.viewport;
          d.i++;
        }
        return;
      }
      if (typeof st === "function" && !d.waiting) { st(cx); d.waiting = Date.now(); return; }
      const until = steps[d.i + 1];
      if (until === null ? Date.now() - d.waiting >= 400 : until(cx)) { d.i += 2; d.waiting = 0; }
    });
    this.openLoader(task, cx);
  }
  // Progress belongs to the bar. No overlay or shared writes (which redraw every mod).
  buildKey() { return `claudex.build.${this.space()?.id}`; }
  openLoader(task, cx) {
    // A thrown pane command can stop the build timer before its own timeout runs.
    this.loaderWatch = cx.timer.every(LOADER_STALE, (cx) => {
      if (!task.is_done()) return;
      this.closeLoader();
      this.building = this.headBirth = this.filesBirth = null;
      cx.notify();
    });
  }
  closeLoader() {
    this.loaderWatch?.cancel();
    this.loaderWatch = null;
  }
  publishBuild(d, cx) {
    d.tick = Date.now();
    const phase = d.i < d.shownAt ? "Creating panes" : this.balancing ? "Balancing columns" : "Sizing panes";
    const expired = d.tick - d.at >= LOADER_MAX;
    if (d.progress === d.i && d.phase === phase && d.expired === expired) return;
    d.progress = d.i;
    d.phase = phase;
    d.expired = expired;
    cx.notify();
  }
  // A hot reload may still deliver the former loader overlay's props.
  initLoader(cx) {
    cx.timer.after(0, () => { const id = props()?.overlay; if (id) closeOverlay(id); });
  }
  // Before the first build only. A timeout must leave Layout reachable, even in a lone bar.
  barAlone() {
    return !this.builtAt && Boolean(this.mine()) && this.inTab().length <= 1;
  }
  renderLoader(t) {
    const d = this.building;
    const phase = window()?.visible === false ? "Waiting for this window to be on screen to set up Claudex…"
      : d ? `${d.phase}…` : "Starting…";
    const compact = this.compactLoader;
    const w = compact ? 120 : 240;
    const track = div().relative().overflow_hidden().flex_none().w(w).h(5).rounded(3).bg(t.selected)
      .child(d
        ? div().h_full().rounded(3).w(Math.max(5, Math.round(w * d.progress / d.n))).bg(t.accent)
        : div().absolute().top(0).h_full().w(48).rounded(3).bg(t.accent).loop("left", { from: -48, to: w, period: 1600 }));
    return (compact ? h_flex() : v_flex()).id(this.buildKey()).size_full().overflow_hidden()
      .items_center().justify_center().gap(10).bg(t.background).text_color(t.foreground)
      .on_size_change((size, cx) => {
        this.measureWindow();
        const small = size.height < 140;
        if (small !== this.compactLoader) { this.compactLoader = small; cx.notify(); }
      })
      .child(image("mods/claudex/claudex.svg").size(compact ? 16 : 40).flex_none())
      .child(div().text_size(compact ? 13 : 15).font_semibold().child(compact ? "Claudex" : "Setting up Claudex…"))
      .child(div().text_size(12).text_color(t.dim).child(phase))
      .child(track);
  }
  // Lead | feed at equal widths, measured in columns (hc get); only the lead's right border moves.
  balance(cx, shown) {
    const build = this.building;
    this.balancing = true;
    cx.spawn(async (cx) => {
      const cols = async (addr) => {
        if (!addr) return 0;
        try {
          const r = await exec("hc", ["get", addr, "--json"], { timeout: 3000 });
          if (!shown()) return 0;
          return JSON.parse(r.stdout || "{}").cols || 0;
        } catch { return 0; }
      };
      try {
        let perCol = 8, last = null;
        for (let i = 0; i < 5; i++) {
          await cx.sleep(450);
          if (!shown()) break;
          const tab = this.inTab(), c = this.leadOf(tab), s = this.feedOf(tab);
          if (!c || !s) break;
          const [cc, sc] = await Promise.all([cols(c.terminal), cols(this.feedShows || s.terminal)]);
          if (!shown() || !cc || !sc || this.leadOf(this.inTab())?.terminal !== c.terminal) break;
          if (last && cc !== last.cc) perCol = Math.min(20, Math.max(4, last.px / Math.abs(cc - last.cc)));
          const diff = sc - cc;
          if (Math.abs(diff) <= 2) break;
          const px = Math.round((Math.abs(diff) / 2) * perCol);
          run("pane.resize", { pane: c.pane, direction: diff > 0 ? "right" : "left", px });
          last = { cc, px };
        }
      } finally {
        // Repeat this step on return if the tab disappeared during sleep or hc get.
        if (!shown()) build.waiting = 0;
        this.balancing = false;
        cx.notify();
      }
    });
  }

  // ── Files column: shown unless hidden for this project (localStorage "claudex.files", shared by every tab) ──
  filesWanted() {
    try { return (JSON.parse(localStorage.getItem("claudex.files") || "{}") || {})[this.folder()] !== false; } catch { return true; }
  }
  setFilesWanted(v) {
    let all = {};
    try { all = JSON.parse(localStorage.getItem("claudex.files") || "{}") || {}; } catch {}
    if (v) delete all[this.folder()]; else all[this.folder()] = false;
    localStorage.setItem("claudex.files", JSON.stringify(all));
  }
  filesOf(tab) { return tab.find(isFiles); }
  toggleFiles(cx) {
    this.setFilesWanted(!this.filesWanted());
    if (!this.building) { this.builtAt = Date.now(); this.ensure(true, cx); } // else the 1500 ms check picks it up
    cx.notify();
  }

  // ── Board is its own tab. Only the cockpit owns the layout and the lead. ──
  openBoard() {
    const space = this.space();
    if (!space || this.closed) return;
    const pane = boardIn(space);
    if (pane) {
      this.live.openingBoard = null;
      return run("tab.select", { id: pane.tab });
    }
    // Ignore repeat clicks until Herdr publishes the new pane. Allow a retry if creation failed.
    if (Date.now() < this.live.openingBoard) return;
    this.live.openingBoard = Date.now() + 3000;
    run("tab.new", { space: space.id, mod: MOD, name: BOARD_TITLE,
      props: { space: space.id, folder: this.folder(), part: "board" } });
  }
  visibleBoard(space = this.space()) {
    if (window()?.visible === false) return;
    if (!space?.active) return;
    const tab = space.tabs.find(t => t.active);
    return tab && panes().find(p => p.tab === tab.id && isBoard(p, tab) && (!tab.zoomed || p.zoomed));
  }
  boardNeedsProject() {
    return !this.board || (this.boardFolder !== this.panelFolder() && !this.board.form && !this.board.saving);
  }
  syncBoard(cx, mount = false) {
    if (this.closed) return;
    const space = this.space();
    const pane = mount ? boardIn(space) : this.visibleBoard(space);
    if (!mount && !pane) return;
    const data = live.get(this.spaceId);
    if (data?.openingBoard && pane) data.openingBoard = null;
    const tab = pane && space.tabs.find(t => t.id === pane.tab);
    if (tab?.name === "Board") run("tab.rename", { id: tab.id, name: BOARD_TITLE });
    if (pane && pane.name !== BOARD_TITLE) run("pane.rename", { pane: pane.pane, name: BOARD_TITLE });
    if (this.boardNeedsProject()) {
      if (this.loadingBoard || (this.boardError && Date.now() < this.retryBoardAt)) return;
      const folder = this.panelFolder();
      this.loadingBoard = true;
      this.board = this.boardError = null;
      cx.notify();
      cx.spawn(async cx => {
        try {
          const root = this.reviewState()?.files?.tickets?.root || (await projectWorktrees(folder))[0]?.path || folder;
          if (this.closed || folder !== this.panelFolder()) return;
          this.boardFolder = folder;
          this.board = new TicketsPart(root, { layout: "board" });
          this.board.poll(cx);
        } catch (e) {
          this.boardError = String(e.message || e);
          this.retryBoardAt = Date.now() + 2000;
        } finally {
          this.loadingBoard = false;
          cx.notify();
        }
      });
      return;
    }
    this.board.poll(cx);
    const sig = JSON.stringify(this.devs(terminals()).map(d => [d.address, d.name, d.labels[ENGINE], stateOf(d)]));
    if (sig !== this.boardSig) { this.boardSig = sig; cx.notify(); }
  }
  renderBoard(t) {
    // On return to a hidden tab, don't offer edits on the old project before the next timer tick.
    if (this.boardNeedsProject()) return div().p(10).text_size(12).text_color(this.boardError ? t.ansi1 : t.dim)
      .child(this.boardError || "Loading tickets…");
    const live = new Map(this.devs(terminals()).map(d => {
      const engine = d.labels[ENGINE];
      return [d.name, { state: stateOf(d), engine, tint: this.engineTint(t, engine) }];
    }));
    return this.board.render(t, FilesPart.prototype.seg, live);
  }
  boardButton(t) {
    const state = this.reviewState(), files = state?.files;
    const count = files ? openCount(files.tickets) : state?.count ?? "…";
    return this.btn(t, "claudex-board", "Board", "Open Claudex Board", () => this.openBoard())
      .gap(5).child(div().flex_none().text_size(10.5).px(5).rounded(5).border_1().border_color(t.dim).child(String(count)));
  }

  // ── Drawing ──
  buttonFrame(t, id, tip, enabled, color) {
    return h_flex().id(id).h(24).px(8).flex_none().items_center().rounded(6).text_size(12)
      .border_1().border_color(color || t.border).text_color(color || (enabled ? t.foreground : t.dim)).tooltip(tip)
      .when(enabled, el => el.cursor_pointer().hover(s => s.bg(t.hover)));
  }
  btn(t, id, label, tip, action, color) {
    return this.buttonFrame(t, id, tip, Boolean(action), color)
      .when(Boolean(action), el => el.on_click((_e, cx) => action(cx))).child(label);
  }
  pill(t, label, color, tip) {
    return h_flex().min_w(40).px(6).h(18).items_center().rounded(5).text_size(11).border_1().border_color(color || t.border)
      .text_color(color || t.dim).when(Boolean(tip), (el) => el.tooltip(tip))
      .child(div().min_w(0).truncate().child(label));
  }
  meter(t, pct) {
    const p = Math.max(0, Math.min(100, pct || 0)), color = p > 85 ? t.ansi1 : p > 60 ? t.ansi3 : t.ansi2;
    return div().flex_none().w(46).h(6).rounded(3).bg(t.selected).child(div().h_full().rounded(3).w(Math.max(2, Math.round(46 * p / 100))).bg(color));
  }
  badgeTip(engine, acc, reported) {
    const name = this.engineName(engine, reported);
    return `${name}${acc ? ` · account ${acc.label} (${acc.dir})` : ""}`;
  }
  engineBadge(t, engine, reported) {
    const tint = this.engineTint(t, engine);
    return div().flex_none().max_w(160).px(6).h(18).flex().items_center().rounded(5).text_size(11).font_semibold()
      .bg(tint || t.foreground).text_color(tint ? badgeInk(tint, engine) : t.background)
      .child(div().min_w(0).truncate().child(this.engineName(engine, reported)));
  }

  // ── Per-engine terms (also used by Settings) ──
  modeChoices(engine) {
    if (!fullEngine(engine)) return [
      { value: "yolo", label: "yolo", tip: "Adds known auto-approval flags when available" },
      { value: "safe", label: "safe", tip: "Adds no flags. The command may still allow automatic approval." },
    ];
    if (engine === "agy") return [
      { value: "yolo", label: "Skip permissions", tip: "--dangerously-skip-permissions: Antigravity approves every tool request" },
      { value: "safe", label: "Agent mode", tip: "Antigravity's own agent mode (Auto by default: edits and safe commands run without asking)" },
    ];
    return engine === "codex"
      ? [{ value: "yolo", label: "Full access", tip: "--dangerously-bypass-approvals-and-sandbox: no approvals, no sandbox" },
        { value: "safe", label: "Default approvals", tip: "Codex's approvals and sandbox from its own config" }]
      : [{ value: "yolo", label: "Bypass permissions", tip: "--dangerously-skip-permissions: Claude Code acts without asking" },
        { value: "safe", label: "Default permissions", tip: "Claude Code asks before edits and commands" }];
  }
  termsFor(engine) {
    return engine === "codex" ? { effort: "Reasoning", mode: "Approvals" } : { effort: "Effort", mode: "Permissions" };
  }
  efforts(engine) {
    if (engine === "agy") return ["", "none", "low", "medium", "high", "xhigh", "max"];
    return engine === "codex" ? ["", "low", "medium", "high", "xhigh"] : ["", "low", "medium", "high", "xhigh", "max"];
  }
  // How the session asks before acting: Claude's permission mode, Codex's access preset; else the mode Claudex set.
  accessOf(st) {
    if (!fullEngine(st.engine)) return null;
    if (st.engine === "codex") {
      if (st.approval || st.sandbox) return codexAccess(st.approval, st.sandbox);
      const m = this.modeChoices("codex").find((c) => c.value === st.mode);
      return m ? { label: m.label, tip: m.tip, danger: st.mode === "yolo" } : null;
    }
    if (st.permission_mode) return claudePermission(st.permission_mode);
    const m = this.modeChoices(st.engine).find((c) => c.value === st.mode);
    return m ? { label: m.label, tip: m.tip, danger: st.mode === "yolo" } : null;
  }
  limitText(l) {
    const reset = fmtReset(l.resets_at), pace = usagePaceText(l), status = usageStatus([l]);
    return `${limitTip(l.label)} · ${l.percent}% used${pace ? ` · ${pace}` : ""}${reset ? ` · resets ${reset}` : ""}`
      + (status && status.level !== "ok" ? `\n${status.text}` : "");
  }
  limitChip(t, l, compact) {
    // Coloured by the verdict too (terms.js): on course to run out reads like 75 % used, nearly out like 90 %.
    const used = Math.max(0, Math.min(1, l.percent / 100));
    const heat = Math.max(used, { ok: 0, high: 0.75, out: 0.9 }[usageLevel(l)]);
    const color = heat < 0.7 ? t.dim : limitColor(t.background, heat);
    const chip = h_flex().flex_none().items_center().tooltip(this.limitText(l));
    if (compact) return chip.whitespace_nowrap().text_color(color)
      .child(`${l.label === "week" ? "wk" : l.label} ${Math.round(l.percent)}%`);
    const track = div().flex_none().w(38).h(7).rounded(3).bg(heat < 0.7 ? t.selected : color + "32");
    if (used < 1) track.child(div().h_full().rounded(3).w(Math.max(2, 38 * (1 - used))).bg(color));
    return chip.gap(4).text_color(t.dim).child(l.label).child(track);
  }
  skillPill(t, skill, working) {
    // Highlighted: the skill in use is what tells you how the session is working right now; a gear turns while it does.
    const c = t.ansi5 || t.accent;
    const pill = h_flex().min_w(40).px(6).gap(4).h(18).items_center().rounded(5).text_size(11).font_semibold()
      .border_1().border_color(c).text_color(c).tooltip(working ? "Skill in use (the last one loaded) · working" : "Skill in use (the last one loaded)")
      .when(working, (el) => el.child(svg("mods/claudex/gear.svg").size(11).flex_none().text_color(c).spin(1800)))
      .child(div().min_w(0).truncate().child(`skill: ${cut(skill, 24)}`));
    return /^#[0-9a-fA-F]{6}$/.test(c || "") ? pill.bg(c + "26") : pill;
  }
  accountPill(t, acc) {
    const tip = `${acc.dir}${acc.default ? " (default)" : ""}`;
    return this.pill(t, acc.label, t.accent, tip).min_w(52).max_w(210);
  }
  placeLabel(t, place) {
    const { cwd, root, repo_name, branch, worktree } = place;
    const label = repo_name ? [repo_name, branch].filter(Boolean).join(" · ") : base(cwd);
    const tip = root && cwd && root !== cwd ? `${root}\n${cwd}` : root || cwd;
    return h_flex().min_w(0).overflow_hidden().items_center().gap(4).text_size(11.5).text_color(t.dim).tooltip(tip)
      .child(div().min_w(0).truncate().text_ellipsis_middle().child(label))
      .when(Boolean(worktree), (el) => el.child(div().flex_none().text_size(10).px(4).rounded(4).bg(t.selected).child("worktree")));
  }

  render(cx) {
    const t = theme();
    if (this.unavailable) return h_flex().size_full().px(12).items_center().bg(t.background)
      .text_color(t.ansi3).text_size(12).child(this.unavailable);
    if (this.part === "launcher") {
      return h_flex().size_full().px(12).items_center().bg(t.background).text_color(t.dim).text_size(12)
        .child(this.lost ? "Claudex: open it from the palette or the New tab menu while a space is shown." : "Opening Claudex…");
    }
    if (this.part === "head") return this.renderHead(t, cx);
    if (this.part === "board") return this.renderBoard(t);
    if (this.filesFolder && this.filesFolder !== this.panelFolder() && this.sub.tickets?.form) {
      return v_flex().size_full().child(div().p(8).text_size(12).text_color(t.ansi3)
        .child(`Save or cancel the ticket in ${this.filesFolder} to switch projects.`))
        .child(div().flex_1().min_h(0).child(this.sub.render(t)));
    }
    if (this.sub) return this.sub.render(t);
    if (this.part === "settings") return this.renderSettings(t, cx);
    if (this.part === "loader") return div();
    return this.renderBar(t, cx);
  }

  updateButton(t) {
    if (updates.busy) return div().flex_none().text_size(12).text_color(t.dim).child("Updating…");
    const version = updates.latest;
    if (!version) {
      if (updates.checking) return this.btn(t, "claudex-check", "Checking…", "Looking for a newer Claudex release");
      const result = updates.result && Date.now() - updates.result.at < CHECK_SHOWN_MS ? updates.result : null;
      if (result) return div().id("claudex-check").flex_none().text_size(12).text_color(t.dim).tooltip(result.tip)
        .child(result.ok ? "✓ Up to date" : "Check failed");
      const compact = this.part !== "settings" && this.viewport?.width < 1200;
      return this.btn(t, "claudex-check", compact ? "↻" : "Check for updates", "Check for updates", (cx) => checkNow(cx));
    }
    const tip = (updates.releases || []).filter(r => r.new && r.entries.length)
      .map(r => [`v${r.version}`, ...r.entries.map(entry => `• ${entry}`)].join("\n")).join("\n\n");
    return this.btn(t, "claudex-update", `Update to v${version}`, tip || "Pull and reinstall Claudex",
      (cx) => applyUpdate(cx, this.spaceId, version), t.accent);
  }

  versionInfo() {
    const current = updates.check?.current;
    const install = current && current !== this.install?.version ? { version: current } : this.install;
    if (!install?.version) return null;
    const { version, commit, dirty, mode } = install;
    const date = commitDate(install.commit_date);
    const label = `v${version}${commit ? ` · ${commit}` : ""}${dirty ? "*" : ""}`;
    return { short: `v${version}`, label, tip: [`Claudex ${label}`, date, mode && `${mode} install`].filter(Boolean).join(" · ") };
  }

  swapButton(t, roles) {
    const canSwap = leadEngine(roles?.dev.engine);
    const armed = canSwap && this.swapArmed && Date.now() - this.swapArmed < 4000;
    const roleText = roles ? `${this.engineName(roles.lead.engine)} leads · ${this.engineName(roles.dev.engine)} devs\n` : "";
    const tip = canSwap ? "Swap the lead and dev settings and restart the lead."
      : "Only Claude Code or Codex can lead. Choose one as the default in Settings → Devs to swap.";
    return this.btn(t, "claudex-swap", armed ? "Click again: swap" : "⇄ Swap", roleText + tip,
      canSwap ? cx => this.swapRoles(cx) : null, armed ? t.ansi3 : null);
  }

  barMenu(t) {
    const trigger = this.buttonFrame(t, "claudex-more", "Settings and Layout", true).text_size(16).child("⋯");
    const setOpen = (open, cx) => { this.moreOpen = open; this.swapArmed = 0; cx.notify(); };
    const menu = Popover.new("claudex-actions").anchor("top_right").trigger(trigger).open(Boolean(this.moreOpen))
      .on_open_change(setOpen);
    if (!this.moreOpen) return menu;
    return menu.content(v_flex().w(156).gap(4).p(5).rounded(8).shadow_md().bg(t.popover ?? t.background)
      .border_1().border_color(t.border)
      .child(this.btn(t, "claudex-settings", "Settings", "Engines, models, effort, mode and changelog.", cx => {
        setOpen(false, cx);
        this.openSettings();
      }))
      .child(this.btn(t, "claudex-layout", "Layout", "Recreate missing panes and set the sizes again.", cx => {
        setOpen(false, cx);
        this.ensure(true, cx);
      })));
  }

  renderBar(t, cx) {
    if (this.building ? !this.building.expired : this.barAlone()) return this.renderLoader(t);
    const tab = this.inTab(), lead = this.leadOf(tab);
    // The pane list can still be incomplete while the window is hidden.
    if (!this.building && !this.builtAt && !lead && !this.legacyIssue && window()?.visible === false)
      return this.renderLoader(t);
    // No bottom border: Herdr's pane divider is already the line under the bar (two lines 2 px apart otherwise).
    const root = h_flex().id("claudex-bar").size_full().px(12).gap(8).items_center().bg(t.background).text_color(t.foreground)
      .on_size_change(() => this.measureWindow());
    const roles = this.ready && !this.settingsError ? this.roles() : null;
    const title = h_flex().id("claudex-title").gap(7).items_center().flex_none()
      .child(image("mods/claudex/claudex.svg").size(16).flex_none())
      .child(div().text_size(13.5).font_semibold().child("Claudex"));
    const version = this.versionInfo();
    if (version) title.tooltip(version.tip).child(div().text_size(11.5).text_color(t.dim).child(version.short));
    const issue = this.settingsError || this.toolError || (this.statusMissing && `Cannot run claudex-status. Check python3 and ${toolPath("claudex-status")}`);
    const guarded = this.needsConsent() && lead?.program?.shell;
    const updateNotice = updates.space === this.spaceId && updates.notice;
    const folder = this.folder(), notice = updateNotice || issue || (guarded ? outsideGit : this.notice);
    const noticeColor = updateNotice ? (updates.failed ? t.ansi1 : t.ansi2) : issue ? t.ansi1 : t.ansi3;
    const label = notice === unverified ? "Panes not verified · ⋯ → Layout" : notice;
    return root
      .child(title)
      .child(this.updateButton(t))
      .child(div().min_w(0).truncate().text_size(12).text_color(t.dim).tooltip(folder).child(base(folder)))
      // Give the notice only the space left after the project and controls.
      .child(h_flex().flex_1().min_w(0).items_center().justify_end()
        .when(Boolean(notice), el => el.child(div().id("claudex-notice").min_w(0).max_w(540).truncate()
          .text_size(11.5).text_color(noticeColor).tooltip(notice).cursor_pointer().on_click((_e, cx) => {
            if (updateNotice) { updates.notice = null; redraw(); }
            else { this.notice = null; cx.notify(); }
          }).child(label))))
      .when(Boolean(updateNotice && !updates.failed && !issue && engineIn(lead)), (el) =>
        el.child(this.btn(t, "claudex-update-restart", "Restart lead", "Restart when the lead is idle", (cx) => {
          if (this.restartLead(cx, "Claudex updated")) { updates.notice = null; redraw(); }
        })))
      .when(Boolean(this.building), (el) => el.child(div().text_size(11.5).text_color(t.dim).child("Setting up…")))
      .when(Boolean(lead?.program?.shell), (el) => el.child(this.btn(t, "claudex-start", guarded ? "Start anyway" : "Start lead",
        guarded ? `Start the lead in ${folder}` : roles ? this.leadSummary(roles.lead, cx) : "Reload settings and try again",
        (cx) => { if (guarded) this.notice = null; this.startLead(cx, guarded ? folder : null); }, guarded ? t.ansi3 : null)))
      .child(this.swapButton(t, roles))
      .child(this.boardButton(t))
      .child(this.btn(t, "claudex-files", "Side panel", "Show or hide the side panel (files, tickets, usage)", cx => this.toggleFiles(cx))
        .when(this.filesWanted(), el => el.bg(t.selected).border_color(t.accent)))
      .child(this.barMenu(t));
  }

  // The team banner's bottom border aligns with Herdr's divider under the lead.
  leadHeight() { return Math.min(HEAD_H, shared(`claudex.headH.${this.space()?.id}`) || HEAD_H); }
  teamHeight() { return this.leadHeight() + 2; }

  renderDevs(t, devs, status, team, roles, cx) {
    const root = v_flex().id("claudex-devs").size_full().min_h(0).overflow_hidden()
      .bg(t.background).text_color(t.foreground).text_size(12)
      .child(team);
    const addr = this.shownDev();
    const cards = this.reviewState()?.cards;
    const card = (dev, opened) => {
      const slug = devSlug(dev);
      const progress = !opened && slug && cards?.progress[slug];
      return this.devBanner(t, dev, status?.[dev.address], roles, opened, progress, cx);
    };
    if (addr) {
      // Keep Back available until the feed detaches, even if the terminal just exited.
      const dev = devs.find((d) => d.address === addr) || { address: addr };
      return root.child(card(dev, true));
    }
    const running = new Set(devs.map(devSlug));
    const reviews = (cards?.reviews || []).filter((item) => !running.has(item.dev));
    if (!devs.length && !reviews.length) return root.child(v_flex().p(16).gap(6)
      .child(div().font_semibold().child("No dev running."))
      .child(div().text_color(t.dim).child("Ask the lead (left) to hand work to devs with claudex-dev. They show up here, live.")));
    const attached = new Set(panes().map((p) => p.terminal));
    const list = v_flex().id("claudex-dev-list").flex_1().min_h(0).overflow_y_scrollbar();
    for (const d of devs) {
      const taken = attached.has(d.address), age = devAge(d);
      const tip = [devLabel(d, cards), age && `Time since start: ${age}`, taken ? "Already open in its own pane" : "Show terminal"];
      list.child(card(d, false).border_b_1().border_color(t.border).tooltip(tip.filter(Boolean).join("\n"))
        .when(!taken, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => this.pickDev(d.address))));
    }
    for (const { id, title, branch, dev_number } of reviews) {
      const label = numberedTitle(TicketsPart.devNumber(dev_number), id);
      list.child(banner(t, `claudex-review-${id}`).w_full().flex_none().py(6).border_b_1().border_color(t.border)
        .cursor_pointer().hover((s) => s.bg(t.hover)).tooltip(`${label} · ${title}\nShow ${branch} in Files`)
        .on_click(() => this.pickReview(branch))
        .child(bannerLine().max_w(CARD_W)
          .child(div().flex_none().text_color(t.muted).child(label))
          .child(div().flex_1().min_w(0).truncate().font_semibold().child(title))
          .child(div().flex_none().text_color(t.ansi3).child("in review")))
        .child(div().min_w(0).max_w(CARD_W).truncate().text_color(t.dim).child(branch)));
    }
    return root.child(list);
  }

  addEngine(t, row, engine, acc, reported) {
    row.child(engine ? this.engineBadge(t, engine, reported).tooltip(this.badgeTip(engine, acc, reported)) : this.pill(t, "—"));
    // Narrow headers keep the account in the badge tooltip.
    if (acc && this.headW >= 700) row.child(this.accountPill(t, acc));
  }

  // ── Dev Team header: every agent the lead may start devs on ──
  teamMulti(roles) { return fullEngine(roles.dev.engine) && roles.dev.multi_account?.enabled === true; } // roles() requires a non-blank ack_at
  // The default first, then the other allowed agents in Settings order (installed first, then the catalog's
  // order), like claudex-dev resolves them. Agents that still run a dev after leaving the list come last.
  teamEngines(roles, devs = [], status = {}) {
    const { lead, dev } = roles, custom = this.config?.engines || {};
    const keys = Array.isArray(dev.engines) ? dev.engines
      : dev.multi_account?.enabled === true ? LEAD_ENGINES : dev.lead_as_dev !== false ? [lead.engine] : [];
    // Before Herdr's catalog loads, trust the saved list.
    const known = (key) => fullEngine(key) || !programs.size || programs.has(key) || Object.hasOwn(custom, key);
    const catalog = [...FULL_ENGINES, ...programs.keys(), ...Object.keys(custom)];
    const rank = (key) => (programs.get(key)?.installed === false ? 1e4 : 0) + (catalog.indexOf(key) + 1 || 1e3);
    const others = [...new Set(keys)].filter((key) => key !== dev.engine && validKey(key) && known(key))
      .sort((a, b) => rank(a) - rank(b));
    const counts = new Map(), members = new Map();
    for (const d of devs) {
      const key = status?.[d.address]?.engine || d.labels?.[ENGINE] || dev.engine;
      counts.set(key, (counts.get(key) || 0) + 1);
      members.set(key, [...(members.get(key) || []), d]);
    }
    const rows = [dev.engine, ...others].map((key) => ({ key, allowed: true, default: key === dev.engine }));
    for (const key of counts.keys()) if (!rows.some((r) => r.key === key)) rows.push({ key, allowed: false, default: false });
    return rows.map((r) => ({ ...r, count: counts.get(r.key) || 0, members: members.get(r.key) || [],
      installed: programs.get(r.key)?.installed !== false }));
  }
  // The account a new dev on this engine uses. A disallowed saved account falls back to the default, as in claudex-dev.
  teamAccount(key, roles) {
    if (key === roles.dev.engine) return roles.dev.account ?? "";
    const saved = this.stateFile?.projects?.[this.stateKey]?.dev;
    const account = roles.dev.agents?.[key]?.account ?? (object(saved?.agents?.[key]) ? saved.agents[key].account : "") ?? "";
    return this.devAccountBlocked(key, account, roles) ? "" : account;
  }
  // "Model: Default (gpt-x) · Reasoning: high": the settings a new dev on this engine starts with.
  teamModel(key, roles, account, cx) {
    const agent = roles.dev.agents?.[key] || {};
    const model = concrete(agent.model), effort = concrete(agent.effort);
    const defaults = !model || !effort ? accountDefaults(cx, key, account) : {};
    return `Model: ${model || defaultChoice(defaults.model)} · ${this.termsFor(key).effort}: ${effort || defaultChoice(defaults.effort)}`;
  }
  // Everything about one agent on hover, from what the header already polls: no process is started for it.
  teamTip(a) {
    const name = this.engineName(a.key);
    const lines = [`${name} · ${a.default ? "Default for new devs" : a.allowed ? "Allowed for new devs" : "No longer allowed for new devs"}`];
    if (!a.installed) lines.push("Not installed");
    const cards = this.reviewState()?.cards;
    lines.push(a.count ? `Running now: ${a.count} dev${a.count === 1 ? "" : "s"} (${(a.members || []).map((d) => devShort(d, cards)).join(", ")})`
      : "No dev running on it");
    if (a.account) lines.push(`Account: ${a.account.label}${a.account.default ? " (default account)" : ` (${a.account.dir})`}`);
    else if (a.allowed && !a.multi && (fullEngine(a.key) || a.accountSetting)) lines.push(`Account: ${a.accountSetting ? a.accountSetting : "default account"}`);
    if (a.model) lines.push(a.model);
    if (a.access) lines.push(a.access);
    const limits = usageLimits(a.allLimits);
    lines.push("", "Plan usage");
    if (limits.length) lines.push(...limits.map((l) => usageLine(l)), usageVerdict(limits));
    else lines.push(a.why || "No usage report yet");
    return lines.join("\n");
  }
  teamBadge(t, a) {
    const tint = this.engineTint(t, a.key);
    // Same border on every badge, so the default's ring does not shift the others.
    return this.engineBadge(t, a.key).border_1().border_color(a.default ? (tint ? t.foreground : t.accent) : tint || t.foreground)
      .when(!a.installed, (el) => el.opacity(0.45))
      .when(a.count > 0, (el) => el.child(div().flex_none().pl(4).child(String(a.count))))
      .tooltip(this.teamTip(a));
  }
  // Devs and the counts never shrink. Each agent keeps its usage beside its badge while it fits; narrower,
  // account pills go first, then bars become percentages, then 5h limits, then all limits (left in tooltips).
  teamHead(t, root, roles, devs, pub, cx) {
    const counts = devCounts(devs);
    const row = bannerLine()
      .child(div().flex_none().font_semibold().child("Devs"))
      .child(div().flex_none().whitespace_nowrap().text_color(t.dim).tooltip(counts.tip).child(counts.label));
    if (!roles) return root.child(row.child(this.pill(t, "—")));
    const multi = this.teamMulti(roles);
    if (multi) this.addMultiAccount(t, row);
    const agents = this.teamEngines(roles, devs, pub.status).map((a) => {
      // Any engine the poll reports a profile for, so a new engine with usage data shows without changes here.
      const setting = a.allowed ? this.teamAccount(a.key, roles) : "";
      const entry = !multi && a.allowed ? pub.profiles?.[a.key] : null;
      const prof = entry && entry.account === setting && entry.profile?.engine === a.key ? entry.profile : null;
      const limits = limitLabels(a.key)
        .map((label) => prof?.limits?.find((l) => l.label === label && Number.isFinite(l.percent))).filter(Boolean);
      // Basic agents outside roles() read their saved mode, as the dev cards do.
      const saved = this.stateFile?.projects?.[this.stateKey]?.dev;
      const mode = roles.dev.agents?.[a.key]?.mode ?? saved?.agents?.[a.key]?.mode ?? saved?.mode ?? "yolo";
      const access = fullEngine(a.key) ? this.accessOf({ engine: a.key, mode })?.label : mode;
      const why = multi ? "Multiple account devs: each dev's header shows its own usage"
        : !fullEngine(a.key) && !prof?.limits ? "Basic agent: no usage data"
        : !a.allowed ? "No usage report: not allowed for new devs"
        : prof ? "No usage report yet for this account: it shows after its first session" : "No usage report yet";
      return { ...a, account: prof?.account, limits, allLimits: prof?.limits || [], why, multi,
        unknown: Boolean(prof) && prof.limits == null && fullEngine(a.key),
        accountSetting: setting && setting !== "default" ? setting : "",
        model: fullEngine(a.key) ? this.teamModel(a.key, roles, setting, cx) : "",
        access: access && `${fullEngine(a.key) ? "Mode" : "Configured mode"}: ${access}` };
    });
    const width = this.headW ?? Infinity, stacked = this.stacked !== false, gap = 6;
    const chars = (text) => Math.ceil(String(text).length * 6.5);
    const badgeW = (a) => Math.min(160, 14 + chars(this.engineName(a.key)) + (a.count ? 4 + chars(a.count) : 0));
    // Plans from the richest to the plainest. Bars and account pills keep the one-engine thresholds (540px, 320px).
    const wide = (stacked ? width : width - 270) >= 540, accounts = width >= 320;
    const plans = [{ bars: wide, five: true, accounts }, { five: true, accounts }, { five: true }, {}, { main: true }, null];
    const usage = (a, p) => Boolean(p && (!p.main || a.default));
    const shown = (a, p) => usage(a, p) ? a.limits.filter((l) => p.five || l.label !== "5h") : [];
    const groupW = (a, p) => badgeW(a) + shown(a, p).length * ((p?.bars ? 70 : 48) + gap)
      + (p?.accounts && a.account ? Math.min(210, Math.max(52, 14 + chars(a.account.label))) + gap : 0)
      + (usage(a, p) && a.unknown ? 28 + gap : 0);
    // Padding, then on one line also Devs, the counts, the MULTI badge and pill, and the Settings control.
    const used = stacked ? 16 : 16 + 26 + chars(counts.label) + 24 + 3 * gap + (multi ? 140 : 0);
    const plan = plans.find((p) => !p || agents.reduce((sum, a) => sum + groupW(a, p) + 10, -10) <= width - used);
    const groups = h_flex().min_w(0).overflow_hidden().gap(10).items_center()
      .children(agents.map((a) => h_flex().flex_none().gap(4).items_center()
        .child(this.teamBadge(t, a))
        .children(shown(a, plan).map((l) => this.limitChip(t, l, !plan.bars)))
        .when(usage(a, plan) && a.unknown, (el) => el.child(div().flex_none().text_color(t.dim)
          .tooltip("No usage recorded yet for this account: it shows after its first session").child("n/a")))
        .when(Boolean(plan?.accounts && a.account), (el) => el.child(this.accountPill(t, a.account)))));
    if (stacked) return root.child(row.child(div().flex_1()).child(this.gear(t, "feed")))
      .child(bannerLine().min_h(18).child(groups));
    return root.child(row.child(groups.flex_1()).child(this.gear(t, "feed")));
  }

  addMultiAccount(t, row) {
    const tip = "Multiple account devs are on: devs on allowed full engines may use other accounts. Not recommended: see Settings > Devs.";
    row.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).text_size(11).font_semibold()
      .bg(t.ansi1).text_color(badgeInk(t.ansi1)).tooltip(tip).child("⚠ MULTI"))
      .child(this.pill(t, "multi user", t.ansi1, tip).flex_none());
  }

  devProgress(t, { pct, at }) {
    const age = ago(at);
    const fill = pct ? Math.max(1, Math.round(progressWidth * pct / 100)) : 0;
    return v_flex().flex_none().w(progressWidth).gap(1)
      .when(Boolean(age), (el) => el.tooltip(age === "now" ? "Reported <1 min ago" : `Reported ${age}`))
      .child(h_flex().w_full().justify_end().font_semibold().child(`${pct}%`))
      .child(div().w_full().h(3).rounded(2).bg(t.selected)
        .child(div().h_full().w(fill).rounded(2).bg(t.accent)));
  }

  // Live fields win. Before the first report, preview this role's settings for the terminal's engine.
  sessionLabels(cx, engine, st, settings) {
    const preview = st?.account ? null : settings;
    const model = concrete(st?.model_label) || concrete(st?.model) || concrete(st?.model_default) || concrete(preview?.model);
    const effort = concrete(st?.effort) || concrete(preview?.effort);
    const account = st?.account?.default ? "" : st?.account?.dir ?? preview?.account;
    const defaults = (!model || !effort) && account != null ? accountDefaults(cx, engine, account) : {};
    return { ...(st ?? { limits: [] }), engine, model_label: model || defaults.model || "Default",
      effort: effort || defaults.effort || "Default" };
  }

  devBanner(t, dev, st, roles, opened, progress, cx) {
    const width = Math.min(this.headW ?? CARD_W, CARD_W);
    const engine = st?.engine || dev.labels?.[ENGINE] || roles?.dev.engine;
    const tint = this.engineTint(t, engine), title = devLabel(dev, this.reviewState()?.cards);
    const state = stateOf(dev) || st?.state, waiting = state === "blocked";
    const slug = devSlug(dev);
    const root = banner(t, `claudex-dev-${dev.address}`).w_full().flex_none().py(5);
    if (/^#[0-9a-f]{6}$/i.test(tint)) root.bg(tint + "14");
    const body = v_flex().w_full().max_w(CARD_W).gap(2);
    const row = bannerLine();
    if (opened) row.child(this.btn(t, "claudex-back", "← Devs", "Back to all devs", () => this.pickDev(null)));
    row.child(div().flex_1().min_w(0).truncate().font_semibold().tooltip(title).child(title));
    const info = bannerLine()
      .child(h_flex().flex_none().items_center().gap(5).whitespace_nowrap()
        .when(Boolean(engine), el => el.tooltip(this.badgeTip(engine, st?.account, st?.engine_name)))
        .child(stateDot(t, tint, state))
        .child(waiting ? this.pill(t, "Needs lead", t.ansi3, "Waiting for the lead").flex_none()
          : div().text_color(state === "working" ? t.ansi2 : t.dim).child(state === "working" ? "working" : "idle")));
    if (slug) info.child(div().min_w(0).truncate().text_color(t.dim)
      .tooltip(st?.place?.cwd || dev.cwd || slug).child(slug));
    if (engine && !fullEngine(engine)) {
      // Basic status usually has no mode. Identify the project default as such on hover.
      const saved = this.stateFile?.projects?.[this.stateKey]?.dev;
      const mode = st?.mode || saved?.agents?.[engine]?.mode || saved?.mode || "yolo";
      info.child(div().min_w(0).truncate().text_color(t.dim)
        .tooltip(st?.mode ? "Reported mode" : "Configured mode. A launch override may differ.")
        .child(`${this.engineName(engine, st?.engine_name)} · ${mode}`));
    }
    if (progress) info.child(this.devProgress(t, progress));
    body.child(row);
    if (fullEngine(engine)) {
      const agent = roles?.dev.agents?.[engine];
      const settings = agent && this.devAccountBlocked(engine, agent.account, roles) ? { ...agent, account: "" } : agent;
      this.finishBanner(t, body, info, "dev", this.sessionLabels(cx, engine, st, settings), width);
    } else body.child(info);
    return root.child(body);
  }

  renderHead(t, cx) {
    const slot = props()?.slot === "feed" ? "feed" : "lead", team = slot === "feed";
    const pub = live.get(this.space()?.id)?.batch || {};
    const roles = this.ready && !this.settingsError ? this.roles() : null;
    const devs = team ? this.devs(terminals()) : null;
    let st = team ? null : pub.status?.[pub.lead];
    const root = banner(t, `claudex-head-${slot}`).pt(4)
      .when(team, (el) => el.w_full().h(this.teamHeight()).flex_none().border_b_1().border_color(t.border))
      .when(!team, (el) => el.size_full().max_h(HEAD_H))
      .on_size_change((size, cx) => {
        if (!team) {
          const key = `claudex.headH.${this.space()?.id}`;
          if (Math.abs((shared(key) || 0) - size.height) > 1) setShared(key, size.height);
        }
        const two = (team ? this.leadHeight() : size.height) >= 45;
        if (Math.abs((this.headW ?? -100) - size.width) > 8 || two !== this.stacked) {
          this.headW = size.width; this.stacked = two; cx.notify();
        }
      });
    if (team) return this.renderDevs(t, devs, pub.status, this.teamHead(t, root, roles, devs, pub, cx), roles, cx);
    const row = bannerLine();
    const engine = st?.engine || roles?.lead.engine;
    this.addEngine(t, row, engine, st?.account, st?.engine_name);
    row.child(div().flex_none().font_semibold().child("Lead"));
    if (!st && this.ready) row.child(div().text_color(t.dim).truncate().child("Waiting for the lead's first status…"));
    const place = this.project && st?.place?.repo !== this.project && live.get(this.spaceId)?.folder
      ? { cwd: this.project } : st?.place;
    if (place?.cwd && (this.headW ?? Infinity) >= 240) row.child(this.placeLabel(t, place));
    if (fullEngine(engine)) st = this.sessionLabels(cx, engine, st, roles?.lead.engine === engine ? roles.lead : null);
    return this.finishBanner(t, root, row, slot, st);
  }

  // On one line the identity can shrink, but the limits and controls must stay in view.
  finishBanner(t, root, row, slot, st, width = this.headW ?? Infinity) {
    if (!st) return root.child(row);
    const stacked = slot === "dev" || this.stacked !== false;
    const line = stacked ? row : bannerLine().child(row.overflow_hidden());
    const figures = stacked ? bannerLine() : line;
    const engine = st.engine;
    const codex = engine === "codex";
    const ctx = st.context || {};
    const pct = ctx.percent ?? (ctx.used && ctx.window ? (100 * ctx.used) / ctx.window : null);
    const access = this.accessOf(st);
    // Reserve only padding and the Settings control before fitting
    // compact limits. Each needs up to 48px for "wk 100%" plus the row gap.
    const gap = 6, compactWidth = 48 + gap;
    const room = width - 16 - (stacked ? 0 : 36);
    const limits = limitLabels(engine)
      .map((label) => st.limits?.find((l) => l.label === label && Number.isFinite(l.percent)))
      .filter(Boolean).slice(0, Math.max(0, Math.floor((room + gap) / compactWidth)));
    // Leave room for a readable identity before adding optional details.
    const budget = stacked ? width : width - (slot === "lead" ? 230 : 270);
    const compact = budget < 540;
    const limitWidth = limits.length * (compact ? compactWidth : 70 + gap);
    const w = budget - limitWidth;
    const tk = st.tokens;
    const model = st.model_label || st.model;
    figures.when(slot !== "dev" && room >= limitWidth + 7, (el) => el.child(stateDot(t, this.engineTint(t, engine), st.state)))
      .when(Boolean(model) && w >= 80, (el) => el.child(div().min_w(0).truncate().tooltip(model).child(model)))
      .when(fullEngine(engine) && Boolean(st.effort) && w >= 360, (el) => el.child(codex
        ? this.pill(t, `reasoning: ${st.effort}`, null, "Reasoning effort (model_reasoning_effort)")
        : this.pill(t, `effort: ${st.effort}`, null, engine === "agy" ? "Effort (--effort)" : "Effort (/effort)")));
    figures.when(Boolean(access) && w >= 240, (el) => el.child(this.pill(t, cut(access.label, 34), access.danger ? t.ansi1 : null, access.tip)))
      .when(pct != null && w >= 150, (el) => el.child(h_flex().flex_none().gap(4).items_center().tooltip(`Context: ${tok(ctx.used)} / ${tok(ctx.window)} tokens`)
        .child(this.meter(t, pct)).child(div().text_color(t.dim).child(`${Math.round(pct)}%`))))
      .when(engine === "claude" && st.cost_usd != null && budget >= 440, (el) => el.child(div().flex_none().text_color(t.dim)
        .tooltip("Session cost, as Claude Code reports it").child(money(st.cost_usd))))
      .children(limits.map((l) => this.limitChip(t, l, compact)))
      .when(st.limits == null && w >= 440 && engine === "claude", (el) => el.child(div().flex_none().text_color(t.dim)
        .tooltip(slot === "dev" ? "No usage limits reported for this dev yet"
          : "Restart the lead from Claudex to see its usage limits").child("limits: n/a")))
      .when(codex && Boolean(tk?.total) && budget >= 640, (el) => el.child(div().flex_none().text_color(t.dim)
        .tooltip(`Session tokens: input ${tok(tk.input)} (cached ${tok(tk.cached)}), output ${tok(tk.output)}`).child(`${tok(tk.total)} tok`)))
      .when(engine === "claude" && Boolean(st.skill) && budget >= 640, (el) => el.child(this.skillPill(t, st.skill, st.state === "working")));
    if (slot !== "dev") line.when(stacked, (el) => el.child(div().flex_1())).child(this.gear(t, slot));
    return root.child(line).when(stacked, (el) => el.child(figures));
  }
  gear(t, slot) {
    return h_flex().id(`claudex-gear-${slot}`).flex_none().px(6).h(20).items_center().rounded(5).cursor_pointer().text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Settings")
      .on_click(() => this.openSettings())
      .child("⚙");
  }

  devAccountBlocked(engine, account, { lead, dev }) {
    if (dev.multi_account?.enabled || !account || account === "default") return false;
    const permitted = engine === dev.engine
      ? ((!this.draftBase || engine === this.draftBase.dev.engine) && this.stateFile.projects?.[this.stateKey]?.dev?.account)
      : (engine === lead.engine && lead.account);
    return account !== permitted;
  }
  accountSelect(t, role, R, engine) {
    const choices = this.accountChoices(role, { engine, account: R.account }), menu = this.accountMenus[role];
    const blocked = a => role === "dev" && this.devAccountBlocked(engine, a.value, this.draft);
    const tip = "Turn on Allow multiple account devs in Settings > Devs to choose another account.";
    const disabled = role === "dev" && !this.draft.dev.multi_account?.enabled && !R.account
      && !choices.some(a => a.value && !blocked(a));
    const id = `s-${role}-account`, open = !disabled && this.openAccount === role;
    const selected = choices.findIndex((a) => a.value === (R.account || ""));
    const current = choices[selected], active = choices[menu.index] ? menu.index : selected;
    const toggle = (show, cx) => {
      if (disabled) return;
      this.openAccount = show ? role : null;
      if (show) {
        menu.index = selected;
        menu.scroll.scroll_to_item(selected);
        menu.list.focus();
      } else menu.trigger.focus();
      cx.notify();
    };
    const choose = (a, cx) => { if (!disabled && !blocked(a)) { R.account = a.value; toggle(false, cx); } };
    const restricted = blocked(current);
    const trigger = h_flex().id(`${id}-trigger`).track_focus(menu.trigger).tab_stop(!disabled)
      .w_full().min_w(0).h(24).px(8).gap(6).items_center().rounded(6).border_1()
      .border_color(open || menu.trigger.is_focused() ? t.accent : t.border)
      .when(disabled, el => el.opacity(0.55))
      .when(!disabled, el => el.cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { cx.stop_propagation(); toggle(!open, cx); }))
      .tooltip(disabled || restricted ? tip : `${current.label} · ${current.tip}`)
      .child(div().flex_1().min_w(0).truncate().child(restricted ? choices[0].label : current.label))
      .child(div().flex_none().text_color(t.dim).child("▾"));
    const popup = Popup.new(`${id}-popup`, trigger).w_full().min_w(0).anchor("bottom_left");
    if (open) {
      const list = v_flex().id(`${id}-list`).role("list_box").track_focus(menu.list)
        .w(Math.min(340, (this.sw || 372) - 32)).max_h(228).p(4).rounded(8).shadow_md()
        .bg(t.popover ?? t.background).border_1().border_color(t.border)
        .track_scroll(menu.scroll).overflow_y_scrollbar().on_scroll_wheel((_e, cx) => cx.stop_propagation())
        .on_mouse_down_out((_e, cx) => toggle(false, cx))
        .on_key_down((e, cx) => {
          if (e.key !== "up" && e.key !== "down") return;
          cx.stop_propagation();
          const step = e.key === "up" ? -1 : 1;
          menu.index = active;
          // The engine default is always selectable.
          do { menu.index = (menu.index + step + choices.length) % choices.length; }
          while (menu.index !== active && blocked(choices[menu.index]));
          menu.scroll.scroll_to_item(menu.index);
          cx.notify();
        });
      choices.forEach((a, i) => list.child(v_flex().id(`${id}-${i}`).role("list_box_option").aria_selected(i === selected)
        .flex_none().px(8).py(5).rounded(5).disabled(blocked(a)).tooltip(blocked(a) ? tip : `${a.label} · ${a.tip}`)
        .when(i === active, (el) => el.aria_active_descendant().bg(t.selected))
        .when(blocked(a), el => el.opacity(0.5))
        .when(!blocked(a), el => el.cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { cx.stop_propagation(); choose(a, cx); }))
        .child(div().truncate().text_color(i === selected ? t.accent : t.foreground).child(a.label))
        .child(div().truncate().text_size(11).text_color(t.dim).child(a.tip))));
      popup.content(list);
    }
    const select = Select.new(id).accessibility_label(`${role} account`).disabled(disabled).open(open)
      .track_focus(menu.trigger).content_focus_handle(menu.list)
      .on_open_change(toggle).on_confirm((_e, cx) => choose(choices[active], cx)).child(popup);
    return v_flex().id(`${id}-field`).w_full().min_w(0).max_w(360).gap(4).child(select)
      .when(restricted, el => el.child(div().text_size(11.5).text_color(t.dim).tooltip(`${current.tip} · ${tip}`)
        .child(`Saved account ${current.label} needs Multiple account devs. Using the default.`)));
  }

  devCheckbox(t, id, label, checked, change, disabled = false, compact = false) {
    return Checkbox.new(id).accessibility_label(label).checked(checked).disabled(disabled)
      .on_change((value, cx) => { if (!disabled) change(value); cx.notify(); })
      .child(h_flex().gap(8).items_center().when(!disabled, el => el.cursor_pointer())
        .child(h_flex().flex_none().size(16).rounded(4).border_1().border_color(checked ? t.accent : t.dim)
          .items_center().justify_center().when(checked, (el) => el.bg(t.accent).text_color(t.background).child("✓")))
        .when(!compact, el => el.child(div().min_w(0).child(label))));
  }

  disclosure(t, id, label, open, toggle) {
    return div().id(id).role("button").flex_none().py(3).rounded(4).text_size(12).text_color(t.dim)
      .cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => { toggle(!open); cx.notify(); }).child(`${label} ${open ? "▾" : "▸"}`);
  }

  multiAccountSettings(t, dev) {
    const acknowledged = Boolean(dev.multi_account?.ack_at), enabled = acknowledged && dev.multi_account.enabled === true;
    const label = `Multiple account devs${enabled ? " · On" : ""} (not recommended)`;
    const section = v_flex().gap(8).child(this.disclosure(t, "s-dev-multi", label, this.showMulti,
      value => { this.showMulti = value; }).when(enabled, el => el.text_color(t.ansi1)));
    if (!this.showMulti) return section;
    const ackLabel = "I have read and understood", allowLabel = "Allow multiple account devs";
    const warning = [
      "Running devs on several accounts can breach Anthropic's and OpenAI's terms. Both forbid getting around usage",
      "limits or restrictions, and a personal Claude plan is for non-commercial use. Accounts can be limited or closed.",
      "Only use this for a one-off task that needs another account's own setup, such as its browser. You use it at your",
      "own risk: Claudex and its authors are not responsible.",
    ].join(" ");
    const check = this.devCheckbox(t, "s-dev-multi-ack", ackLabel, acknowledged, (checked) => {
      dev.multi_account = checked ? { enabled: false, ack_at: new Date().toISOString() } : { enabled: false };
    });
    const allow = Switch.new("s-dev-multi-allow").accessibility_label(allowLabel).checked(enabled).disabled(!acknowledged)
      .on_change((checked, cx) => {
        if (!dev.multi_account?.ack_at) return;
        dev.multi_account.enabled = checked;
        cx.notify();
      })
      .child(h_flex().gap(8).items_center().when(acknowledged, (el) => el.cursor_pointer())
        .child(h_flex().flex_none().w(30).h(16).p(2).rounded_full().bg(enabled ? t.accent : t.dim)
          .when(enabled, (el) => el.justify_end()).child(div().size(12).rounded_full().bg(t.background)))
        .child(div().min_w(0).child(allowLabel)));
    return section
      .child(v_flex().gap(6).p(10).rounded(6).border_1().border_color(t.ansi1)
        .when(/^#[0-9a-f]{6}$/i.test(t.ansi1), (el) => el.bg(t.ansi1 + "14"))
        .child(div().text_size(12).child(warning)))
      .child(check)
      .child(div().id("s-dev-multi-row")
        .when(!acknowledged, (el) => el.opacity(0.5).tooltip("Tick 'I have read and understood' first"))
        .child(allow));
  }

  // The settings popup: engines, models, effort, mode and account for the lead and the devs of this project.
  // Header and footer stay put; the body scrolls, with the two role blocks side by side when the dialog is wide enough.
  chooseEngine(role, engine) {
    if (role.engine === engine) return;
    role.engine = engine;
    role.model = role.account = "";
    if (!fullEngine(engine) || !this.efforts(engine).includes(role.effort)) role.effort = "";
  }
  agentIcon(t, { key, name }, size) {
    const agent = programs.get(key);
    if (agent?.icon) return (agent.tint ? svg(agent.icon).text_color(t.foreground) : image(agent.icon)).size(size).flex_none();
    return h_flex().flex_none().size(size).items_center().justify_center().rounded(4).bg(t.selected)
      .text_color(this.engineTint(t, key)).font_semibold().child(name.slice(0, 1).toUpperCase());
  }
  allowAgent(t, dev, { key, name, installed }, compact) {
    const allowed = dev.engines.includes(key), locked = dev.engine === key || (!installed && !allowed);
    return this.devCheckbox(t, compact ? `s-dev-allow-${key}` : "s-dev-allowed", compact ? `Allow ${name}` : "Allowed",
      allowed, value => {
        if (value) dev.engines = [...new Set([...dev.engines, key])];
        else if (dev.engine !== key) dev.engines = dev.engines.filter(k => k !== key);
      }, locked, compact);
  }
  supportPill(t, key) {
    return fullEngine(key)
      ? this.pill(t, "Full support", t.dim, key === "agy" ? "Model, effort, permissions, session status and usage (one account)"
        : "Model, effort, account, session status and usage")
      : this.pill(t, "Basic support", t.dim, "Activity only. No model, effort, detailed session status or usage.");
  }
  agentList(t, dev, stacked) {
    const height = this.sh || 600;
    const missing = this.engines.filter(row => !row.installed).length;
    const list = v_flex().id("s-dev-list").gap(2).p(4).rounded(6).border_1().border_color(t.border)
      .max_h(stacked ? Math.max(112, height * 0.3) : Math.max(160, height - 220))
      .overflow_y_scrollbar().on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .when(!stacked, el => el.w(216).flex_none());
    // loadEngines sorts installed agents first.
    for (const [i, row] of this.engines.entries()) {
      if (i === this.engines.length - missing) {
        list.child(this.disclosure(t, "s-dev-missing", `Not installed (${missing})`, this.showMissing,
          value => { this.showMissing = value; }).px(6));
        if (!this.showMissing) break;
      }
      const { key, name, installed } = row, selected = key === this.selectedAgent;
      list.child(h_flex().flex_none().items_center().gap(6).px(6).rounded(5)
        .when(selected, el => el.bg(t.selected)).when(!installed, el => el.opacity(0.6).text_color(t.dim))
        .child(this.allowAgent(t, dev, row, true))
        .child(h_flex().id(`s-dev-agent-${key}`).min_w(0).flex_1().gap(6).items_center().min_h(28)
          .cursor_pointer().hover(s => s.bg(t.hover)).tooltip(`${name} (${key})`)
          .on_click((_e, cx) => { this.openAccount = null; this.selectedAgent = key; cx.notify(); })
          .child(this.agentIcon(t, row, 16))
          .child(v_flex().flex_1().min_w(0).py(3).gap(2)
            .child(div().truncate().when(selected, el => el.font_semibold().text_color(t.accent)).child(name))
            .when(!fullEngine(key), el => el.child(this.supportPill(t, key))))
          .when(dev.engine === key, el => el.child(this.pill(t, "Default", t.accent)))));
    }
    return list;
  }
  agentDetail(t, dev, row, stacked, modeLine, line, fullSettings) {
    const { key, name, installed, yolo_flags } = row, agent = dev.agents[key];
    const makeDefault = installed && dev.engine !== key ? cx => {
      if (!dev.engines.includes(key)) dev.engines.push(key);
      dev.engine = key;
      cx.notify();
    } : null;
    const detail = v_flex().id("s-dev-detail").min_w(0).gap(8).when(!stacked, el => el.flex_1())
      .child(h_flex().gap(6).items_center()
        .child(this.agentIcon(t, row, 20))
        .child(div().flex_1().min_w(0).truncate().font_semibold().tooltip(name).child(name))
        .child(this.supportPill(t, key).flex_none())
        .child(div().text_size(11.5).text_color(t.dim).child(installed ? "installed" : "not installed")))
      .child(h_flex().gap(12).items_center().flex_wrap()
        .child(this.allowAgent(t, dev, row, false))
        .child(dev.engine === key ? this.pill(t, "Default", t.accent, "The default is always allowed.")
          : this.btn(t, `s-dev-default-${key}`, "Use by default",
            installed ? `Allow ${name} and use it by default` : "Not installed", makeDefault)));
    if (key === "agy") return fullSettings(detail, "dev", agent, key);
    if (fullEngine(key)) return fullSettings(detail, "dev", agent, key).child(this.multiAccountSettings(t, dev));
    const hint = yolo_flags?.length ? `yolo adds ${yolo_flags.join(" ")}` : "no known auto-approve flag: set one in Command";
    return detail
      .child(modeLine("dev", agent, key, "Mode"))
      .child(div().text_size(11.5).text_color(t.dim).child(hint))
      .child(line("Command", [div().id("s-dev-command").w_full().min_w(0).h(26).px(7).flex().items_center()
        .rounded(5).border_1().border_color(t.input).bg(t.background).cursor_text()
        .tooltip("Leave empty to use the configured or catalog command.")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Input.new(this.commandInputs.get(key)).h_full().w_full().text_size(12.5).text_color(t.foreground))]));
  }
  renderChangelog(t, root) {
    const list = v_flex().p(16).gap(8);
    if (!updates.releases?.length) list.child(div().text_color(t.dim)
      .child(updates.loading ? "Loading…" : "No release notes available."));
    const releases = updates.releases || [];
    const installed = releases.findIndex(release => release.installed);
    for (const [i, release] of releases.entries()) {
      if (installed >= 0 && i === installed + 1) {
        list.child(this.disclosure(t, "s-older", `Older releases (${releases.length - i})`, this.showOlder,
          value => { this.showOlder = value; }));
        if (!this.showOlder) break;
      }
      const heading = h_flex().gap(8).items_center()
        .child(div().font_semibold().child(`v${release.version}`))
        .child(div().text_color(t.dim).child(release.date));
      if (release.installed) heading.child(this.pill(t, "installed", t.accent));
      if (release.new) heading.child(this.pill(t, "new", t.ansi2));
      const block = v_flex().gap(2).child(heading);
      for (const entry of release.entries) block.child(div().child(`• ${entry}`));
      list.child(block);
    }
    root.child(div().id("s-releases").flex_1().min_h(0).overflow_y_scrollbar().child(list));
    const notice = updates.space === this.spaceId && updates.notice;
    root.child(h_flex().flex_none().px(16).py(10).gap(8).items_center()
      .border_t_1().border_color(t.border)
      .child(div().flex_1().min_w(0).truncate().text_color(updates.failed ? t.ansi1 : t.ansi2)
        .when(Boolean(notice), (el) => el.tooltip(notice).child(notice)))
      .child(this.updateButton(t)));
    return root;
  }
  renderSettings(t, cx) {
    const P = props() || {}, version = this.versionInfo();
    const root = v_flex().id("claudex-settings").size_full().min_h(0).overflow_hidden().bg(t.popover ?? t.background).text_color(t.foreground).text_size(12.5)
      .on_size_change((s, cx) => {
        if (Math.abs((this.sw || 0) - s.width) > 4 || Math.abs((this.sh || 0) - s.height) > 4) {
          this.sw = s.width; this.sh = s.height; cx.notify();
        }
      });
    root.child(h_flex().id("s-head").flex_none().h(46).px(16).gap(8).items_center().border_b_1().border_color(t.border)
      .child(image("mods/claudex/claudex.svg").size(18).flex_none())
      .child(h_flex().role("tab_list").flex_none().gap(8)
        .child(this.btn(t, "s-settings", "Settings", "Lead and dev settings", (cx) => {
          this.showChangelog = false;
          cx.notify();
        }, !this.showChangelog ? t.accent : null).role("tab").aria_selected(!this.showChangelog))
        .child(this.btn(t, "s-changelog", "Changelog", "Claudex releases and updates", (cx) => {
          this.showChangelog = true;
          if (!updates.loading && !updates.releases?.length) cx.spawn(loadChangelog, { owner: null });
          cx.notify();
        }, this.showChangelog ? t.accent : null).role("tab").aria_selected(Boolean(this.showChangelog))))
      .when(Boolean(version), el => el.child(div().min_w(0).truncate().text_size(11.5).text_color(t.dim)
        .tooltip(version.tip).child(version.label)))
      .child(div().min_w(0).truncate().text_size(12.5).text_color(t.dim).child(`· ${base(this.folder())}`))
      .child(div().flex_1())
      .child(h_flex().id("s-close").flex_none().px(7).h(24).items_center().rounded(6).cursor_pointer().text_color(t.dim)
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close without saving")
        .on_click(() => closeOverlay(P.overlay)).child("✕")));
    if (this.showChangelog) return this.renderChangelog(t, root);
    if (!this.ready) return root.child(div().p(16).text_color(t.dim).child("Loading…"));
    if (this.settingsError) return root.child(div().p(16).text_color(t.ansi1).child(this.settingsError));
    const D = this.draft, { dev, lead } = D, wide = this.sw >= 1040, stacked = (this.sw || 0) < 680;
    const choice = (id, label, on, click, tip) => h_flex().id(id).px(6).h(24).flex_none().max_w_full().items_center().rounded(6).cursor_pointer()
      .border_1().border_color(on ? t.accent : t.border).text_color(on ? t.foreground : t.dim).hover((s) => s.bg(t.hover))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => { click(); cx.notify(); }).child(div().min_w(0).truncate().child(label));
    const line = (label, items) => h_flex().gap(8).items_start()
      .child(h_flex().w(78).h(24).flex_none().items_center().text_color(t.dim).child(label))
      .child(h_flex().flex_1().min_w(0).flex_wrap().gap(4).children(items));
    const modeLine = (role, R, engine, label) => line(label, this.modeChoices(engine).map(m =>
      choice(`s-${role}-o-${m.value}`, m.value === "yolo" ? "Auto-approve" : "Ask first", R.mode === m.value,
        () => { R.mode = m.value; }, `${m.label} · ${m.tip}`)));
    const note = text => div().text_size(11.5).text_color(t.dim).child(text);
    const fullSettings = (panel, role, R, engine) => {
      const terms = this.termsFor(engine), efforts = this.efforts(engine);
      const account = role === "dev" && this.devAccountBlocked(engine, R.account, D) ? "" : R.account;
      const defaults = accountDefaults(cx, engine, account), agy = engine === "agy";
      const models = this.models(engine, cx, R.model);
      panel
        .child(line("Model", models.map((m) => choice(`s-${role}-m-${m || "def"}`,
          this.modelLabel(engine, m) || defaultChoice(defaults.model), R.model === m, () => { R.model = m; },
          agy && m ? m : null))))
        .child(note(agy ? (this.config.models?.agy ? 'Models from "models" in data/claudex/config.json.'
          : agyModels(null).length ? "Models from agy models (refreshed daily)." : "Loading agy models…")
          : 'Add models under "models" in data/claudex/config.json.'))
        .child(line(terms.effort, efforts.map((e) => choice(`s-${role}-f-${e || "def"}`,
          e || defaultChoice(defaults.effort), R.effort === e, () => { R.effort = e; }))))
        .child(modeLine(role, R, engine, terms.mode));
      // Antigravity signs in through the OS keyring, not a config folder: one account, nothing to choose.
      if (!agy) return panel.child(line("Account", [this.accountSelect(t, role, R, engine)]));
      return panel
        .child(line("Account", [h_flex().h(24).min_w(0).items_center().gap(6)
          .tooltip("Antigravity keeps its sign-in in the system keychain: devs use the account agy is signed in with.")
          .child(div().min_w(0).truncate().child(defaults.accountLabel || "Signed-in account"))
          .child(div().flex_none().text_color(t.dim).child("· one account"))]))
        .when(Boolean(defaults.auth), (el) => el.child(line("Sign-in", [h_flex().h(24).items_center()
          .child(div().min_w(0).truncate().child(defaults.auth))])));
    };
    const panel = title => v_flex().gap(8).p(12).min_w(0).rounded(8).border_1().border_color(t.border)
      .child(div().font_semibold().child(title));
    const leadPanel = fullSettings(panel("Lead (you talk to it)").when(wide, el => el.w(426).flex_none())
      .child(line("Engine", LEAD_ENGINES.map(e => choice(`s-lead-e-${e}`, this.engineName(e),
        lead.engine === e, () => this.chooseEngine(lead, e))))), "lead", lead, lead.engine);
    const row = this.engines.find(e => e.key === this.selectedAgent);
    const devPanel = panel("Devs (driven by the lead)").when(wide, el => el.flex_1())
      .child(note("Devs use these settings at their next start."))
      .child((stacked ? v_flex() : h_flex().items_start()).gap(12)
        .child(this.agentList(t, dev, stacked))
        .child(this.agentDetail(t, dev, row, stacked, modeLine, line, fullSettings)));
    const save = (restart) => (cx) => {
      cx.spawn(async (cx) => {
        try {
          await this.saveRoles(D);
          if (restart) setShared("claudex.restart", { space: (props() || {}).space, folder: this.folder(), at: Date.now() });
          closeOverlay((props() || {}).overlay);
        } catch (e) { this.error = String(e?.message ?? e); cx.notify(); }
      });
    };
    const restartNote = "Restart tries to resume with the same engine and account. A change or a failed resume starts a new conversation.";
    return root
      .child(div().id("s-body").flex_1().min_h(0).overflow_y_scrollbar()
        .child(v_flex().p(16).gap(12)
          .child(wide ? h_flex().items_start().gap(12).child(leadPanel).child(devPanel)
            : v_flex().gap(12).child(devPanel).child(leadPanel))))
      .child(h_flex().id("s-foot").flex_none().px(16).py(10).gap(8).items_center().flex_wrap().border_t_1().border_color(t.border)
        .child(div().id("s-error").flex_1().min_w(210)
          .child(this.error ? div().text_color(t.ansi1).child(this.error) : note(restartNote)))
        .child(this.btn(t, "s-cancel", "Cancel", "Close without saving", () => closeOverlay(P.overlay)))
        .child(this.btn(t, "s-save", "Save", "Save; the lead keeps running as it is", save(false)))
        .child(this.btn(t, "s-apply", "Save and restart lead", "Save, then restart the lead with these settings", save(true), t.ansi3)));
  }
}
