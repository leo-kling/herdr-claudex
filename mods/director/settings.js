// Settings: Tech lead, Developers, agents, accounts, appearance and the Changelog.
// view is the main class's instance. Never import main.js.
import { div, image, svg } from "gpui-kit";
import { h_flex, v_flex, Checkbox, Input, Popover, Popup, Select } from "gpui-base";
import { engineReview, modelPicker } from "./terms.js";
import { props, settings, shared, setShared, closeOverlay } from "herdr";
import { acpAgents, badge, button, card, chip, data, directorIcon, directorMark, effortSlider, engineIcon, iconButton, line, menuList, navTab, popoverTrigger, pressable, sectionLabel, segmented, smallButton, text, toggle, uiIcon, viewport } from "./components.js";
import { buttonSize, radius } from "./director.js";
import { accentHex, accentHSV, accentKey, defaultAccent, parseAccent, presets } from "./accent.js";
import { accentPicker } from "./picker.js";
import { layoutAction } from "./layout.js";
import { acpCatalog } from "./agents.js";
import { BASIC_MODES, CHANGELOG_LINKS, DECISION_PRESETS, DECISIONS_HINT, INTEGRATIONS, LEAD_DECISIONS, LEAD_ENGINES, accountDefaults, acpEngine, base, catalogKey, commitDate, decisionEnabled, defaultChoice, fullEngine, integrationTip, issuePrefs, issueTool, launcherWarning, leadEngine, live, loadChangelog, modelNote, programs, projectTags, tilde, updates, validDevLimit, validText } from "./common.js";

let nextIssueCheck = 0;
const LONG_MENU = 40; // beyond this a menu gets a search field and draws only its first matches

// Release notes carry a day without a time. Read its parts: Date would take it as UTC and could show the day before.
const releaseDate = text => {
  const [, year, month, day] = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text) || [];
  const label = year && commitDate(new Date(year, month - 1, day)).split(",")[0];
  return !label ? text : Number(year) === new Date(Date.now()).getFullYear() ? label : `${label}, ${year}`;
};

// ── Autonomy: how much the lead does alone. The bar's popover and Settings → Autonomy draw the same controls ──
// lead holds the saved values. change(cx, edit) saves a part of them: { integration } or { decisions: { product: true } }.
const presetOf = lead => DECISION_PRESETS.find(preset => LEAD_DECISIONS.every(d => preset.enabled(d.key) === decisionEnabled(lead, d.key)));
const BRANCH_OPTIONS = [
  { key: "branches", id: "branches", label: "Branches",
    tip: "Reviewed work goes to a feature branch per ticket. The lead never commits to, merges into or pushes the base branch." },
  { key: "merge_requests", id: "merge-requests", label: "Open PR/MR", needs: "branches",
    tip: "When the branch is pushed, also open its pull or merge request. The lead never merges it on its own." },
];
const integrationChoice = (t, view, lead, change) => segmented(t, view, "autonomy-integration", { label: "Integration", value: lead.integration,
  options: INTEGRATIONS.map(({ value, label }) => ({ value, label })), onChange: (integration, cx) => change(cx, { integration }) });
const integrationHint = lead => integrationTip(INTEGRATIONS.find(level => level.value === lead.integration) || INTEGRATIONS[1], lead);
const branchToggle = (t, lead, { key, id, label, needs }, change) => toggle(t, "autonomy-" + id, label, lead[key] === true && (!needs || lead[needs] === true),
  (on, cx) => change(cx, { [key]: on || undefined }), Boolean(needs) && !lead[needs], true);
const branchHint = (lead, { tip, needs }) => needs && !lead[needs] ? "Turn on Branches first." : tip;
// Custom only shows when it is what the switches make.
const presetChoice = (t, view, lead, change) => segmented(t, view, "autonomy-preset", { label: "The lead decides", value: presetOf(lead)?.label || "Custom",
  options: [...DECISION_PRESETS.map(({ label }) => ({ value: label, label })), ...presetOf(lead) ? [] : [{ value: "Custom", label: "Custom" }]],
  onChange: (name, cx) => {
    const preset = DECISION_PRESETS.find(p => p.label === name);
    if (preset) change(cx, { decisions: Object.fromEntries(LEAD_DECISIONS.map(d => [d.key, preset.enabled(d.key)])) });
  } });
const presetHint = lead => {
  const on = LEAD_DECISIONS.filter(d => decisionEnabled(lead, d.key));
  return presetOf(lead)?.tip || `${on.length} of ${LEAD_DECISIONS.length} decisions${on.some(d => d.sensitive) ? ", some of them sensitive" : ""}.`;
};
const decisionToggle = (t, lead, d, change) => toggle(t, "autonomy-" + d.key, d.label, decisionEnabled(lead, d.key),
  (on, cx) => change(cx, { decisions: { [d.key]: on } }), false, true);
const sensitiveOn = lead => LEAD_DECISIONS.some(d => d.sensitive && decisionEnabled(lead, d.key));
// Herdr draws a tooltip on one line per line of text.
const wrapTip = (words, columns = 48) => words.replace(new RegExp(`(.{1,${columns}})(?:\\s+|$)`, "gu"), "$1\n").trim();

// Everything in one narrow column, for a popover of 320 px. The state of Customize is on the view.
export function autonomyFields(t, view, { lead, change }) {
  const title = words => text(t, words, "control", t.text).font_medium();
  const note = (words, caution) => text(t, words, "small", caution ? t.attention : t.muted).whitespace_normal();
  const choice = (id, label, tip, control) => line(12).id(`autonomy-${id}-row`).w_full().min_h(28).tooltip(wrapTip(tip))
    .child(text(t, label, "control", t.text).flex_1().min_w(0).whitespace_normal()).child(control);
  const open = Boolean(view.autonomyOpen);
  const list = v_flex().id("autonomy-decisions").w_full().max_h(Math.max(140, viewport().height - 420)).overflow_y_scroll().pr(4).gap(2);
  if (open) for (const sensitive of [false, true]) {
    list.child(text(t, sensitive ? "Sensitive" : "On its own", "small", sensitive ? t.attention : t.muted).pt(sensitive ? 8 : 0).pb(2));
    for (const d of LEAD_DECISIONS) if (Boolean(d.sensitive) === sensitive) list.child(choice(d.key, d.label, d.tip, decisionToggle(t, lead, d, change)));
  }
  return v_flex().w_full().min_w(0).gap(16)
    .child(v_flex().w_full().gap(8).child(title("Integration")).child(line(0).child(integrationChoice(t, view, lead, change)))
      .child(note(integrationHint(lead), lead.integration === "push"))
      .child(v_flex().w_full().children(BRANCH_OPTIONS.map(option =>
        choice(option.id, option.label, branchHint(lead, option), branchToggle(t, lead, option, change))))))
    .child(div().w_full().h(1).flex_none().bg(t.divider))
    .child(v_flex().w_full().gap(8).child(title("The lead decides")).child(line(0).child(presetChoice(t, view, lead, change)))
      .child(note(presetHint(lead), sensitiveOn(lead)))
      .child(line(0).child(smallButton(t, view, "autonomy-customize", "Customize", (_, cx) => { view.autonomyOpen = !open; cx.notify(); }, "ghost")
        .ml(-8).accessibility_label(`Customize, ${open ? "open" : "closed"}`).child(uiIcon(t, open ? "chevron-down" : "chevron-right", 12, t.muted))))
      .when(open, el => el.child(list)));
}

export function gear(view, t, slot) {
  const id = `director-gear-${slot}`;
  return pressable(t, view, h_flex().id(id).flex_none().size(buttonSize.small).items_center().justify_center().rounded(5)
    .text_color(t.dim), id, () => view.openSettings(), "Settings", 5)
    .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Settings")
    .child("⚙");
}

export function devAccountBlocked(view, engine, account, { lead, dev }) {
  if (dev.multi_account?.enabled) return false;
  if (engine === lead.engine) return true;
  if (!account || account === "default") return false;
  return engine !== dev.engine || (view.draftBase && engine !== view.draftBase.dev.engine)
    || account !== view.stateFile?.projects?.[view.stateKey]?.dev?.account;
}

function accountSelect(view, t, role, R, engine, defaults) {
  const { lead, dev } = view.draft, shared = role === "dev" && engine === lead.engine;
  if (shared && !dev.multi_account?.enabled) {
    const folder = defaults.accountDir || view.leadAccountDir(lead);
    const match = view.accounts?.[engine]?.find(a => !folder || folder === "default" ? a.default : a.dir === tilde(folder));
    const label = match?.label || defaults.accountLabel || (folder && folder !== "default" ? base(folder) : "default");
    return div().id("s-dev-account-field").min_w(0).max_w(360).truncate()
      .tooltip(`Same as lead · ${match?.dir || folder || "default account"}. Turn on Allow multiple account devs to change it.`)
      .child(`Same as lead · ${label}`);
  }
  const choices = view.accountChoices(role, { engine, account: R.account });
  const blocked = a => role === "dev" && devAccountBlocked(view, engine, a.value, view.draft);
  const tip = "Turn on Allow multiple account devs in Settings → Dev team to choose another account.";
  const disabled = role === "dev" && !view.draft.dev.multi_account?.enabled && !R.account
    && !choices.some(a => a.value && !blocked(a));
  return settingsSelect(view, t, role, "account", R, choices, value => { R.account = value; }, disabled, blocked, tip);
}

export function settingsSelect(view, t, role, field, R, all, change, disabled = false, blocked = () => false, tip = "") {
  const id = `s-${role}-${field}`, menu = view.menus[id], open = !disabled && view.openSelect === id;
  const current = all.find(a => a.value === (R[field] || "")) || all[0], long = all.length > LONG_MENU;
  let choices = all, more = 0;
  if (long && open) {
    const words = menu.search.value().toLowerCase().split(/\s+/).filter(Boolean);
    // The default and the current choice come first, so they show without a search.
    const found = [...new Set([all[0], current, ...all])].filter(a => words.every(word => `${a.label} ${a.tip}`.toLowerCase().includes(word)));
    choices = found.slice(0, LONG_MENU);
    more = found.length - choices.length;
  }
  const selected = choices.indexOf(current), highlighted = choices.findIndex(a => a.value === menu.value);
  const active = highlighted < 0 ? Math.max(0, selected) : highlighted;
  const toggle = (show, cx) => {
    if (disabled) return;
    view.openSelect = show ? id : null;
    if (show) {
      menu.value = current.value;
      menu.search.set_value("");
      menu.scroll.scroll_to_item(long ? 0 : selected);
      (long ? menu.search : menu.list).focus();
    } else menu.trigger.focus();
    cx.notify();
  };
  const choose = (a, cx) => { if (a && !disabled && !blocked(a)) { change(a.value); toggle(false, cx); } };
  menu.confirm = cx => choose(choices[active], cx);
  const restricted = blocked(current);
  const trigger = h_flex().id(`${id}-trigger`).track_focus(menu.trigger).tab_stop(!disabled)
    .w_full().min_w(0).h(buttonSize.height).px(buttonSize.padding).gap(buttonSize.gap).items_center().rounded(radius.action).border_1()
    .border_color(open || menu.trigger.is_focused() ? t.accent : t.border)
    .when(disabled, el => el.opacity(0.55))
    .when(!disabled, el => el.cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => { cx.stop_propagation(); toggle(!open, cx); }))
    .tooltip(disabled || restricted ? tip : `${current.label} · ${current.tip}`)
    .child(div().flex_1().min_w(0).truncate().child(restricted ? all[0].label : current.label))
    .child(div().flex_none().text_color(t.dim).child("▾"));
  const popup = Popup.new(`${id}-popup`, trigger).w_full().min_w(0).anchor("bottom_left");
  if (open) {
    const rowHeight = 50;
    const list = menuList(`${id}-list`, Math.min(choices.length, 4), rowHeight)
      .w_full().role("list_box").track_focus(menu.list).track_scroll(menu.scroll);
    const keys = (e, cx) => {
      if ((e.key !== "up" && e.key !== "down") || !choices.length) return;
      cx.stop_propagation();
      const step = e.key === "up" ? -1 : 1;
      let index = active;
      // The engine default is always selectable.
      do { index = (index + step + choices.length) % choices.length; }
      while (index !== active && blocked(choices[index]));
      menu.value = choices[index].value;
      menu.scroll.scroll_to_item(index);
      cx.notify();
    };
    if (!long) list.on_key_down(keys);
    choices.forEach((a, i) => list.child(v_flex().id(`${id}-${i}`).role("list_box_option").aria_selected(i === selected)
      .flex_none().h(rowHeight).px(8).justify_center().rounded(5).disabled(blocked(a)).tooltip(blocked(a) ? tip : `${a.label} · ${a.tip}`)
      .when(i === active, (el) => el.aria_active_descendant().bg(t.selected))
      .when(blocked(a), el => el.opacity(0.5))
      .when(!blocked(a), el => el.cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { cx.stop_propagation(); choose(a, cx); }))
      .child(div().truncate().text_color(i === selected ? t.accent : t.foreground).child(a.label))
      .child(div().truncate().text_size(11).text_color(t.dim).child(a.tip))));
    const width = (view.sw || 372) / (settings().zoom || 1);
    popup.content(v_flex().w(Math.min(340, width - 32)).p(8).rounded(radius.panel).shadow_md()
      .bg(t.popover ?? t.background).border_1().border_color(t.border)
      .on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .on_mouse_down_out((_e, cx) => toggle(false, cx))
      .when(long, el => el.gap(4).on_key_down(keys).child(h_flex().h(32).px(8).flex_none().rounded(radius.action).border_1().border_color(t.input).bg(t.tile)
        .child(Input.new(menu.search).h_full().w_full().text_size(13).text_color(t.text))))
      .when(choices.length > 0, el => el.child(list))
      .when(more > 0 || !choices.length, el => el.child(div().px(8).text_size(12).text_color(t.dim)
        .child(choices.length ? `${more} more. Type to narrow the list.` : "Nothing matches."))));
  }
  const select = Select.new(id).accessibility_label(`${role} ${field}`).disabled(disabled).open(open)
    .track_focus(menu.trigger).content_focus_handle(menu.list)
    .on_open_change(toggle).on_confirm((_e, cx) => menu.confirm(cx)).child(popup);
  return v_flex().id(`${id}-field`).w_full().min_w(0).max_w(360).gap(4).child(select)
    .when(restricted, el => el.child(div().text_size(11.5).text_color(t.dim).tooltip(`${current.tip} · ${tip}`)
      .child(`Saved account ${current.label} needs Multiple account devs. Using the default.`)));
}

export function refreshIssues(view, cx, check, periodic = false) {
  const root = view.project;
  if (!root || view.projectFolder !== view.folder()) return;
  cx.spawn(async cx => {
    try {
      const prefs = await issuePrefs(root);
      if (root !== view.project) return;
      if (view.part === "settings") {
        view.issueSaved = prefs.enabled === true;
        view.issueStatus = prefs.status;
        cx.notify();
      }
      if (!check || prefs.enabled !== true || ((periodic || view.part === "main") && Date.now() < nextIssueCheck)) return;
      nextIssueCheck = Date.now() + 15 * 60 * 1000;
      cx.spawn(async () => { try { await issueTool("_check", "--root", root); } catch {} }, { owner: null });
    } catch {
      view.issueStatus = "Cannot read Auto issue settings";
      cx.notify();
    }
  });
}

function autoIssue(view, t) {
  const checked = view.issueDraft ?? view.issueSaved ?? false;
  const status = checked !== view.issueSaved && view.issueSaved != null
    ? checked ? "Enable on save" : "Clear queue on save"
    : view.issueStatus || (checked ? "Checking GitHub…" : "Off");
  const tip = "For this project only. Posts public issues to leo-kling/herdr-director from your GitHub account. "
    + "Includes versions, OS, engine, command, error type and Director stack frames or a filtered lead description. "
    + "Turning off clears this project’s pending reports.";
  return h_flex().id("s-issue-row").items_center().gap(10).flex_wrap().tooltip(tip)
    .child(devCheckbox(view, t, "s-auto-issue", "Auto issue", checked, value => { view.issueDraft = value; }, view.issueSaved == null))
    .child(div().text_size(13).text_color(status.startsWith("Active") ? t.working :
      /^(Paused|Temporary)/.test(status) ? t.attention : t.muted).child(status));
}

export function devCheckbox(view, t, id, label, checked, change, disabled = false, compact = false) {
  return Checkbox.new(id).accessibility_label(label).checked(checked).disabled(disabled)
    .on_change((value, cx) => { if (!disabled) change(value, cx); cx.notify(); })
    .child(h_flex().gap(8).items_center().when(!disabled, el => el.cursor_pointer())
      .child(h_flex().flex_none().size(16).rounded(4).border_1().border_color(checked ? t.action : t.muted)
        .items_center().justify_center().when(checked, (el) => el.bg(t.primary).text_color(t.ink).child("✓")))
      .when(!compact, el => el.child(div().min_w(0).child(label))));
}

function disclosure(view, t, id, label, open, toggle) {
  return pressable(t, view, div().id(id).role("button").flex_none().py(3).rounded(4)
    .text_size(12).text_color(t.dim), id, (_e, cx) => { toggle(!open); cx.notify(); }, `${label}, ${open ? "open" : "closed"}`, 4)
    .hover(s => s.bg(t.hover).text_color(t.foreground)).child(`${label} ${open ? "▾" : "▸"}`);
}

function multiAccountSettings(view, t, dev) {
  const acknowledged = Boolean(dev.multi_account?.ack_at), enabled = acknowledged && dev.multi_account.enabled === true;
  const label = `Multiple account devs${enabled ? " · On" : ""} (not recommended)`;
  const section = v_flex().gap(8).child(disclosure(view, t, "s-dev-multi", label, view.showMulti,
    value => { view.showMulti = value; }).when(enabled, el => el.text_color(t.ansi1)));
  if (!view.showMulti) return section;
  const ackLabel = "I have read and understood", allowLabel = "Allow multiple account devs";
  const warning = [
    "Running devs on several accounts can breach Anthropic's and OpenAI's terms. Both forbid getting around usage",
    "limits or restrictions, and a personal Claude plan is for non-commercial use. Accounts can be limited or closed.",
    "Only use this for a one-off task that needs another account's own setup, such as its browser. You use it at your",
    "own risk: Director and its authors are not responsible.",
  ].join(" ");
  const check = devCheckbox(view, t, "s-dev-multi-ack", ackLabel, acknowledged, (checked) => {
    dev.multi_account = checked ? { enabled: false, ack_at: new Date().toISOString() } : { enabled: false };
  });
  const allow = toggle(t, "s-dev-multi-allow", allowLabel, enabled, checked => {
    if (dev.multi_account?.ack_at) dev.multi_account.enabled = checked;
  }, !acknowledged);
  return section
    .child(card(t).gap(8).p(12).border_color(t.danger)
      .when(/^#[0-9a-f]{6}$/i.test(t.ansi1), (el) => el.bg(t.ansi1 + "14"))
      .child(div().text_size(12).child(warning)))
    .child(check)
    .child(div().id("s-dev-multi-row")
      .when(!acknowledged, (el) => el.tooltip("Tick 'I have read and understood' first"))
      .child(allow));
}

// The settings popup for the lead and the devs of this project.
// Header and footer stay put; the body scrolls, with the two role blocks side by side when the dialog is wide enough.
export function chooseEngine(view, role, engine) {
  if (role.engine === engine) return;
  role.engine = engine;
  view.openSelect = null;
  // Coming back to the saved engine restores what it had. Nothing migrates to another engine.
  const saved = view.draftBase?.lead.engine === engine ? view.draftBase.lead : {};
  for (const k of ["model", "account", "effort"]) role[k] = saved[k] ?? "";
}

function agentIcon(view, t, { key, name }, size) {
  const agent = programs.get(key);
  if (acpEngine(key)) return engineIcon(t, key, size);
  if (agent?.icon) return (agent.tint ? svg(agent.icon).text_color(t.foreground) : image(agent.icon)).size(size).flex_none();
  return h_flex().flex_none().size(size).items_center().justify_center().rounded(4).bg(t.selected)
    .text_color(view.engineTint(t, key)).font_semibold().child(name.slice(0, 1).toUpperCase());
}

function allowAgent(view, t, dev, { key, name, installed }, compact) {
  const allowed = dev.engines.includes(key), locked = dev.engine === key || (!installed && !allowed);
  return devCheckbox(view, t, compact ? `s-dev-allow-${key}` : "s-dev-allowed", compact ? `Allow ${name}` : "Allowed",
    allowed, value => {
      if (value) dev.engines = [...new Set([...dev.engines, key])];
      else if (dev.engine !== key) dev.engines = dev.engines.filter(k => k !== key);
    }, locked, compact);
}

function supportPill(view, t, key, acp) {
  if (acpEngine(key)) {
    const [label, color] = { held: ["Update to review", t.attention], failed: ["Update failed", t.danger], sign_in: ["Sign-in needed", t.attention],
      missing: ["Cannot run", t.danger], new: ["Not checked", t.doing] }[acp?.state] || [];
    return view.pill(t, label || "ACP", color || t.dim, acp?.problem || "Runs over the Agent Client Protocol, in Director’s own terminal view");
  }
  return fullEngine(key)
    ? view.pill(t, "Full support", t.dim, key === "agy" ? "Model, effort, permissions, session status and usage (one account)"
      : "Model, effort, account, session status and usage")
    : view.pill(t, "Basic support", t.dim, "Activity only. No model, effort, detailed session status or usage.");
}

export function agentList(view, t, dev, stacked) {
  const height = (view.sh || 600) / (settings().zoom || 1);
  const missing = view.engines.filter(row => !row.installed).length;
  const list = v_flex().id("s-dev-list").gap(4).overflow_y_scroll()
    .max_h(stacked ? Math.max(112, height * 0.3) : Math.max(160, height - 220));
  // loadEngines sorts installed agents first.
  for (const [i, row] of view.engines.entries()) {
    if (i === view.engines.length - missing) {
      list.child(disclosure(view, t, "s-dev-missing", `Not installed (${missing})`, view.showMissing,
        value => { view.showMissing = value; }).px(6));
      if (!view.showMissing) break;
    }
    const { key, name, installed } = row, selected = key === view.selectedAgent;
    list.child(h_flex().flex_none().items_center().gap(8).px(8).rounded(radius.action)
      .when(selected, el => el.bg(t.selected)).when(!installed, el => el.opacity(0.6).text_color(t.dim))
      .child(allowAgent(view, t, dev, row, true))
      .child(pressable(t, view, h_flex().id(`s-dev-agent-${key}`).min_w(0).flex_1().gap(6).items_center().min_h(buttonSize.height), `s-dev-agent-${key}`,
      (_e, cx) => { view.openSelect = null; view.selectedAgent = key; cx.notify(); }, `Settings for ${name}`, 4)
        .hover(s => s.bg(t.hover)).tooltip(acpEngine(key) ? `${name} · ACP` : `${name} (${key})`)
        .child(agentIcon(view, t, row, 16))
        .child(v_flex().flex_1().min_w(0).py(3).gap(2)
          .child(div().truncate().when(selected, el => el.font_semibold().text_color(t.accent)).child(name))
          .when(!fullEngine(key) && row.acp?.state !== "ready", el => el.child(h_flex().child(supportPill(view, t, key, row.acp)))))
        .when(dev.engine === key, el => el.child(badge(t, "Default", t.action)))));
  }
  return v_flex().p(4).gap(4).rounded(radius.card).bg(t.panel).border_1().border_color(t.stroke)
    .on_scroll_wheel((_e, cx) => cx.stop_propagation())
    .when(!stacked, el => el.w(216).flex_none()).child(list)
    .child(button(t, view, "s-dev-add", "Add agent", (_e, cx) => { view.openSelect = null; view.agentsPart.open(cx); }, "ghost", directorIcon(t, "plus", t.action))
      .text_color(t.action).tooltip("Add an agent that speaks the Agent Client Protocol"));
}

function agentDetail(view, t, dev, row, stacked, modeLine, line, fullSettings) {
  const { key, name, installed, yolo_flags } = row, agent = dev.agents[key];
  const makeDefault = installed && dev.engine !== key ? cx => {
    if (!dev.engines.includes(key)) dev.engines.push(key);
    dev.engine = key;
    cx.notify();
  } : null;
  const detail = v_flex().id("s-dev-detail").min_w(0).gap(8).when(!stacked, el => el.flex_1())
    .child(h_flex().gap(6).items_center()
      .child(agentIcon(view, t, row, 20))
      .child(div().flex_1().min_w(0).truncate().font_semibold().tooltip(name).child(name))
      .child(supportPill(view, t, key).flex_none())
      .when(!acpEngine(key), el => el.child(div().text_size(11.5).text_color(t.dim).child(installed ? "installed" : "not installed"))))
    .child(h_flex().gap(12).items_center().flex_wrap()
      .child(allowAgent(view, t, dev, row, false))
      .child(dev.engine === key ? badge(t, "Default", t.action).tooltip("The default is always allowed.")
        : view.actionButton(t, `s-dev-default-${key}`, "Use by default",
          installed ? `Allow ${name} and use it by default` : "Not installed", makeDefault)));
  if (acpEngine(key)) return fullSettings(detail.child(view.agentsPart.status(t, key, name, row.acp))
    .when(installed && !dev.engines.includes(key), el => el.child(div().text_size(12).text_color(t.muted).whitespace_normal()
      .child("Tick Allowed, then Save, so the devs of this project can use it."))), "dev", agent, key)
    .child(view.agentsPart.about(t, key, name, row.acp, line, dev.engine === key));
  if (key === "agy") return fullSettings(detail, "dev", agent, key);
  if (fullEngine(key)) return fullSettings(detail, "dev", agent, key).child(multiAccountSettings(view, t, dev));
  const hint = yolo_flags?.length ? `${BASIC_MODES.yolo} adds ${yolo_flags.join(" ")}` : `${BASIC_MODES.yolo} has no effect here until you add the agent's flag in Command.`;
  return detail
    .child(modeLine("dev", agent, key, "Mode"))
    .child(div().text_size(11.5).text_color(t.dim).child(hint))
    .child(line("Command", [div().id("s-dev-command").w_full().min_w(0).h(32).px(8).flex().items_center()
      .rounded(radius.action).border_1().border_color(t.input).bg(t.background).cursor_text()
      .tooltip("Leave empty to use the configured or catalog command.")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(Input.new(view.commandInputs.get(key)).h_full().w_full().text_size(12.5).text_color(t.foreground))]));
}

function renderChangelog(view, t, root) {
  const list = v_flex().p(16).gap(8);
  if (!updates.releases?.length) list.child(div().text_color(t.dim)
    .child(updates.loading ? "Loading…" : updates.releasesFailed ? "Cannot load release notes. Check for updates to retry."
      : "No release notes available."));
  const releases = updates.releases || [];
  const installed = releases.findIndex(release => release.installed);
  for (const [i, release] of releases.entries()) {
    if (installed >= 0 && i === installed + 1) {
      list.child(disclosure(view, t, "s-older", `Older releases (${releases.length - i})`, view.showOlder,
        value => { view.showOlder = value; }));
      if (!view.showOlder) break;
    }
    const heading = h_flex().gap(8).items_center()
      .child(div().font_semibold().child(`v${release.version}`))
      .child(div().text_color(t.dim).child(releaseDate(release.date)));
    if (release.installed) heading.child(badge(t, "installed", t.action));
    if (release.new) heading.child(badge(t, "new", t.working));
    const block = card(t).gap(8).child(heading);
    for (const entry of release.entries) block.child(div().child(`• ${entry}`));
    list.child(block);
  }
  root.child(div().id("s-releases").flex_1().min_h(0).overflow_y_scrollbar().child(list));
  const notice = updates.space === view.spaceId && updates.notice;
  root.child(h_flex().id("s-changelog-foot").flex_none().px(16).py(10).gap(8).items_center().flex_wrap()
    .border_t_1().border_color(t.border)
    .children(CHANGELOG_LINKS.map(({ id, label, url }) =>
      smallButton(t, view, id, label, (_e, cx) => cx.open_url(url), "ghost").text_color(t.secondary).tooltip(url)))
    .child(div().flex_1().min_w(notice ? 120 : 0).truncate().text_color(updates.failed ? t.ansi1 : t.ansi2)
      .when(Boolean(notice), (el) => el.tooltip(notice).child(notice)))
    .child(view.updateButton(t)));
  return root;
}

export function applyAccent(view, value, cx, position) {
  const color = position ? accentHex(position) : parseAccent(value);
  view.invalidAccent = !color;
  if (color) {
    view.accentPosition = position || accentHSV(color, view.accentPosition);
    view.accentColor = color;
    if (position && view.accentInput.value() !== color) view.accentInput.set_value(color);
    // Keep pointer previews local. Publishing also invalidates palettes in every other view.
    if (!view.accentDrag && color !== shared(accentKey)) setShared(accentKey, color);
  }
  cx.notify();
}

function accentPopup(view, t) {
  const open = Boolean(view.pickerOpen);
  const toggle = (show, cx) => {
    if (view.accentDrag) return;
    view.pickerOpen = show;
    view.directorFocus.get(show ? "s-accent-field" : "s-accent-picker").focus();
    cx.notify();
  };
  const trigger = popoverTrigger(t, view, "s-accent-picker", "Pick color, current accent " + view.accentColor,
    (_e, cx) => toggle(!open, cx), div().size(18).rounded(5).bg(view.accentColor).border_1().border_color(t.muted), "Pick color")
    .bg(t.tile).border_color(open ? t.action : t.input);
  const menu = Popover.new("s-accent-popup").anchor("top_left").trigger(trigger).open(open)
    .track_focus(view.directorFocus.get("s-accent-field")).on_open_change(toggle);
  if (!open) return menu;
  const zoom = settings().zoom || 1;
  return menu.content(accentPicker(t, view, cx => toggle(false, cx),
    (view.sw || 400) / zoom, (view.sh || 280) / zoom));
}

function accentRow(view, t) {
  const swatches = presets.map(([name, color]) => {
    const selected = color === view.accentColor, first = color === defaultAccent;
    const label = name + (first ? " (default)" : "");
    const dot = div().size(16).rounded_full().bg(color).flex_none();
    return button(t, view, "s-accent-" + name, first ? "Default" : "", (_e, cx) => {
      view.applyAccent(color, cx, accentHSV(color));
    }, "ghost", dot).px(5).gap(first ? 5 : 0).aria_selected(selected).accessibility_label(label)
      .tooltip(label + " · " + color).when(selected, el => el.bg(t.selected).border_color(t.action));
  });
  return h_flex().flex_wrap().items_center().gap(8)
    .child(div().child("Accent color"))
    .child(h_flex().items_center().flex_wrap().gap(4).children(swatches))
    .child(accentPopup(view, t))
    .child(h_flex().id("s-accent-hex").w(92).h(32).px(8).items_center().gap(6).rounded(radius.action)
      .border_1().border_color(view.invalidAccent ? t.danger : t.input).bg(t.tile).cursor_text()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(Input.new(view.accentInput).h_full().flex_1().min_w(0).font_family(t.type.data)
        .text_size(13).text_color(t.text).accessibility_label("Custom accent hex color")))
    .child(div().text_size(12).text_color(view.invalidAccent ? t.danger : t.muted)
      .child(view.invalidAccent ? "Use #RRGGBB. Kept " + view.accentColor + "." : "Applies immediately to all projects."));
}

export function renderSettings(view, t, cx) {
  const P = props() || {}, version = view.versionInfo(), connecting = Boolean(view.connections?.shown);
  const root = v_flex().id("director-settings").size_full().min_h(0).overflow_hidden().bg(t.panel).text_color(t.text).text_size(t.type.control)
    .on_size_change((s, cx) => {
      if (Math.abs((view.sw || 0) - s.width) > 4 || Math.abs((view.sh || 0) - s.height) > 4) {
        view.sw = s.width; view.sh = s.height; cx.notify();
      }
    });
  root.child(h_flex().id("s-head").flex_none().h(56).px(16).gap(8).items_center().border_b_1().border_color(t.divider)
    .child(directorMark(t))
    .child(h_flex().role("tab_list").flex_none().gap(4)
      .child(navTab(t, view, "s-settings", "Settings", !view.showChangelog && !connecting, (_e, cx) => {
        if (!view.showChangelog && !connecting && !view.agentsPart?.busy && view.agentsPart?.view) view.agentsPart.view = null;
        view.showChangelog = false;
        if (view.connections) view.connections.shown = false;
        cx.notify();
      }).tooltip("Lead and dev settings"))
      .child(navTab(t, view, "s-connections", "Connections", !view.showChangelog && connecting, (_e, cx) => {
        view.showChangelog = false;
        if (!view.connections.shown) view.connections.open(cx);
        cx.notify();
      }).tooltip("Outside tools, for every project"))
      .child(navTab(t, view, "s-changelog", "Changelog", Boolean(view.showChangelog), (_e, cx) => {
        view.showChangelog = true;
        if (!updates.loading && !updates.releases?.length) cx.spawn(() => loadChangelog(view));
        cx.notify();
      }).tooltip("Director releases and updates")))
    .when(Boolean(version) && !(view.sw && view.sw / (settings().zoom || 1) < 520), el => el.child(data(t, version.label, 12).min_w(0).truncate().text_color(t.muted).tooltip(version.tip)))
    .child(connecting && !view.showChangelog ? div().flex_1() // for every project
      : div().flex_1().min_w(0).truncate().text_color(t.secondary).tooltip(view.folder()).child(`· ${base(view.folder())}`))
    .child(iconButton(t, view, "s-close", directorIcon(t, "close"), "Close without saving", () => closeOverlay(P.overlay))));
  if (view.showChangelog) return renderChangelog(view, t, root);
  if (connecting) return root.child(view.connections.render(t, cx));
  if (view.agentsPart?.view) return root.child(view.agentsPart.render(t, cx));
  if (!view.ready) return root.child(div().p(16).text_color(t.dim).child("Loading…"));
  const loadError = text => div().text_color(t.ansi1).child(text.replace(/^Lead paused\. /, ""));
  const retry = () => h_flex().child(view.actionButton(t, "s-retry", view.retrying ? "Retrying…" : "Retry", "Try again",
    view.retrying ? null : cx => view.retrySettings(cx)));
  if (view.settingsError) return root.child(v_flex().p(16).gap(12).child(loadError(view.settingsError)).child(retry()));
  const accentLine = accentRow(view, t);
  // The dialog reports window pixels, like the headers. The columns need logical ones.
  const width = (view.sw || 0) / (settings().zoom || 1), wide = width >= 1040, stacked = width < 680;
  const D = view.draft, { dev, lead } = D;
  view.syncModelChoices(cx, D);
  const choice = (id, label, on, click, tip, caution = false) =>
    pressable(t, view, chip(t, label, on).id(id).max_w_full().truncate().px(buttonSize.smallPadding).py(0)
      .h(buttonSize.height).flex().items_center()
      .bg(on ? t.action + "14" : t.panel).when(caution, el => el.text_color(t.attention)), id,
    (_e, cx) => { click(); cx.notify(); }, on ? `${label}, selected` : label)
      .role("button").aria_selected(on).hover(s => s.bg(t.hover)).tooltip(tip || label);
  const line = (label, items) => h_flex().gap(8).items_start()
    .child(h_flex().w(84).h(buttonSize.height).flex_none().items_center().text_color(t.secondary).child(label))
    .child(h_flex().flex_1().min_w(0).flex_wrap().gap(4).children(items));
  const note = text => div().text_size(13).text_color(t.muted).whitespace_normal().child(text);
  const modeLine = (role, R, engine, label, model) => {
    const items = view.modeChoices(engine).map(m =>
      choice(`s-${role}-o-${m.value}`, m.value === "yolo" ? "Auto-approve" : "Ask first", R.mode === m.value,
        () => { R.mode = m.value; }, `${m.label} · ${m.tip}`, m.value === "yolo"));
    if (role !== "dev") return line(label, items);
    if (model?.auto_unavailable) {
      const warning = "Engine review unavailable for this model.";
      return v_flex().gap(4).child(line(label, items)).child(note(warning).when(R.mode === "auto", el => el.text_color(t.ansi3)));
    }
    if (leadEngine(engine) && row.installed && row.auto_flags?.length) {
      const review = engineReview(engine);
      items.push(choice("s-dev-o-auto", review.label, R.mode === "auto", () => { R.mode = "auto"; },
        `${engine} ${row.auto_flags.join(" ")} · ${review.tip}`));
      return v_flex().gap(4).child(line(label, items)).when(R.mode === "auto", el => el.child(note(review.tip)));
    }
    if (R.mode !== "auto") return line(label, items);
    return v_flex().gap(4).child(line(label, items)).child(note(
      `Engine review unavailable. ${row.auto_error || "Choose another mode before launching."}`).text_color(t.ansi3));
  };
  const fullSettings = (panel, role, R, engine) => {
    const terms = view.termsFor(engine), agy = engine === "agy";
    const account = role === "dev" ? view.teamAccount(engine, D) : view.leadAccountDir(R);
    const defaults = accountDefaults(view, cx, engine, account);
    const acp = acpEngine(engine);
    const catalog = acp ? acpCatalog(engine) : view.catalogs.get(catalogKey(engine, account)) || { loading: true, models: [], efforts: [] };
    const pinned = (view.config.models?.[engine] || []).filter(validText);
    // Keep the saved version available if the user tries another model before saving.
    const savedId = role === "dev" ? view.draftBase?.dev.agents[engine]?.model
      : view.draftBase?.lead.engine === engine ? view.draftBase.lead.model : "";
    const picker = modelPicker(engine, R, catalog, defaults, pinned, savedId);
    const { selected, levels, level, fallback, chooseEffort } = picker;
    const reset = selected?.variants && !selected.bare ? "Use the default Antigravity model and effort" : "Use the engine default";
    if (acp) {
      // Only what the agent offers, plus a saved choice it has dropped since, so it can be cleared.
      const lost = [R.model && !picker.rows.has(R.model) && R.model, R.effort && !levels.includes(R.effort) && R.effort].filter(Boolean);
      const models = catalog.models.length > 0 || R.model, efforts = levels.length > 0 || R.effort;
      return panel.when(models, el => el.child(line("Model", [view.modelSelect(t, role, picker, defaults, pinned)])))
        .when(efforts, el => el.child(line(terms.effort, [effortSlider(t, view, role, terms.effort, levels, level, defaultChoice(fallback), chooseEffort, "Use the agent’s own default")])))
        .when(lost.length, el => el.child(note(`Not offered by this agent now: ${lost.join(", ")}. Devs use its default instead.`).text_color(t.attention)))
        .when(!models && !efforts, el => el.child(note(acpAgents.get(engine)?.state === "sign_in" ? "Its models and efforts show here once you sign in and check again."
          : acpAgents.get(engine)?.options?.checked_at ? "This agent offers no choice of model or effort."
          : "Its models and efforts show here after the first check.")))
        .child(modeLine(role, R, engine, terms.mode, selected));
    }
    panel
      .child(line("Model", [view.modelSelect(t, role, picker, defaults, pinned)]))
      .child(note(modelNote(engine, catalog, selected)))
      .child(line(terms.effort, [effortSlider(t, view, role, terms.effort, levels, level,
        selected && !levels.length ? "Not adjustable" : defaultChoice(fallback), chooseEffort, reset)]))
      .child(modeLine(role, R, engine, terms.mode, selected));
    // Antigravity signs in through the OS keyring, not a config folder: one account, nothing to choose.
    if (!agy) return panel.child(line("Account", [accountSelect(view, t, role, R, engine, defaults)]));
    return panel
      .child(line("Account", [h_flex().h(24).min_w(0).items_center().gap(6)
        .tooltip("Antigravity keeps its sign-in in the system keychain: devs use the account agy is signed in with.")
        .child(div().min_w(0).truncate().child(defaults.accountLabel || "Signed-in account"))
        .child(div().flex_none().text_color(t.dim).child("· one account"))]))
      .when(Boolean(defaults.auth), (el) => el.child(line("Sign-in", [h_flex().h(24).items_center()
        .child(div().min_w(0).truncate().child(defaults.auth))])));
  };
  const panel = title => card(t).gap(8)
    .child(div().text_size(19).font_semibold().child(title));
  const leadPanel = fullSettings(panel("Tech lead").when(wide, el => el.w(426).flex_none())
    .child(line("Engine", LEAD_ENGINES.map(e => choice(`s-lead-e-${e}`, view.engineName(e),
      lead.engine === e, () => view.chooseEngine(lead, e))))), "lead", lead, lead.engine)
    .child(sectionLabel(t, "Integration").pt(8).border_t_1().border_color(t.stroke))
    .child(note("Command permissions and integration are independent."))
    .child(h_flex().flex_wrap().gap(4).children(INTEGRATIONS.map(level =>
      choice(`s-lead-integration-${level.value}`, level.label, lead.integration === level.value,
        () => { lead.integration = level.value; }, integrationTip(level, lead), level.value === "push"))))
    .child(note(integrationTip(INTEGRATIONS.find(i => i.value === lead.integration), lead)))
    .child(view.branchChoices(t, "s-lead", lead, (_cx, edit) => Object.assign(lead, edit)))
    .child(note(DECISIONS_HINT).text_color(t.foreground))
    .child(sectionLabel(t, "Automation").pt(8).border_t_1().border_color(t.stroke))
    .child(toggle(t, "s-lead-watch", "Wake on events", lead.watch !== false,
      value => { lead.watch = value; }))
    .child(note("When idle, the lead checks dev updates and ready tickets even if this tab is hidden. Each wake uses your plan."))
    .child(toggle(t, "s-lead-ci", "Follow GitHub CI", lead.follow_ci === true,
      value => { lead.follow_ci = value; }, lead.watch === false))
    .child(note(lead.watch === false ? "Enable Wake on events to follow GitHub CI."
      : "Use signed-in gh to check pushed commits every 2 min for up to 24 h. Failures wake the lead."));
  const row = view.engines?.find(e => e.key === view.selectedAgent);
  const devPanel = !view.engines ? panel("Dev team").when(wide, el => el.flex_1())
    .when(!view.enginesError, el => el.child(note("Loading agents…")))
    .when(view.enginesError, el => el.child(loadError(view.enginesError)).child(retry()))
    : panel("Dev team").when(wide, el => el.flex_1())
    .child(note("Devs use these settings at their next start."))
    .child(h_flex().items_center().gap(8).flex_wrap()
      .child(div().child("Max concurrent devs"))
      .child(div().id("s-dev-max-concurrent").w(88).h(32).px(8).flex().items_center()
        .rounded(radius.action).border_1().border_color(t.input).bg(t.panel).cursor_text()
        .tooltip("Each live dev uses one slot until it exits. Lowering the limit keeps current devs running.")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Input.new(view.devLimitInput).h_full().w_full().text_size(12.5).text_color(t.foreground)))
      .child(note("Across all agents. Leave empty for no limit.")))
    .child(h_flex().items_center().gap(8).flex_wrap()
      .child(devCheckbox(view, t, "s-dev-spread-load", "Spread load across providers", dev.spread_load !== false,
        value => { dev.spread_load = value ? undefined : false; }))
      .child(note("Each new dev goes to the allowed agent with the most plan left. Switches providers, never accounts.").min_w(0)))
    .child((stacked ? v_flex() : h_flex().items_start()).gap(12)
      .child(view.agentList(t, dev, stacked))
      .child(agentDetail(view, t, dev, row, stacked, modeLine, line, fullSettings)));
  const saving = view.savingSettings;
  const save = (restart) => (cx) => {
    if (view.savingSettings) return;
    view.savingSettings = true;
    view.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (view.engines) {
          const value = view.devLimitInput.value().trim();
          if (value && (!/^\d+$/.test(value) || !validDevLimit(Number(value))))
            throw new Error("Max concurrent devs must be a positive whole number or empty.");
          D.dev.max_concurrent = value ? Number(value) : undefined;
        }
        await view.saveRoles(view.engines ? D : { lead });
        if (view.issueDraft != null && view.issueDraft !== view.issueSaved) {
          const result = await issueTool("_set", view.issueDraft ? "on" : "off", "--root", view.project).catch(() => null);
          if (result?.code !== 0) throw new Error("Settings saved. Could not save Auto issue."
            + (restart ? " The lead was not restarted." : ""));
        }
        if (restart) setShared("director.restart", { space: (props() || {}).space, folder: view.folder(), at: Date.now() });
        closeOverlay((props() || {}).overlay);
      } catch (e) { view.error = String(e?.message ?? e); }
      finally { view.savingSettings = false; cx.notify(); }
    });
  };
  const layout = view.chrome || { busy: true };
  const layoutLabel = layout.confirm ? "Confirm switch" : layout.enabled ? "Refresh" : "Turn on";
  const source = `“${layout.source}”`;
  const effect = "Cosmetic only: shows the Director logo on its tab and pane headers instead of the agent icon.";
  const detail = layout.missing ? `Your original layout ${source} was deleted. Turn off to switch to Herdr’s main layout.`
    : layout.message || (layout.busy ? "Checking Herdr layout…"
      : !layout.enabled ? `${effect} To do it, Herdr switches all spaces to a copy of your current layout ${source}. Turn off to restore it.`
      : !layout.selected ? `Another layout is active. Turn off to remove the unused copy of ${source} without switching layouts.`
      : layout.confirm ? `${effect} Herdr switches all spaces to a fresh copy of your original layout ${source}. Turn off to restore it.`
      : `${effect} ${layout.stale ? "The copy is out of date. " : ""}Refresh to copy changes from ${source}. Turn off to restore the original.`);
  const layoutRow = h_flex().flex_wrap().gap(8).items_center()
    .child(div().child("Director icon in tabs"))
    .child(div().flex_1().min_w(210).child(note(detail))
      .when(layout.tabsOnly, el => el.child(note("Tabs only: your pane header is customised."))))
    .when(!layout.busy && !layout.missing && (layout.enabled ? layout.selected : !layout.message), el =>
      el.child(view.actionButton(t, "s-layout", layoutLabel, layoutLabel, cx => {
        if (layout.confirm) layoutAction(view, cx, layout.enabled ? "refresh" : "enable");
        else { layout.confirm = true; layout.message = null; cx.notify(); }
      })))
    .when(layout.enabled || layout.confirm, el => el.child(view.actionButton(t, "s-layout-off",
      layout.confirm ? "Cancel" : layout.missing ? "Turn off to main" : "Turn off", "Director icon in tabs", cx => {
        if (layout.confirm) { layout.confirm = false; cx.notify(); }
        else layoutAction(view, cx, layout.missing ? "disable-main" : "disable");
      })));
  const restartNote = "Restart tries to resume with the same engine and account. A change or a failed resume starts a new conversation.";
  const batch = live.get(view.spaceId)?.batch;
  const warnings = new Set();
  for (const [addr, st] of Object.entries(batch?.status || {})) {
    if (st?.dropped_args) warnings.add(`${addr === batch.lead ? "Lead" : "Dev"} · ${launcherWarning(st.dropped_args)}`);
  }
  return root
    .child(div().id("s-body").flex_1().min_h(0).overflow_y_scrollbar()
      .child(v_flex().p(16).gap(12)
        .child(h_flex().items_center().gap(8).flex_wrap()
          .child(div().child("Project tag"))
          .children(Object.entries(projectTags).map(([key, label]) =>
            button(t, view, "s-tag-" + key, label, (_e, cx) => { view.tagDraft = key; cx.notify(); }, "ghost")
              .aria_selected(view.tagDraft === key)
              .when(view.tagDraft === key, el => el.bg(t.selected).border_color(t.action).text_color(t.action)))))
        .child(autoIssue(view, t))
        .child(accentLine)
        .child(layoutRow)
        .child(wide ? h_flex().items_start().gap(12).child(leadPanel).child(devPanel)
          : v_flex().gap(12).child(devPanel).child(leadPanel))))
    .child(h_flex().id("s-foot").flex_none().px(16).py(10).gap(8).items_center().flex_wrap().border_t_1().border_color(t.border)
      .child(v_flex().id("s-error").flex_1().min_w(210)
        .children([...warnings].map(message => note(message).text_color(t.attention)))
        .child(view.error ? div().text_color(t.ansi1).child(view.error)
          : view.reloadError ? loadError(view.reloadError.replace(/\.$/, "") + ". Your edits are kept. Retrying…") : note(restartNote)))
      .child(view.actionButton(t, "s-cancel", "Cancel", "Close without saving", saving ? null : () => closeOverlay(P.overlay)))
      .child(view.actionButton(t, "s-save", saving ? "Saving…" : "Save", "Save and keep the lead running", saving ? null : save(false), "primary"))
      .child(view.actionButton(t, "s-apply", "Save and restart lead", "Save, then restart the lead with these settings", saving ? null : save(true))
        .text_color(t.attention).border_color(t.attention)));
}
