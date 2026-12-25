// Overview: the lead and Dev Team headers, the dev list, its cards and notes.
// view is the main class's instance. Never import main.js.
import { div } from "gpui-kit";
import { h_flex, v_flex, Textarea } from "gpui-base";
import { ago, tok, usageLimits, usageLine, usageVerdict } from "./terms.js";
import { panes, terminals, props, settings, setShared, openOverlay, closeOverlay } from "herdr";
import { acpAgents, agentTile, avatar, card, chip, countPill, data, directorMark, emptyState, engineIcon, hover, paneBanner, paneIcon, panelHeader, pressable, progressBar, smallButton, statusPill, statusPillColor } from "./components.js";
import { devEngine, paneHeader, radius, validDevSlug } from "./director.js";
import { renderBrief } from "./brief.js";
import { FilesPart } from "./files.js";
import { TicketsPart } from "./tickets.js";
import { readBoard } from "./ticket-model.js";
import { readTeam, teamOf, teammate } from "./team.js";
import { BASIC_MODES, CARD_W, FULL_ENGINES, HEAD, LEAD_ENGINES, MOD, PROJECT, ROLE, TASK, accountDefaults, acpEngine, awayActive, awayLimit, commitDate, concrete, cut, decisionCount, defaultChoice, devLabel, devNumber, devSlug, fullEngine, hasModel, launcherWarning, limitTag, live, modFault, noteCommand, numberedTitle, openCount, paneStatus, programs, projectWorktrees, readNotes, redraw, stateOf, validKey, validText } from "./common.js";
import { returnCard } from "./dialogs.js";
import { devAccountBlocked, gear } from "./settings.js";

// "Dev #3", or the dev's task or name before it has a number.
const devShort = (t, cards) => {
  const number = devNumber(t, cards);
  return number ? `Dev #${number}` : cut(t.labels?.[TASK] || t.name || t.address || "?", 24);
};
const variantLevel = (engine, model) => engine === "agy" && model?.match(/-(low|medium|high|xhigh)$/)?.[1];
function modelTag(engine, model, effort, compact = false) {
  if (engine === "agy" && effort) {
    // A session label already includes the level. Before the first report we may have only the ID.
    if (model.toLowerCase().endsWith(` (${effort})`)) model = model.slice(0, -effort.length - 3);
    else if (variantLevel(engine, model) === effort) model = model.slice(0, -effort.length - 1);
  }
  return effort && !compact ? `${model} · ${effort}` : model;
}

export const ticketProgress = task => Number.isFinite(task?.progress) && task.progress >= 0 && task.progress <= 100
  ? { pct: task.progress, at: task.at } : null;
const devCounts = (devs, limit) => {
  const working = devs.filter((d) => stateOf(d) === "working").length;
  const waiting = devs.filter((d) => stateOf(d) === "blocked").length;
  const count = limit ? `${devs.length}/${limit}` : devs.length;
  return { label: `${count}${waiting ? ` · ${waiting} waiting` : working ? ` · ${working} working` : ""}`,
    tip: `${devs.length} dev${devs.length === 1 ? "" : "s"} · ${working} working · ${waiting} waiting` };
};
const devAge = (d) => {
  if (!d.created_ms) return "";
  const m = Math.max(0, Math.floor((Date.now() - d.created_ms) / 60000));
  return m < 1 ? "<1m" : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 1440)}d`;
};
const bannerLine = () => h_flex().w_full().min_w(0).gap(6).items_center();
const metricsLine = () => bannerLine().h(paneHeader.metrics).flex_none();
const money = (n) => (n == null ? null : `$${Number(n).toFixed(2)}`);
// Claude Code can measure its percentage against a limit below the window. director-status works that limit out:
// the rounded percentage alone names a wrong one.
const contextTip = (engine, { used, window, percent, limit }) => {
  const tip = `Context: ${tok(used)} / ${tok(window)} tokens`;
  if (engine !== "claude" || !(percent > 0 && limit > 0)) return tip;
  return `${tip}\n${Math.round(percent)}% of about ${tok(limit)}, the limit behind Claude Code's own percentage`;
};

function notesButton(view, t, root, slug, id, label) {
  const inboxes = live.get(view.spaceId)?.inboxes;
  const notes = inboxes?.root === root ? inboxes.notes.get(slug) : null;
  const pending = notes?.filter(n => n.state === "pending").length || 0;
  const read = notes?.filter(n => n.state === "read").length || 0;
  const count = pending || read ? `${pending} note${pending === 1 ? "" : "s"} pending / ${read} read`
    : notes?.length ? `Notes (${notes.length})` : "+ Note";
  const labelChip = div().px(4).text_size(11).rounded(5).border_1().border_color(pending ? t.action : t.stroke).child(count);
  return smallButton(t, view, `director-notes-${id}`, labelChip, (_, cx) => {
    cx.stop_propagation();
    openOverlay({ mod: MOD, kind: "dialog", width: 580, height: 0.68,
      props: { part: "inbox", space: view.spaceId, folder: root, slug, label } });
  }, "ghost").px(0).font_normal().text_color(pending ? t.action : t.secondary)
    .tooltip("View notes or leave an instruction for the next milestone");
}

export function refreshNotes(view, cx, action) {
  const { folder, slug } = props();
  if (view.savingNote || (view.loadingNotes && !action)) return;
  if (action) { view.savingNote = true; view.noteError = null; }
  view.loadingNotes = true;
  const revision = view.noteRevision = (view.noteRevision || 0) + 1;
  cx.spawn(async cx => {
    try {
      if (action) {
        await noteCommand(folder, action[0], slug, ...action.slice(1));
        if (action[1] === "--" && view.noteInput.value() === action[2]) view.noteInput.set_value("");
      }
      view.noteDir ||= await noteCommand(folder, "inbox", "--path");
      const notes = await readNotes(view.noteDir, folder, slug);
      if (revision === view.noteRevision) { view.notes = notes; view.loadNoteError = null; }
    } catch (e) {
      modFault(folder, "inbox", e);
      if (action) view.noteError = e.message;
      else view.loadNoteError = e.message;
    } finally {
      if (revision === view.noteRevision) {
        view.loadingNotes = view.savingNote = false;
        cx.notify();
      }
    }
  });
}

export function renderInbox(view, t) {
  const { slug, label, overlay } = props();
  const list = v_flex().id("director-notes-list").min_h(0).flex_1().overflow_y_scrollbar();
  if (!view.notes?.length) list.child(div().py(12).text_color(t.dim)
    .child(view.notes ? "No notes yet." : "Loading notes…"));
  for (const note of [...(view.notes || [])].reverse()) {
    const { id, state } = note, pending = state === "pending";
    const head = h_flex().items_center().gap(8)
      .child(div().font_semibold().child(`#${id}`))
      .child(view.pill(t, state, pending ? t.accent : state === "done" ? t.ansi2 : null))
      .child(div().flex_1().text_size(11).text_color(t.dim).child(ago(note.at) || ""));
    if (pending || state === "read") {
      const action = pending ? "read" : "done";
      head.child(view.btn(t, `director-note-${action}-${id}`, `Mark ${action}`, pending
        ? "Acknowledge for the dev and stop reminders" : "Mark this instruction complete",
        view.savingNote ? null : cx => refreshNotes(view, cx, ["inbox", "--" + action, String(id)])));
      head.child(view.btn(t, `director-note-cancel-${id}`, "Cancel", "Withdraw this instruction",
        view.savingNote ? null : cx => refreshNotes(view, cx, ["note", "--cancel", String(id)])));
    }
    list.child(v_flex().w_full().flex_none().gap(5).py(10).border_b_1().border_color(t.border)
      .child(head).child(div().text_color(state === "cancelled" ? t.dim : t.foreground).child(note.text)));
  }
  const error = view.noteError || view.loadNoteError;
  return v_flex().size_full().p(16).gap(10).bg(t.chrome).text_color(t.foreground).text_size(13)
    .child(h_flex().items_center().gap(10)
      .child(directorMark(t, { size: 20 }))
      .child(div().font_semibold().text_size(16).child("Dev notes"))
      .child(div().flex_1().truncate().text_color(t.dim).tooltip(slug).child(label || slug))
      .child(view.btn(t, "director-notes-close", "Close", "Close notes", () => closeOverlay(overlay))))
    .child(div().text_color(t.dim).child("The dev checks at milestones and gets a reminder when idle."))
    .child(list)
    .when(Boolean(error), el => el.child(div().text_color(t.ansi1).child(error)))
    .child(div().h(66).px(8).flex_none().rounded(5).border_1().border_color(t.input).bg(t.background)
      .cursor_text().child(Textarea.new(view.noteInput).h_full().w_full().text_size(13).text_color(t.foreground)))
    .child(h_flex().justify_end().child(view.btn(t, "director-note-add", view.savingNote ? "Saving…" : "Add note",
      "Queue without interrupting the dev", view.savingNote ? null : cx =>
        refreshNotes(view, cx, ["note", "--", view.noteInput.value()]), t.accent)));
}

export function pollDevCards(view, cx) {
  if (view.readingCards || !view.onScreen()) return;
  const state = view.reviewState();
  if (!state) return;
  view.readingCards = true;
  cx.spawn(async (cx) => {
    let cards = null, count = "!", decisions = "!", team = null;
    try {
      const folder = view.folder();
      let files = state.files;
      if (!files) {
        // Share the Devs poll with the bar when Files is closed. Even --done 0 includes pending closures.
        const done = live.get(view.spaceId)?.brief ? "10" : "0";
        const { tickets, root } = JSON.parse(await readBoard(folder, { done }, view, cx));
        const open = tickets.filter(t => t.status !== "done" && t.status !== "canceled");
        const worktrees = open.some(t => t.status === "review" && t.dev && t.kind !== "investigation")
          ? await projectWorktrees(folder).catch(() => []) : [];
        files = { tickets: { root, open, items: tickets }, worktrees };
      }
      const brief = live.get(view.spaceId)?.brief;
      if (brief && state === view.reviewState() && files.tickets?.root === brief.root
          && files.tickets.items && !files.tickets.reading && !files.tickets.error) {
        brief.tickets = files.tickets.items;
        brief.boardAt = files.tickets.lastAt || Date.now();
      }
      count = openCount(files.tickets);
      decisions = decisionCount(files.tickets);
      cards = await FilesPart.devCards(files, folder, view, cx);
      if (!files.tickets?.error) TicketsPart.addInvestigations(cards, files.tickets?.open || []);
      if (!files.tickets?.error) for (const ticket of files.tickets?.open || []) {
        if (ticket.status !== "review" || !ticket.ci || !/^T-\d+$/.test(ticket.id)) continue;
        const review = cards.reviews.find(r => r.id === ticket.id);
        if (review) review.ci = ticket.ci;
        else cards.reviews.push({ id: ticket.id, title: ticket.title, dev: ticket.dev,
          dev_instance: ticket.dev_instance, dev_number: ticket.dev_number, ci: ticket.ci });
      }
      cards.root = files.tickets?.root || view.project || folder;
      // Reuse the board snapshot. Store only fields shown in the team, never comments or reports.
      const open = files.tickets?.error ? [] : files.tickets?.open || [];
      let board = files.tickets;
      if (!board?.starting) {
        if (state.teamTickets?.root !== cards.root) state.teamTickets = new TicketsPart(cards.root);
        board = state.teamTickets;
        await board.readBindings(open);
      }
      team = await readTeam(cards.root);
      cards.selectedBranch = files.worktrees?.find(w => w.path === files.sel)?.branch;
      const limit = view.ready && !view.settingsError && awayLimit(view.roles().dev.max_concurrent, live.get(view.spaceId)?.away);
      const full = limit && view.devs(terminals()).length >= limit;
      cards.tasks = [];
      for (const ticket of open) {
        const { id, title, dev, dev_number, dev_instance, status, progress, progress_at, member } = ticket;
        const queued = ticket.notify_queued && ["new", "now", "reopen", "implement"].includes(ticket.notify_lead);
        const slotWait = full && status === "todo" && !ticket.waiting_on?.length
          && !(ticket.notify_lead && ticket.notify_queued === false);
        if ((!dev && !queued && !slotWait) || !/^T-\d+$/.test(id) || typeof title !== "string") continue;
        const waiting = ticket.waiting_on?.length ? "Waiting for " + ticket.waiting_on.join(", ") : null;
        const queueTip = slotWait ? "Waiting for a dev slot" : queued ? "Waiting for the lead to pick it up" : null;
        const pending = ticket.assignee !== "dev" || ticket.paused_at || status === "review" ? null
          : waiting ? "external" : queueTip ? "queued" : status === "doing" ? (board.starting(ticket) ? "starting" : "stopped")
          : status === "blocked" ? "stopped" : null;
        if (!pending && !["doing", "blocked", "review"].includes(status)) continue;
        const at = Date.parse(progress_at);
        cards.tasks.push({ id, title, dev, dev_number, dev_instance, status, progress, at: Number.isFinite(at) ? at : null, waiting, queueTip, pending, member });
      }
      cards.numbers = Object.create(null);
      // Older terminals have no number label. Reuse the board that already supplies progress.
      if (!files.tickets?.error) for (const { dev, dev_instance, dev_number } of files.tickets?.open || []) {
        const number = TicketsPart.devNumber(dev_number);
        if (typeof dev === "string" && dev && number) cards.numbers[dev] ??= { dev, dev_instance, number };
      }
    } catch { cards = null; } // Clear stale ticket data and retry on the next poll.
    finally { view.readingCards = false; }
    if (view.reviewState() !== state) return;
    if (cards && team !== state.team) { state.team = team; redraw(); } // the lead's header shows a name too
    if (count === state.count && decisions === state.decisions && JSON.stringify(cards) === JSON.stringify(state.cards)) return;
    state.count = count;
    state.decisions = decisions;
    state.cards = cards;
    cx.notify();
  });
}

function pickReview(view, branch) {
  const state = view.reviewState();
  if (state) state.branch = branch;
}

// The header requests a pick. Only main changes the pane and publishes what it actually shows.
function pickDev(view, terminal) {
  setShared("director.pick", { space: view.space()?.id, terminal, at: Date.now() });
}

export function shownDev(view) {
  const shown = live.get(view.space()?.id)?.shown;
  return shown && view.inTab().some((p) => p.pane === shown.pane && p.terminal === shown.terminal)
    ? shown.address : null;
}

// Match the exact instance just like the Board. Keep a report with its own ticket,
// even when a dev has several assignments or the slug was reused.
function devWork(view, dev, cards, running) {
  const slug = running ? dev.labels?.["director.slug"] : devSlug(dev);
  const matches = item => TicketsPart.matchDev(item, running)?.address === dev.address;
  const report = cards?.progress?.[slug];
  const progress = report && (!running || matches(report)) ? report : null;
  const tasks = cards?.tasks?.filter(matches) || [];
  const ticket = (progress && tasks.find(item => ["doing", "blocked"].includes(item.status)
    && item.progress === progress.pct && item.at === progress.at))
    || tasks.find(item => item.status !== "review") || tasks[0];
  return { ticket, progress: progress || (ticket?.status === "review" && ticketProgress(ticket)) };
}

function renderDevs(view, t, devs, status, team, roles, cx) {
  const root = v_flex().id("director-devs").size_full().min_h(0).overflow_hidden()
    .bg(t.panel).text_color(t.text).text_size(12).child(team);
  const addr = view.shownDev();
  const cards = view.reviewState()?.cards;
  const running = cards?.root && TicketsPart.liveDevs(cards.root, devs, d => status?.[d.address]);
  const draw = (dev, opened, taken) => view.devBanner(t, dev, status?.[dev.address], roles, opened,
    devWork(view, dev, cards, running), cx, taken);
  if (addr) {
    // Keep Back available until the feed detaches, even if the terminal just exited.
    const dev = devs.find(d => d.address === addr) || { address: addr, state: "exited" };
    return root.child(v_flex().p(8).child(draw(dev, true)));
  }
  const reviews = (cards?.reviews || []).filter(item => item.kind === "investigation" || item.ci
    || !TicketsPart.matchDev(item, running));
  const pending = (cards?.tasks || []).filter(item => item.pending && !TicketsPart.matchDev(item, running));
  // A disconnected local session is display-only. Never add it to the live count or attach its terminal.
  const disconnected = terminals().filter(d => d.state === "disconnected" && !d.machine && d.address && !d.address.includes("/")
    && d.labels?.[ROLE] === "dev" && d.labels[PROJECT] && d.labels[PROJECT] === cards?.root && d.labels["director.slug"]);
  const m = live.get(view.spaceId)?.away;
  const showReturn = m && !awayActive(m) && !m.returned_at;
  const filter = view.teamFilter;
  const visible = filter ? devs.filter(dev => devEngine(dev, status?.[dev.address]) === filter) : devs;
  const attached = new Set(panes().map(p => p.terminal));
  const list = v_flex().id("director-dev-list").flex_1().min_h(0).overflow_y_scrollbar()
    .p(view.denseTeam ? 8 : 12).gap(8)
    .on_size_change(({ height }, cx) => {
      const dense = height / (settings().zoom || 1) < 590;
      if (view.denseTeam !== dense) { view.denseTeam = dense; cx.notify(); }
    });
  if (showReturn) list.child(returnCard(view, t, m));
  if (!visible.length && (filter || (!showReturn && !reviews.length && !pending.length))) {
    list.child(filter ? emptyState(t, "No live dev on " + view.engineName(filter), "Choose another engine or clear the filter.",
      view.btn(t, "director-all-devs", "Show all", "Clear the engine filter", cx => { view.teamFilter = null; cx.notify(); }))
      : emptyState(t, "No dev running.", "Enter a first goal in the Tech lead terminal to get started."));
  }
  for (const dev of visible) list.child(draw(dev, false, attached.has(dev.address)));
  if (!filter) {
    for (const review of reviews) list.child(ticketCard(view, t, review, TicketsPart.matchDev(review, running),
      cards.tasks?.find(task => task.id === review.id)));
    for (const task of pending) {
      const lost = disconnected.find(d => d.labels["director.slug"] === task.dev
        && (!task.dev_instance || task.dev_instance === d.labels["director.instance"]));
      list.child(ticketCard(view, t, task, null, lost ? { ...task, pending: "disconnected", engine: devEngine(lost) } : task));
    }
  }
  return root.child(list);
}

function ticketCard(view, t, review, terminal, task) {
  const { id, title, branch, dev_number, dev } = review;
  const number = terminal?.number ?? TicketsPart.devNumber(dev_number);
  const history = !terminal && number;
  const last = history && `last: Dev #${number}${dev ? " · " + dev : ""}`;
  const state = task?.pending || "review";
  const key = `director-review-${id}`;
  const selected = branch && view.reviewState()?.cards?.selectedBranch === branch;
  const root = card(t, selected).id(key).flex_none().gap(4).px(12).py(8);
  if (branch) pressable(t, view, hover(t, root, view, key, t.hover, 12), key, () => pickReview(view, branch),
    `${id} · ${title}. Show in Files`, radius.card)
    .tooltip([`${id} · ${title}`, last, `Show ${branch} in Files`].filter(Boolean).join("\n"));
  const engine = terminal?.engine || task?.engine;
  const caption = engine ? paneEngine(view, engine) : branch || dev || "Dev";
  const member = teammate(view.reviewState()?.cards?.root, terminal ? terminal.member : task?.member);
  root.child(bannerLine().child(agentTile(t, number, 32, { engine, caption, history, member }).when(last, el => el.tooltip(last)))
    .child(div().flex_1()).child(statusPill(t, state).bg(t.panel).when(task?.waiting || task?.queueTip, el => el.tooltip(task.waiting || task.queueTip))))
    .child(taskLine(view, t, id, title, view.project, dev, id, (history ? "Last " : "") + numberedTitle(number, id)));
  const progress = ["doing", "blocked", "review"].includes(task?.status) && ticketProgress(task);
  if (progress) root.child(devProgress(view, t, progress, state));
  if (review.kind === "investigation") root.child(TicketsPart.reportActions(t, view, view.folder(), review, cx => view.pollDevCards(cx)));
  else if (review.ci) root.child(TicketsPart.ciBadge(t, review, "dev"));
  return root;
}

function taskLine(view, t, id, title, project, slug, key, label) {
  return bannerLine().when(id, el => el.child(data(t, id).flex_none().text_color(t.muted)))
    .child(div().flex_1().min_w(0).truncate().text_size(t.type.control).font_semibold().tooltip(title).child(title))
    .when(project && validDevSlug(slug), el => el.child(notesButton(view, t, project, slug, key, label)));
}

function paneEngine(view, engine, reported) {
  const name = view.engineName(engine, reported);
  return engine === "claude" && name === "Claude" ? "Claude Code" : name;
}

// The default first, then the other allowed agents in Settings order (installed first, then the catalog's
// order), like director-dev resolves them. Agents that still run a dev after leaving the list come last.
export function teamEngines(view, roles, devs = [], status = {}) {
  const { lead, dev } = roles, custom = view.config?.engines || {};
  const keys = Array.isArray(dev.engines) ? dev.engines
    : dev.multi_account?.enabled === true ? LEAD_ENGINES : dev.lead_as_dev !== false ? [lead.engine] : [];
  // Before Herdr's catalog loads, trust the saved list.
  const known = (key) => fullEngine(key) || (acpEngine(key) ? acpAgents.has(key) : !programs.size) || programs.has(key) || Object.hasOwn(custom, key);
  const catalog = [...FULL_ENGINES, ...keys.filter(acpEngine), ...programs.keys(), ...Object.keys(custom)];
  const present = key => acpEngine(key) ? acpAgents.get(key)?.state !== "missing" : programs.get(key)?.installed !== false;
  const rank = (key) => (present(key) ? 0 : 1e4) + (catalog.indexOf(key) + 1 || 1e3);
  const others = [...new Set(keys)].filter((key) => key !== dev.engine && validKey(key) && known(key))
    .sort((a, b) => rank(a) - rank(b));
  const counts = new Map(), members = new Map();
  for (const d of devs) {
    const key = devEngine(d, status?.[d.address]);
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
    members.set(key, [...(members.get(key) || []), d]);
  }
  const rows = [dev.engine, ...others].map((key) => ({ key, allowed: true, default: key === dev.engine }));
  for (const key of counts.keys()) if (!rows.some((r) => r.key === key)) rows.push({ key, allowed: false, default: false });
  return rows.map((r) => ({ ...r, count: counts.get(r.key) || 0, members: members.get(r.key) || [],
    installed: present(r.key) }));
}

export function leadAccountDir(view, lead) {
  const prepared = view.leadAccount ?? live.get(view.spaceId)?.leadAccount;
  if (view.part !== "settings" && prepared?.engine === lead.engine && prepared.selected === lead.account)
    return prepared.dir;
  const selected = validText(lead.account) ? lead.account : view.engines?.find(e => e.key === lead.engine)?.command_account;
  if (!selected || selected === "default") return "";
  return selected.startsWith("/") || selected.startsWith("~") ? selected : `${view.project}/${selected}`;
}

export function teamAccount(view, key, roles) {
  const { lead, dev } = roles;
  const saved = view.stateFile?.projects?.[view.stateKey]?.dev;
  const account = dev.agents?.[key]?.account ?? (key === dev.engine ? dev.account : saved?.agents?.[key]?.account) ?? "";
  if (key === lead.engine && (!dev.multi_account?.enabled || !validText(account))) return view.leadAccountDir(lead);
  if (devAccountBlocked(view, key, account, roles)) return "";
  if (account && account !== "default" && !account.startsWith("/") && !account.startsWith("~") && view.project)
    return `${view.project}/${account}`;
  return account;
}

// Preview the settings a new dev on this engine starts with.
function teamModel(view, key, roles, account, cx) {
  const agent = roles.dev.agents?.[key] || {};
  const model = concrete(agent.model), effort = variantLevel(key, model) || concrete(agent.effort);
  const defaults = !model || !effort ? accountDefaults(view, cx, key, account) : {};
  if (acpEngine(key) && !effort && !defaults.effort) return `Model: ${model || defaultChoice(defaults.model)}`;
  const tag = modelTag(key, model || defaultChoice(defaults.model), effort || defaultChoice(defaults.effort));
  return `Model and ${view.termsFor(key).effort.toLowerCase()}: ${tag}`;
}

// Everything about one agent on hover, from what the header already polls: no process is started for it.
function teamTip(view, a) {
  const name = view.engineName(a.key);
  const lines = [`${name} · ${a.default ? "Default for new devs" : a.allowed ? "Allowed for new devs" : "No longer allowed for new devs"}`];
  if (!a.installed) lines.push("Not installed");
  const cards = view.reviewState()?.cards;
  lines.push(a.count ? `Running now: ${a.count} dev${a.count === 1 ? "" : "s"} (${(a.members || []).map((d) => devShort(d, cards)).join(", ")})`
    : "No dev running on it");
  if (a.account) lines.push(`Account: ${a.account.label}${a.account.default ? " (default account)" : ` (${a.account.dir})`}`);
  else if (a.allowed && !a.multi && (fullEngine(a.key) || a.accountSetting)) lines.push(`Account: ${a.accountSetting ? a.accountSetting : "default account"}`);
  if (a.model) lines.push(a.model);
  if (a.access) lines.push(a.access);
  const limits = usageLimits(a.limits);
  lines.push("", "Plan usage");
  if (limits.length) lines.push(...limits.map((l) => usageLine(l)), usageVerdict(limits));
  else lines.push(a.why || "No usage report yet");
  return lines.join("\n");
}

function teamBadge(view, t, a) {
  const active = view.teamFilter === a.key;
  const id = "director-filter-" + a.key;
  return pressable(t, view, chip(t, view.engineName(a.key), active).id(id), id,
    (_event, cx) => { view.teamFilter = active ? null : a.key; cx.notify(); },
    active ? "Show all devs" : `Show ${view.engineName(a.key)} devs only`).h(20).py(0).px(6).flex().items_center()
    .text_size(11).max_w(160).hover(s => s.bg(t.hover))
    .child(engineIcon(t, a.key, 14))
    .when(!active && a.default, el => el.border_color(t.muted))
    .when(!a.installed, el => el.opacity(0.45))
    .when(a.count > 0, el => el.child(data(t, a.count, 11).pl(4)))
    .tooltip(teamTip(view, a) + (active ? "\nShow all devs" : ""));
}

function teamHead(view, t, root, roles, devs, pub, cx) {
  const counts = devCounts(devs, awayLimit(roles?.dev.max_concurrent, live.get(view.spaceId)?.away));
  const row = panelHeader(t, HEAD.feed, { compact: true, icon: paneIcon(t, "team") })
    .w_full().child(countPill(t, counts.label).py(1).whitespace_nowrap().tooltip(counts.tip));
  if (!roles) return root.child(row.child(view.pill(t, "—")));
  const multi = view.teamMulti(roles);
  if (multi) addMultiAccount(view, t, row);
  const agents = view.teamEngines(roles, devs, pub.status).map((a) => {
    // Any engine the poll reports a profile for, so a new engine with usage data shows without changes here.
    const setting = a.allowed ? view.teamAccount(a.key, roles) : "";
    const entry = !multi && a.allowed ? pub.profiles?.[a.key] : null;
    const prof = entry && entry.account === setting && entry.profile?.engine === a.key ? entry.profile : null;
    // Basic agents outside roles() read their saved mode, as the dev cards do.
    const saved = view.stateFile?.projects?.[view.stateKey]?.dev;
    const mode = roles.dev.agents?.[a.key]?.mode ?? saved?.agents?.[a.key]?.mode ?? saved?.mode ?? "yolo";
    const access = hasModel(a.key) ? view.accessOf({ engine: a.key, mode })?.label : BASIC_MODES[mode] ?? mode;
    const why = multi ? "Multiple account devs: each dev's header shows its own usage"
      : acpEngine(a.key) ? "This agent reports no plan usage"
      : !fullEngine(a.key) && !prof?.limits ? "Basic agent: no usage data"
      : !a.allowed ? "No usage report: not allowed for new devs"
      : prof ? "No usage report yet for this account: it shows after its first session" : "No usage report yet";
    return { ...a, account: prof?.account, limits: prof?.limits || [], why, multi,
      accountSetting: setting && setting !== "default" ? setting : "",
      model: hasModel(a.key) ? teamModel(view, a.key, roles, setting, cx) : "",
      access: access && `${hasModel(a.key) ? "Mode" : "Configured mode"}: ${access}` };
  });
  if (!agents.some(a => a.key === view.teamFilter)) view.teamFilter = null;
  const width = view.headW ?? Infinity, stacked = view.stacked !== false, gap = 6;
  const chars = (text) => Math.ceil(String(text).length * 6.5);
  const badgeW = (a) => Math.min(160, 28 + chars(view.engineName(a.key)) + (a.count ? 4 + chars(a.count) : 0));
  const accountW = (a) => a.account ? Math.min(210, Math.max(52, 14 + chars(a.account.label))) + gap : 0;
  // Padding, then on one line also Devs, the counts, the MULTI badge and pill, and the Settings control.
  const used = stacked ? 16 : 16 + 108 + chars(counts.label) + 24 + 3 * gap + (multi ? 140 : 0);
  const showAccounts = width >= 320 && agents.reduce((sum, a) => sum + badgeW(a) + accountW(a) + 10, -10) <= width - used;
  const groups = h_flex().id("director-engine-filters").min_w(0).overflow_x_scroll().gap(8).items_center()
    .children(agents.map((a) => h_flex().flex_none().gap(4).items_center()
      .child(teamBadge(view, t, a))
      .when(Boolean(showAccounts && a.account), (el) => el.child(view.accountPill(t, a.account)))));
  if (stacked) return root.child(row.child(div().flex_1()).child(gear(view, t, "feed")))
    .child(metricsLine().child(groups));
  return root.child(row.child(groups.flex_1()).child(gear(view, t, "feed")));
}

function addMultiAccount(view, t, row) {
  const tip = "Multiple account devs are on: devs on allowed full engines may use other accounts. Not recommended: see Settings → Dev team.";
  row.child(div().flex_none().px(6).h(18).flex().items_center().rounded(5).text_size(11).font_semibold()
    .bg(t.ansi1).text_color(t.background).tooltip(tip).child("⚠ MULTI"))
    .child(view.pill(t, "multi user", t.ansi1, tip).flex_none());
}

function devProgress(view, t, { pct, at }, state) {
  const age = ago(at), color = statusPillColor(t, state);
  return h_flex().flex_1().min_w(68).items_center().gap(8)
    .when(Boolean(age), el => el.tooltip(age === "now" ? "Reported <1 min ago" : `Reported ${age}`))
    .child(div().flex_1().child(progressBar(t, pct, color)))
    .child(data(t, pct + "%").flex_none().text_color(color));
}

// Live fields win. Before the first report, preview this role's settings for the terminal's engine.
function sessionLabels(view, cx, engine, st, settings) {
  const preview = st?.account ? null : settings;
  const reported = concrete(st?.model_label) || concrete(st?.model);
  const model = reported || concrete(st?.model_default) || concrete(preview?.model);
  const variant = variantLevel(engine, model);
  const effort = concrete(st?.effort) || variant || concrete(preview?.effort);
  const account = st?.account?.default ? "" : st?.account?.dir ?? preview?.account;
  const defaults = (!model || !effort) && account != null ? accountDefaults(view, cx, engine, account) : {};
  const origin = source => ({ config: "Account config", settings: "Account settings",
    last_session: "Last session" })[source] || "Engine default";
  const modelSource = concrete(st?.model) || (reported && reported !== st?.model_default) ? "Session status"
    : concrete(st?.model_default) ? "Account default" : model ? "Director settings" : origin(defaults.modelSource);
  const effortSource = concrete(st?.effort) ? "Session status" : variant ? "Model variant"
    : effort ? "Director settings" : origin(defaults.effortSource);
  return { ...(st ?? { limits: [] }), engine, model_label: model || defaults.model || "Default",
    effort: effort || defaults.effort || (acpEngine(engine) ? "" : "Default"), modelSource, effortSource };
}

export function devBanner(view, t, dev, st, roles, opened, { ticket, progress } = {}, cx, taken = false) {
  const width = Math.min((view.headW ?? Infinity) - (opened ? 40 : 48), CARD_W);
  const engine = devEngine(dev, st);
  const cards = view.reviewState()?.cards, number = devNumber(dev, cards);
  const title = devLabel(dev, cards), slug = devSlug(dev);
  const member = teammate(cards?.root || dev.labels?.[PROJECT], dev.labels?.["director.member"]);
  const state = paneStatus(stateOf(dev) || st?.state, st, ticket, dev.state);
  const key = `director-dev-${dev.address}`;
  const selected = opened || (slug && cards?.selectedBranch === "director/" + slug);
  const dense = view.denseTeam && !opened;
  const root = card(t, selected).id(key).flex_none().px(12).py(8).gap(4).text_size(12)
    .when(dense, el => el.py(4).gap(2).line_height("16px"));
  const age = devAge(dev);
  const tip = [title, age && `Time since start: ${age}`, taken ? "Already open in its own pane" : "Show terminal"];
  if (!opened && !taken) pressable(t, view, hover(t, root, view, key, t.hover, 12), key, () => pickDev(view, dev.address),
    `${member ? member.name + ". " : ""}${numberedTitle(number, title)}. Show terminal`, radius.card);
  if (!opened) root.tooltip(tip.filter(Boolean).join("\n"));
  let caption = engine ? paneEngine(view, engine, st?.engine_name) : "Dev";
  let engineTip = engine && view.badgeTip(engine, st?.account, st?.engine_name);
  if (engine && !hasModel(engine)) {
    const saved = view.stateFile?.projects?.[view.stateKey]?.dev;
    const mode = st?.mode || saved?.agents?.[engine]?.mode || saved?.mode || "yolo";
    caption += " · " + (BASIC_MODES[mode] ?? mode);
    engineTip += "\n" + (st?.mode ? "Reported mode" : "Configured mode. A launch override may differ.");
  }
  const identity = agentTile(t, number, dense ? 32 : 36, { engine, caption, member }).when(engineTip, el => el.tooltip(engineTip));
  root.child(bannerLine().child(identity).child(div().flex_1())
    .child(statusPill(t, state).bg(t.panel).when(ticket?.waiting, el => el.tooltip(ticket.waiting))));
  root.child(taskLine(view, t, ticket?.id, ticket?.title || dev.labels?.[TASK] || dev.name || dev.address,
    dev.labels?.[PROJECT], dev.labels?.["director.slug"], dev.address, title));
  const row = bannerLine();
  if (opened) row.child(view.btn(t, "director-back", "← Devs", "Back to all devs", () => pickDev(view, null)));
  else row.child(div().min_w(0).truncate().text_color(t.secondary).font_semibold()
    .child(taken ? "Terminal open" : number ? "Terminal ↗" : "Show terminal ↗"));
  if (slug) row.child(data(t, slug, 11).min_w(0).truncate().text_color(t.muted).tooltip(st?.place?.cwd || dev.cwd || slug));
  if (progress) row.child(devProgress(view, t, progress, state));
  if (age) row.child(data(t, age, 11).flex_none().text_color(t.muted).tooltip("Time since start"));
  if (hasModel(engine)) {
    const agent = roles?.dev.agents?.[engine];
    const settings = agent && { ...agent, account: view.teamAccount(engine, roles) };
    finishBanner(view, t, root, row, "dev", sessionLabels(view, cx, engine, st && { ...st, state }, settings), width);
  } else root.child(row);
  return root;
}

export function renderHead(view, t, cx) {
  const slot = props()?.slot === "feed" ? "feed" : "lead", team = slot === "feed";
  const pub = live.get(view.space()?.id)?.batch || {};
  const roles = view.ready && !view.settingsError ? view.roles() : null;
  const devs = team ? view.devs(terminals()) : null;
  let st = team ? null : pub.status?.[pub.lead];
  const root = paneBanner(t, `director-head-${slot}`, view.stacked !== false)
    .on_size_change((size, cx) => {
      // GPUI measures in window pixels, but sizes the contents in logical pixels.
      const zoom = settings().zoom || 1;
      const width = size.width / zoom, two = size.height / zoom >= 45;
      if (Math.abs((view.headW ?? -100) - width) > 8 || two !== view.stacked) {
        view.headW = width; view.stacked = two; cx.notify();
      }
    });
  if (team) return renderDevs(view, t, devs, pub.status, teamHead(view, t, root, roles, devs, pub, cx), roles, cx);
  const engine = st?.engine || roles?.lead.engine;
  const name = engine && paneEngine(view, engine, st?.engine_name);
  const place = view.project && st?.place?.repo !== view.project && live.get(view.spaceId)?.folder
    ? { cwd: view.project } : st?.place;
  // Below 450 px the state, the Brief switch and the gear leave the name and the place no room but a few letters.
  // The tooltip has them.
  const narrow = (view.headW ?? Infinity) < 450, tip = [engine && view.badgeTip(engine, st?.account, st?.engine_name)];
  if (narrow && place?.cwd) {
    const text = view.placeText(place);
    tip.push(text.label + (place.worktree ? " · worktree" : ""), text.tip);
  }
  const face = teamOf(live.get(view.spaceId)?.review?.cards?.root)?.lead;
  const row = panelHeader(t, face?.name && !narrow ? `${face.name} · ${HEAD.lead}` : HEAD.lead, { compact: true,
    icon: face?.avatar ? avatar(t, { id: "lead", ...face }, 18) : paneIcon(t, "lead"),
    subtitle: name && !narrow && "· " + name }).w_full()
    .when(tip.some(Boolean), el => el.tooltip(tip.filter(Boolean).join("\n")));
  if (st) {
    const session = terminals().find(term => term.address === pub.lead);
    const state = paneStatus(stateOf(session) || st.state, st, null, session?.state);
    st = { ...st, state };
    row.child(statusPill(t, state, state === "blocked" ? "Needs you" : null).py(1).gap(4));
  } else if (view.ready) row.child(div().text_color(t.muted).truncate().child("Waiting for the lead's first status…"));
  if (st?.account && view.headW >= 700) row.child(view.accountPill(t, st.account));
  if (place?.cwd && !narrow) row.child(view.placeLabel(t, place).flex_1());
  else row.child(div().flex_1()); // keeps the controls at the right edge
  if (fullEngine(engine)) st = sessionLabels(view, cx, engine, st, roles?.lead.engine === engine
    ? { ...roles.lead, account: view.leadAccountDir(roles.lead) } : null);
  const header = finishBanner(view, t, root, row, slot, st);
  const data = live.get(view.spaceId), brief = data?.brief;
  if (!brief) return header;
  const navigate = (id, mode, revision) => {
    if (data.brief !== brief) return;
    view.openItem({ folder: view.folder(), id, mode, revision });
  };
  const cards = data.review?.cards, teamDevs = view.devs(terminals());
  const running = cards?.root && TicketsPart.liveDevs(cards.root, teamDevs);
  const teamStates = teamDevs.map(dev => {
    const { ticket } = devWork(view, dev, cards, running), status = pub.status?.[dev.address];
    const number = devNumber(dev, cards), engine = devEngine(dev, status);
    const member = teammate(cards?.root, dev.labels?.["director.member"]);
    const label = [member?.name, number ? `Dev ${String(number).padStart(2, "0")}` : devShort(dev, cards)].filter(Boolean).join(" · ");
    return { label, engine, name: engine && paneEngine(view, engine, status?.engine_name),
      state: paneStatus(stateOf(dev) || status?.state, status, ticket, dev.state) };
  });
  return v_flex().size_full().bg(t.panel).text_color(t.text).font_family(t.type.ui)
    .child(header)
    .child(renderBrief(t, view, brief, teamStates, data.message, navigate, commitDate));
}

// On one line the identity can shrink, but the limits and controls must stay in view.
function finishBanner(view, t, root, row, slot, st, width = view.headW ?? Infinity) {
  const controls = line => line.when(slot === "lead", el => el.child(view.leadTabs(t))).child(gear(view, t, slot));
  if (!st) return root.child(controls(row));
  const stacked = slot === "dev" || view.stacked !== false;
  if (st.dropped_args) {
    const message = launcherWarning(st.dropped_args);
    const warning = div().min_w(0).flex_1().truncate().text_color(t.attention).tooltip(message).child(message);
    if (!stacked) return root.child(controls(bannerLine().child(warning)));
    if (slot === "lead") return root.child(controls(row)).child(metricsLine().child(warning));
    root.child(bannerLine().child(warning));
  }
  const line = stacked ? row : bannerLine().child(row.overflow_hidden());
  const figures = slot === "dev" ? bannerLine() : stacked ? metricsLine() : line;
  const engine = st.engine;
  const codex = engine === "codex";
  const ctx = st.context || {};
  const pct = ctx.percent ?? (ctx.used && ctx.window ? (100 * ctx.used) / ctx.window : null);
  const access = view.accessOf(st);
  // Reserve only padding and the Settings control before fitting
  // compact limits. Each needs up to 48px for "wk 100%" plus the row gap.
  const gap = 6, compactWidth = 48 + gap;
  const room = width - 16 - (stacked ? 0 : 36);
  const limits = usageLimits(st.limits).filter((l, i, all) => all.findIndex(x => x.label === l.label) === i)
    .slice(0, Math.max(0, Math.min(2, Math.floor((room + gap) / compactWidth))));
  // Leave room for a readable identity before adding optional details.
  const budget = stacked ? width : width - 310;
  const compact = budget < 540;
  const limitWidth = limits.length * (compact ? compactWidth : 70 + gap);
  const w = budget - limitWidth;
  const tk = st.tokens, claude = engine === "claude";
  const meter = pct != null && w >= 150, cost = (claude || acpEngine(engine)) && st.cost_usd != null && budget >= 440;
  const unknown = st.limits == null && w >= 440 && claude, tokens = codex && Boolean(tk?.total) && budget >= 640;
  const model = st.model_label || st.model, effort = hasModel(engine) && st.effort;
  const accessLabel = access && w >= 240 && cut(access.label, 34);
  // A tag that does not fit is dropped, never cut: first the skill, then the effort (the model's tooltip has it), then
  // the access. A character takes about 5.3 px in a tag, 7 in a compact limit and 6 elsewhere, and the context meter 74 px.
  const tag = text => text ? String(text).length * 5.3 + 14 + gap : 0, figure = text => text.length * 6 + gap;
  const full = model && modelTag(engine, model, effort), short = model && modelTag(engine, model, effort, true);
  const limitsWidth = limits.reduce((sum, l) => sum + (compact ? limitTag(l).length * 7 : 70) + gap, 0);
  const left = budget - limitsWidth + gap - (stacked && slot !== "dev" ? 2 * paneHeader.inset : 0) - (meter ? 74 + gap : 0)
    - (cost ? figure(money(st.cost_usd)) : 0) - (unknown ? figure("limits: n/a") : 0) - (tokens ? figure(`${tok(tk.total)} tok`) : 0);
  const shownAccess = accessLabel && (!model || tag(short) + tag(accessLabel) <= left) ? accessLabel : null;
  const label = w < 150 || tag(full) + tag(shownAccess) > left ? short : full;
  // The skill is semibold and has a gear while it works.
  const skill = claude && st.skill && budget >= 640
    && tag(label) + tag(shownAccess) + cut(st.skill, 24).length * 6 + 77 <= left;
  if (model && w >= 80) {
    const tip = [`Model: ${model} · ${st.modelSource}`];
    if (effort) tip.push(`${view.termsFor(engine).effort}: ${effort} · ${st.effortSource}`);
    figures.child(view.pill(t, label, t.secondary, tip.join("\n")));
  }
  figures.when(Boolean(shownAccess), (el) => el.child(view.pill(t, shownAccess, access.danger ? t.ansi1 : null, access.tip)))
    .when(meter, (el) => el.child(h_flex().flex_none().gap(4).items_center().tooltip(contextTip(engine, ctx))
      .child(view.meter(t, pct)).child(div().text_color(t.dim).child(`${Math.round(pct)}%`))))
    .when(cost, (el) => el.child(div().flex_none().text_color(t.dim)
      .tooltip(`Session cost, as ${paneEngine(view, engine)} reports it`).child(money(st.cost_usd))))
    .children(limits.map((l) => view.limitChip(t, l, compact)))
    .when(unknown, (el) => el.child(div().flex_none().text_color(t.dim)
      .tooltip(slot === "dev" ? "No usage limits reported for this dev yet"
        : "Restart the lead from Director to see its usage limits").child("limits: n/a")))
    .when(tokens, (el) => el.child(div().flex_none().text_color(t.dim)
      .tooltip(`Session tokens: input ${tok(tk.input)} (cached ${tok(tk.cached)}), output ${tok(tk.output)}`).child(`${tok(tk.total)} tok`)))
    .when(skill, (el) => el.child(view.skillPill(t, st.skill, st.state === "working")));
  if (slot !== "dev") controls(line);
  return root.child(line).when(stacked, (el) => el.child(figures));
}
