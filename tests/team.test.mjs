// The Team page against a fake director-team that follows CONTRACT.md, "Team".
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { palette } from "../mods/director/director.js";
import { directorHost } from "./director-host.js";

// An element records its calls: node.calls.id holds the arguments of .id(...), node.kids the drawn children.
function element(...args) {
  const node = { calls: {}, kids: args.filter(arg => arg?.kids) }; // a Popup draws its trigger
  const proxy = new Proxy(node, { get(_, key) {
    if (key in node || typeof key === "symbol" || key === "then") return node[key];
    return (...values) => {
      if (key === "child") node.kids.push(values[0]);
      else if (key === "children") node.kids.push(...values[0]);
      else if (key === "when") { if (values[0]) values[1](proxy); }
      else if (key === "content") node.kids.push(values[0]);
      else node.calls[key] = values;
      return proxy;
    };
  } });
  return proxy;
}
const walk = node => node?.kids ? [node, ...node.kids.flatMap(walk)] : [node];
const texts = node => walk(node).filter(item => typeof item === "string" || typeof item === "number").map(String);
const byId = (node, id) => walk(node).find(item => item?.calls?.id?.[0] === id);

class State {
  constructor({ value }) { this.text = value; this.on_ = {}; }
  static new(options) { return new State(options); }
  value() { return this.text; }
  set_value(text) { this.text = text; }
  type(text) { this.text = text; this.on_.change?.(null, cx); }
  on(name, run) { this.on_[name] = run; }
  focus() { State.focused = this; }
  blur() {}
  release() { this.released = true; }
}
const handle = () => ({ focus() { this.focused = true; }, is_focused() { return this.focused; }, release() {}, on_focus() {}, on_blur() {} });
let jobs = [];
const cx = { notify() {}, focus_handle: handle, timer: { after() {} }, stop_propagation() {}, sleep: async () => {},
  spawn(run) { jobs.push(Promise.resolve().then(() => run(cx))); } };
const settle = async () => { while (jobs.length) { const now = jobs; jobs = []; await Promise.all(now); } };

function host(members = [], extra = {}) {
  const h = { file: { version: 1, root: "/work/acme-shop", revision: 1, lead: { name: "", avatar: null }, members, retired: [], ...extra },
    calls: [], files: {}, teams: [], sources: {}, fail: () => null };
  const out = (stdout, code = 0) => ({ code, stdout: code ? "" : JSON.stringify(stdout), stderr: code ? `director-team: ${stdout}\n` : "" });
  const values = args => Object.fromEntries(args.filter(a => a.startsWith("--") && a.includes("="))
    .map(a => [a.slice(2, a.indexOf("=")), a.slice(a.indexOf("=") + 1)]));
  h.exec = async (command, argv) => {
    if (command === "python3") return out(h.pictureError ? { error: h.pictureError } : { path: argv.at(-1) + "/x1.png" });
    assert.equal(command, "env");
    const at = argv.indexOf("--root"), root = argv[at + 1], [verb, ...args] = argv.slice(at + 2);
    h.calls.push([verb, ...args]);
    const failure = h.fail(verb, args);
    if (failure) return out(failure[0], failure[1]);
    const { file } = h;
    if (verb === "list") return out(root === file.root ? file : h.sources[root]);
    if (verb === "teams") return out(h.teams);
    const expected = args.includes("--if-revision") ? Number(args[args.indexOf("--if-revision") + 1]) : null;
    if (expected != null && expected !== file.revision) return out(`The team changed (now revision ${file.revision}). Read it again before saving.`, 4);
    file.revision++;
    const { avatar, ...fields } = values(args);
    if (verb === "add") {
      const name = args.at(-1);
      assert.equal(args.at(-2), "--");
      file.members = [...file.members, member(name.toLowerCase().replace(/ /g, "-"), { name, ...fields })];
    }
    if (fields.agents) fields.agents = JSON.parse(fields.agents);
    if (verb === "assign") file.assign = args[0];
    if (verb === "set") file.members = file.members.map(m => m.id === args[0] ? { ...m, ...fields } : m);
    if (verb === "lead") file.lead = { ...file.lead, ...fields };
    if (verb === "rm") file.members = file.members.filter(m => m.id !== args[0]);
    return out({ revision: file.revision, skipped: h.skipped || [] });
  };
  Object.assign(h, directorHost(element, () => null, { height: 800, zoom: 1 }, { InputState: State, TextareaState: State,
    exec: (...args) => h.exec(...args), readTextFile: async path => h.files[path] ?? null }));
  h.owner = { openSettings() { h.settings = true; }, closeTeamPicker() {} };
  h.part = new h.TeamPart(h.file.root, h.owner);
  h.t = { ...palette("dark"), ...h.directorTheme?.(palette("dark")) };
  h.rules = { any: "Codex by default", name: key => ({ codex: "Codex", claude: "Claude Code", "acp:opencode": "OpenCode" })[key] || key, lead: { engine: "claude", label: "Claude Code · opus" }, facts: () => "From Settings: asks before acting.", model: (engine, id) => ({ opus: "Opus 5.6" })[id] || id,
    engines: [{ key: "codex", name: "Codex", installed: true, allowed: true, support: "full" },
      { key: "claude", name: "Claude Code", installed: true, allowed: false, support: "full" },
      { key: "acp:opencode", name: "OpenCode", installed: true, allowed: true, support: "acp", supports: { model: true, effort: false }, acp: {} }],
    pickers: (...args) => { h.pickers = args; return element().child("pickers"); } };
  h.draw = (options = {}) => h.part.render(h.t, cx, { rules: h.rules, ...options });
  h.open = async () => { h.part.lastAt = null; h.part.poll(cx); await settle(); return h.draw(); };
  h.click = async id => { const run = byId(h.draw(), id).calls.on_click[0]; run({}, cx); await settle(); return h.draw(); };
  h.writes = () => h.calls.filter(([verb]) => verb !== "list" && verb !== "teams");
  return h;
}
const member = (id, extra = {}) => ({ id, name: id, role: "Frontend", focus: "", instructions: "", avatar: null, agents: [], active: true, allowed: true, problem: null, ...extra });
const mia = member("mia", { name: "Mia", focus: "Screens" }), sam = member("sam", { name: "Sam", role: "Backend" });

test("the page reads the team once and again only when one of its files changed", async () => {
  const h = host([mia]);
  await h.open();
  await h.open();
  assert.deepEqual(h.calls.map(call => call[0]), ["list", "teams"]);
  h.files[h.teamPath(h.file.root)] = JSON.stringify(h.file);
  await h.open();
  assert.deepEqual(h.calls.map(call => call[0]), ["list", "teams", "list"]);
});

test("a card says who, what they do, their agent and what they are doing now", async () => {
  const h = host([mia, member("sam", { name: "Sam", active: false, agents: [{ engine: "claude", model: "opus", effort: "" }], problem: "Claude Code is not allowed." })]);
  await h.open();
  const root = h.draw({ work: id => id === "mia" ? [{ state: "working", ticket: "T-12", number: 2 }] : undefined }), shown = texts(root);
  for (const text of ["Mia", "Frontend", "Screens", "Any agent", "Working on T-12", "Sam", "Opus 5.6", "Off", "Claude Code is not allowed."])
    assert.ok(shown.includes(text), text);
  assert.ok(byId(root, "team-card-sam-fix"));
  assert.deepEqual(h.doing(mia, null), { state: "idle", label: "Idle" });
  assert.equal(h.doing(mia, { state: "idle", ticket: "T-12" }).label, "Idle · T-12");
  assert.ok(!shown.includes("Reusable"));
});

test("a card shows every live dev of a teammate, whatever they are allowed now", async () => {
  const h = host([member("mia", { name: "Mia", reusable: true }), sam]);
  await h.open();
  const two = [{ state: "working", ticket: "T-12", number: 2 }, { state: "blocked", slug: "cart", number: 4 }];
  const root = h.draw({ work: () => two });
  for (const id of ["mia", "sam"]) {
    const shown = texts(byId(root, `team-card-${id}-devs`));
    assert.deepEqual(shown, ["Dev 02 · Working on T-12", "Dev 04 · Needs the lead · cart"]);
  }
  assert.equal(texts(root).filter(text => text === "Reusable").length, 1);
  assert.equal(texts(root).filter(text => text === "2 devs").length, 2);
  assert.equal(byId(h.draw(), "team-card-mia-devs"), undefined);
});

test("a teammate is unique until the form says reusable", async () => {
  const h = host([mia, sam]);
  await h.open();
  let root = await h.click("team-card-mia");
  for (const text of ["Tickets at once", "Unique", "One ticket at a time.", "Reusable", "Several tickets at once, one dev for each."])
    assert.ok(texts(root).includes(text), text);
  await h.click("team-reusable-false");
  assert.equal(h.part.dirty, false);
  await h.click("team-reusable-true");
  await h.click("team-save");
  assert.deepEqual(h.writes(), [["set", "mia", "--reusable", "yes", "--json", "--if-revision", "1"]]);

  h.file.members = [{ ...mia, reusable: true }, sam];
  await h.part.load(cx);
  h.part.startForm({ copy: h.part.members[0] }, cx);
  assert.equal(h.part.form.reusable, true);
  await h.click("team-save");
  assert.ok(h.writes().at(-1).includes("--reusable") && !h.writes().at(-1).includes("yes"));

  await h.click("team-card-sam");
  h.file = { ...h.file, revision: 9, members: h.file.members.map(m => m.id === "sam" ? { ...m, reusable: true } : m) };
  h.part.mergeForm(h.file);
  assert.equal(h.part.form.reusable, true, "a choice left alone follows the file");
  await h.click("team-reusable-false");
  h.part.mergeForm({ ...h.file, members: h.file.members.map(m => m.id === "sam" ? { ...m, reusable: false } : m) });
  assert.equal(h.part.form.conflicts.size, 0);
});

test("an empty team offers three ready teams and creates one with a single click", async () => {
  const h = host();
  const root = await h.open();
  assert.ok(byId(root, "team-ready-product") && byId(root, "team-ready-quality") && byId(root, "team-ready-solo"));
  await h.click("team-ready-product");
  assert.deepEqual(h.writes().map(call => [call[0], call.at(-1)]), [["add", "Mia"], ["add", "Sam"], ["add", "Noa"]]);
  assert.ok(byId(h.draw(), "team-card-mia"));
});

test("a ready team that stops halfway says how many were added", async () => {
  const h = host();
  await h.open();
  h.fail = (verb, args) => verb === "add" && args.at(-1) === "Sam" ? ["Disk full.", 1] : null;
  await h.click("team-ready-product");
  assert.ok(texts(h.draw()).includes("Added 1 of 3 teammates. Disk full."));
});

test("a role fills the texts only while they are empty or still another role's own", async () => {
  const h = host();
  await h.open();
  await h.click("team-add");
  await h.click("team-role-frontend");
  const { input } = h.part.form, [front, back] = h.ROLES;
  assert.equal(input.focus.value(), front.focus);
  input.instructions.type("Always pair with Sam.");
  await h.click("team-role-backend");
  assert.deepEqual([input.role.value(), input.focus.value(), input.instructions.value()], ["Backend", back.focus, "Always pair with Sam."]);
});

test("role texts, ready teams and shipped pictures respect the contract", () => {
  const h = host();
  for (const { role, focus, instructions } of h.ROLES) assert.ok(role.length <= 40 && focus.length <= 300 && instructions.length <= 4000);
  for (const m of h.READY_TEAMS.flatMap(team => team.members)) {
    assert.equal(h.memberError(m), null);
    assert.ok(h.avatarIds.includes(m.avatar.id));
    assert.match(m.avatar.color, /^#[0-9A-F]{6}$/);
  }
  for (const id of h.avatarIds) assert.ok(existsSync(new URL(`../mods/director/brand/avatars/${id}.svg`, import.meta.url)), id);
});

test("saving sends only what changed, with the revision that was read", async () => {
  const h = host([mia]);
  await h.open();
  await h.click("team-card-mia");
  h.part.form.input.focus.type("--all screens");
  await h.click("team-save");
  assert.deepEqual(h.writes(), [["set", "mia", "--focus=--all screens", "--json", "--if-revision", "1"]]);
  assert.equal(h.part.form, null);
});

test("another teammate's change does not block a save, a change of the same field asks first", async () => {
  const h = host([mia, sam]);
  await h.open();
  await h.click("team-card-mia");
  h.part.form.input.role.type("Designer");
  h.file.members = [mia, { ...sam, role: "Tester" }];
  h.file.revision = 5;
  await h.click("team-save");
  assert.equal(h.part.form, null);
  assert.equal(h.file.members[0].role, "Designer");

  await h.click("team-card-mia");
  h.part.form.input.role.type("Writer");
  h.file.members = h.file.members.map(m => m.id === "mia" ? { ...m, role: "Security", focus: "Audits" } : m);
  h.file.revision = 9;
  await h.click("team-save");
  assert.ok(texts(h.draw()).some(text => /^Changed elsewhere meanwhile: role\. Save again/.test(text)));
  assert.deepEqual([h.part.form.input.role.value(), h.part.form.input.focus.value()], ["Writer", "Audits"]);
  assert.equal(h.file.members[0].role, "Security");
  await h.click("team-save");
  assert.equal(h.file.members[0].role, "Writer");
});

test("agents are added, ordered and removed, and saved as one list", async () => {
  const h = host([mia]);
  await h.open();
  await h.click("team-card-mia");
  assert.ok(byId(h.draw(), "team-any-agent"));
  let root = await h.click("team-engine-codex");
  assert.ok(!byId(root, "team-any-agent") && !byId(root, "team-agent-codex-up") && !byId(root, "team-engine-codex"));
  assert.ok(texts(root).includes("pickers"), "one agent shows its model and effort at once");
  root = await h.click("team-engine-acp:opencode");
  assert.ok(!texts(root).includes("pickers"), "with two, one opens at a time");
  assert.equal(byId(root, "team-agent-codex-up").calls.on_click, undefined);
  await h.click("team-agent-acp:opencode");
  h.pickers[2].model = "local/qwen";
  assert.deepEqual(h.pickers.at(-1), { model: true, effort: false });
  await h.click("team-agent-acp:opencode-up");
  await h.click("team-save");
  assert.deepEqual(h.writes(), [["set", "mia", '--agents=[{"engine":"acp:opencode","model":"local/qwen","effort":""},{"engine":"codex","model":"","effort":""}]',
    "--json", "--if-revision", "1"]]);
  const chip = texts(h.draw());
  assert.ok(chip.includes("OpenCode +1") && !chip.some(text => text.includes("acp:")));

  await h.click("team-card-mia");
  await h.click("team-agent-codex-remove");
  await h.click("team-agent-acp:opencode-remove");
  await h.click("team-save");
  assert.equal(h.writes().at(-1)[2], "--agents=[]");
});

test("a teammate has six agents at most", async () => {
  const h = host([member("mia", { agents: ["a", "b", "c", "d", "e", "f"].map(engine => ({ engine, model: "", effort: "" })) })]);
  await h.open();
  const root = await h.click("team-card-mia");
  assert.equal(byId(root, "team-engine-codex"), undefined);
  assert.ok(texts(root).includes("A teammate has up to 6 agents."));
});

test("a list changed here and elsewhere asks first", async () => {
  const h = host([mia]);
  await h.open();
  await h.click("team-card-mia");
  await h.click("team-engine-codex");
  h.file = { ...h.file, revision: 2, members: [{ ...mia, agents: [{ engine: "claude", model: "opus", effort: "" }] }] };
  h.part.mergeForm(h.file);
  assert.deepEqual(h.part.form.agents, [{ engine: "codex", model: "", effort: "" }]);
  assert.deepEqual([...h.part.form.conflicts], ["agents"]);
});

test("one choice says who takes the tickets, and Team only warns when nobody can", async () => {
  const empty = host();
  assert.equal(byId(await empty.open(), "team-assign"), undefined, "no choice without a teammate");
  const h = host([mia, member("sam", { active: false })]);
  const label = id => byId(h.draw(), id).kids.find(kid => kid?.calls?.accessibility_label).calls.accessibility_label[0];
  await h.open();
  assert.match(label("team-assign-both"), /^Team and lead, selected/); // missing means both
  let root = await h.click("team-assign-team");
  assert.deepEqual(h.writes(), [["assign", "team", "--json"]]);
  assert.equal(byId(root, "team-stuck"), undefined);
  h.file.members[0] = { ...mia, allowed: false, problem: "OpenCode cannot run here." };
  await h.part.load(cx);
  assert.ok(texts(h.draw()).includes("Nobody can take a ticket now"));
  h.file.members[0] = { ...mia, active: false };
  await h.part.load(cx);
  assert.ok(texts(h.draw()).some(text => text.startsWith("Every teammate is off.")));
  root = await h.click("team-assign-lead");
  assert.equal(byId(root, "team-stuck"), undefined);
  assert.ok(texts(root).includes("Your team is waiting: the lead picks the agents itself for now."));
});

test("typed text survives another click and one Escape", async () => {
  const h = host([mia, sam]);
  await h.open();
  await h.click("team-card-mia");
  h.part.form.input.focus.type("Checkout");
  await h.click("team-card-sam");
  assert.equal(h.part.form.id, "mia");
  assert.ok(texts(h.draw()).includes("Save or cancel your changes to Mia first."));
  h.part.escape(cx);
  assert.equal(h.part.form.input.focus.value(), "Checkout");
  assert.ok(h.part.busy);
  h.part.escape(cx);
  assert.equal(h.part.form, null);
});

test("wrong names are refused in words before anything is sent", async () => {
  const h = host([mia]);
  await h.open();
  await h.click("team-add");
  for (const [name, text] of [["", "Give your teammate a name."], ["mia", "mia is already on this team. Choose another name."],
    ["x".repeat(25), "Keep the name to 24 characters or fewer."], ["Kit", "Choose a role, or write your own."]]) {
    h.part.form.input.name.type(name);
    assert.ok(texts(await h.click("team-save")).includes(text), text);
  }
  assert.deepEqual(h.writes(), []);
});

test("the menu moves, turns off, duplicates and removes after one question", async () => {
  const h = host([mia, sam, member("kit")]);
  await h.open();
  const pick = async (id, label) => {
    await h.click("team-menu-" + id);
    const item = walk(h.draw()).find(node => new RegExp(`^team-menu-${id}-\\d$`).test(node?.calls?.id?.[0]) && texts(node).includes(label));
    item.calls.on_click[0]({}, cx);
    await settle();
  };
  await pick("mia", "Move down");
  await pick("sam", "Move down");
  await pick("kit", "Move up");
  await pick("mia", "Stop giving work");
  assert.deepEqual(h.writes().map(call => call.slice(0, 4)), [["move", "mia", "--before", "kit"], ["move", "sam", "--last", "--json"],
    ["move", "kit", "--before", "sam"], ["set", "mia", "--active", "no"]]);
  await pick("mia", "Duplicate");
  assert.equal(h.part.form.input.name.value(), "Mia 2");
  h.part.escape(cx);
  await pick("sam", "Remove…");
  assert.ok(texts(h.draw()).includes("Remove Sam from the team? Tickets keep the name."));
  await h.click("team-remove");
  assert.deepEqual(h.writes().at(-1), ["rm", "sam", "--json"]);
  assert.equal(h.part.form, null);
});

test("agents Settings does not allow are named with the reason and cannot be added", async () => {
  const h = host([mia]);
  await h.open();
  let root = await h.click("team-card-mia");
  assert.equal(byId(root, "team-engine-claude"), undefined);
  assert.ok(texts(root).includes("Not allowed in Settings → Dev team: Claude Code."));
  assert.ok(texts(root).includes("Same as Settings (Codex by default)."));
  await h.click("team-facts-settings");
  assert.ok(h.settings);
  await h.click("team-engine-codex");
  assert.deepEqual(h.pickers.at(-1), { model: true, effort: true }); // an older director-dev says no "supports"
  h.rules.engines[0].supports = { model: false, effort: false, account: true };
  assert.ok(texts(h.draw()).includes("Uses its own model"));
  h.rules.engines[0].allowed = false;
  assert.ok(texts(h.draw()).includes("Codex is not allowed in Settings → Dev team."));
  h.rules.engines[0].installed = false;
  assert.ok(texts(h.draw()).includes("Codex is not installed."));
});

test("a picture that cannot be used says why and keeps the one in place", async () => {
  const h = host([mia]);
  await h.open();
  await h.click("team-card-mia");
  h.pictureError = "Choose a PNG, JPEG or WebP picture.";
  h.part.useImage(["/tmp/notes.txt"], cx);
  await settle();
  assert.ok(texts(h.draw()).includes(h.pictureError));
  assert.equal(h.part.form.avatar, null);
  h.pictureError = null;
  h.part.useImage(["/tmp/mia.png"], cx);
  await settle();
  assert.equal(h.part.form.avatar.preview, "data/director/team-drafts/x1.png");
  await h.click("team-save");
  assert.deepEqual(h.writes(), [["set", "mia", "--avatar=image:/app/data/director/team-drafts/x1.png", "--json", "--if-revision", "1"]]);
});

test("import offers other projects, skips names already used and says so", async () => {
  const h = host([mia]);
  assert.equal(byId(await h.open(), "team-import"), undefined);
  const other = host([mia]);
  other.teams = [{ root: "/work/acme-docs", name: "acme-docs", members: 2 }];
  other.sources["/work/acme-docs"] = { members: [member("mia", { name: "Mia" }), member("kit", { name: "Kit" })] };
  await other.open();
  const root = await other.click("team-import");
  assert.ok(texts(root).includes("Already here"));
  other.skipped = [{ id: "kit", name: "Kit", reason: "taken" }];
  await other.click("team-import-go");
  assert.deepEqual(other.writes(), [["import", "--from", "/work/acme-docs", "--json", "kit"]]);
  assert.ok(texts(other.draw()).includes("Not imported, the name is already used: Kit."));
});

test("a ticket keeps the name of a removed teammate and shows an unknown id as it is", async () => {
  const h = host();
  h.files[h.teamPath("/work/acme-shop")] = JSON.stringify({ members: [mia], retired: [{ id: "noa", name: "Noa" }] });
  await h.readTeam("/work/acme-shop");
  assert.equal(h.teammate("/work/acme-shop", "mia").name, "Mia");
  assert.equal(h.teammate("/work/acme-shop", "noa").name, "Noa");
  assert.equal(h.teammate("/work/acme-shop", "from-a-clone").name, "from-a-clone");
  assert.equal(h.teammate("/work/acme-shop", undefined), null);
  h.files[h.teamPath("/work/acme-shop")] = "{ half";
  assert.equal((await h.readTeam("/work/acme-shop")).members.length, 1);
});

test("a dev shows its teammate's picture and name, and nothing changes without one", () => {
  const h = host();
  assert.ok(texts(h.agentTile(h.t, 2, 32, { engine: "codex", member: mia })).includes("Mia · Dev 02"));
  const plain = h.agentTile(h.t, 2, 32, { engine: "codex" });
  assert.ok(texts(plain).includes("Dev 02") && !texts(plain).includes("M"));
});

test("a ticket is saved with its teammate only when that changed", () => {
  const source = readFileSync(new URL("../mods/director/tickets.js", import.meta.url), "utf8");
  const saveArgs = Function(source.replace(/^import .*$/gm, "").replace(/^export /gm, "") + "\nreturn saveArgs")();
  assert.ok(JSON.stringify(saveArgs("/work/acme-shop", "T-1", { member: "mia" })).includes("--member=mia"));
  assert.ok(JSON.stringify(saveArgs("/work/acme-shop", "T-1", { member: "" })).includes("--member=none"));
  assert.ok(!JSON.stringify(saveArgs("/work/acme-shop", "T-1", { title: "x" })).includes("--member"));
});

test("a picture that is late or gone never leaves an empty circle", async () => {
  const file = "a".repeat(64) + ".png", kept = "b".repeat(64) + ".png";
  const h = host([member("zoe", { name: "Zoe Blue", avatar: { kind: "image", file } }),
    member("sam", { name: "Sam", avatar: { kind: "image", file: kept } })]);
  // Reading a picture as text fails when it exists and gives null when it does not.
  h.files = { get ["/app/data/director/team/images/" + kept]() { throw new Error("not UTF-8"); } };
  await h.open();
  const [zoe, sam] = h.part.members, drawn = who => texts(h.avatar(h.t, who, 36));
  assert.deepEqual([drawn(zoe), drawn(sam)], [["ZB"], []]);
  const preset = id => ({ name: "Zoe Blue", avatar: { kind: "preset", id, color: "#D4568C" } });
  assert.deepEqual([drawn(preset("frog")), drawn(preset("gone"))], [["Z"], ["ZB"]]);
});

test("Same as Settings stands beside the effort scale, never on its lowest stop", async () => {
  const h = host();
  await h.open();
  const saved = [], draw = value => h.effortSlider(h.t, h.part, "teammate", "Reasoning", ["low", "medium", "high"], value,
    "Same as Settings (high)", next => saved.push(next), "Follows Settings", true);
  h.part.directorFocus.set("s-teammate-effort", { focus() {}, track_focus() {} });
  const filled = node => walk(node).filter(n => n?.calls?.size?.[0] >= 8 && n.calls.bg?.[0] === h.t.action).length;
  assert.equal(filled(draw("")), 0);
  assert.equal(filled(draw("medium")), 2);
  assert.ok(!byId(draw(""), "s-teammate-f-def"));
  byId(draw("low"), "s-teammate-effort-default").calls.on_click[0]({}, cx);
  byId(draw(""), "s-teammate-effort").calls.on_key_down[0]({ key: "right" }, cx);
  assert.deepEqual(saved, ["", "low"]);
});

test("the page is as wide as Decisions at most, with every card inside", async () => {
  const h = host(["a", "b", "c", "d", "e"].map(id => member(id)));
  await h.open();
  for (const [width, inner, card] of [[2400, 1328, 320], [1000, 968, 312], [400, 384, 384]]) {
    h.part.width = width;
    const root = h.draw();
    assert.deepEqual([byId(root, "team-lead").calls.w[0], byId(root, "team-card-a").calls.w[0]], [inner, card], String(width));
  }
});
