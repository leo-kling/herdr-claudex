// Adding and managing ACP agents against a fake director-agents that follows CONTRACT.md, "ACP agents".
import test from "node:test";
import assert from "node:assert/strict";
import { palette } from "../mods/director/director.js";
import { directorHost } from "./director-host.js";
import { strict } from "./helpers/strict.mjs";

function element(...args) {
  const node = { calls: {}, kids: args.filter(arg => arg?.kids) };
  const proxy = strict(node, { get(_, key) {
    if (key in node || typeof key === "symbol" || key === "then") return node[key];
    return (...values) => {
      // GPUI refuses a child that is nothing, and the whole view becomes an error line.
      if ((key === "child" ? values : key === "children" ? values[0] : []).some(kid => kid == null || typeof kid === "boolean")) throw new TypeError("no child: " + key);
      if (key === "child") node.kids.push(values[0]);
      else if (key === "children") node.kids.push(...values[0]);
      else node.calls[key] = values;
      return proxy;
    };
  } });
  return proxy;
}
const walk = node => node?.kids ? [node, ...node.kids.flatMap(walk)] : [node];
const texts = node => walk(node).filter(item => typeof item === "string").map(String);
const byId = (node, id) => walk(node).find(item => item?.calls?.id?.[0] === id);
class State {
  constructor({ value }) { this.text = value; this.on_ = {}; }
  static new(options) { return new State(options); }
  value() { return this.text; }
  set_value(text) { this.text = text; } // like Herdr, silent
  type(text) { this.text = text; this.on_.change?.(null, cx); }
  on(name, run) { this.on_[name] = run; }
  focus() {} blur() {} release() {}
}
let jobs = [];
const cx = { notify() {}, focus_handle: () => ({ focus() {}, release() {} }), stop_propagation() {}, sleep: async () => {},
  spawn(run) { jobs.push(Promise.resolve().then(() => run(cx))); } };
const settle = async () => { while (jobs.length) { const now = jobs; jobs = []; await Promise.all(now); } };

const entry = (id, extra = {}) => ({ id, name: id, description: "", version: "1.0.0", website: "https://example.com", repository: "", license: "MIT",
  authors: ["Acme <dev@example.com>"], launch: "npx", command: `npx -y ${id}@1.0.0`, checksum: false, available: true, reason: "", native: false, local: null, added: false, ...extra });
function host(agents = [entry("opencode", { name: "OpenCode" })], added = []) {
  const h = { registry: { fetched_at: new Date().toISOString(), stale: false, error: null }, agents, added, calls: [], fail: () => null };
  h.exec = async (command, argv) => {
    const [verb, ...args] = argv.slice(3);
    h.calls.push([verb, ...args]);
    const failure = h.fail(verb, args);
    if (failure) return { code: 1, stdout: "", stderr: `Traceback\ndirector-agents: ${failure}\n` };
    if (verb === "list") return { code: 0, stdout: JSON.stringify({ registry: h.registry, agents: h.agents, added: h.added }) };
    const id = verb === "add" && args.includes("--custom") ? "our-agent" : args[0];
    if (verb === "add") h.added = [...h.added, row(id, { state: "new" })];
    if (verb === "check") h.added = h.added.map(a => a.id === id ? { ...a, state: "ready" } : a);
    if (verb === "rm") h.added = h.added.filter(a => a.id !== id);
    return { code: 0, stdout: JSON.stringify(h.added.find(a => a.id === id) || { id }) };
  };
  Object.assign(h, directorHost(element, () => null, { height: 800, zoom: 1 }, { ui: { InputState: State }, exec: (...args) => h.exec(...args) }));
  h.t = { ...palette("dark"), ...h.directorTheme() };
  h.owner = { changes: [], async agentsChanged(_cx, key) { this.changes.push(key); }, showAgent(key) { this.shown = key; } };
  h.part = new h.AgentsPart(h.owner);
  h.part.init(cx);
  h.draw = () => h.part.render(h.t, cx);
  h.press = async (root, id) => { byId(root, id).calls.on_click[0]({}, cx); await settle(); };
  h.open = async () => { h.part.open(cx); await settle(); return h.draw(); };
  h.about = (key = "acp:opencode", isDefault = false) => h.part.about(h.t, key, "OpenCode", {}, false, isDefault);
  h.writes = () => h.calls.filter(([verb]) => verb !== "list");
  return h;
}
const row = (id, extra = {}) => ({ id, engine: "acp:" + id, name: id, source: "registry", version: "1.0.0", latest: "1.0.0", follow: true, state: "ready",
  problem: null, options: null, added_at: "2026-12-24T10:00:00Z", ...extra });

test("the saved list shows at once and the registry is asked only when that copy is old", async () => {
  const h = host();
  let root = await h.open();
  assert.deepEqual(h.calls, [["list", "--json"]]);
  assert.ok(texts(root).includes("OpenCode"));
  h.registry.stale = true;
  h.calls.length = 0;
  let answer;
  const exec = h.exec;
  h.exec = async (command, argv) => { if (argv.includes("--refresh")) await new Promise(resolve => { answer = resolve; }); return exec(command, argv); };
  h.part.open(cx);
  while (!answer) await new Promise(setImmediate);
  root = h.draw();
  assert.ok(texts(root).includes("OpenCode") && texts(root).includes("Updating the list"), "a slow registry never hides the copy");
  answer();
  await settle();
  assert.deepEqual(h.calls, [["list", "--json"], ["list", "--refresh", "--json"]]);
});

test("rows are grouped, searchable by any word and say why an agent cannot run", async () => {
  const h = host([entry("claude-acp", { name: "Claude Agent", native: true }), entry("devin", { name: "Devin", available: false, reason: "It needs uvx, which comes with uv." }),
    entry("goose", { name: "goose", authors: ["Block"] }), entry("kimi", { name: "Kimi", added: true })]);
  const root = await h.open();
  assert.deepEqual(h.part.rows.map(item => item.title || item.id), ["goose", "kimi", "Already built in (1)", "claude-acp", "Cannot run on this machine (1)", "devin"]);
  for (const text of ["1.0.0", "Added", "Built in", "It needs uvx, which comes with uv."]) assert.ok(texts(root).includes(text), text);
  h.part.input.search.type("block goo");
  assert.deepEqual(h.part.rows.map(item => item.id), ["goose"]);
  h.part.input.search.type("nothing like this");
  assert.ok(texts(h.draw()).includes("No agent matches “nothing like this”"));
  h.part.open(cx); // a new visit starts without the last search, before the list answers again
  assert.equal(h.part.rows.length, 6);
});

test("arrows skip the headings and Enter opens the highlighted agent", async () => {
  const h = host([entry("goose"), entry("claude-acp", { native: true })]);
  const root = await h.open();
  byId(root, "agents-page").calls.on_key_down[0]({ key: "down" }, cx);
  assert.equal(h.part.rows[h.part.at].id, "claude-acp");
  h.part.input.search.on_.submit(null, cx);
  const page = h.draw();
  assert.ok(texts(page).some(text => /nothing to add/.test(text)));
  assert.equal(byId(page, "agents-add"), undefined);
});

test("one confirmation shows the command, the publisher and what adding means, then the agent is checked", async () => {
  const h = host();
  await h.open();
  h.part.pick(h.part.rows[0], cx);
  const root = h.draw(), shown = texts(root);
  for (const text of ["npx -y opencode@1.0.0", "Acme", "MIT", "Adding OpenCode runs code published by Acme, with your rights on this machine, now and at each update."])
    assert.ok(shown.includes(text), text);
  assert.deepEqual(h.writes(), []);
  await h.press(root, "agents-add");
  assert.deepEqual(h.writes(), [["add", "opencode", "--json"], ["check", "opencode", "--json"]]);
  assert.equal(h.part.view, null);
  assert.equal(h.owner.changes[0], "acp:opencode");
  assert.equal(h.part.added("acp:opencode").state, "ready");
});

test("the copy on this machine is a choice, never the default", async () => {
  const h = host([entry("opencode", { name: "OpenCode", local: "/opt/tools/opencode" })]);
  await h.open();
  h.part.pick(h.part.rows[0], cx);
  await h.press(h.draw(), "agents-use-1");
  assert.ok(texts(h.draw()).includes("/opt/tools/opencode"));
  await h.press(h.draw(), "agents-add");
  assert.deepEqual(h.writes()[0], ["add", "opencode", "--local", "--json"]);
});

test("an agent that is added but does not start says so on its own page", async () => {
  const h = host();
  await h.open();
  h.part.pick(h.part.rows[0], cx);
  h.fail = verb => verb === "check" ? "it closed at once." : null;
  await h.press(h.draw(), "agents-add");
  const shown = texts(h.part.status(h.t, "acp:opencode", "OpenCode", {}));
  assert.ok(shown.includes("It did not start") && shown.includes("it closed at once."));
  assert.ok(!shown.includes("Not checked yet"));
  assert.equal(h.part.busy, null);
});

test("a refused add stays on the confirmation with the reason", async () => {
  const h = host();
  await h.open();
  h.part.pick(h.part.rows[0], cx);
  h.fail = verb => verb === "add" ? "the download does not match its checksum." : null;
  await h.press(h.draw(), "agents-add");
  assert.equal(h.part.view, "confirm");
  assert.ok(texts(h.draw()).includes("the download does not match its checksum."));
});

test("a custom command keeps its exact words and never goes through a shell", async () => {
  const h = host();
  assert.deepEqual(h.splitCommand(`/opt/my\\ agent --name "Our \\"one\\"" '' 'a b'`), ["/opt/my agent", "--name", 'Our "one"', "", "a b"]);
  assert.equal(h.splitCommand(`agent "open`), null);
  await h.open();
  await h.press(h.draw(), "agents-custom");
  for (const [name, command, text] of [["", "x", "Give this agent a name."], ["Our agent", "", "Type the command that starts the agent."], ["Our agent", "agent 'x", "A quote is not closed in the command."]]) {
    h.part.input.name.type(name);
    h.part.input.command.type(command);
    await h.press(h.draw(), "agents-add-custom");
    assert.ok(texts(h.draw()).includes(text), text);
  }
  assert.deepEqual(h.writes(), []);
  h.part.input.command.type("/opt/agent --acp $HOME");
  await h.press(h.draw(), "agents-add-custom");
  assert.deepEqual(h.writes(), [["add", "--custom", "Our agent", "--json", "--", "/opt/agent", "--acp", "$HOME"], ["check", "our-agent", "--json"]]);
  assert.equal(h.owner.changes[0], "acp:our-agent");
});

test("offline shows the last list with its age, and without one offers to retry", async () => {
  const h = host();
  h.registry = { fetched_at: new Date(Date.now() - 3 * 3600e3).toISOString(), stale: true, error: "The registry did not answer." };
  const saved = await h.open();
  assert.ok(texts(saved).includes("Showing the list from 3 h ago. The registry did not answer."));
  h.fail = () => "It cannot start.";
  await h.press(saved, "agents-again");
  assert.ok(texts(h.draw()).includes("OpenCode") && texts(h.draw()).includes("Showing the list from 3 h ago. It cannot start."), "a failed retry keeps the list");
  h.fail = () => null;
  h.registry = { fetched_at: new Date().toISOString(), stale: false, error: null };
  await h.press(h.draw(), "agents-again");
  assert.ok(texts(h.draw()).includes("OpenCode") && !byId(h.draw(), "agents-again"));
  const none = host([]);
  none.registry = { fetched_at: null, stale: true, error: "The registry did not answer." };
  const root = await none.open();
  assert.ok(texts(root).includes("The list of agents cannot be loaded") && byId(root, "agents-custom"));
  none.agents = [entry("goose")];
  await none.press(root, "agents-again");
  assert.equal(none.part.rows.length, 1);
});

test("each state says what happens and offers the one useful action", async () => {
  const cases = [
    ["held", { latest: "2.0.0", hold: "abc123", problem: "Its publisher changed." }, ["Update 2.0.0 needs your review", "Its publisher changed. New devs run 1.0.0 meanwhile."], "accept"],
    ["failed", { latest: "2.0.0", problem: "It closed at once." }, ["Update 2.0.0 failed", "It closed at once. New devs run 1.0.0 meanwhile."], "retry"],
    ["new", {}, ["Not checked yet"], "check"],
    ["missing", { problem: "It needs npx." }, ["Cannot run on this machine", "It needs npx."], "check"],
    ["sign_in", { options: { sign_in: [{ id: "login", name: "Log in" }] } }, ["Sign-in needed", "Start a dev on OpenCode: its terminal shows how to sign in (Log in)."], "check"],
  ];
  for (const [state, extra, expected, verb] of cases) {
    const h = host(undefined, [row("opencode", { state, ...extra })]);
    await h.part.read();
    const root = h.part.status(h.t, "acp:opencode", "OpenCode", {});
    for (const text of expected) assert.ok(texts(root).includes(text), `${state}: ${text}`);
    await h.press(root, "agents-" + verb);
    assert.deepEqual(h.writes(), [[verb, "opencode", ...(extra.hold ? ["--hold", extra.hold] : []), "--json"]]);
  }
});

test("an update that changed since it was shown is shown again, not accepted", async () => {
  const held = problem => row("opencode", { state: "held", latest: "2.0.0", hold: problem, problem });
  const h = host(undefined, [held("From acme to evil.")]);
  const draw = acp => h.part.status(h.t, "acp:opencode", "OpenCode", acp);
  const early = draw({ state: "held", latest: "2.0.0", problem: "From acme to evil." });
  assert.equal(byId(early, "agents-accept").calls.on_click, undefined, "nothing to accept before the list says what it is");
  await h.part.read();
  h.fail = verb => { if (verb !== "accept") return null; h.added = [held("From acme to worse.")]; return "What waits for your review changed."; };
  await h.press(draw({}), "agents-accept");
  for (const text of ["From acme to worse. New devs run 1.0.0 meanwhile.", "What waits for your review changed."]) assert.ok(texts(draw({})).includes(text), text);
  h.fail = () => null;
  await h.press(draw({}), "agents-accept");
  assert.deepEqual(h.writes().map(call => call[3]), ["From acme to evil.", "From acme to worse."]);
});

test("automatic updates and removal apply at once, and the default agent cannot be removed", async () => {
  const h = host(undefined, [row("opencode")]);
  await h.part.read();
  assert.equal(byId(h.about("acp:opencode", true), "agents-remove").calls.on_click, undefined);
  await h.press(h.about(), "agents-remove");
  assert.deepEqual(h.writes(), []);
  await h.press(h.about(), "agents-remove-yes");
  assert.deepEqual(h.writes(), [["rm", "opencode", "--json"]]);
  assert.equal(h.owner.changes.length, 1);
});

test("models and efforts come from the agent, and a name is never the raw key", () => {
  const h = host();
  h.acpAgents.set("acp:opencode", { id: "opencode", name: "OpenCode", options: { models: [{ id: "a/b", name: "B" }], model: "a/b", efforts: [{ id: "high", name: "High" }], effort: "high" } });
  assert.deepEqual(h.acpCatalog("acp:opencode").models.map(m => [m.id, m.label]), [["a/b", "B"]]);
  assert.deepEqual([h.acpDefaults("acp:opencode").model, h.acpDefaults("acp:opencode").effort], ["B", "high"]);
  assert.deepEqual(h.acpCatalog("acp:gone").models, []);
  assert.deepEqual(["acp:opencode", "acp:qwen-code"].map(h.acpName), ["OpenCode", "Qwen Code"]);
});

test("Herdr's own icon is used when it knows the program, else a neutral one", () => {
  const h = host();
  h.programIcons.set("opencode", { path: "icons/opencode.svg", tint: true });
  const drawn = key => h.engineIcon(h.t, key);
  assert.deepEqual(drawn("acp:opencode").calls.text_color, [h.t.text]);
  assert.deepEqual(drawn("acp:opencode-acp").calls.text_color, [h.t.text]);
  assert.deepEqual(drawn("acp:goose").calls.text_color, [h.t.secondary]);
});
