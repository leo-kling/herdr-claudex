// Exercise Dev Team and Files together without a Herdr window or access to the user's project.
import { palette } from "../mods/director/director.js";
import test from "node:test";
import { directorHost } from "./director-host.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as terms from "../mods/director/terms.js";
import * as git from "../mods/director/gitstat.js";

function load(name, result, imports) {
  const source = readFileSync(new URL("../mods/director/" + name + ".js", import.meta.url), "utf8")
    .replace(/^import .*$/gm, "").replace(/^export (default )?/gm, "");
  return Function(...Object.keys(imports), source + "\nreturn " + result)(...Object.values(imports));
}

const ticket = { id: "T-1", title: "Add overview", dev: "readme-overview", assignee: "dev",
  status: "review", created_at: "2026-01-01T00:00:00Z" };
const branch = "director/" + ticket.dev, path = "/repo/linked checkout";
const main = "worktree /repo\nbranch refs/heads/main\n\n";
const linked = "worktree " + path + "\nbranch refs/heads/" + branch + "\n";

function host() {
  const labels = [], clicks = new Map(), storage = new Map(), tasks = [], timers = [], shared = new Map();
  const tips = [], fills = [], images = [];
  function element(path) {
    if (typeof path === "string" && path.endsWith(".svg")) images.push(path);
    let id, width;
    const el = new Proxy({}, { get: (_, method) => (...args) => {
      if (method === "id") id = args[0];
      if (method === "tooltip") tips.push(args[0]);
      if (method === "w") width = args[0];
      if (method === "bg" && String(width).endsWith("%")) fills.push(width);
      if (method === "when" && args[0]) args[1](el);
      if (method === "child" && typeof args[0] === "string") labels.push(args[0]);
      if (method === "on_click") clicks.set(id, args[0]);
      return el;
    } });
    return el;
  }
  const cx = {
    focus_handle: () => ({ release() {} }), spawn(fn) { tasks.push(fn(cx)); }, notify() {}, stop_propagation() {},
    timer: { every(ms, fn) { timers.push({ ms, fn }); } },
  };
  const h = {
    terms: [], tickets: [{ ...ticket }], git: main + linked, commands: [], storage, shared, tips, fills, labels, images,
    async drain() { while (tasks.length) await tasks.shift(); },
    async tick(ms) {
      for (const timer of timers) if (timer.ms === ms) timer.fn(cx);
      await h.drain();
    },
    render() {
      labels.length = tips.length = fills.length = 0;
      clicks.clear();
      h.feed.renderHead(palette("dark"));
      return labels.slice();
    },
    click(id = "director-review-T-1") { assert.ok(clicks.has(id), id); clicks.get(id)({}, cx); },
    async openFiles() {
      const files = new FilesPart(newView());
      files.watch = () => {};
      files.measure = async root => ({ root });
      files.init(cx);
      await h.drain();
      return files;
    },
  };
  const imports = {
    ...directorHost(element, undefined, undefined, { readTextFile: async path => h.teams?.[path] ?? null }),
    openOverlay: overlay => { h.overlay = overlay; },
    readTextFile: async path => h.files?.[path] ?? null,
    Textarea: { new: element }, Popup: { new: element }, ScrollHandle: { new: element },
    ...terms, openEditor: (path, ctx) => { h.editor = { path, ctx }; },
    View: class {}, image: element, svg: element, div: element, h_flex: element, v_flex: element,
    props: () => h.dialogProps || ({ space: "s", folder: "/repo/sub", part: "head", slot: "feed" }),
    spaces: () => [{ id: "s", active: true, tabs: [{ id: "tab", active: true }] }],
    panes: () => [{ mod: "director", tab: "tab", pane: "bar" }], terminals: () => h.terms,
    window: () => ({ visible: true }), checking: () => false, appHome: () => "/app",
    shared: key => shared.get(key), setShared: (key, value) => shared.set(key, value),
    localStorage: { getItem: key => storage.get(key), setItem: (key, val) => storage.set(key, val) },
    async exec(cmd, args) {
      h.commands.push([cmd, ...args]);
      if (args[0]?.endsWith("/director-dev")) return h.notesCommand?.(args) ?? { code: 0, stdout: "/private" };
      if (args[1] === "report") return { code: 0, stdout: JSON.stringify({
        root: "/repo", report: "/repo/.director/runs/readme-overview/audit.md", token: "token"
      }) };
      if (cmd === "env") return { code: 0, stdout: h.git };
      if (args[1] === "board" && !h.error) return { code: 0, stdout: JSON.stringify({ tickets: h.tickets }) };
      return { code: 1, stderr: "unreadable" };
    },
  };
  const tickets = load("tickets", "({ TicketsPart, ticketCommand, readBoard })", imports);
  const FilesPart = load("files", "FilesPart", { ...imports, ...tickets, ...git });
  const { Director, live, devCounts, ticketMessage } = load("main", "({ Director, live, devCounts, ticketMessage })",
    { ...imports, ...tickets, READ: git.READ, parseWorktrees: git.parseWorktrees, FilesPart });
  const newView = () => Object.assign(new Director(), { spaceId: "s", project: "/repo", settingsError: true });
  h.teamPath = imports.teamPath;
  h.ticketMessage = ticketMessage;
  h.cx = cx;
  h.dialog = (input) => {
    const view = newView();
    view.noteInput = input;
    view.notes = h.notes;
    view.renderInbox({});
    return view;
  };
  h.pollInboxes = () => h.main.pollInboxes(cx);
  h.main = newView();
  h.main.live = {};
  live.set("s", h.main.live);
  h.feed = newView();
  h.feed.loadSettings = async () => {};
  h.feed.init({}, cx);
  h.counts = () => devCounts(h.feed.devs(h.terms)).tip;
  return h;
}

test("a live card takes precedence until exit, then only live teammates count", async () => {
  const h = host();
  const dev = liveDev(ticket.dev);
  h.terms.push(dev, { ...dev, address: "t2", status: "blocked", labels: { ...dev.labels, "director.slug": "other" } });
  await h.tick(2000);
  assert.ok(!h.render().includes("In review"));
  h.click("director-dev-t1");
  assert.equal(h.shared.get("director.pick").terminal, "t1");
  dev.state = "exited";
  const labels = h.render();
  for (const text of [ticket.id, ticket.title, branch, "In review", "1 · 1 waiting", "Needs lead"])
    assert.ok(labels.includes(text), text);
  assert.ok(!labels.includes(ticket.dev));
  assert.equal(h.counts(), "1 dev · 0 working · 1 waiting");
  h.terms = [];
  assert.ok(!h.render().includes("No dev running."));
  assert.equal(h.counts(), "0 devs · 0 working · 0 waiting");
});

test("dev numbers lead live, opened and review cards without changing counts or branch selection", async () => {
  const h = host(), dev = liveDev(ticket.dev);
  dev.labels["director.task"] = "Update README";
  dev.labels["director.number"] = "2";
  h.terms = [dev];
  h.tickets = [{ ...ticket, dev_number: 7 }];
  await h.tick(2000);
  assert.ok(h.render().includes("Dev 02"));
  assert.ok(h.labels.includes("1 · 1 working"));
  assert.ok(h.tips.some(tip => tip.startsWith("Dev #2 · Update README")));
  h.feed.shownDev = () => dev.address;
  assert.ok(h.render().includes("Dev 02"));
  assert.ok(h.labels.includes("← Devs"));
  h.feed.shownDev = () => null;
  delete dev.labels["director.number"];
  assert.ok(h.render().includes("Dev 07"));
  dev.state = "exited";
  assert.ok(h.render().includes("Last Dev 07"));
  assert.ok(h.tips.includes("last: Dev #7 · readme-overview"));
  assert.ok(h.labels.includes(ticket.title));
  assert.ok(h.labels.includes("0"));
  h.click();
  assert.equal(h.main.live.review.branch, branch);

  h.tickets[0].dev_number = -1;
  await h.tick(2000);
  assert.ok(h.render().includes(ticket.id));
  dev.state = "live";
  dev.labels["director.number"] = "2x";
  assert.ok(h.render().includes(ticket.title));
});

test("the Board pill shares the Devs and Files polls and counts only open tickets", async () => {
  const h = host();
  const count = () => {
    h.main.boardButton(palette("dark"));
    return h.labels.at(-1);
  };
  h.tickets = ["todo", "backlog", "done", "canceled"].map((status, i) =>
    ({ ...ticket, id: "T-" + (i + 1), status, notify_lead: "comment" }));
  await h.tick(2000);
  assert.equal(count(), "2");
  assert.equal(h.commands.length, 1);
  h.tickets = [];
  await h.tick(2000);
  assert.equal(count(), "0");
  h.error = true;
  await h.tick(2000);
  assert.equal(count(), "!");
  h.error = false;
  h.tickets = [ticket];
  const files = await h.openFiles();
  assert.equal(count(), "1");
  h.commands.length = 0;
  files.tickets.open = [];
  assert.equal(count(), "0");
  await h.tick(2000);
  assert.deepEqual(h.commands, []);
});

test("hidden Files opens on the Git path, even if Tickets was saved and the feed is rebuilt", async () => {
  const h = host();
  h.main.setFilesWanted(false);
  h.storage.set("director.files.tab.s", "tickets");
  await h.tick(2000);
  assert.ok(h.render().includes("In review"));
  assert.deepEqual(h.commands[0].slice(2), ["board", "--root", "/repo/sub", "--done", "0"]);
  h.click();
  assert.equal(h.main.chosen([]), undefined);
  assert.ok(h.main.filesWanted());
  assert.equal(h.shared.has("director.pick"), false);
  await h.feed.close();
  const files = await h.openFiles();
  assert.equal(files.sel, path);
  assert.equal(files.showTickets, false);
  assert.equal(h.storage.get(files.tabKey), "files");
  assert.equal(JSON.parse(h.storage.get("director.files.view"))["/repo/sub"].sel, path);
});

test("open Files supplies the board without duplicate reads and switches from Tickets just once", async () => {
  const h = host(), files = await h.openFiles();
  assert.equal(files.sel, "/repo");
  h.commands.length = 0;
  await h.tick(2000);
  assert.deepEqual(h.commands, []);
  assert.ok(h.render().includes("In review"));
  files.showTickets = true;
  h.click();
  await h.tick(500);
  assert.equal(files.sel, path);
  assert.equal(files.showTickets, false);
  files.sel = "/repo";
  await h.tick(500);
  assert.equal(files.sel, "/repo");
  files.tickets.open = [];
  await h.tick(2000);
  assert.ok(h.render().includes("No dev running."));
});

test("a click in the Files view checks the branch again and never selects a reused path", async () => {
  const h = host(), files = await h.openFiles();
  await h.tick(2000);
  h.render();
  h.git = main + linked.replace(branch, "unrelated");
  h.click();
  await h.tick(500);
  assert.equal(files.sel, "/repo");
  await h.tick(2000);
  assert.ok(h.render().includes("No dev running."));
  await files.close();
  h.git = main + linked;
  await h.tick(2000);
  assert.ok(h.render().includes("In review"));
});

test("only review tickets with a checked-out dev branch survive refresh", async () => {
  const h = host();
  h.tickets.push({ ...ticket, id: "T-2", dev: null }, { ...ticket, id: "T-3", dev: "missing" });
  await h.tick(2000);
  assert.equal(h.render().filter(x => x === "In review").length, 1);
  for (const git of [main, main + linked + "prunable missing\n", main + linked.replace(branch, ticket.dev), linked]) {
    h.git = git;
    await h.tick(2000);
    assert.ok(h.render().includes("No dev running."));
  }
  h.git = main + linked;
  for (const status of ["todo", "done"]) {
    h.tickets = [{ ...ticket, status }];
    await h.tick(2000);
    assert.ok(h.render().includes("No dev running."));
  }
  h.tickets = [ticket];
  await h.tick(2000);
  assert.ok(h.render().includes("In review"));
  h.error = true;
  await h.tick(2000);
  assert.ok(h.render().includes("No dev running."));
});

function liveDev(slug, project = "/repo") {
  return { address: "t1", state: "live", status: "working", name: "dr-short",
    labels: { "director.role": "dev", "director.project": project, "director.task": "Test task", "director.slug": slug } };
}

test("the Devs board poll shows the latest report for a live project slug, including blocked work", async () => {
  const h = host();
  h.terms = [liveDev(ticket.dev), { ...liveDev("elsewhere", "/other"), address: "t2" }];
  const at = new Date(Date.now() - 5 * 60000).toISOString();
  const report = { ...ticket, status: "blocked", progress: 40, progress_at: at };
  h.tickets = [report, { ...report, id: "T-2", dev: "elsewhere", progress: 98 },
    { ...report, id: "T-3", dev: "short", progress: 50 },
    { ...report, id: "T-4", status: "doing", progress: 10, progress_at: new Date(Date.now() - 600000).toISOString() }];
  await h.tick(2000);
  assert.deepEqual(h.commands.map(args => args[2]), ["board"]);
  const labels = h.render();
  // Stopped assignments retain their reports below the live card, never on a reused terminal.
  assert.deepEqual(labels.slice(0, labels.indexOf("Stopped")).filter(x => x.endsWith("%")), ["40%"]);
  assert.ok(labels.includes("T-1") && !labels.includes("T-4"));
  assert.deepEqual(h.fills, ["40%", "98%", "50%"]);
  assert.ok(h.tips.includes("Reported 5 min ago"));
  h.click("director-dev-t1");
  assert.equal(h.shared.get("director.pick").terminal, "t1");

  // Switching projects replaces the space's board before the new project's first poll.
  h.main.live.folder = h.feed.project = "/other";
  h.main.live.review = {};
  h.terms = [liveDev(ticket.dev, "/other")];
  assert.ok(!h.render().includes("40%"));
});

test("progress uses the open Files cache, supports zero and clears stale or ineligible reports", async () => {
  const h = host();
  h.terms = [liveDev(ticket.dev)];
  h.tickets = [{ ...ticket, status: "doing", progress: 0 }];
  const files = await h.openFiles();
  h.commands.length = 0;
  await h.tick(2000);
  assert.ok(h.render().includes("0%"));
  assert.deepEqual(h.fills, ["0%"]);
  assert.ok(!h.tips.some(x => x.startsWith("Reported")));
  const active = files.tickets.open[0];
  // The ticket view supplies blocked tickets in the same open list as doing.
  active.status = "blocked";
  active.progress = 1;
  active.progress_at = new Date().toISOString();
  await h.tick(2000);
  assert.ok(h.render().includes("1%"));
  assert.deepEqual(h.fills, ["1%"]);
  assert.ok(h.tips.includes("Reported <1 min ago"));
  active.progress = 100;
  await h.tick(2000);
  assert.ok(h.render().includes("100%"));
  assert.deepEqual(h.fills, ["100%"]);
  files.tickets.open = [{ ...active, status: "review" }];
  assert.ok(!h.render().includes("In review"));
  h.terms[0].status = "idle";
  await h.tick(2000);
  assert.ok(h.render().includes("In review") && h.labels.includes("100%"));
  for (const change of [{ progress: null }, { progress: "40" }, { progress: -1 }, { progress: 101 },
    { status: "todo" }, { status: "canceled" }, { status: "done" }]) {
    files.tickets.open = [{ ...active, ...change }];
    await h.tick(2000);
    assert.ok(!h.render().some(x => x.endsWith("%")));
    assert.deepEqual(h.fills, []);
  }
  files.tickets.open = [active];
  files.tickets.error = "read failed";
  await h.tick(2000);
  assert.ok(!h.render().includes("100%"));
  assert.deepEqual(h.commands, []);
});

test("the Decisions tab is highlighted for open questions, even on closed tickets, and opens the page", async () => {
  const h = host();
  h.tickets = [{ ...ticket, status: "done", decisions: [
    { id: "D-1", status: "open", linked_tickets: [ticket.id] },
    { id: "D-2", status: "deferred", linked_tickets: [ticket.id] },
  ] }];
  await h.tick(2000);
  const tab = () => { h.main.decisionButton(palette("dark")); return [h.labels.at(-1), h.tips.at(-1)]; };
  assert.deepEqual(tab(), ["Decisions", "1 decision needs you"]);
  h.main.openBoard = page => { h.page = page; };
  h.click("director-decisions");
  assert.equal(h.page, "decisions");
  h.tickets[0].decisions[0].status = "answered";
  await h.tick(2000);
  assert.deepEqual(tab(), ["Decisions", "Decisions · Nothing needs you"]);
  h.tickets[0].decisions[1].status = "open";
  const files = await h.openFiles();
  assert.equal(files.tickets.pendingDecision(ticket).id, "D-2");
  assert.deepEqual(tab(), ["Decisions", "1 decision needs you"]);
});

test("report actions survive live devs, absent branches and hidden Files without showing a diff", async () => {
  const h = host();
  h.tickets = [{ ...ticket, kind: "investigation" }];
  h.git = main;
  h.terms = [liveDev(ticket.dev)];
  await h.tick(2000);
  assert.deepEqual(h.commands.map(args => args[2]), ["board"]);
  assert.ok(h.render().includes("Open report") && h.labels.includes("Implement"));
  assert.ok(!h.labels.includes(branch));
  h.click("director-tickets-T-1-report");
  await h.drain();
  assert.equal(h.editor.path, "/repo/.director/runs/readme-overview/audit.md");
  assert.equal(h.editor.ctx.root, "/repo");
  h.terms = [];
  h.git = main + linked;
  await h.openFiles();
  await h.tick(2000);
  assert.equal(h.render().filter(x => x === "In review").length, 1);
  assert.ok(!h.labels.includes(branch));
  h.click("director-tickets-T-1-implement");
  await h.drain();
  assert.ok(h.render().includes("Confirm"));
  assert.ok(!h.commands.some(args => args[2] === "implement"));
  const message = h.ticketMessage({ kind: "implement", id: ticket.id, title: "Trace\nissue" });
  assert.match(message, /user approved implementation of T-1/);
  assert.ok(message.includes("--if-clean") && !message.includes("\n"));
});

test("the inbox count opens a private list, separate from the terminal click, and edits stay bound", async () => {
  const h = host();
  h.terms = [liveDev(ticket.dev)];
  h.notes = ["done", "cancelled", "read", "pending", "pending"].map((state, index) =>
    ({ id: index + 1, state, text: "instruction " + index, at: Date.now() }));
  h.main.live.inboxes = { root: "/repo", notes: new Map([[ticket.dev, h.notes]]) };
  assert.ok(h.render().includes("2 notes pending / 1 read"));
  h.click("director-notes-t1");
  assert.equal(h.shared.get("director.pick"), undefined);
  assert.equal(h.overlay.props.slug, ticket.dev);
  assert.equal(h.overlay.props.folder, "/repo");
  h.dialogProps = h.overlay.props;
  h.main.live.folder = "/another-project";
  let value = "--a note\nwith two lines";
  const dialog = h.dialog({ value: () => value, set_value: v => { value = v; } });
  assert.ok(h.labels.includes("instruction 4"));
  assert.equal(h.commands.length, 0);
  h.click("director-note-add");
  h.click("director-note-add");
  await h.drain();
  assert.equal(value, "");
  h.click("director-note-cancel-4");
  await h.drain();
  h.click("director-note-read-5");
  await h.drain();
  h.click("director-note-done-3");
  await h.drain();
  const changes = h.commands.filter(args => !args.includes("--path"));
  assert.deepEqual(changes.map(args => args.slice(2)), [
    ["note", "--root", "/repo", "--data", "/app/data/director", ticket.dev, "--", "--a note\nwith two lines"],
    ["note", "--root", "/repo", "--data", "/app/data/director", ticket.dev, "--cancel", "4"],
    ["inbox", "--root", "/repo", "--data", "/app/data/director", ticket.dev, "--read", "5"],
    ["inbox", "--root", "/repo", "--data", "/app/data/director", ticket.dev, "--done", "3"],
  ]);
  h.notesCommand = () => ({ code: 1, stderr: "write failed" });
  value = "keep this";
  h.click("director-note-add");
  await h.drain();
  assert.equal(value, "keep this");
  assert.equal(dialog.noteError, "write failed");
});

test("inbox poll requires continuous idle on one local launch and turn, independently of lead wakes", async t => {
  const h = host();
  let time = 10000;
  t.mock.method(Date, "now", () => time);
  Object.assign(h.main, { ready: true, settingsError: false, mine: () => true, roles: () => ({ lead: { watch: false } }) });
  const dev = { ...liveDev("one"), name: "dr-one", created_ms: 10, turn: 1, foreground: { pid: 80 } };
  Object.assign(dev.labels, { "director.instance": "launch", "director.task": "One" });
  h.terms = [dev];
  h.files = { "/private/one.json": JSON.stringify({ root: "/repo", version: 1, slug: "one",
    notes: [{ id: 1, state: "pending", at: 20, text: "do not paste" }] }) };
  const poll = async n => {
    for (let i = 0; i < n; i++) { h.pollInboxes(); await h.drain(); time += 500; }
  };
  const sends = () => h.commands.filter(cmd => cmd.includes("--deliver"));
  await poll(5);
  dev.status = "idle";
  await poll(2);
  dev.status = "blocked";
  await poll(1);
  dev.status = "idle";
  await poll(2);
  dev.turn++;
  await poll(2);
  dev.labels["director.instance"] = "replacement";
  await poll(2);
  dev.machine = "remote";
  await poll(4);
  delete dev.machine;
  dev.status = "idle";
  assert.equal(sends().length, 0);
  await poll(6);
  assert.equal(sends().length, 1);
  assert.deepEqual(JSON.parse(sends()[0].at(-1)), { address: "t1", instance: "replacement",
    created_ms: 10, turn: 2, pid: 80 });
  assert.ok(!JSON.stringify(sends()).includes("do not paste"));
  assert.equal(h.commands.filter(cmd => cmd.includes("--path")).length, 1);
});

test("an unread chat mention wakes an idle dev like a note, once and without its text", async t => {
  const h = host();
  let time = 10000;
  t.mock.method(Date, "now", () => time);
  Object.assign(h.main, { ready: true, settingsError: false, mine: () => true, roles: () => ({ lead: { watch: false } }) });
  const dev = { ...liveDev("one"), name: "dr-one", status: "idle", created_ms: 10, turn: 1, foreground: { pid: 80 } };
  Object.assign(dev.labels, { "director.instance": "launch", "director.task": "One" });
  h.terms = [dev];
  const wake = { to: "dev:one", chat: "C-1", n: 2, at: 20 };
  const sends = () => h.commands.filter(cmd => cmd.includes("--deliver")).length;
  const path = h.teamPath("/repo").replace("/team/", "/chat/").replace(".json", "/wake.json");
  const poll = async (wakes, root = "/repo") => {
    h.commands.length = 0;
    h.files = { [path]: JSON.stringify({ version: 1, root, wakes }) };
    for (let i = 0; i < 8; i++) { h.pollInboxes(); await h.drain(); time += 500; }
    return sends();
  };
  assert.ok(await poll([wake]) > 0);
  assert.equal(await poll([{ ...wake, reminded: true }]), 0);
  assert.equal(await poll([{ ...wake, attempts: 3 }]), 0);
  assert.equal(await poll([{ ...wake, at: 5 }]), 0); // before this launch
  assert.equal(await poll([{ ...wake, to: "dev:two" }, { ...wake, to: "lead" }]), 0);
  assert.equal(await poll([wake], "/other"), 0);
});

test("CI stays visible on review cards after worktree cleanup and links directly to the check", async () => {
  const h = host(), link = "https://github.com/acme/shop/actions/runs/7";
  h.git = main;
  h.tickets[0].dev_number = 2;
  h.tickets[0].ci = { state: "failed", revision: "a".repeat(40), failures: [{ name: "Unit tests", link }] };
  await h.tick(2000);
  assert.ok(h.render().includes("CI failed"));
  assert.ok(h.tips.some(tip => tip.includes("Target aaaaaaa") && tip.includes("In review")));
  assert.ok(h.tips.includes("last: Dev #2 · readme-overview"));
  h.click("director-tickets-T-1-ci-dev");
  await h.drain();
  assert.equal(h.commands.at(-1).at(-1), link);
  h.tickets[0].ci = { state: "not_followed", revision: "b".repeat(40) };
  await h.tick(2000);
  assert.ok(h.render().includes("CI not followed"));
  assert.ok(!h.tips.some(tip => tip.includes(link)));
});

test("choices of the lead never highlight the Decisions tab", async () => {
  const h = host();
  const choice = { status: "decided_by_lead" };
  h.tickets = [{ ...ticket, status: "done", decisions: [choice, { status: "reverted" }] }];
  await h.tick(2000);
  h.main.decisionButton(palette("dark"));
  assert.deepEqual([h.labels.at(-1), h.tips.at(-1)], ["Decisions", "Decisions · Nothing needs you"]);
  choice.acknowledged_at = "2026-12-20T13:00:00Z";
  await h.tick(2000);
  h.main.decisionButton(palette("dark"));
  assert.deepEqual([h.labels.at(-1), h.tips.at(-1)], ["Decisions", "Decisions · Nothing needs you"]);
});

test("Board, List and Files share the verified live number and task and reject a reused instance", async () => {
  const h = host(), dev = liveDev(ticket.dev);
  Object.assign(dev.labels, { "director.number": "7", "director.task": "Fix login", "director.instance": "first" });
  h.terms = [dev];
  h.tickets = [{ ...ticket, dev_number: 2, dev_instance: "first" }];
  const files = await h.openFiles();
  files.showTickets = true;
  const board = h.main.board = h.main.createBoard("/repo");
  h.main.part = "board";
  h.main.boardNeedsProject = () => false;
  board.poll(h.cx);
  await h.drain();
  const render = () => {
    h.labels.length = h.tips.length = 0;
    for (const boardView of ["board", "list"]) {
      board.view.boardView = boardView;
      h.images.length = 0;
      h.main.renderBoard(palette("dark"));
      assert.equal(h.images.filter(path => path === "mods/director/brand/Director.svg").length, 1);
    }
    assert.equal(h.labels.filter(label => label === "Director Board").length, 2);
    files.render();
  };
  render();
  assert.equal(h.labels.filter(s => s === "Dev 07").length, 3);
  assert.equal(h.tips.filter(tip => tip.includes("Dev #7 · readme-overview · working\nFix login")).length, 3);
  const sig = files.devSig();
  dev.labels["director.instance"] = "replacement";
  assert.notEqual(files.devSig(), sig);
  render();
  assert.equal(h.labels.filter(s => s === "Last Dev #2").length, 3);
  assert.ok(!h.labels.includes("Dev 07") && !h.tips.some(t => t.includes("Fix login")));
  await h.tick(2000);
  assert.ok(h.render().includes("In review"));
});

test("the team separates ticket waits, queued requests, startup and stopped work from live counts", async () => {
  const h = host();
  h.tickets = [
    { ...ticket, dev: null, status: "todo", notify_queued: true, notify_lead: "new" },
    { ...ticket, id: "T-2", dev: "start", status: "doing", created_at: new Date().toISOString() },
    { ...ticket, id: "T-3", dev: "gone", status: "doing", progress: 35, dev_number: 4 },
    { ...ticket, id: "T-4", status: "blocked", waiting_on: ["T-5"] },
  ];
  await h.tick(2000);
  for (const label of ["Queued", "Starting", "Stopped", "Last Dev 04", "35%", "Waiting external"])
    assert.ok(h.render().includes(label), label);
  assert.ok(h.tips.includes("Waiting for T-5"));
  assert.equal(h.counts(), "0 devs · 0 working · 0 waiting");
  h.terms = [liveDev("start"), { ...liveDev(ticket.dev), address: "t2", status: "blocked" }];
  await h.tick(2000);
  assert.ok(!h.render().includes("Starting") && h.labels.includes("Waiting external"));
  h.terms = [];
  await h.tick(2000);
  assert.equal(h.render().filter(x => x === "Stopped").length, 2);
  h.tickets = [];
  await h.tick(2000);
  assert.ok(h.render().some(text => text.includes("first goal")));
});

test("disconnection is scoped to the local launch and never offers to attach a stale terminal", async () => {
  const h = host(), lost = liveDev(ticket.dev);
  lost.state = "disconnected";
  lost.labels["director.instance"] = "old";
  h.terms = [lost];
  h.tickets = [{ ...ticket, dev_instance: "old", status: "doing" }];
  await h.tick(2000);
  assert.ok(h.render().includes("Disconnected"));
  assert.equal(h.counts(), "0 devs · 0 working · 0 waiting");
  assert.ok(!h.labels.some(label => label.includes("terminal")));
  lost.labels["director.instance"] = "another";
  assert.ok(h.render().includes("Stopped"));
  lost.labels["director.instance"] = "old";
  lost.machine = "remote";
  assert.ok(h.render().includes("Stopped"));
});

test("a dev running as a teammate shows their name and picture on its card", async () => {
  const h = host(), dev = liveDev(ticket.dev);
  dev.labels["director.number"] = "2";
  dev.labels["director.member"] = "mia";
  h.terms = [dev];
  h.teams = { [h.teamPath("/repo")]: JSON.stringify({ members: [{ id: "mia", name: "Mia", role: "Frontend",
    avatar: { kind: "preset", id: "owl", color: "#5B8DEF" } }] }) };
  await h.tick(2000);
  h.images.length = 0;
  assert.ok(h.render().includes("Mia · Dev 02"), h.labels.join("|"));
  assert.ok(h.images.some(path => path.endsWith("avatars/owl.svg")));
  delete dev.labels["director.member"];
  h.images.length = 0;
  assert.ok(h.render().includes("Dev 02"));
  assert.ok(!h.images.some(path => path.includes("avatars/")));
});
