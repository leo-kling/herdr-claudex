// node --test tests/shell.test.mjs — The bar and the pages: navigation, menus, updates and notices.
import test from "node:test";
import { boardPages, palette } from "../mods/director/director.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { host, ui, space, noGit, publishBoard, unreadableBoard, shell, updateHost, assertRelease, state, decisionsBar, decisionLabels, decisionId, statusHost, settledTab, elapse } from "./helpers/panes.mjs";

test("Board opens once per space, tolerates delayed publication and reopens after close", async () => {
  const h = host(), { view } = await h.main();
  h.spaces.push({ id: "other", tabs: [{ id: "other-board", name: "Board" }] });
  h.panes.push({ tab: "other-board", pane: "other-board-pane", mod: "director", name: "Director Board" });
  h.spaces[0].tabs.push({ id: "user", name: "Board" });
  h.panes.push({ tab: "user", pane: "user-shell", terminal: "user" });
  view.renderBar(ui);
  const click = () => h.clicks["director-board"]({}, h.cx);
  click();
  click();
  const props = { ...space, part: "board" };
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls)), [
    ["tab.new", { space: "s", mod: "director", name: "Director Board", props }],
  ]);
  h.git = () => noGit;
  const board = h.init(props);
  await h.drain();
  assert.equal(board.board.root, space.folder);
  assert.equal(h.calls.length, 1, "no pane was named before the new tab appeared");
  const { tab, pane } = publishBoard(h);
  click();
  assert.equal(h.calls.at(-1)[1].id, tab.id);
  h.tick(500, 2);
  assert.equal(pane.name, "Director Board");
  tab.name = "Renamed";
  click();
  assert.equal(h.calls.at(-1)[0], "tab.select");
  assert.equal(h.calls.at(-1)[1].id, tab.id);
  await board.close(h.cx);
  h.spaces[0].tabs.pop();
  h.panes.pop();
  click();
  assert.equal(h.calls.at(-1)[0], "tab.new");
});

test("Director selects the current destination and New ticket preserves an open Board draft", async () => {
  const h = host(), { view } = await h.main();
  h.git = () => noGit;
  h.exec = (_, args) => args[1] === "board" ? { code: 0, stdout: JSON.stringify({ tickets: [] }) } : undefined;
  const click = id => h.clicks["director-" + id]({}, h.cx);
  view.renderBar(ui);
  assert.equal(h.controls["director-overview"].aria_selected, true);
  assert.equal(h.controls["director-board"].aria_selected, false);
  assert.equal(h.controls["director-new-ticket"].bg, ui.primary);
  click("preferences");
  assert.equal(h.overlay.props.part, "settings");
  click("decisions");
  publishBoard(h);
  const tab = h.init({ ...space, part: "board" });
  await h.drain();
  tab.syncBoard(h.cx);
  tab.render();
  assert.equal(h.controls["director-decisions"].aria_selected, true);
  assert.equal(tab.board.view.boardView, "decisions");
  click("board");
  tab.render();
  assert.equal(h.controls["director-board"].aria_selected, true);
  tab.board.setView({ boardView: "list" }, h.cx);
  tab.render();
  click("decisions");
  tab.render();
  h.controls["director-board"].on_key_down({ keystroke: "enter", key: "enter" }, h.cx);
  assert.equal(tab.board.view.boardView, "list", "the Board tab goes back to the List");
  tab.board.setView({ boardView: "board" }, h.cx);
  tab.render();
  click("decisions");
  click("overview");
  assert.equal(h.calls.at(-1)[0], "tab.select");
  assert.equal(h.calls.at(-1)[1].id, "tab");
  click("new-ticket");
  tab.syncBoard(h.cx);
  assert.equal(tab.board.view.boardView, "board");
  const draft = tab.board.form;
  assert.equal(draft.ticket, null);
  draft.title.type("Keep this draft");
  click("new-ticket");
  tab.syncBoard(h.cx);
  assert.equal(tab.board.form.title.value(), "Keep this draft");
  tab.board.closeForm();
  tab.syncBoard(h.cx);
  assert.equal(tab.board.form, null, "a duplicate request is not deferred");
  click("new-ticket");
  view.live.folder = "/another-project";
  tab.syncBoard(h.cx);
  await h.drain();
  tab.syncBoard(h.cx);
  assert.ok(!tab.board.form, "a request cannot transfer to another project");
});

// The first frame after a click, as Herdr draws it: the tab is selected and drawn before any timer runs.
const NAV = { board: "director-board", decisions: "director-decisions", chat: "director-chat", team: "director-team", workflows: "director-workflows" };
async function navHost({ page = "board", mounted = true } = {}) {
  const h = host(), { view } = await h.main();
  h.git = () => noGit;
  const decision = { id: "D-1", question: "Q?", status: "open", revision: 1, linked_tickets: ["T-1"], options: [] };
  h.exec = (_, args) => args[1] === "board" ? { code: 0, stdout: JSON.stringify({ tickets: [
    { id: "T-1", title: "One", status: "todo", assignee: "dev", created_at: "2026-01-01", decisions: [decision] }] }) } : undefined;
  const props = { ...space, part: "board" };
  let tab;
  const n = Object.assign(h, { view, decision, mount() { return n.tab = tab = h.init(props); },
    // Which tab is highlighted and which page is under it.
    frame(from = tab) {
      for (const id of Object.keys(h.controls)) delete h.controls[id];
      for (const id of Object.keys(h.childIds)) delete h.childIds[id];
      for (const id of Object.keys(h.clicks)) delete h.clicks[id];
      h.labels.length = 0;
      from.render(h.cx);
      const on = Object.keys(NAV).filter(key => h.controls[NAV[key]]?.aria_selected);
      const drawn = [h.childIds["director-tickets-viewport"] && (h.childIds["director-tickets-decisions"] ? "decisions" : "board"),
        h.childIds["team-page"] && "team", h.childIds["chat-page"] && "chat", h.childIds["workflows-page"] && "workflows"].filter(Boolean);
      return { on: on.join(), drawn: drawn.join() };
    },
    async settle() { for (let i = 0; i < 3; i++) { h.now += 500; tab.syncBoard(h.cx); await h.drain(); } },
    overview() { for (const t of h.spaces[0].tabs) t.active = t.id === "tab"; },
    clickIn(from, id) { n.frame(from); h.clicks[id]({}, h.cx); },
  });
  if (!mounted) return n;
  publishBoard(h);
  const rename = h.run;
  h.run = (cmd, args) => {
    rename(cmd, args);
    if (cmd === "tab.select") for (const t of h.spaces[0].tabs) t.active = t.id === args.id;
  };
  n.mount();
  await h.drain();
  await n.settle();
  n.clickIn(tab, NAV[page]);
  await n.settle();
  assert.deepEqual(n.frame(), { on: page, drawn: page });
  return n;
}

test("the first frame after a click on Board, Decisions, Chat, Team or Workflows shows that page, from every page", async () => {
  for (const page of Object.keys(NAV)) for (const next of Object.keys(NAV)) {
    const inside = await navHost({ page });
    inside.clickIn(inside.tab, NAV[next]);
    assert.deepEqual(inside.frame(), { on: next, drawn: next }, `${page} → ${next}`);
    const n = await navHost({ page });
    n.overview();
    n.clickIn(n.view, NAV[next]);
    assert.deepEqual(n.frame(), { on: next, drawn: next }, `${page} → Overview → ${next}`);
    await n.settle();
    assert.deepEqual(n.frame(), { on: next, drawn: next }, "and it stays");
  }
});

test("the sidebar is full from 1080 px, a rail from 720 px, and one menu button under that", async () => {
  const n = await navHost({ page: "team" }), h = n;
  const show = width => { h.controls["director-page"].on_size_change({ width }, h.cx); n.frame(); return h; };
  assert.ok(show(1300).controls["director-sidebar"]);
  for (const label of ["Search", "Overview", "Decisions", "Board", "Chat", "Team", "Settings"]) assert.ok(h.labels.includes(label), label);
  assert.ok(h.labels.includes("1"));
  assert.match(h.tips["director-board"], /^Board · 1 open ticket  G B$/);
  show(1079);
  assert.ok(h.controls["director-sidebar"]);
  for (const label of ["Search", "Overview", "Board", "Settings"]) assert.ok(!h.labels.includes(label), label);
  assert.match(h.tips["director-decisions"], /1 decision needs you/);
  assert.ok(!h.controls["director-fold"], "a rail that has no room to unfold has no button for it");
  show(719);
  assert.ok(!h.controls["director-sidebar"]);
  assert.ok(h.controls["director-pages"], "a page without its own header still gets the button");
  assert.equal(h.controls["view-header"].h, 44);
});

test("folding the sidebar is remembered on this computer", async () => {
  const n = await navHost();
  n.frame();
  n.clicks["director-fold"]({}, n.cx);
  assert.equal(n.storage["director.sidebar"], "rail");
  n.frame();
  assert.ok(!n.labels.includes("Settings"));
  assert.match(n.tips["director-fold"], /Unfold/);
  const again = await navHost({ mounted: false });
  again.storage["director.sidebar"] = "rail";
  publishBoard(again);
  again.mount();
  again.frame();
  assert.ok(!again.labels.includes("Settings"));
});

test("every page of the Board tab is in the sidebar, and nothing else", async () => {
  const n = await navHost();
  n.frame();
  assert.deepEqual(Object.keys(NAV).sort(), [...boardPages].sort());
  for (const page of boardPages) assert.ok(n.controls[NAV[page]], page);
});

test("a Board tab that is still opening shows an empty frame of the page asked for, never another one", async () => {
  for (const last of Object.keys(NAV)) for (const next of Object.keys(NAV)) {
    const n = await navHost({ page: last });
    const storage = { ...n.storage };
    const fresh = await navHost({ mounted: false });
    Object.assign(fresh.storage, storage); // the page this project showed last
    fresh.clickIn(fresh.view, NAV[next]);
    publishBoard(fresh);
    fresh.mount();
    assert.deepEqual(fresh.frame(), { on: next, drawn: "" }, `${last}, then ${next}`);
    let frames = 0;
    for (; frames < 50 && !fresh.tab.board; frames++) {
      await new Promise(setImmediate);
      assert.equal(fresh.frame().on, next);
    }
    await fresh.drain();
    assert.equal(fresh.frame().on, next);
    await fresh.settle();
    assert.deepEqual(fresh.frame(), { on: next, drawn: next });
  }
});

test("a restored Board tab names no page until it knows the project's last one", async () => {
  for (const last of Object.keys(NAV)) {
    const n = await navHost({ page: last }), fresh = await navHost({ mounted: false });
    Object.assign(fresh.storage, n.storage);
    publishBoard(fresh);
    fresh.mount();
    assert.deepEqual(fresh.frame(), { on: "", drawn: "" });
    await fresh.drain();
    assert.deepEqual(fresh.frame(), { on: last, drawn: last });
    await fresh.settle();
    assert.deepEqual(fresh.frame(), { on: last, drawn: last });
  }
});

test("a click while another project loads is the page that project opens on", async () => {
  const n = await navHost({ page: "team" });
  n.view.live.folder = "/other";
  assert.deepEqual(n.frame(), { on: "", drawn: "" });
  n.clicks[NAV.decisions]({}, n.cx);
  assert.deepEqual(n.frame(), { on: "decisions", drawn: "" });
  await n.settle();
  assert.equal(n.tab.board.root, "/other");
  assert.deepEqual(n.frame(), { on: "decisions", drawn: "decisions" });
  n.view.live.folder = "/project";
  await n.settle();
  assert.deepEqual(n.frame(), { on: "team", drawn: "team" }, "each project keeps its own page");
});

test("an open answer keeps its page when another one is asked for in Overview, and a ticket draft survives the trip", async () => {
  for (const next of ["board", "team"]) {
    const n = await navHost({ page: "decisions" });
    n.tab.board.startDecision("answer", n.tab.board.decisions[0], n.cx);
    n.overview();
    n.clickIn(n.view, NAV[next]);
    assert.equal(n.frame().on, "decisions");
    await n.settle();
    assert.equal(n.frame().on, "decisions");
    assert.equal(n.tab.board.decisionDraft.mode, "answer");
    n.tab.board.closeDecision();
    await n.settle();
    assert.equal(n.frame().on, "decisions", "the refused page does not open later");
  }
  const n = await navHost();
  n.tab.board.startForm(null, n.cx);
  n.tab.board.form.title.type("Keep this draft");
  for (const next of ["team", "board"]) {
    n.overview();
    n.clickIn(n.view, NAV[next]);
    assert.equal(n.frame().on, next);
    await n.settle();
  }
  assert.equal(n.tab.board.form.title.value(), "Keep this draft");
});

test("New ticket and a link from the Brief show their page in the first frame", async () => {
  for (const page of Object.keys(NAV)) {
    const n = await navHost({ page });
    n.overview();
    n.clickIn(n.view, "director-new-ticket");
    assert.deepEqual(n.frame(), { on: "board", drawn: "board" });
    await n.settle();
    assert.ok(n.tab.board.form && !n.tab.board.form.ticket);
    n.tab.board.closeForm();
    for (const [id, shown] of [["D-1", "decisions"], ["T-1", "board"]]) {
      n.overview();
      n.view.openItem({ id, folder: "/project" });
      assert.deepEqual(n.frame(), { on: shown, drawn: shown }, `${page} → ${id}`);
      await n.settle();
      assert.equal(n.frame().on, shown);
    }
    assert.equal(n.tab.board.form.ticket.id, "T-1");
  }
});

test("a filter set in one space never moves another space's Board to its page", async () => {
  const n = await navHost({ page: "board" });
  const key = "director.tickets.view./project";
  n.storage[key] = JSON.stringify({ ...JSON.parse(n.storage[key] || "{}"), boardView: "team" });
  n.tab.board.setView({ showDone: true }, n.cx);
  assert.deepEqual(n.frame(), { on: "board", drawn: "board" });
});

test("Open ticket behind an unfinished Board edit is dropped with a notice, not opened later", async () => {
  const h = host(), { view } = await h.main();
  h.git = () => noGit;
  const tickets = ["T-1", "T-2"].map(id => ({ id, title: id, status: "todo", assignee: "dev", created_at: "2026-01-01" }));
  h.exec = (_, args) => args[1] === "board" ? { code: 0, stdout: JSON.stringify({ tickets }) } : undefined;
  publishBoard(h);
  const tab = h.init({ ...space, part: "board" });
  await h.drain();
  tab.syncBoard(h.cx);
  await h.drain();
  const board = tab.board, notice = "Finish editing the current ticket first";
  const ask = id => { view.live.awayTarget = { id, folder: "/project" }; tab.syncBoard(h.cx); };
  ask("T-2");
  assert.equal(board.form.ticket.id, "T-2");
  board.form.title.type("Draft");
  ask("T-2");
  assert.equal(board.closeNotice ?? null, null, "the requested ticket is already open");
  ask("T-1");
  assert.equal(view.live.awayTarget, null);
  assert.equal(board.closeNotice, notice);
  assert.equal(board.form.title.value(), "Draft");
  board.closeForm();
  tab.syncBoard(h.cx);
  assert.ok(!board.form, "the old request does not open on its own");
  assert.equal(board.closeNotice, null, "the notice leaves with the edit");
  ask("T-1");
  assert.equal(board.form.ticket.id, "T-1");
});
const unreadable = "Wait until tickets can be read again";

test("a Board request made while tickets cannot be read says why and opens at the next good read", async () => {
  for (const first of [false, true]) for (const [ask, opened] of [
    [b => b.ask("T-2"), b => b.board.form?.ticket?.id === "T-2"],
    [b => b.add(), b => b.board.form && !b.board.form.ticket],
    [b => b.ask("D-1", "answer"), b => b.board.decisionDraft?.mode === "answer"]]) {
    const b = await unreadableBoard({ first });
    ask(b);
    assert.equal(b.board.closeNotice, unreadable);
    await b.poll();
    assert.ok(!b.board.form && !b.board.decisionDraft);
    await b.repair();
    assert.ok(opened(b));
    assert.equal(b.board.closeNotice, null);
    if (b.board.form) b.board.closeForm(); else b.board.closeDecision();
    await b.poll();
    assert.ok(!b.board.form && !b.board.decisionDraft, "it opens once");
  }
});

test("only the newest Board request opens once tickets can be read", async () => {
  const b = await unreadableBoard();
  b.ask("T-1");
  b.ask("T-2");
  b.add();
  b.ask("T-2");
  await b.repair();
  assert.equal(b.board.form.ticket.id, "T-2");
  const late = await unreadableBoard();
  late.ask("T-1");
  late.add();
  await late.repair();
  assert.equal(late.board.form.ticket, null);
  const decisions = await unreadableBoard();
  decisions.ask("T-1");
  decisions.view.live.page = "decisions";
  await decisions.repair();
  assert.ok(!decisions.board.form);
  assert.equal(decisions.board.view.boardView, "decisions");
  assert.equal(decisions.board.closeNotice, null);
});

test("a waiting Board request ends when the user leaves the Board or changes project", async () => {
  for (const ask of [b => b.ask("T-1"), b => b.add()]) {
    const left = await unreadableBoard();
    ask(left);
    left.show(false);
    assert.equal(left.board.closeNotice, null);
    left.show(true);
    await left.repair();
    assert.ok(!left.board.form);

    const minimized = await unreadableBoard();
    ask(minimized);
    minimized.h.visible = false;
    minimized.tab.syncBoard(minimized.h.cx);
    minimized.h.visible = true;
    await minimized.repair();
    assert.ok(minimized.board.form, "a hidden window is not another tab");

    const moved = await unreadableBoard();
    ask(moved);
    moved.view.live.folder = "/another-project";
    await moved.poll();
    moved.view.live.folder = "/project";
    await moved.repair();
    await moved.poll();
    assert.ok(!moved.tab.board.form);
  }
});

test("Decisions shows ! like Board when tickets cannot be read, never a calm 0", async () => {
  const h = host(), { view } = await h.main();
  const nav = () => {
    h.labels.length = 0;
    view.renderBar(ui);
    return h.labels.filter(label => label === "!").length;
  };
  // Dev team polls the Board command itself when Files is closed.
  h.exec = () => ({ code: 1, stderr: "Invalid tickets.json" });
  const head = h.init({ ...space, part: "head", slot: "feed" });
  await h.drain();
  head.onScreen = () => true;
  head.pollDevCards(h.cx);
  await h.drain();
  assert.equal(view.reviewState().count, "!");
  assert.equal(view.reviewState().decisions, "!");
  assert.equal(nav(), 2);
  assert.equal(h.tips["director-decisions"], "Cannot read tickets");
  // Files and Board publish their own error.
  view.reviewState().files = { tickets: { error: "Invalid tickets.json", items: [] } };
  assert.equal(nav(), 2);
  // The mark goes away with the next good read. The highlight shows only when something waits.
  view.reviewState().files = { tickets: { open: [], items: [{ decisions: [{ id: "D-1", status: "decided_by_lead" }] }] } };
  assert.equal(nav(), 0);
  const plain = h.controls["director-decisions"];
  assert.equal(h.tips["director-decisions"], "Nothing needs you");
  assert.equal(plain.text_color, ui.secondary);
  view.reviewState().files = { tickets: { open: [], items: [{ decisions: [{ id: "D-1", status: "open" }] }] } };
  assert.equal(nav(), 0);
  assert.equal(h.tips["director-decisions"], "1 decision needs you");
  assert.equal(h.controls["director-decisions"].text_color, ui.action);
  assert.equal(h.controls["director-decisions"].bg, ui.action + "22");
});

test("compact Director uses the pane width at host zoom, keeps labels in tips and ignores stale branches", async () => {
  const h = host(), { view, term } = await h.main();
  h.zoom = 0.5;
  view.live.batch = { status: { [term.address]: { place: { repo: view.project, branch: "feature/landing" } } } };
  view.reviewState().decisions = 2;
  const render = () => {
    h.labels.length = 0;
    view.renderBar(palette("light"));
  };
  render();
  assert.ok(h.labels.includes("feature/landing"));
  assert.equal(h.tips["director-decisions"], "2 decisions need you");
  const resize = width => h.controls["director-bar"].on_size_change({ width }, h.cx);
  resize(320);
  render();
  for (const label of ["Overview", "Board", "Decisions", "New ticket", "I'm away"]) assert.ok(!h.labels.includes(label));
  assert.match(h.tips["director-integration"], /Integration · Ask/);
  assert.match(h.tips["director-away"], /I'm away/);
  assert.match(h.tips["director-new-ticket"], /New ticket/);
  assert.equal(h.tips["director-branch"], "feature/landing");
  h.controls["director-integration"].on_key_down({ keystroke: "enter" }, h.cx);
  assert.equal(view.openBarMenu, "director-integrations");
  resize(740);
  view.project = "/other";
  render();
  assert.ok(h.labels.includes("Overview") && h.labels.includes("New ticket"));
  assert.ok(!h.labels.includes("feature/landing"));
  assert.ok(!h.labels.includes("⌘ K"));
  await view.close(h.cx);
  assert.equal(view.directorFocus.size, 0);
});

test("the bar shows Integration and groups Settings, Swap, Layout and Exit under More", async () => {
  const h = host();
  h.files["/app/mods/director/lead/LEAD.md"] = "playbook";
  h.files["/app/data/director/install.json"] = JSON.stringify({ version: "1.2.3", commit: "abcdef0", dirty: true });
  const { view } = await h.main();
  view.reviewState().count = 12;
  const render = () => {
    h.labels.length = 0;
    view.renderBar(ui);
    return h.labels;
  };
  const bar = ["Director", "project", "Overview", "Decisions", "Board", "12", "Chat", "Team", "Workflows", "v1.2.3", "Check for updates", "⋯",
    "Integration · Ask ▾", "Decisions · Cautious ▾", "I'm away", "0 devs connected", "New ticket"];
  assert.deepEqual(render(), bar);
  assert.match(h.tips["director-title"], /v1.2.3 · abcdef0\*/);
  assert.equal(h.clicks["director-swap"], undefined);
  assert.equal(h.tips["director-board"], "12 open tickets");
  assert.equal(h.tips["director-more"], "Settings, Swap, Layout and Exit");
  for (const id of ["integration", "lead-decisions", "board", "files", "more"]) {
    const button = h.controls["director-" + id];
    assert.equal(button.flex_none, true);
    assert.equal(button.h, 28);
    assert.equal(button.border_1, true);
    assert.equal(button.hover({ bg: color => color }), "highlight");
  }
  assert.equal(h.controls["director-more"].border_color, "#00000000");
  assert.equal(h.controls["director-files"].bg, "filled");
  const open = value => h.controls["director-actions"].on_open_change(value, h.cx);
  const actions = [...bar.slice(0, 12), "Settings", "⇄ Swap", "Layout", "Exit", ...bar.slice(12)];
  open(true);
  assert.deepEqual(render(), actions);
  assert.equal(h.tips["director-exit"], "Close the lead, devs and panes of this project. Keeps worktrees, tickets and settings.");
  assert.match(h.tips["director-swap"], /Claude leads · Codex devs/);
  h.clicks["director-swap"]({}, h.cx);
  open(true);
  assert.ok(render().includes("Click again: swap"));
  assert.equal(h.controls["director-swap"].border_color, "yellow");
  open(false);
  assert.deepEqual(render(), bar);
  open(true);
  assert.deepEqual(render(), actions);
  h.clicks["director-swap"]({}, h.cx);
  h.now += 4000;
  h.timers.filter(t => t.ms === 4000).at(-1).fn(h.cx);
  assert.deepEqual(render(), actions);
  h.clicks["director-settings"]({}, h.cx);
  assert.equal(h.overlay.props.part, "settings");
  assert.deepEqual(render(), bar);
  let repaired;
  view.ensure = force => { repaired = force; };
  open(true);
  render();
  h.clicks["director-layout"]({}, h.cx);
  assert.equal(repaired, true);
  assert.deepEqual(render(), bar);
  h.clicks["director-files"]({}, h.cx);
  delete h.controls["director-files"];
  assert.deepEqual(render(), bar);
  assert.equal(h.controls["director-files"].bg, undefined);
  assert.equal(h.controls["director-files"].border_color, "#00000000");
});

test("a long bar notice can shrink to zero and keeps its full tooltip beside Start lead", async () => {
  const h = host();
  h.files["/app/mods/director/lead/LEAD.md"] = "playbook";
  const { view, pane } = await h.main();
  pane.program = shell;
  const notice = view.notice = "Long notice ".repeat(100);
  view.renderBar(ui, h.cx);
  assert.deepEqual(h.labels.slice(-4), [notice, "Start lead", "0 devs connected", "New ticket"]);
  assert.equal(h.controls["director-notice"].min_w, 0);
  assert.equal(h.controls["director-notice"].truncate, true);
  assert.equal(h.tips["director-notice"], notice);
  assert.equal(h.controls["director-start"].flex_none, true);
  h.clicks["director-notice"]({}, h.cx);
  assert.equal(view.notice, null);
});

test("bar and Settings follow linked VERSION even after an update check", async () => {
  const h = await updateHost();
  const manifest = "/app/data/director/install.json", path = "/my clone/VERSION";
  const info = { mode: "link", source: "/my clone", version: "0.1.1", commit: "abcdef0" };
  h.files[manifest] = JSON.stringify(info);
  h.files[path] = "0.1.3\n";
  await h.view.loadSettings();
  assertRelease(h.render(), "v0.1.3", "Check for updates");
  assert.doesNotMatch(h.tips["director-title"], /abcdef0/);
  await h.poll(4000);
  assert.ok(h.render().includes("Update to v0.1.5"));
  const popup = await h.settings();
  h.render(popup);
  h.click("s-changelog");
  assert.ok(h.render(popup).includes("new"));
  h.files[path] = "0.1.5\n";
  h.check = { current: "0.1.5", latest: "0.1.5", available: false };
  await h.poll(4000);
  assertRelease(h.render(), "v0.1.5", "Check for updates");
  assert.ok(h.render(popup).includes("v0.1.5"));
  await h.poll(4000);
  assert.ok(h.render(popup).includes("installed"));
  assert.ok(!h.labels.includes("new"));
  h.read = name => { if (name === path) throw Error("unreadable"); };
  await h.view.loadSettings();
  assertRelease(h.render(), "v0.1.1", "Check for updates");
  h.read = null;
  h.files[manifest] = JSON.stringify({ ...info, mode: "copy" });
  await h.view.loadSettings();
  assertRelease(h.render(), "v0.1.1", "Check for updates");
});

test("Check for updates runs a fresh check and shows Up to date for five seconds", async () => {
  const h = await updateHost();
  h.check = { current: "0.1.3", latest: "0.1.3", checked_at: 1797497030, available: false, error: null };
  await h.poll(4000);
  assertRelease(h.render(), "v0.1.3", "Check for updates");
  assert.equal(h.controls["director-check"].flex_none, true);
  assert.equal(h.tips["director-check"], "Check for updates");
  let finish;
  const exec = h.exec;
  h.exec = (cmd, args) => {
    const result = exec(cmd, args);
    return args[1] === "check" ? new Promise(resolve => { finish = () => resolve(result); }) : result;
  };
  h.click("director-check");
  assertRelease(h.render(), "v0.1.3", "Checking…");
  h.click("director-check"); // a second click while checking starts nothing
  await Promise.resolve();
  finish();
  await h.drain();
  assert.deepEqual(h.updateArgs, [["check"], ["check", "--max-age", "0"]]);
  assertRelease(h.render(), "v0.1.3", "✓ Up to date");
  assert.match(h.tips["director-check"], /^Checked \d\d:\d\d$/);
  h.now += 5000;
  h.tick(5000);
  assertRelease(h.render(), "v0.1.3", "Check for updates");
  assert.ok(!h.updates.includes("apply"));
});

test("Check for updates reports a failure with its reason, then offers the check again", async () => {
  const h = await updateHost();
  h.check = { current: "0.1.3", latest: null, checked_at: 1797497030, available: false,
    error: "Could not read release tags from origin. Check the remote and connection." };
  await h.poll(4000);
  h.render();
  h.click("director-check");
  await h.drain();
  assertRelease(h.render(), "v0.1.3", "Check failed");
  assert.equal(h.tips["director-check"], h.check.error);
  h.now += 5000;
  assert.ok(h.render().includes("Check for updates"));
  h.checkFailure = "director-update: Not a Git clone: /src";
  h.render();
  h.click("director-check");
  await h.drain();
  assert.ok(h.render().includes("Check failed"));
  assert.equal(h.tips["director-check"], "Not a Git clone: /src");
});

test("a found release turns Check for updates into Update to vX in the bar and the Changelog", async () => {
  const h = await updateHost();
  h.check = { current: "0.1.3", latest: "0.1.3", checked_at: 1, available: false, error: null };
  await h.poll(4000);
  const popup = await h.settings();
  h.render(popup);
  h.click("s-changelog");
  await h.drain();
  assert.ok(h.render(popup).includes("Check for updates"));
  h.check = { current: "0.1.3", latest: "0.1.5", checked_at: 2, available: true, error: null };
  h.click("director-check");
  assert.ok(h.render(popup).includes("Checking…"));
  assert.ok(h.render().includes("Checking…"));
  await h.drain();
  assertRelease(h.render(), "v0.1.3", "Update to v0.1.5");
  assert.match(h.tips["director-update"], /Newest change/);
  assert.ok(h.render(popup).includes("Update to v0.1.5"));
  assert.ok(!h.labels.includes("Check for updates"));
  assert.ok(!h.updates.includes("apply"));
});

test("the installed version stays beside the update action at every width, with full metadata", async () => {
  const h = await updateHost();
  h.render();
  assert.equal(h.controls["director-version"], undefined);
  h.files["/app/data/director/install.json"] = JSON.stringify({
    version: "0.1.3", mode: "copy", commit: "abcdef0", commit_date: "2026-01-02T12:00:00Z",
  });
  await h.view.loadSettings();
  for (const available of [false, true]) {
    h.check.available = available;
    await h.poll(3600000);
    for (const width of [380, 640, 1100, 1440]) {
      h.view.barWidth = width;
      const labels = h.render();
      const action = available ? width < 1200 ? "↑" : "Update to v0.1.5" : width < 1200 ? "↻" : "Check for updates";
      assert.equal(labels.filter(text => text === "v0.1.3").length, 1);
      assert.equal(labels[labels.indexOf(action) - 1], "v0.1.3");
      assert.equal(h.tips["director-version"], h.tips["director-title"]);
      assert.match(h.tips["director-version"], /abcdef0.*copy install/);
      assert.equal(h.controls["director-version"].text_color, ui.muted);
      assert.equal(h.controls["director-version"].truncate, true);
      assert.equal(h.controls["director-version"].min_w, 0);
    }
  }
});

test("a narrow window shows Check for updates as an icon with the same tooltip", async () => {
  const h = await updateHost();
  h.check = { current: "0.1.3", latest: "0.1.3", checked_at: 1, available: false, error: null };
  await h.poll(4000);
  h.view.viewport = { width: 1100, height: 800 };
  h.render();
  assert.ok(h.labels.includes("↻"));
  assert.equal(h.tips["director-check"], "Check for updates");
  h.view.viewport = { width: 1280, height: 800 };
  h.render();
  assert.ok(h.labels.includes("Check for updates"));
});

test("each integration level has its own bar icon", async () => {
  const h = host();
  const { view } = await h.main();
  const drawn = [];
  for (const level of ["ask", "merge", "push"]) {
    h.files[state] = JSON.stringify({ projects: { "/project": { lead: { integration: level } } } });
    await view.loadSettings();
    h.icons = [];
    view.integrationMenu(ui, view.roles(), false);
    const [icon] = h.icons;
    drawn.push([icon, h.controls[icon].text_color]);
    assert.ok(readFileSync(new URL("../" + icon, import.meta.url), "utf8").startsWith("<svg "), icon);
  }
  assert.equal(new Set(drawn.map(([icon]) => icon)).size, 3, drawn.join(" "));
  assert.equal(drawn[0][0], "mods/director/brand/shield.svg");
  assert.equal(new Set(drawn.map(([, color]) => color)).size, 3, drawn.join(" "));
});

test("the Integration menu saves only this project's level and refreshes open dialogs without a restart", async () => {
  const h = host();
  const project = { lead: { watch: false, extra: 7 }, dev: { engine: "codex", model: "legacy" } };
  const projects = { "/project": project, "/other": { lead: { integration: "push" } } };
  h.files[state] = JSON.stringify({ projects });
  const { view } = await h.main();
  view.restartLead = () => assert.fail("Integration restarted the lead");
  h.exec = (_, args) => args[3] === "away"
    ? { code: 0, stdout: JSON.stringify({ ready: [], mandates: [] }) } : undefined;
  const settings = h.init({ ...space, part: "settings" });
  const away = h.init({ ...space, part: "away" });
  await h.drain();
  settings.draft.lead.model = "sonnet";
  away.awayFields.note.type("Keep this note");
  const theme = ui;
  const render = () => {
    h.labels.length = 0;
    view.renderBar(theme, h.cx);
    return h.labels;
  };
  const levels = { merge: "Local", ask: "Ask", push: "Auto push" };
  for (const value of ["merge", "push", "ask"]) {
    const current = project.lead.integration ?? "ask";
    assert.ok(render().includes(`Integration · ${levels[current]} ▾`));
    h.controls["director-integrations"].on_open_change(true, h.cx);
    const labels = [...render()];
    settings.renderSettings(theme);
    assert.deepEqual(labels.filter(s => Object.values(levels).includes(s.replace("✓ ", ""))).map(s => s.replace("✓ ", "")),
      Object.values(levels), "menu order is the order of autonomy");
    for (const [key, label] of Object.entries(levels)) {
      assert.ok(labels.includes(key === current ? "✓ " + label : label));
      assert.equal(h.tips["director-integration-" + key], h.tips["s-lead-integration-" + key]);
    }
    assert.equal(h.tips["director-integration"], h.tips["s-lead-integration-" + current]);
    const rev = h.shared["director.settings.rev"];
    h.clicks["director-integration-" + value]({}, h.cx);
    await h.drain();
    project.lead.integration = value;
    assert.deepEqual(JSON.parse(h.files[state]), { projects });
    assert.notEqual(h.shared["director.settings.rev"], rev);
    assert.equal(h.shared["director.restart"], undefined);
    assert.ok(render().includes(`Integration · ${levels[value]} ▾`));
    assert.ok(h.labels.includes("Decisions · Cautious ▾"));
    assert.equal(h.controls["director-integration-auto"], undefined);
    assert.match(h.tips["director-integration-merge"], /unpushed.*never prompts.*only on request/);
    assert.ok(!h.labels.some(s => s.startsWith("✓ ")));
    assert.equal(h.controls["director-integration"].border_color, "#00000000");
    h.tick(200);
    h.tick(500, 2); // Settings
    h.tick(500, 3); // I'm away
    await h.drain();
    settings.renderSettings(theme);
    assert.equal(h.controls["s-lead-integration-" + value].aria_selected, true);
    assert.equal(settings.draft.lead.model, "sonnet");
    h.labels.length = 0;
    away.renderAway(theme);
    assert.ok(h.labels.includes("Integration · " + levels[value]));
    assert.equal(away.awayFields.note.value(), "Keep this note");
  }
});

test("Decisions shows both groups, strict booleans and legacy defaults", async () => {
  for (const [lead, expected] of [
    [{}, []],
    [{ integration: "auto" }, ["product", "repo_changes"]],
    [{ integration: "auto", decisions: { conflicts: true, money: 1, secrets: "true", extra: true } }, ["product", "conflicts", "repo_changes"]],
    [{ integration: "auto", decisions: { product: false } }, ["repo_changes"]],
    [{ integration: "auto", decisions: { product: null, repo_changes: false, public: true } }, ["public"]],
    [{ integration: "merge", decisions: { product: true, scope: true } }, ["product", "scope"]],
  ]) {
    const { h } = await decisionsBar(lead);
    const labels = Object.values(decisionLabels);
    const group = h.labels.filter(s => labels.includes(s) || ["The lead decides alone", "Sensitive"].includes(s));
    assert.deepEqual(group, ["The lead decides alone", ...labels.slice(0, 9), "Sensitive", ...labels.slice(9)]);
    for (const key of Object.keys(decisionLabels)) {
      const id = decisionId + "-" + key;
      assert.equal(h.controls[id].checked, expected.includes(key), key);
      assert.match(h.tips[id + "-row"], /^.{1,38}(\n.{1,38})*$/);
      assert.equal(h.tips[decisionId].includes("(" + key + ")"), expected.includes(key));
    }
    assert.ok(h.labels.includes(`Decisions · ${expected.length ? expected.length + "/14" : "Cautious"} ▾`));
    assert.equal(h.controls[decisionId].border_color, expected.includes("public") ? "yellow" : "#00000000");
    assert.equal(h.shared["director.settings.rev"], undefined);
  }
});

test("changing only delivery preserves implicit choices and an explicit opt-out", async () => {
  const { h, view } = await decisionsBar({ integration: "auto", decisions: { product: false, money: true } });
  await view.saveRoles({ lead: { integration: "merge" } });
  assert.deepEqual(JSON.parse(h.files[state]).projects["/project"].lead, {
    integration: "merge", decisions: { product: false, repo_changes: true, money: true },
  });
});

test("compact Decisions wraps presets and tooltips while preserving checkbox explanations", async () => {
  const { h, view, render } = await decisionsBar({ decisions: { investigations: true } });
  const row = decisionId + "-investigations-row";
  const explanation = h.tips[row].replaceAll("\n", " ");
  view.viewport = { width: 190, height: 720 };
  render();
  for (const key of ["cautious", "product", "free"]) {
    const preset = h.controls[decisionId + "-preset-" + key];
    assert.equal(preset.max_w, "100%");
    assert.ok(preset.h_auto);
  }
  assert.equal(h.controls[row].min_w, 0);
  assert.ok(h.controls[row].whitespace_normal);
  for (const id of [row, decisionId, decisionId + "-preset-free"]) {
    assert.match(h.tips[id], /\n/);
    assert.ok(h.tips[id].split("\n").every(s => s.length <= 20));
  }
  assert.equal(h.tips[row].replaceAll("\n", " "), explanation);
  assert.equal(h.tips[decisionId].replaceAll("\n", " "), "Decisions · 1/14 ▾ Implement investigations (investigations)");
});

test("Decisions saves quick checkbox edits and explicit presets without touching other project settings", async () => {
  const lead = { integration: "auto", watch: false, decisions: { future: true } };
  const { h, render, projects, toggle, preset } = await decisionsBar(lead);
  assert.ok(["Cautious", "Product", "Free"].every(name => h.labels.includes(name)));
  lead.decisions.closures = true; // An independent edit since the menu opened.
  h.files[state] = JSON.stringify({ projects });
  toggle("conflicts", true);
  toggle("git_history", true);
  await h.drain();
  lead.integration = "push";
  Object.assign(lead.decisions, { product: true, repo_changes: true, conflicts: true, git_history: true });
  assert.deepEqual(JSON.parse(h.files[state]), { projects });
  assert.ok(render().includes("Decisions · 5/14 ▾"));
  assert.equal(h.controls[decisionId].border_color, "yellow");
  assert.match(h.tips[decisionId], /git_history/);
  toggle("product", false);
  await h.drain();
  lead.decisions.product = false;
  assert.deepEqual(JSON.parse(h.files[state]), { projects });
  assert.ok(render().includes("Decisions · 4/14 ▾"));
  for (const summary of ["Free", "Cautious", "Product"]) {
    const name = summary.toLowerCase();
    const rev = h.shared["director.settings.rev"];
    preset(name);
    await h.drain();
    assert.ok(render().includes(`Decisions · ${summary} ▾`));
    assert.ok(h.labels.includes("Sensitive"), "menu stays open");
    assert.ok(h.labels.includes("✓ " + summary));
    assert.equal(h.controls[decisionId + "-preset-" + name].aria_selected, true);
    for (const key of Object.keys(decisionLabels)) {
      const value = summary === "Free" || (summary === "Product" && key === "product");
      lead.decisions[key] = value;
      assert.equal(h.controls[decisionId + "-" + key].checked, value);
    }
    assert.deepEqual(JSON.parse(h.files[state]), { projects });
    assert.equal(h.controls[decisionId].border_color, summary === "Free" ? "yellow" : "#00000000");
    assert.ok(h.shared["director.settings.rev"] > rev);
    assert.equal(h.shared["director.restart"], undefined);
  }
});

test("Decisions leaves the display and revision intact on failed writes", async () => {
  const { h, render, toggle, projects } = await decisionsBar({});
  h.conflict = true;
  toggle("money", true);
  await h.drain();
  assert.deepEqual(JSON.parse(h.files[state]), { projects });
  assert.ok(render().includes("Decisions · Cautious ▾"));
  assert.equal(h.tips["director-notice"], "changed");
  assert.equal(h.shared["director.settings.rev"], undefined);
});

test("a failed Integration write leaves the bar and revision unchanged and shows the error", async () => {
  const h = host();
  h.files["/app/mods/director/lead/LEAD.md"] = "playbook";
  const { view } = await h.main();
  h.conflict = true;
  view.renderBar(ui);
  h.controls["director-integrations"].on_open_change(true, h.cx);
  view.renderBar(ui);
  h.clicks["director-integration-push"]({}, h.cx);
  await h.drain();
  h.labels.length = 0;
  view.renderBar(ui);
  assert.equal(h.tips["director-notice"], "changed");
  assert.ok(h.labels.includes("Integration · Ask ▾"));
  assert.equal(h.files[state], undefined);
  assert.equal(h.shared["director.settings.rev"], undefined);
});

test("Swap uses the active agent's settings and keeps the remaining agents and extensions", async () => {
  const h = host();
  const lead = { engine: "claude", model: "sonnet", effort: "max", account: "/lead", mode: "safe", integration: "merge" };
  const codex = { model: "custom", effort: "high", account: "/dev", mode: "yolo" };
  const agents = { codex, claude: { model: "haiku", mode: "yolo", extra: 1 }, gemini: { command: "g", mode: "safe" } };
  h.files[state] = JSON.stringify({ projects: { "/project": { lead, dev: {
    engine: "codex", engines: ["codex", "claude"], model: "legacy", agents,
    multi_account: { enabled: true, ack_at: "yes" },
  } } } });
  const { view } = await h.main();
  let restarts = 0;
  view.restartLead = () => restarts++;
  view.renderBar(ui);
  h.controls["director-actions"].on_open_change(true, h.cx);
  view.renderBar(ui);
  h.clicks["director-swap"]({}, h.cx);
  h.labels.length = 0;
  view.renderBar(ui);
  assert.ok(h.labels.includes("Click again: swap"));
  assert.equal(restarts, 0);
  h.clicks["director-swap"]({}, h.cx);
  await h.drain();
  assert.equal(restarts, 1);
  h.labels.length = 0;
  view.renderBar(ui);
  assert.ok(!h.labels.includes("Settings"));
  const project = JSON.parse(h.files[state]).projects[space.folder];
  assert.deepEqual(project.lead, { engine: "codex", ...codex, integration: "merge" });
  assert.equal(project.dev.engine, "claude");
  assert.deepEqual(project.dev.agents, { ...agents,
    claude: { model: "sonnet", effort: "max", account: "/lead", mode: "safe", extra: 1 } });
  assert.equal(view.roles().dev.model, "sonnet");
  assert.equal(view.roles().dev.account, "/lead");
});

test("one or two late status answers change nothing, then the bar says it is slow, not that it cannot run", async () => {
  const h = host();
  let late = 0, broken = false;
  const at = statusHost(h, { lead: () => {
    if (broken) return { code: 1, stdout: "" };
    if (late-- > 0) { h.now += 5000; return Promise.reject(new Error("timed out")); }
    return { "t-lead": { engine: "claude", session_id: null, context: { percent: 10 } } };
  } });
  const { view } = await settledTab(h);
  const bar = () => { h.labels.length = 0; view.renderBar(ui, h.cx); return h.labels.join("\n"); };
  await elapse(h, 5000);
  const batch = view.live.batch;
  assert.ok(batch);
  const wait = async (n) => { const from = at("lead").length; while (at("lead").length < from + n) await elapse(h, 500); };
  late = 2;
  await wait(2);
  assert.equal(view.live.batch, batch, "the last answer stays");
  assert.doesNotMatch(bar(), /director-status/);
  await wait(1);
  late = 3;
  await wait(3);
  assert.match(bar(), /director-status is slow to answer\. Showing the last known status\./);
  assert.doesNotMatch(bar(), /Cannot run/);
  await wait(1);
  assert.doesNotMatch(bar(), /director-status/);
  broken = true;
  await wait(1);
  assert.match(bar(), /Cannot run director-status\. Check python3/);
});

test("Director starts the workflow bridge once per opened project, only when a workflow engine is set up", async () => {
  const path = "/app/data/director/workflows/settings.json";
  for (const [saved, starts, code] of [[undefined, 0, 0], ['{"connection": null}', 0, 0], ["{broken", 0, 0], ['{"connection": "n8n"}', 1, 0], ['{"connection": "n8n"}', 1, 1]]) {
    const h = host(), calls = [];
    if (saved) h.files[path] = saved;
    h.git = args => { if (args.some(a => /director-workflow$/.test(a))) { calls.push(args); return { code, stdout: "{}", stderr: "no" }; } };
    const { view } = await h.main();
    await elapse(h, 5000);
    assert.equal(calls.length, starts, saved);
    if (starts) assert.deepEqual([...calls[0].slice(-5)], ["--root", view.project, "bridge", "--ensure", "--json"]);
    assert.equal(view.ready, true);
  }
});
