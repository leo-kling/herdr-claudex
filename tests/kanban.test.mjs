// The side panel, the ticket form and the Decisions page, with a fake Herdr host. The Board and the List: board.test.mjs.
import test from "node:test";
import { boardPages, devEngine, devTerminalName, motionMs, validDevSlug } from "../mods/director/director.js";
import assert from "node:assert/strict";
import { boardFile, descendants, earlier, eventsFile, host, ids, load, privateDir, ticket, tickets, today } from "./ticket-host.js";

const { saveArgs, sortTickets, listTickets, formatMinutes, overEstimate, ticketProgress,
  commentRequired, commentError } = load("tickets", `({ saveArgs, sortTickets, listTickets,
    formatMinutes, overEstimate, ticketProgress, commentRequired, commentError })`, { boardPages });
test("durations hide zero spent, shorten whole hours, pad remaining minutes and flag only time over a known estimate", () => {
  assert.deepEqual([undefined, null, 0, 1, 59, 60, 65, 125].map(formatMinutes),
    ["", "", "", "1m", "59m", "1h", "1h 05m", "2h 05m"]);
  for (const [estimate_min, spent_min] of [[undefined, 14], [null, 14], [20, null], [20, 19], [20, 20]])
    assert.equal(overEstimate({ estimate_min, spent_min }), false);
  assert.equal(overEstimate({ estimate_min: 20, spent_min: 21 }), true);
});

const devReport = { assignee: "dev", dev: "fix", progress_by: "dev", progress_dev: "fix", progress_round: 1 };

test("only doing and blocked show numeric progress from the current dev and round, including zero", () => {
  for (const status of ["doing", "blocked"]) {
    for (const progress of [0, 40, 100]) assert.equal(ticketProgress({ ...devReport, status, progress }), progress);
    for (const progress of ["40", undefined, null]) assert.equal(ticketProgress({ ...devReport, status, progress }), null);
  }
  for (const status of ["backlog", "todo", "review", "done", "canceled"])
    assert.equal(ticketProgress({ ...devReport, status, progress: 40 }), null);
  for (const change of [{ dev: "other" }, { dev: null }, { assignee: "lead" }, { progress_by: undefined },
    { progress_dev: undefined }, { progress_round: undefined }, { dev_round: 2 }])
    assert.equal(ticketProgress({ ...devReport, status: "doing", progress: 100, ...change }), null);
  assert.equal(ticketProgress({ ...devReport, status: "doing", progress: 35, dev_round: 2, progress_round: 2 }), 35);
});

test("only moving into blocked or canceled requires a fresh comment", () => {
  for (const target of ["blocked", "canceled"]) {
    assert.ok(commentRequired("doing", target));
    assert.ok(commentError("  \n ", "doing", target));
    assert.equal(commentError(" reason ", "doing", target), null);
    assert.equal(commentRequired(target, target), false);
    assert.equal(commentRequired(target, "todo"), false);
  }
  assert.ok(commentRequired("blocked", "canceled"));
  assert.equal(commentError("  " + "😀".repeat(4000)), null);
  assert.ok(commentError("a".repeat(4001)));
});

test("List keeps pending cancellations until delivery, excluding unqueued events", () => {
  const items = sortTickets([ticket(1, "blocked"), ticket(2, "canceled"), ticket(3, "done"),
    ticket(4, "canceled", { notify_lead: "cancel", notify_queued: true }),
    ticket(5, "canceled", { notify_lead: "cancel", notify_queued: false })]);
  assert.deepEqual(ids(listTickets(items, false)), ["T-1", "T-4"]);
  assert.deepEqual(ids(listTickets(items, true)), ["T-1", "T-5", "T-4", "T-3", "T-2"]);
});

test("NOW first, then status group, priority and the order of the file, without changing input", () => {
  const input = [...tickets, ticket(5, "done", { priority: "now" }),
    ticket(6, "review"), ticket(7, "doing"), ticket(8, "blocked", { created_at: earlier }), ticket(9, "blocked"), ticket(13, "todo", { priority: "high" })];
  const sorted = sortTickets(Object.freeze(input));
  assert.deepEqual(ids(sorted), ["T-12", "T-3", "T-5", "T-8", "T-9", "T-6", "T-7",
    "T-13", "T-2", "T-10", "T-11", "T-1", "T-4"]);
});

test("Files always shows the list and replaces it with the open ticket even with a saved Board selection", async () => {
  const h = host();
  h.storage.set("director.tickets.view./repo", JSON.stringify({ board: true, columns: [], onlyNow: true }));
  for (const layout of [undefined, "panel"]) {
    await h.open(layout);
    assert.deepEqual(h.labels.slice(0, 3), ["6 open", "+ New", "Show done"]);
    assert.ok(!h.labels.includes("List") && !h.labels.includes("Board"));
    assert.ok(!h.elements.has("director-tickets-filters") && !h.elements.has("director-tickets-viewport"));
    assert.deepEqual(h.scroll, [["director-tickets-list", "overflow_y_scrollbar"]]);
    assert.ok(!h.labels.includes("T-4"));
    await h.click("T-1-edit");
    assert.ok(h.elements.has("ticket-composer") && h.labels.includes("Task 1"));
    assert.ok(!h.elements.has("tickets-page") && !h.elements.has("director-tickets-list"));
    await h.key("escape");
  }
  await h.click("done");
  assert.ok(h.labels.includes("T-4"));
  assert.ok(!("board" in JSON.parse(h.storage.get(h.part.viewKey))));
});

test("the panel uses the pane icons for roles and a dot for You", async () => {
  const h = host();
  h.items = [ticket(1, "doing"), ticket(2, "todo", { assignee: "dev" }), ticket(3, "todo", { assignee: "user" }),
    ticket(4, "review", { activity: { by: "lead", phase: "reviewing", at: today } })];
  await h.open("panel");
  const item = n => "T-" + n + "-edit";
  const check = (id, icon) => {
    const nodes = descendants(h.elements.get("director-tickets-" + id));
    assert.deepEqual(nodes.map(n => n.icon).filter(Boolean), icon ? [`mods/director/brand/${icon}.svg`] : [], id);
    assert.equal(nodes.some(n => n.bg === "green"), !icon, id);
  };
  check(item(1), "lead");
  check(item(2), "team");
  check(item(3), null);
  check(item(4), "lead"); // The activity pill shares the adjacent owner's icon.
});

test("an unnumbered dev uses the engine badge when known and the team icon otherwise", async () => {
  const h = host();
  h.items = [ticket(1, "doing", devReport)];
  await h.open("panel");
  assert.ok(h.icons.includes("mods/director/brand/slashes.svg"));
  Object.assign(h.live.get("fix"), { engine: null, state: "working" });
  h.draw();
  assert.ok(h.icons.includes("mods/director/brand/team.svg"));
  assert.ok(!h.icons.includes("mods/director/brand/grid.svg"));
  assert.ok(h.pulses.includes(1200));
});

test("the panel and the open ticket prefer the live dev number and keep the ticket number after exit", async () => {
  const h = host();
  h.items = [ticket(1, "doing", { ...devReport, dev_number: 2, progress: 40, progress_at: today })];
  const terminal = h.live.get("fix");
  Object.assign(terminal, { number: "7", task: "Fix login" });
  await h.open("panel");
  assert.ok(h.labels.includes("Dev 07"));
  assert.ok(!h.labels.includes("Dev 02") && !h.labels.includes("fix") && !h.labels.includes("Fix login"));
  assert.ok(h.tips.includes("Owner: Dev\nNow: unknown\nLast dev: Dev #7 · fix · idle\nFix login\nEngine: Codex"));
  assert.ok(h.tips.includes("Reported by Dev #7 5 min ago"));
  await h.click("T-1-edit");
  assert.equal(h.labels.filter(s => s === "Dev 07").length, 1);
  assert.equal(h.icons.filter(path => path.endsWith("/slashes.svg")).length, 1);
  assert.equal(h.tips.filter(s => s === "Owner: Dev\nNow: unknown\nLast dev: Dev #7 · fix · idle\nFix login\nEngine: Codex").length, 1);
  terminal.number = "0";
  await h.render();
  assert.equal(h.labels.filter(s => s === "Dev 02").length, 1);
  assert.equal(h.icons.filter(path => path.endsWith("/slashes.svg")).length, 1);
  h.live.clear();
  await h.render();
  assert.ok(h.tips.includes("Owner: Dev\nNow: unknown\nlast: Dev #2 · fix · stopped"));
  assert.ok(h.has("Dev 02", "stopped"));
  await h.key("escape");
  assert.ok(h.labels.includes("Last Dev #2"));
  assert.ok(h.tips.includes("Reported by Dev #2 5 min ago"));
});

test("Dev numbers preserve other owners and legacy tickets fall back to their slug", async () => {
  const h = host();
  h.items = [
    ticket(1, "review", { assignee: "user", dev: "fix", dev_number: 4 }),
    ticket(2, "review", { assignee: "dev", dev: "old", dev_number: -1 }),
    ticket(3, "done", { assignee: "dev", dev: "archive", dev_number: 9 }),
  ];
  await h.open();
  assert.ok(h.tips.includes("Owner: You\nNow: unknown\nLast dev: Dev #4 · fix · idle\nEngine: Codex"));
  assert.ok(h.tips.includes("Owner: Dev\nNow: unknown\nLast dev: Dev · old · stopped"));
  assert.ok(!h.labels.some(s => s.startsWith("Dev #")));
  await h.click("done");
  assert.ok(h.labels.includes("Last Dev #9"));
  assert.ok(h.tips.includes("Owner: Dev\nNow: unknown\nlast: Dev #9 · archive · stopped"));
});

test("the time of the last good read is written like the other dates", async () => {
  const h = host();
  h.now = new Date(2026, 11, 4, 9, 5, 7).getTime();
  await h.open("board");
  h.items = null;
  h.part.refresh(h.cx);
  await h.render();
  assert.match(h.part.error, /^Cannot read tickets\.json: .* · Last sync Dec 4, 09:05$/);
});

const thread = [
  { by: "lead", at: earlier, text: "Check the build" },
  { by: "dev", at: today, text: "Missing key\nSee logs" },
];

const worker = { name: "dr-fix", state: "live", status: "working", address: "t2",
  labels: { "director.role": "dev", "director.project": "/repo", "director.task": "Fix login",
    "director.slug": "fix", "director.instance": "first" } };

test("add without a status leaves the default to the CLI", () => {
  const args = saveArgs("/repo", null, { title: "Ship", assignee: "dev" }, "/queue");
  assert.ok(!args.some(arg => arg.startsWith("--status")));
});

const decision = { id: "D-1", question: "Which format?", kind: "user_choice", status: "open", revision: 3,
  options: [{ label: "CSV", cost: "Plain text" }, { label: "XLSX", cost: "Two days" }],
  recommended: "CSV", why: "Already supported", linked_tickets: ["T-4"], wait: true };

test("a card says what it waits for and its ticket leads to the page of the decision", async () => {
  const h = host(), shown = [];
  h.items = [ticket(4, "todo", { decisions: [decision], waiting_on: ["D-1"] })];
  await h.open("board");
  assert.ok(h.labels.includes("Needs your answer"));
  h.part.owner = { ...h.part.owner, showDecision: id => shown.push(id) };
  h.part.openTicket("T-4", h.cx);
  await h.render();
  await h.tap("ticket-decision");
  assert.deepEqual(shown, ["D-1"]);
});

test("Board names pending wake-ups and shows the age of the last delivery", () => {
  const watchLabel = load("tickets", "watchLabel");
  assert.equal(watchLabel({ enabled: true, pending: 1 }), "1 pending event");
  assert.equal(watchLabel({ enabled: false, pending: 0 }), "Wake off · 0 pending events");
  assert.equal(watchLabel({ enabled: true, pending: 2, last_woken: Date.now() / 1000 - 125 }),
    "2 pending events · lead woken 2 min ago");
});

const leadChoice = (n, extra = {}) => ({ ...decision, id: "D-" + n, question: "Choice " + n, status: "decided_by_lead",
  answer: "CSV", answered_at: today, wait: false, ...extra });

test("the side panel's Decisions entry is plain until a question waits and opens the page", async () => {
  const h = host(), opened = [];
  const entry = () => h.elements.get("director-tickets-decisions-open");
  h.items = [ticket(4, "doing", { decisions: [leadChoice(2)] })];
  await h.open("panel");
  assert.equal(entry(), undefined);
  h.part.owner = { openBoard: page => opened.push(page) };
  h.draw();
  assert.equal(entry().tooltip, "Decisions · Nothing needs you");
  assert.ok(!entry().bg && !entry().children.some(child => child.bg === entry().color));
  h.items = [ticket(4, "doing", { decisions: [leadChoice(2), decision] })];
  h.part.refresh(h.cx);
  await h.render();
  assert.equal(entry().tooltip, "1 decision needs you");
  assert.equal(entry().accessibility_label, "Decisions · 1 decision needs you");
  assert.ok(entry().bg && entry().children.some(child => child.bg === entry().color)); // a dot, never colour alone
  await h.click("decisions-open");
  assert.deepEqual(opened, ["decisions"]);
});

test("Pause snapshots a verified full slug and launch, then rechecks both at the same address", async () => {
  const { devTerminal, interruptPaused, TicketsPart } = load("tickets", "({ devTerminal, interruptPaused, TicketsPart })", { devEngine, devTerminalName, validDevSlug });
  const expected = devTerminal("fix", "/repo", [worker], "first");
  const calls = [];
  const pause = async (term, dev = "fix") => interruptPaused(expected, dev, ["/repo"], {
    list: () => [term], run: async (...args) => { calls.push(args); return { code: 0 }; },
  });
  assert.equal(devTerminal("dr-fix", "/repo", [worker]), null);
  assert.equal(devTerminal("fix", "/repo", [worker], "other"), null);
  assert.equal(devTerminal("fix", "/repo", [worker, { ...worker, address: "t3" }]), null);
  for (const labels of [{ "director.slug": "dr-fix" }, { "director.slug": "" }, { "director.project": "" },
    { "director.project": "/other" }, { "director.task": "" }, { "director.role": "lead" },
    { "director.instance": "second" }, { "director.instance": undefined }]) {
    const changed = { ...worker, labels: { ...worker.labels, ...labels } };
    assert.equal(await pause(changed), "unverified");
  }
  assert.equal(await pause(worker, "dr-fix"), "unverified");
  assert.equal(await pause({ ...worker, status: "idle" }), "not-working");
  assert.equal(await pause({ ...worker, address: "t3" }), "not-running");
  for (const invalid of ["-test", "test-", "x".repeat(30)]) {
    const term = { ...worker, name: "dr-" + invalid, labels: { ...worker.labels, "director.slug": invalid } };
    assert.equal(devTerminal(invalid, "/repo", [term]), null);
  }
  const slug = "x".repeat(29);
  const term = { ...worker, name: "dr-" + slug, labels: { ...worker.labels, "director.slug": slug } };
  const live = TicketsPart.liveDevs("/repo", [term]);
  assert.equal(devTerminal(slug, "/repo", [term]).address, "t2");
  assert.equal(TicketsPart.matchDev({ dev: slug + "a" }, live), null);
  assert.equal(TicketsPart.matchDev({ dev: slug, dev_instance: "second" }, live), null);
  const alias = { ...worker, labels: { ...worker.labels, "director.slug": "dr-fix" } };
  assert.equal(devTerminal("dr-fix", "/repo", [alias]), null);
  const prefixed = { ...alias, name: "dr-dr-fix" };
  assert.equal(devTerminal("dr-fix", "/repo", [prefixed]).address, "t2");
  assert.equal(calls.length, 0);
  assert.equal(await pause(worker), "interrupted");
  assert.deepEqual(calls, [["hc", ["interrupt", "t2"]]]);
});

test("the lead chip expires at 30 minutes even without a ticket write, including on the open ticket", async () => {
  const h = host();
  h.now = Date.parse(today) + 1800000 - 1;
  const activity = { by: "lead", phase: "reviewing", at: today };
  h.items = [ticket(1, "review", { assignee: "dev", dev: "gone", dev_number: 3, activity })];
  await h.open("panel");
  assert.ok(h.styles.some(([s, color]) => s === "Lead · reviewing" && color === "purple"));
  assert.ok(h.icons.includes("mods/director/brand/lead.svg"));
  assert.ok(h.styles.some(([s, color]) => s === "Last Dev #3" && color === "dim") && !h.pulses.length);
  assert.ok(h.tips.includes("Owner: Dev\nNow: Lead · reviewing\nlast: Dev #3 · gone · stopped"));
  await h.click("T-1-edit");
  assert.ok(h.labels.includes("Lead · reviewing"));
  let redraws = 0;
  h.now++;
  h.part.poll({ notify() { redraws++; } });
  assert.equal(redraws, 1);
  h.draw();
  assert.ok(h.has("Lead · reviewing?"));
  assert.ok(h.tips.some(s => s.includes("Now: unknown") && s.includes("set 30 min ago")));
  assert.equal(h.part.nextDevDeadline, h.now + 60000);
});

test("startup uses the latest dev assignment, survives comments and ends on the first observed exit", async () => {
  const h = host();
  const recent = new Date(h.now - 20000).toISOString();
  const item = ticket(1, "doing", { dev: "other", assignee: "dev", created_at: earlier, updated_at: recent,
    history: [{ field: "dev", to: "other", at: earlier }] });
  h.items = [item];
  await h.open("panel");
  assert.ok(h.labels.includes("dev stopped"));
  item.dev = "next";
  item.history.push({ field: "dev", to: "next", at: recent });
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(h.labels.includes("dev starting"));
  assert.equal(h.part.nextDevDeadline, Date.parse(recent) + 120000);
  const reads = h.reads.length;
  item.comments = [{ by: "lead", text: "checking", at: new Date(h.now).toISOString() }];
  item.updated_at = item.comments[0].at;
  h.part.refresh(h.cx);
  await h.render();
  assert.equal(h.reads.length, reads);
  assert.equal(h.part.nextDevDeadline, Date.parse(recent) + 120000);
  h.live.set("next", { state: null, instance: "one" });
  h.draw();
  assert.ok(!h.labels.includes("dev starting"));
  h.live.clear();
  h.draw();
  assert.ok(h.labels.includes("dev stopped"));
  assert.ok(!h.pulses.length);
  item.dev_instance = "two";
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(h.labels.includes("dev starting"));
});

test("CI distinguishes a target from a checked SHA and explains review only while in review", async () => {
  const h = host();
  const ci = { revision: "1234567" + "a".repeat(33), started_at: today, state: "pending" };
  h.items = [ticket(1, "review", { ci })];
  await h.open("panel");
  assert.ok(h.tips.some(t => t.includes("Target 1234567 · not checked yet · added 5 min ago") && t.includes("Waiting for GitHub checks")));
  ci.checked_at = earlier;
  for (const [state, reason] of [["pending", "Waiting for GitHub checks"], ["failed", "failing checks"],
    ["passed", "close the ticket"], ["not_followed", "verify CI manually"]]) {
    ci.state = state;
    h.part.refresh(h.cx);
    await h.render();
    assert.ok(h.tips.some(t => t.includes("Checked 1234567 · 1 d ago") && t.includes("In review") && t.includes(reason)));
  }
  h.items[0].status = "done";
  await h.open("panel");
  await h.click("done");
  assert.ok(h.tips.some(t => t.includes("Checked 1234567 · 1 d ago") && !t.includes("In review")));
});

test("the Board uses the comment from the latest block, even after a later note", async () => {
  const h = host();
  const blocked = ticket(1, "blocked", { comments: [
    { at: earlier, text: "Waiting for a quote", by: "lead" },
    { at: today, text: "Reminder", by: "lead" },
  ], history: [{ field: "status", from: "doing", to: "blocked", at: earlier }] });
  h.items = [blocked];
  await h.open("board");
  for (let i = 0; i < 2; i++) { h.part.poll(h.cx); await h.render(); }
  assert.equal(h.reads.length, 1);
  assert.ok(h.styles.some(([label, color]) => label === "Waiting for a quote" && color === "warning"));
});

test("a failed read of the block reason is retried after a pause and List shows the same reason", async () => {
  const h = host();
  const blocked = ticket(1, "blocked", { comments: [
    { at: earlier, text: "Waiting for a quote", by: "lead" }, { at: today, text: "Reminder", by: "lead" },
  ], history: [{ field: "status", from: "doing", to: "blocked", at: earlier }] });
  h.items = [blocked];
  await h.open("board");
  const read = h.part.readTicket;
  let failed = 0;
  h.part.readTicket = async () => { failed++; throw new Error("timed out"); };
  for (let i = 0; i < 4; i++) { h.part.poll(h.cx); await h.render(); }
  assert.equal(failed, 1);
  h.part.readTicket = read;
  h.now += 10000;
  for (let i = 0; i < 2; i++) { h.part.poll(h.cx); await h.render(); }
  assert.equal(h.reads.length, 1);
  assert.ok(h.labels.includes("Waiting for a quote") && !h.labels.includes("Reminder"));
  h.part.setView({ boardView: "list" }, h.cx);
  await h.render();
  assert.ok(h.labels.includes("Waiting for a quote") && !h.labels.includes("Reminder"));
});

test("a failed read keeps the last tickets under the error and disables edits until it recovers", async () => {
  const h = host(), items = [ticket(1, "backlog"), ticket(2, "todo")], edits = ["T-1-edit", "new"];
  h.items = items;
  await h.open("panel");
  const before = h.rows();
  for (const id of edits) assert.ok(h.clicks.has("director-tickets-" + id), id);
  h.items = null;
  h.part.refresh(h.cx);
  await h.render();
  assert.deepEqual(h.rows(), before);
  assert.ok(h.labels.some(s => s.startsWith("Cannot read tickets.json:")));
  for (const id of edits) assert.ok(!h.clicks.has("director-tickets-" + id), id);
  h.part.newTicket(h.cx);
  assert.equal(h.part.form ?? null, null);
  h.items = items;
  h.part.refresh(h.cx);
  await h.render();
  assert.ok(!h.labels.some(s => s.startsWith("Cannot read")));
  for (const id of edits) assert.ok(h.clicks.has("director-tickets-" + id), id);
});

test("save errors and close notices can be dismissed", async () => {
  const h = host();
  h.items = [ticket(1, "backlog")];
  await h.open("panel");
  h.part.saveError = "Disk full";
  h.part.closeNotice = "T-9 closed";
  h.draw();
  assert.ok(h.labels.includes("Disk full") && h.labels.includes("T-9 closed"));
  await h.click("dismiss-error");
  assert.ok(!h.labels.includes("Disk full") && h.labels.includes("T-9 closed"));
  await h.click("dismiss-notice");
  assert.ok(!h.labels.includes("T-9 closed"));
});


// The Board on real files: the CLI output comes from h.items, the change signals from h.files.
async function idleBoard(items = [ticket(1, "todo")]) {
  const h = host();
  h.items = items;
  h.watch = { enabled: true, pending: 0, last_woken: null };
  h.files = { [boardFile]: JSON.stringify({ tickets: items }), [`${privateDir}/ticket-queue.json`]: "{}",
    [`${privateDir}/state.json`]: "{}", [eventsFile]: "{}" };
  h.boardReads = () => h.commands.filter(c => c[2] === "board").length;
  // Reads started during the given time, polled every 500 ms like the real views.
  h.during = async ms => {
    const before = h.boardReads();
    for (let t = 0; t < ms; t += 500) { h.now += 500; h.part.poll(h.cx); await h.render(); }
    return h.boardReads() - before;
  };
  await h.open("board");
  await h.during(2000);
  return h;
}

test("an idle Board leaves the CLI alone for 30 seconds, then reads everything again", async () => {
  const h = await idleBoard();
  assert.equal(await h.during(28000), 0);
  assert.equal(await h.during(4000), 1);
  assert.equal(await h.during(60000), 2);
});

test("a change in any file behind the Board shows at the next poll", async () => {
  for (const file of [boardFile, `${privateDir}/ticket-queue.json`, `${privateDir}/state.json`, eventsFile]) {
    const h = await idleBoard();
    h.files[file] = h.files[file].replace("{", "{ ");
    h.items = [ticket(1, "todo", { title: "Renamed" })];
    assert.equal(await h.during(2000), 1, file);
    assert.ok(h.labels.includes("Renamed"));
    assert.equal(await h.during(10000), 0);
    delete h.files[file];
    assert.ok(await h.during(2000) >= 1, file);
  }
});

test("a write is followed by a full read even when the files look unchanged", async () => {
  const h = await idleBoard([ticket(1, "backlog")]);
  h.beforeSet = () => { h.items = [ticket(1, "todo")]; };
  const before = h.boardReads();
  h.part.targetIds = () => ["T-1"];
  await h.menu("tickets-set-status", "To do");
  assert.equal(h.boardReads(), before + 1);
  assert.equal(h.part.byId.get("T-1").status, "todo");
});

test("a file that cannot be read whole sends every poll back to the CLI", async () => {
  for (const file of [boardFile, `${privateDir}/ticket-queue.json`, `${privateDir}/state.json`, eventsFile])
    for (const bad of [new Error("denied"), '{"tickets": [{"id": "T-1", "ti']) {
      const h = await idleBoard();
      h.files[file] = bad;
      assert.equal(await h.during(10000), 5, `${file} ${bad}`);
      assert.ok(!h.part.error);
    }
  const h = await idleBoard();
  delete h.files[boardFile];
  assert.equal(await h.during(10000), 5);
});

test("a project without a ticket file stays quiet until the file appears", async () => {
  const h = await idleBoard([]);
  delete h.files[boardFile];
  await h.during(2000);
  assert.equal(await h.during(28000), 0);
  h.items = [ticket(1, "todo", { title: "First ticket" })];
  h.files[boardFile] = JSON.stringify({ tickets: h.items });
  assert.equal(await h.during(2000), 1);
  assert.ok(h.labels.includes("First ticket"));
  // The file can also appear between the look at the files and the command.
  const late = await idleBoard([]);
  delete late.files[boardFile];
  late.items = [ticket(1, "todo")];
  await late.during(2000);
  late.files[boardFile] = JSON.stringify({ tickets: late.items });
  assert.equal(await late.during(2000), 1);
});

test("time in doing is read again as each minute completes, and only while it runs", async () => {
  const start = new Date(Date.parse(today) + 300000 - 95000).toISOString();
  const history = [{ field: "status", from: "todo", to: "doing", at: start }];
  // 97 s in doing after the opening polls: minute 2 completes 23 s later.
  const h = await idleBoard([ticket(1, "doing", { created_at: earlier, history })]);
  assert.equal(await h.during(22000), 0);
  assert.equal(await h.during(2500), 1);
  const paused = [...history, { field: "paused", at: new Date(Date.parse(start) + 40000).toISOString() },
    { field: "resumed", at: new Date(Date.parse(start) + 80000).toISOString() }];
  // 40 s before the pause and 17 s after it: minute 1 completes 3 s later.
  const resumed = await idleBoard([ticket(1, "doing", { created_at: earlier, history: paused })]);
  assert.equal(await resumed.during(4000), 1);
  const held = await idleBoard([ticket(1, "doing", { created_at: earlier, history, paused_at: today })]);
  assert.equal(await held.during(27000), 0);
});

test("a deferred decision opens at local midnight without waiting for the next full read", async () => {
  const h = host();
  const midnight = new Date(h.now);
  midnight.setHours(24, 0, 0, 0);
  const idle = await idleBoard([ticket(4, "review", { decisions: [{ ...decision, status: "deferred", defer_until: "2099-01-01" }] })]);
  idle.now = midnight.getTime() - 10000;
  await idle.during(2000);
  assert.equal(await idle.during(7000), 0);
  assert.equal(await idle.during(3000), 1);
});

test("views of one project share a read, and a write outdates the one in flight", async () => {
  const h = await idleBoard(), other = h.newPart();
  h.now += 40000;
  const before = h.boardReads();
  h.part.poll(h.cx);
  other.poll(h.cx);
  await h.render();
  assert.equal(h.boardReads(), before + 1);
  assert.equal(other.text, h.part.text);
  h.now += 40000;
  other.poll(h.cx);
  h.part.openTicket("T-1", h.cx);
  h.field("ticket-comment").set_value("Hi");
  h.part.pageKeys()["mod-enter"](h.cx);
  await h.render();
  assert.equal(h.boardReads(), before + 3);
});
