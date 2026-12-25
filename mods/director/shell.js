// The shell of both tabs: the sidebar and the frame of the pages on the Board tab, the bar on Overview.
// view is the main class's instance. Never import main.js.
import { div } from "gpui-kit";
import { h_flex, v_flex, Popover } from "gpui-base";
import { terminals, run, window, settings } from "herdr";
import { badge, commandMenu, data, directorIcon, directorMark, hover, iconButton, keyText, line, menu, menuList, navTab, popover, popoverTrigger, pressable, sectionLabel, showToast, text, toastLayer, toggle, uiIcon } from "./components.js";
import { AUTONOMY, appPages, commands, goPage, leadRoles, openSearch, pageState, pickCommands, rolesView } from "./commands.js";
import { buttonSize, radius, size, type } from "./director.js";
import { BOARD_TITLE, DECISION_PRESETS, INTEGRATIONS, LEAD_DECISIONS, TAB_NAME, awayLimit, base, changedPlaybookCopy, commitDate, decisionCount, decisionEnabled, engineIn, freeSlots, integrationName, integrationTip, openCount, outsideGit, presetId, projectTag, projectTags, redraw, slotLabel, toolPath, unverified, updates } from "./common.js";
import { awayButton, openExit } from "./dialogs.js";
import { autonomyFields, devCheckbox } from "./settings.js";

export function measureBar(view, { width }, cx) {
  view.measureWindow();
  if (width !== view.barWidth) { view.barWidth = width; cx.notify(); }
}

export function barSpace(view) {
  return view.barWidth ? view.barWidth / (settings().zoom || 1) : view.viewport?.width || 1440;
}

// ── The Board tab: a sidebar, and the page beside it ──
const FOLDED = "director.sidebar"; // "rail" once the user folded it, for every project
const RAIL_UNDER = 1080, NONE_UNDER = 720;
const spoken = (t, words, active) => text(t, words, "control").text_color(active ? t.text : t.secondary).when(active, el => el.font_medium());

// "full", "rail" (icons only) or "none": then the page's header starts with a button that holds the same items.
export function sidebarMode(view) {
  const width = barSpace(view);
  view.sidebarFolded ??= localStorage.getItem(FOLDED) === "rail";
  return width < NONE_UNDER ? "none" : width < RAIL_UNDER || view.sidebarFolded ? "rail" : "full";
}
export const canFold = view => barSpace(view) >= RAIL_UNDER;
export function foldSidebar(view, cx) {
  view.sidebarFolded = !view.sidebarFolded;
  localStorage.setItem(FOLDED, view.sidebarFolded ? "rail" : "full");
  cx.notify();
}

// One line of the sidebar. In the rail its words go to the tooltip and its count to a dot, for what waits for the user.
function sidebarItem(t, view, id, { icon, label, tip = label, keys, active = false, waiting = false, open = false, end, click }, rail) {
  const ink = waiting ? t.action : active ? t.text : t.secondary;
  const el = line(8).id(id).flex_none().h(size.sidebarItem).rounded(radius.action).aria_selected(active)
    .when(rail, el => el.w(32).justify_center()).when(!rail, el => el.w_full().px(8))
    .when(active || open, el => el.bg(t.selected)).tooltip(keys ? `${tip}  ${keyText(keys)}` : tip);
  if (!active && !open) hover(t, el, view, id);
  return pressable(t, view, el, id, click, tip === label ? label : `${label}, ${tip}`)
    .child(typeof icon === "string" ? uiIcon(t, icon, 16, ink) : icon)
    .when(!rail, el => el.child(spoken(t, label, active).flex_1().min_w(0).truncate()).when(end, el => el.child(end)))
    .when(rail && waiting, el => el.child(div().absolute().top(3).right(3).size(8).rounded_full().bg(t.action).border_1().border_color(t.backdrop)));
}
const pageItem = (t, view, page, rail) => {
  const { count, waiting, tip } = pageState(view, page), active = view.page === page.id;
  return sidebarItem(t, view, "director-" + page.id, { ...page, tip: tip ? `${page.label} · ${tip}` : page.label, keys: "g " + page.key, active, waiting,
    click: (_, cx) => goPage(view, page.id, cx),
    end: count != null ? text(t, count, "small", waiting ? t.action : t.muted).flex_none() : waiting ? div().flex_none().size(6).rounded_full().bg(t.action) : null }, rail);
};

// The project's own menu. The commands come from commands.js, in this order.
const PROJECT_MENU = ["folder", "tag", "version", "-", "new-ticket", "settings", "changelog", "update", "-", "restart-lead", "swap", "layout", "-", "exit"];
export function projectMenu(t, view, trigger, ids = PROJECT_MENU) {
  return menu(t, view, "director-project", { label: "Project", search: false, width: 260, trigger, items: () => pickCommands(view, ids) });
}
const projectName = view => base((view.part === "board" && !view.boardNeedsProject() && view.boardFolder) || view.folder());

// How much the lead does alone, and how many devs work now.
const integrationWord = roles => INTEGRATIONS.find(level => level.value === roles?.lead.integration)?.label;
export function autonomyPopover(t, view, trigger, anchor) {
  const roles = leadRoles(view);
  return popover(t, view, AUTONOMY, { trigger, width: 320, anchor, label: "Autonomy", content: () => roles
    ? autonomyFields(t, view, { lead: roles.lead, change: (cx, edit) => saveLead(view, cx, roles, edit) })
    : text(t, view.settingsError || view.teamRules?.error || "Loading settings…", "control", t.muted).whitespace_normal() });
}
function devsItem(t, view, rail) {
  const devs = view.devs(terminals()).length, word = integrationWord(leadRoles(view));
  const label = [`${devs} dev${devs === 1 ? "" : "s"}`, word].filter(Boolean).join(" · ");
  const dot = line(0).flex_none().size(16).justify_center().child(div().size(8).rounded_full().bg(devs ? t.working : t.control));
  return autonomyPopover(t, view, (toggle, open) => sidebarItem(t, view, AUTONOMY, { icon: rail ? "shield" : dot, label, open, click: toggle,
    tip: `${label} · How much the lead does alone` }, rail));
}
function updateItem(t, view, rail) {
  const { busy, latest, checking, result } = updates;
  if (!busy && !latest && !checking && !result) return null;
  const label = busy ? "Updating…" : latest ? `Update to v${latest}` : checking ? "Checking…" : result.ok ? "Up to date" : "Check failed";
  return sidebarItem(t, view, "director-update", { icon: "push", label, tip: result?.tip ? `${label} · ${result.tip}` : label,
    click: (_, cx) => { if (latest && !busy) view.installUpdate(cx); } }, rail);
}

export function sidebar(view, t) {
  const rail = sidebarMode(view) === "rail", name = projectName(view), fold = view.sidebarFolded ? "Unfold the sidebar" : "Fold the sidebar";
  const project = projectMenu(t, view, (toggle, open) => pressable(t, view, line(8).id("director-project").h(size.sidebarItem).rounded(radius.action)
    .when(rail, el => el.w(32).justify_center()).when(!rail, el => el.min_w(0).px(7)).when(open, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
    .tooltip(`${name} · Project, version and Exit`), "director-project", toggle, `Project ${name}`)
    .child(directorMark(t, { size: 18 }))
    .when(!rail, el => el.child(text(t, name, "control", t.text).font_medium().min_w(0).truncate()).child(uiIcon(t, "chevron-down", 12, t.muted))));
  const foldButton = () => iconButton(t, view, "director-fold", uiIcon(t, "sidebar", 16, t.muted), fold, (_, cx) => foldSidebar(view, cx));
  return v_flex().id("director-sidebar").flex_none().w(rail ? size.rail : size.sidebar).h_full().p(rail ? 7 : 8).gap(2).bg(t.backdrop)
    .border_r_1().border_color(t.divider).role("navigation").accessibility_label("Pages")
    .child(line(4).flex_none().h(36).pb(8).when(rail, el => el.justify_center()).child(div().min_w(0).when(!rail, el => el.flex_1()).child(project)).when(!rail, el => el.child(foldButton())))
    .child(sidebarItem(t, view, "director-search", { icon: "search", label: "Search", tip: "Search or run a command", keys: "mod-k", click: (_, cx) => openSearch(view, cx),
      end: text(t, keyText("mod-k"), "small", t.muted).flex_none() }, rail))
    .child(div().flex_none().h(8))
    .children(appPages.map(page => pageItem(t, view, page, rail)))
    .child(div().flex_1())
    .when(rail && canFold(view), el => el.child(foldButton().w(32)))
    .children([updateItem(t, view, rail)].filter(Boolean))
    .child(devsItem(t, view, rail))
    .child(sidebarItem(t, view, "director-settings", { icon: "settings", label: "Settings", keys: "g s", click: () => view.openSettings() }, rail));
}
// A window too narrow for the sidebar: one button with the same items.
export function pagesMenu(t, view) {
  view.pagesShown = true;
  const items = () => [...appPages.map(page => {
    const { count, tip } = pageState(view, page);
    return { id: page.id, label: page.label, icon: page.icon, keys: "g " + page.key, checked: view.page === page.id, hint: count == null ? null : String(count), tip, run: cx => goPage(view, page.id, cx) };
  }), "-", { id: "search", label: "Search", icon: "search", keys: "mod-k", run: cx => openSearch(view, cx) },
  ...pickCommands(view, ["autonomy", "settings", "update", "version", "-", "exit"])];
  const waiting = appPages.some(page => pageState(view, page).waiting);
  return div().relative().flex_none().child(menu(t, view, "director-pages", { label: "Pages", search: false, width: 260, items, trigger: (toggle, open) =>
    iconButton(t, view, "director-pages", uiIcon(t, "sidebar", 16, waiting ? t.action : t.secondary), waiting ? "Pages · Something waits for you" : "Pages", toggle).when(open, el => el.bg(t.selected)) }))
    .child(div().absolute().top(0).left(0).child(autonomyPopover(t, view)));
}

/* The 44 px header of a page. part draws the page and part.owner is its Herdr view. title: words or an element. count: words
 * beside it. back(cx) puts a back button first. left and right: elements after the title and at the end. */
export function viewHeader(t, part, { title, count, back, left = [], right = [] }) {
  const owner = part.owner, narrow = owner && sidebarMode(owner) === "none";
  return line(8).id("view-header").flex_none().w_full().h(size.viewHeader).pl(narrow || back ? 8 : 16).pr(narrow ? 8 : 12).bg(t.panel).border_b_1().border_color(t.divider)
    .when(narrow, el => el.child(pagesMenu(t, owner)))
    .when(back, el => el.child(iconButton(t, part, "view-back", uiIcon(t, "back"), `Back  ${keyText("escape")}`, (_, cx) => back(cx))))
    .child(typeof title === "string" ? text(t, title, "control", t.text).font_medium().min_w(0).truncate().role("heading") : title)
    .when(count != null, el => el.child(text(t, count, "small", t.muted).flex_none()))
    .children(left.filter(Boolean)).child(div().flex_1()).children(right.filter(Boolean));
}
/* The page around it. filters: the 36 px line under the header, only when there is something in it. side: a panel at the
 * right. It also draws the toast of part: showToast(part, cx, …). */
export function pageFrame(t, part, { header, filters, body, side }) {
  return v_flex().relative().size_full().min_h(0).min_w(0).overflow_hidden().bg(t.panel).text_color(t.text).font_family(t.type.ui).text_size(type.control)
    .child(header)
    .when(filters, el => el.child(line(8).flex_none().w_full().min_h(size.filterBar).px(16).border_b_1().border_color(t.divider).child(filters)))
    .child(h_flex().flex_1().w_full().min_h(0).min_w(0).items_stretch().child(v_flex().flex_1().min_w(0).min_h(0).child(body))
      .when(side, el => el.child(v_flex().flex_none().min_h(0).border_l_1().border_color(t.divider).child(side))))
    .child(toastLayer(t, part));
}
// The whole tab. content is drawn first, so a narrow page that has no viewHeader still gets the button of the pages.
export function boardFrame(view, t, content) {
  const mode = sidebarMode(view), bare = mode === "none" && !view.pagesShown;
  view.pagesShown = false;
  const page = bare ? v_flex().size_full().min_h(0).child(viewHeader(t, { owner: view }, { title: appPages.find(page => page.id === view.page)?.label || "Director" }))
    .child(div().flex_1().min_h(0).child(content)) : content;
  view.pagesShown = false;
  const root = h_flex().id("director-page").relative().size_full().min_h(0).items_stretch().bg(t.panel).text_color(t.text)
    .on_size_change((size, cx) => measureBar(view, size, cx))
    .when(mode !== "none", el => el.child(sidebar(view, t))).child(div().flex_1().h_full().min_w(0).min_h(0).child(page))
    .child(commandMenu(t, view, { commands: () => commands(view) })).child(toastLayer(t, view)).when(view.keys, el => el.child(view.keys.hint(t)));
  return view.keys ? view.keys.root(root) : root;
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
    .children(appPages.slice(1).map(page => {
      const { count, waiting, tip } = pageState(view, page);
      return navTab(t, view, "director-" + page.id, page.label, false, (_, cx) => goPage(view, page.id, cx), count,
        { icon: directorIcon(t, page.icon, waiting ? t.action : t.secondary), compact, waiting }).tooltip(tip || page.label);
    }));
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

// One change of the lead's settings, in the order of the clicks: each one merges into the write before it.
function saveLead(view, cx, roles, lead) {
  const edits = view.leadEdits ??= [], folder = rolesView(view)?.folder();
  edits.push({ folder, roles, lead });
  if (edits.length > 1) return;
  cx.spawn(async cx => {
    while (edits.length) {
      const edit = edits[0], saver = rolesView(view);
      try {
        if (saver && edit.folder === saver.folder()) {
          await saver.saveRoles({ lead: edit.lead }, edit.roles);
          const now = saver.roles();
          if (view.part === "board") view.teamRules.roles = now; // before its next read of the file
          if (edits[1]?.folder === edit.folder) edits[1].roles = now;
        }
      } catch (e) {
        const text = String(e?.message ?? e);
        if (view.part === "board") showToast(view, cx, { text, failed: true });
        else view.notice = text;
      }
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
        if (!selected) saveLead(view, cx, roles, { integration: value });
      }, "ghost").justify_start().when(selected, el => el.bg(t.tile).text_color(t.action)));
    }
    panel.child(view.branchChoices(t, "director", roles.lead,
      (cx, edit) => saveLead(view, cx, roles, edit)).p(8).border_t_1().border_color(t.stroke));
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
    const save = (cx, decisions) => saveLead(view, cx, roles, { decisions });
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
