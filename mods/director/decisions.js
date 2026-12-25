// Decisions: the page, the cards, the answer dialog and the tab with its count.
// view is the TicketsPart that owns the draft and the saved state.
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, Radio, ScrollHandle } from "gpui-base";
import { buttonSize, radius, type } from "./director.js";
import { badge, button, card, chip, data, directorIcon, emptyState, focusRing, iconButton, initControls, navTab, releaseControls, sectionLabel, smallButton } from "./components.js";
import { STATUS_LABEL, age, decisionText, discardHint, leadDecision, ticketCommand, ticketQueue } from "./ticket-model.js";
import { write } from "./ticket-page.js";

function decisionDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  const label = `${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[month - 1]} ${day}`;
  return year === new Date().getFullYear() ? label : `${label}, ${year}`;
}
const linkedTickets = (d, byId) => d.linked_tickets.map(id => {
  const linked = byId.get(id);
  return linked ? `${id} ${linked.title} (${STATUS_LABEL[linked.status]})` : id;
}).join("  ·  ");
const unreviewed = d => d.status === "decided_by_lead" && !d.acknowledged_at;
const decisionState = draft => JSON.stringify([draft.selected, Boolean(draft.external), draft.wait, draft.recommended,
  draft.fields.map(field => field.value())]);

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

// A draft always owns the exact revision and option labels that the user saw.
export function closeDecision(view) {
  for (const field of view.decisionDraft?.fields || []) { field.blur(); field.release(); }
  view.decisionDraft?.scroll?.release();
  if (view.decisionDraft?.directorFocus) releaseControls(view.decisionDraft);
  view.decisionDraft = null;
}

export function decisionModal(view) {
  return ["answer", "add"].includes(view.decisionDraft?.mode);
}

export function startDecision(view, mode, d, cx) {
  if (view.decisionModal || view.saving || view.error) return;
  // Switching questions replaces an inline confirmation, never a typed answer.
  if (view.decisionDraft) view.closeDecision();
  view.saveError = null;
  const fields = [];
  const input = (placeholder, value = "") => {
    const field = InputState.new({ placeholder, value });
    fields.push(field);
    return field;
  };
  const draft = view.decisionDraft = { mode, d, fields };
  if (["add", "answer", "text"].includes(mode)) {
    draft.scroll = ScrollHandle.new();
    // In the smallest panes the header becomes the first scroll item.
    draft.reveal = index => {
      if (view.decisionDraft === draft) draft.scroll.scroll_to_item(index + Number(tinyDecision(view)));
    };
    initControls(draft, cx, ["director-tickets-answer", "director-tickets-decision-cancel", "director-tickets-answer-close",
      "director-tickets-answer-send", "director-tickets-create-decision", "director-tickets-answer-custom",
      ...(d?.options || []).map((_, i) => `director-tickets-${d.id}-option-${i}`)]);
  }
  if (mode === "add") {
    draft.tickets = input("Linked tickets, e.g. T-2, T-3", view.form?.ticket?.id || "");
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

function changeDecision(view, d, action, args, cx) {
  if (view.saving) return;
  const draft = view.decisionDraft;
  if (draft && (draft.d?.id !== d?.id || draft.d?.revision !== d?.revision)) {
    view.saveError = "Finish editing the current decision first.";
    cx.notify(); return;
  }
  const options = ["--root", view.root, "--json"];
  if (d) options.push(d.id, "--revision", String(d.revision), "--queue", ticketQueue());
  if (draft?.text?.value().trim()) options.push(`--text=${draft.text.value()}`);
  write(view, d?.id || "decision", cx, async () => {
    await ticketCommand(["decide", action, ...options, ...args]);
    view.closeDecision();
    if (draft?.mode === "answer") {
      const confirmation = view.confirmation = { visible: false };
      cx.timer.after(16, cx => {
        if (view.confirmation === confirmation) { confirmation.visible = true; cx.notify(); }
      });
      cx.timer.after(2400, cx => {
        if (view.confirmation === confirmation) { view.confirmation = null; cx.notify(); }
      });
    }
  });
}

function decisionField(view, t, state) {
  return div().h(36).min_w(0).flex_1().flex_basis(120).px(8).rounded(radius.action).border_1().border_color(t.input).bg(t.background)
    .cursor_text().child(Input.new(state).h_full().w_full().text_size(12.5)
      .text_color(state.value() ? t.foreground : t.dim));
}

function newDecision(view, t, seg, draft, body) {
  const field = (state) => decisionField(view, t, state);
  const row = () => h_flex().flex_none().items_center().gap(6).flex_wrap();
  const save = (_, cx) => {
    const links = draft.tickets.value().split(",").map(s => s.trim());
    const options = draft.options.map(pair => pair.map(s => s.value().trim()));
    const args = ["--by", "user", "--kind", draft.external ? "external_wait" : "user_choice",
      `--recommend=${options[draft.recommended][0]}`, `--why=${draft.why.value().trim()}`];
    if (!links.every(id => /^T-\d+$/.test(id)) || !draft.question.value().trim() || !draft.why.value().trim()
      || options.some(([label, cost]) => !label || !cost)) {
      view.saveError = "Enter ticket IDs, a question, each option and cost, and a reason for the recommendation.";
      draft.reveal(draft.options.length + 5);
      cx.notify(); return;
    }
    if (draft.wait) args.push("--wait");
    if (links.length > 1) args.push(`--link=${links.slice(1).join(",")}`);
    for (const pair of options) args.push("--option", ...pair);
    changeDecision(view, null, "add", [...args, "--", links[0], draft.question.value().trim()], cx);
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

function answerDialog(view, t, draft, body, compact) {
  const { d, selected } = draft;
  const fresh = view.decisions.some(item => item.id === d.id && item.revision === d.revision
    && ["open", "deferred"].includes(item.status));
  const choose = (label, cx) => { draft.selected = label; cx.notify(); };
  const send = (_, cx) => changeDecision(view, d, "answer", selected == null ? [] : [`--option=${selected}`], cx);
  const enabled = fresh && (selected != null || draft.text.value().trim());
  const option = ({ label, cost }, i) => {
    const key = `director-tickets-${d.id}-option-${i}`, checked = selected === label, recommended = label === d.recommended;
    const radio = Radio.new(key).track_focus(draft.directorFocus.get(key)).checked(checked)
      .accessibility_label(label).disabled(!fresh || Boolean(view.saving)).on_change((_, cx) => choose(label, cx))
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
      .child(decisionField(view, t, draft.text))
      .child(button(t, draft, "director-tickets-answer-custom", selected == null ? "✓ Text only" : "Text only",
        view.saving ? null : (_, cx) => { choose(null, cx); draft.text.focus(); }, "ghost")
        .text_color(selected == null ? t.action : t.secondary)))
    .child(decisionText().flex_none().text_color(t.secondary).child("This answers the product question only. No merge or push."))
    .when(!fresh, el => el.child(decisionText().flex_none().text_color(t.danger).child("Decision changed. Cancel and review it again.")));
  return enabled ? send : null;
}

function tinyDecision(view) {
  return view.panelWidth < 144 || view.panelHeight < (view.panelWidth < 220 ? 210 : 140);
}

export function decisionDialog(view, t, seg, draft) {
  const adding = draft.mode === "add", tiny = tinyDecision(view);
  const compact = view.panelWidth < 480 || view.panelHeight < 420;
  const action = compact ? smallButton : button;
  const cancel = (_, cx) => {
    if (view.saving) return;
    view.closeDecision();
    view.saveError = null;
    // Back to the button that opened it, or to Show all if that decision has gone.
    (view.directorFocus.get(adding ? "director-tickets-new-decision" : `director-tickets-${draft.d.id}-make`)
      ?? view.directorFocus.get("director-tickets-all-decisions"))?.focus();
    cx.notify();
  };
  const title = adding ? "New decision" : "Your decision / " + draft.d.linked_tickets[0];
  const head = h_flex().flex_none().items_center()
    .child(sectionLabel(t, title).flex_1().min_w(0).flex_wrap().text_color(t.action))
    .child(iconButton(t, draft, "director-tickets-answer-close", directorIcon(t, "close"), "Close (Esc)", view.saving ? null : cancel));
  // If even the controls would crowd out the text, scroll the whole form.
  const body = v_flex().id("director-tickets-answer-body").min_h(0).min_w(0).flex_initial().gap(compact ? 8 : 12)
    .track_scroll(draft.scroll).overflow_y_scrollbar().when(tiny, el => el.child(head));
  const submit = adding ? newDecision(view, t, seg, draft, body) : answerDialog(view, t, draft, body, compact);
  if (view.saveError || view.error) body.child(decisionText().flex_none().text_color(t.danger).child(view.saveError || view.error));
  const asking = draft.discard === decisionState(draft);
  const actions = h_flex().flex_none().items_center().flex_wrap().justify_end().gap(8)
    .when(asking, el => el.child(decisionText().flex_1().text_color(t.attention).child(discardHint)))
    .child(action(t, draft, "director-tickets-decision-cancel", "Cancel", view.saving ? null : cancel))
    .child(action(t, draft, adding ? "director-tickets-create-decision" : "director-tickets-answer-send",
      view.saving ? "Sending…" : adding ? "Add decision" : "Send decision", view.saving || view.error ? null : submit, "primary"));
  if (tiny) body.child(actions);
  const dialog = v_flex().id("director-tickets-answer").role("dialog").track_focus(draft.directorFocus.get("director-tickets-answer"))
    .w(820).max_w("100%").max_h("100%").min_h(0).when(tiny, el => el.min_w(144))
    .rounded(radius.dialog).shadow_md().p(tiny ? 4 : compact ? 8 : 24).gap(compact ? 8 : 16)
    .border_1().border_color(t.stroke).bg(t.panel).text_size(type.control)
    .on_key_down((e, cx) => {
      if (e.key !== "escape") return;
      cx.stop_propagation();
      const state = decisionState(draft);
      if (view.saving || state === draft.initial || state === draft.discard) return cancel(e, cx);
      draft.discard = state;
      cx.notify();
    })
    .when(!tiny, el => el.child(head)).child(body).when(!tiny, el => el.child(actions));
  return v_flex().absolute().inset_0().p(tiny ? 0 : compact ? 4 : 16).items_center().justify_center().bg(t.scrim)
    .when(view.panelWidth < 144, el => el.id("director-tickets-answer-pan").items_start().overflow_x_scrollbar())
    .on_mouse_down("left", (_, cx) => cx.stop_propagation()).on_click((_, cx) => cx.stop_propagation())
    .on_scroll_wheel((_, cx) => cx.stop_propagation()).child(dialog);
}

// Categories and quoted limits, the same for a question and for a choice of the lead.
function decisionLimits(t, d) {
  const line = (text, color) => decisionText().flex_none().text_color(color).child(text);
  return [
    Array.isArray(d.categories) && line(`Categories · ${d.categories.join(", ")}${d.integration ? " (" + d.integration + ")" : ""}`, t.secondary),
    d.user_limit && line(`User limit · ${d.user_limit}`, t.attention),
  ].filter(Boolean);
}

export function decisionCard(view, t, d, cancel) {
  const draft = view.decisionDraft, editing = draft?.d?.id === d.id;
  const open = d.status === "open", resolved = d.status === "answered" || d.status === "dropped";
  const row = () => h_flex().min_w(0).flex_none().items_center().flex_wrap().gap(8);
  const actionButton = view.width < 480 ? smallButton : button;
  const act = (key, label, action, primary = false) => actionButton(t, view, `director-tickets-${d.id}-${key}`, label,
    view.saving || view.error ? null : (_, cx) => action(cx), primary ? "primary" : "secondary");
  const ticket = view.byId.get(d.linked_tickets[0]);
  const pattern = open && view.width >= 680;
  // The section above says who decides. The card starts with the ticket it is about.
  const item = card(t, open).id(`director-tickets-decision-${d.id}`).flex_none().w_full().bg(t.panel)
    .p(view.width < 260 ? 8 : view.width < 480 ? 12 : 20).text_size(type.control)
    .when(pattern, el => el.relative()
      .child(directorIcon(t, "decision", t.action, 172).absolute().top(8).right(12).h(45)))
    .child(row().when(pattern, el => el.min_h(28).pr(180))
      .child(decisionText().text_color(t.secondary).child(linkedTickets(d, view.byId)))
      .child(data(t, d.id, 12).flex_none().text_color(t.muted))
      .when(d.kind === "external_wait", el => el.child(chip(t, "External wait").max_w("100%").whitespace_normal()))
      .when(d.status === "deferred", el => el.child(badge(t, `Later · ${decisionDate(d.defer_until)}`, t.attention).max_w("100%").whitespace_normal())))
    .child(decisionText().flex_none().text_size(type.section).font_semibold().child(d.question))
    .children(decisionLimits(t, d));
  if (resolved) return item.child(decisionText().flex_none().text_color(t.muted).child(d.status === "dropped" ? "Dropped"
    : `Answered ${age(d.answered_at)} · ${d.answer}${d.answer_text ? " · " + d.answer_text : ""}`));
  item.child(decisionText().flex_none().text_color(t.text).child(`Recommended · ${d.recommended} — ${d.why}`));
  if (view.decisionModal) return item;
  const inline = editing && draft.d.revision === d.revision && (draft.mode === "drop" || draft.date);
  if (!inline) return item.child(row().when(view.width < 480, el => el.gap(buttonSize.gap))
    .child(act("make", "Make decision", cx => view.startDecision("answer", d, cx), true))
    .child(actionButton(t, view, `director-tickets-${d.id}-open`, "Open ticket", ticket?.id && !view.locked
      ? (_, cx) => view.startForm(ticket, cx) : null).tooltip(view.locked || d.linked_tickets[0]))
    .child(act("text", "Add text", cx => view.startDecision("text", d, cx)))
    .child(act("later", "Later", cx => view.startDecision("later", d, cx)))
    .child(div().flex_1())
    .child(act("drop", "Drop", cx => view.startDecision("drop", d, cx))));
  if (draft.mode === "drop") return item.child(row().child(decisionText().child("Remove this wait without giving approval?"))
    .child(act("confirm", "Drop decision", cx => changeDecision(view, d, "drop", [], cx))).child(cancel()));
  return item.child(row().child(decisionText().child("Show again on (YYYY-MM-DD)"))
    .child(decisionField(view, t, draft.date).max_w(130))
    .child(act("defer", "Defer", cx => changeDecision(view, d, "answer", [`--defer-until=${draft.date.value()}`], cx), true))
    .child(cancel()));
}

// A choice the lead already made: a quiet row, with the options and costs on demand.
function leadChoice(view, t, d, cancel) {
  const draft = view.decisionDraft, stacked = view.width < 560, shown = view.openChoices.has(d.id);
  const small = (key, label, tip, click, variant) => smallButton(t, view, `director-tickets-${d.id}-${key}`, label, click, variant)
    .tooltip(tip).accessibility_label(`${label} · ${d.question}`);
  const act = (key, label, tip, action, variant) => small(key, label, tip,
    view.saving || view.error || (draft && key !== "confirm") ? null : (_, cx) => action(cx), variant);
  const reverted = d.status === "reverted";
  const reverting = draft?.mode === "revert" && draft.d.id === d.id && draft.d.revision === d.revision;
  const actions = h_flex().flex_none().max_w("100%").items_center().flex_wrap().gap(buttonSize.gap)
    .when(!reverted && Boolean(d.acknowledged_at), el => el.child(decisionText().text_color(t.muted).child("Acknowledged")))
    .when(!reverted && !d.acknowledged_at, el => el.child(act("ack", "OK", "Keep this choice", cx => changeDecision(view, d, "ack", [], cx))))
    .when(!reverted, el => el.child(act("revert", "Revert", "Ask the lead to undo this choice", cx => view.startDecision("revert", d, cx), "ghost")))
    .child(small("details", shown ? "Hide details" : "Details", "Linked tickets, options and costs", (_, cx) => {
      if (!view.openChoices.delete(d.id)) view.openChoices.add(d.id);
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
      .child(act("confirm", "Confirm revert", "Create the ticket", cx => changeDecision(view, d, "revert", [], cx), "primary")).child(cancel())))
    .when(shown, el => el.child(v_flex().min_w(0).gap(4).p(8).rounded(radius.action).bg(t.tile)
      .child(decisionText().text_color(t.muted).child(`${d.id} · ${age(d.answered_at)}`))
      .child(decisionText().text_color(t.secondary).child(linkedTickets(d, view.byId)))
      .children(decisionLimits(t, d))
      .children(d.options.map(option => h_flex().min_w(0).items_center().flex_wrap().gap(8)
        .child(decisionText().font_semibold().child(option.label))
        .child(decisionText().text_color(t.secondary).child(option.cost))))));
}

// One command per choice, each with the revision on screen: one that changed meanwhile is refused and stays listed.
function acknowledgeAll(view, choices, cx) {
  if (view.saving || view.error || view.decisionDraft) return;
  write(view, "decision", cx, async () => {
    const refused = [];
    for (const d of choices) {
      try {
        await ticketCommand(["decide", "ack", "--root", view.root, "--json", d.id, "--revision", String(d.revision), "--queue", ticketQueue()]);
      } catch (e) {
        if (e.code !== 4) throw e;
        refused.push(d.id);
      }
    }
    if (refused.length) throw new Error(`Changed meanwhile, review again: ${refused.join(", ")}`);
  });
}

// The navigation's own tab opens this page and its Board tab leads back.
export function decisionHeader(view, t) {
  const open = decisionCount(view.decisions), busy = view.decisionDraft || view.saving;
  const waiting = open === 1 ? "1 question needs you" : open ? `${open} questions need you` : "Nothing needs you";
  return h_flex().id("director-tickets-header").flex_none().items_center().flex_wrap().gap(12).p(16).py(24)
    .child(v_flex().min_w(0).gap(4)
      .child(decisionText().text_size(type.title).font_bold().child("Decisions"))
      // An unreadable board has its own message. Never call that one calm.
      .when(!view.error, el => el.child(decisionText().id("director-tickets-waiting").text_size(type.control).text_color(t.secondary).child(waiting))))
    .child(div().flex_1())
    .child(button(t, view, "director-tickets-all-decisions", view.view.showDecisions ? "✓ Show all" : "Show all",
      busy ? null : (_, cx) => view.setView({ showDecisions: !view.view.showDecisions }, cx))
      .tooltip("Include deferred, answered, dropped, acknowledged and reverted decisions"))
    .child(button(t, view, "director-tickets-new-decision", "Decision",
      busy || view.error ? null : (_, cx) => view.startDecision("add", null, cx), "primary", directorIcon(t, "plus", t.ink))
      .tooltip(view.error ? view.locked : "Ask a question about one or more tickets"));
}

export function decisionPage(view, t, seg, header, scrollHeader) {
  const draft = view.decisionDraft;
  const cancel = () => seg(t, "director-tickets-decision-cancel", "Cancel", false, null, cx => {
    view.closeDecision(); view.saveError = null; cx.notify();
  });
  const decisions = view.decisions.filter(d => d.status === "open" || unreviewed(d) || view.view.showDecisions)
    .sort((a, b) => Number(b.id === view.firstDecision) - Number(a.id === view.firstDecision)
      || Number(unreviewed(b)) - Number(unreviewed(a)));
  const open = decisions.filter(d => d.status === "open"), lead = decisions.filter(leadDecision);
  const past = decisions.filter(d => d.status !== "open" && !leadDecision(d));
  const toReview = lead.filter(unreviewed);
  const current = draft?.d && decisions.find(d => d.id === draft.d.id);
  const stale = draft?.d && !view.decisionModal && (!current || current.revision !== draft.d.revision ||
    (draft.mode === "revert" ? current.status !== "decided_by_lead" : !["open", "deferred"].includes(current.status)));
  // Only "Needs you" stands out.
  const heading = (text, quiet) => decisionText().text_size(quiet ? type.body : type.section).font_semibold()
    .text_color(quiet ? t.secondary : t.text).child(text);
  const pad = view.width < 260 ? 4 : view.width < 480 ? 8 : 16;
  // Side by side once both have something and a comfortable width: yours on the left, the lead's on the right.
  const two = Boolean(view.width >= 1100 && (open.length || past.length) && lead.length);
  // One height for every heading, so that both columns start on the same lines.
  const headRow = (...children) => h_flex().flex_none().min_w(0).min_h(buttonSize.height).items_center().flex_wrap().gap(8).children(children);
  const cards = (title, items, quiet) => items.length ? [headRow(heading(title, quiet)), ...items.map(d => view.decisionCard(t, d, cancel))] : [];
  const questions = cards("Needs you", open, false);
  const choices = lead.length ? [v_flex().id("director-tickets-lead-choices").flex_none().w_full().min_w(0).pt(two ? 0 : 8)
    .child(headRow(heading("Decided by your lead", true).flex_1()).mb(pad)
      .when(toReview.length > 1, el => el.child(smallButton(t, view, "director-tickets-ack-all", "OK to all",
        view.saving || view.error || draft ? null : (_, cx) => acknowledgeAll(view, toReview, cx), "secondary")
        .tooltip(`Keep these ${toReview.length} choices. Show all still lets you revert them`))))
    .children(lead.map(d => leadChoice(view, t, d, cancel)))] : [];
  // A link to one choice of the lead opens on it.
  const leadFirst = lead.length && lead[0].id === view.firstDecision;
  const closed = cards("Postponed or closed", past, true);
  const page = view.width < 160 ? 160 : two ? 1360 : 820;
  // The header lines up with the text under it.
  const centred = el => v_flex().flex_none().w_full().min_w(160).items_center()
    .child(el.w_full().min_w(160).max_w(page));
  const column = items => v_flex().flex_1().min_w(0).gap(pad).children(items);
  const body = v_flex().gap(pad).px(pad).pb(pad)
    .when(Boolean(stale),
      el => el.child(h_flex().flex_wrap().gap(6).child(decisionText().child("This decision has changed.")).child(cancel())))
    .when(!stale && !decisions.length, el => el.child(emptyState(t, "No questions or choices to review",
      view.view.showDecisions ? "Your lead's questions will show here." : "Show all to see previous answers.").px(pad)));
  if (two) body.child(h_flex().items_start().gap(32).child(column([...questions, ...closed])).child(column(choices)));
  else body.children(leadFirst ? [...choices, ...questions] : [...questions, ...choices]).children(closed);
  const list = v_flex().id("director-tickets-decisions").flex_1().min_h(0).min_w(0).overflow_y_scrollbar()
    .when(view.width < 160, el => el.overflow_scrollbar())
    .when(scrollHeader, el => el.child(centred(header.p(8).px(pad))))
    .child(centred(body));
  return scrollHeader ? list : v_flex().flex_1().min_h(0).min_w(0).child(centred(header.px(pad))).child(list);
}
