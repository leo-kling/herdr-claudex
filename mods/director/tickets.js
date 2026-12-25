/*
 * The tickets of a project: reading them, and the state of every view that shows them. The Board and the List are drawn in
 * ticket-board.js, the top of their page in ticket-toolbar.js, what one can do to a ticket in ticket-actions.js, the open ticket
 * in ticket-page.js. Reading, sorting and saving are in ticket-model.js.
 * Keep one new TicketsPart(root, { layout: "board" }) per Board tab. Files uses
 * layout: "panel" (default), whose list is drawn here. root is the project's absolute main checkout or local folder.
 * render(t, seg, live, cx) returns the full tab or a flex child for Files. Pass the Director palette,
 * FilesPart.prototype.seg (t, id, text, selected, tooltip, action(cx)) and a Map of
 * live devs keyed by full slug from TicketsPart.liveDevs().
 * Call poll(cx) on mount and every 500 ms while visible (checks the files every 2 s, see readBoard in ticket-model.js).
 * Notify on dev changes, defer project switches during edits and call close() on Board teardown.
 * The tab's key router asks pageKeys(), pageList() and pageDialog(), and its command menu pageCommands().
 */
import { div } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle, VirtualListScrollHandle } from "gpui-base";
import { terminals } from "herdr";
import { buttonSize } from "./director.js";
import { badge, commandMenu, createList, data, directorIcon, iconButton, initControls, keyRouter, openCommands, openMenu, releaseControls, syncControls, toastLayer } from "./components.js";
import { readTeam } from "./team.js";
import { OWNERS, STATUSES, age, blockedReason, canUndo, ciBadge, closed, day, decisionCount, decisionTab, devNumber, disabledButton, expectsDev, forgetChanges, formatMinutes, investigationReview, listTickets, liveDevs, matchDev, message, needsReason, notSent, nowBadge, overEstimate, pill, progressTip, queuedRequest, readBoard, reasonText, reportActions, savedChanges, sortTickets, statusColor, termState, ticketCommand, ticketDev, ticketOwner, ticketProgress, ticketQueue, workWarnings } from "./ticket-model.js";
import { readView, viewOf } from "./ticket-filters.js";
import { askingNow, confirmChange, tellUser } from "./ticket-actions.js";
import { boardCommands, boardDialog, boardKeys, presets, setupSearch } from "./ticket-toolbar.js";
import { boardPage, boardShows, cancelDrag, followDrag, readyColumns } from "./ticket-board.js";
import { closePage, commitEdit, currentTicket, editTicket, openPage, pageDirty, pageKeys, readCurrent, ticketSheet } from "./ticket-page.js";
import { closeDraft, draftDirty, draftForm, draftKeys, openDraft } from "./new-ticket.js";
const POLL_MS = 2000;
const REASON_RETRY_MS = 10000;
const DEV_START_MS = 2 * 60 * 1000;

export class TicketsPart {
  static decisionCount(decisions) { return decisionCount(decisions); }
  static ciBadge(t, ticket, location) { return ciBadge(t, ticket, location); }

  // A report survives worktree cleanup and remains reviewable while its dev waits for another brief.
  static addInvestigations(cards, tickets) {
    const reports = tickets.filter(item => investigationReview(item) && /^T-\d+$/.test(item.id));
    if (!reports.length) return;
    const ids = new Set(reports.map(item => item.id));
    cards.reviews = cards.reviews.filter(item => !ids.has(item.id)).concat(reports);
  }
  static reportActions(t, host, root, ticket, onDone, disabled, view) { return reportActions(t, host, root, ticket, onDone, disabled, view); }
  static liveDevs(root, devs, statusOf) { return liveDevs(root, devs, statusOf); }
  static matchDev(ticket, live) { return matchDev(ticket, live); }

  static devSig(devs) {
    return JSON.stringify(devs.map(d => [d.address, d.name, d.created_ms, termState(d),
      d.cwd || d.foreground?.cwd, d.labels?.["director.project"], d.labels?.["director.slug"],
      d.labels?.["director.instance"], d.labels?.["director.engine"], d.labels?.["director.number"], d.labels?.["director.task"], d.labels?.["director.member"]]));
  }
  static devNumber(value) { return devNumber(value); }

  // owner: the Herdr view this part is drawn in.
  constructor(root, { layout = "panel", owner } = {}) {
    this.root = this.teamRoot = root;
    this.owner = owner;
    this.layout = layout;
    this.path = `${root}/.director/tickets.json`;
    this.viewKey = `director.tickets.view.${root}`;
    this.view = readView(this.viewKey);
    this.bindings = new Map();
    this.columnScrolls = new Map();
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
    const live = liveDevs(this.root, terminals());
    const open = new Set(items.filter(t => t.dev && !closed(t.status)).map(t => t.id));
    for (const id of this.bindings.keys()) if (!open.has(id)) this.bindings.delete(id);
    for (const ticket of items) {
      if (!open.has(ticket.id)) continue;
      const binding = this.binding(ticket);
      if (matchDev(ticket, live)) binding.seen = true;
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
  // What keeps the project from changing under the user: typed text on the Board, any open ticket in the side panel.
  get form() {
    const open = this.layout !== "board" || pageDirty(this) || draftDirty(this);
    return !open ? null : this.draft ? { ticket: null } : this.current ? { ticket: currentTicket(this) ?? { id: this.current.id } } : null;
  }

  setView(changes, cx) {
    this.move = this.drag = null;
    // Files and Board can be open at once. Preserve the other view's latest preferences, but only a click changes a Board's page.
    this.view = viewOf({ ...readView(this.viewKey), ...(this.layout === "board" && { boardView: this.view.boardView, layout: this.view.layout }), ...changes });
    localStorage.setItem(this.viewKey, JSON.stringify(this.view));
    this.readyColumns();
    cx.notify();
  }
  fold(key, cx) {
    const { folded } = this.view;
    this.setView({ folded: folded.includes(key) ? folded.filter(k => k !== key) : [...folded, key] }, cx);
  }
  hideColumn(key, hide, cx) {
    const { hiddenColumns } = this.view;
    this.setView({ hiddenColumns: hide ? [...hiddenColumns, key] : hiddenColumns.filter(k => k !== key) }, cx);
  }

  // From another page back to the Board or the List, whichever was used last.
  showTickets(cx) {
    this.setView({ boardView: this.view.layout }, cx);
  }

  // ── The Board tab: its keys, and what an action is for ──
  get onTickets() { return this.layout === "board" && ["board", "list"].includes(this.view.boardView); }
  // A question about a change, open on a ticket. See requestChange in ticket-actions.js.
  get prompt() { return askingNow(this); }
  pageKeys() {
    if (!this.current) return this.onTickets ? boardKeys(this) : {};
    return this.current.peek ? { ...boardKeys(this), ...pageKeys(this) } : pageKeys(this);
  }
  pageList() { return this.onTickets && this.file?.length && (!this.current || this.current.peek) ? this.list : null; }
  pageDialog() { return boardDialog(this); }
  pageCommands() { return this.onTickets && this.items ? boardCommands(this) : []; }
  targetIds() { return this.current ? [this.current.id] : this.list?.targets() ?? []; }
  readyColumns() { if (this.list) readyColumns(this, () => VirtualListScrollHandle.new()); }
  cancelDrag(cx) { cancelDrag(this, cx); }

  openTicket(id, cx, options) {
    if (this.layout === "board" && !this.onTickets) this.showTickets(cx);
    if (this.draft) closeDraft(this, cx);
    openPage(this, id, cx, options);
  }
  // Space opens the sheet and closes it. The cursor then moves under it.
  peekTicket(id, cx) { this.current?.peek && this.current.id === id ? closePage(this, cx) : openPage(this, id, cx, { peek: true }); }
  followPeek(id, cx) { if (this.current?.peek && this.current.id !== id) openPage(this, id, cx, { peek: true }); }
  editTicket(key, cx) { editTicket(this, key, cx); }
  // A letter opens the menu of the property on the page.
  openPageMenu(id, cx) { if (currentTicket(this) && !this.error) openMenu(this, id, cx, { back: (this.owner?.keys ?? this.keys)?.handle }); }
  // preset: the values it starts with, over those of the filters.
  newTicket(cx, preset = {}) {
    if (this.layout === "board" && !this.onTickets) this.showTickets(cx);
    openDraft(this, cx, { ...(this.layout === "board" && presets(this)), ...preset });
  }
  // For the views that open one from outside.
  startForm(ticket, cx) { ticket ? this.openTicket(ticket.id, cx) : this.newTicket(cx); }
  // The panel shows its files instead: what is typed in the title or the description is saved, the rest stays.
  blurForm(cx) { if (this.current?.editing) commitEdit(this, cx); }
  showDecision(decision, cx) {
    if (this.owner?.showDecision) return this.owner.showDecision(decision.id, cx);
    this.owner?.openItem?.({ id: decision.id, folder: this.owner.folder() }); // from the side panel
  }

  // What changeTickets asks of the view, see ticket-model.js.
  tell(said, cx) { tellUser(this, said, cx); }
  confirmChange(ids, patch, cx) { confirmChange(this, ids, patch, cx); }
  // Leaves them checked, so that the same key tries again.
  showFailed(failed, cx) {
    this.failures = failed;
    this.list.checked = new Set(failed.map(({ id }) => id));
    this.list.focus(failed[0].id, cx);
  }

  close() {
    this.drag = this.move = null;
    this.current = this.draft = this.pageScroll = null;
    if (this.directorFocus) releaseControls(this);
    for (const handle of [...this.columnScrolls.values(), this.boardScroll]) handle?.release();
    this.columnScrolls.clear();
    this.boardScroll = this.list = null;
  }

  poll(cx) {
    if (this.layout === "board" && !this.list) {
      initControls(this, cx, [], true);
      this.list = createList(this, "tickets");
      this.boardScroll = ScrollHandle.new();
      setupSearch(this);
      this.readyColumns();
      // The tab's own router asks this part. Without one, such as in the sandbox's dialog, the part answers by itself.
      if (!this.owner?.keys) {
        this.keys = keyRouter(this, cx, { page: () => this.pageKeys(), list: () => this.pageList(), dialog: () => this.pageDialog(),
          global: () => this.onTickets ? { c: cx => this.newTicket(cx), "mod-k": cx => openCommands(this, cx, { back: this.keys.handle }) } : {} });
        this.keys.focus();
      }
    }
    if (this.layout !== "board") {
      if (!this.directorFocus) {
        initControls(this, cx, [], true);
        this.keys = keyRouter(this, cx, { page: () => this.current ? this.pageKeys() : {}, dialog: () => this.draft ? draftKeys(this) : null });
      } else if (this.directorDrawn?.size) syncControls(this, cx); // Files draws without cx
    }
    const now = Date.now();
    // Files polls every 500 ms, but an unchanged board and dev list don't trigger a render.
    if (now >= this.nextDevDeadline) {
      this.nextDevDeadline = Infinity;
      cx.notify();
    }
    if (!this.reading && !this.saving && (this.lastAt == null || now - this.lastAt >= POLL_MS)) this.refresh(cx);
    else if (!this.saving && !this.reading && !this.loadingReason && now >= this.reasonRetryAt && this.onTickets) {
      // Resolve at most one ambiguous reason per tick, independent of layout callbacks.
      const ticket = this.open?.find(item => item.status === "blocked" && item.comments?.length > 1
        && !this.reasons.has(item.id) && this.shows(item));
      if (ticket) this.readReason(ticket, cx);
    }
  }

  refresh(cx) {
    if (this.reading || this.saving) { this.lastAt = null; return; }
    this.reading = true; this.lastAt = Date.now();
    const saved = savedChanges(this); // this read holds them
    cx.spawn(async (cx) => {
      try {
        // Through the CLI: the whole store is read there, the view gets a bounded board.
        const text = await readBoard(this.root, { queue: ticketQueue() }, this.owner, cx);
        if (this.lastAt == null || this.saving) return; // a save started while this read was in flight
        if (text !== this.text || this.error || saved.length) {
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
          this.file = items; // the order of the file settles every tie
          this.items = sortTickets(items);
          this.decisions = items.flatMap(t => t.decisions || []);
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
          this.open = this.items.filter((item) => !closed(item.status));
          this.text = text; this.error = null;
          forgetChanges(this, saved);
          // Once the lead picked up a change, it can no longer be taken back.
          if (this.directorToast?.action?.label === "Undo" && !canUndo(this)) this.directorToast.action = null;
          this.readyColumns();
          if (this.drawn) followDrag(this, cx);
          const created = this.byId.get(this.created);
          if (created) {
            this.created = null;
            this.tell({ text: this.shows(created) ? `${created.id} created` : `${created.id} created. The current filters hide it.`,
              action: { label: "Open", run: cx => this.openTicket(created.id, cx) } }, cx);
          }
          if (this.current) readCurrent(this, cx);
          cx.notify();
        }
        // Names and pictures on cards. One small file, no process.
        const team = await readTeam(this.teamRoot);
        if (team !== this.team) { this.team = team; this.readyColumns(); cx.notify(); }
        const at = new Date(Date.now());
        this.synced = `${day(at)}, ${at.toTimeString().slice(0, 5)}`;
      } catch (e) {
        const error = `Cannot read tickets.json: ${message(e)}` + (this.synced ? " · Last sync " + this.synced : "");
        if (this.error !== error) { this.error = error; cx.notify(); }
      } finally {
        this.reading = false;
      }
    });
  }

  shows(ticket) {
    return this.layout === "board" ? boardShows(this, ticket) : listTickets([ticket], this.view.showDone).length > 0;
  }

  async readTicket(id) {
    const ticket = JSON.parse(await ticketCommand(["show", id, "--root", this.root, "--json", "--with-revision"]));
    if (ticket?.id !== id || !STATUSES.includes(ticket.status) || !OWNERS.some(([k]) => k === ticket.assignee)
      || typeof ticket.title !== "string" || typeof ticket.revision !== "string" || !ticket.revision)
      throw new Error(`Cannot verify ${id}. Try again.`);
    return ticket;
  }

  activityBadge(t, ticket, live, compact = false) {
    const queued = queuedRequest(ticket);
    const request = queued && pill("queued", t.dim).tooltip(queued);
    if (expectsDev(ticket) && !matchDev(ticket, live)) {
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

  // A row of the side panel's list.
  row(t, ticket, live) {
    const { id, status, title, detail, updated_at, paused_at } = ticket;
    const dev = ticketDev(t, ticket, live, this);
    const narrow = dev.held || dev.mismatch || dev.lead
      || (expectsDev(ticket) && !dev.terminal && (ticket.waiting_on?.length || queuedRequest(ticket)));
    const badge = this.activityBadge(t, ticket, live, Boolean(ticket.waiting_on?.length));
    const progress = ticketProgress(ticket);
    const estimate = formatMinutes(ticket.estimate_min), spent = formatMinutes(ticket.spent_min);
    const count = ticket.comments?.length;
    const info = [estimate && `est ${estimate}`, spent && `Time in doing ${spent} (excluding pauses)`,
      count && `${count} comment${count > 1 ? "s" : ""}`, age(updated_at)].filter(Boolean).join(" · ");
    const tip = [title, detail, info, needsReason(status) && reasonText(ticket, this)].filter(Boolean).join("\n");
    // The panel owns no focus handles: there a tab stop would do nothing.
    const row = (narrow ? v_flex().py(8).gap(4) : h_flex().items_center().h(32).gap(5))
      .id(`director-tickets-${id}-edit`).flex_none().px(8).border_b_1().border_color(t.divider)
      .when(!this.locked, el => el.hover(s => s.bg(t.hover)).cursor_pointer().on_click((_, cx) => this.startForm(ticket, cx)));
    const heading = narrow ? h_flex().items_center().gap(5) : row;
    heading
      .when(ticket.priority === "now", (el) => el.child(nowBadge(t)))
      .child(data(t, id, 11).flex_none().text_color(t.muted))
      .when(ticket.kind === "investigation", el => el.child(pill("INV", t.ansi5).tooltip("Investigation · Markdown report")))
      .child(div().flex_1().min_w(0).truncate().tooltip(tip)
        .when(Boolean(paused_at) || closed(status), (el) => el.text_color(t.dim))
        .when(closed(status), (el) => el.line_through()).child(title))
      .when(Boolean(paused_at), (el) => el.child(div().text_color(t.ansi3).tooltip("Paused").child("Ⅱ")));
    const details = narrow ? h_flex().items_center().flex_wrap().gap(5) : row;
    details.children(workWarnings(t, dev))
      .when(Boolean(this.pendingDecision(ticket)), el => el.child(this.decisionTag(t, ticket)))
      .when(Boolean(ticket.ci), el => el.child(ciBadge(t, ticket, "row")))
      .when(Boolean(ticket.waiting_on?.length), (el) => el.child(this.waitingBadge(t, ticket)))
      .when(Boolean(badge), (el) => el.child(badge))
      .child(pill(status, statusColor(t, status)))
      .child(ticketOwner(t, ticket.assignee, dev))
      .when(progress != null, (el) => el.child(div().flex_none().font_family(t.type?.data).text_size(11).text_color(t.doing)
        .tooltip(progressTip(ticket, dev)).child(`${progress}%`)))
      .when(progress == null && Boolean(estimate || spent), (el) => el.child(div().flex_none().text_size(11)
        .text_color(overEstimate(ticket) ? t.ansi3 : t.dim).tooltip(info).child(estimate ? `est ${estimate}` : spent)));
    return narrow ? row.child(heading).child(details) : row;
  }

  pendingDecision(ticket) {
    return this.pendingByTicket?.get(ticket.id);
  }

  decisionTag(t, ticket) {
    const d = this.pendingDecision(ticket);
    return badge(t, "Decision", t.action).bg(t.action + "20").tooltip(d.question);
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
      state.text = blockedReason(current);
      if (state.text) cx.notify();
    });
  }

  emptyMessage() {
    return this.items.length ? "No open tickets. Show done or canceled tickets to see them here." : "No tickets yet.";
  }

  // The header of the side panel's list.
  header(t, seg, doneTip) {
    const { showDone } = this.view, busy = this.locked;
    return h_flex().id("director-tickets-header").flex_none().items_center().flex_wrap().gap(8).px(8).py(8).border_b_1().border_color(t.divider)
      .child(div().id("director-tickets-open").text_color(t.secondary).tooltip(this.path).child(`${this.open.length} open`).flex_1().min_w(0).truncate().text_size(12))
      .child(busy ? disabledButton(t, "director-tickets-new", "+ New", busy)
        : seg(t, "director-tickets-new", "+ New", true, "Add a ticket", cx => this.startForm(null, cx)))
      .child(seg(t, "director-tickets-done", showDone ? "✓ Show done" : "Show done", showDone, doneTip, cx => this.setView({ showDone: !showDone }, cx)))
      .when(this.owner?.openBoard, el => el.child(decisionTab(t, this, "director-tickets-decisions-open",
        this.error ? "!" : this.items ? decisionCount(this.decisions) : null,
        { click: () => this.owner.openBoard("decisions"), compact: true }).h(buttonSize.small)));
  }

  render(t, seg, live, cx) {
    this.reducedMotion = t.reducedMotion;
    this.nextDevDeadline = Infinity;
    if (this.items?.some(ticket => ticket.ci)) this.nextDevDeadline = Date.now() + 60000;
    for (const ticket of this.open || []) {
      if (matchDev(ticket, live)) this.binding(ticket).seen = true;
    }
    if (this.layout !== "board") return this.panel(t, seg, live);
    if (!this.list) return div().size_full().bg(t.panel);
    const page = boardPage(t, this, live);
    if (this.keys) this.keys.root(page).when(this.onTickets, el => el.child(commandMenu(t, this, { commands: () => this.pageCommands() })));
    if (cx) syncControls(this, cx);
    return page;
  }

  // The list of the side panel, or the ticket opened in it.
  panel(t, seg, live) {
    const root = v_flex().id("director-tickets-panel").min_h(0).min_w(0).flex_1();
    const note = (text, color) => div().p(10).text_size(12).text_color(color || t.dim).child(text);
    if (this.draft || this.current) return this.keys.root(root.relative().text_color(t.text).font_family(t.type.ui)
      .child(this.draft ? draftForm(t, this, { back: "the tickets" }) : ticketSheet(t, this, live, { back: "the tickets" })).child(toastLayer(t, this)));
    this.notices(t, root, note);
    if (!this.items) return this.error ? root : root.child(note("Loading tickets…"));
    const omitted = this.omitted ? ` (${this.omitted} older tickets omitted: director-ticket list --all)` : "";
    const shown = listTickets(this.items, this.view.showDone);
    return root.child(this.header(t, seg, "Include done and canceled tickets" + omitted))
      .child(v_flex().id("director-tickets-list").flex_1().min_h(0).overflow_y_scrollbar()
        .children(shown.map((item) => this.row(t, item, live)))
        .when(!shown.length, (el) => el.child(note(this.emptyMessage())))).relative().child(toastLayer(t, this));
  }

  // What went wrong, above the list.
  notices(t, root, note) {
    const notice = (key, text, color, clear) => h_flex().flex_none().items_center().pr(8)
      .child(note(text, color).flex_1().min_w(0))
      .child(iconButton(t, this, "director-tickets-dismiss-" + key, directorIcon(t, "close"), "Dismiss", (_, cx) => { clear(); cx.notify(); }));
    if (this.closeNotice) root.child(notice("notice", this.closeNotice, t.ansi3, () => { this.closeNotice = null; }));
    if (this.saveError) root.child(notice("error", this.saveError, t.ansi1, () => { this.saveError = null; }));
    if (this.error) root.child(note(this.error, t.ansi1));
  }
}
