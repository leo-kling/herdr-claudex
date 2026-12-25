// Tickets without a view: read the board, sort and filter it, build and send changes, merge an open form, and the small
// pieces every ticket screen draws. The board and list are in tickets.js, the open ticket in ticket-page.js and the
// decisions in decisions.js. This file imports none of them.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { createHash } from "crypto";
import { exec, appHome, props, readTextFile, terminals } from "herdr";
import { agentIdentity, boardPages, buttonSize, devEngine, devTerminalName, radius, shareWork, validDevSlug } from "./director.js";
import { acpName, isAcp, agentTile, avatar, data, directorIcon, engineIcon, paneIcon, navTab, progressBar, smallButton, statusPillColor } from "./components.js";
import { teammate } from "./team.js";
import { openEditor } from "./editor.js";

export const OWNERS = [["lead", "Lead"], ["dev", "Dev"], ["user", "You"]];
export const STATUSES = ["backlog", "todo", "doing", "blocked", "review", "done", "canceled"];
export const STATUS_LABEL = { backlog: "Backlog", todo: "To do", doing: "Doing", blocked: "Blocked", review: "In review", done: "Done", canceled: "Canceled" };
export const PRIORITIES = ["now", "high", "medium", "low"];
export const PRIORITY_LABEL = { now: "Now", high: "High", medium: "Medium", low: "Low", none: "No priority" };
export const closed = (status) => status === "done" || status === "canceled";
export const needsReason = (status) => status === "blocked" || status === "canceled";
const LIST_ORDER = { blocked: 0, review: 1, doing: 2, todo: 3, backlog: 4, done: 5, canceled: 5 };
const FULL_READ_MS = 30000;
export const message = (e) => String(e?.message ?? e).slice(0, 200);
const norm = (p) => String(p || "").replace(/\/+$/, "");
export const termState = (t) => (typeof t?.status === "string" ? t.status : t?.status?.state) || null;

export function ticketView(view) {
  const owners = OWNERS.map(([key]) => key);
  // Old views stored only visible columns. Remember the migration even if both new columns are hidden.
  const selected = Array.isArray(view?.columns) ? view.columns : null;
  return {
    // The page of the Board tab. The Board itself has two layouts, board and list.
    boardView: view?.boardView === "list" || boardPages.includes(view?.boardView) ? view.boardView : "board",
    // The layout the Board tab returns to from another page.
    ticketsView: (["board", "list"].includes(view?.boardView) ? view.boardView : view?.ticketsView) === "list" ? "list" : "board",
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

export function loadView(key) {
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
export function formComment(form) {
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
export function filterCount({ columns, owners, onlyNow, hidePaused, hideWaiting }) {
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
  if (changes.depends_on !== undefined) by.push(`--depends-on=${[changes.depends_on || []].flat().join(",") || "none"}`);
  if (changes.priority !== undefined) by.push("--priority", changes.priority || "none");
  // The color goes with the name, so a name that ends like a color or reads "none" stays a name.
  if (changes.labels?.length) for (const { name, color } of changes.labels) by.push(`--label=${name}:${color}`);
  else if (changes.labels) by.push("--label", "none");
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
  if (changes.paused != null) args.push("--paused", changes.paused ? "yes" : "no");
  if (changes.paused !== true) args.push("--queue", queue);
  return args;
}

/* Saving one property at a time, for one ticket or several. The new value shows at once, over the last board read, until a
 * read that started after the command replaces it. Commands run one after the other in the order asked.
 * view: { root, error, readTicket(id), refresh(cx), tell({ text, action, failed }, cx), confirmChange(ids, patch, cx),
 * showFailed([{ id, reason }], cx) }, and changes and undoing kept here.
 * patch: status, priority, assignee with member, labels, estimate_min, depends_on, kind, title, detail, paused or ci. comment
 * is the reason that goes with a status, confirmed that the user let a live dev run on. */
const EMPTY = { detail: "", depends_on: [], labels: [], kind: "change" };
const valueOf = (ticket, key) => key === "paused" ? Boolean(ticket.paused_at)
  : key === "ci" ? { revision: ticket.ci?.revision ?? "", pr: ticket.ci?.pr ?? "" }
  : key === "labels" ? (Array.isArray(ticket.labels) ? ticket.labels : []).map(label => String(label?.name).toLowerCase())
  : ticket[key] ?? EMPTY[key] ?? null;
const sameValue = (key, a, b) => JSON.stringify(valueOf(a, key)) === JSON.stringify(valueOf(b, key));
const properties = patch => Object.keys(patch).filter(key => !["comment", "confirmed"].includes(key));

// The ticket once a change is made, with what director-ticket changes along with it.
export function changed(ticket, patch) {
  const { comment, confirmed, paused, ci, ...values } = patch, next = { ...ticket, ...values };
  const pause = on => { next.paused_at = on ? ticket.paused_at || new Date(Date.now()).toISOString() : null; };
  if (ci) next.ci = { ...ticket.ci, ...ci };
  if (paused != null) pause(paused);
  if (patch.priority === "now") {
    if (!patch.status && ["backlog", "blocked"].includes(ticket.status)) next.status = "todo";
    pause(false);
  }
  if (next.status === "backlog" || next.status === "blocked" || closed(next.status)) {
    pause(false);
    if (next.status !== "done" && ticket.priority === "now" && patch.priority === undefined) next.priority = null;
  }
  if (next.assignee !== "dev") next.member = null;
  return next;
}
export const shownTicket = (view, ticket) => (view.changes ?? []).reduce((shown, change) =>
  change.id === ticket.id ? changed(shown, change.patch) : shown, ticket);
// The properties still on their way, drawn muted.
export const savingKeys = (view, id) => new Set((view.changes ?? []).filter(c => c.id === id && !c.out).flatMap(c => properties(c.patch)));

// Closing a ticket does not stop its live dev: the user confirms that first.
export function keepsRunning(view, ticket, status) {
  return Boolean(closed(status) && !closed(ticket.status) && ticket.dev
    && devTerminal(ticket.dev, view.root, terminals(), ticket.dev_instance));
}

// Why a property cannot change, to say it before trying. null when it can.
export function changeRefused(ticket, patch) {
  if (closed(ticket.status) && patch.priority === "now") return "Reopen it before Force now";
  if (closed(ticket.status) && patch.paused != null) return "Reopen it before pausing or resuming it";
  if (patch.paused && ["backlog", "blocked"].includes(ticket.status)) return `A ${ticket.status} ticket cannot be paused`;
  if (patch.kind === "change" && investigationReview(ticket)) return "Use Implement to approve a change";
  return null;
}

const ownerName = (view, { assignee, member }) => assignee === "dev" && member
  ? teammate(view.teamRoot, member)?.name || member : OWNERS.find(([key]) => key === assignee)?.[1] ?? "someone";
const valueWords = (view, ticket, key) => key === "status" ? STATUS_LABEL[ticket.status]
  : key === "priority" ? PRIORITY_LABEL[ticket.priority ?? "none"] : ["assignee", "member"].includes(key) ? ownerName(view, ticket) : null;
const PROPERTY = { assignee: "owner", member: "owner", estimate_min: "estimate", depends_on: "dependencies", ci: "CI target", detail: "description" };
const propertyName = key => PROPERTY[key] ?? key;

function changeWords(view, count, id, patch) {
  const what = count === 1 ? id : `${count} tickets`, [key] = properties(patch), ticket = { ...patch };
  if (key === "status") return `${what} moved to ${STATUS_LABEL[patch.status]}`;
  if (key === "assignee" || key === "member") return `${what} assigned to ${ownerName(view, ticket)}`;
  if (key === "paused") return `${what} ${patch.paused ? "paused" : "resumed"}`;
  if (key === "priority") return patch.priority === "now" ? `${what} forced now` : `${what} set to ${patch.priority ? PRIORITY_LABEL[patch.priority].toLowerCase() + " priority" : "no priority"}`;
  return `${what}: ${propertyName(key)} changed`;
}

// "Mia changed T-6 to Review". Titles and descriptions changed by the lead are not in the history: never name a wrong author.
function movedWords(view, ticket, key) {
  const entry = (Array.isArray(ticket.history) ? ticket.history : []).findLast(e => e?.field === key);
  const by = entry && JSON.stringify(entry.to) === JSON.stringify(ticket[key] ?? null) ? entry.by : null;
  const who = by === "dev" ? ownerName(view, { assignee: "dev", member: ticket.member }) : by ? OWNERS.find(([k]) => k === by)?.[1] : null;
  const value = valueWords(view, ticket, key);
  return value ? `${who ?? "Someone"} changed ${ticket.id} to ${value}` : `${who ?? "Someone"} changed the ${propertyName(key)} of ${ticket.id}`;
}

// before: the values the user saw when choosing. seen: the whole ticket, for one that is not on the board.
export function changeTickets(view, ids, patch, cx, { seen } = {}) {
  if (view.error) return;
  const batch = { patch, changes: [], results: [] };
  for (const id of ids) {
    const read = seen ?? view.byId?.get(id);
    if (!read?.id) continue;
    const before = shownTicket(view, read), refused = changeRefused(before, patch);
    if (refused) batch.results.push({ id, error: new Error(refused) });
    else if (patch.comment || !properties(patch).every(key => sameValue(key, before, changed(before, patch))))
      batch.changes.push({ id, patch, before, batch,
        terminal: patch.paused ? devTerminal(before.dev, view.root, terminals(), before.dev_instance) : null });
  }
  if (!batch.changes.length && !batch.results.length) return;
  start(view, batch, cx);
}

function start(view, batch, cx) {
  batch.left = batch.changes.length;
  (view.changes ??= []).push(...batch.changes);
  view.undoing = null;
  cx.notify();
  if (!batch.left) return finish(view, batch, cx);
  if (view.savingChanges) return;
  view.savingChanges = true;
  cx.spawn(async cx => {
    try {
      let change;
      while (change = view.changes.find(c => !c.out)) {
        let error = null;
        try { await saveChange(view, change); } catch (e) { error = e; }
        settle(view, change, error, cx);
      }
    } finally { view.savingChanges = false; }
  });
}

function settle(view, change, error, cx) {
  const { batch } = change, saved = Boolean(change.out);
  if (!saved) {
    // What was asked on top of a refused value goes with it.
    const lost = view.changes.filter(c => c === change || (!c.out && c.id === change.id
      && properties(c.patch).some(key => properties(change.patch).includes(key))));
    view.changes = view.changes.filter(c => !lost.includes(c));
    for (const c of lost) if (c !== change) { c.batch.results.push({ id: c.id, dropped: true }); if (!--c.batch.left) finish(view, c.batch, cx); }
  }
  batch.results.push({ id: change.id, change, saved, error });
  if (!--batch.left) finish(view, batch, cx);
  view.refresh(cx);
  cx.notify();
}

function finish(view, batch, cx) {
  const { patch, results } = batch, saved = results.filter(r => r.saved), failed = results.filter(r => r.error);
  if (batch.undo) {
    const words = !failed.length ? "Change undone" : failed.every(r => r.error.code === 4)
      ? `${failed.map(r => r.id).join(", ")} changed since, so nothing was undone there` : `Not undone: ${message(failed[0].error)}`;
    return view.tell({ text: words, failed: failed.length > 0 }, cx);
  }
  if (!saved.length && !failed.length) return;
  if (failed.length === 1 && results.length === 1) {
    const [{ id, error }] = failed;
    if (error.confirm) return view.confirmChange([id], patch, cx);
    return view.tell({ text: error.current ? message(error) : saved.length ? message(error) : `${id} was not changed: ${message(error)}`, failed: true,
      ...(error.current && { action: { label: "Overwrite", run: cx => changeTickets(view, [id], patch, cx, { seen: error.current }) } }) }, cx);
  }
  const left = saved.flatMap(r => r.change.out.unresolved_decisions ?? []);
  const words = (saved.length ? changeWords(view, saved.length, saved[0].id, patch) : "Nothing changed")
    + (failed.length ? ` · ${failed.length} failed` : "") + (left.length ? ` · Still unresolved: ${left.join(", ")}` : "");
  const undoing = failed.length ? null : undoBatch(saved.map(r => r.change));
  view.undoing = undoing;
  view.tell({ text: words, failed: failed.length > 0, action: failed.length
    ? { label: "Show", run: cx => view.showFailed(failed.map(r => ({ id: r.id, reason: message(r.error) })), cx) }
    : undoing && { label: "Undo", run: cx => { if (view.undoing === undoing) start(view, undoing, cx); } } }, cx);
}

/* The changes that put the previous values back, each with the revision its command returned: anything written since refuses it.
 * null when that would not restore the ticket exactly: Force now, a pause, a status that needs a reason, or a level or pause
 * that the change cleared too. */
function undoBatch(changes) {
  const batch = { undo: true, patch: {}, results: [], changes: [] };
  for (const { id, patch, before, out } of [...changes].reverse()) {
    const keys = properties(patch), next = changed(before, patch);
    const along = ["status", "priority", "paused"].filter(key => !keys.includes(key) && !sameValue(key, before, next));
    if (!out.revision || along.length || patch.priority === "now" || patch.paused != null || patch.ci
      || (keys.includes("priority") && before.priority === "now") || (keys.includes("status") && needsReason(before.status))) return null;
    const back = Object.fromEntries(keys.map(key => [key, before[key] ?? EMPTY[key] ?? null]));
    if (keys.includes("assignee") && back.assignee === "dev") back.member = before.member ?? null;
    batch.changes.push({ id, patch: back, before: next, batch, revision: out.revision, notify: out.notify });
  }
  return batch.changes.length ? batch : null;
}
// Once the lead picked up the message of a change, taking the change back would leave it with a wrong one.
export const canUndo = view => Boolean(view.undoing?.changes.every(({ id, notify }) => {
  const ticket = view.byId?.get(id);
  return !notify || !ticket || ticket.notify_rev !== notify.revision || ticket.notify_lead === notify.kind;
}));

// One change is one conditional set. After a lost race it is sent once more, unless the property itself moved.
async function saveChange(view, change) {
  const { id, patch, before, revision, terminal } = change, { confirmed, ...values } = patch, keys = properties(patch);
  const send = ifRevision => saveTicket(view.root, id, { ...values, ifRevision }, terminal, { onSaved: out => { change.out = out ?? {}; } });
  if (revision) return send(revision);
  let current = await view.readTicket(id);
  for (let again = false; ; again = true) {
    const moved = keys.find(key => !sameValue(key, before, current));
    if (moved && !patch.comment && keys.every(key => sameValue(key, current, changed(before, patch)))) { change.out = {}; return; }
    if (moved) throw Object.assign(new Error(movedWords(view, current, moved)), { current });
    if (!confirmed && keepsRunning(view, current, patch.status)) throw Object.assign(new Error("Its dev is still running"), { confirm: true });
    try { return await send(current.revision); } catch (e) {
      if (e.code !== 4 || change.out) throw e;
      const latest = await view.readTicket(id);
      if (latest.revision === current.revision) throw e;
      if (again) throw new Error("it changed meanwhile, try again");
      current = latest;
    }
  }
}
// Call with what was saved when a board read started, once that read is on screen: it holds those values.
export const savedChanges = view => (view.changes ?? []).filter(change => change.out);
export function forgetChanges(view, seen) { if (view.changes) view.changes = view.changes.filter(change => !seen.includes(change)); }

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
  const match = matchDev({ dev, dev_instance: instance }, liveDevs(root, list));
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

export const day = d => `${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[d.getMonth()]} ${d.getDate()}`;
export function age(iso, relative = false) {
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

export function watchLabel(watch) {
  if (watch.error) return "Event queue unavailable";
  const pending = `${watch.pending} pending event${watch.pending === 1 ? "" : "s"}`;
  const last = watch.last_woken ? " · lead woken " + age(watch.last_woken * 1000, true) : "";
  return (watch.enabled ? "" : "Wake off · ") + pending + last;
}

export const statusColor = (t, status) => status === "todo" ? t.text : statusPillColor(t, status);
export const pill = (text, color, icon) => div().flex_none().text_size(10.5).text_color(color)
  .px(5).rounded(5).border_1().border_color(color)
  .when(Boolean(icon), el => el.flex().items_center().gap(4).child(icon)).child(text);
export const nowBadge = (t) => div().flex_none().px(5).rounded(5).text_size(10.5)
  .font_semibold().bg(t.primary).text_color(t.ink).child("NOW");
export const disabledButton = (t, id, label, tip) => h_flex().id(id).h(buttonSize.small).px(buttonSize.smallPadding).flex_none().items_center().rounded(5)
  .border_1().border_color(t.border).text_size(11).text_color(t.dim).opacity(0.6).tooltip(tip).child(label);

// A later comment can follow the reason. Fall back to it until the full ticket is read.
export const reasonText = (ticket, view) => view.reasons.get(ticket.id)?.text || ticket.comments?.at(-1)?.text;

export function commentPreview(t, ticket, el, view) {
  const comments = ticket.comments;
  if (!needsReason(ticket.status) || !comments?.length) return el;
  const text = reasonText(ticket, view);
  const line = text.split(/[\r\n]/, 1)[0];
  const color = ticket.status === "blocked" ? t.attention : t.muted;
  return el.child(h_flex().min_w(0).gap(4).items_center().text_color(color)
    .tooltip(text).child("◇").child(div().min_w(0).truncate().text_size(13).text_color(color).child(line)));
}

export function ticketDev(t, ticket, live, view) {
  const slug = ticket?.dev;
  const terminal = matchDev(ticket, live);
  const number = devNumber(terminal?.number) ?? devNumber(ticket?.dev_number);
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

export function workWarnings(t, dev) {
  const warnings = [];
  if (dev.mismatch) warnings.push(pill(`Dev working on a ${dev.owner} ticket`, t.ansi3).tooltip(dev.tip));
  if (dev.held) warnings.push(pill("still working", t.ansi3)
    .tooltip("The dev is still working. The interrupt may have failed."));
  return warnings;
}

export function progressTip(ticket, dev) {
  const when = age(ticket.progress_at, true);
  const reporter = ticket.progress_by === "lead" ? "Lead" : dev.label || "the dev";
  return `Reported by ${reporter}` + (when ? ` ${when}` : "");
}

export const commentBadge = (t, count) => pill(`💬 ${count}`, t.dim).tooltip(count === 1 ? "1 comment" : `${count} comments`);

export function flaggedBadge(t, ticket) {
  const flags = ticket.comments?.filter(c => c?.by === "lead" && typeof c.text === "string" && c.text.startsWith("Flagged:"));
  return flags?.length ? pill("Flagged", t.ansi3).tooltip(flags.map(c => c.text).join("\n")) : null;
}

export function estimateLabel(t, estimate) {
  return h_flex().flex_none().items_center().gap(4).text_color(t.secondary)
    .child(directorIcon(t, "clock", t.secondary, 16))
    .child(div().text_size(13).child(`Est. ${estimate}`));
}

export function ticketFooter(t, ticket, el, dev) {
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

export function ownerLabel(t, assignee, label) {
  const icon = assignee === "user" ? div().size(8).rounded_full().flex_none().bg(t.working)
    : paneIcon(t, assignee === "lead" ? "lead" : "team");
  return label ? h_flex().flex_none().items_center().gap(4).child(icon).child(label) : icon;
}

export function ticketIdentity(t, dev) {
  const engine = dev.terminal?.engine, { member } = dev;
  if (member && !(dev.number && dev.terminal && !dev.dim)) return h_flex().min_w(0).items_center().gap(4).child(avatar(t, member, 20))
    .child(div().min_w(0).truncate().text_color(dev.dim && dev.displayLabel ? t.dim : t.text)
      .child([member.name, dev.displayLabel].filter(Boolean).join(" · ")));
  if (!dev.number && !engine) return ownerLabel(t, "dev", "Dev");
  if (dev.number && dev.terminal && !dev.dim) return agentTile(t, dev.number, 20, { engine, member }).gap(4);
  return h_flex().items_center().gap(4).child(engineIcon(t, engine))
    .child(div().text_color(dev.dim ? t.dim : t.text).child(dev.displayLabel || "Dev"));
}

export function ticketOwner(t, assignee, dev, showName = false, editor = false) {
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

export const expectsDev = ticket => ticket.status === "doing" && ticket.assignee === "dev" && !ticket.paused_at && ticket.dev;

export function queuedRequest(ticket) {
  if (closed(ticket.status)) return pendingClose(ticket) ? "Waiting for the lead to wrap it up" : null;
  return !ticket.paused_at && ticket.notify_queued && ["new", "now", "reopen", "implement"].includes(ticket.notify_lead)
    ? "Waiting for the lead to pick it up" : null;
}

export const investigationReview = ticket => ticket?.kind === "investigation" && ticket.status === "review";

// Compare the values as displayed, so optional defaults do not count as edits.
export function editorFields(ticket) {
  return {
    title: ticket.title, detail: ticket.detail ?? "", estimate: String(ticket.estimate_min ?? ""),
    dependsOn: ticket.depends_on?.join(", ") ?? "", kind: ticket.kind ?? "change",
    status: ticket.status, assignee: ticket.assignee, member: ticket.member ?? "",
    revision: ticket.ci?.revision ?? "", pr: ticket.ci?.pr ?? "",
  };
}

export const fieldName = { estimate: "estimate_min", dependsOn: "depends_on", revision: "ci.revision", pr: "ci.pr" };
export const fieldLabel = field => ({ estimate_min: "estimate", depends_on: "dependencies",
  "ci.revision": "CI revision", "ci.pr": "CI pull request", member: "teammate" })[field] || field;
const draftValue = (form, key) => typeof form[key] === "string" ? form[key] : form[key].value();
// A new ticket has no CI fields or comment.
export const formDirty = form => Boolean(form.action || form.comment?.value())
  || Object.entries(form.ticket ? editorFields(form.ticket) : form.blank)
    .some(([key, value]) => form[key] != null && draftValue(form, key) !== value);
export const formState = form => JSON.stringify([form.action, form.comment?.value(),
  ...Object.keys(form.blank).map(key => form[key] != null && draftValue(form, key))]);
export const alreadyLeft = (id, status) => new Error(`${id} already left the ${status}. Nothing was changed.`);
export const discardHint = "Discard changes? Press Esc again to discard them.";

export function mergeForm(form, current) {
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

export function conflictAuthors(form, current) {
  if (!form.conflicts.size) return;
  const history = Array.isArray(current.history) ? [...current.history].reverse() : [];
  for (const key of form.conflicts.keys()) {
    const entry = history.find(e => e?.field === (fieldName[key] || key));
    // Lead title and detail edits are not logged. Never credit an older user edit.
    const by = entry && JSON.stringify(entry.to) === JSON.stringify(current[entry.field]) ? entry.by : null;
    form.conflicts.set(key, OWNERS.find(([k]) => k === by)?.[1] || "someone else");
  }
}

export function activeConflicts(form) {
  if (!form.conflicts.size) return [];
  const fields = editorFields(form.ticket);
  return [...form.conflicts.keys()].filter(key => draftValue(form, key) !== fields[key]);
}

// Both a poll and a failed conditional write can uncover conflicting edits.
export function overwriteKey(form) {
  const keys = activeConflicts(form);
  return keys.length ? JSON.stringify(keys.map(key => [key, draftValue(form, key)])) : null;
}

// Same look as FilesPart.seg, with the keyboard support of the shared buttons. view owns the focus handles.
export const segment = view => (t, id, label, on, tip, action) =>
  smallButton(t, view, id, label, (_, cx) => action(cx), "ghost").font_normal()
    .border_color(on ? t.accent : t.border).text_color(on ? t.foreground : t.dim)
    .when(Boolean(tip), el => el.tooltip(tip));
export const reportControls = id => ["report", "implement", "confirm-implement", "cancel-implement"]
  .map(name => `director-tickets-${id}-${name}`);

// flex_wrap moves whole items. Bound the text too, including the node inside a segment,
// so GPUI can wrap even a single long path and grow the button to fit all lines.
export const decisionText = () => div().min_w(0).max_w("100%").whitespace_normal();

export function ciBadge(t, ticket, location) {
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
  return ciLink(t, indicator, link);
}

export function ciLink(t, el, link) {
  // Ticket contents can arrive with a checkout. Only open GitHub links, on explicit click.
  if (typeof link === "string" && /^https:\/\/github\.com\/[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_./?=&:#-]+$/.test(link))
    el.cursor_pointer().hover(s => s.bg(t.hover)).on_click((_e, cx) => {
      cx.stop_propagation();
      cx.spawn(() => exec("python3", ["-I", "-m", "webbrowser", "-t", link], { timeout: 5000 }));
    });
  return el;
}

export function reportActions(t, host, root, ticket, onDone, disabled = "", view = host) {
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

export function liveDevs(root, devs, statusOf = () => null) {
  const live = new Map();
  for (const d of devs) {
    const slug = projectSlug(d, root);
    if (!slug) continue;
    const engine = devEngine(d, statusOf(d)), state = termState(d);
    // Don't pick an arbitrary address if more than one live terminal claims the same slug.
    live.set(slug, live.has(slug) ? null : {
      slug, address: d.address, name: d.name, created: d.created_ms, instance: d.labels["director.instance"],
      state, engine, task: d.labels["director.task"],
      number: devNumber(d.labels["director.number"]), member: d.labels["director.member"],
    });
  }
  return live;
}

export function matchDev(ticket, live) {
  if (closed(ticket?.status)) return null;
  const dev = ticket?.dev && live?.get(ticket.dev);
  return dev && (!ticket.dev_instance || ticket.dev_instance === dev.instance) ? dev : null;
}

// Terminal labels are strings, ticket numbers are integers.
export function devNumber(value) {
  if (typeof value === "string" && /^[1-9]\d*$/.test(value)) value = Number(value);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

// What waits for the user. The lead's own choices never count: they can be read any time.
export function decisionCount(decisions) {
  return decisions.filter(d => d.status === "open").length;
}

// The same rule wherever this tab shows: highlighted only when a question waits for the user, plain otherwise.
// count is null until the first read and "!" when tickets cannot be read.
export function decisionTab(t, view, id, count, { active = false, click, compact } = {}) {
  const waiting = count > 0;
  const tip = count === "!" ? "Cannot read tickets. Open Director Board"
    : waiting ? count === 1 ? "1 decision needs you" : `${count} decisions need you`
    : count === 0 ? "Decisions · Nothing needs you" : "Decisions";
  return navTab(t, view, id, "Decisions", active, click, count === "!" ? "!" : null,
    { icon: directorIcon(t, "choice", waiting ? t.action : active ? t.text : t.secondary), compact, waiting })
    .tooltip(tip).accessibility_label(tip.startsWith("Decisions") ? tip : "Decisions · " + tip);
}
