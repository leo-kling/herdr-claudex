// The bar at the top of both tabs: navigation, status, and the Integration, decisions, playbook and more menus.
// view is the main class's instance. Never import main.js.
import { div } from "gpui-kit";
import { h_flex, v_flex, Popover } from "gpui-base";
import { terminals, run, window, settings } from "herdr";
import { badge, data, directorIcon, directorMark, iconButton, menuList, navTab, popoverTrigger, pressable, sectionLabel, toggle } from "./components.js";
import { buttonSize, radius } from "./director.js";
import { TicketsPart } from "./tickets.js";
import { BOARD_TITLE, DECISION_PRESETS, INTEGRATIONS, LEAD_DECISIONS, TAB_NAME, awayLimit, base, changedPlaybookCopy, commitDate, decisionCount, decisionEnabled, engineIn, freeSlots, integrationName, integrationTip, openCount, outsideGit, presetId, projectTag, projectTags, redraw, slotLabel, toolPath, unverified, updates } from "./common.js";
import { awayButton, openExit } from "./dialogs.js";
import { devCheckbox } from "./settings.js";

export function measureBar(view, { width }, cx) {
  view.measureWindow();
  if (width !== view.barWidth) { view.barWidth = width; cx.notify(); }
}

export function barSpace(view) {
  return view.barWidth ? view.barWidth / (settings().zoom || 1) : view.viewport?.width || 1440;
}

export function boardButton(view, t, compact) {
  const tickets = view.navTickets(), active = view.page === "board", deciding = view.deciding();
  const count = tickets ? openCount(tickets) : view.reviewState()?.count ?? "…";
  return navTab(t, view, "director-board", "Board", active, deciding ? null : (_event, cx) => view.goTo("board", cx), count,
    { icon: directorIcon(t, "board", active ? t.text : t.secondary), compact })
    .tooltip(deciding ? "Send or cancel the open decision first" : count === "!" ? "Cannot read tickets. Open Director Board" : "Open Director Board");
}

export function decisionButton(view, t, compact) {
  const tickets = view.navTickets(), count = tickets ? decisionCount(tickets) : view.reviewState()?.decisions;
  return TicketsPart.decisionTab(t, view, "director-decisions", count,
    { active: view.page === "decisions", click: (_event, cx) => view.goTo("decisions", cx), compact });
}

function chatButton(view, t, compact) {
  const active = view.page === "chat", deciding = view.deciding();
  return navTab(t, view, "director-chat", "Chat", active, deciding ? null : (_event, cx) => view.goTo("chat", cx), null, { icon: directorIcon(t, "chat", active ? t.text : t.secondary), compact })
    .tooltip(deciding ? "Send or cancel the open decision first" : "Chat · What your agents say to each other");
}
function teamButton(view, t, compact) {
  const active = view.page === "team", deciding = view.deciding();
  return navTab(t, view, "director-team", "Team", active, deciding ? null : (_event, cx) => view.goTo("team", cx), null, { icon: directorIcon(t, "team", active ? t.text : t.secondary), compact })
    .tooltip(deciding ? "Send or cancel the open decision first" : "Team · Who your lead can hand work to");
}

function workflowsButton(view, t, compact) {
  const active = view.page === "workflows", deciding = view.deciding();
  return navTab(t, view, "director-workflows", "Workflows", active, deciding ? null : (_event, cx) => view.goTo("workflows", cx), null, { icon: directorIcon(t, "workflow", active ? t.text : t.secondary), compact })
    .tooltip(deciding ? "Send or cancel the open decision first" : "Workflows · What runs by itself, step by step");
}

export function navigation(view, t, roles) {
  const width = barSpace(view), compact = width < 960, small = width < 720;
  // While another project loads, the bar already names it.
  const inBoard = view.part === "board", loading = inBoard && view.boardNeedsProject();
  const folder = (!loading && view.boardFolder) || view.folder(), version = view.versionInfo();
  const tag = inBoard ? !loading && view.board.tag : roles && view.projectFolder === folder && projectTag(view);
  const label = tag && tag !== "none" && projectTags[tag];
  const title = h_flex().id("director-title").gap(8).items_center().flex_none()
    .tooltip((version?.tip || (inBoard ? BOARD_TITLE : TAB_NAME)) + (label && width < 560 ? " · " + label : ""))
    .child(directorMark(t, { size: small ? 24 : 32 }))
    .when(!small, el => el.child(div().text_size(24).font_bold().child(inBoard ? BOARD_TITLE : TAB_NAME)));
  const left = h_flex().flex_1().min_w(0).gap(12).items_center().overflow_hidden().child(title)
    .when(width >= 560, el => el.child(h_flex().id("director-project").min_w(0).gap(8).items_center()
      .border_l_1().border_color(t.stroke).pl(12).tooltip(folder)
      .child(directorIcon(t, "folder")).child(div().min_w(0).truncate().text_size(16).child(base(folder)))));
  if (label && width >= 560) {
    const color = tag === "work" ? t.doing : t.review;
    left.child(div().id("director-project-tag").flex_none().rounded(6).px(6).py(3)
      .text_size(12).font_semibold().bg(t.tile).text_color(color).border_1().border_color(color)
      .tooltip("Project tag · " + label).accessibility_label(label).child(compact ? label[0] : label));
  }
  const space = view.space(), overview = space && view.barIn(space);
  const tabs = h_flex().role("tab_list").flex_none().items_center()
    .child(navTab(t, view, "director-overview", "Overview", !inBoard,
      overview ? () => run("tab.select", { id: overview.tab }) : null, null,
      { icon: directorIcon(t, "overview", inBoard ? t.secondary : t.text), compact }).tooltip("Overview · Lead terminal"))
    .child(view.boardButton(t, compact)).child(view.decisionButton(t, compact)).child(chatButton(view, t, compact)).child(teamButton(view, t, compact))
    .child(workflowsButton(view, t, compact));
  const actions = h_flex().flex_1().min_w(0).gap(4).items_center().justify_end();
  if (version) actions.child(data(t, version.short, 11).id("director-version").min_w(0).truncate()
    .max_w(Math.min(96, width * 0.12)).text_color(t.muted).tooltip(version.tip));
  if (!inBoard) {
    actions.child(view.updateButton(t))
      .child(iconButton(t, view, "director-files", directorIcon(t, "panel", view.filesWanted() ? t.action : t.secondary),
        "Side panel · Show or hide files, tickets and usage", (_event, cx) => view.toggleFiles(cx))
        .when(view.filesWanted(), el => el.bg(t.selected).border_color(t.action)));
  }
  actions.child(iconButton(t, view, "director-preferences", directorIcon(t, "settings", t.text),
    "Settings", () => view.openSettings()));
  if (!inBoard) actions.child(view.barMenu(t, roles));
  return h_flex().id("director-navigation").flex_none().h(52).items_center().px(small ? 8 : 20)
    .gap(8).bg(t.panel).text_color(t.text).border_b_1().border_color(t.stroke)
    .child(left).child(tabs).child(actions.when(width < 1100, el => el.flex_none()))
    .when(width < 560, el => el.overflow_x_scrollbar());
}

function barPopover(view, t, id, makeTrigger, content) {
  const setOpen = (open, cx) => {
    if (!open && view.openBarMenu !== id) return;
    view.openBarMenu = open ? id : null;
    if (view.openBarMenu !== "director-actions") view.swapArmed = 0;
    cx.notify();
  };
  const open = view.openBarMenu === id;
  const trigger = makeTrigger((_event, cx) => setOpen(!open, cx)).when(open, el => el.bg(t.selected));
  const menu = Popover.new(id).anchor(id === "director-actions" ? "top_right" : "top_left")
    .trigger(trigger).open(open).on_open_change(setOpen);
  if (!open) return menu;
  const panel = v_flex().p(8).rounded(radius.panel).shadow_md().bg(t.panel)
    .font_family(t.type.ui).text_size(14).text_color(t.text).border_1().border_color(t.stroke);
  const list = menuList(id + "-options").w(192).gap(4);
  return menu.content(panel.child(content(list, cx => setOpen(false, cx))));
}

function saveBarEdit(view, cx, folder, roles, lead) {
  // Serialize quick clicks so each change merges into the previous guarded write.
  const edits = view.barEdits ??= [];
  edits.push({ folder, roles, lead });
  if (edits.length > 1) return;
  cx.spawn(async cx => {
    while (edits.length) {
      const edit = edits[0];
      try {
        if (edit.folder === view.folder()) {
          await view.saveRoles({ lead: edit.lead }, edit.roles);
          if (edits[1]?.folder === view.folder()) edits[1].roles = view.roles();
        }
      } catch (e) { view.notice = String(e?.message ?? e); }
      edits.shift();
      cx.notify();
    }
  });
}

export function integrationMenu(view, t, roles, compact) {
  const current = INTEGRATIONS.find(i => i.value === roles?.lead.integration);
  const icon = directorIcon(t, current?.icon ?? "shield", t[current?.color ?? "muted"]);
  if (!current) return view.actionButton(t, "director-integration", compact ? "" : "Integration",
    view.settingsError || "Loading settings…", null, "ghost", icon);
  const label = `Integration · ${integrationName(current, roles.lead)} ▾`;
  const tip = integrationTip(current, roles.lead);
  const trigger = toggle => popoverTrigger(t, view, "director-integration",
    compact ? label + "\n" + tip : tip, toggle, icon, compact ? null : label);
  const folder = view.folder();
  return barPopover(view, t, "director-integrations", trigger, (panel, close) => {
    panel.child(sectionLabel(t, "Integration").p(8));
    for (const level of INTEGRATIONS) {
      const { value, label } = level, selected = current.value === value;
      const tip = integrationTip(level, roles.lead);
      panel.child(view.actionButton(t, `director-integration-${value}`, selected ? `✓ ${label}` : label, tip, cx => {
        close(cx);
        if (!selected) saveBarEdit(view, cx, folder, roles, { integration: value });
      }, "ghost").justify_start().when(selected, el => el.bg(t.tile).text_color(t.action)));
    }
    panel.child(view.branchChoices(t, "director", roles.lead,
      (cx, edit) => saveBarEdit(view, cx, folder, roles, edit)).p(8).border_t_1().border_color(t.stroke));
    return panel;
  });
}

// The Branches and PR/MR checkboxes, in the bar's Integration menu and in Settings.
export function branchChoices(view, t, prefix, lead, change) {
  const option = (key, id, label, tip, disabled = false) => div().id(`${prefix}-${id}-row`).tooltip(tip)
    .when(disabled, el => el.opacity(0.6))
    .child(devCheckbox(view, t, `${prefix}-${id}`, label, !disabled && lead[key] === true,
      (value, cx) => change(cx, { [key]: value || undefined }), disabled));
  return v_flex().gap(8)
    .child(option("branches", "branches", "Branches",
      "Reviewed work goes to a feature branch per ticket. The lead never commits to, merges into or pushes the base branch."))
    .child(option("merge_requests", "merge-requests", "Open PR/MR", lead.branches
      ? "When the branch is pushed, also open its pull or merge request. The lead never merges it on its own."
      : "Turn on Branches first.", !lead.branches));
}

function decisionsMenu(view, t, roles, compact) {
  const id = "director-lead-decisions";
  const width = Math.max(0, Math.min(288, (view.viewport?.width || 800) - 24));
  // Herdr takes plain strings for tooltips. Estimate a line in the padded panel,
  // preferring word boundaries but also breaking long paths in settings errors.
  const columns = Math.max(1, Math.floor((width - 22) / 7));
  const line = new RegExp(`.{1,${columns}}(?:\\s|$)|.{${columns}}`, "gmu");
  const tip = text => (text.match(line) || []).map(s => s.trimEnd()).join("\n");
  const icon = directorIcon(t, "layers");
  if (!roles) return view.actionButton(t, id, compact ? "" : "Decisions", tip(view.settingsError || "Loading settings…"), null, "ghost", icon);
  const checked = LEAD_DECISIONS.filter(d => decisionEnabled(roles.lead, d.key));
  const total = LEAD_DECISIONS.length;
  const current = DECISION_PRESETS.find(p => LEAD_DECISIONS.every(d => p.enabled(d.key) === checked.includes(d)));
  const summary = current?.label ?? `${checked.length}/${total}`;
  const summaryTip = checked.map(d => tip(`${d.label} (${d.key})`)).join("\n") || tip("No decisions delegated to the lead.");
  const label = `Decisions · ${summary} ▾`;
  const trigger = toggle => popoverTrigger(t, view, id, compact ? tip(label) + "\n" + summaryTip : summaryTip,
    toggle, icon, compact ? null : label)
    .when(checked.some(d => d.sensitive), el => el.text_color(t.attention).border_color(t.attention));
  const folder = view.folder();
  return barPopover(view, t, id + "-menu", trigger, panel => {
    const save = (cx, decisions) => saveBarEdit(view, cx, folder, roles, { decisions });
    const presets = h_flex().gap(6).flex_none().min_w(0).flex_wrap();
    for (const preset of DECISION_PRESETS) {
      const selected = current === preset;
      const apply = cx => save(cx, Object.fromEntries(LEAD_DECISIONS.map(d => [d.key, preset.enabled(d.key)])));
      const text = div().min_w(0).whitespace_normal().child((selected ? "✓ " : "") + preset.label);
      presets.child(view.actionButton(t, "director-" + presetId(preset), text, tip(preset.tip), apply)
        .px(8).min_w(0).max_w("100%").h_auto().min_h(buttonSize.height).aria_selected(selected)
        .when(selected, el => el.bg(t.selected).text_color(t.action).border_color(t.action))
        .when(preset.label === "Free", el => el.text_color(t.attention).border_color(t.attention)));
    }
    panel.w(Math.max(0, width - 16)).p(4).gap(8).text_size(13).child(presets);
    const list = v_flex().id(id + "-list").flex_none().min_w(0).gap(2);
    for (const sensitive of [false, true]) {
      list.child(div().flex_none().min_w(0).whitespace_normal().pt(6).pb(2)
        .font_semibold().text_color(sensitive ? t.attention : t.text)
        .child(sensitive ? "Sensitive" : "The lead decides alone"));
      for (const d of LEAD_DECISIONS) {
        if (Boolean(d.sensitive) !== sensitive) continue;
        const row = id + "-" + d.key;
        list.child(div().id(row + "-row").flex_none().min_w(0).whitespace_normal()
          .py(4).px(4).rounded(radius.action).hover(s => s.bg(t.hover)).tooltip(tip(d.tip))
          .child(toggle(t, row, d.label, checked.includes(d), (value, cx) => save(cx, { [d.key]: value }))));
      }
    }
    return panel.child(list).child(div().flex_none().min_w(0).whitespace_normal().pt(4).text_size(11).text_color(t.dim)
      .child("Within your request only. Each choice is recorded."));
  });
}

export function playbookMenu(view, t, compact) {
  const state = view.outdated;
  const version = v => v ? "v" + v : "unknown";
  const last = state.notified_at ? commitDate(state.notified_at) : "never";
  const reason = state.current ? "No acknowledgement for the installed playbook"
    : changedPlaybookCopy(state) || `Lead ${version(state.version)} → installed ${version(state.current_version)}`;
  const label = state.current ? "Lead hasn't read the playbook" : "Lead outdated";
  const tip = `${reason}\nLast notified: ${last}`;
  const trigger = toggle => popoverTrigger(t, view, "director-outdated", compact ? label + "\n" + tip : tip,
    toggle, directorIcon(t, "choice", t.attention), compact ? null : label).text_color(t.attention).border_color(t.attention);
  return barPopover(view, t, "director-playbook", trigger, (panel, close) => panel
    .child(view.actionButton(t, "director-reread", "Tell it to re-read", "Remind the lead when idle.", cx => {
      close(cx);
      view.remindLead = state;
      view.nextLeadSync = 0;
    }))
    .child(view.actionButton(t, "director-lead-restart", "Restart lead", "Restart when the lead is idle.", cx => {
      close(cx);
      if (view.currentLead(state.target)) view.restartLead(cx, "Director updated");
    })));
}

export function barMenu(view, t, roles) {
  const trigger = toggle => popoverTrigger(t, view, "director-more", "Settings, Swap, Layout and Exit",
    toggle, div().text_size(20).child("⋯"));
  return barPopover(view, t, "director-actions", trigger, (panel, close) => panel
    .child(view.actionButton(t, "director-settings", "Settings", "Engines, models, effort, mode and changelog.", cx => {
      close(cx);
      view.openSettings();
    }, "ghost"))
    .child(view.swapButton(t, roles))
    .child(view.actionButton(t, "director-layout", "Layout", "Recreate missing panes and set the sizes again.", cx => {
      close(cx);
      view.ensure(true, cx);
    }, "ghost"))
    .child(view.actionButton(t, "director-exit", "Exit",
      "Close the lead, devs and panes of this project. Keeps worktrees, tickets and settings.", cx => {
        close(cx);
        openExit(view);
      }, "danger")));
}

export function renderBar(view, t, cx) {
  if (view.exiting) return h_flex().size_full().items_center().px(12).text_color(t.ansi3).child("Exiting Director…");
  if (view.building ? !view.building.expired : view.barAlone()) return view.renderLoader(t);
  const tab = view.inTab(), lead = view.leadOf(tab);
  // The pane list can still be incomplete while the window is hidden.
  if (!view.building && !view.builtAt && !lead && !view.legacyIssue && window()?.visible === false)
    return view.renderLoader(t);
  // No bottom border: Herdr's pane divider is already the line under the bar (two lines 2 px apart otherwise).
  const root = v_flex().id("director-bar").size_full().bg(t.backdrop).text_color(t.text)
    .on_size_change((size, cx) => measureBar(view, size, cx));
  const roles = view.ready && !view.settingsError ? view.roles() : null;
  root.child(navigation(view, t, roles));
  const issue = view.settingsError || view.toolError || (view.statusMissing && `Cannot run director-status. Check python3 and ${toolPath("director-status")}`)
    || (view.statusLate > 2 && "director-status is slow to answer. Showing the last known status.");
  const guarded = view.needsConsent() && lead?.program?.shell;
  const updateNotice = updates.space === view.spaceId && updates.notice;
  const folder = view.folder(), notice = updateNotice || issue || (guarded ? outsideGit : view.notice);
  const noticeColor = updateNotice ? (updates.failed ? t.danger : t.working) : issue ? t.danger : t.attention;
  const limit = awayLimit(roles?.dev.max_concurrent, view.live?.away);
  const used = view.devs(terminals()).length;
  const connected = `${used} dev${used === 1 ? "" : "s"} connected`;
  const capacity = limit ? `${slotLabel(used, limit)} · ${freeSlots(used, limit)}` : connected;
  const label = notice === unverified ? "Panes not verified · ⋯ → Layout" : notice;
  const width = barSpace(view), narrow = width < 720;
  const outdated = view.outdated && view.outdated.target === view.owned.lead && engineIn(lead);
  const compact = width < 960 || (width < 1280 && Boolean(notice || lead?.program?.shell));
  const place = view.live?.batch?.status?.[lead?.terminal]?.place;
  const branch = place?.repo && place.repo === view.project && place.branch;
  const controls = h_flex().id("director-toolbar").flex_1().min_h(0).items_center().gap(narrow ? 4 : 8)
    .px(narrow ? 8 : 20).overflow_x_scrollbar();
  if (branch) controls.child(h_flex().id("director-branch").min_w(0).max_w(width >= 1280 ? 180 : 108)
    .gap(8).pr(12).items_center().border_r_1().border_color(t.stroke).tooltip(branch)
    .child(directorIcon(t, "git")).when(!narrow, el => el.child(data(t, branch).min_w(0).truncate().text_color(t.secondary))));
  controls.child(view.integrationMenu(t, roles, narrow || (compact && Boolean(notice || lead?.program?.shell))))
    .child(decisionsMenu(view, t, roles, compact))
    .child(awayButton(view, t, compact))
    .when(Boolean(outdated), el => el.child(view.playbookMenu(t, width < 1280)))
    .child(h_flex().flex_1().min_w(notice ? 48 : 0).items_center().justify_end()
      .when(Boolean(notice), el => el.child(pressable(t, view, div().id("director-notice").min_w(0).max_w(540).truncate()
        .text_size(13).text_color(noticeColor).tooltip(notice), "director-notice", (_e, cx) => {
          if (updateNotice) { updates.notice = null; redraw(); }
          else { view.notice = null; cx.notify(); }
        }, `Dismiss: ${notice}`, 4).child(label))))
    .when(Boolean(updateNotice && !updates.failed && !issue && engineIn(lead)), el =>
      el.child(view.actionButton(t, "director-update-restart", "Restart lead", "Restart when the lead is idle", cx => {
        if (view.restartLead(cx, "Director updated")) { updates.notice = null; redraw(); }
      })))
    .when(Boolean(view.building), el => el.child(badge(t, "Setting up…", t.doing)))
    .when(Boolean(lead?.program?.shell), el => el.child(view.actionButton(t, "director-start", guarded ? "Start anyway" : "Start lead",
      guarded ? `Start the lead in ${folder}` : roles ? view.leadSummary(roles.lead, cx) : "Reload settings and try again",
      cx => { if (guarded) view.notice = null; view.startLead(cx, guarded ? folder : null); })
      .when(guarded, btn => btn.text_color(t.attention).border_color(t.attention))))
    .child(view.actionButton(t, "director-dev-slots", narrow ? String(used) : limit ? slotLabel(used, limit) : connected,
      `${capacity} · Change Max concurrent devs in Settings`, () => view.openSettings(), "ghost",
      div().size(8).rounded_full().bg(used ? t.working : t.muted)).text_color(t.secondary))
    .child(view.actionButton(t, "director-new-ticket", narrow ? "" : "New ticket", "New ticket on the Board",
      () => view.openBoard("board", { newTicket: true }), "primary", directorIcon(t, "plus", t.ink))
      .accessibility_label("New ticket").when(narrow, btn => btn.w(buttonSize.height).px(0).gap(0)));
  return root.child(controls);
}
