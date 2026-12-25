// UI sandbox harness (scripts/ui-sandbox open …), installed only in the sandbox's HERDR_APP_HOME as mods/director-uitest.
// Herdr has no command that clicks inside a mod, so this opens Director's own views (its real modules, unchanged) in
// states that only a click reaches: a ticket form, an agent's detail, the Changelog, and
// the Director Board (its own tab in Director, shown here in a dialog so no tab is opened).
// scripts/ui-sandbox splits a short-lived opener pane (props {opener: true}); the opener reads
// data/director-uitest/next.json, opens the dialog it describes, and the script closes the opener pane.
import { div, image } from "gpui-kit";
import { props, readTextFile, appHome, openOverlay, closeOverlay, exec } from "herdr";
import { h_flex, v_flex } from "gpui-base";
import { directorTheme } from "./theme.js";
import { radius, type } from "./director.js";
import { initControls, releaseControls, button, iconButton, navTab, badge, chip, countPill, statusPill, sectionLabel, card, panelHeader, progressBar, agentTile, emptyState, toast, data } from "./components.js";
import Director from "./director-main.js";

const updates = globalThis[Symbol.for("director.updates")] ??= {};

export default class UiTest extends Director {
  init(p, cx) {
    const P = props() || {};
    if (P.opener) {
      this.opener = true;
      cx.spawn(async () => {
        let next = {};
        try { next = JSON.parse(await readTextFile(`${appHome()}/data/director-uitest/next.json`)) || {}; } catch {}
        const base = { space: next.space, folder: next.folder, uitest: next };
        if (next.view === "gallery") {
          openOverlay({ mod: "director-uitest", kind: "dialog", width: 900, height: 0.88, props: { ...base, part: "gallery" } });
        } else if (["board", "team", "chat"].includes(next.view)) {
          openOverlay({ mod: "director-uitest", kind: "dialog", width: next.width || 0.96, height: next.height || 0.94,
            props: { ...base, part: "board" } });
        } else if (next.view === "files") {
          openOverlay({ mod: "director-uitest", kind: "dialog", width: next.width || 352, height: next.height || 0.9,
            props: { ...base, part: "files" } });
        } else {
          openOverlay({ mod: "director-uitest", kind: "dialog", width: next.width || 0.9, height: next.height || 0.86, props: { ...base, part: "settings" } });
        }
        if (P.overlay) closeOverlay(P.overlay);
      });
      return;
    }
    if (P.part === "gallery") {
      this.gallery = true;
      initControls(this, cx, ["motion", "close", "overview", "board", "decisions", "primary", "secondary", "ghost", "danger"]);
      return;
    }
    super.init(p, cx);
    this.uitest = P.uitest || {};
    cx.timer.every(300, (cx) => this.drive(cx));
  }

  async close(cx) {
    if (this.gallery) releaseControls(this);
    else if (!this.opener) await super.close(cx);
  }

  drive(cx) {
    const u = this.uitest;
    if (this.part === "settings") {
      if (u.accent != null && this.accentInput && !this.accentSet) {
        this.accentSet = true;
        this.accentInput.set_value(u.accent);
        this.applyAccent(u.accent, cx);
      }
      if (u.changelog && !this.showChangelog) {
        this.showChangelog = true;
        if (!updates.releases && !this.loadingNotes) {
          this.loadingNotes = true;
          cx.spawn(async (cx) => {
            const r = await exec("python3", [`${appHome()}/mods/director/bin/director-update`, "changelog"], { timeout: 60000 });
            try { updates.releases = JSON.parse(r.stdout).releases; } catch { updates.releases = []; }
            cx.notify();
          });
        }
        cx.notify();
      }
      if (u.models && this.ready && !this.modelSet && (!u.agent || this.agentSet)) {
        this.modelSet = true;
        this.openSelect = `s-${u.models}-model`;
        cx.notify();
      }
      if (u.agent && this.engines && !this.agentSet) {
        this.agentSet = true;
        this.selectedAgent = u.agent;
        cx.notify();
      }
      const page = this.connections;
      if (u.connections && !page.shown) page.open(cx);
      if (u.connections && !this.connectionSet && page.list && page.providers.length) {
        this.connectionSet = true;
        const entry = page.list.find(row => [row.id, row.name].includes(u.connections)), provider = page.provider(entry?.provider || u.connections);
        if (provider) page.startForm(provider, entry, cx);
        else if (u.connections === "add") page.view = "add";
        if (u.scroll) cx.timer.after(600, cx => { page.scroll.scroll_to_item(page.view === "form" ? 3 : 2); cx.notify(); });
        cx.notify();
      }
      const part = this.agentsPart;
      if (u.agents && this.engines && !this.pageSet) { this.pageSet = true; part.open(cx); }
      if (this.pageSet && !this.pickSet && part.list?.agents.length) {
        this.pickSet = true;
        if (u.search) { part.input.search.set_value(u.search); part.filter(); }
        if (u.agents === "custom") part.view = "custom";
        else if (u.agents !== "list") part.pick(part.known(u.agents), cx);
        if (u.add) part.add(cx, "acp:" + u.agents, ["add", u.agents]);
        cx.notify();
      }
    }
    if (this.part === "board") {
      // Director polls a Board only while its tab is visible: in a dialog, keep it mounted and polled here.
      this.syncBoard(cx, true);
      const tickets = this.board;
      if (u.view === "team" && this.board) {
        this.showPage("team", cx);
        this.pollTeam(cx);
        const team = this.team;
        if (!team?.team || this.teamSet || (u.import && !team.others?.length)) return;
        this.teamSet = true;
        if (u.teammate === "new") team.startForm({}, cx);
        else if (u.teammate === "lead") team.startForm({ lead: true }, cx);
        else if (u.teammate) team.startForm({ member: team.members.find(m => m.id === u.teammate) }, cx);
        if (u.import) team.startImport(cx);
        if (u.runsOn) team.form.openAgent = u.runsOn;
        if (u.picture) team.useImage([u.picture], cx);
        if (u.menu) { team.menu = "team-menu-" + u.menu; cx.notify(); }
        if (u.scroll) cx.timer.after(600, cx => { team.form?.scroll.scroll_to_bottom?.(); cx.notify(); });
        return;
      }
      if (u.view === "chat" && this.board) {
        this.showPage("chat", cx);
        this.chat.poll(cx);
        if (!this.chat.chats || this.chatSet) return;
        this.chatSet = true;
        const chat = u.chat && this.chat.chats.find(c => c.id === u.chat);
        if (chat) this.chat.select(chat, cx);
        if (u.mode) this.chat.setMode(u.mode, cx);
        if (u.type) { this.chat.composer.focus(); this.chat.composer.set_value(u.type); this.chat.composer.set_selected_range({ start: u.type.length, end: u.type.length }); this.chat.typed(u.type, cx); if (u.send) this.chat.send(cx); }
        return;
      }
      if (!tickets?.items) return;
      if (u.decision && !this.decisionSet) {
        const d = tickets.decisions?.find(d => d.linked_tickets.includes(u.decision) && d.status === "open");
        if (d) {
          this.decisionSet = true;
          tickets.setView({ boardView: "decisions" }, cx);
          tickets.startDecision("answer", d, cx);
        }
      }
      const boardView = u.board == null ? null : u.board ? "board" : "list"; // the Board tab's own Board | List
      if (boardView && tickets.view.boardView !== boardView) tickets.setView({ boardView }, cx);
      if (u.showDone != null && tickets.view.showDone !== u.showDone) tickets.setView({ showDone: u.showDone }, cx);
      if (u.set && !this.viewSet) { this.viewSet = true; tickets.setView(u.set, cx); }
      if (u.form !== undefined && !this.formSet) {
        this.formSet = true;
        tickets.startForm(u.form ? tickets.items.find((item) => item.id === u.form) : null, cx);
      }
      return;
    }
    if (this.part === "files" && this.sub) {
      if (!this.sub.showTickets) this.sub.switchTab(true, cx);
      const tickets = this.sub.tickets;
      if (!tickets?.items) return;
      if (u.board != null && tickets.view.board !== u.board) tickets.setView({ board: u.board }, cx);
      if (u.showDone != null && tickets.view.showDone !== u.showDone) tickets.setView({ showDone: u.showDone }, cx);
      if (u.set && !this.viewSet) { this.viewSet = true; tickets.setView(u.set, cx); }
      if (u.form !== undefined && !this.formSet) {
        this.formSet = true;
        tickets.startForm(u.form ? tickets.items.find((item) => item.id === u.form) : null, cx);
      }
    }
  }

  render(cx) {
    if (!this.gallery) return this.opener ? div() : super.render(cx);
    const t = directorTheme(cx, this.reduce);
    const row = () => h_flex().items_center().gap(12).flex_wrap();
    const toggle = (_, cx) => { this.reduce = !this.reduce; cx.notify(); };
    const activate = (_, cx) => { this.saved = !this.saved; cx.notify(); };
    const close = () => closeOverlay(props().overlay);
    return v_flex().size_full().p(24).gap(16).rounded(radius.dialog).bg(t.backdrop).text_color(t.text).font_family(t.type.ui)
      .child(panelHeader(t, "Director", { icon: image("mods/director/brand/Director.svg").size(40),
        subtitle: "You direct. Your AI team delivers.", actions: [
          button(t, this, "motion", this.reduce ? "Reduced motion" : "Motion on", toggle),
          iconButton(t, this, "close", "×", "Close", close)] }))
      .child(row().child(navTab(t, this, "overview", "Overview", !this.saved, activate))
        .child(navTab(t, this, "board", "Board", this.saved, activate, 14))
        .child(navTab(t, this, "decisions", "Decisions", false, activate, null, { waiting: true })))
      .child(card(t).child(sectionLabel(t, "Actions")).child(row()
        .child(button(t, this, "primary", "New ticket", activate, "primary", "+"))
        .child(button(t, this, "secondary", "Open ticket", activate))
        .child(button(t, this, "ghost", "Cancel", close, "ghost"))
        .child(button(t, this, "danger", "Delete", activate, "danger"))
        .child(chip(t, "main", true)).child(badge(t, "Default")).child(countPill(t, 12))))
      .child(sectionLabel(t, "Dev team"))
      .child(row().children([1, 2, 3, 4, 5].map(n => agentTile(t, n))))
      .child(row().children(["working", "doing", "blocked", "review", "error", "decision"].map(state => statusPill(t, state))))
      .child(card(t, true).child(row().child(data(t, "T-11")).child(div().flex_1().text_size(type.body).child("Export invoices as CSV"))
        .child(data(t, "65%").text_color(t.working))).child(progressBar(t, 65)))
      .child(emptyState(t, "No other sessions", "Tell the lead what you want to build next."))
      .child(row().justify_center().child(toast(t, this.saved ? "Ticket saved" : "Decision sent")));
  }
}
