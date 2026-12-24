// The lead header grows into this view. Only the composer can request a terminal send.
import { settings } from "herdr";
import { div } from "gpui-kit";
import { h_flex, v_flex, Input } from "gpui-base";
import { button, smallButton, card, emptyState, engineIcon, sectionLabel, statusPill } from "./components.js";
import { TicketsPart } from "./tickets.js";
import { buttonSize, radius, type } from "./director.js";

const paragraph = text => div().min_w(0).max_w("100%").whitespace_normal().child(text);
const clipped = (s, n = 140) => s.length > n ? s.slice(0, n - 1) + "…" : s;

// A review or a closed ticket alone says nothing about merge or approval.
// Quote explicit lead evidence with attribution, never synthesize a project-wide verdict.
function ticketUpdates(items) {
  const results = [], waits = [], decisions = new Map();
  const closed = ticket => ticket.status === "done" || ticket.status === "canceled";
  // Files can share its full Board snapshot. Match the ten closed tickets read without it.
  const recent = new Set(items.filter(closed)
    .sort((a, b) => String(b.updated_at || "").localeCompare(String(a.updated_at || ""))).slice(0, 10));
  for (const ticket of items) {
    const { id, title, status, ci, activity, waiting_on, paused_at } = ticket;
    for (const d of ticket.decisions || []) if (d.status === "open") decisions.set(d.id, d);
    if (closed(ticket) && !recent.has(ticket)) continue;
    if (ci && ["failed", "passed", "pending", "not_followed"].includes(ci.state)) {
      results.push({ source: id + " · CI " + String(ci.revision || "").slice(0, 7), at: ci.checked_at || ci.started_at,
        text: "CI " + ci.state.replace("_", " "), tone: ci.state });
    }
    const last = ticket.comments?.at(-1);
    if (last?.by === "lead" && typeof last.text === "string"
        && /^(?:merged\b|pushed\b|nothing merged\b|waiting for (?:your |merge )?approval\b|integration[: ])/i.test(last.text)
        && !/secret|password|token|key|bearer|:\/\/|[\w-]{40}/i.test(last.text))
      results.push({ source: id + " · Lead comment", at: last.at, text: clipped(last.text) });
    if (closed(ticket)) continue;
    if (activity?.phase === "integrating")
      results.push({ source: id + " · Lead activity", at: activity.at, text: "Integrating · " + clipped(title) });
    const reason = paused_at ? "Paused" : waiting_on?.length ? "Waiting for " + waiting_on.join(", ")
      : status === "blocked" ? "Blocked" : null;
    if (reason) waits.push({ source: id + " · Board", text: reason + " · " + clipped(title), tone: "pending" });
  }
  return { results, waits, decisions: [...decisions.values()] };
}

export function renderBrief(t, view, brief, team, message, navigate, date) {
  const { turns = [], handoff, checks } = brief.files || {};
  const items = brief.tickets || [];
  const { results, waits, decisions } = ticketUpdates(items);
  const narrow = view.headW < 480;
  const pad = view.headW < 260 ? 6 : narrow ? 12 : 20;
  const body = v_flex().id("lead-brief-scroll").flex_1().min_h(0).min_w(0).overflow_y_scrollbar()
    .when(view.headW < 160, el => el.overflow_scrollbar())
    .p(pad).gap(16).text_size(type.body);
  const source = (label, at) => div().min_w(0).truncate().text_size(12).text_color(t.muted)
    .child([label, date(at)].filter(Boolean).join(" · "));
  const showTurn = turn => {
    const lead = turn.role === "assistant";
    const text = paragraph(turn.text);
    body.child(v_flex().flex_none().gap(8)
      .child(h_flex().items_center().gap(8)
        .child(sectionLabel(t, lead ? "Tech lead" : "You").flex_none().text_color(lead ? t.action : t.secondary))
        .child(div().flex_1()).child(source(brief.transcriptEngine === "codex" ? "Codex" : "Claude Code", turn.at)))
      .child(lead ? text : text.p(12).rounded(radius.card).bg(t.tile)));
  };
  const showUpdate = ({ source: label, at, text, tone }) => {
    const [mark, color] = tone === "passed" ? ["✓", t.working] : tone === "failed" ? ["!", t.danger]
      : tone === "pending" ? ["Ⅱ", t.attention] : ["·", t.secondary];
    body.child(h_flex().flex_none().items_center().flex_wrap().gap(8).bg(t.tile).rounded(radius.action).p(12)
      .child(source(label, at)).child(paragraph(mark + " " + text).text_size(type.control).text_color(color)));
  };
  if (!turns.length && !checks && !results.length && !decisions.length && !waits.length && !team.length && !handoff?.text) {
    body.child(emptyState(t, "No updates yet", "Open the terminal to see the lead.",
      button(t, view, "lead-open", "Open terminal", () => view.selectLead(false), "primary")));
  }
  // Keep the latest exchange and open decisions near the top even on a busy board.
  turns.slice(-2).forEach(showTurn);
  if (checks) {
    const { passed, failed, unknown, at, slug } = checks;
    showUpdate({ source: slug + " · report.json", at,
      text: passed + " passed · " + failed + " failed" + (unknown ? " · " + unknown + " unknown" : ""),
      tone: failed ? "failed" : unknown ? "pending" : "passed" });
  }
  // Reuse the Board card. Route edits to its single revision-checked draft, including Later and Drop.
  const board = {
    width: view.headW - 2 * pad, byId: new Map(items.map(item => [item.id, item])),
    decisionContext: TicketsPart.prototype.decisionContext,
    startDecision: (mode, d) => navigate(d.id, mode, d.revision),
    startForm: ticket => navigate(ticket.id),
  };
  if (decisions.length) body.child(sectionLabel(t, "Needs you").flex_none().text_color(t.action));
  for (const decision of decisions)
    body.child(TicketsPart.prototype.decisionCard.call(board, t, decision).min_w(144).p(Math.min(pad, 16)));
  results.forEach(showUpdate);
  if (team.length) body.child(v_flex().flex_none().gap(8).child(source("Herdr · Dev team"))
    .child(h_flex().flex_wrap().gap(8).children(team.map(({ label, state, engine, name }) => h_flex().items_center().gap(4)
      .tooltip(`${label} · ${name || "Unknown engine"}`).child(engineIcon(t, engine, 20))
      .child(div().text_size(type.control).child(label)).child(statusPill(t, state))))));
  waits.forEach(showUpdate);
  if (handoff?.text) body.child(card(t).flex_none().child(source("Handoff · lead-state.md", handoff.at))
    .child(paragraph(handoff.text).text_size(type.control)));
  if (turns.length > 2) {
    body.child(sectionLabel(t, "Earlier messages").flex_none());
    turns.slice(0, -2).forEach(showTurn);
  }
  const stamp = brief.synced ? Math.min(brief.synced, brief.boardAt || Infinity) : brief.boardAt;
  const composer = v_flex().flex_none().gap(8).px(pad).pb(12).pt(8).border_t_1().border_color(t.divider)
    .child(h_flex().items_center().gap(8)
      .child(source(stamp ? "Last sync" : "Sync pending", stamp)).child(div().flex_1())
      .when(message, el => el.child(paragraph(message.status).text_size(13)
        .text_color(message.pending ? t.attention : message.status === "Sent" ? t.working : t.danger)))
      .when(message?.text && !message.pending && !view.composer.value(), el => el.child(
        smallButton(t, view, "lead-restore", "Restore", (_, cx) => {
          if (view.composer.value() || view.composerFolder !== view.folder()) return;
          view.composer.set_value(message.text);
          delete message.text;
          view.composer.focus();
          cx.notify();
        }))))
    .child(h_flex().items_center().gap(8).rounded(radius.card).border_1().border_color(t.stroke).bg(t.backdrop).p(8)
      .child(div().flex_1().min_w(0).h(32).child(Input.new(view.composer).size_full().text_size(type.body).text_color(t.text)))
      .child(button(t, view, "lead-send", "↑", message?.pending ? null : (_, cx) => view.submitMessage(cx), "primary")
        .w(buttonSize.height).px(0).text_size(buttonSize.icon).accessibility_label("Send message").tooltip("Send message · Enter")));
  // Leave the updates reachable even when the composer would fill the pane.
  const short = view.briefShort && decisions.length;
  if (short) body.child(composer);
  return v_flex().id("lead-brief-content").flex_1().min_h(0).min_w(0)
    .on_size_change(({ height }, cx) => {
      const small = height / (settings().zoom || 1) < 180;
      if (small !== view.briefShort) { view.briefShort = small; cx.notify(); }
    }).child(body).when(!short, el => el.child(composer));
}
