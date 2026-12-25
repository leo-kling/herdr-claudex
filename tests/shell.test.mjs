// node --test tests/shell.test.mjs — The bar and the pages: navigation, menus, updates and notices.
import test from "node:test";
import { boardPages, palette } from "../mods/director/director.js";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { host, ui, space, noGit, publishBoard, unreadableBoard, shell, updateHost, assertRelease, drawBar, state, decisionsBar, decisionLabels, statusHost, settledTab, elapse } from "./helpers/panes.mjs";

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
  h.command(view, "settings");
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
  h.controls["director-board-key"].on_key_down({ keystroke: "enter", key: "enter" }, h.cx);
  assert.equal(tab.board.view.boardView, "list", "the Board tab goes back to the List");
  tab.board.setView({ boardView: "board" }, h.cx);
  tab.render();
  click("decisions");
  click("overview");
  assert.equal(h.calls.at(-1)[0], "tab.select");
  assert.equal(h.calls.at(-1)[1].id, "tab");
  tab.board.newTicket(h.cx);
  assert.equal(tab.board.view.boardView, "board");
  const title = tab.board.directorInputs.get("ticket-new-title");
  assert.equal(tab.board.form, null, "nothing typed yet, so nothing to lose");
  title.set_value("Keep this draft");
  assert.equal(tab.board.form.ticket, null);
  const calls = h.calls.length;
  click("new-ticket");
  tab.syncBoard(h.cx);
  assert.equal(h.calls.length, calls, "no tab is selected");
  assert.deepEqual({ ...h.overlay.props }, { part: "new-ticket", space: "s", folder: "/project" }, "over the Overview");
  assert.equal(title.value(), "Keep this draft");
  tab.board.pageDialog().escape(h.cx);
  assert.equal(tab.board.draft, null);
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
      const drawn = [h.childIds["tickets-page"] && "board", h.childIds["decisions-page"] && "decisions",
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
  assert.match(h.tips["director-board"], /^Board · 1 open ticket \(G B\)$/);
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

test("Chat has a dot while a conversation waits for the user, from the file the app already reads", async () => {
  const n = await navHost();
  const path = `/app/data/director/chat/${createHash("sha256").update("/project").digest("hex")}/wake.json`;
  const box = waiting => JSON.stringify({ version: 1, root: "/project", wakes: [], ...waiting && { waiting } });
  const tip = async text => {
    n.files[path] = text;
    n.now += 2000;
    n.view.pollAway(n.cx);
    await n.drain();
    n.frame();
    return n.tips["director-chat"];
  };
  assert.match(await tip(box(["C-2"])), /^Chat · A conversation waits for you/);
  assert.equal(n.view.live.chatWaits, 1);
  assert.match(await tip(box(["C-2", "C-4"])), /2 conversations wait for you/);
  assert.match(await tip("half a fi"), /2 conversations/, "a file that cannot be read changes nothing");
  assert.match(await tip(box()), /What your agents say/, "a file from an older version has no such list");
});

test("the keys of the app work on every page: G and a letter, C, ? and Cmd K", async () => {
  const letters = { o: "overview", d: "decisions", b: "board", c: "chat", t: "team", w: "workflows" };
  for (const page of Object.keys(NAV)) {
    const n = await navHost({ page }), { tab } = n;
    const key = (name, more = {}) => tab.keys.key({ key: name, keystroke: name, key_char: name.length === 1 ? name : undefined, modifiers: {}, ...more }, n.cx);
    for (const [letter, next] of Object.entries(letters)) {
      if (next === page) continue;
      n.calls.length = 0;
      assert.ok(key("g") && key(letter), `${page}: G ${letter}`);
      if (next === "overview") assert.ok(n.calls.some(([cmd, { id }]) => cmd === "tab.select" && id === "tab"), "Overview is the other tab");
      else assert.deepEqual(n.frame(), { on: next, drawn: next });
      tab.showPage(page, n.cx);
      await n.settle();
    }
    n.overlay = null;
    key("g"); key("s");
    assert.equal(n.overlay?.props.part, "settings", page);
    n.overlay = null;
    key("?", { modifiers: { shift: true } });
    assert.equal(n.overlay?.props.part, "settings", page);
    key("k", { keystroke: "cmd-k", key_char: undefined, modifiers: { platform: true } });
    n.frame();
    assert.ok(n.labels.includes("Go to") || n.commands(tab).length, "the command menu is open");
    assert.equal(key("c"), false, "an open menu keeps the letters");
    tab.directorMenu = null;
    key("c");
    assert.equal(Boolean(tab.board.draft), page === "board", page);
    if (page !== "board") assert.equal(n.overlay?.props.part, "new-ticket", `over ${page}`);
    assert.equal(n.frame().on, page);
  }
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

test("a ticket draft survives a trip to another page", async () => {
  const n = await navHost();
  n.tab.board.startForm(null, n.cx);
  const title = n.tab.board.directorInputs.get("ticket-new-title");
  title.set_value("Keep this draft");
  for (const next of ["team", "board"]) {
    n.overview();
    n.clickIn(n.view, NAV[next]);
    assert.equal(n.frame().on, next);
    await n.settle();
  }
  assert.ok(n.tab.board.draft && title.value() === "Keep this draft");
});

test("a link from the Brief shows its page in the first frame", async () => {
  for (const page of Object.keys(NAV)) {
    const n = await navHost({ page });
    n.overview();
    for (const [id, shown] of [["D-1", "decisions"], ["T-1", "board"]]) {
      n.overview();
      n.view.openItem({ id, folder: "/project" });
      assert.deepEqual(n.frame(), { on: shown, drawn: shown }, `${page} → ${id}`);
      await n.settle();
      assert.equal(n.frame().on, shown);
    }
    assert.equal(n.tab.board.current.id, "T-1");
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
  assert.equal(board.current.id, "T-2");
  board.editTicket("title", h.cx);
  const title = board.directorInputs.get("ticket-title");
  title.set_value("Draft");
  ask("T-2");
  assert.equal(board.closeNotice ?? null, null, "the requested ticket is already open");
  ask("T-1");
  assert.equal(view.live.awayTarget, null);
  assert.equal(board.closeNotice, notice);
  assert.equal(title.value(), "Draft");
  tab.board.pageKeys().escape(h.cx);
  tab.board.pageKeys().escape(h.cx);
  tab.syncBoard(h.cx);
  assert.ok(!board.current, "the old request does not open on its own");
  assert.equal(board.closeNotice, null, "the notice leaves with the edit");
  ask("T-1");
  assert.equal(board.current.id, "T-1");
});
const unreadable = "Wait until tickets can be read again";

test("a Board request made while tickets cannot be read says why and opens at the next good read", async () => {
  for (const first of [false, true]) {
    const b = await unreadableBoard({ first });
    b.ask("T-2");
    assert.equal(b.board.closeNotice, unreadable);
    await b.poll();
    assert.ok(!b.board.current);
    await b.repair();
    assert.equal(b.board.current?.id, "T-2");
    assert.equal(b.board.closeNotice, null);
    b.tab.board.pageKeys().escape(b.h.cx);
    await b.poll();
    assert.ok(!b.board.current, "it opens once");
  }
});

test("only the newest Board request opens once tickets can be read", async () => {
  const b = await unreadableBoard();
  b.ask("T-1");
  b.ask("T-2");
  await b.repair();
  assert.equal(b.board.current.id, "T-2");
  const decisions = await unreadableBoard();
  decisions.ask("T-1");
  decisions.view.live.page = "decisions";
  await decisions.repair();
  assert.ok(!decisions.board.current);
  assert.equal(decisions.tab.page, "decisions");
  assert.equal(decisions.board.closeNotice, null);
});

test("New ticket opens over a page without tickets, tells what it created and keeps an unfinished one", async () => {
  const h = host();
  h.git = () => noGit;
  h.exec = (_, args) => args[1] === "board" ? { code: 0, stdout: JSON.stringify({ tickets: [] }) } : args[1] === "add" ? { code: 0, stdout: JSON.stringify({ id: "T-9" }) } : undefined;
  const open = async () => {
    const view = h.init({ ...space, part: "new-ticket", overlay: "o" });
    await h.drain();
    h.tick(0);
    view.render(h.cx);
    return view;
  };
  const first = await open();
  first.sub.directorInputs.get("ticket-new-title").set_value("Half written");
  await first.close(h.cx);
  const again = await open();
  assert.ok(h.labels.some(label => label.includes("Not created yet: Half written")));
  h.clicks["ticket-new-continue"]({}, h.cx);
  again.render(h.cx);
  assert.ok(!h.closed);
  h.clicks["ticket-new-create"]({}, h.cx);
  await h.drain();
  assert.equal(again.sub.draft, null);
  assert.ok(h.notices.some(({ title }) => title === "T-9 created"));
  assert.ok(h.closed);
  await again.close(h.cx);
});

test("a waiting Board request ends when the user leaves the Board or changes project", async () => {
  {
    const ask = b => b.ask("T-1");
    const left = await unreadableBoard();
    ask(left);
    left.show(false);
    assert.equal(left.board.closeNotice, null);
    left.show(true);
    await left.repair();
    assert.ok(!left.board.current && !left.board.draft);

    const minimized = await unreadableBoard();
    ask(minimized);
    minimized.h.visible = false;
    minimized.tab.syncBoard(minimized.h.cx);
    minimized.h.visible = true;
    await minimized.repair();
    assert.ok(minimized.board.current || minimized.board.draft, "a hidden window is not another tab");

    const moved = await unreadableBoard();
    ask(moved);
    moved.view.live.folder = "/another-project";
    await moved.poll();
    moved.view.live.folder = "/project";
    await moved.repair();
    await moved.poll();
    assert.ok(!moved.tab.board.current && !moved.tab.board.draft);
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
  assert.equal(h.tips["director-decisions"], "Decisions · Cannot read tickets");
  // Files and Board publish their own error.
  view.reviewState().files = { tickets: { error: "Invalid tickets.json", items: [] } };
  assert.equal(nav(), 2);
  // The mark goes away with the next good read. The highlight shows only when something waits.
  view.reviewState().files = { tickets: { open: [], items: [{ decisions: [{ id: "D-1", status: "decided_by_lead" }] }] } };
  assert.equal(nav(), 0);
  const ink = () => h.controls["mods/director/brand/choice.svg"].text_color;
  assert.equal(h.tips["director-decisions"], "Decisions · Nothing needs you");
  assert.equal(ink(), ui.secondary);
  view.reviewState().files = { tickets: { open: [], items: [{ decisions: [{ id: "D-1", status: "open" }] }] } };
  assert.equal(nav(), 0);
  assert.equal(h.tips["director-decisions"], "Decisions · 1 decision needs you");
  assert.equal(ink(), ui.action);
});

test("Workflows has one title in a tab too narrow for the sidebar, with the button of the pages", async () => {
  const n = await navHost({ page: "workflows" });
  n.tab.workflows.status = { state: "none", docker: true };
  const titles = width => { n.controls["director-page"].on_size_change({ width }, n.cx); n.frame(); return n.labels.filter(label => label === "Workflows").length; };
  assert.equal(titles(1300), 2, "in the sidebar and on the page");
  assert.ok(!n.controls["director-pages"]);
  assert.equal(titles(560), 1);
  assert.ok(n.clicks["director-pages"]);
});

test("the Board and its ticket have one header in a tab too narrow for the sidebar, with the button of the pages", async () => {
  const n = await navHost({ page: "board" });
  const headers = () => { n.frame(); return n.labels.filter(label => label === "Board").length; };
  n.controls["director-page"].on_size_change({ width: 560 }, n.cx);
  assert.equal(headers(), 1);
  assert.ok(n.clicks["director-pages"] && n.clicks["tickets-new"]);
  n.tab.board.openTicket("T-1", n.cx);
  assert.equal(headers(), 1, "the way back");
  assert.ok(n.clicks["director-pages"] && n.clicks["view-back"]);
});

test("the bar uses the pane width at host zoom: words, then icons, then one button", async () => {
  const h = host(), { view } = await h.main();
  h.zoom = 0.5;
  view.reviewState().decisions = 2;
  const draw = width => {
    if (width) h.controls["director-bar"].on_size_change({ width }, h.cx);
    for (const id of Object.keys(h.controls)) delete h.controls[id];
    return [...drawBar(h, view, null, palette("light"))];
  };
  const pages = ["Overview", "Decisions", "Board", "Chat", "Team", "Workflows"];
  const wide = draw();
  assert.deepEqual(wide.filter(label => pages.includes(label)), pages);
  assert.ok(wide.includes("2") && wide.includes("Ask"));
  const narrow = draw(400);
  assert.deepEqual(narrow.filter(label => pages.includes(label)), []);
  assert.ok(narrow.includes("project") && narrow.includes("2"), "the counts stay");
  assert.equal(h.tips["director-decisions"], "Decisions · 2 decisions need you");
  assert.equal(h.tips["director-autonomy"], "Autonomy · Ask · How much the lead does alone");
  assert.match(h.tips["director-away"], /I'm away/);
  assert.match(h.tips["director-new-ticket"], /^New ticket \(C\)$/);
  draw(320);
  assert.ok(!h.controls["director-decisions"]);
  assert.equal(h.tips["director-pages"], "Pages · Something waits for you");
  view.directorMenu.open = "director-pages";
  const items = [...drawBar(h, view, null)];
  assert.deepEqual(items.filter(label => pages.includes(label)), pages);
  assert.ok(items.includes("Search") && items.includes("Autonomy") && items.includes("Exit Director"));
  view.directorMenu.open = null;
  await view.close(h.cx);
  assert.equal(view.directorFocus.size, 0);
});

test("the bar is one row, and the project menu holds the version, Settings, Restart, Swap, Layout and Exit", async () => {
  const h = host();
  h.files["/app/mods/director/lead/LEAD.md"] = "playbook";
  h.files["/app/data/director/install.json"] = JSON.stringify({ version: "1.2.3", commit: "abcdef0123", dirty: true });
  const { view } = await h.main();
  view.reviewState().count = 12;
  const render = () => [...drawBar(h, view)];
  const bar = ["project", "Overview", "Decisions", "Board", "12", "Chat", "Team", "Workflows", "Ask"];
  assert.deepEqual(render(), bar);
  assert.equal(h.controls["director-bar"].h, 44);
  assert.equal(h.tips["director-board"], "Board · 12 open tickets");
  for (const id of ["overview", "board", "chat", "autonomy", "project"]) assert.equal(h.controls["director-" + id].h, 28);
  assert.equal(h.controls["director-overview"].bg, "filled");
  assert.equal(h.controls["director-board"].bg, undefined);
  view.directorMenu.open = "director-project";
  const labels = render(), words = ["Search", "project", "None", "v1.2.3 · abcdef0*", "Settings", "Changelog", "Check for updates",
    "Restart lead", "Swap lead and devs", "Reset the layout", "Exit Director"];
  assert.deepEqual(labels.slice(labels.indexOf("Search")).filter(label => words.includes(label)), words);
  assert.ok(!labels.includes("New ticket"), "its button is in the bar");
  view.directorMenu.open = null;
  assert.match(h.tooltips.join(), /v1.2.3 · abcdef0\*/);
  const copied = [];
  h.cx.write_to_clipboard = text => copied.push(text);
  h.command(view, "version");
  h.command(view, "folder");
  assert.deepEqual(copied, ["1.2.3 abcdef0123", "/project"]);
  let repaired;
  view.ensure = force => { repaired = force; };
  h.command(view, "layout");
  assert.equal(repaired, true);
  h.command(view, "settings");
  assert.equal(h.overlay.props.part, "settings");
  assert.equal(h.tips["director-files"], "Hide the side panel");
  h.clicks["director-files"]({}, h.cx);
  render();
  assert.equal(h.tips["director-files"], "Show the side panel");
});

test("the bar draws when it has nothing to say, and when it says it without an icon", async () => {
  const h = host();
  h.files["/app/mods/director/lead/LEAD.md"] = "playbook";
  const { view } = await h.main();
  assert.deepEqual(drawBar(h, view, null), ["project", "Overview", "Decisions", "Board", "Chat", "Team", "Workflows", "Ask"]);
  assert.equal(h.controls["director-notice"], undefined, "nothing to say");
  h.updatesStore.checking = true;
  assert.ok(drawBar(h, view, null).includes("Checking for updates…"));
  h.updatesStore.checking = false;
});

test("the bar says one thing at a time, the most urgent first, and opens the others", async () => {
  const h = await updateHost(), { view } = h, ids = () => [...h.noticesOf(view).map(notice => notice.id)];
  h.files["/app/data/director/install.json"] = JSON.stringify({ version: "0.1.3" });
  await view.loadSettings();
  view.notice = null;
  assert.deepEqual(ids(), []);
  await h.poll(4000);
  view.outdated = { target: view.owned.lead, version: "0.1.1", current_version: "0.1.3", notified_at: null };
  assert.deepEqual(ids(), ["outdated", "update"]);
  view.notice = "Restart queued. Waiting for the lead to be idle.";
  view.settingsError = "Lead paused. Cannot read state.json";
  assert.deepEqual(ids(), ["issue", "notice", "outdated", "update"]);
  const closed = [...drawBar(h, view, null)];
  assert.ok(closed.includes("Lead paused. Cannot read state.json") && closed.includes("+3") && !closed.includes("Lead outdated"));
  assert.equal(h.tips["director-notice"], "Lead paused. Cannot read state.json, and 3 more");
  const open = [...drawBar(h, view)];
  for (const label of ["Restart queued. Waiting for the lead to be idle.", "Lead outdated", "Tell it to re-read", "Restart lead", "Update to v0.1.5", "Update"])
    assert.ok(open.includes(label), label);
  assert.ok(!h.clicks["director-issue-dismiss"], "an error stays until it is repaired");
  h.click("director-notice-dismiss");
  assert.deepEqual(ids(), ["issue", "outdated", "update"]);
  // Once everything is said, an open popover never keeps the keys.
  Object.assign(view, { settingsError: null, outdated: null });
  h.updatesStore.latest = null;
  view.directorPopover.open = "director-notice";
  view.renderBar(ui, h.cx);
  assert.equal(view.directorPopover.open, null);
});

test("a long notice shrinks beside Start lead and keeps its full tooltip", async () => {
  const h = host();
  h.files["/app/mods/director/lead/LEAD.md"] = "playbook";
  const { view, pane } = await h.main();
  pane.program = shell;
  const notice = view.notice = "Long notice ".repeat(100);
  assert.deepEqual(drawBar(h, view, null).slice(-3), [notice, "Start lead", "Ask"]);
  assert.equal(h.controls["director-notice"].min_w, 28);
  assert.equal(h.controls["director-notice"].max_w, 320);
  assert.equal(h.tips["director-notice"], notice);
  assert.equal(h.controls["director-notice-at"].min_w, 0, "what holds it gives way too, or it covers the pages");
  assert.equal(h.controls["director-start"].flex_none, true);
  assert.equal(h.controls["director-start"].bg, ui.primary);
  drawBar(h, view);
  h.clicks["director-notice-dismiss"]({}, h.cx);
  assert.equal(view.notice, null);
});

test("bar and Settings follow linked VERSION even after an update check", async () => {
  const h = await updateHost();
  const manifest = "/app/data/director/install.json", path = "/my clone/VERSION";
  const info = { mode: "link", source: "/my clone", version: "0.1.1", commit: "abcdef0" };
  h.files[manifest] = JSON.stringify(info);
  h.files[path] = "0.1.3\n";
  await h.view.loadSettings();
  assertRelease(h, "v0.1.3");
  assert.doesNotMatch(h.view.versionInfo().tip, /abcdef0/);
  await h.poll(4000);
  assert.ok(h.render().includes("Update to v0.1.5"));
  const popup = await h.settings();
  h.render(popup);
  h.click("s-section-changelog");
  assert.ok(h.render(popup).includes("New"));
  h.files[path] = "0.1.5\n";
  h.check = { current: "0.1.5", latest: "0.1.5", available: false };
  await h.poll(4000);
  assertRelease(h, "v0.1.5");
  assert.ok(h.render(popup).includes("v0.1.5"));
  await h.poll(4000);
  assert.ok(h.render(popup).includes("Installed"));
  assert.ok(!h.labels.includes("New"));
  h.read = name => { if (name === path) throw Error("unreadable"); };
  await h.view.loadSettings();
  assertRelease(h, "v0.1.1");
  h.read = null;
  h.files[manifest] = JSON.stringify({ ...info, mode: "copy" });
  await h.view.loadSettings();
  assertRelease(h, "v0.1.1");
});

test("Check for updates runs a fresh check and shows Up to date for five seconds", async () => {
  const h = await updateHost();
  h.check = { current: "0.1.3", latest: "0.1.3", checked_at: 1797497030, available: false, error: null };
  await h.poll(4000);
  assertRelease(h, "v0.1.3");
  let finish;
  const exec = h.exec;
  h.exec = (cmd, args) => {
    const result = exec(cmd, args);
    return args[1] === "check" ? new Promise(resolve => { finish = () => resolve(result); }) : result;
  };
  h.command(h.view, "update");
  assertRelease(h, "v0.1.3", "Checking for updates…");
  assert.ok(h.commands(h.view).find(item => item.id === "update").disabled);
  h.view.checkForUpdate(h.cx); // a second one while checking starts nothing
  await Promise.resolve();
  finish();
  await h.drain();
  assert.deepEqual(h.updateArgs, [["check"], ["check", "--max-age", "0"]]);
  assertRelease(h, "v0.1.3", "Director is up to date");
  assert.ok(h.labels.some(label => /^Checked \d\d:\d\d$/.test(label)));
  h.now += 5000;
  h.tick(5000);
  assertRelease(h, "v0.1.3");
  assert.ok(!h.updates.includes("apply"));
});

test("Check for updates reports a failure with its reason, then offers the check again", async () => {
  const h = await updateHost();
  h.check = { current: "0.1.3", latest: null, checked_at: 1797497030, available: false,
    error: "Could not read release tags from origin. Check the remote and connection." };
  await h.poll(4000);
  h.command(h.view, "update");
  await h.drain();
  assertRelease(h, "v0.1.3", "Check failed");
  assert.ok(h.labels.includes(h.check.error));
  h.now += 5000;
  assertRelease(h, "v0.1.3");
  h.checkFailure = "director-update: Not a Git clone: /src";
  h.command(h.view, "update");
  await h.drain();
  assert.ok(h.render().includes("Check failed"));
  assert.ok(h.labels.includes("Not a Git clone: /src"));
});

test("a found release turns Check for updates into Update to vX in the bar and the Changelog", async () => {
  const h = await updateHost();
  h.check = { current: "0.1.3", latest: "0.1.3", checked_at: 1, available: false, error: null };
  await h.poll(4000);
  const popup = await h.settings();
  h.render(popup);
  h.click("s-section-changelog");
  await h.drain();
  assert.ok(h.render(popup).includes("Check for updates"));
  h.check = { current: "0.1.3", latest: "0.1.5", checked_at: 2, available: true, error: null };
  h.click("director-check");
  assert.ok(h.render(popup).includes("Checking…"));
  assert.ok(h.render().includes("Checking for updates…"));
  await h.drain();
  assertRelease(h, "v0.1.3", "Update to v0.1.5");
  assert.ok(h.labels.some(label => /Newest change/.test(label)));
  assert.ok(h.render(popup).includes("Update to v0.1.5"));
  assert.ok(!h.labels.includes("Check for updates"));
  assert.ok(!h.updates.includes("apply"));
});

test("Autonomy saves only this project's level and refreshes open dialogs without a restart", async () => {
  const h = host();
  const project = { lead: { watch: false, extra: 7 }, dev: { engine: "codex", model: "legacy" } };
  const projects = { "/project": project, "/other": { lead: { integration: "push" } } };
  h.files[state] = JSON.stringify({ projects });
  const { view } = await h.main();
  view.restartLead = () => assert.fail("Autonomy restarted the lead");
  h.exec = (_, args) => args[3] === "away"
    ? { code: 0, stdout: JSON.stringify({ ready: [], mandates: [] }) } : undefined;
  const settings = h.init({ ...space, part: "settings", section: "autonomy" });
  const away = h.init({ ...space, part: "away" });
  await h.drain();
  away.awayFields.note.type("Keep this note");
  const levels = { merge: "Local", ask: "Ask", push: "Auto push" }, order = Object.keys(levels);
  for (const value of ["merge", "push", "ask"]) {
    const current = project.lead.integration ?? "ask", labels = [...drawBar(h, view, "director-autonomy")];
    assert.ok(labels.includes("Integration") && Object.values(levels).every(label => labels.includes(label)));
    order.forEach((key, i) => assert.equal(h.controls["autonomy-integration-" + i].aria_selected, key === current));
    const rev = h.shared["director.settings.rev"];
    h.clicks["autonomy-integration-" + order.indexOf(value)]({}, h.cx);
    await h.drain();
    project.lead.integration = value;
    assert.deepEqual(JSON.parse(h.files[state]), { projects });
    assert.notEqual(h.shared["director.settings.rev"], rev);
    assert.equal(h.shared["director.restart"], undefined);
    assert.ok(drawBar(h, view, null).includes(levels[value]), "the bar names the level");
    h.tick(200);
    h.tick(500, 2); // Settings
    h.tick(500, 3); // I'm away
    await h.drain();
    settings.renderSettings(ui);
    assert.equal(h.controls["autonomy-integration-" + Object.keys(levels).indexOf(value)].aria_selected, true);
    h.labels.length = 0;
    away.renderAway(ui);
    assert.ok(h.labels.includes("Integration · " + levels[value]));
    assert.equal(away.awayFields.note.value(), "Keep this note");
  }
});

test("Autonomy on the Board tab reads and saves the lead's settings itself", async () => {
  const n = await navHost(), h = n, { tab } = n;
  h.files[state] = JSON.stringify({ projects: { "/project": { lead: { integration: "merge" } } } });
  h.shared["director.settings.rev"] = 1;
  await n.settle();
  n.frame();
  assert.ok(h.labels.some(label => /^0 devs · Local$/.test(label)), h.labels.join(" "));
  tab.directorPopover.open = "director-autonomy";
  n.frame();
  h.clicks["autonomy-integration-2"]({}, h.cx);
  await h.drain();
  assert.equal(JSON.parse(h.files[state]).projects["/project"].lead.integration, "push");
  n.frame();
  assert.ok(h.labels.some(label => /^0 devs · Auto push$/.test(label)));
  h.conflict = true;
  h.clicks["autonomy-integration-1"]({}, h.cx);
  await h.drain();
  n.frame();
  assert.ok(h.labels.includes("changed"), "a refused write is said, not hidden");
  assert.equal(JSON.parse(h.files[state]).projects["/project"].lead.integration, "push");
});

test("Autonomy shows both groups, strict booleans and legacy defaults", async () => {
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
    const group = h.labels.filter(s => labels.includes(s) || ["On its own", "Sensitive"].includes(s));
    assert.deepEqual(group, ["On its own", ...labels.slice(0, 9), "Sensitive", ...labels.slice(9)]);
    for (const key of Object.keys(decisionLabels)) assert.equal(h.controls["autonomy-" + key].checked, expected.includes(key), key);
    assert.equal(h.labels.includes("Custom"), expected.length > 0);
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

test("Autonomy saves quick switches and presets without touching other project settings", async () => {
  const lead = { integration: "auto", watch: false, decisions: { future: true } };
  const { h, render, projects, toggle, preset } = await decisionsBar(lead);
  assert.ok(["Cautious", "Product", "Free"].every(name => h.labels.includes(name)));
  lead.decisions.closures = true; // An independent edit since the popover opened.
  h.files[state] = JSON.stringify({ projects });
  toggle("conflicts", true);
  toggle("git_history", true);
  await h.drain();
  lead.integration = "push";
  Object.assign(lead.decisions, { product: true, repo_changes: true, conflicts: true, git_history: true });
  assert.deepEqual(JSON.parse(h.files[state]), { projects });
  assert.ok(render().some(label => /^5 of 14 decisions, some of them sensitive, without asking you\.$/.test(label)));
  toggle("product", false);
  await h.drain();
  lead.decisions.product = false;
  assert.deepEqual(JSON.parse(h.files[state]), { projects });
  assert.ok(render().some(label => /^4 of 14 decisions/.test(label)));
  for (const [i, summary] of ["Cautious", "Product", "Free"].entries()) {
    const rev = h.shared["director.settings.rev"];
    preset(summary.toLowerCase());
    await h.drain();
    render();
    assert.equal(h.controls["autonomy-preset-" + i].aria_selected, true);
    for (const key of Object.keys(decisionLabels)) {
      const value = summary === "Free" || (summary === "Product" && key === "product");
      lead.decisions[key] = value;
      assert.equal(h.controls["autonomy-" + key].checked, value);
    }
    assert.deepEqual(JSON.parse(h.files[state]), { projects });
    assert.ok(h.shared["director.settings.rev"] > rev);
    assert.equal(h.shared["director.restart"], undefined);
  }
});

test("a refused Autonomy write leaves the display and revision intact, and the bar says why", async () => {
  const { h, view, render, toggle, projects } = await decisionsBar({});
  h.conflict = true;
  toggle("money", true);
  await h.drain();
  assert.deepEqual(JSON.parse(h.files[state]), { projects });
  render();
  assert.equal(h.controls["autonomy-preset-0"].aria_selected, true);
  assert.ok(h.noticesOf(view).some(notice => notice.label === "changed"));
  assert.equal(h.shared["director.settings.rev"], undefined);
});

test("Swap asks once more, then uses the active agent's settings and keeps the other agents and extensions", async () => {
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
  const swap = h.commands(view).find(item => item.id === "swap");
  assert.ok(!swap.run, "the first step only opens the second one");
  assert.deepEqual(Array.from(swap.items, item => [item.label, item.hint]), [["Swap and restart the lead", "Codex leads"]]);
  h.command(view, "swap");
  await h.drain();
  assert.equal(restarts, 1);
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

// Settings → Keyboard is a written table: a new shortcut that is not in it, or an old one that is gone, fails here.
test("the keyboard page lists every key the pages listen to, and no other", async () => {
  const n = await navHost(), { tab } = n;
  const listed = new Map(n.shortcuts.map(([title, keys]) => [title, keys.flatMap(([chord, , other]) => other ? [chord, other] : [chord])]));
  const source = name => readFileSync(new URL(`../mods/director/${name}.js`, import.meta.url), "utf8");
  const workflows = tab.workflows.constructor.prototype.pageKeys, decision = { ...n.decision, options: [1, 2, 3, 4, 5, 6, 7, 8, 9].map(label => ({ label })) };
  tab.board.current = { id: "T-1" };
  const ticket = Object.keys(tab.board.pageKeys());
  tab.board.current = null;
  const quoted = text => [...text.matchAll(/(?:key|letter) === "(\w+)"/g)].map(match => match[1]);
  const list = /\n  key\(e, cx\) \{[^]*?\n  \}\n/.exec(source("rows"))[0], drawing = /\n  key\(e, cx\) \{[^]*?\n  \}\n/.exec(source("canvas"))[0];
  // What each page listens to, and the parts of the table where it may be.
  const heard = [
    [Object.keys(n.globalKeys(tab)), ["Everywhere"]],
    [[...new Set([...quoted(list), "j", "k"])], ["Lists", "Board and List", "Everywhere"]],
    [Object.keys(tab.board.pageKeys()), ["Board and List", "Lists", "Ticket", "Everywhere"]],
    [ticket, ["Ticket", "Everywhere"]],
    [Object.keys(tab.decisions.constructor.prototype.pageKeys.call({ decision, board: {} })), ["Decisions", "Lists", "Everywhere"]],
    [Object.keys(tab.team.pageKeys()), ["Lists", "Everywhere"]],
    [[{ open: {} }, { examples: true }, { ready: true, rows: {} }].flatMap(state => Object.keys(workflows.call(state))), ["Workflows", "Everywhere"]],
    [[...quoted(drawing), ...[.../const run = \{[^]*?\n    \}/.exec(drawing)[0].matchAll(/"?([a-z]+|[+\-01])"?: (?:\(\) =>|id &&|o\.sel &&)/g)].map(match => match[1])], ["Workflow drawing", "Everywhere"]],
    [[.../const KEYS = \{[^]*?\};/.exec(source("editor"))[0].matchAll(/"?((?:cmd-|shift-)?\w+)"?: "/g)].map(match => match[1].replace("cmd-", "mod-")).filter(chord => !chord.startsWith("ctrl-")), ["Editor"]],
  ];
  const same = { "mod-y": "mod-shift-z" }, held = chord => chord.replace(/^(shift|mod)-(?=.)/, "");
  const range = chord => /^[2-9]$/.test(chord); // "Choose an option, up to 9"
  for (const [chords, parts] of heard) {
    const known = parts.flatMap(part => { assert.ok(listed.has(part), part); return listed.get(part); });
    for (const chord of chords) assert.ok(range(chord) || known.includes(same[chord] ?? chord) || known.some(item => held(item) === chord), `${chord} is missing in ${parts[0]}`);
  }
  const all = new Set(heard.flatMap(([chords]) => chords));
  for (const [title, chords] of listed) for (const chord of chords)
    assert.ok(all.has(chord) || all.has(held(chord)), `${title}: ${chord} does nothing`);
});
