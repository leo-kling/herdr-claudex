// The shell of the app: the bar, the same on every page, and the frame of the page under it.
// view is the main class's instance. Never import main.js.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { window, settings } from "herdr";
import { commandMenu, directorMark, hover, iconButton, keyText, line, menu, popover, popoverOpen, pressable, smallButton, statusIcon, text, toastLayer, uiIcon } from "./components.js";
import { AUTONOMY, appPages, awayState, commands, leadRoles, newTicket, openAway, openSearch, pageState, pickCommands, releaseNotes, updateResult } from "./commands.js";
import { radius, size, type } from "./director.js";
import { INTEGRATIONS, base, changedPlaybookCopy, engineIn, outsideGit, redraw, toolPath, unverified, updates } from "./common.js";
import { awayTime } from "./dialogs.js";
import { autonomyFields } from "./settings.js";
import { dateTime } from "./terms.js";

function measureBar(view, { width }, cx) {
  view.measureWindow();
  if (width !== view.barWidth) { view.barWidth = width; cx.notify(); }
}

function barSpace(view) {
  return view.barWidth ? view.barWidth / (settings().zoom || 1) : view.viewport?.width || 1440;
}

const spoken = (t, words, active) => text(t, words, "control").text_color(active ? t.text : t.secondary).when(active, el => el.font_medium());

const searchItem = view => ({ id: "search", label: "Search", icon: "search", keys: "mod-k", run: cx => openSearch(view, cx) });
// The project's own menu. The commands come from commands.js, in this order.
const PROJECT_MENU = ["folder", "tag", "version", "-", "settings", "changelog", "update", "-", "restart-lead", "swap", "layout", "-", "exit"];
function projectMenu(t, view, trigger, ids = PROJECT_MENU) {
  const items = () => [searchItem(view), "-", ...pickCommands(view, ids)];
  return menu(t, view, "director-project", { label: "Project", search: false, width: 260, trigger, items, quiet: true });
}

// How much the lead does alone, and how many devs work now.
const integrationWord = roles => INTEGRATIONS.find(level => level.value === roles?.lead.integration)?.label;
function autonomyPopover(t, view, trigger, anchor) {
  const roles = leadRoles(view);
  return popover(t, view, AUTONOMY, { trigger, width: 320, anchor, label: "Autonomy", quiet: true, content: () => roles
    ? autonomyFields(t, view, { lead: roles.lead, change: (cx, edit) => saveLead(view, cx, roles, edit) })
    : text(t, view.settingsError || "Loading settings…", "control", t.muted).whitespace_normal() });
}
// A window too narrow for the pages: one button with the same items.
function pagesMenu(t, view) {
  const items = () => [...appPages.map(page => {
    const { count, tip } = pageState(view, page);
    return { id: page.id, label: page.label, icon: page.icon, keys: "g " + page.key, checked: view.page === page.id, hint: count == null ? null : String(count), tip, run: cx => view.goTo(page.id, cx) };
  }), "-", searchItem(view),
  ...pickCommands(view, ["autonomy", "settings", "update", "version", "-", "exit"])];
  const waiting = appPages.some(page => pageState(view, page).waiting);
  return div().relative().flex_none().child(menu(t, view, "director-pages", { label: "Pages", search: false, width: 260, items, quiet: true, trigger: (toggle, open) =>
    iconButton(t, view, "director-pages", uiIcon(t, "sidebar", 16, waiting ? t.action : t.secondary), waiting ? "Pages · Something waits for you" : "Pages", toggle, { active: open, quiet: true }) }))
    .child(div().absolute().top(0).left(0).child(autonomyPopover(t, view)));
}

/* The 44 px header of a page, under the bar. part draws the page. title: words or an element. count: words
 * beside it. back(cx) puts a back button first. left and right: elements after the title and at the end. */
export function viewHeader(t, part, { title, count, back, left = [], right = [] }) {
  return line(8).id("view-header").flex_none().w_full().h(size.viewHeader).pl(back ? 8 : 16).pr(12).bg(t.panel).border_b_1().border_color(t.divider)
    .when(back, el => el.child(iconButton(t, part, "view-back", uiIcon(t, "back"), `Back (${keyText("escape")})`, (_, cx) => back(cx))))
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
// ── The bar: one row above the terminals or the page. A click there never takes the keyboard from a terminal. ──
const LABELS_FROM = 1120;

// A page of the bar. Without room for its words, they go to the tooltip.
function barItem(t, view, page, wide) {
  const { count, waiting, tip } = pageState(view, page), active = view.page === page.id, id = "director-" + page.id;
  const said = tip ? `${page.label} · ${tip}` : page.label;
  const el = line(6).id(id).flex_none().h(size.barItem).px(wide ? 8 : 6).rounded(radius.action).aria_selected(active)
    .when(active, el => el.bg(t.selected)).tooltip(said);
  if (!active) hover(t, el, view, id);
  return pressable(t, view, el, id, (_, cx) => view.goTo(page.id, cx), said)
    .child(uiIcon(t, page.icon, 16, waiting ? t.action : active ? t.text : t.secondary))
    .when(wide, el => el.child(spoken(t, page.label, active)))
    .when(count != null, el => el.child(text(t, count, "small", waiting ? t.action : t.muted)))
    .when(waiting && count == null, el => el.child(div().size(6).rounded_full().bg(t.action)));
}

/* What the bar has to say, the most urgent first: { id, label, detail, failed, calm, actions, dismiss }. The first one is
 * read in the bar, and a click shows them all with what can be done about each. */
function barNotices(view, roles, lead) {
  const found = [], mine = updates.space === view.spaceId && updates.notice, add = (id, label, more) => found.push({ id, label, ...more });
  const dropUpdate = () => { updates.notice = null; redraw(); };
  const issue = view.settingsError || view.toolError || (view.statusMissing && `Cannot run director-status. Check python3 and ${toolPath("director-status")}`)
    || (view.statusLate > 2 && "director-status is slow to answer. Showing the last known status.");
  // The answer to a check the user just asked for goes first, for a few seconds.
  if (updates.checking) add("checking", "Checking for updates…", { calm: true });
  else if (updateResult()) add("checked", updateResult().ok ? "Director is up to date" : "Check failed", { calm: updateResult().ok, failed: !updateResult().ok, detail: updateResult().tip });
  if (updates.busy) add("updating", "Updating Director…", { calm: true });
  if (issue) add("issue", issue, { failed: true });
  if (mine && updates.failed) add("update-failed", mine, { failed: true, dismiss: dropUpdate });
  if (lead?.program?.shell && view.needsConsent()) add("consent", outsideGit);
  else if (view.notice) add("notice", view.notice, { dismiss: () => { view.notice = null; },
    actions: view.notice === unverified ? [["layout", "Reset the layout", cx => { view.goTo("overview", cx); view.ensure(true, cx); }]] : [] });
  if (mine && !updates.failed) add("updated", mine, { dismiss: dropUpdate, actions: engineIn(lead) ? [["update-restart", "Restart lead", cx => {
    if (view.restartLead(cx, "Director updated")) dropUpdate();
  }, "Restarts when the lead is idle"]] : [] });
  const old = view.outdated;
  if (old && old.target === view.owned.lead && engineIn(lead)) {
    const version = v => v ? "v" + v : "unknown";
    const reason = old.current ? "No acknowledgement for the installed playbook."
      : changedPlaybookCopy(old) || `Lead ${version(old.version)}, installed ${version(old.current_version)}.`;
    add("outdated", old.current ? "Lead hasn't read the playbook" : "Lead outdated", {
      detail: `${reason}\nLast reminder: ${old.notified_at ? dateTime(old.notified_at) : "never"}.`, actions: [
        ["reread", "Tell it to re-read", () => { view.remindLead = old; view.nextLeadSync = 0; }, "Reminds the lead when it is idle"],
        ["lead-restart", "Restart lead", cx => { if (view.currentLead(old.target)) view.restartLead(cx, "Director updated"); }, "Restarts when the lead is idle"]] });
  }
  if (updates.latest && !updates.busy) add("update", `Update to v${updates.latest}`, { icon: "push", calm: true, detail: releaseNotes() || "Downloads and installs the new version.",
    actions: [["update", "Update", cx => view.installUpdate(cx)]] });
  return found;
}
const NOTICES = "director-notice";
const noticeIcon = (t, { icon, calm, failed }) => icon ? uiIcon(t, icon, 16, t.secondary) : calm ? null : statusIcon(t, failed ? "error" : "warning");
// null when there is nothing to say: GPUI refuses it as a child.
function noticesPopover(view, t, found) {
  const [first] = found, more = found.length - 1;
  if (!first) {
    // Nothing left to say while it was open: the keys belong to the bar again.
    if (popoverOpen(view) === NOTICES) view.directorPopover.open = null;
    return null;
  }
  const said = first.label + (more ? `, and ${more} more` : "");
  return popover(t, view, NOTICES, { width: 360, anchor: "right", label: "Notices", quiet: true, shrink: true, trigger: (toggle, open) => {
    const el = line(6).id(NOTICES).min_w(28).max_w(320).h(size.barItem).px(6).rounded(radius.action).role("status").tooltip(said)
      .when(open, el => el.bg(t.selected));
    if (!open) hover(t, el, view, NOTICES);
    return pressable(t, view, el, NOTICES, toggle, said).children([noticeIcon(t, first)].filter(Boolean))
      .child(text(t, first.label, "control", t.secondary).min_w(0).truncate()).when(more > 0, el => el.child(text(t, "+" + more, "small", t.muted).flex_none()));
  }, content: close => v_flex().w_full().gap(12).children(found.map((notice, i) => line(8).items_start().w_full().when(i > 0, el => el.pt(12).border_t_1().border_color(t.divider))
    .when(noticeIcon(t, notice), el => el.child(line(0).flex_none().h(18).child(noticeIcon(t, notice))))
    .child(v_flex().flex_1().min_w(0).gap(4)
      .child(text(t, notice.label, "control", t.text).whitespace_normal())
      .when(notice.detail, el => el.child(text(t, notice.detail, "small", t.muted).whitespace_normal().max_h(180).overflow_hidden()))
      .when(notice.actions?.length || notice.dismiss, el => el.child(line(6).pt(4)
        .children((notice.actions || []).map(([id, label, act, tip]) => smallButton(t, view, "director-" + id, label, (_, cx) => { close(cx); act(cx); cx.notify(); }, "secondary", null, { quiet: true, tip })))
        .when(notice.dismiss, el => el.child(smallButton(t, view, `director-${notice.id}-dismiss`, "Dismiss", (_, cx) => { close(cx); notice.dismiss(); cx.notify(); }, "ghost", null, { quiet: true })))))))) });
}

// The bar, with the page under it unless Overview is on screen. Until Herdr has made the pane small again, the page stays.
export function renderShell(view, t, cx) {
  const open = view.paged || Boolean(view.mine()?.zoomed);
  if (view.exiting) return line(8).size_full().px(16).font_family(t.type.ui).child(text(t, "Exiting Director…", "control", t.secondary));
  if (!open && (view.building ? !view.building.expired : view.barAlone())) return view.renderLoader(t);
  const lead = view.leadOf(view.inTab());
  // The pane list can still be incomplete while the window is hidden.
  if (!open && !view.building && !view.builtAt && !lead && !view.legacyIssue && window()?.visible === false) return view.renderLoader(t);
  const roles = leadRoles(view), width = barSpace(view), wide = width >= LABELS_FROM, narrow = width < 720, name = base(view.folder());
  const project = projectMenu(t, view, (toggle, open) => {
    const el = line(8).id("director-project").min_w(0).max_w(200).h(size.barItem).px(6).rounded(radius.action).when(open, el => el.bg(t.selected))
      .tooltip(`${name} · Project, version and Exit`);
    if (!open) hover(t, el, view, "director-project");
    return pressable(t, view, el, "director-project", toggle, `Project ${name}`).child(directorMark(t, { size: 18 }))
      .child(text(t, name, "control", t.text).font_medium().min_w(0).truncate()).child(uiIcon(t, "chevron-down", 12, t.muted));
  });
  const word = integrationWord(roles), away = view.live?.away, state = awayState(view);
  const autonomy = () => autonomyPopover(t, view, (toggle, open) => {
    const el = line(6).id(AUTONOMY).flex_none().h(size.barItem).px(6).rounded(radius.action).when(open, el => el.bg(t.selected))
      .tooltip(`Autonomy${word ? " · " + word : ""} · How much the lead does alone`);
    if (!open) hover(t, el, view, AUTONOMY);
    return pressable(t, view, el, AUTONOMY, toggle, `Autonomy, ${word || "loading"}`).child(uiIcon(t, "shield"))
      .when(wide && word, el => el.child(text(t, word, "control", t.secondary)).child(uiIcon(t, "chevron-down", 12, t.muted)));
  }, "right");
  const until = state === "away" && `Away until ${awayTime(away.until)} · ${away.tickets.length} ticket${away.tickets.length === 1 ? "" : "s"}`;
  const awayTip = until ? `${until} · Review or stop` : state === "back" ? "Return summary · What happened while you were away" : "I'm away · Let the lead go on alone for a while";
  const guarded = view.needsConsent() && lead?.program?.shell, panel = view.filesWanted();
  const bar = line(wide ? 4 : 2).id("director-bar").relative().w_full().h(size.viewHeader).px(narrow ? 6 : 10).bg(t.backdrop).text_color(t.text).font_family(t.type.ui)
    .on_size_change((size, cx) => measureBar(view, size, cx))
    .child(div().min_w(0).child(project))
    .when(!narrow, el => el.child(div().flex_none().w(1).h(16).mx(6).bg(t.divider)).children(appPages.map(page => barItem(t, view, page, wide))))
    .when(narrow, el => el.child(pagesMenu(t, view)))
    .child(line(0).flex_1().min_w(0).justify_end().children([noticesPopover(view, t, barNotices(view, roles, lead))].filter(Boolean)))
    .when(view.building, el => el.child(text(t, "Setting up…", "control", t.secondary).flex_none().px(6)))
    .when(lead?.program?.shell, el => el.child(smallButton(t, view, "director-start", guarded ? "Start anyway" : "Start lead", (_, cx) => {
      if (guarded) view.notice = null;
      view.startLead(cx, guarded ? view.folder() : null);
    }, "primary", null, { quiet: true, tip: guarded ? `Start the lead in ${view.folder()}` : roles ? view.leadSummary(roles.lead, cx) : "Reload settings and try again" })))
    .when(!narrow, el => el.child(autonomy()))
    .child(state && wide ? smallButton(t, view, "director-away", state === "away" ? "Away" : "Summary", (_, cx) => openAway(view, cx), "ghost", uiIcon(t, "moon", 16, t.secondary), { quiet: true, tip: awayTip })
      : iconButton(t, view, "director-away", uiIcon(t, "moon"), awayTip, () => openAway(view), { quiet: true }))
    .child(iconButton(t, view, "director-new-ticket", uiIcon(t, "plus"), `New ticket (${keyText("c")})`, (_, cx) => newTicket(view, cx), { quiet: true }))
    .child(iconButton(t, view, "director-files", uiIcon(t, "panel", 16, panel ? t.text : t.secondary), panel ? "Hide the side panel" : "Show the side panel",
      (_, cx) => view.toggleFiles(cx), { quiet: true, active: panel }))
;
  // On Overview the rest of the pane is under Herdr's own line, and too low for the command menu.
  const root = v_flex().id("director-root").relative().size_full().bg(t.backdrop).child(bar)
    .when(open, el => el.child(div().id("director-page").flex_1().w_full().min_h(0).border_t_1().border_color(t.divider).child(view.renderPage(t, cx))))
    .child(commandMenu(t, view, { commands: () => commands(view), popup: !open })).when(view.keys, el => el.child(view.keys.hint(t)));
  return view.keys ? view.keys.root(root) : root;
}

// One change of the lead's settings, in the order of the clicks: each one merges into the write before it.
function saveLead(view, cx, roles, lead) {
  const edits = view.leadEdits ??= [], folder = view.folder();
  edits.push({ folder, roles, lead });
  if (edits.length > 1) return;
  cx.spawn(async cx => {
    while (edits.length) {
      const edit = edits[0];
      try {
        if (edit.folder === view.folder()) {
          await view.saveRoles({ lead: edit.lead }, edit.roles);
          if (edits[1]?.folder === edit.folder) edits[1].roles = view.roles();
        }
      } catch (e) {
        view.notice = String(e?.message ?? e);
      }
      edits.shift();
      cx.notify();
    }
  });
}
