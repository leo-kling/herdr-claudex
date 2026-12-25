/*
 * Keep one new TicketsPart(root, { layout: "board" }) per Board tab. Files uses
 * layout: "panel" (default). root is the project's absolute main checkout or local folder.
 * render(t, seg, live) returns the full tab or a flex child for Files. Pass the Director palette,
 * FilesPart.prototype.seg (t, id, text, selected, tooltip, action(cx)) and a Map of
 * live devs keyed by full slug from TicketsPart.liveDevs().
 * Call poll(cx) on mount and every 500 ms while visible (checks the files every 2 s, see readBoard).
 * Notify on dev changes, defer project switches during edits and call close() on Board teardown.
 */
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, NumberInput, Popup, Radio, ScrollHandle, Select, Textarea, TextareaState } from "gpui-base";
import { createHash } from "crypto";
import { exec, appHome, props, readTextFile, settings, terminals } from "herdr";
import { agentIdentity, boardPages, buttonSize, devEngine, devTerminalName, motionMs, radius, shareWork, type, validDevSlug } from "./director.js";
import { acpName, isAcp, activitySignal, agentTile, avatar, badge, button, card, chip, countPill, data, directorIcon, directorMark, emptyState, engineIcon, focusRing, iconButton, initControls, menuList, navTab, paneIcon, pressable, progressBar, releaseControls, sectionLabel, smallButton, statusPillColor, titleLines, toast, transition } from "./components.js";
import { readTeam, teamOf, teammate } from "./team.js";
import { openEditor } from "./editor.js";

const OWNERS = [["lead", "Lead"], ["dev", "Dev"], ["user", "You"]];
const STATUSES = ["backlog", "todo", "doing", "blocked", "review", "done", "canceled"];
const STATUS_LABEL = { backlog: "Backlog", todo: "To do", doing: "Doing", blocked: "Blocked", review: "In review", done: "Done", canceled: "Canceled" };
const columnWidth = (width, count) => (width - 32 - 8 * (count - 1)) / count;
const closed = (status) => status === "done" || status === "canceled";
const needsReason = (status) => status === "blocked" || status === "canceled";
const LIST_ORDER = { blocked: 0, review: 1, doing: 2, todo: 3, backlog: 4, done: 5, canceled: 5 };
const POLL_MS = 2000;
const FULL_READ_MS = 30000;
const REASON_RETRY_MS = 10000;
const DEV_START_MS = 2 * 60 * 1000;
// Dragging a card: how far a press moves first, the time between two redraws and between two steps of an edge scroll.
const DRAG_PX = 5, DRAG_FRAME_MS = 34, DRAG_STEP_MS = 200, DRAG_EDGE = 48;
const message = (e) => String(e?.message ?? e).slice(0, 200);
const norm = (p) => String(p || "").replace(/\/+$/, "");
const termState = (t) => (typeof t?.status === "string" ? t.status : t?.status?.state) || null;

export function ticketView(view) {
  const owners = OWNERS.map(([key]) => key);
  // Old views stored only visible columns. Remember the migration even if both new columns are hidden.
  const selected = Array.isArray(view?.columns) ? view.columns : null;
  return {
    // The page of the Board tab. The Board itself has two layouts, board and list.
    boardView: view?.boardView === "list" || boardPages.includes(view?.boardView) ? view.boardView : "board",
    // The layout the Board tab returns to from another page.
    ticketsView: (["board", "list"].includes(view?.boardView) ? view.boardView : view?.ticketsView) === "list" ? "list" : "board",
    showDecisions: view?.showDecisions === true,
    // Older views saved "default" even when the user never chose a layout.
    widthVersion: 1,
    boardWidth: view?.widthVersion === 1 && view.boardWidth === "default" ? "default" : "auto",
    showDone: view?.showDone === true,
    columnsVersion: 2,
    columns: STATUSES.filter((s) => selected
      ? selected.includes(s) || (s === "blocked" && !view.columnsVersion && !selected.includes("canceled"))
      : !closed(s)),
    owners: owners.filter((key) => !Array.isArray(view?.owners) || view.owners.includes(key)),
    onlyNow: view?.onlyNow === true, hidePaused: view?.hidePaused === true, hideWaiting: view?.hideWaiting === true,
  };
}

function loadView(key) {
  let view;
  try { view = JSON.parse(localStorage.getItem(key)); } catch {}
  return ticketView(view);
}

export function formatMinutes(minutes) {
  if (!Number.isInteger(minutes) || minutes <= 0) return "";
  if (minutes < 60) return `${minutes}m`;
  const hours = `${Math.floor(minutes / 60)}h`;
  return minutes % 60 ? `${hours} ${String(minutes % 60).padStart(2, "0")}m` : hours;
}

export const overEstimate = ({ estimate_min, spent_min }) => estimate_min > 0 && spent_min > estimate_min;
export const commentRequired = (before, after) => before !== after && needsReason(after);
export function commentError(text, before, after) {
  const comment = text.trim();
  if (!comment && commentRequired(before, after)) return `Add a comment to mark this ticket ${after}`;
  if (Array.from(comment).length > 4000) return "Keep the comment to 4000 characters or fewer";
  return null;
}

// New has one description field. For blocked/canceled the CLI also needs it as the reason.
function formComment(form) {
  const text = form.comment ? form.comment.value() : needsReason(form.status) ? form.detail.value() : "";
  const error = commentError(text, form.ticket?.status, form.status);
  return { comment: text.trim(), error: form.ticket || !error ? error
    : `Enter a reason in Detail (1–4000 characters) to create a ${form.status} ticket` };
}

export const ticketProgress = ({ status, assignee, dev, dev_round = 1, progress, progress_by, progress_dev, progress_round }) =>
  (status === "doing" || status === "blocked") && assignee === "dev" && dev && dev === progress_dev
    && (progress_by === "dev" || progress_by === "lead") && progress_round === dev_round
    && Number.isFinite(progress) ? progress : null;

export function sortTickets(items) {
  return [...items].sort((a, b) => Number(b.priority === "now") - Number(a.priority === "now")
    || LIST_ORDER[a.status] - LIST_ORDER[b.status]
    || b.created_at.localeCompare(a.created_at) || Number(b.id.slice(2)) - Number(a.id.slice(2)));
}

// Count chip changes from the default board, where only closed columns are hidden.
function filterCount({ columns, owners, onlyNow, hidePaused, hideWaiting }) {
  return STATUSES.filter((s) => closed(s) ? columns.includes(s) : !columns.includes(s)).length
    + OWNERS.length - owners.length + [onlyNow, hidePaused, hideWaiting].filter(Boolean).length;
}

export function ticketColumns(sorted, view) {
  const { columns, owners, onlyNow, hidePaused, hideWaiting } = view;
  const groups = new Map(STATUSES.filter((s) => columns.includes(s)).map((s) => [s, []]));
  for (const ticket of sorted) {
    if (!owners.includes(ticket.assignee) || (onlyNow && ticket.priority !== "now")
      || (hidePaused && ticket.paused_at) || (hideWaiting && ticket.waiting_on?.length)) continue;
    groups.get(ticket.status)?.push(ticket);
  }
  if (filterCount(view)) {
    for (const [status, tickets] of groups) if (!tickets.length) groups.delete(status);
  }
  return groups;
}

// Every change goes through director-ticket, which holds the project's ticket lock for the lead and the view
// alike. By absolute path through python3, so neither PATH nor a lost +x bit matters.
export const ticketCli = () => `${appHome()}/mods/director/bin/director-ticket`;
// The user's own actions, outside any checkout: only these are ever sent to the lead.
export const ticketQueue = () => `${appHome()}/data/director/ticket-queue.json`;

const changesTickets = ([command, action]) => !["board", "show", "report"].includes(command)
  && !(command === "decide" && action === "list");
let ticketWrites = 0;

export async function ticketCommand(args, run = exec) {
  let r;
  try { r = await run("python3", [ticketCli(), ...args], { timeout: 15000 }); }
  finally { if (changesTickets(args)) ticketWrites++; } // even a failed command may have written
  if (r?.code === 0) return r.stdout;
  const error = new Error((r?.stderr || r?.stdout || `director-ticket exited ${r?.code}`).replace(/director-ticket: /g, "").trim());
  error.code = r?.code;
  throw error;
}

// When the CLI's whole minutes in doing next change. Same intervals as spent_min in director-ticket.
function nextMinute(ticket, now) {
  const history = Array.isArray(ticket.history) ? ticket.history : [];
  let start = Date.parse(ticket.created_at), paused = false, spent = 0;
  let doing = (history.find(e => e?.field === "status") ?? { from: ticket.status }).from === "doing";
  for (const e of history) {
    if (!["status", "paused", "resumed"].includes(e?.field)) continue;
    const at = Date.parse(e.at);
    if (doing && !paused) spent += Math.max(0, at - start) || 0;
    if (e.field === "status") doing = e.to === "doing";
    else paused = e.field === "paused";
    start = at;
  }
  return doing && !paused && now >= start ? now + 60000 - (spent + now - start) % 60000 : Infinity;
}

// Until when a board read at this time stays right if its files do not change. 0 when that cannot be told.
function boardUntil(board, files, now) {
  try {
    // A file that was cut or half written does not parse.
    const [store] = files.map(text => text === null ? null : JSON.parse(text));
    // No ticket file yet is as stable as an unchanged one. With tickets on the board, it appeared since.
    if (!store) return board.tickets.length ? 0 : now + FULL_READ_MS;
    const deferred = board.tickets.some(t => t.decisions?.some(d => d.status === "deferred"));
    return Math.min(now + FULL_READ_MS, deferred ? new Date(now).setHours(24, 0, 0, 0) : Infinity,
      ...store.tickets.filter(t => t.status === "doing" && !t.paused_at).map(t => nextMinute(t, now)));
  } catch { return 0; }
}

// Every file the CLI's board command reads. null when one of them cannot be read.
async function boardFiles({ root, path }, queue) {
  try {
    const dir = queue ? queue.slice(0, queue.lastIndexOf("/")) : `${appHome()}/data/director`;
    const events = () => `${dir}/events/${createHash("sha256").update(root).digest("hex")}.json`;
    return await Promise.all([path, `${dir}/state.json`, ...(queue ? [queue, events()] : [])].map(file => readTextFile(file)));
  } catch { return null; }
}

/* The CLI's board JSON text, shared by every view that asks for the same root and options.
 * The CLI runs only if one of its files changed, a displayed time is due, 30 seconds passed, a command
 * of this process wrote since, or a file cannot be read. */
const boards = new Map(), boardReads = new Map();
export function readBoard(root, { queue, done }, view, cx) {
  const args = ["board", "--root", root, ...(queue ? ["--queue", queue] : []), ...(done == null ? [] : ["--done", String(done)])];
  const key = JSON.stringify(args), writes = ticketWrites, entry = boards.get(key) ?? {};
  boards.set(key, entry);
  // A read started before a write can miss it: whoever asks later gets another one.
  if (entry.writes !== writes) boardReads.delete(key);
  entry.writes = writes;
  return shareWork(boardReads, key, view, cx, async () => {
    const now = Date.now(), last = entry.last;
    // The CLI resolves the main checkout, so the first read has no files to compare yet.
    const files = entry.place && await boardFiles(entry.place, queue);
    if (files && last?.writes === writes && now >= last.at && now < last.until
        && files.every((text, i) => text === last.files[i])) return last.text;
    entry.last = null;
    const text = await ticketCommand(args);
    let board = null;
    try { board = JSON.parse(text); } catch {} // the caller reports it
    entry.place = board?.path && board.root ? { root: board.root, path: board.path } : null;
    // The files were read first: a change during the command is seen by the next call.
    if (files && entry.place && writes === ticketWrites)
      entry.last = { files, text, at: now, until: boardUntil(board, files, now), writes };
    return text;
  });
}

// The CLI arguments for the user's change. A pause is queued only once its interrupt is settled.
export function saveArgs(root, id, changes, queue) {
  const by = ["--root", root, "--by", "user", "--json"];
  if (id && changes.ifRevision) by.push("--if-revision", changes.ifRevision);
  if (id && changes.ifStatus) by.push("--if-status", changes.ifStatus);
  if (changes.kind) by.push(`--kind=${changes.kind}`);
  if (changes.estimate_min !== undefined) by.push("--estimate", String(changes.estimate_min ?? "none"));
  if (changes.depends_on !== undefined) by.push(`--depends-on=${changes.depends_on || "none"}`);
  if (changes.comment) by.push(`--comment=${changes.comment}`);
  if (changes.member !== undefined) by.push(`--member=${changes.member || "none"}`);
  if (!id) {
    // The form always supplies its selection. Callers omitting status inherit the CLI default.
    if (changes.status != null) by.push(`--status=${changes.status}`);
    return ["add", ...by, `--detail=${changes.detail ?? ""}`, "--assignee", changes.assignee, "--queue", queue, "--", changes.title];
  }
  const args = ["set", id, ...by];
  if (changes.ci) {
    args.push(`--ci-revision=${changes.ci.revision}`);
    if (changes.ci.pr) args.push(`--ci-pr=${changes.ci.pr}`);
  }
  for (const field of ["title", "detail", "status", "assignee"])
    if (changes[field] != null) args.push(`--${field}=${changes[field]}`);
  if (changes.priority === "now") args.push("--priority", "now");
  if (changes.paused != null) args.push("--paused", changes.paused ? "yes" : "no");
  if (changes.paused !== true) args.push("--queue", queue);
  return args;
}

// The terminal name alone is never proof of a dev's identity.
function projectSlug(d, root) {
  const labels = d.labels;
  return d.state === "live" && !d.machine && d.address && !d.address.includes("/")
    && labels?.["director.role"] === "dev" && labels["director.project"] && norm(labels["director.project"]) === norm(root)
    && labels["director.task"] && labels["director.slug"];
}

// Snapshot the address and launch at the click, before the asynchronous save.
export function devTerminal(dev, root, list = terminals(), instance) {
  if (!validDevSlug(dev)) return null;
  const match = TicketsPart.matchDev({ dev, dev_instance: instance }, TicketsPart.liveDevs(root, list));
  return match && match.name === devTerminalName(dev) ? match : null;
}

// After saving the pause, interrupt only the same terminal, still that ticket's dev, still working.
export async function interruptPaused(expected, dev, roots, { list = terminals, run = exec } = {}) {
  if (!dev || !expected) return "not-running";
  const all = list(), now = all.find((t) => t.address === expected.address);
  if (!now || now.state !== "live") return "not-running";
  const root = roots[0], match = devTerminal(dev, root, all, expected.instance);
  if (!match || match.address !== expected.address || match.slug !== expected.slug
    || match.instance !== expected.instance || match.created !== expected.created
    || roots.some(r => r && norm(r) !== norm(root))) return "unverified";
  if (termState(now) !== "working") return "not-working";
  const r = await run("hc", ["interrupt", now.address]).catch(() => null);
  return r?.code === 0 ? "interrupted" : "failed";
}

export async function saveTicket(root, id, changes, expected, deps = {}) {
  const run = deps.run || exec, queue = ticketQueue();
  const out = JSON.parse(await ticketCommand(saveArgs(root, id, changes, queue), run));
  // The edit (including any comment) is committed even if the interrupt or enqueue fails.
  deps.onSaved?.(out);
  if (changes.paused !== true || out?.notify?.kind !== "pause") return;
  const outcome = out.dev_instance && expected && out.dev_instance !== expected.instance ? "unverified"
    : await interruptPaused(expected, out.dev, [root, out.root], { list: deps.list || terminals, run });
  try {
    await ticketCommand(["enqueue", id, "--root", root, "--kind", "pause", "--revision", String(out.notify.revision),
      "--outcome", outcome, "--queue", queue, ...(changes.comment ? [`--comment=${changes.comment}`] : [])], run);
  } catch (e) {
    if (e.code !== 4) throw new Error(`${id} paused, but the lead could not be told: ${message(e)}`);
  }
  if (outcome === "failed") throw new Error(`${id} paused, but its dev could not be interrupted: it may still be working`);
  if (outcome === "unverified") throw new Error(`${id} paused; its dev's terminal changed, so nothing was interrupted`);
}

function decisionDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  const label = `${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[month - 1]} ${day}`;
  return year === new Date().getFullYear() ? label : `${label}, ${year}`;
}

const day = d => `${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[d.getMonth()]} ${d.getDate()}`;
function age(iso, relative = false) {
  if (!iso) return "";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const minutes = Math.floor((Date.now() - d.getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h ago`;
  if (relative) return `${Math.floor(minutes / 1440)} d ago`;
  return day(d);
}

function watchLabel(watch) {
  if (watch.error) return "Event queue unavailable";
  const pending = `${watch.pending} pending event${watch.pending === 1 ? "" : "s"}`;
  const last = watch.last_woken ? " · lead woken " + age(watch.last_woken * 1000, true) : "";
  return (watch.enabled ? "" : "Wake off · ") + pending + last;
}

const statusColor = (t, status) => status === "todo" ? t.text : statusPillColor(t, status);
const pill = (text, color, icon) => div().flex_none().text_size(10.5).text_color(color)
  .px(5).rounded(5).border_1().border_color(color)
  .when(Boolean(icon), el => el.flex().items_center().gap(4).child(icon)).child(text);
const nowBadge = (t) => div().flex_none().px(5).rounded(5).text_size(10.5)
  .font_semibold().bg(t.primary).text_color(t.ink).child("NOW");
const disabledButton = (t, id, label, tip) => h_flex().id(id).h(buttonSize.small).px(buttonSize.smallPadding).flex_none().items_center().rounded(5)
  .border_1().border_color(t.border).text_size(11).text_color(t.dim).opacity(0.6).tooltip(tip).child(label);

// A later comment can follow the reason. Fall back to it until the full ticket is read.
const reasonText = (ticket, view) => view.reasons.get(ticket.id)?.text || ticket.comments?.at(-1)?.text;

function commentPreview(t, ticket, el, view) {
  const comments = ticket.comments;
  if (!needsReason(ticket.status) || !comments?.length) return el;
  const text = reasonText(ticket, view);
  const line = text.split(/[\r\n]/, 1)[0];
  const color = ticket.status === "blocked" ? t.attention : t.muted;
  return el.child(h_flex().min_w(0).gap(4).items_center().text_color(color)
    .tooltip(text).child("◇").child(div().min_w(0).truncate().text_size(13).text_color(color).child(line)));
}

function ticketDev(t, ticket, live, view) {
  const slug = ticket?.dev;
  const terminal = TicketsPart.matchDev(ticket, live);
  const number = TicketsPart.devNumber(terminal?.number) ?? TicketsPart.devNumber(ticket?.dev_number);
  const label = number ? `Dev #${number}` : null;
  const starting = slug && !terminal && view.starting(ticket);
  const state = terminal ? terminal.state || "unknown" : starting ? "starting" : "stopped";
  const displayLabel = !terminal && label ? `Last ${label}` : label;
  const working = state === "working", task = terminal?.task;
  const last = slug ? `${label || "Dev"} · ${slug} · ${state}` + (task && task !== slug ? `\n${task}` : "")
    : ticket?.status === "review" && ticket.assignee === "dev" ? `${label || "Dev"} · stopped` : label;
  const member = teammate(view.teamRoot, terminal ? terminal.member : ticket?.assignee === "dev" && ticket.member);
  const activity = ticket?.activity;
  let lead, stale, minutes;
  if (!working && activity?.by === "lead" && ["preparing", "reviewing", "integrating", "fixing"].includes(activity.phase)) {
    const at = Date.parse(activity.at);
    minutes = Math.floor((Date.now() - at) / 60000);
    if (minutes >= 0) {
      stale = minutes >= 30;
      lead = `Lead · ${activity.phase}${stale ? "?" : ""}`;
      // Activity does not change updated_at. Redraw at expiry and as the tooltip ages.
      view.nextDevDeadline = Math.min(view.nextDevDeadline, at + (stale ? minutes + 1 : 30) * 60000);
    }
  }
  const owner = OWNERS.find(([key]) => key === ticket?.assignee)?.[1];
  const now = working ? label || "Dev" : lead && !stale ? lead : "unknown";
  const tip = [`Owner: ${owner}`, member && `Teammate: ${[member.name, member.role].filter(Boolean).join(" · ")}`, `Now: ${now}`, stale && `${lead} · set ${minutes} min ago`,
    last && (terminal || !label ? `Last dev: ${last}` : `last: ${last}`),
    terminal && `Engine: ${isAcp(terminal.engine) ? acpName(terminal.engine) : agentIdentity(t, terminal.engine).name}`].filter(Boolean).join("\n");
  const mismatch = working && ticket.assignee !== "dev";
  const held = working && Boolean(ticket.paused_at || ticket.waiting_on?.length || ticket.status === "blocked");
  return { terminal, member, number, label, displayLabel, tip, owner, working, lead, stale, mismatch, held,
    dim: terminal ? state === "unknown" : Boolean(slug || label || ticket?.status === "review") };
}

function workWarnings(t, dev) {
  const warnings = [];
  if (dev.mismatch) warnings.push(pill(`Dev working on a ${dev.owner} ticket`, t.ansi3).tooltip(dev.tip));
  if (dev.held) warnings.push(pill("still working", t.ansi3)
    .tooltip("The dev is still working. The interrupt may have failed."));
  return warnings;
}

function progressTip(ticket, dev) {
  const when = age(ticket.progress_at, true);
  const reporter = ticket.progress_by === "lead" ? "Lead" : dev.label || "the dev";
  return `Reported by ${reporter}` + (when ? ` ${when}` : "");
}

const commentBadge = (t, count) => pill(`💬 ${count}`, t.dim).tooltip(count === 1 ? "1 comment" : `${count} comments`);
const linkedTickets = (d, byId) => d.linked_tickets.map(id => {
  const linked = byId.get(id);
  return linked ? `${id} ${linked.title} (${STATUS_LABEL[linked.status]})` : id;
}).join("  ·  ");
const leadDecision = d => d.status === "decided_by_lead" || d.status === "reverted";
const unreviewed = d => d.status === "decided_by_lead" && !d.acknowledged_at;

function flaggedBadge(t, ticket) {
  const flags = ticket.comments?.filter(c => c?.by === "lead" && typeof c.text === "string" && c.text.startsWith("Flagged:"));
  return flags?.length ? pill("Flagged", t.ansi3).tooltip(flags.map(c => c.text).join("\n")) : null;
}

function estimateLabel(t, estimate) {
  return h_flex().flex_none().items_center().gap(4).text_color(t.secondary)
    .child(directorIcon(t, "clock", t.secondary, 16))
    .child(div().text_size(13).child(`Est. ${estimate}`));
}

function ticketFooter(t, ticket, el, dev) {
  const estimate = formatMinutes(ticket.estimate_min), spent = formatMinutes(ticket.spent_min);
  const progress = ticketProgress(ticket), count = ticket.comments?.length || 0;
  const line = h_flex().items_center().gap(8).text_size(12).flex_wrap()
    .when(progress == null, row => row.child(ticketOwner(t, ticket.assignee, dev, true)))
    .when(Boolean(estimate), row => row.child(estimateLabel(t, estimate)))
    .when(Boolean(spent), row => row.child(data(t, spent, 12).text_color(overEstimate(ticket) ? t.attention : t.muted)
      .tooltip("Time in doing (excluding pauses)")))
    .child(div().flex_1())
    .when(count > 0, row => row.child(commentBadge(t, count)));
  if (progress != null) {
    const tip = progressTip(ticket, dev);
    if (estimate || spent || count) el.child(line);
    return el.child(h_flex().items_center().gap(4).flex_wrap()
      .child(ticketOwner(t, ticket.assignee, dev, true)).child(div().flex_1())
      .child(data(t, progress + "%").flex_none().text_color(t.doing).tooltip(tip)))
      .child(progressBar(t, progress, t.doing).tooltip(tip));
  }
  return el.child(line);
}

function ownerLabel(t, assignee, label) {
  const icon = assignee === "user" ? div().size(8).rounded_full().flex_none().bg(t.working)
    : paneIcon(t, assignee === "lead" ? "lead" : "team");
  return label ? h_flex().flex_none().items_center().gap(4).child(icon).child(label) : icon;
}

function ticketIdentity(t, dev) {
  const engine = dev.terminal?.engine, { member } = dev;
  if (member && !(dev.number && dev.terminal && !dev.dim)) return h_flex().min_w(0).items_center().gap(4).child(avatar(t, member, 20))
    .child(div().min_w(0).truncate().text_color(dev.dim && dev.displayLabel ? t.dim : t.text)
      .child([member.name, dev.displayLabel].filter(Boolean).join(" · ")));
  if (!dev.number && !engine) return ownerLabel(t, "dev", "Dev");
  if (dev.number && dev.terminal && !dev.dim) return agentTile(t, dev.number, 20, { engine, member }).gap(4);
  return h_flex().items_center().gap(4).child(engineIcon(t, engine))
    .child(div().text_color(dev.dim ? t.dim : t.text).child(dev.displayLabel || "Dev"));
}

function ticketOwner(t, assignee, dev, showName = false, editor = false) {
  const { terminal, label, tip, owner, working, lead, stale } = dev;
  const row = h_flex().min_w(0).items_center().flex_wrap().gap(4).text_size(12).text_color(t.secondary).tooltip(tip);
  if (!editor && !(working && assignee === "dev")) {
    if (assignee === "dev" && (label || terminal || dev.member)) row.child(ticketIdentity(t, dev));
    else row.child(ownerLabel(t, assignee, showName || dev.mismatch ? owner : null));
  }
  if (working) row.child(div().size(8).rounded_full().flex_none().bg(t.working)
    .when(!t.reducedMotion, el => el.loop("opacity", { from: 0.4, to: 1, period: 1200 })))
    .child(ticketIdentity(t, dev));
  else if (lead) {
    const color = stale ? t.dim : t.ansi5;
    const icon = editor || assignee !== "lead" ? directorIcon(t, "lead", color, 12) : null;
    row.child(pill(lead, color, icon));
  }
  return row;
}

// A pending notification the user did not make in this Herdr (it came with the project files): never sent.
export const notSent = (ticket) => Boolean(ticket.notify_lead) && ticket.notify_queued === false;

const pendingClose = (ticket) => !notSent(ticket) && (ticket.status === "done" && ticket.notify_lead === "close"
  || ticket.status === "canceled" && ticket.notify_lead === "cancel");

export function listTickets(items, showDone) {
  // Keep a newly closed ticket visible until the lead picks up its wrap-up.
  return showDone ? items : items.filter((item) => !closed(item.status) || pendingClose(item));
}

const expectsDev = ticket => ticket.status === "doing" && ticket.assignee === "dev" && !ticket.paused_at && ticket.dev;

function queuedRequest(ticket) {
  if (closed(ticket.status)) return pendingClose(ticket) ? "Waiting for the lead to wrap it up" : null;
  return !ticket.paused_at && ticket.notify_queued && ["new", "now", "reopen", "implement"].includes(ticket.notify_lead)
    ? "Waiting for the lead to pick it up" : null;
}

const investigationReview = ticket => ticket?.kind === "investigation" && ticket.status === "review";

// Compare the values as displayed, so optional defaults do not count as edits.
function editorFields(ticket) {
  return {
    title: ticket.title, detail: ticket.detail ?? "", estimate: String(ticket.estimate_min ?? ""),
    dependsOn: ticket.depends_on?.join(", ") ?? "", kind: ticket.kind ?? "change",
    status: ticket.status, assignee: ticket.assignee, member: ticket.member ?? "",
    revision: ticket.ci?.revision ?? "", pr: ticket.ci?.pr ?? "",
  };
}

const fieldName = { estimate: "estimate_min", dependsOn: "depends_on", revision: "ci.revision", pr: "ci.pr" };
const fieldLabel = field => ({ estimate_min: "estimate", depends_on: "dependencies",
  "ci.revision": "CI revision", "ci.pr": "CI pull request", member: "teammate" })[field] || field;
const draftValue = (form, key) => typeof form[key] === "string" ? form[key] : form[key].value();
// A new ticket has no CI fields or comment.
const formDirty = form => Boolean(form.action || form.comment?.value())
  || Object.entries(form.ticket ? editorFields(form.ticket) : form.blank)
    .some(([key, value]) => form[key] != null && draftValue(form, key) !== value);
const formState = form => JSON.stringify([form.action, form.comment?.value(),
  ...Object.keys(form.blank).map(key => form[key] != null && draftValue(form, key))]);
const decisionState = draft => JSON.stringify([draft.selected, Boolean(draft.external), draft.wait, draft.recommended,
  draft.fields.map(field => field.value())]);
const alreadyLeft = (id, status) => new Error(`${id} already left the ${status}. Nothing was changed.`);
const discardHint = "Discard changes? Press Esc again to discard them.";

function mergeForm(form, current) {
  const previous = form.ticket, before = editorFields(previous), after = editorFields(current);
  if (previous.updated_at !== current.updated_at) form.history = null;
  const rebound = previous.dev !== current.dev || previous.dev_instance !== current.dev_instance;
  if (rebound || previous.status !== current.status) form.confirmClose = false;
  // A staged Pause must never turn into Resume or follow a replacement dev.
  if (form.action && (rebound || previous.status !== current.status || previous.paused_at !== current.paused_at
      || (form.action === "force" && (previous.priority === "now") !== (current.priority === "now")))) {
    form.action = null;
    form.actionNotice = "Ticket changed. Check the on-save action again.";
  }
  for (const [key, value] of Object.entries(after)) {
    const local = draftValue(form, key);
    if (local === value) form.conflicts.delete(key);
    else if (before[key] !== value) {
      if (local === before[key]) {
        if (typeof form[key] === "string") form[key] = value;
        else form[key].set_value(value);
        if (key === "status") form.index = STATUSES.indexOf(value);
        form.conflicts.delete(key);
      } else {
        form.conflicts.set(key, null);
        form.overwrite = null;
      }
    }
  }
  if (!previous.ci && current.ci) form.ciOpen = true;
  form.ticket = current;
}

function conflictAuthors(form, current) {
  if (!form.conflicts.size) return;
  const history = Array.isArray(current.history) ? [...current.history].reverse() : [];
  for (const key of form.conflicts.keys()) {
    const entry = history.find(e => e?.field === (fieldName[key] || key));
    // Lead title and detail edits are not logged. Never credit an older user edit.
    const by = entry && JSON.stringify(entry.to) === JSON.stringify(current[entry.field]) ? entry.by : null;
    form.conflicts.set(key, OWNERS.find(([k]) => k === by)?.[1] || "someone else");
  }
}

function activeConflicts(form) {
  if (!form.conflicts.size) return [];
  const fields = editorFields(form.ticket);
  return [...form.conflicts.keys()].filter(key => draftValue(form, key) !== fields[key]);
}

// Both a poll and a failed conditional write can uncover conflicting edits.
function overwriteKey(form) {
  const keys = activeConflicts(form);
  return keys.length ? JSON.stringify(keys.map(key => [key, draftValue(form, key)])) : null;
}

// Same look as FilesPart.seg, with the keyboard support of the shared buttons. view owns the focus handles.
const segment = view => (t, id, label, on, tip, action) =>
  smallButton(t, view, id, label, (_, cx) => action(cx), "ghost").font_normal()
    .border_color(on ? t.accent : t.border).text_color(on ? t.foreground : t.dim)
    .when(Boolean(tip), el => el.tooltip(tip));
const reportControls = id => ["report", "implement", "confirm-implement", "cancel-implement"]
  .map(name => `director-tickets-${id}-${name}`);

// flex_wrap moves whole items. Bound the text too, including the node inside a segment,
// so GPUI can wrap even a single long path and grow the button to fit all lines.
const decisionText = () => div().min_w(0).max_w("100%").whitespace_normal();
const decisionSegment = seg => (t, id, label, on, tip, action) =>
  seg(t, id, decisionText().child(label), on, tip, action).min_w(0).max_w("100%").h_auto().min_h(buttonSize.small);

export class TicketsPart {
  // What waits for the user. The lead's own choices never count: they can be read any time.
  static decisionCount(decisions) {
    return decisions.filter(d => d.status === "open").length;
  }

  // The same rule wherever this tab shows: highlighted only when a question waits for the user, plain otherwise.
  // count is null until the first read and "!" when tickets cannot be read.
  static decisionTab(t, view, id, count, { active = false, click, compact } = {}) {
    const waiting = count > 0;
    const tip = count === "!" ? "Cannot read tickets. Open Director Board"
      : waiting ? count === 1 ? "1 decision needs you" : `${count} decisions need you`
      : count === 0 ? "Decisions · Nothing needs you" : "Decisions";
    return navTab(t, view, id, "Decisions", active, click, count === "!" ? "!" : null,
      { icon: directorIcon(t, "choice", waiting ? t.action : active ? t.text : t.secondary), compact, waiting })
      .tooltip(tip).accessibility_label(tip.startsWith("Decisions") ? tip : "Decisions · " + tip);
  }

  static ciBadge(t, ticket, location) {
    const ci = ticket.ci, failed = ci.state === "failed", passed = ci.state === "passed";
    const label = failed ? "CI failed" : passed ? "CI passed" : ci.state === "pending" ? "CI pending" : "CI not followed";
    const checks = Array.isArray(ci.failures) ? ci.failures : [];
    const link = failed ? checks[0]?.link : ci.pr;
    const sha = typeof ci.revision === "string" ? ci.revision.slice(0, 7) : "";
    const checked = age(ci.checked_at, true), started = age(ci.started_at, true);
    const reason = failed ? "The lead needs to verify the failing checks."
      : passed ? "The lead still needs to confirm the result and close the ticket."
      : ci.state === "pending" ? "Waiting for GitHub checks to finish."
      : "The lead needs to verify CI manually.";
    const tip = [checked ? `Checked ${sha} · ${checked}` : `Target ${sha} · not checked yet${started ? " · added " + started : ""}`,
      (ticket.status === "review" || location === "dev") && `In review · ${reason}`, ci.pr,
      ...checks.map(r => [r?.name, r?.link].join(" · ")),
      label === "CI not followed" && "Check Settings → Tech lead → Follow GitHub CI, GitHub remote and gh sign-in."];
    const stateColor = failed ? t.danger : passed ? t.working : ci.state === "pending" ? t.attention : t.muted;
    const mark = failed ? "!" : passed ? "✓" : ci.state === "pending" ? "◷" : "○";
    const indicator = h_flex().flex_none().items_center().gap(4).rounded(radius.action).px(6).py(2)
      .bg(stateColor + "18").text_size(11).text_color(stateColor).child(mark).child(div().text_color(stateColor).child(label))
      .id(`director-tickets-${ticket.id}-ci-${location}`).tooltip(tip.filter(Boolean).join("\n"));
    return TicketsPart.ciLink(t, indicator, link);
  }

  static ciLink(t, el, link) {
    // Ticket contents can arrive with a checkout. Only open GitHub links, on explicit click.
    if (typeof link === "string" && /^https:\/\/github\.com\/[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_./?=&:#-]+$/.test(link))
      el.cursor_pointer().hover(s => s.bg(t.hover)).on_click((_e, cx) => {
        cx.stop_propagation();
        cx.spawn(() => exec("python3", ["-I", "-m", "webbrowser", "-t", link], { timeout: 5000 }));
      });
    return el;
  }

  // A report survives worktree cleanup and remains reviewable while its dev waits for another brief.
  static addInvestigations(cards, tickets) {
    const reports = tickets.filter(item => investigationReview(item) && /^T-\d+$/.test(item.id));
    if (!reports.length) return;
    const ids = new Set(reports.map(item => item.id));
    cards.reviews = cards.reviews.filter(item => !ids.has(item.id)).concat(reports);
  }

  static reportActions(t, host, root, ticket, onDone, disabled = "", view = host) {
    const id = ticket.id, key = JSON.stringify([root, id, ticket.dev, ticket.updated_at]);
    const action = host.reportAction?.key === key ? host.reportAction : {};
    const row = h_flex().flex_none().items_center().flex_wrap().gap(4).text_size(11);
    const button = (name, label, click, primary = false) => smallButton(t, view, `director-tickets-${id}-${name}`, label,
      (_, cx) => { cx.stop_propagation(); click(cx); }, "ghost").rounded(5).font_normal().text_size(11)
      .border_color(primary ? t.accent : t.border).text_color(primary ? t.accent : t.foreground);
    const request = (cmd, cx) => {
      if (host.reportAction?.busy) return;
      const state = host.reportAction = { key, busy: true };
      cx.notify();
      cx.spawn(async cx => {
        try {
          if (cmd === "confirm") {
            await ticketCommand(["implement", id, "--root", root, "--confirm", action.token, "--queue", ticketQueue()]);
            state.sent = true;
            onDone(cx);
          } else {
            const result = JSON.parse(await ticketCommand(["report", id, "--root", root]));
            if (cmd === "open") openEditor(result.report, { root: result.root, folder: root, space: props()?.space });
            else state.token = result.token;
          }
        } catch (e) { state.error = message(e); }
        finally { state.busy = false; cx.notify(); }
      });
    };
    if (action.busy || action.sent) return row.child(action.busy ? "Checking…" : "Implementation requested");
    const reason = disabled || (ticket.paused_at ? "Resume this ticket first"
      : ticket.waiting_on?.length ? "Waiting for dependencies" : "");
    if (action.token && !reason) return row
      .child(div().text_color(t.ansi3).child(`Implement ${id} as a change?`))
      .child(button("confirm-implement", "Confirm", cx => request("confirm", cx), true))
      .child(button("cancel-implement", "Cancel", cx => { host.reportAction = null; cx.notify(); }));
    return row.child(button("report", "Open report", cx => request("open", cx)))
      .child(reason ? disabledButton(t, `director-tickets-${id}-implement`, "Implement", reason)
        : button("implement", "Implement", cx => request("prepare", cx), true))
      .when(Boolean(action.error), el => el.child(div().text_color(t.ansi1).child(action.error)));
  }

  static liveDevs(root, devs, statusOf = () => null) {
    const live = new Map();
    for (const d of devs) {
      const slug = projectSlug(d, root);
      if (!slug) continue;
      const engine = devEngine(d, statusOf(d)), state = termState(d);
      // Don't pick an arbitrary address if more than one live terminal claims the same slug.
      live.set(slug, live.has(slug) ? null : {
        slug, address: d.address, name: d.name, created: d.created_ms, instance: d.labels["director.instance"],
        state, engine, task: d.labels["director.task"],
        number: TicketsPart.devNumber(d.labels["director.number"]), member: d.labels["director.member"],
      });
    }
    return live;
  }

  static matchDev(ticket, live) {
    if (closed(ticket?.status)) return null;
    const dev = ticket?.dev && live?.get(ticket.dev);
    return dev && (!ticket.dev_instance || ticket.dev_instance === dev.instance) ? dev : null;
  }

  static devSig(devs) {
    return JSON.stringify(devs.map(d => [d.address, d.name, d.created_ms, termState(d),
      d.cwd || d.foreground?.cwd, d.labels?.["director.project"], d.labels?.["director.slug"],
      d.labels?.["director.instance"], d.labels?.["director.engine"], d.labels?.["director.number"], d.labels?.["director.task"], d.labels?.["director.member"]]));
  }

  // Terminal labels are strings, ticket numbers are integers.
  static devNumber(value) {
    if (typeof value === "string" && /^[1-9]\d*$/.test(value)) value = Number(value);
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  // owner: the Herdr view this part is drawn in.
  constructor(root, { layout = "panel", owner } = {}) {
    this.root = this.teamRoot = root;
    this.owner = owner;
    this.layout = layout;
    this.path = `${root}/.director/tickets.json`;
    this.viewKey = `director.tickets.view.${root}`;
    this.view = loadView(this.viewKey);
    this.collapsed = new Set();
    this.openChoices = new Set(); // lead choices whose details are shown
    this.bindings = new Map();
    this.heights = new Map();
    this.reasons = new Map();
    this.reasonRetryAt = 0;
  }

  binding(ticket) {
    let binding = this.bindings.get(ticket.id);
    if (!binding || binding.dev !== ticket.dev || binding.instance !== ticket.dev_instance) {
      binding = { dev: ticket.dev, instance: ticket.dev_instance };
      this.bindings.set(ticket.id, binding);
    }
    return binding;
  }

  starting(ticket) {
    if (!expectsDev(ticket)) return false;
    const binding = this.binding(ticket);
    if (binding.seen) return false;
    const at = Date.parse(binding.at ?? ticket.created_at), now = Date.now();
    if (!(at <= now && now < at + DEV_START_MS)) return false;
    this.nextDevDeadline = Math.min(this.nextDevDeadline, at + DEV_START_MS);
    return true;
  }

  async readBindings(items) {
    const live = TicketsPart.liveDevs(this.root, terminals());
    const open = new Set(items.filter(t => t.dev && !closed(t.status)).map(t => t.id));
    for (const id of this.bindings.keys()) if (!open.has(id)) this.bindings.delete(id);
    for (const ticket of items) {
      if (!open.has(ticket.id)) continue;
      const binding = this.binding(ticket);
      if (TicketsPart.matchDev(ticket, live)) binding.seen = true;
      if (!expectsDev(ticket) || binding.seen || binding.at) continue;
      // Board omits history. Only a recent change could include a new binding.
      // Read that ticket once per binding, never time startup from the edit.
      if (ticket.created_at === ticket.updated_at || Date.parse(ticket.updated_at) <= Date.now() - DEV_START_MS) {
        binding.at = ticket.created_at;
        continue;
      }
      const full = await this.readTicket(ticket.id).catch(() => null);
      if (full?.dev !== ticket.dev || full.dev_instance !== ticket.dev_instance || !Array.isArray(full.history)) continue;
      const change = [...full.history].reverse().find(e => e?.field === "dev");
      binding.at = change?.to === ticket.dev ? change.at : ticket.created_at;
    }
  }

  // Never edit from a snapshot that can no longer be read. An open draft waits for the next good read.
  get locked() {
    return this.error ? "Wait until tickets can be read again"
      : this.form || this.prompt || this.saving ? "Finish editing the current ticket first" : null;
  }

  setView(changes, cx) {
    if (changes.boardView && changes.boardView !== "decisions" && this.decisionDraft) {
      if (this.decisionModal || this.saving) return;
      this.closeDecision();
      this.saveError = null;
    }
    this.menuId = this.move = this.drag = this.landing = null;
    // A page without tickets hides a move and its typed comment. It does not end them.
    if (![this.view.boardView, changes.boardView].some(page => page && !["board", "list", "decisions"].includes(page))) this.closePrompt();
    this.collapsed.clear();
    // Files and Board can be open at once. Preserve the other view's latest preferences, but only a click changes a Board's page.
    this.view = ticketView({ ...loadView(this.viewKey), ...(this.layout === "board" ? { boardView: this.view.boardView } : {}),
      ticketsView: this.view.ticketsView, ...changes });
    localStorage.setItem(this.viewKey, JSON.stringify(this.view));
    cx.notify();
  }

  // From another page back to the Board or the List, whichever was used last.
  showTickets(cx) {
    this.setView({ boardView: this.view.ticketsView }, cx);
  }

  // Reuse keyboard focus across polls. Only the cards and decisions in the
  // bounded board snapshot can own dynamic controls.
  syncControls(cx) {
    if (!this.scroll) return;
    const ids = new Set(this.items.flatMap(item => [...["more", "edit"].map(name => `director-tickets-${item.id}-${name}`),
      ...(item.status === "backlog" ? [`director-tickets-${item.id}-todo`] : []),
      ...(investigationReview(item) ? reportControls(item.id) : [])]));
    for (const d of this.decisions) {
      const actions = leadDecision(d) ? ["ack", "revert", "confirm", "details"] : ["make", "open", "text", "later", "drop", "confirm", "defer"];
      for (const name of actions) ids.add(`director-tickets-${d.id}-${name}`);
    }
    for (const key of this.dynamicIds || []) {
      if (ids.has(key)) continue;
      this.directorFocus.get(key).release();
      this.directorFocus.delete(key);
    }
    for (const key of ids) if (!this.directorFocus.has(key)) this.directorFocus.set(key, cx.focus_handle());
    this.dynamicIds = ids;
  }

  close() {
    this.drag = this.landing = null;
    this.closeForm();
    this.closePrompt();
    this.closeDecision();
    if (this.directorFocus) releaseControls(this);
    for (const handle of this.scroll?.values() || []) handle.release();
    this.scroll = this.dynamicIds = null;
  }

  poll(cx) {
    if (this.layout === "board" && !this.scroll) {
      this.scroll = new Map([...STATUSES, "horizontal", "stack", "list"].map(key => [key, ScrollHandle.new()]));
      initControls(this, cx, ["view-board", "view-list", "new", "ack-all", "done", "filters",
        "menu-edit", "menu-comment", "menu-move", "menu-decision", "drag", "move-cancel", "move-save", "add-backlog", "add-todo", "new-decision", "all-decisions", "width-auto", "width-default",
        "dismiss-notice", "dismiss-error", "now", "paused", "waiting",
        ...STATUSES.flatMap(s => ["columns-" + s, "section-" + s, "menu-to-" + s]), ...OWNERS.map(([key]) => "owners-" + key)].map(key => "director-tickets-" + key));
    }
    const now = Date.now();
    if (this.layout === "board" && this.watch && this.watchText !== watchLabel(this.watch)) {
      this.watchText = watchLabel(this.watch);
      cx.notify();
    }
    // Files polls every 500 ms, but an unchanged board and dev list don't trigger a render.
    if (now >= this.nextDevDeadline) {
      this.nextDevDeadline = Infinity;
      cx.notify();
    }
    if (!this.reading && !this.saving && (this.lastAt == null || now - this.lastAt >= POLL_MS)) this.refresh(cx);
    else if (!this.saving && !this.reading && !this.loadingReason && now >= this.reasonRetryAt && this.layout === "board"
      && this.view.boardView === "board" && this.view.columns.includes("blocked")
      && (this.wide || !this.collapsed.has("blocked"))) {
      // Resolve at most one ambiguous reason per tick, independent of layout callbacks.
      const ticket = this.open?.find(item => item.status === "blocked" && item.comments?.length > 1
        && !this.reasons.has(item.id) && this.view.owners.includes(item.assignee)
        && (!this.view.onlyNow || item.priority === "now") && !(this.view.hideWaiting && item.waiting_on?.length));
      if (ticket) this.readReason(ticket, cx);
    }
  }

  refresh(cx) {
    if (this.reading || this.saving) { this.lastAt = null; return; }
    this.reading = true; this.lastAt = Date.now();
    cx.spawn(async (cx) => {
      try {
        // Through the CLI: the whole store is read there, the view gets a bounded board.
        const text = await readBoard(this.root, { queue: ticketQueue() }, this.owner, cx);
        if (this.lastAt == null || this.saving) return; // a save started while this read was in flight
        if (text !== this.text || this.error || this.savedMove) {
          const board = JSON.parse(text), items = board?.tickets;
          if (!Array.isArray(items) || items.some((t) => !/^T-\d+$/.test(t?.id) || typeof t.title !== "string"
            || typeof t.created_at !== "string" || !STATUSES.includes(t.status) || !OWNERS.some(([k]) => k === t.assignee)))
            throw new Error("invalid ticket list");
          await this.readBindings(items);
          if (this.lastAt == null || this.saving) return;
          if (board.path) this.path = board.path;
          if (board.root) this.teamRoot = board.root;
          this.watch = board.watch;
          this.omitted = board.omitted_done || 0;
          const sorted = sortTickets(items);
          const before = this.savedMove && this.wide && this.items && (this.landing || this.cardPosition(this.savedMove.id));
          this.items = sorted;
          if (this.savedMove) this.animateMove(before, cx);
          this.decisions = items.flatMap(t => t.decisions || []);
          this.syncControls(cx);
          this.pendingByTicket = new Map();
          for (const d of this.decisions) {
            if (d.status !== "open" && d.status !== "deferred") continue;
            for (const id of d.linked_tickets) {
              if (this.pendingByTicket.get(id)?.status !== "open") this.pendingByTicket.set(id, d);
            }
          }
          this.byId = new Map(Object.entries(board.omitted_dependencies ?? {}));
          for (const ticket of items) this.byId.set(ticket.id, ticket);
          for (const [id, reason] of this.reasons) {
            const ticket = this.byId.get(id);
            if (ticket?.status !== "blocked" || reason.updated !== ticket.updated_at) this.reasons.delete(id);
          }
          for (const id of this.heights.keys()) if (!this.byId.has(id)) this.heights.delete(id);
          this.open = this.items.filter((item) => !closed(item.status));
          this.text = text; this.error = null;
          this.followDrag(cx);
          const created = this.byId.get(this.created);
          if (created) {
            this.created = null;
            if (!this.shows(created)) this.closeNotice = `${created.id} created. The current filters hide it.`;
          }
          const form = this.form;
          if (form?.ticket) {
            const current = this.byId.get(form.ticket.id);
            if (current?.id) mergeForm(form, current);
            // Board omits history and older closed tickets. Read only the open edit when needed.
            if (!current?.id || [...form.conflicts.values()].includes(null)) {
              const full = await this.readTicket(form.ticket.id);
              if (this.form !== form || this.saving || this.lastAt == null) return;
              mergeForm(form, full);
              conflictAuthors(form, full);
            }
          }
          cx.notify();
        }
        this.land(cx);
        // Names and pictures on cards. One small file, no process.
        const team = await readTeam(this.teamRoot);
        if (team !== this.team) { this.team = team; cx.notify(); }
        const at = new Date(Date.now());
        this.synced = `${day(at)}, ${at.toTimeString().slice(0, 5)}`;
      } catch (e) {
        const error = `Cannot read tickets.json: ${message(e)}` + (this.synced ? " · Last sync " + this.synced : "");
        if (this.error !== error) { this.error = error; cx.notify(); }
        this.land(cx);
      } finally {
        this.reading = false;
      }
    });
  }

  shows(ticket) {
    return this.layout === "board" ? Boolean(ticketColumns([ticket], this.view).get(ticket.status)?.length)
      : listTickets([ticket], this.view.showDone).length > 0;
  }

  async readTicket(id) {
    const ticket = JSON.parse(await ticketCommand(["show", id, "--root", this.root, "--json", "--with-revision"]));
    if (ticket?.id !== id || !STATUSES.includes(ticket.status) || !OWNERS.some(([k]) => k === ticket.assignee)
      || typeof ticket.title !== "string" || typeof ticket.revision !== "string" || !ticket.revision)
      throw new Error(`Cannot verify ${id}. Try again.`);
    return ticket;
  }

  startForm(ticket, cx, status = "backlog") {
    if (this.locked) return;
    this.menuId = this.drag = null;
    this.saveError = null;
    const form = this.form = {
      blank: editorFields({ title: "", assignee: "dev", status }),
      kind: ticket?.kind ?? "change", ticket, assignee: ticket?.assignee ?? "dev", member: ticket?.member ?? "", conflicts: new Map(),
      status: ticket?.status ?? status, focus: cx.focus_handle(),
      trigger: cx.focus_handle(), menu: cx.focus_handle(), statusScroll: ScrollHandle.new(), thread: ticket ? ScrollHandle.new() : null,
      title: InputState.new({ placeholder: "Title (required)", value: ticket?.title ?? "" }),
      detail: TextareaState.new({ placeholder: "Detail", value: ticket?.detail ?? "", rows: 3 }),
      estimate: InputState.new({ placeholder: "Optional", value: String(ticket?.estimate_min ?? "") }),
      dependsOn: InputState.new({ placeholder: "e.g. T-4, T-7", value: ticket?.depends_on?.join(", ") ?? "" }),
      ciOpen: Boolean(ticket?.ci),
      revision: ticket ? InputState.new({ placeholder: "Full pushed commit SHA", value: ticket.ci?.revision ?? "" }) : null,
      pr: ticket ? InputState.new({ placeholder: "GitHub PR URL (optional)", value: ticket.ci?.pr ?? "" }) : null,
      comment: ticket ? TextareaState.new({ placeholder: "Comment", value: "", rows: 2 }) : null,
    };
    initControls(form, cx, ["director-tickets-cancel", "director-tickets-save", "director-tickets-confirm", "director-tickets-keep", "director-tickets-history",
      ...["kind-change", "kind-investigation", "ci-toggle", "post", ...OWNERS.map(([key]) => "form-" + key),
        `${ticket?.id}-pause`, `${ticket?.id}-force`,
        ...["", ...(teamOf(this.teamRoot)?.members || []).map(m => m.id), form.member].map(id => "member-" + id)].map(key => "director-tickets-" + key), ...reportControls(ticket?.id)]);
    form.estimate.set_step(1);
    for (const input of [form.title, form.detail, form.estimate, form.dependsOn, form.comment, form.revision, form.pr])
      input?.on("change", (_e, cx) => { form.confirmClose = false; cx.notify(); });
    form.title.on("submit", (_e, cx) => this.submit(cx));
    form.title.focus();
    // An offscreen drawer may not receive a layout callback. Set the second
    // target from the view timer so the transition also runs on a quiet board.
    if (this.layout === "board" && !this.reducedMotion) cx.timer.after(32, cx => {
      if (this.form === form) { form.entered = true; cx.notify(); }
    });
    cx.notify();
  }

  blurForm() {
    this.form?.title.blur();
    this.form?.detail.blur();
    this.form?.estimate.blur();
    this.form?.dependsOn.blur();
    this.form?.revision?.blur();
    this.form?.pr?.blur();
    this.form?.comment?.blur();
  }

  closeForm() {
    if (!this.form) return;
    this.blurForm();
    this.form.title.release();
    this.form.detail.release();
    this.form.estimate.release();
    this.form.dependsOn.release();
    this.form.revision?.release();
    this.form.pr?.release();
    this.form.comment?.release();
    this.form.trigger.release();
    this.form.menu.release();
    this.form.statusScroll.release();
    this.form.thread?.release();
    this.form.focus.release();
    releaseControls(this.form);
    this.form = null;
    this.reportAction = null;
    this.saveError = null;
  }

  formChanges(cx, confirmed) {
    const { ticket, status, assignee } = this.form;
    const title = this.form.title.value(), detail = this.form.detail.value();
    if (!title.trim()) {
      this.saveError = "Title is required";
      this.form.title.focus(); cx.notify(); return;
    }
    const raw = this.form.estimate.value().trim(), estimate = raw ? Number(raw) : null;
    if (raw && (!/^\d+$/.test(raw) || !Number.isSafeInteger(estimate) || estimate < 1)) {
      this.saveError = "Enter whole minutes (at least 1), or clear the estimate";
      this.form.estimate.focus(); cx.notify(); return;
    }
    const { comment, error } = formComment(this.form);
    if (error) {
      (this.form.comment ?? this.form.detail).focus(); cx.notify(); return;
    }
    const changes = {};
    if (this.form.kind !== (ticket?.kind ?? "change")) changes.kind = this.form.kind;
    if (estimate !== (ticket?.estimate_min ?? null)) changes.estimate_min = estimate;
    const dependsOn = this.form.dependsOn.value().trim();
    if (dependsOn !== (ticket?.depends_on?.join(", ") ?? "")) changes.depends_on = dependsOn;
    if (comment) changes.comment = comment;
    // Another owner clears the teammate in the CLI.
    if (assignee === "dev" && this.form.member !== (ticket?.member ?? "")) changes.member = this.form.member;
    if (!ticket) return { ...changes, title, detail, assignee, status };
    const revision = this.form.revision.value().trim(), pr = this.form.pr.value().trim();
    if (ticket.ci && !revision) {
      this.form.ciOpen = true;
      this.saveError = "Enter a commit SHA. A CI target can be replaced, not removed.";
      this.form.revision.focus(); cx.notify(); return;
    }
    if (revision !== (ticket.ci?.revision ?? "") || pr !== (ticket.ci?.pr ?? ""))
      changes.ci = { revision, pr };
    if (assignee !== ticket.assignee) changes.assignee = assignee;
    if (title !== ticket.title) changes.title = title.trim();
    if (detail !== (ticket.detail ?? "")) changes.detail = detail;
    if (status !== ticket.status) changes.status = status;
    if (this.keepsRunning(ticket, changes.status) && !(confirmed && this.form.confirmClose)) {
      this.form.confirmClose = true;
      cx.notify(); return;
    }
    if (this.form.action === "force") changes.priority = "now";
    if (this.form.action === "pause") changes.paused = !ticket.paused_at;
    if (!Object.keys(changes).length) { this.closeForm(); cx.notify(); return; }
    return changes;
  }

  // Closing a ticket does not stop its live dev: the user confirms that first.
  keepsRunning(ticket, status) {
    return Boolean(closed(status) && !closed(ticket.status) && ticket.dev
      && devTerminal(ticket.dev, this.root, terminals(), ticket.dev_instance));
  }

  submit(cx, confirmed = false) {
    if (this.saving || this.error || !this.form) return;
    const changes = this.formChanges(cx, confirmed);
    if (!changes) return;
    const { ticket } = this.form;
    const expected = changes.paused ? devTerminal(ticket.dev, this.root, terminals(), ticket.dev_instance) : null;
    this.save(ticket?.id, changes, cx, expected, confirmed);
  }

  save(id, changes, cx, expected, confirmed) {
    const form = this.form;
    this.write(id, cx, async () => {
      if (form?.ticket) {
        // A click can fall between polls. Rebase the draft before building the final CLI arguments,
        // keeping the original interrupt target even if a terminal restarts during this read.
        const current = await this.readTicket(id);
        if (this.form !== form) return;
        const action = form.action;
        mergeForm(form, current);
        conflictAuthors(form, current);
        if (action && !form.action) return;
        changes = this.formChanges(cx, confirmed);
        if (!changes) return;
        const edits = overwriteKey(form);
        if (edits && edits !== form.overwrite) {
          form.overwrite = edits;
          form.confirmClose = false;
          return;
        }
        form.confirmClose = false;
        changes.ifRevision = current.revision;
      } else if (changes.from) {
        // A move from the Board: the same check against the latest ticket, without fields to merge.
        const current = await this.readTicket(id);
        if (current.status !== changes.from) throw alreadyLeft(id, changes.from);
        if (!confirmed && this.keepsRunning(current, changes.status)) {
          if (this.prompt) this.prompt.confirm = true;
          else this.startPrompt(current, changes.status);
          return;
        }
        changes.ifRevision = current.revision;
      }
      try {
        await saveTicket(this.root, id, changes, expected, { onSaved: out => {
          if (id && changes.status && this.layout === "board" && this.view.boardView === "board")
            this.savedMove = { id, status: changes.status };
          this.closeForm();
          this.closePrompt();
          if (!id) this.created = out.id;
          this.closeNotice = out.unresolved_decisions?.length
            ? `${id} closed. Still unresolved in Decisions: ${out.unresolved_decisions.join(", ")}` : null;
        } });
      } catch (e) {
        if (e.code === 4 && changes.ifStatus) throw alreadyLeft(id, changes.ifStatus);
        if (e.code === 4 && changes.from) {
          const latest = await this.readTicket(id);
          if (latest.status !== changes.from) throw alreadyLeft(id, changes.from);
          if (latest.revision !== changes.ifRevision) throw new Error("Ticket changed meanwhile. Nothing was changed.");
        }
        // Exit 4 also covers unrelated refusals. Only a different revision indicates a lost race.
        if (e.code !== 4 || !changes.ifRevision || this.form !== form) throw e;
        const latest = await this.readTicket(id);
        if (this.form !== form || latest.revision === changes.ifRevision) throw e;
        mergeForm(form, latest);
        conflictAuthors(form, latest);
        form.overwrite = overwriteKey(form);
        if (!form.overwrite && !form.actionNotice)
          form.actionNotice = "Ticket changed meanwhile. Review the updated fields and save again.";
      }
    });
  }

  postComment(cx) {
    const form = this.form, id = form.ticket.id, text = form.comment.value().trim();
    if (this.error || !text || commentError(text) || commentRequired(form.ticket.status, form.status)) return;
    this.write(id, cx, async () => {
      await ticketCommand(["comment", id, "--root", this.root, "--by", "user", "--json", "--queue", ticketQueue(), "--", text]);
      if (this.form === form) form.comment.set_value("");
    });
  }

  write(id, cx, action) {
    if (this.saving) return;
    this.lastAt = null; // discard an in-flight board read
    this.saving = id || "new"; this.saveError = this.closeNotice = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await action(); }
      catch (e) {
        this.saveError = message(e);
        if (this.landing && !this.prompt) this.putBack(this.landing, cx);
      }
      finally {
        this.saving = null;
        this.refresh(cx);
        cx.notify();
      }
    });
  }

  statusSelect(t) {
    const form = this.form, open = Boolean(form.menuOpen);
    const toggle = (show, cx) => {
      form.menuOpen = show;
      form.index = STATUSES.indexOf(form.status);
      if (show) form.statusScroll.scroll_to_item(form.index);
      (show ? form.menu : form.trigger).focus();
      cx.notify();
    };
    const choose = (status, cx) => {
      if (form.status !== status) {
        form.action = null;
        form.confirmClose = false;
        form.status = status;
      }
      toggle(false, cx);
    };
    const trigger = h_flex().id("director-tickets-status-trigger").track_focus(form.trigger).tab_stop(true)
      .w_full().h(buttonSize.height).px(buttonSize.padding).items_center().rounded(radius.action).border_1().border_color(open ? t.accent : t.border)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { cx.stop_propagation(); toggle(!open, cx); })
      .child(div().flex_1().text_color(statusColor(t, form.status)).child(STATUS_LABEL[form.status])).child("▾");
    const popup = Popup.new("director-tickets-status-popup", trigger).w_full().anchor("bottom_left");
    if (open) {
      const rowHeight = buttonSize.height;
      const list = menuList("director-tickets-status-options", STATUSES.length, rowHeight)
        .track_focus(form.menu).role("list_box").track_scroll(form.statusScroll)
        .on_key_down((e, cx) => {
          if (e.key !== "up" && e.key !== "down") return;
          cx.stop_propagation();
          form.index = (form.index + (e.key === "up" ? -1 : 1) + STATUSES.length) % STATUSES.length;
          form.statusScroll.scroll_to_item(form.index);
          cx.notify();
        })
        .children(STATUSES.map((status, i) => div().id(`director-tickets-form-${status}`).role("list_box_option")
          .aria_selected(form.status === status).flex_none().h(rowHeight).rounded(4).px(7).py(4).text_size(12)
          .when(form.index === i, (el) => el.aria_active_descendant().bg(t.selected))
          .cursor_pointer().hover((s) => s.bg(t.hover)).text_color(statusColor(t, status))
          .on_click((_e, cx) => { cx.stop_propagation(); choose(status, cx); }).child(STATUS_LABEL[status])));
      popup.content(v_flex().w(124).p(6).rounded(6).shadow_md().bg(t.popover ?? t.background).border_1().border_color(t.border)
        .on_mouse_down_out((_e, cx) => toggle(false, cx)).child(list));
    }
    return Select.new("director-tickets-status").accessibility_label("Status").open(open).track_focus(form.trigger)
      .content_focus_handle(form.menu).on_open_change(toggle)
      .on_confirm((_e, cx) => choose(STATUSES[form.index], cx)).child(popup);
  }

  history(t, form) {
    const load = (_, cx) => {
      if (form.history) { form.history = null; cx.notify(); return; }
      const state = form.history = {};
      cx.notify();
      cx.spawn(async cx => {
        try {
          const full = await this.readTicket(form.ticket.id);
          state.entries = Array.isArray(full.history) ? full.history.slice().reverse() : [];
        } catch (e) { state.error = message(e); }
        if (this.form === form && form.history === state) cx.notify();
      });
    };
    const history = form.history;
    const block = v_flex().flex_none().gap(4)
      .child(button(t, form, "director-tickets-history", history ? "▾ History" : "▸ History", load, "ghost")
        .h(buttonSize.small).px(4).justify_start().text_color(t.secondary));
    if (!history) return block;
    if (!history.entries?.length) return block.child(div().text_color(history.error ? t.danger : t.secondary)
      .child(history.error || (history.entries ? "No changes yet." : "Loading history…")));
    return block.child(v_flex().id("director-tickets-history-list").max_h(180).overflow_y_scrollbar().gap(8).p(8)
      .rounded(radius.action).bg(t.tile).children(history.entries.map(entry => {
        const value = v => typeof v === "string" ? v : JSON.stringify(v ?? "—");
        const actor = OWNERS.find(([key]) => key === entry.by)?.[1] || entry.by;
        return v_flex().flex_none().gap(4)
          .child(div().text_color(t.muted).tooltip(entry.at).child(`${actor} · ${fieldLabel(entry.field)} · ${age(entry.at)}`))
          .child(decisionText().child(`${value(entry.from)} → ${value(entry.to)}`));
      })));
  }

  thread(t, comments) {
    const form = this.form, id = form.ticket.id;
    const measure = (key) => ({ height }, cx) => {
      form[key] = height;
      const overflow = form.contentHeight > form.threadHeight;
      if (overflow !== form.overflow) { form.overflow = overflow; cx.notify(); }
    };
    return v_flex().flex_1().min_h(112).gap(8)
      .child(h_flex().flex_none().items_center().h(20).text_size(type.control)
        .child(div().flex_1().font_semibold().child(`${comments.length} comment${comments.length === 1 ? "" : "s"}`))
        .when(form.overflow, (el) => el.child(div().id("director-tickets-earlier").cursor_pointer().text_color(t.accent)
          .on_click((_e, cx) => { form.thread.scroll_to_item(0); cx.notify(); }).child("↑ First comment"))))
      .child(v_flex().id(`director-tickets-thread-${id}`).flex_1().min_h(0).track_scroll(form.thread)
        .overflow_y_scrollbar().on_size_change(measure("threadHeight")).text_size(13)
        .child(div().flex_none().h(1))
        .child(v_flex().id(`director-tickets-comments-${id}`).flex_none().gap(8).on_size_change(measure("contentHeight"))
          .children(comments.map(({ by, at, text }) => v_flex().flex_none().gap(4).bg(t.tile).rounded(radius.card).p(8)
            .child(h_flex().items_center().gap(5).text_size(11)
              .child(div().font_semibold().child(OWNERS.find(([key]) => key === by)?.[1] || String(by || "Unknown")))
              .child(div().text_color(t.dim).tooltip(at).child(age(at, true))))
            .child(decisionText().child(text))))));
  }

  // A draft always owns the exact revision and option labels that the user saw.
  closeDecision() {
    for (const field of this.decisionDraft?.fields || []) { field.blur(); field.release(); }
    this.decisionDraft?.scroll?.release();
    if (this.decisionDraft?.directorFocus) releaseControls(this.decisionDraft);
    this.decisionDraft = null;
  }

  get decisionModal() {
    return ["answer", "add"].includes(this.decisionDraft?.mode);
  }

  startDecision(mode, d, cx) {
    if (this.decisionModal || this.saving || this.error) return;
    // Switching questions replaces an inline confirmation, never a typed answer.
    if (this.decisionDraft) this.closeDecision();
    this.saveError = null;
    const fields = [];
    const input = (placeholder, value = "") => {
      const field = InputState.new({ placeholder, value });
      fields.push(field);
      return field;
    };
    const draft = this.decisionDraft = { mode, d, fields };
    if (["add", "answer", "text"].includes(mode)) {
      draft.scroll = ScrollHandle.new();
      // In the smallest panes the header becomes the first scroll item.
      draft.reveal = index => {
        if (this.decisionDraft === draft) draft.scroll.scroll_to_item(index + Number(this.tinyDecision));
      };
      initControls(draft, cx, ["director-tickets-answer", "director-tickets-decision-cancel", "director-tickets-answer-close",
        "director-tickets-answer-send", "director-tickets-create-decision", "director-tickets-answer-custom",
        ...(d?.options || []).map((_, i) => `director-tickets-${d.id}-option-${i}`)]);
    }
    if (mode === "add") {
      draft.tickets = input("Linked tickets, e.g. T-2, T-3", this.form?.ticket?.id || "");
      draft.question = input("What needs deciding?");
      draft.why = input("Why recommend this option?");
      draft.tickets.on("focus", (_, cx) => { draft.reveal(1); cx.notify(); });
      draft.question.on("focus", (_, cx) => { draft.reveal(2); cx.notify(); });
      draft.wait = true;
      draft.recommended = 0;
      draft.options = [];
      draft.addOption = () => {
        const index = draft.options.length + 3; // Kind, tickets, question.
        const pair = [input("Option"), input("Cost or trade-off")];
        for (const field of pair) field.on("focus", (_, cx) => { draft.reveal(index); cx.notify(); });
        draft.options.push(pair);
      };
      draft.why.on("focus", (_, cx) => { draft.reveal(draft.options.length + 4); cx.notify(); });
      draft.addOption();
      draft.addOption();
    } else if (mode === "later") {
      const tomorrow = new Date(Date.now());
      tomorrow.setDate(tomorrow.getDate() + 1);
      const pad = (n) => String(n).padStart(2, "0");
      draft.date = input("YYYY-MM-DD", [tomorrow.getFullYear(), pad(tomorrow.getMonth() + 1), pad(tomorrow.getDate())].join("-"));
    } else if (mode === "answer" || mode === "text") {
      draft.mode = "answer";
      draft.selected = mode === "text" ? null : d.recommended;
      draft.text = input("Optional note or your own answer");
      draft.text.on("change", (_, cx) => cx.notify());
      draft.text.on("focus", (_, cx) => { draft.reveal(d.options.length + 1); cx.notify(); });
    }
    draft.initial = decisionState(draft);
    if (mode === "answer") draft.directorFocus.get("director-tickets-answer").focus();
    else fields[0]?.focus();
    cx.notify();
  }

  changeDecision(d, action, args, cx) {
    if (this.saving) return;
    const draft = this.decisionDraft;
    if (draft && (draft.d?.id !== d?.id || draft.d?.revision !== d?.revision)) {
      this.saveError = "Finish editing the current decision first.";
      cx.notify(); return;
    }
    const options = ["--root", this.root, "--json"];
    if (d) options.push(d.id, "--revision", String(d.revision), "--queue", ticketQueue());
    if (draft?.text?.value().trim()) options.push(`--text=${draft.text.value()}`);
    this.write(d?.id || "decision", cx, async () => {
      await ticketCommand(["decide", action, ...options, ...args]);
      this.closeDecision();
      if (draft?.mode === "answer") {
        const confirmation = this.confirmation = { visible: false };
        cx.timer.after(16, cx => {
          if (this.confirmation === confirmation) { confirmation.visible = true; cx.notify(); }
        });
        cx.timer.after(2400, cx => {
          if (this.confirmation === confirmation) { this.confirmation = null; cx.notify(); }
        });
      }
    });
  }

  decisionField(t, state) {
    return div().h(36).min_w(0).flex_1().flex_basis(120).px(8).rounded(radius.action).border_1().border_color(t.input).bg(t.background)
      .cursor_text().child(Input.new(state).h_full().w_full().text_size(12.5)
        .text_color(state.value() ? t.foreground : t.dim));
  }

  newDecision(t, seg, draft, body) {
    const field = (state) => this.decisionField(t, state);
    const row = () => h_flex().flex_none().items_center().gap(6).flex_wrap();
    const save = (_, cx) => {
      const links = draft.tickets.value().split(",").map(s => s.trim());
      const options = draft.options.map(pair => pair.map(s => s.value().trim()));
      const args = ["--by", "user", "--kind", draft.external ? "external_wait" : "user_choice",
        `--recommend=${options[draft.recommended][0]}`, `--why=${draft.why.value().trim()}`];
      if (!links.every(id => /^T-\d+$/.test(id)) || !draft.question.value().trim() || !draft.why.value().trim()
        || options.some(([label, cost]) => !label || !cost)) {
        this.saveError = "Enter ticket IDs, a question, each option and cost, and a reason for the recommendation.";
        draft.reveal(draft.options.length + 5);
        cx.notify(); return;
      }
      if (draft.wait) args.push("--wait");
      if (links.length > 1) args.push(`--link=${links.slice(1).join(",")}`);
      for (const pair of options) args.push("--option", ...pair);
      this.changeDecision(null, "add", [...args, "--", links[0], draft.question.value().trim()], cx);
    };
    body.child(row().children(["User choice", "External wait"].map((label, i) =>
      seg(t, `director-tickets-kind-${i}`, label, Boolean(draft.external) === Boolean(i), null,
        cx => { draft.external = Boolean(i); cx.notify(); }))))
      .child(row().child(field(draft.tickets))
        .child(seg(t, "director-tickets-decision-wait", draft.wait ? "✓ Wait for answer" : "Wait for answer", draft.wait,
          "Mark each linked ticket as waiting", cx => { draft.wait = !draft.wait; cx.notify(); })))
      .child(row().child(field(draft.question)))
      .children(draft.options.map(([label, cost], i) => row().child(field(label)).child(field(cost))
        .child(seg(t, `director-tickets-recommend-${i}`, i === draft.recommended ? "Recommended" : "Recommend",
          i === draft.recommended, null, cx => { draft.recommended = i; cx.notify(); }))))
      .child(row().child(seg(t, "director-tickets-add-option", "+ Option", false, null, cx => { draft.addOption(); cx.notify(); }))
        .when(draft.options.length > 1, el => el.child(seg(t, "director-tickets-remove-option", "Remove last", false, null, cx => {
          draft.options.pop();
          draft.fields.splice(-2).forEach(field => field.release());
          draft.recommended = Math.min(draft.recommended, draft.options.length - 1);
          cx.notify();
        }))))
      .child(row().child(field(draft.why)));
    return save;
  }

  answerDialog(t, draft, body, compact) {
    const { d, selected } = draft;
    const fresh = this.decisions.some(item => item.id === d.id && item.revision === d.revision
      && ["open", "deferred"].includes(item.status));
    const choose = (label, cx) => { draft.selected = label; cx.notify(); };
    const send = (_, cx) => this.changeDecision(d, "answer", selected == null ? [] : [`--option=${selected}`], cx);
    const enabled = fresh && (selected != null || draft.text.value().trim());
    const option = ({ label, cost }, i) => {
      const key = `director-tickets-${d.id}-option-${i}`, checked = selected === label, recommended = label === d.recommended;
      const radio = Radio.new(key).track_focus(draft.directorFocus.get(key)).checked(checked)
        .accessibility_label(label).disabled(!fresh || Boolean(this.saving)).on_change((_, cx) => choose(label, cx))
        .on_key_up((e, cx) => {
          if (e.key === "tab") { draft.reveal(i + 1); cx.notify(); }
        })
        .on_key_down((e, cx) => {
          if (!["up", "down"].includes(e.key)) return;
          cx.stop_propagation();
          const next = (i + (e.key === "up" ? -1 : 1) + d.options.length) % d.options.length;
          choose(d.options[next].label, cx);
          draft.reveal(next + 1);
          draft.directorFocus.get(`director-tickets-${d.id}-option-${next}`).focus();
        });
      return focusRing(t, radio).flex().flex_col().flex_none().min_w(0).max_w("100%").h_auto().gap(4)
        .border_1().border_color(checked ? t.action : t.stroke).rounded(radius.card).px(compact ? 8 : 16).py(compact ? 8 : 12)
        .bg(checked ? t.action + "18" : t.tile).cursor_pointer().hover(s => s.border_color(t.action))
        .child(h_flex().flex_none().min_w(0).items_center().gap(compact ? 8 : 12)
          .child(div().size(16).flex_none().rounded_full().border_2().border_color(checked ? t.action : t.muted)
            .when(checked, el => el.bg(t.action).p(2).child(div().size_full().rounded_full().bg(t.panel))))
          .child(decisionText().flex_1().font_semibold().text_size(type.body).child(label)))
        .when(recommended, el => el.child(decisionText().flex_none().text_color(t.action).child("Recommended · " + d.why)))
        .child(decisionText().flex_none().text_color(t.secondary).child(cost));
    };
    // ScrollHandle can only reveal direct children. Keep each option after the question.
    body.role("radio_group")
      .child(decisionText().flex_none().font_bold().text_size(compact ? type.section : type.title).child(d.question))
      .children(d.options.map(option))
      .child(h_flex().flex_none().items_center().flex_wrap().gap(8)
        .child(this.decisionField(t, draft.text))
        .child(button(t, draft, "director-tickets-answer-custom", selected == null ? "✓ Text only" : "Text only",
          this.saving ? null : (_, cx) => { choose(null, cx); draft.text.focus(); }, "ghost")
          .text_color(selected == null ? t.action : t.secondary)))
      .child(decisionText().flex_none().text_color(t.secondary).child("This answers the product question only. No merge or push."))
      .when(!fresh, el => el.child(decisionText().flex_none().text_color(t.danger).child("Decision changed. Cancel and review it again.")));
    return enabled ? send : null;
  }

  get tinyDecision() {
    return this.panelWidth < 144 || this.panelHeight < (this.panelWidth < 220 ? 210 : 140);
  }

  decisionDialog(t, seg, draft) {
    const adding = draft.mode === "add", tiny = this.tinyDecision;
    const compact = this.panelWidth < 480 || this.panelHeight < 420;
    const action = compact ? smallButton : button;
    const cancel = (_, cx) => {
      if (this.saving) return;
      this.closeDecision();
      this.saveError = null;
      // Back to the button that opened it, or to Show all if that decision has gone.
      (this.directorFocus.get(adding ? "director-tickets-new-decision" : `director-tickets-${draft.d.id}-make`)
        ?? this.directorFocus.get("director-tickets-all-decisions"))?.focus();
      cx.notify();
    };
    const title = adding ? "New decision" : "Your decision / " + draft.d.linked_tickets[0];
    const head = h_flex().flex_none().items_center()
      .child(sectionLabel(t, title).flex_1().min_w(0).flex_wrap().text_color(t.action))
      .child(iconButton(t, draft, "director-tickets-answer-close", directorIcon(t, "close"), "Close (Esc)", this.saving ? null : cancel));
    // If even the controls would crowd out the text, scroll the whole form.
    const body = v_flex().id("director-tickets-answer-body").min_h(0).min_w(0).flex_initial().gap(compact ? 8 : 12)
      .track_scroll(draft.scroll).overflow_y_scrollbar().when(tiny, el => el.child(head));
    const submit = adding ? this.newDecision(t, seg, draft, body) : this.answerDialog(t, draft, body, compact);
    if (this.saveError || this.error) body.child(decisionText().flex_none().text_color(t.danger).child(this.saveError || this.error));
    const asking = draft.discard === decisionState(draft);
    const actions = h_flex().flex_none().items_center().flex_wrap().justify_end().gap(8)
      .when(asking, el => el.child(decisionText().flex_1().text_color(t.attention).child(discardHint)))
      .child(action(t, draft, "director-tickets-decision-cancel", "Cancel", this.saving ? null : cancel))
      .child(action(t, draft, adding ? "director-tickets-create-decision" : "director-tickets-answer-send",
        this.saving ? "Sending…" : adding ? "Add decision" : "Send decision", this.saving || this.error ? null : submit, "primary"));
    if (tiny) body.child(actions);
    const dialog = v_flex().id("director-tickets-answer").role("dialog").track_focus(draft.directorFocus.get("director-tickets-answer"))
      .w(820).max_w("100%").max_h("100%").min_h(0).when(tiny, el => el.min_w(144))
      .rounded(radius.dialog).shadow_md().p(tiny ? 4 : compact ? 8 : 24).gap(compact ? 8 : 16)
      .border_1().border_color(t.stroke).bg(t.panel).text_size(type.control)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        cx.stop_propagation();
        const state = decisionState(draft);
        if (this.saving || state === draft.initial || state === draft.discard) return cancel(e, cx);
        draft.discard = state;
        cx.notify();
      })
      .when(!tiny, el => el.child(head)).child(body).when(!tiny, el => el.child(actions));
    return v_flex().absolute().inset_0().p(tiny ? 0 : compact ? 4 : 16).items_center().justify_center().bg(t.scrim)
      .when(this.panelWidth < 144, el => el.id("director-tickets-answer-pan").items_start().overflow_x_scrollbar())
      .on_mouse_down("left", (_, cx) => cx.stop_propagation()).on_click((_, cx) => cx.stop_propagation())
      .on_scroll_wheel((_, cx) => cx.stop_propagation()).child(dialog);
  }

  // Categories and quoted limits, the same for a question and for a choice of the lead.
  static decisionLimits(t, d) {
    const line = (text, color) => decisionText().flex_none().text_color(color).child(text);
    return [
      Array.isArray(d.categories) && line(`Categories · ${d.categories.join(", ")}${d.integration ? " (" + d.integration + ")" : ""}`, t.secondary),
      d.user_limit && line(`User limit · ${d.user_limit}`, t.attention),
    ].filter(Boolean);
  }

  decisionCard(t, d, cancel) {
    const draft = this.decisionDraft, editing = draft?.d?.id === d.id;
    const open = d.status === "open", resolved = d.status === "answered" || d.status === "dropped";
    const row = () => h_flex().min_w(0).flex_none().items_center().flex_wrap().gap(8);
    const actionButton = this.width < 480 ? smallButton : button;
    const act = (key, label, action, primary = false) => actionButton(t, this, `director-tickets-${d.id}-${key}`, label,
      this.saving || this.error ? null : (_, cx) => action(cx), primary ? "primary" : "secondary");
    const ticket = this.byId.get(d.linked_tickets[0]);
    const pattern = open && this.width >= 680;
    // The section above says who decides. The card starts with the ticket it is about.
    const item = card(t, open).id(`director-tickets-decision-${d.id}`).flex_none().w_full().bg(t.panel)
      .p(this.width < 260 ? 8 : this.width < 480 ? 12 : 20).text_size(type.control)
      .when(pattern, el => el.relative()
        .child(directorIcon(t, "decision", t.action, 172).absolute().top(8).right(12).h(45)))
      .child(row().when(pattern, el => el.min_h(28).pr(180))
        .child(decisionText().text_color(t.secondary).child(linkedTickets(d, this.byId)))
        .child(data(t, d.id, 12).flex_none().text_color(t.muted))
        .when(d.kind === "external_wait", el => el.child(chip(t, "External wait").max_w("100%").whitespace_normal()))
        .when(d.status === "deferred", el => el.child(badge(t, `Later · ${decisionDate(d.defer_until)}`, t.attention).max_w("100%").whitespace_normal())))
      .child(decisionText().flex_none().text_size(type.section).font_semibold().child(d.question))
      .children(TicketsPart.decisionLimits(t, d));
    if (resolved) return item.child(decisionText().flex_none().text_color(t.muted).child(d.status === "dropped" ? "Dropped"
      : `Answered ${age(d.answered_at)} · ${d.answer}${d.answer_text ? " · " + d.answer_text : ""}`));
    item.child(decisionText().flex_none().text_color(t.text).child(`Recommended · ${d.recommended} — ${d.why}`));
    if (this.decisionModal) return item;
    const inline = editing && draft.d.revision === d.revision && (draft.mode === "drop" || draft.date);
    if (!inline) return item.child(row().when(this.width < 480, el => el.gap(buttonSize.gap))
      .child(act("make", "Make decision", cx => this.startDecision("answer", d, cx), true))
      .child(actionButton(t, this, `director-tickets-${d.id}-open`, "Open ticket", ticket?.id && !this.locked
        ? (_, cx) => this.startForm(ticket, cx) : null).tooltip(this.locked || d.linked_tickets[0]))
      .child(act("text", "Add text", cx => this.startDecision("text", d, cx)))
      .child(act("later", "Later", cx => this.startDecision("later", d, cx)))
      .child(div().flex_1())
      .child(act("drop", "Drop", cx => this.startDecision("drop", d, cx))));
    if (draft.mode === "drop") return item.child(row().child(decisionText().child("Remove this wait without giving approval?"))
      .child(act("confirm", "Drop decision", cx => this.changeDecision(d, "drop", [], cx))).child(cancel()));
    return item.child(row().child(decisionText().child("Show again on (YYYY-MM-DD)"))
      .child(this.decisionField(t, draft.date).max_w(130))
      .child(act("defer", "Defer", cx => this.changeDecision(d, "answer", [`--defer-until=${draft.date.value()}`], cx), true))
      .child(cancel()));
  }

  // A choice the lead already made: a quiet row, with the options and costs on demand.
  leadChoice(t, d, cancel) {
    const draft = this.decisionDraft, stacked = this.width < 560, shown = this.openChoices.has(d.id);
    const small = (key, label, tip, click, variant) => smallButton(t, this, `director-tickets-${d.id}-${key}`, label, click, variant)
      .tooltip(tip).accessibility_label(`${label} · ${d.question}`);
    const act = (key, label, tip, action, variant) => small(key, label, tip,
      this.saving || this.error || (draft && key !== "confirm") ? null : (_, cx) => action(cx), variant);
    const reverted = d.status === "reverted";
    const reverting = draft?.mode === "revert" && draft.d.id === d.id && draft.d.revision === d.revision;
    const actions = h_flex().flex_none().max_w("100%").items_center().flex_wrap().gap(buttonSize.gap)
      .when(!reverted && Boolean(d.acknowledged_at), el => el.child(decisionText().text_color(t.muted).child("Acknowledged")))
      .when(!reverted && !d.acknowledged_at, el => el.child(act("ack", "OK", "Keep this choice", cx => this.changeDecision(d, "ack", [], cx))))
      .when(!reverted, el => el.child(act("revert", "Revert", "Ask the lead to undo this choice", cx => this.startDecision("revert", d, cx), "ghost")))
      .child(small("details", shown ? "Hide details" : "Details", "Linked tickets, options and costs", (_, cx) => {
        if (!this.openChoices.delete(d.id)) this.openChoices.add(d.id);
        cx.notify();
      }, "ghost"));
    const text = v_flex().min_w(0).gap(4).when(!stacked, el => el.flex_1())
      .child(decisionText().font_semibold().child(d.question))
      .child(decisionText().text_color(t.secondary).child(`Chosen · ${d.answer} — ${d.why}`))
      .when(reverted, el => el.child(decisionText().text_color(t.muted).child(`Reverted · Follow-up ${d.revert_ticket}`)));
    return v_flex().id(`director-tickets-decision-${d.id}`).flex_none().w_full().min_w(0).gap(8).py(8).text_size(type.control)
      .border_t_1().border_color(t.divider)
      .child((stacked ? v_flex() : h_flex().items_start()).min_w(0).gap(stacked ? 4 : 16).child(text).child(actions))
      .when(reverting, el => el.child(h_flex().min_w(0).items_center().flex_wrap().gap(8)
        .child(decisionText().child(`Create a todo ticket to undo “${d.answer}” and notify the lead? No code changes now.`))
        .child(act("confirm", "Confirm revert", "Create the ticket", cx => this.changeDecision(d, "revert", [], cx), "primary")).child(cancel())))
      .when(shown, el => el.child(v_flex().min_w(0).gap(4).p(8).rounded(radius.action).bg(t.tile)
        .child(decisionText().text_color(t.muted).child(`${d.id} · ${age(d.answered_at)}`))
        .child(decisionText().text_color(t.secondary).child(linkedTickets(d, this.byId)))
        .children(TicketsPart.decisionLimits(t, d))
        .children(d.options.map(option => h_flex().min_w(0).items_center().flex_wrap().gap(8)
          .child(decisionText().font_semibold().child(option.label))
          .child(decisionText().text_color(t.secondary).child(option.cost))))));
  }

  // One command per choice, each with the revision on screen: one that changed meanwhile is refused and stays listed.
  acknowledgeAll(choices, cx) {
    if (this.saving || this.error || this.decisionDraft) return;
    this.write("decision", cx, async () => {
      const refused = [];
      for (const d of choices) {
        try {
          await ticketCommand(["decide", "ack", "--root", this.root, "--json", d.id, "--revision", String(d.revision), "--queue", ticketQueue()]);
        } catch (e) {
          if (e.code !== 4) throw e;
          refused.push(d.id);
        }
      }
      if (refused.length) throw new Error(`Changed meanwhile, review again: ${refused.join(", ")}`);
    });
  }

  // The navigation's own tab opens this page and its Board tab leads back.
  decisionHeader(t) {
    const open = TicketsPart.decisionCount(this.decisions), busy = this.decisionDraft || this.saving;
    const waiting = open === 1 ? "1 question needs you" : open ? `${open} questions need you` : "Nothing needs you";
    return h_flex().id("director-tickets-header").flex_none().items_center().flex_wrap().gap(12).p(16).py(24)
      .child(v_flex().min_w(0).gap(4)
        .child(decisionText().text_size(type.title).font_bold().child("Decisions"))
        // An unreadable board has its own message. Never call that one calm.
        .when(!this.error, el => el.child(decisionText().id("director-tickets-waiting").text_size(type.control).text_color(t.secondary).child(waiting))))
      .child(div().flex_1())
      .child(button(t, this, "director-tickets-all-decisions", this.view.showDecisions ? "✓ Show all" : "Show all",
        busy ? null : (_, cx) => this.setView({ showDecisions: !this.view.showDecisions }, cx))
        .tooltip("Include deferred, answered, dropped, acknowledged and reverted decisions"))
      .child(button(t, this, "director-tickets-new-decision", "Decision",
        busy || this.error ? null : (_, cx) => this.startDecision("add", null, cx), "primary", directorIcon(t, "plus", t.ink))
        .tooltip(this.error ? this.locked : "Ask a question about one or more tickets"));
  }

  decisionPage(t, seg, header, scrollHeader) {
    const draft = this.decisionDraft;
    const cancel = () => seg(t, "director-tickets-decision-cancel", "Cancel", false, null, cx => {
      this.closeDecision(); this.saveError = null; cx.notify();
    });
    const decisions = this.decisions.filter(d => d.status === "open" || unreviewed(d) || this.view.showDecisions)
      .sort((a, b) => Number(b.id === this.firstDecision) - Number(a.id === this.firstDecision)
        || Number(unreviewed(b)) - Number(unreviewed(a)));
    const open = decisions.filter(d => d.status === "open"), lead = decisions.filter(leadDecision);
    const past = decisions.filter(d => d.status !== "open" && !leadDecision(d));
    const toReview = lead.filter(unreviewed);
    const current = draft?.d && decisions.find(d => d.id === draft.d.id);
    const stale = draft?.d && !this.decisionModal && (!current || current.revision !== draft.d.revision ||
      (draft.mode === "revert" ? current.status !== "decided_by_lead" : !["open", "deferred"].includes(current.status)));
    // Only "Needs you" stands out.
    const heading = (text, quiet) => decisionText().text_size(quiet ? type.body : type.section).font_semibold()
      .text_color(quiet ? t.secondary : t.text).child(text);
    const pad = this.width < 260 ? 4 : this.width < 480 ? 8 : 16;
    // Side by side once both have something and a comfortable width: yours on the left, the lead's on the right.
    const two = Boolean(this.width >= 1100 && (open.length || past.length) && lead.length);
    // One height for every heading, so that both columns start on the same lines.
    const headRow = (...children) => h_flex().flex_none().min_w(0).min_h(buttonSize.height).items_center().flex_wrap().gap(8).children(children);
    const cards = (title, items, quiet) => items.length ? [headRow(heading(title, quiet)), ...items.map(d => this.decisionCard(t, d, cancel))] : [];
    const questions = cards("Needs you", open, false);
    const choices = lead.length ? [v_flex().id("director-tickets-lead-choices").flex_none().w_full().min_w(0).pt(two ? 0 : 8)
      .child(headRow(heading("Decided by your lead", true).flex_1()).mb(pad)
        .when(toReview.length > 1, el => el.child(smallButton(t, this, "director-tickets-ack-all", "OK to all",
          this.saving || this.error || draft ? null : (_, cx) => this.acknowledgeAll(toReview, cx), "secondary")
          .tooltip(`Keep these ${toReview.length} choices. Show all still lets you revert them`))))
      .children(lead.map(d => this.leadChoice(t, d, cancel)))] : [];
    // A link to one choice of the lead opens on it.
    const leadFirst = lead.length && lead[0].id === this.firstDecision;
    const closed = cards("Postponed or closed", past, true);
    const page = this.width < 160 ? 160 : two ? 1360 : 820;
    // The header lines up with the text under it.
    const centred = el => v_flex().flex_none().w_full().min_w(160).items_center()
      .child(el.w_full().min_w(160).max_w(page));
    const column = items => v_flex().flex_1().min_w(0).gap(pad).children(items);
    const body = v_flex().gap(pad).px(pad).pb(pad)
      .when(Boolean(stale),
        el => el.child(h_flex().flex_wrap().gap(6).child(decisionText().child("This decision has changed.")).child(cancel())))
      .when(!stale && !decisions.length, el => el.child(emptyState(t, "No questions or choices to review",
        this.view.showDecisions ? "Your lead's questions will show here." : "Show all to see previous answers.").px(pad)));
    if (two) body.child(h_flex().items_start().gap(32).child(column([...questions, ...closed])).child(column(choices)));
    else body.children(leadFirst ? [...choices, ...questions] : [...questions, ...choices]).children(closed);
    const list = v_flex().id("director-tickets-decisions").flex_1().min_h(0).min_w(0).overflow_y_scrollbar()
      .when(this.width < 160, el => el.overflow_scrollbar())
      .when(scrollHeader, el => el.child(centred(header.p(8).px(pad))))
      .child(centred(body));
    return scrollHeader ? list : v_flex().flex_1().min_h(0).min_w(0).child(centred(header.px(pad))).child(list);
  }

  editor(t, seg, live) {
    const form = this.form, ticket = form.ticket, id = ticket?.id;
    const conflicts = activeConflicts(form);
    const comments = ticket?.comments ?? [];
    const pending = this.decisions.filter(d => ["open", "deferred"].includes(d.status) && d.linked_tickets.includes(id));
    const dev = ticketDev(t, ticket, live, this);
    const required = commentRequired(ticket?.status, form.status);
    const { comment, error } = formComment(form);
    const dependencies = new Set(form.dependsOn.value().split(",").map((s) => s.trim()).filter((s) => s && s !== "none"));
    const action = (key, label, tip) => seg(t, `director-tickets-${id}-${key}`, label, form.action === key, tip, (cx) => {
      form.action = form.action === key ? null : key;
      form.actionNotice = null;
      cx.notify();
    });
    const canPause = id && !closed(ticket.status) && !["blocked", "backlog"].includes(ticket.status);
    const canForce = id && !closed(ticket.status) && ticket.priority !== "now";
    const step = (label) => h_flex().size(18).items_center().justify_center().text_color(t.dim)
      .rounded(4).cursor_pointer().hover((s) => s.bg(t.hover)).child(label);
    const cancel = cx => {
      this.closeForm();
      this.directorFocus?.get("director-tickets-" + (this.view.boardView === "decisions" ? "all-decisions" : "view-" + this.view.boardView))?.focus();
      cx.notify();
    };
    const escape = cx => {
      const state = formState(form);
      if (!formDirty(form) || state === form.discard) return cancel(cx);
      form.discard = state;
      cx.notify();
    };
    const field = (name, state, input, height) => div().id(`director-tickets-${name}`).h(height).px(8).flex_none().flex().items_center()
      .rounded(radius.action).border_1().border_color(t.input).bg(t.tile).cursor_text()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(input.h_full().w_full().text_size(type.control).text_color(state.value() ? t.foreground : t.dim));
    return v_flex().id("director-tickets-form").track_focus(form.focus).flex_1().min_h(0).overflow_y_scrollbar()
      .p(this.layout === "board" ? 16 : 12).gap(8).bg(t.panel).text_size(13)
      .border_b_1().border_color(t.border)
      .on_key_down((e, cx) => { if (e.key === "escape" && !form.menuOpen) { cx.stop_propagation(); escape(cx); } })
      .when(!form.confirmClose, el => el.child(h_flex().flex_none().items_center().gap(8).flex_wrap()
        .child(div().flex_1().min_w(0).text_size(type.section).font_semibold().child(id ? `Edit ${id}` : "New ticket"))
        .child(button(t, form, "director-tickets-cancel", "Cancel", (_, cx) => cancel(cx), "ghost").tooltip("Cancel (Esc)"))
        .child(button(t, form, "director-tickets-save", this.saveError ? "Retry" : "Save", error || this.error ? null : (_, cx) => this.submit(cx), "primary")
          .tooltip(error || (this.error ? this.locked : "Save (Enter in title)")))))
      .when(form.confirmClose, el => el.child(h_flex().flex_none().items_center().flex_wrap().gap(8)
        .child(div().text_color(t.attention).child(this.closeQuestion(ticket, dev)))
        .child(button(t, form, "director-tickets-confirm", "Confirm", this.error ? null : (_, cx) => this.submit(cx, true), "primary"))
        .child(button(t, form, "director-tickets-keep", "Cancel", (_, cx) => {
          form.confirmClose = false; form.status = ticket.status; cx.notify();
        }))))
      .when(form.discard === formState(form), el => el.child(div().flex_none().text_color(t.attention).child(discardHint)))
      .children(conflicts.map(key => div().flex_none().text_size(11.5).text_color(t.ansi3)
        .child(`Changed by ${form.conflicts.get(key) || "someone else"} meanwhile: ${fieldLabel(fieldName[key] || key)}`)))
      .when(Boolean(conflicts.length && form.overwrite), el => el.child(div().flex_none().text_size(11.5)
        .text_color(t.ansi3).child("Save again to overwrite these changes.")))
      .when(Boolean(form.actionNotice), el => el.child(div().flex_none().text_size(11.5)
        .text_color(t.ansi3).child(form.actionNotice)))
      .when(pending.length > 0, el => el.child(div().flex_none().text_size(11.5).text_color(t.ansi3)
        .tooltip(pending.map(d => d.question).join("\n"))
        .child(`Closing leaves these decisions unresolved in Decisions · ${pending.map(d => d.id).join(", ")}`)))
      .child(field("title", form.title, Input.new(form.title), 36))
      .child(h_flex().flex_none().items_center().gap(4)
        .child(div().text_size(11).text_color(t.dim).child("Kind"))
        .children([["change", "Change", "Deliver code for review"], ["investigation", "Investigation", "Deliver a Markdown report"]]
          .map(([value, label, tip]) => value === "change" && investigationReview(ticket)
            ? disabledButton(t, "director-tickets-kind-change", label, "Use Implement to approve a change")
            : seg(t, `director-tickets-kind-${value}`, label, form.kind === value, tip, cx => { form.kind = value; cx.notify(); }))))
      .when(investigationReview(ticket), el => {
        return el.child(TicketsPart.reportActions(t, this, this.root, ticket, cx => {
          if (this.form === form && !formDirty(form)) this.closeForm();
          this.refresh(cx);
        }, formDirty(form) ? "Save or cancel your edits first" : "", form));
      })
      .when(!id && required, (el) => el.child(div().flex_none().text_size(11).text_color(t.ansi3)
        .child("Detail is required and will also be posted as the reason.")))
      .when(Boolean(id && (ticket.ci || (!closed(ticket.status) && form.kind === "change"))), el => {
        const editable = !closed(ticket.status);
        el.child(h_flex().items_center().gap(6).flex_none()
          .when(editable, row => row.child(seg(t, "director-tickets-ci-toggle", "GitHub CI " + (form.ciOpen ? "▾" : "▸"),
            form.ciOpen, "Set the pushed revision and optional pull request", cx => {
              form.ciOpen = !form.ciOpen; cx.notify();
            })))
          .when(Boolean(ticket.ci), row => row.child(TicketsPart.ciBadge(t, ticket, "editor")))
          .when(Boolean(ticket.ci?.checked_at), row => row.child(div().text_size(11).text_color(t.dim)
            .child(age(ticket.ci.checked_at)))));
        if (Array.isArray(ticket.ci?.failures)) for (const run of ticket.ci.failures) {
          if (typeof run?.name !== "string" || typeof run.link !== "string") continue;
          el.child(TicketsPart.ciLink(t, div().id(`director-tickets-${id}-check-${run.id}`).flex_none().min_w(0).truncate()
            .tooltip(run.link).text_size(11.5).text_color(t.ansi1).child(`↗ ${run.name}`), run.link));
        }
        if (editable && form.ciOpen) el
          .child(field("revision", form.revision, Input.new(form.revision), 24))
          .child(field("pr", form.pr, Input.new(form.pr), 24))
          .when(Boolean(ticket.ci), row => row.child(div().text_size(11).text_color(t.dim)
            .child("A CI target can be replaced, not removed.")))
          .when(!ticket.ci || ticket.ci.state === "not_followed", row => row.child(div()
            .text_size(11).text_color(t.dim).child("Check Follow GitHub CI in Settings → Tech lead.")));
        return el;
      })
      .child(field("detail", form.detail, Textarea.new(form.detail), 72))
      .child(h_flex().flex_none().items_center().gap(6)
        .child(div().text_size(11).text_color(t.dim).child("Estimate (min)"))
        .child(field("estimate", form.estimate, NumberInput.new(form.estimate)
          .decrement_button(step("−")).increment_button(step("+")), 30).w(122)))
      .child(h_flex().flex_none().items_center().gap(6)
        .child(div().text_size(11).text_color(t.dim).child("Depends on"))
        .child(div().flex_1().min_w(0).child(field("depends-on", form.dependsOn, Input.new(form.dependsOn), 30))))
      .children([...dependencies].map((depId) => {
        const dep = this.byId.get(depId);
        return h_flex().flex_none().items_center().gap(5).text_size(11.5)
          .child(div().flex_1().min_w(0).truncate().tooltip(dep?.title || depId).child(dep ? `${depId} ${dep.title}` : depId))
          .child(div().flex_none().text_color(statusColor(t, dep?.status)).child(`· ${dep?.status ?? "unknown"}`));
      }))
      .when(Boolean(this.saveError || this.error), (el) => el.child(div().flex_none().text_size(12)
        .text_color(t.ansi1).child(this.saveError || this.error)))
      .child(h_flex().flex_none().gap(6).items_center()
        .child(div().text_size(11).text_color(t.dim).child("Status"))
        .child(div().w(110).child(this.statusSelect(t))))
      .child(h_flex().flex_none().gap(4).items_center().flex_wrap()
        .child(div().text_size(11).text_color(t.dim).child("Assign to"))
        .children(OWNERS.map(([value, label]) => seg(t, `director-tickets-form-${value}`,
          value === "dev" && !dev.working && dev.terminal && !(dev.dim && dev.label)
            ? ticketIdentity(t, dev) : ownerLabel(t, value, label),
          form.assignee === value,
          value === "dev" && id ? dev.tip : null, (cx) => { form.assignee = value; cx.notify(); })))
        .when(Boolean(dev.dim && dev.label), row => row.child(ticketIdentity(t, dev).text_size(11).tooltip(dev.tip)))
        .when(Boolean(dev.working || dev.lead), row => row.child(ticketOwner(t, ticket.assignee, dev, false, true)))
        .children(workWarnings(t, dev)))
      .when(form.assignee === "dev" && Boolean(teamOf(this.teamRoot)?.members.length), el => el.child(this.teammateChoice(t, form)))
      .when((canPause || canForce) && form.status === ticket.status, (el) =>
        el.child(h_flex().flex_none().gap(4).items_center()
          .child(div().text_size(11).text_color(t.dim).child("On save"))
          .when(canPause, (row) => row.child(action("pause", ticket.paused_at ? "Resume" : "Pause",
            ticket.paused_at ? "Ask the lead to continue" : "Interrupt its dev and tell the lead to wait")))
          .when(canForce, (row) => row.child(action("force", "Force now", "Ask the lead to do this first")))))
      .when(Boolean(id), el => el.child(this.history(t, form)))
      .when(comments.length > 0, (el) => el.child(this.thread(t, comments)))
      .when(Boolean(id), (el) => el.child(h_flex().flex_none().items_center().gap(6)
        .child(div().flex_1().min_w(0).child(field("comment", form.comment, Textarea.new(form.comment), 52)))
        .when(required, (row) => row.child(div().text_size(11).text_color(t.ansi3).child("Required")))
        .when(!required, (row) => row.child(!comment || error || this.error
          ? disabledButton(t, "director-tickets-post", "Comment", error || (this.error ? this.locked : "Type a comment first"))
          : seg(t, "director-tickets-post", "Comment", false, "Post just this comment", (cx) => this.postComment(cx))))));
  }

  // Optional. Without a choice the lead picks who does it.
  teammateChoice(t, form) {
    const { members } = teamOf(this.teamRoot), current = teammate(this.teamRoot, form.member);
    // A teammate removed since, or one that came with a clone, stays visible until another is chosen.
    const shown = current && !members.includes(current) ? [...members, current] : members;
    const option = (id, name, icon, off) => {
      const key = "director-tickets-member-" + id, on = form.member === id;
      return smallButton(t, form, key, name, off && !on ? null : (_, cx) => { form.member = id; cx.notify(); }, "ghost", icon)
        .font_normal().border_color(on ? t.accent : t.border).text_color(on ? t.foreground : t.dim)
        .tooltip(off ? `${name} is off. Turn on “Gets work” on the Team page.` : id ? [name, current?.id === id ? current.role : teammate(this.teamRoot, id).role].filter(Boolean).join(" · ") : "The lead picks who does it");
    };
    return h_flex().flex_none().gap(4).items_start()
      .child(div().flex_none().h(buttonSize.small).flex().items_center().text_size(11).text_color(t.dim).child("Teammate"))
      .child(h_flex().id("director-tickets-members").flex_1().min_w(0).max_h(112).overflow_y_scroll().flex_wrap().gap(4)
        .child(option("", "Lead decides"))
        .children(shown.map(m => option(m.id, m.name, avatar(t, m, 16), m.active === false))));
  }

  activityBadge(t, ticket, live, compact = false) {
    const queued = queuedRequest(ticket);
    const request = queued && pill("queued", t.dim).tooltip(queued);
    if (expectsDev(ticket) && !TicketsPart.matchDev(ticket, live)) {
      const badge = this.starting(ticket)
        ? div().flex_none().text_size(11).text_color(t.ansi3).tooltip("Waiting for its dev to start")
          .when(!t.reducedMotion, el => el.loop("opacity", { from: 0.3, to: 1, period: 900 })).child("dev starting")
        : pill("dev stopped", t.dim).tooltip("Its dev is not running. Ask the lead, or move the ticket to review or todo.");
      return request ? h_flex().gap(4).items_center().flex_wrap().child(request).child(badge) : badge;
    }
    if (request) return request;
    if (ticket.assignee !== "user" && notSent(ticket) && !closed(ticket.status)) {
      return div().flex_none().text_size(11).text_color(t.dim)
        .tooltip("This request came with the project files, not from you in this Herdr: it is not sent to the lead")
        .child(compact ? "↛" : "not sent");
    }
    return null;
  }

  waitingBadge(t, ticket) {
    const waiting = ticket.waiting_on;
    const canceled = waiting.find((id) => this.byId.get(id)?.status === "canceled");
    if (canceled) return pill(`${canceled} canceled`, t.ansi1)
      .tooltip(`Remove the dependency or reopen ${canceled}`);
    const tip = [...new Set([...(ticket.depends_on || []), ...waiting])].map((id) => {
      if (id.startsWith("D-")) return `Decisions · ${id} · ${this.decisions.find(d => d.id === id)?.question || ""}`;
      const dep = this.byId.get(id);
      return dep ? `${id} · ${dep.title} (${dep.status})` : `${id} (unknown)`;
    }).join("\n");
    const more = waiting.length > 1 ? ` +${waiting.length - 1}` : "";
    return pill(`waits ${waiting[0]}${more}`, t.dim).tooltip(tip);
  }

  moveToTodoButton(t, id) {
    const disabled = this.locked;
    return iconButton(t, this, `director-tickets-${id}-todo`, "▶", disabled || "Move to todo", disabled ? null : (_, cx) => {
      cx.stop_propagation();
      if (!this.locked && this.byId.get(id)?.status === "backlog") this.save(id, { status: "todo", ifStatus: "backlog" }, cx);
    }).size(buttonSize.small).rounded(5).border_color(t.border).text_size(11).text_color(disabled ? t.dim : t.accent);
  }

  row(t, ticket, live) {
    const { id, status, title, detail, updated_at, paused_at } = ticket;
    const dev = ticketDev(t, ticket, live, this);
    const grouped = this.layout === "board";
    const narrow = (grouped && (!this.wide || (this.width < 920 && (ticket.ci || this.pendingDecision(ticket) || ticket.waiting_on?.length)))) || dev.held || dev.mismatch || (dev.lead && !grouped)
      || (expectsDev(ticket) && !dev.terminal && (ticket.waiting_on?.length || queuedRequest(ticket)));
    const badge = this.activityBadge(t, ticket, live, Boolean(ticket.waiting_on?.length));
    const progress = ticketProgress(ticket);
    const estimate = formatMinutes(ticket.estimate_min), spent = formatMinutes(ticket.spent_min);
    const count = ticket.comments?.length;
    const info = [estimate && `est ${estimate}`, spent && `Time in doing ${spent} (excluding pauses)`,
      count && `${count} comment${count > 1 ? "s" : ""}`, age(updated_at)].filter(Boolean).join(" · ");
    const tip = [title, detail, info, needsReason(status) && reasonText(ticket, this)].filter(Boolean).join("\n");
    const open = (_, cx) => this.startForm(ticket, cx);
    const row = (narrow ? v_flex().py(8).gap(4) : h_flex().items_center().h(grouped ? 48 : 32).gap(grouped ? 12 : 5))
      .id(`director-tickets-${id}-edit`).flex_none().px(grouped ? 16 : 8).border_b_1().border_color(t.divider)
      .when(grouped, el => el.text_size(type.control).bg(t.panel))
      .when(this.form?.ticket?.id === id, (el) => el.bg(t.selected))
      .when(!this.locked, (el) => {
        el.hover((s) => s.bg(t.hover));
        // The Inspector owns no focus handles: there a tab stop would do nothing.
        if (!this.directorFocus) return el.cursor_pointer().on_click(open);
        return pressable(t, this, el, `director-tickets-${id}-edit`, open, `Edit ${id} · ${title}`, 0);
      });
    const heading = narrow ? h_flex().items_center().gap(5) : row;
    heading
      .when(ticket.priority === "now", (el) => el.child(nowBadge(t)))
      .child(data(t, id, grouped ? 13 : 11).flex_none().text_color(t.muted))
      .when(grouped && status === "backlog", el => el.child(this.moveToTodoButton(t, id)))
      .when(ticket.kind === "investigation", el => el.child(pill(grouped ? "Investigation" : "INV", t.ansi5)
        .tooltip("Investigation · Markdown report")))
      .child(div().flex_1().min_w(0).truncate().tooltip(tip)
        .when(Boolean(paused_at) || closed(status), (el) => el.text_color(t.dim))
        .when(closed(status), (el) => el.line_through()).child(title))
      .when(Boolean(paused_at), (el) => el.child(div().text_color(t.ansi3).tooltip("Paused").child("Ⅱ")));
    const details = narrow ? h_flex().items_center().flex_wrap().gap(5) : row;
    const flagged = grouped && flaggedBadge(t, ticket);
    details.children(workWarnings(t, dev))
      .when(Boolean(this.pendingDecision(ticket)), el => el.child(this.decisionTag(t, ticket)))
      .when(Boolean(flagged), el => el.child(flagged))
      .when(Boolean(ticket.ci), el => el.child(TicketsPart.ciBadge(t, ticket, "row")))
      .when(Boolean(ticket.waiting_on?.length), (el) => el.child(this.waitingBadge(t, ticket)))
      .when(Boolean(badge), (el) => el.child(badge));
    const percent = () => div().flex_none().font_family(t.type?.data).text_size(11).text_color(t.doing)
      .tooltip(progressTip(ticket, dev)).child(`${progress}%`);
    if (grouped) {
      // Align metadata across rows. Below 700 px let it wrap under the title, including beside the drawer.
      const cell = (width, content) => {
        if (narrow && !content) return;
        details.child(h_flex().flex_none().items_center().text_size(11).text_color(t.dim)
          .when(!narrow, (el) => el.w(width)).when(Boolean(content), (el) => el.child(content)));
      };
      cell(dev.lead ? 208 : 108, ticketOwner(t, ticket.assignee, dev, true));
      cell(180, (estimate || spent) && h_flex().items_center().gap(5).tooltip(info)
        .when(Boolean(estimate), (line) => line.child(estimateLabel(t, estimate)))
        .when(Boolean(spent), (line) => line.child(div().text_color(overEstimate(ticket) ? t.ansi3 : t.dim)
          .child(`in doing ${spent}`))));
      cell(36, progress != null && percent());
      cell(52, count > 0 && commentBadge(t, count));
      return narrow ? row.child(heading).child(details) : row;
    }
    details
      .child(pill(status, statusColor(t, status)))
      .child(ticketOwner(t, ticket.assignee, dev))
      .when(progress != null, (el) => el.child(percent()))
      .when(progress == null && Boolean(estimate || spent), (el) => el.child(div().flex_none().text_size(11)
        .text_color(overEstimate(ticket) ? t.ansi3 : t.dim).tooltip(info).child(estimate ? `est ${estimate}` : spent)));
    return narrow ? row.child(heading).child(details) : row;
  }

  filters(t, seg, doneTip) {
    const view = this.view;
    const choice = (field, key, label, tip) => {
      const selected = view[field], on = selected.includes(key);
      return seg(t, `director-tickets-${field}-${key}`, label, on, tip, (cx) => this.setView({
        [field]: on ? selected.filter((item) => item !== key) : [...selected, key],
      }, cx));
    };
    const line = () => h_flex().flex_wrap().gap(8).items_center();
    return v_flex().flex_none().px(16).py(8).gap(8).bg(t.panel).border_b_1().border_color(t.divider)
      .child(line().children(STATUSES.map((s) => choice("columns", s, STATUS_LABEL[s], s === "done" ? doneTip : `Show or hide ${s} tickets`))))
      .child(line().children(OWNERS.map(([key, label]) => choice("owners", key, label, `Include tickets assigned to ${label}`)))
        .child(seg(t, "director-tickets-now", "Only NOW", view.onlyNow, "Show only priority tickets",
          (cx) => this.setView({ onlyNow: !view.onlyNow }, cx)))
        .child(seg(t, "director-tickets-paused", "Hide paused", view.hidePaused, "Exclude paused tickets",
          (cx) => this.setView({ hidePaused: !view.hidePaused }, cx)))
        .child(seg(t, "director-tickets-waiting", "Hide waiting", view.hideWaiting, "Exclude tickets waiting on dependencies",
          (cx) => this.setView({ hideWaiting: !view.hideWaiting }, cx))));
  }

  pendingDecision(ticket) {
    return this.pendingByTicket?.get(ticket.id);
  }

  decisionTag(t, ticket) {
    const d = this.pendingDecision(ticket);
    return badge(t, "Decision", t.action).bg(t.action + "20").tooltip(d.question);
  }

  cardMenu(t, ticket) {
    const id = ticket.id, key = `director-tickets-${id}-more`;
    const trigger = iconButton(t, this, key, "⋯", "Ticket actions", this.locked ? null : (_, cx) => {
      cx.stop_propagation();
      this.menuId = this.menuId === id ? null : id;
      this.menuMove = false;
      if (this.menuId) this.directorFocus.get("director-tickets-menu-edit").focus();
      cx.notify();
    }).size(buttonSize.small).text_color(t.muted).text_size(buttonSize.icon);
    const popup = Popup.new(key + "-popup", trigger).anchor("bottom_right");
    if (this.menuId !== id) return popup;
    const dismiss = cx => { this.menuId = null; cx.notify(); };
    const action = (name, label, run, icon) => button(t, this, "director-tickets-menu-" + name, label, (_, cx) => {
      cx.stop_propagation();
      dismiss(cx);
      run(cx);
    }, "ghost", icon).justify_start().on_key_down((e, cx) => {
      if (e.key !== "escape") return;
      cx.stop_propagation();
      dismiss(cx);
      this.directorFocus.get(key)?.focus();
    });
    const content = list => popup.content(v_flex().p(6).rounded(radius.card).shadow_md().bg(t.panel).border_1().border_color(t.stroke)
      .on_mouse_down("left", (_, cx) => cx.stop_propagation()).on_mouse_down_out((_, cx) => dismiss(cx)).child(list));
    const targets = STATUSES.filter(status => status !== ticket.status);
    if (this.menuMove) return content(menuList(key + "-statuses")
      .child(div().px(buttonSize.padding).py(4).text_size(12).text_color(t.muted).child(`Move ${id} to`))
      .children(targets.map(status => action("to-" + status, STATUS_LABEL[status], cx => {
        this.directorFocus.get(key)?.focus();
        this.requestMove(id, status, cx, key);
      }, div().size(8).flex_none().rounded_full().bg(statusColor(t, status))))));
    const d = this.pendingDecision(ticket);
    const list = menuList(key + "-options")
      .child(action("edit", "Edit ticket", cx => this.startForm(ticket, cx)))
      .child(action("comment", "Add comment", cx => {
        this.startForm(ticket, cx);
        this.form?.comment.focus();
      }))
      .child(action("move", "Move to…", cx => {
        this.menuId = id;
        this.menuMove = true;
        this.directorFocus.get("director-tickets-menu-to-" + targets[0]).focus();
        cx.notify();
      }))
      .when(Boolean(d), el => el.child(action("decision", "View decision", cx => {
        this.firstDecision = d.id;
        this.setView({ boardView: "decisions", showDecisions: this.view.showDecisions || d.status === "deferred" }, cx);
      })));
    return content(list);
  }

  // Board omits history. Only fetch it when multiple comments could obscure
  // the block reason, and keep the result across unchanged polling snapshots.
  readReason(ticket, cx) {
    this.loadingReason = true;
    const state = { updated: ticket.updated_at, text: null };
    this.reasons.set(ticket.id, state);
    cx.spawn(async cx => {
      const current = await this.readTicket(ticket.id).catch(() => null);
      this.loadingReason = false;
      if (this.reasons.get(ticket.id) !== state) return;
      if (!current) {
        this.reasons.delete(ticket.id);
        this.reasonRetryAt = Date.now() + REASON_RETRY_MS;
      }
      if (current?.status !== "blocked") return;
      const change = current.history?.slice().reverse().find(e => e?.field === "status" && e.to === "blocked");
      state.text = current.comments?.find(c => c.at === (change?.at || current.created_at))?.text;
      if (state.text) cx.notify();
    });
  }

  card(t, ticket, live, width) {
    const { id, title, detail, status } = ticket;
    const dev = ticketDev(t, ticket, live, this);
    const activity = this.activityBadge(t, ticket, live), flagged = flaggedBadge(t, ticket);
    const compact = width < 200, pad = compact ? 8 : 16, size = compact ? type.control : type.body;
    const dragging = this.drag?.active;
    // A press on a control of the card is the control's own, never the start of a drag.
    const own = control => div().flex_none().on_mouse_down("left", (_, cx) => cx.stop_propagation()).child(control);
    const el = card(t, this.form?.ticket?.id === id).id(`director-tickets-card-${id}`).relative().overflow_hidden().flex_none()
      .px(pad).py(12).gap(8).min_h(compact ? 132 : 152)
      .on_size_change(({ height }) => this.heights.set(id, height))
      .on_mouse_down("left", (e, cx) => this.pressCard(ticket, e, cx))
      .when(!dragging, row => row.tooltip(detail ? `${title}\n${detail}` : title))
      .when(!this.locked && !dragging, row => row.cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_, cx) => {
          // The release that ends a drag over the card it started on is not a click.
          if (this.dragged) this.dragged = false;
          else this.startForm(ticket, cx);
        }))
      .child(h_flex().gap(4).items_center().flex_wrap()
        .child(data(t, id).text_color(t.muted))
        .when(status === "backlog", row => row.child(own(this.moveToTodoButton(t, id))))
        .child(div().flex_1())
        .when(ticket.priority === "now", row => row.child(nowBadge(t)))
        .when(Boolean(this.pendingDecision(ticket)), row => row.child(this.decisionTag(t, ticket)))
        .child(own(this.cardMenu(t, ticket))))
      .child(v_flex().min_w(0).gap(0).text_size(size).font_semibold()
        .when(Boolean(ticket.paused_at) || closed(status), row => row.text_color(t.muted))
        .children(titleLines(title, width - pad * 2 - 2, size).map(line => div().min_w(0).truncate()
          .line_height("130%").when(closed(status), row => row.line_through()).child(line))))
      .child(div().flex_1());
    const badges = [...workWarnings(t, dev)];
    if (ticket.paused_at) badges.push(pill("PAUSED", t.attention));
    if (ticket.waiting_on?.length) badges.push(this.waitingBadge(t, ticket));
    if (activity) badges.push(activity);
    if (ticket.ci) badges.push(own(TicketsPart.ciBadge(t, ticket, "card")));
    if (flagged) badges.push(flagged);
    if (ticket.kind === "investigation") badges.push(pill("Investigation", t.review));
    if (badges.length) el.child(h_flex().gap(4).items_center().flex_wrap().children(badges));
    if (investigationReview(ticket) && !this.locked)
      el.child(own(TicketsPart.reportActions(t, this, this.root, ticket, cx => this.refresh(cx))).max_w("100%"));
    commentPreview(t, ticket, el, this);
    return ticketFooter(t, ticket, el, dev);
  }

  emptyMessage() {
    if (!this.items.length) return "No tickets yet.";
    if (!this.open.length && (this.layout === "panel" || !this.view.columns.some(closed)))
      return "No open tickets. Show done or canceled tickets to see them here.";
    if (!this.view.columns.length) return "Select a status to show tickets.";
    if (!this.view.owners.length) return "Select an assignee to show tickets.";
    return "No tickets match these filters.";
  }

  // The columns side by side, in logical pixels from the left of the viewport.
  columns() {
    const groups = ticketColumns(this.items, this.view), auto = this.view.boardWidth === "auto";
    const width = auto ? columnWidth(this.width, groups.size) : 300;
    let left = 16 - (auto ? 0 : this.scroll.get("horizontal").offset().x);
    return [...groups].map(([status, tickets]) => {
      const column = { status, tickets, left, width };
      left += width + 8;
      return column;
    });
  }

  cardHeight(id) {
    return this.heights.get(id) / (settings().zoom || 1) || 152;
  }

  // Column scroll handles stay mounted during writes. Positions use logical
  // pixels, including the actual heights of wrapped cards above the moved one.
  cardPosition(id) {
    for (const { status, tickets, left, width } of this.columns()) {
      let top = 52 - this.scroll.get(status).offset().y;
      for (const ticket of tickets) {
        if (ticket.id === id) return { left: left + 8, top, width: width - 16 };
        top += this.cardHeight(ticket.id) + 8;
      }
    }
  }

  // Called with the new tickets in place. before: where the card was drawn until now.
  animateMove(before, cx) {
    const { id, status } = this.savedMove;
    this.savedMove = null;
    const ticket = this.items.find(item => item.id === id);
    if (ticket?.status === status && this.byId.get(id)?.status !== status) this.glide(ticket, before, cx);
  }

  // Slide a card from where it was drawn to its place in the columns.
  glide(ticket, before, cx) {
    if (!before || !this.wide || !this.scroll || this.view.boardView !== "board" || this.reducedMotion) return;
    const after = this.cardPosition(ticket.id);
    if (!after) return;
    const move = this.move = { ticket, before, after, height: before.height || this.cardHeight(ticket.id) };
    cx.timer.after(32, cx => {
      if (this.move !== move) return;
      move.started = true;
      cx.notify();
      cx.timer.after(motionMs.move, cx => {
        if (this.move === move) { this.move = null; cx.notify(); }
      });
    });
  }

  /* Dragging a card to another column. Herdr has no drag between elements, so the viewport follows the pointer
   * from the press to the release, and only then. this.drag is the press, this.landing the card left where it was
   * dropped until its move is saved, refused or canceled. */
  pressCard(ticket, e, cx) {
    this.dragged = false;
    const at = e.local_position, box = e.bounds, zoom = settings().zoom || 1;
    if (!this.wide || !this.scroll || this.view.boardView !== "board" || !at || !(box?.width > 0)) return;
    this.drag = { id: ticket.id, ticket, from: ticket.status, start: e.position,
      grab: { x: at.x / zoom, y: at.y / zoom }, width: box.width / zoom, height: box.height / zoom };
    cx.notify();
  }

  pointDrag(e) {
    const zoom = settings().zoom || 1, at = e.local_position;
    if (!at || !e.bounds) return;
    Object.assign(this.drag, { x: at.x / zoom, y: at.y / zoom, bottom: e.bounds.height / zoom });
  }

  moveDrag(e, cx) {
    const drag = this.drag;
    if (!drag) return;
    // A release outside the window can leave only an unpressed move on return.
    if (e.pressed_button !== "left") return this.cancelDrag(cx);
    this.pointDrag(e);
    if (!drag.active) {
      if (Math.hypot(e.position.x - drag.start.x, e.position.y - drag.start.y) < DRAG_PX) return;
      drag.active = this.dragged = true;
      drag.refused = this.locked;
      this.menuId = this.move = null;
      // For Esc. A refused drag leaves the keyboard to the open form.
      if (!drag.refused) this.directorFocus.get("director-tickets-drag").focus();
      this.stepDrag(drag, cx);
    }
    // A redraw repaints the whole window. Draw the latest position, at most about 30 times a second.
    const wait = drag.drawnAt + DRAG_FRAME_MS - Date.now();
    if (drag.waiting) return;
    if (!(wait > 0)) { drag.drawnAt = Date.now(); cx.notify(); return; }
    drag.waiting = true;
    cx.timer.after(wait, cx => {
      if (this.drag !== drag) return;
      drag.waiting = false;
      drag.drawnAt = Date.now();
      cx.notify();
    });
  }

  // A pointer at rest sends no moves: scroll near the edges and notice a lost window from here.
  stepDrag(drag, cx) {
    cx.timer.after(DRAG_STEP_MS, cx => {
      if (this.drag !== drag) return;
      if (window.is_window_active()) drag.inWindow = true;
      else if (drag.inWindow) return this.cancelDrag(cx);
      const scrolled = !drag.refused && this.scrollDrag(drag);
      // The new offset is known after the next layout: draw once more to light up the column now under the pointer.
      if (scrolled || drag.scrolled) cx.notify();
      drag.scrolled = scrolled;
      this.stepDrag(drag, cx);
    });
  }

  // Scroll handles only reveal a whole child, so go one column or one card at a time.
  scrollDrag(drag) {
    const target = this.dropColumn(drag), columns = this.columns();
    if (!target) return false;
    const reveal = (handle, boxes, size, toEnd, toStart) => {
      let index = -1;
      if (toEnd) index = boxes.findIndex(([, end]) => end > size + 1);
      else if (toStart) boxes.forEach(([start], i) => { if (start < -1) index = i; });
      if (index >= 0) handle.scroll_to_item(index);
      return index >= 0;
    };
    const across = this.view.boardWidth !== "auto" && reveal(this.scroll.get("horizontal"),
      columns.map(c => [c.left, c.left + c.width]), this.width, drag.x > this.width - DRAG_EDGE, drag.x < DRAG_EDGE);
    const handle = this.scroll.get(target.status), size = handle.viewport_size().height;
    let top = -handle.offset().y;
    const cards = target.tickets.map(({ id }) => {
      const box = [top, top + this.cardHeight(id)];
      top = box[1] + 8;
      return box;
    });
    return reveal(handle, cards, size, drag.y > 52 + size - DRAG_EDGE, drag.y < 52 + DRAG_EDGE) || across;
  }

  // The column under the pointer. Each one owns half of the gap on either side.
  dropColumn({ x, y, bottom }) {
    if (!(x >= 0 && x <= this.width && y >= 0 && y <= bottom)) return null;
    return this.columns().find(c => x >= c.left - 4 && x < c.left + c.width + 4) || null;
  }

  dragPlace({ x, y, grab, width, height }) {
    return { left: x - grab.x, top: y - grab.y, width, height };
  }

  releaseDrag(e, cx) {
    const drag = this.drag;
    if (!drag) return;
    if (!drag.active) { this.drag = null; cx.notify(); return; } // a click
    this.pointDrag(e);
    const target = this.dropColumn(drag);
    if (drag.refused || this.locked || !target || target.status === drag.from) return this.cancelDrag(cx);
    this.drag = null;
    this.landing = { ticket: drag.ticket, ...this.dragPlace(drag) };
    this.requestMove(drag.id, target.status, cx);
  }

  cancelDrag(cx) {
    const drag = this.drag;
    this.drag = null;
    if (drag?.active && !drag.refused) this.putBack({ ticket: drag.ticket, ...this.dragPlace(drag) }, cx);
    cx.notify();
  }

  putBack(card, cx) {
    this.landing = null;
    this.glide(card.ticket, card, cx);
  }

  // The move is over once the tickets were read again, whatever the answer.
  land(cx) {
    if (!this.landing || this.prompt) return;
    this.landing = null;
    cx.notify();
  }

  // The tickets changed under a drag: keep the card up to date, or let go of a ticket that moved or left.
  followDrag(cx) {
    const drag = this.drag, current = drag && this.byId.get(drag.id);
    if (!drag) return;
    if (current?.id && current.status === drag.from) { drag.ticket = current; return; }
    if (drag.active && !drag.refused) {
      if (current?.id) {
        this.saveError = message(alreadyLeft(drag.id, drag.from));
        drag.ticket = current;
      } else this.closeNotice = `${drag.id} is no longer on this Board.`;
    }
    this.cancelDrag(cx);
  }

  // Both a drop and the card menu end here, then in the same save as the editor.
  requestMove(id, status, cx, back) {
    const ticket = this.byId.get(id);
    if (this.locked || !ticket?.id || ticket.status === status) return this.land(cx);
    if (commentRequired(ticket.status, status) || this.keepsRunning(ticket, status)) {
      this.startPrompt(ticket, status, back);
      cx.notify();
    } else this.save(id, { status, from: ticket.status }, cx);
  }

  // What the editor would ask before saving this status: a comment, a confirmation or both.
  startPrompt(ticket, status, back) {
    this.saveError = null;
    const prompt = this.prompt = { ticket, status, back, confirm: this.keepsRunning(ticket, status) };
    if (commentRequired(ticket.status, status)) {
      prompt.comment = InputState.new({ placeholder: "Comment", value: "" });
      prompt.comment.on("change", (_, cx) => cx.notify());
      prompt.comment.on("submit", (_, cx) => this.submitPrompt(cx));
      prompt.comment.focus();
    } else this.directorFocus.get("director-tickets-move-cancel").focus();
  }

  submitPrompt(cx) {
    const { ticket, status, comment, confirm } = this.prompt, text = comment?.value().trim();
    if (this.saving || this.error || (comment && commentError(text, ticket.status, status))) return;
    this.save(ticket.id, { status, from: ticket.status, ...(text && { comment: text }) }, cx, null, confirm);
  }

  closePrompt() {
    this.prompt?.comment?.blur();
    this.prompt?.comment?.release();
    this.prompt = null;
  }

  cancelPrompt(cx) {
    if (this.saving) return;
    const { back } = this.prompt;
    this.closePrompt();
    this.saveError = null;
    if (this.landing) this.putBack(this.landing, cx);
    if (back) this.directorFocus.get(back)?.focus();
    cx.notify();
  }

  movePrompt(t, live) {
    const prompt = this.prompt, { ticket, status, comment, confirm } = prompt, text = comment?.value() ?? "";
    const error = comment ? commentError(text, ticket.status, status) : null;
    const line = () => div().flex_none().min_w(0).max_w("100%").whitespace_normal();
    const failed = this.saveError || this.error;
    const dialog = v_flex().id("director-tickets-move-prompt").role("dialog").w(440).max_w("100%").max_h("100%").min_h(0)
      .overflow_y_scroll().rounded(radius.dialog).shadow_md().p(16).gap(12)
      .border_1().border_color(t.stroke).bg(t.panel).text_size(type.control)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        cx.stop_propagation();
        const typed = comment?.value() ?? "";
        if (!typed.trim() || prompt.discard === typed) return this.cancelPrompt(cx);
        prompt.discard = typed;
        cx.notify();
      })
      .child(line().text_size(type.section).font_semibold().child(`Move ${ticket.id} to ${STATUS_LABEL[status]}`))
      .child(div().flex_none().min_w(0).truncate().text_color(t.secondary).tooltip(ticket.title).child(ticket.title))
      .when(confirm, el => el.child(line().text_color(t.attention).child(this.closeQuestion(ticket, ticketDev(t, ticket, live, this)))))
      .when(Boolean(comment), el => el.child(div().id("director-tickets-move-comment").h(36).flex_none().px(8).flex().items_center()
        .rounded(radius.action).border_1().border_color(t.input).bg(t.tile).cursor_text()
        .child(Input.new(comment).h_full().w_full().text_size(type.control).text_color(text ? t.foreground : t.dim))))
      .when(Boolean(error), el => el.child(line().text_color(t.attention).child(error)))
      .when(Boolean(text && prompt.discard === text), el => el.child(line().text_color(t.attention).child(discardHint)))
      .when(Boolean(failed), el => el.child(line().text_color(t.danger).child(failed)))
      .child(h_flex().flex_none().flex_wrap().justify_end().gap(8)
        .child(button(t, this, "director-tickets-move-cancel", "Cancel", this.saving ? null : (_, cx) => this.cancelPrompt(cx)))
        .child(button(t, this, "director-tickets-move-save", this.saving ? "Saving…" : this.saveError ? "Retry" : confirm ? "Confirm" : "Move",
          this.saving || this.error || error ? null : (_, cx) => this.submitPrompt(cx), "primary")));
    return v_flex().absolute().inset_0().p(16).items_center().justify_center().bg(t.scrim)
      .on_mouse_down("left", (_, cx) => cx.stop_propagation()).on_click((_, cx) => cx.stop_propagation())
      .on_scroll_wheel((_, cx) => cx.stop_propagation()).child(dialog);
  }

  closeQuestion(ticket, dev) {
    return `Close ${ticket.id}? ${dev.label || "Its dev"} keeps running`;
  }

  // Nothing in Herdr can cover the pointer, so the lifted card has no tooltip or control of its own.
  liftedCard(t, { ticket, left, top, width, height }) {
    const compact = width < 200, pad = compact ? 8 : 16, size = compact ? type.control : type.body;
    const estimate = formatMinutes(ticket.estimate_min);
    return card(t, true).id("director-tickets-lifted").absolute().left(left).top(top).w(width).h(height)
      .overflow_hidden().px(pad).py(12).gap(8).shadow_lg().cursor_grabbing()
      .child(h_flex().h(buttonSize.small).flex_none().gap(4).items_center().child(data(t, ticket.id).text_color(t.muted))
        .child(div().flex_1()).when(ticket.priority === "now", row => row.child(nowBadge(t))))
      .child(v_flex().min_w(0).gap(0).text_size(size).font_semibold()
        .children(titleLines(ticket.title, width - pad * 2 - 2, size).map(line => div().min_w(0).truncate().line_height("130%").child(line))))
      .child(div().flex_1())
      .child(h_flex().flex_none().gap(8).items_center().text_size(12).text_color(t.secondary)
        .child(ownerLabel(t, ticket.assignee, OWNERS.find(([key]) => key === ticket.assignee)[1]))
        .when(Boolean(estimate) && !compact, row => row.child(estimateLabel(t, estimate))));
  }

  // Its place in the column, kept so that nothing moves under the pointer.
  ghostCard(t, ticket) {
    return div().id("director-tickets-ghost").flex_none().h(this.cardHeight(ticket.id)).px(16).py(12).rounded(radius.card)
      .border_1().border_dashed().border_color(t.stroke).opacity(0.6).child(data(t, ticket.id).text_color(t.muted));
  }

  // Why nothing can be dropped, beside the pointer.
  dragHint(t, text) {
    const { x, y } = this.drag;
    return div().id("director-tickets-drag-hint").absolute().left(Math.max(8, Math.min(x + 14, this.width - 268))).top(y + 18)
      .max_w(260).whitespace_normal().px(8).py(4).rounded(radius.action).shadow_md().bg(t.panel)
      .border_1().border_color(t.attention).text_size(12).text_color(t.attention).child(text);
  }

  movingCard(t, live) {
    const { before, after, started, ticket } = this.move;
    const pos = started ? after : before;
    const layer = v_flex().id("director-tickets-move-" + ticket.id).absolute().left(pos.left).top(pos.top).w(pos.width)
      .child(this.card(t, ticket, live, pos.width));
    transition(t, layer, "top", "move");
    transition(t, layer, "width", "move");
    return transition(t, layer, "left", "move");
  }

  board(t, live) {
    const groups = ticketColumns(this.items, this.view);
    const list = this.view.boardView === "list", stacked = list || !this.wide;
    // Auto splits the width left by the drawer between the columns, with no minimum and no
    // horizontal scroll: a scroller would size the row by its content and stop flex from shrinking.
    const auto = this.view.boardWidth === "auto";
    const board = (stacked ? v_flex().id(list ? "director-tickets-board-list" : "director-tickets-stack").overflow_y_scrollbar()
      : auto ? h_flex().id("director-tickets-board").w_full().overflow_hidden()
      : h_flex().id("director-tickets-board").overflow_x_scrollbar()).flex_1().min_h(0).min_w(0).items_stretch();
    if (stacked) board.track_scroll(this.scroll.get(list ? "list" : "stack"));
    else if (!auto) board.track_scroll(this.scroll.get("horizontal"));
    if (list) board.w_full().when(!auto, el => el.max_w(1060));
    board.px(16).pb(16).gap(8);
    const drag = !stacked && this.drag?.active && !this.drag.refused ? this.drag : null;
    const over = drag && !this.locked && this.dropColumn(drag)?.status;
    const away = drag?.id ?? (stacked ? null : this.landing?.ticket.id);
    const width = stacked ? (this.width || 400) - 32 : auto ? columnWidth(this.width, groups.size) : 300;
    const compact = width < 200;
    for (const [status, tickets] of groups) {
      const folded = stacked && (!tickets.length || this.collapsed.has(status));
      const working = status === "doing" && tickets.some(item => TicketsPart.matchDev(item, live)?.state === "working");
      const header = h_flex().id(`director-tickets-section-${status}`).h(list ? 40 : 52).px(compact ? 4 : 12)
        .gap(compact ? 4 : 8).flex_none().items_center().text_size(compact ? 13 : type.body)
        .when(stacked && tickets.length > 0, el => pressable(t, this, el.hover(s => s.bg(t.hover)), `director-tickets-section-${status}`,
          (_, cx) => {
            if (folded) this.collapsed.delete(status);
            else this.collapsed.add(status);
            cx.notify();
          }, `${STATUS_LABEL[status]}, ${folded ? "closed" : "open"}`, 0))
        .when(stacked, el => el.child(div().text_color(t.muted).child(folded ? "▸" : "▾")))
        .child(div().size(compact ? 7 : 10).flex_none().rounded_full().bg(statusColor(t, status)))
        .child(div().min_w(0).truncate().font_semibold().tooltip(STATUS_LABEL[status]).child(STATUS_LABEL[status]))
        .child(countPill(t, tickets.length).px(compact ? 4 : 8).py(2))
        .child(div().flex_1())
        .when(status === "backlog" || status === "todo", el => el.child(iconButton(t, this, "director-tickets-add-" + status,
          directorIcon(t, "plus"), "New ticket in " + STATUS_LABEL[status], this.locked ? null : (_, cx) => {
            cx.stop_propagation();
            this.startForm(null, cx, status);
          }).size(compact ? buttonSize.small : buttonSize.height)))
        .when(working, el => el.child(activitySignal(t, status).tooltip("Dev working")));
      const group = v_flex().id("director-tickets-group-" + status).bg(t.panel).rounded(radius.panel).overflow_hidden().child(header);
      if (stacked) group.flex_none().items_stretch();
      else if (auto) group.flex_1().flex_basis(0).min_w(0).min_h(0);
      else group.flex_none().w(300).min_h(0);
      if (!folded && list) group.children(tickets.map(ticket => this.row(t, ticket, live)));
      else if (!folded) group.child(v_flex().id(`director-tickets-column-${status}`).px(8).pb(8).gap(8).items_stretch()
        .when(stacked, el => el.flex_none())
        .when(!stacked, el => el.flex_1().min_h(0).min_w(0).track_scroll(this.scroll.get(status)).overflow_y_scrollbar())
        .children(tickets.map(ticket => ticket.id === away ? this.ghostCard(t, ticket) : !t.reducedMotion && this.move?.ticket.id === ticket.id
          ? div().flex_none().h(this.move.height)
          : this.card(t, ticket, live, width - 16)))
        .when(!tickets.length, el => el.child(div().p(12).text_color(t.muted).child("No tickets"))));
      // Only the status changes and the column keeps its order: light up all of it, never a position.
      if (drag && status !== drag.from) {
        group.relative().when(Boolean(this.locked), el => el.opacity(0.45))
          .child(transition(t, div().id("director-tickets-drop-" + status).absolute().inset_0().rounded(radius.panel)
            .border_2().border_color(t.action).bg(t.action + "18").opacity(over === status ? 1 : 0), "opacity", "hover"));
      }
      board.child(group);
    }
    if ([...groups.values()].some((items) => items.length)) return board;
    return v_flex().flex_1().min_h(0).min_w(0)
      .child(div().flex_none().px(8).py(5).text_size(11.5).text_color(t.dim).child(this.emptyMessage())).child(board);
  }

  header(t, seg, doneTip, { showTitle = true } = {}) {
    const board = this.layout === "board";
    if (board && this.view.boardView === "decisions") return this.decisionHeader(t);
    const count = board ? filterCount(this.view) : 0;
    const showDone = board ? this.view.columns.some(closed) : this.view.showDone;
    const toggleDone = (cx) => {
      if (!board) return this.setView({ showDone: !showDone }, cx);
      // The shortcut and the individual status filters share the same selection.
      const columns = STATUSES.filter((s) => closed(s) ? !showDone : this.view.columns.includes(s));
      this.setView({ columns }, cx);
    };
    const modal = this.decisionModal;
    const header = h_flex().id("director-tickets-header").flex_none().items_center().flex_wrap().gap(8);
    const inBoard = board && this.view.boardView === "board";
    const wake = board && this.watch && watchLabel(this.watch);
    const wakeTip = wake + "\nSettings → Tech lead → Wake on events";
    const wakeColor = wake && (this.watch.error ? t.danger : this.watch.pending && this.watch.enabled ? t.attention : null);
    // The other controls take about this much, a character 6 px and the dev slots 150. Without room for the wake
    // status, New ticket would wrap alone: the open count then carries its color and tooltip.
    const wakeFits = (this.panelWidth ?? Infinity) - 32 >= (inBoard ? 810 : 615) + (wake || "").length * 6 + (this.limit ? 150 : 0);
    const inCount = wake && !wakeFits;
    const countLabel = () => div().id("director-tickets-open").text_color((inCount && wakeColor) || t.secondary)
      .tooltip([this.path, inCount && wakeTip].filter(Boolean).join("\n")).child(`${this.open.length} open`);
    const busy = this.locked, add = cx => this.startForm(null, cx);
    if (!board) return header.px(8).py(8).border_b_1().border_color(t.divider)
      .child(countLabel().flex_1().min_w(0).truncate().text_size(12))
      .child(busy ? disabledButton(t, "director-tickets-new", "+ New", busy)
        : seg(t, "director-tickets-new", "+ New", true, "Add a ticket", add))
      .child(seg(t, "director-tickets-done", showDone ? "✓ Show done" : "Show done", showDone, doneTip, toggleDone))
      .when(this.owner?.openBoard, el => el.child(TicketsPart.decisionTab(t, this, "director-tickets-decisions-open",
        this.error ? "!" : this.items ? TicketsPart.decisionCount(this.decisions) : null,
        { click: () => this.owner.openBoard("decisions"), compact: true }).h(buttonSize.small)));

    header.p(16).gap(12)
      .when(showTitle, el => el.child(h_flex().items_center().gap(8).flex_none().child(directorMark(t))
        .child(div().text_size(type.title).font_bold().child("Director Board"))))
      .child(countLabel().text_size(type.control))
      .child(h_flex().flex_wrap().max_w("100%").bg(t.panel).rounded(radius.card).p(4)
        .children(["board", "list"].map(boardView => {
          const label = boardView === "board" ? "Board" : "List";
          const selected = this.view.boardView === boardView;
          return navTab(t, this, "director-tickets-view-" + boardView, label, selected, modal ? null : (_, cx) => {
            if (!selected) this.setView({ boardView }, cx);
          }).when(selected, el => el.bg(t.tile));
        })))
      .child(div().flex_1());
    return header
      .when(Boolean(wake && wakeFits), el => el.child(div().id("director-tickets-watch").min_w(0).truncate().text_size(12)
        .text_color(wakeColor || t.muted).tooltip(wakeTip).child(wake)))
      .when(inBoard, el => el.child(h_flex().id("director-tickets-width").items_center().gap(4)
        .child(div().text_size(12).text_color(t.muted).child("Board layout"))
        .children([["default", "Default", "Fixed-width columns"], ["auto", "Auto", "Fit columns to the window"]]
          .map(([boardWidth, label, tip]) => {
            const selected = this.view.boardWidth === boardWidth;
            return button(t, this, "director-tickets-width-" + boardWidth, label, (_, cx) => {
              if (!selected) this.setView({ boardWidth }, cx);
            }, "ghost").tooltip(tip).px(8).text_size(12).text_color(selected ? t.text : t.muted)
              .when(selected, el => el.bg(t.selected));
          }))))
      .child(button(t, this, "director-tickets-filters", `Filters · ${count}`, (_, cx) => {
        this.filtersOpen = !this.filtersOpen;
        cx.notify();
      }).tooltip("Show or hide board filters").when(this.filtersOpen || count > 0, el => el.border_color(t.action)))
      .child(button(t, this, "director-tickets-done", showDone ? "✓ Show done" : "Show done", (_, cx) => toggleDone(cx), "ghost")
        .tooltip(doneTip).text_color(showDone ? t.action : t.secondary))
      .child(button(t, this, "director-tickets-new", "New ticket", busy ? null : (_, cx) => add(cx), "primary", directorIcon(t, "plus", t.ink))
        .tooltip(busy || "Add a ticket"));
  }

  render(t, seg, live) {
    this.reducedMotion = t.reducedMotion;
    this.nextDevDeadline = Infinity;
    if (this.items?.some(ticket => ticket.ci)) this.nextDevDeadline = Date.now() + 60000;
    for (const ticket of this.open || []) {
      if (TicketsPart.matchDev(ticket, live)) this.binding(ticket).seen = true;
    }
    const board = this.layout === "board";
    const root = v_flex().id("director-tickets-panel").min_h(0).min_w(0);
    if (board) root.on_size_change(({ width, height }, cx) => {
      const zoom = settings().zoom || 1;
      const w = Math.round(width / zoom), h = Math.round(height / zoom);
      if (this.panelWidth === w && this.panelHeight === h) return;
      this.panelWidth = w;
      this.panelHeight = h;
      cx.notify();
    }).relative().size_full().overflow_hidden().font_family(t.type.ui).bg(t.backdrop).text_color(t.foreground).text_size(12.5);
    else root.flex_1();
    const note = (text, color) => div().p(10).text_size(12).text_color(color || t.dim).child(text);
    const editing = this.saving || this.form;
    const editor = () => this.saving ? note("Saving…") : this.editor(t, segment(this.form), live);
    if (!board && editing) return root.child(editor());
    const notice = (key, text, color, clear) => h_flex().flex_none().items_center().pr(8)
      .child(note(text, color).flex_1().min_w(0))
      .child(iconButton(t, this, "director-tickets-dismiss-" + key, directorIcon(t, "close"), "Dismiss", (_, cx) => { clear(); cx.notify(); }));
    if (this.closeNotice) root.child(notice("notice", this.closeNotice, t.ansi3, () => { this.closeNotice = null; }));
    const modal = this.decisionModal;
    if (!modal && (!editing || (board && this.view.boardView === "decisions")) && !this.prompt && this.saveError)
      root.child(notice("error", this.saveError, t.ansi1, () => { this.saveError = null; }));
    if (this.error && (!this.items || (!editing && !modal))) root.child(note(this.error, t.ansi1));
    if (!this.items) return this.error ? root : root.child(note("Loading tickets…"));

    const omitted = this.omitted ? ` (${this.omitted} older tickets omitted: director-ticket list --all)` : "";
    const header = this.header(t, seg, "Include done and canceled tickets" + omitted);
    // A wrapping toolbar can otherwise leave no viewport for decision cards.
    const scrollHeader = this.panelHeight < 300 || this.width < 260;
    const deciding = board && this.view.boardView === "decisions";
    if (!deciding) root.child(header);
    if (!board) {
      const shown = listTickets(this.items, this.view.showDone);
      return root.child(v_flex().id("director-tickets-list").flex_1().min_h(0).overflow_y_scrollbar()
        .children(shown.map((item) => this.row(t, item, live)))
        .when(!shown.length, (el) => el.child(note(this.emptyMessage()))));
    }

    if (!deciding && this.filtersOpen) root.child(this.filters(t, segment(this), "Show or hide done tickets" + omitted));
    // Measure the space left for tickets after the drawer has taken its share.
    const viewport = v_flex().id("director-tickets-viewport").flex_1().min_w(0).min_h(0).overflow_hidden()
      .on_size_change(({ width }, cx) => {
        const logical = Math.round(width / (settings().zoom || 1));
        if (this.width === logical) return;
        this.move = this.drag = this.landing = null;
        this.width = logical;
        this.wide = logical >= 700;
        cx.notify();
      }).child(deciding ? this.decisionPage(t, decisionSegment(seg), header, scrollHeader) : this.board(t, live));
    if (this.move && !t.reducedMotion) viewport.relative().child(this.movingCard(t, live));
    const drag = this.drag;
    if (drag) viewport.on_window_mouse_move((e, cx) => this.moveDrag(e, cx)).on_window_mouse_up("left", (e, cx) => this.releaseDrag(e, cx));
    if (drag?.active) {
      viewport.relative().track_focus(this.directorFocus.get("director-tickets-drag")).on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        cx.stop_propagation();
        this.cancelDrag(cx);
      });
      const refused = drag.refused || this.locked;
      if (!drag.refused) viewport.cursor_grabbing().child(this.liftedCard(t, { ticket: drag.ticket, ...this.dragPlace(drag) }));
      if (refused) viewport.child(this.dragHint(t, refused));
    } else if (this.landing) viewport.relative().child(this.liftedCard(t, this.landing));
    const form = this.form;
    root.child(h_flex().flex_1().min_w(0).min_h(0).items_stretch().child(viewport)
      .when(Boolean(this.form) && !modal, (el) => el.child(v_flex().id("director-tickets-drawer").flex_none().w(420).max_w("65%").min_w(280)
        .min_h(0).overflow_hidden().border_l_1().border_color(t.stroke).bg(t.panel)
        .when(!t.reducedMotion, drawer => transition(t, drawer.relative().left(form.entered ? 0 : 420), "left", "drawer"))
        .child(editor()))));
    if (this.prompt) root.child(this.movePrompt(t, live));
    if (modal) root.child(this.decisionDialog(t, decisionSegment(seg), this.decisionDraft));
    if (this.confirmation && !modal) root.child(transition(t, toast(t, "Decision sent").id("director-tickets-sent").absolute().right(16).bottom(16)
      .opacity(this.confirmation.visible || t.reducedMotion ? 1 : 0), "opacity", "confirm"));
    return root;
  }
}
