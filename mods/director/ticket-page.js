// One ticket: its form, saving, comments, history and status menu.
// view is the TicketsPart that owns the form.
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, NumberInput, Popup, ScrollHandle, Select, Textarea, TextareaState } from "gpui-base";
import { terminals } from "herdr";
import { buttonSize, radius, type } from "./director.js";
import { avatar, button, initControls, menuList, releaseControls, smallButton } from "./components.js";
import { teamOf, teammate } from "./team.js";
import { OWNERS, STATUSES, STATUS_LABEL, activeConflicts, age, alreadyLeft, ciBadge, ciLink, closed, commentError, commentRequired, conflictAuthors, decisionText, devTerminal, disabledButton, discardHint, editorFields, fieldLabel, fieldName, formComment, formDirty, formState, investigationReview, mergeForm, message, overwriteKey, ownerLabel, reportActions, reportControls, saveTicket, statusColor, ticketCommand, ticketDev, ticketIdentity, ticketOwner, ticketQueue, workWarnings } from "./ticket-model.js";

export function startForm(view, ticket, cx, status = "backlog") {
  if (view.locked) return;
  view.menuId = view.drag = null;
  view.saveError = null;
  const form = view.form = {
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
      ...["", ...(teamOf(view.teamRoot)?.members || []).map(m => m.id), form.member].map(id => "member-" + id)].map(key => "director-tickets-" + key), ...reportControls(ticket?.id)]);
  form.estimate.set_step(1);
  for (const input of [form.title, form.detail, form.estimate, form.dependsOn, form.comment, form.revision, form.pr])
    input?.on("change", (_e, cx) => { form.confirmClose = false; cx.notify(); });
  form.title.on("submit", (_e, cx) => view.submit(cx));
  form.title.focus();
  // An offscreen drawer may not receive a layout callback. Set the second
  // target from the view timer so the transition also runs on a quiet board.
  if (view.layout === "board" && !view.reducedMotion) cx.timer.after(32, cx => {
    if (view.form === form) { form.entered = true; cx.notify(); }
  });
  cx.notify();
}

export function blurForm(view) {
  view.form?.title.blur();
  view.form?.detail.blur();
  view.form?.estimate.blur();
  view.form?.dependsOn.blur();
  view.form?.revision?.blur();
  view.form?.pr?.blur();
  view.form?.comment?.blur();
}

export function closeForm(view) {
  if (!view.form) return;
  view.blurForm();
  view.form.title.release();
  view.form.detail.release();
  view.form.estimate.release();
  view.form.dependsOn.release();
  view.form.revision?.release();
  view.form.pr?.release();
  view.form.comment?.release();
  view.form.trigger.release();
  view.form.menu.release();
  view.form.statusScroll.release();
  view.form.thread?.release();
  view.form.focus.release();
  releaseControls(view.form);
  view.form = null;
  view.reportAction = null;
  view.saveError = null;
}

function formChanges(view, cx, confirmed) {
  const { ticket, status, assignee } = view.form;
  const title = view.form.title.value(), detail = view.form.detail.value();
  if (!title.trim()) {
    view.saveError = "Title is required";
    view.form.title.focus(); cx.notify(); return;
  }
  const raw = view.form.estimate.value().trim(), estimate = raw ? Number(raw) : null;
  if (raw && (!/^\d+$/.test(raw) || !Number.isSafeInteger(estimate) || estimate < 1)) {
    view.saveError = "Enter whole minutes (at least 1), or clear the estimate";
    view.form.estimate.focus(); cx.notify(); return;
  }
  const { comment, error } = formComment(view.form);
  if (error) {
    (view.form.comment ?? view.form.detail).focus(); cx.notify(); return;
  }
  const changes = {};
  if (view.form.kind !== (ticket?.kind ?? "change")) changes.kind = view.form.kind;
  if (estimate !== (ticket?.estimate_min ?? null)) changes.estimate_min = estimate;
  const dependsOn = view.form.dependsOn.value().trim();
  if (dependsOn !== (ticket?.depends_on?.join(", ") ?? "")) changes.depends_on = dependsOn;
  if (comment) changes.comment = comment;
  // Another owner clears the teammate in the CLI.
  if (assignee === "dev" && view.form.member !== (ticket?.member ?? "")) changes.member = view.form.member;
  if (!ticket) return { ...changes, title, detail, assignee, status };
  const revision = view.form.revision.value().trim(), pr = view.form.pr.value().trim();
  if (ticket.ci && !revision) {
    view.form.ciOpen = true;
    view.saveError = "Enter a commit SHA. A CI target can be replaced, not removed.";
    view.form.revision.focus(); cx.notify(); return;
  }
  if (revision !== (ticket.ci?.revision ?? "") || pr !== (ticket.ci?.pr ?? ""))
    changes.ci = { revision, pr };
  if (assignee !== ticket.assignee) changes.assignee = assignee;
  if (title !== ticket.title) changes.title = title.trim();
  if (detail !== (ticket.detail ?? "")) changes.detail = detail;
  if (status !== ticket.status) changes.status = status;
  if (keepsRunning(view, ticket, changes.status) && !(confirmed && view.form.confirmClose)) {
    view.form.confirmClose = true;
    cx.notify(); return;
  }
  if (view.form.action === "force") changes.priority = "now";
  if (view.form.action === "pause") changes.paused = !ticket.paused_at;
  if (!Object.keys(changes).length) { view.closeForm(); cx.notify(); return; }
  return changes;
}

// Closing a ticket does not stop its live dev: the user confirms that first.
export function keepsRunning(view, ticket, status) {
  return Boolean(closed(status) && !closed(ticket.status) && ticket.dev
    && devTerminal(ticket.dev, view.root, terminals(), ticket.dev_instance));
}

export function submit(view, cx, confirmed = false) {
  if (view.saving || view.error || !view.form) return;
  const changes = formChanges(view, cx, confirmed);
  if (!changes) return;
  const { ticket } = view.form;
  const expected = changes.paused ? devTerminal(ticket.dev, view.root, terminals(), ticket.dev_instance) : null;
  save(view, ticket?.id, changes, cx, expected, confirmed);
}

export function save(view, id, changes, cx, expected, confirmed) {
  const form = view.form;
  write(view, id, cx, async () => {
    if (form?.ticket) {
      // A click can fall between polls. Rebase the draft before building the final CLI arguments,
      // keeping the original interrupt target even if a terminal restarts during this read.
      const current = await view.readTicket(id);
      if (view.form !== form) return;
      const action = form.action;
      mergeForm(form, current);
      conflictAuthors(form, current);
      if (action && !form.action) return;
      changes = formChanges(view, cx, confirmed);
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
      const current = await view.readTicket(id);
      if (current.status !== changes.from) throw alreadyLeft(id, changes.from);
      if (!confirmed && keepsRunning(view, current, changes.status)) {
        if (view.prompt) view.prompt.confirm = true;
        else view.startPrompt(current, changes.status);
        return;
      }
      changes.ifRevision = current.revision;
    }
    try {
      await saveTicket(view.root, id, changes, expected, { onSaved: out => {
        if (id && changes.status && view.layout === "board" && view.view.boardView === "board")
          view.savedMove = { id, status: changes.status };
        view.closeForm();
        view.closePrompt();
        if (!id) view.created = out.id;
        view.closeNotice = out.unresolved_decisions?.length
          ? `${id} closed. Still unresolved in Decisions: ${out.unresolved_decisions.join(", ")}` : null;
      } });
    } catch (e) {
      if (e.code === 4 && changes.ifStatus) throw alreadyLeft(id, changes.ifStatus);
      if (e.code === 4 && changes.from) {
        const latest = await view.readTicket(id);
        if (latest.status !== changes.from) throw alreadyLeft(id, changes.from);
        if (latest.revision !== changes.ifRevision) throw new Error("Ticket changed meanwhile. Nothing was changed.");
      }
      // Exit 4 also covers unrelated refusals. Only a different revision indicates a lost race.
      if (e.code !== 4 || !changes.ifRevision || view.form !== form) throw e;
      const latest = await view.readTicket(id);
      if (view.form !== form || latest.revision === changes.ifRevision) throw e;
      mergeForm(form, latest);
      conflictAuthors(form, latest);
      form.overwrite = overwriteKey(form);
      if (!form.overwrite && !form.actionNotice)
        form.actionNotice = "Ticket changed meanwhile. Review the updated fields and save again.";
    }
  });
}

export function postComment(view, cx) {
  const form = view.form, id = form.ticket.id, text = form.comment.value().trim();
  if (view.error || !text || commentError(text) || commentRequired(form.ticket.status, form.status)) return;
  write(view, id, cx, async () => {
    await ticketCommand(["comment", id, "--root", view.root, "--by", "user", "--json", "--queue", ticketQueue(), "--", text]);
    if (view.form === form) form.comment.set_value("");
  });
}

export function write(view, id, cx, action) {
  if (view.saving) return;
  view.lastAt = null; // discard an in-flight board read
  view.saving = id || "new"; view.saveError = view.closeNotice = null;
  cx.notify();
  cx.spawn(async (cx) => {
    try { await action(); }
    catch (e) {
      view.saveError = message(e);
      if (view.landing && !view.prompt) view.putBack(view.landing, cx);
    }
    finally {
      view.saving = null;
      view.refresh(cx);
      cx.notify();
    }
  });
}

function statusSelect(view, t) {
  const form = view.form, open = Boolean(form.menuOpen);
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

function history(view, t, form) {
  const load = (_, cx) => {
    if (form.history) { form.history = null; cx.notify(); return; }
    const state = form.history = {};
    cx.notify();
    cx.spawn(async cx => {
      try {
        const full = await view.readTicket(form.ticket.id);
        state.entries = Array.isArray(full.history) ? full.history.slice().reverse() : [];
      } catch (e) { state.error = message(e); }
      if (view.form === form && form.history === state) cx.notify();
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

function thread(view, t, comments) {
  const form = view.form, id = form.ticket.id;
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

export function editor(view, t, seg, live) {
  const form = view.form, ticket = form.ticket, id = ticket?.id;
  const conflicts = activeConflicts(form);
  const comments = ticket?.comments ?? [];
  const pending = view.decisions.filter(d => ["open", "deferred"].includes(d.status) && d.linked_tickets.includes(id));
  const dev = ticketDev(t, ticket, live, view);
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
    view.closeForm();
    view.directorFocus?.get("director-tickets-" + (view.view.boardView === "decisions" ? "all-decisions" : "view-" + view.view.boardView))?.focus();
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
    .p(view.layout === "board" ? 16 : 12).gap(8).bg(t.panel).text_size(13)
    .border_b_1().border_color(t.border)
    .on_key_down((e, cx) => { if (e.key === "escape" && !form.menuOpen) { cx.stop_propagation(); escape(cx); } })
    .when(!form.confirmClose, el => el.child(h_flex().flex_none().items_center().gap(8).flex_wrap()
      .child(div().flex_1().min_w(0).text_size(type.section).font_semibold().child(id ? `Edit ${id}` : "New ticket"))
      .child(button(t, form, "director-tickets-cancel", "Cancel", (_, cx) => cancel(cx), "ghost").tooltip("Cancel (Esc)"))
      .child(button(t, form, "director-tickets-save", view.saveError ? "Retry" : "Save", error || view.error ? null : (_, cx) => view.submit(cx), "primary")
        .tooltip(error || (view.error ? view.locked : "Save (Enter in title)")))))
    .when(form.confirmClose, el => el.child(h_flex().flex_none().items_center().flex_wrap().gap(8)
      .child(div().text_color(t.attention).child(view.closeQuestion(ticket, dev)))
      .child(button(t, form, "director-tickets-confirm", "Confirm", view.error ? null : (_, cx) => view.submit(cx, true), "primary"))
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
      return el.child(reportActions(t, view, view.root, ticket, cx => {
        if (view.form === form && !formDirty(form)) view.closeForm();
        view.refresh(cx);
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
        .when(Boolean(ticket.ci), row => row.child(ciBadge(t, ticket, "editor")))
        .when(Boolean(ticket.ci?.checked_at), row => row.child(div().text_size(11).text_color(t.dim)
          .child(age(ticket.ci.checked_at)))));
      if (Array.isArray(ticket.ci?.failures)) for (const run of ticket.ci.failures) {
        if (typeof run?.name !== "string" || typeof run.link !== "string") continue;
        el.child(ciLink(t, div().id(`director-tickets-${id}-check-${run.id}`).flex_none().min_w(0).truncate()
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
      const dep = view.byId.get(depId);
      return h_flex().flex_none().items_center().gap(5).text_size(11.5)
        .child(div().flex_1().min_w(0).truncate().tooltip(dep?.title || depId).child(dep ? `${depId} ${dep.title}` : depId))
        .child(div().flex_none().text_color(statusColor(t, dep?.status)).child(`· ${dep?.status ?? "unknown"}`));
    }))
    .when(Boolean(view.saveError || view.error), (el) => el.child(div().flex_none().text_size(12)
      .text_color(t.ansi1).child(view.saveError || view.error)))
    .child(h_flex().flex_none().gap(6).items_center()
      .child(div().text_size(11).text_color(t.dim).child("Status"))
      .child(div().w(110).child(statusSelect(view, t))))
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
    .when(form.assignee === "dev" && Boolean(teamOf(view.teamRoot)?.members.length), el => el.child(teammateChoice(view, t, form)))
    .when((canPause || canForce) && form.status === ticket.status, (el) =>
      el.child(h_flex().flex_none().gap(4).items_center()
        .child(div().text_size(11).text_color(t.dim).child("On save"))
        .when(canPause, (row) => row.child(action("pause", ticket.paused_at ? "Resume" : "Pause",
          ticket.paused_at ? "Ask the lead to continue" : "Interrupt its dev and tell the lead to wait")))
        .when(canForce, (row) => row.child(action("force", "Force now", "Ask the lead to do this first")))))
    .when(Boolean(id), el => el.child(history(view, t, form)))
    .when(comments.length > 0, (el) => el.child(thread(view, t, comments)))
    .when(Boolean(id), (el) => el.child(h_flex().flex_none().items_center().gap(6)
      .child(div().flex_1().min_w(0).child(field("comment", form.comment, Textarea.new(form.comment), 52)))
      .when(required, (row) => row.child(div().text_size(11).text_color(t.ansi3).child("Required")))
      .when(!required, (row) => row.child(!comment || error || view.error
        ? disabledButton(t, "director-tickets-post", "Comment", error || (view.error ? view.locked : "Type a comment first"))
        : seg(t, "director-tickets-post", "Comment", false, "Post just this comment", (cx) => view.postComment(cx))))));
}

// Optional. Without a choice the lead picks who does it.
function teammateChoice(view, t, form) {
  const { members } = teamOf(view.teamRoot), current = teammate(view.teamRoot, form.member);
  // A teammate removed since, or one that came with a clone, stays visible until another is chosen.
  const shown = current && !members.includes(current) ? [...members, current] : members;
  const option = (id, name, icon, off) => {
    const key = "director-tickets-member-" + id, on = form.member === id;
    return smallButton(t, form, key, name, off && !on ? null : (_, cx) => { form.member = id; cx.notify(); }, "ghost", icon)
      .font_normal().border_color(on ? t.accent : t.border).text_color(on ? t.foreground : t.dim)
      .tooltip(off ? `${name} is off. Turn on “Gets work” on the Team page.` : id ? [name, current?.id === id ? current.role : teammate(view.teamRoot, id).role].filter(Boolean).join(" · ") : "The lead picks who does it");
  };
  return h_flex().flex_none().gap(4).items_start()
    .child(div().flex_none().h(buttonSize.small).flex().items_center().text_size(11).text_color(t.dim).child("Teammate"))
    .child(h_flex().id("director-tickets-members").flex_1().min_w(0).max_h(112).overflow_y_scroll().flex_wrap().gap(4)
      .child(option("", "Lead decides"))
      .children(shown.map(m => option(m.id, m.name, avatar(t, m, 16), m.active === false))));
}
