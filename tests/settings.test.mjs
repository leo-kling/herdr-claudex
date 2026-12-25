// node --test tests/settings.test.mjs — Settings, its models and accounts, and the Changelog.
import test from "node:test";
import { palette } from "../mods/director/director.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as terms from "../mods/director/terms.js";
import { updateHost, host, gemini, catalog, space, state, ui, config, publishBoard, decisionLabels, watchHost } from "./helpers/panes.mjs";

test("Changelog keeps the draft, marks releases newest first and shares busy and failure states with the bar", async () => {
  const h = await updateHost();
  await h.poll(4000);
  const popup = await h.settings();
  assert.ok(h.render(popup).includes("Save and restart lead"));
  assert.equal(h.controls["s-settings"].aria_selected, true);
  assert.ok(h.labels.includes("v0.1.3"));
  h.click("s-lead-e-codex");
  h.click("s-changelog");
  await h.drain();
  const labels = h.render(popup);
  assert.ok(!labels.includes("Save"));
  assert.equal(h.controls["s-changelog"].aria_selected, true);
  assert.deepEqual(labels.slice(labels.indexOf("v0.1.5")), [
    "v0.1.5", "Dec 21, 2026", "new", "• Newest change",
    "v0.1.4", "Dec 20, 2026", "new", "• Another change",
    "v0.1.3", "Dec 19, 2026", "installed", "• Old change",
    "GitHub", "Report a problem", "MIT license", "Update to v0.1.5",
  ]);
  assert.deepEqual(h.updates, ["check", "changelog"]);
  h.failure = "director-update: Uncommitted changes to tracked files.";
  h.click("director-update");
  assert.ok(h.render().includes("Updating…"));
  await h.drain();
  assert.ok(h.render().includes(h.failure));
  assert.ok(h.render(popup).includes(h.failure));
  assert.ok(h.labels.includes("Update to v0.1.5"));
  assert.equal(h.updates.filter(cmd => cmd === "apply").length, 1);
  h.click("s-settings");
  assert.ok(h.render(popup).includes("Save"));
  assert.equal(popup.draft.lead.engine, "codex");
});

test("Changelog footer links open only the public URLs while notes load or are empty", async () => {
  const h = await updateHost();
  const opened = [];
  h.cx.open_url = url => opened.push(url);
  h.releases = [];
  const popup = await h.settings();
  const links = ["s-github", "s-report", "s-license"];
  const labels = ["GitHub", "Report a problem", "MIT license"];
  const settings = h.render(popup);
  assert.ok(labels.every(label => !settings.includes(label)));
  h.click("s-changelog");
  await Promise.resolve();
  for (const message of ["Loading…", "No release notes available."]) {
    assert.deepEqual(h.render(popup).slice(-5), [message, ...labels, "Check for updates"]);
    assert.deepEqual(h.childIds["director-settings"], ["s-head", "s-releases", "s-changelog-foot"]);
    assert.deepEqual(h.childIds["s-changelog-foot"], [...links, "director-check"]);
    assert.equal(h.controls["s-changelog-foot"].flex_wrap, true);
    await h.drain();
  }
  assert.deepEqual(opened, []);
  const repo = "https://github.com/leo-kling/herdr-director";
  const urls = [repo, repo + "/issues/new", repo + "/blob/main/LICENSE"];
  for (const id of links) {
    assert.ok(popup.directorFocus.has(id));
    assert.equal(h.controls[id].track_focus, popup.directorFocus.get(id));
    h.click(id);
  }
  assert.deepEqual(opened, urls);
  for (const id of links) h.controls[id].on_key_down({ keystroke: "enter" }, h.cx);
  assert.deepEqual(opened, [...urls, ...urls]);
});

test("Changelog can load the installed notes without an available update", async () => {
  const h = await updateHost();
  h.check = { current: "0.1.5", latest: null, available: false, error: "offline" };
  await h.poll(4000);
  const popup = await h.settings();
  h.render(popup);
  h.click("s-changelog");
  await h.drain();
  const labels = h.render(popup);
  assert.ok(labels.includes("installed"));
  assert.ok(!labels.includes("new"));
  assert.ok(!labels.some(label => label.startsWith("Update to")));
  assert.ok(labels.includes("Older releases (2) ▸"));
  assert.ok(!labels.includes("• Old change"));
  h.click("s-older");
  assert.ok(h.render(popup).includes("• Old change"));
  h.click("s-older");
  assert.ok(!h.render(popup).includes("• Old change"));
  assert.deepEqual(h.updates, ["check", "changelog"]);
});

test("startup and Settings publish only changed local launchers, keeping argv and skipping full-engine aliases", async () => {
  const h = host();
  let calls = 0;
  const entries = [
    { ...gemini, icon: "icons/gemini.svg", tint: true, tile: "#002244" },
    { key: "codex", name: "My Codex", run: ["mise", "codex"], installed: false },
    { key: "director", run: ["open"] }, { key: "empty", run: [] }, { key: "bad", run: ["", "a"] },
    ...[["/bin/claude"], ["A=x", "env", "-u", "B", "mise", "x", "node", "--", "codex"],
      ["npx", "--yes", "@anthropic-ai/claude-code@latest"], ["bunx", "--bun", "@openai/codex"],
      ["mise", "--", "claude"]].map((run, i) => ({ key: "alias" + i, run })),
    { key: "wrapper", run: ["tool", "codex"], installed: true },
  ];
  h.agents = async () => { calls++; return entries; };
  const { view } = await h.main();
  const original = h.files[catalog], saved = JSON.parse(original);
  assert.ok(Number.isFinite(Date.parse(saved.updated_at)));
  assert.deepEqual(saved.agents, [gemini, { key: "codex", name: "My Codex", run: ["codex"], installed: false },
    { key: "wrapper", name: "wrapper", run: ["tool", "codex"], installed: true }]);
  assert.equal(view.engineName("gemini"), "Gemini");
  assert.equal(view.engineName("constructor"), "constructor");
  assert.equal(terms.engineTint("gemini", palette("light")), "#6937A4");
  assert.equal(terms.engineTint("__proto__", palette("dark")), "#C5A3FF");
  assert.equal(h.writes.length, 1);
  h.tick(4000);
  await h.drain();
  assert.equal(calls, 1);
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  assert.equal(calls, 2);
  assert.equal(h.writes.length, 1);
  assert.equal(h.files[catalog], original);
  entries[0].installed = false;
  h.props = space;
  h.now += 300000;
  h.tick(4000);
  await h.drain();
  assert.equal(calls, 3);
  assert.equal(h.writes.at(-1)[2], original);
  assert.equal(JSON.parse(h.files[catalog]).agents[0].installed, false);
  h.agents = async () => { throw Error("unavailable"); };
  await popup.refreshAgents();
  assert.equal(h.writes.length, 2);
  assert.ok(!JSON.stringify(h.published).includes("two words"));
});

test("Engine review is per verified dev, persists independently of Integration and cannot move to the lead", async () => {
  const h = host();
  h.files[state] = JSON.stringify({ projects: { "/project": { lead: { integration: "merge" } } } });
  h.engines = [
    { key: "claude", name: "Claude Code", installed: true, allowed: true, auto_flags: ["--permission-mode", "auto"] },
    { key: "codex", name: "Codex", installed: true, allowed: true, default: true, auto_flags: ["--approve-for-me"] },
    { key: "agy", name: "Antigravity", installed: true, allowed: true },
  ];
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  const render = () => { h.labels.length = 0; popup.renderSettings(ui); return h.labels.join("\n"); };
  const click = id => h.clicks[id]({}, h.cx);
  render();
  assert.equal(h.clicks["s-lead-o-auto"], undefined);
  assert.match(h.tips["s-dev-o-auto"], /codex --approve-for-me/);
  click("s-dev-o-auto");
  assert.match(render(), /outside the workspace/);
  click("s-dev-agent-claude");
  render();
  assert.match(h.tips["s-dev-o-auto"], /claude --permission-mode auto/);
  click("s-dev-o-auto");
  assert.match(render(), /outside the project/);
  click("s-dev-agent-agy");
  assert.doesNotMatch(render(), /Engine review/);
  click("s-save");
  await h.drain();
  const project = JSON.parse(h.files[state]).projects[space.folder];
  assert.equal(project.lead.integration, "merge");
  assert.equal(project.dev.agents.codex.mode, "auto");
  assert.equal(project.dev.agents.claude.mode, "auto");
  const { view } = await h.main();
  view.renderBar(ui);
  h.controls["director-actions"].on_open_change(true, h.cx);
  view.renderBar(ui);
  assert.match(h.tips["director-swap"], /Engine review is for devs only/);
  view.swapRoles(h.cx);
  assert.ok(!view.swapArmed);
  assert.equal(view.accessOf({ engine: "codex", mode: "auto", sandbox: "workspace-write" }).label, "Engine review");
  assert.notEqual(view.accessOf({ engine: "codex", approval: "on-request", sandbox: "workspace-write" }).label, "Engine review");
  assert.equal(view.accessOf({ engine: "claude", permission_mode: "auto" }).label, "Engine review");
});

test("An unavailable saved review mode shows the reason and remains selected until explicitly changed", async () => {
  const h = host();
  h.files[state] = JSON.stringify({ projects: { "/project": { dev: { agents: { codex: { mode: "auto" } } } } } });
  h.engines = [{ key: "codex", name: "Codex", installed: true, allowed: true, default: true,
    auto_flags: [], auto_error: "Could not verify codex --approve-for-me in CLI help." }];
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  popup.renderSettings(ui);
  assert.match(h.labels.join("\n"), /Engine review unavailable.*Could not verify/);
  assert.equal(h.clicks["s-dev-o-auto"], undefined);
  assert.equal(popup.draft.dev.agents.codex.mode, "auto");
  h.clicks["s-dev-o-safe"]({}, h.cx);
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  assert.equal(JSON.parse(h.files[state]).projects[space.folder].dev.agents.codex.mode, "safe");
});

test("Settings gives an ACP agent its own model, effort and permissions, and keeps unsaved edits when one is added", async () => {
  const h = host();
  const acp = { id: "opencode", version: "1.0.0", latest: "1.0.0", state: "ready", problem: null, options: { checked_at: "2026-12-24T10:00:00Z",
    models: Array.from({ length: 300 }, (_, i) => ({ id: `lab/model-${i}`, name: `Model ${i}` })), model: "lab/model-0", efforts: [{ id: "low" }, { id: "high" }], effort: "low" } };
  h.engines = [{ key: "codex", name: "Codex", support: "full", installed: true, allowed: true, default: true }];
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  const render = () => { h.labels.length = 0; h.scoped = popup.renderSettings(ui, h.cx); };
  render();
  h.clicks["s-dev-o-safe"]({}, h.cx);
  h.engines = [...h.engines, { key: "acp:opencode", name: "OpenCode", support: "acp", installed: true, allowed: false,
    supports: { model: true, effort: true, account: false }, settings: { model: "", effort: "", mode: "yolo" }, acp }];
  await popup.agentsChanged(h.cx, "acp:opencode");
  render();
  assert.equal(popup.draft.dev.agents.codex.mode, "safe");
  assert.ok(h.labels.includes("OpenCode") && h.labels.includes("ACP"));
  assert.ok(!h.labels.some(label => label.includes("acp:")));
  assert.equal(h.labels.filter(label => label === "Account").length, 1, "only the lead has an account here");
  Object.assign(popup, { sw: 1100, sh: 800 });
  popup.render(h.cx);
  await h.drain();
  assert.ok(popup.agentsPart.directorFocus.has("agents-check"), "Tab keeps its place on the agent's own buttons");
  h.clicks["s-dev-model-trigger"]({ }, h.cx);
  render();
  assert.ok(h.labels.includes("261 more. Type to narrow the list."));
  popup.menus["s-dev-model"].search.type("model 299");
  render();
  assert.ok(!h.labels.some(label => /more\. Type/.test(label)));
  popup.menus["s-dev-model"].confirm(h.cx);
  render();
  h.clicks["s-dev-f-high"]({}, h.cx);
  h.controls["s-dev-allowed"].on_change(true, h.cx);
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  const { dev } = JSON.parse(h.files[state]).projects[space.folder];
  assert.deepEqual(dev.agents["acp:opencode"], { model: "lab/model-299", effort: "high", mode: "yolo" });
  assert.ok(dev.engines.includes("acp:opencode"));

  const head = h.init({ ...space, part: "head", slot: "feed" });
  await h.drain();
  assert.equal(head.engineName("acp:opencode"), "OpenCode");
  assert.equal(head.accessOf({ engine: "acp:opencode", mode: "safe" }).label, "Ask first");
  assert.deepEqual([...head.teamEngines(head.roles()).map(row => row.key)], ["codex", "acp:opencode"]);
  // The file read every few minutes has no state: the last one stays.
  acp.state = "missing";
  await popup.agentsChanged(h.cx);
  h.files[state.replace("state.json", "acp/agents.json")] = JSON.stringify({ agents: [{ id: "opencode", name: "OpenCode" }] });
  await head.syncAgents();
  assert.equal(head.teamEngines(head.roles()).find(row => row.key === "acp:opencode").installed, false);
  h.engines = h.engines.slice(0, 1);
  popup.closed = false;
  await popup.agentsChanged(h.cx);
  assert.ok(!popup.draft.dev.engines.includes("acp:opencode") && popup.selectedAgent === "codex");
});

test("Settings migrates legacy permission, selects and saves a basic default and keeps the lead full", async () => {
  const h = host();
  h.files[catalog] = JSON.stringify({ agents: [gemini] });
  h.files[config] = JSON.stringify({ engines: { gemini: {} } });  // keeps the superseded Gemini CLI as a basic agent
  h.files[state] = JSON.stringify({ projects: { "/project": { dev: { account: "/old", model: "custom", lead_as_dev: false } } } });
  h.engines = [
    { key: "claude", name: "Claude Code", support: "full", installed: true, allowed: false },
    { key: "codex", name: "Codex", support: "full", installed: true, allowed: true, default: true },
    { key: "gemini", name: "Gemini", support: "basic", installed: true, allowed: false },
    { key: "opencode", name: "OpenCode", support: "basic", installed: false, allowed: false },
  ];
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  assert.equal(h.engineCall.opts.cwd, space.folder);
  assert.deepEqual([...h.engineCall.args], ["HERDR_APP_HOME=/app", "python3", "/app/mods/director/bin/director-dev", "engines", "--json"]);
  assert.equal(popup.engineName("gemini"), "Gemini", "last successful catalog after knownAgents fails");
  const render = () => { h.labels.length = 0; popup.renderSettings(ui); };
  render();
  assert.equal(h.labels.filter(x => x === "Account").length, 2);
  assert.ok(h.labels.includes("Not installed (1) ▸"));
  assert.ok(h.labels.includes("Basic support") && h.labels.includes("Full support"));
  assert.ok(!h.labels.includes("OpenCode"));
  assert.equal(h.clicks["s-dev-agent-opencode"], undefined);
  assert.equal(h.labels.filter(label => label === "Auto-approve").length, 2);
  assert.equal(h.labels.filter(label => label === "Ask first").length, 2);
  assert.match(h.tips["s-lead-o-yolo"], /Bypass permissions/);
  assert.match(h.tips["s-dev-o-safe"], /Default approvals/);
  assert.equal(h.controls["s-dev-default-codex"], undefined);
  assert.ok(h.labels.includes("Default"));
  h.clicks["s-dev-missing"]({}, h.cx);
  render();
  assert.ok(h.labels.includes("OpenCode"));
  assert.equal(h.controls["s-dev-allow-claude"].checked, false);
  assert.equal(h.controls["s-dev-allow-codex"].disabled, true);
  assert.equal(h.clicks["s-lead-e-gemini"], undefined);
  assert.ok(!h.labels.includes("Lead can also be dev"));
  h.clicks["s-dev-agent-opencode"]({}, h.cx);
  render();
  assert.equal(h.clicks["s-dev-default-opencode"], undefined);
  assert.ok(h.controls["s-dev-allowed"].disabled);
  h.clicks["s-dev-agent-gemini"]({}, h.cx);
  render();
  assert.equal(popup.draft.dev.engine, "codex");
  assert.ok(h.labels.includes("Auto-approve has no effect here until you add the agent's flag in Command."));
  assert.match(h.tips["s-dev-o-yolo"], /^Auto-approve · Adds/);
  assert.match(h.tips["s-dev-o-safe"], /^Ask first · Adds no flags/);
  assert.ok(!h.labels.some(label => label.includes("Multiple account devs")));
  h.clicks["s-dev-default-gemini"]({}, h.cx);
  render();
  assert.equal(h.controls["s-dev-allow-gemini"].checked, true);
  assert.equal(h.controls["s-dev-allow-gemini"].disabled, true);
  assert.equal(h.controls["s-dev-allowed"].disabled, true);
  h.controls["s-dev-allowed"].on_change(false, h.cx);
  assert.equal(h.labels.filter(x => x === "Model").length, 1);
  assert.equal(h.labels.filter(x => x === "Account").length, 1);
  assert.ok(!h.labels.includes("Reasoning") && !h.labels.includes("Approvals"));
  h.controls["s-dev-allow-codex"].on_change(false, h.cx);
  h.controls["s-dev-allow-claude"].on_change(true, h.cx);
  h.clicks["s-lead-e-codex"]({}, h.cx);
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  assert.ok(h.closed, popup.error);
  const project = JSON.parse(h.files[state]).projects[space.folder];
  assert.equal(project.lead.engine, "codex");
  assert.equal(project.dev.engine, "gemini");
  assert.deepEqual(project.dev.engines, ["gemini", "claude"]);
  assert.equal(project.dev.account, "/old");
  assert.equal(project.dev.model, "custom");
  assert.deepEqual(project.dev.agents, {
    codex: { account: "/old", model: "custom", effort: "", mode: "yolo" },
    gemini: { mode: "yolo", command: "" },
  });
  const { view } = await h.main();
  view.renderBar(ui);
  h.controls["director-actions"].on_open_change(true, h.cx);
  view.renderBar(ui);
  assert.ok(!h.labels.some(label => label.includes("Codex leads")));
  assert.match(h.tips["director-swap"], /Codex leads · Gemini devs/);
  assert.match(h.tips["director-swap"], /Only Claude Code or Codex/);
  assert.equal(h.clicks["director-swap"], undefined);
  view.swapRoles(h.cx);
  assert.ok(!view.swapArmed);
  assert.equal(view.accessOf({ engine: "gemini", mode: "yolo" }), null);
  const files = h.init({ ...space, part: "files" });
  await h.drain();
  assert.match(files.sub.devTag({ address: "t5", labels: { "director.engine": "gemini" } }).tip, /Gemini/);
  await h.drain();
});

test("a shared engine follows the command and lead edits without saving the resolved folder", async () => {
  const h = host();
  h.engines = [{ key: "claude", name: "Claude", support: "full", installed: true, allowed: true, default: true,
    command_account: "/command", settings: { account: "/command" } }];
  h.files[state] = JSON.stringify({ projects: { "/project": { dev: { engine: "claude" } } } });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  popup.accounts = { claude: [{ dir: "/default", default: true, label: "Main" },
    { dir: "/command", label: "Work" }, { dir: "/other", label: "Other" }] };
  popup.renderSettings(ui);
  assert.ok(h.labels.includes("Same as lead · Work"));
  assert.equal(h.clicks["s-dev-account-trigger"], undefined);
  assert.equal(popup.teamAccount("claude", popup.draft), "/command");
  popup.draft.lead.account = "/other";
  popup.renderSettings(ui);
  assert.ok(h.labels.includes("Same as lead · Other"));
  assert.equal(popup.teamAccount("claude", popup.draft), "/other");
  await popup.saveRoles(popup.draft);
  assert.equal(JSON.parse(h.files[state]).projects[space.folder].dev.agents.claude.account, "");
});

test("Settings resolves defaults asynchronously per engine and effective account, without changing selections", async () => {
  const h = host(), calls = [];
  h.files[state] = JSON.stringify({ projects: { "/project": {
    lead: { engine: "codex", account: "/lead" },
    dev: { engine: "codex", agents: { codex: { account: "/extra" } } },
  } } });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  h.exec = (cmd, args) => {
    if (args[1] === "models") return { code: 0, stdout: '{"models":[]}' };
    if (cmd === "test") return { code: 0 };
    calls.push([...args]);
    const model_label = args[3] === "claude" ? "Opus 5.5" : args[5] === "/lead" ? "GPT Lead"
      : args[5] === "/extra" ? "GPT Extra" : "GPT Main";
    return { code: 0, stdout: JSON.stringify({ model_label, effort: args[5] === "/lead" ? "high" : "medium" }) };
  };
  const render = () => { h.labels.length = 0; popup.render(h.cx); return h.labels.filter(s => s.startsWith("Default (")); };
  const click = id => h.clicks[id]({}, h.cx);
  assert.deepEqual(render(), []);
  assert.ok(h.labels.includes("Default") && !h.labels.includes("default"));
  render();
  await h.drain();
  assert.ok(h.labels.includes("Same as lead · lead"));
  assert.deepEqual(calls, [
    ["/app/mods/director/bin/director-status", "defaults", "--engine", "codex", "--account", "/lead", "--json", "--no-identity"]]);
  assert.deepEqual(render(), ["Default (GPT Lead)", "Default (high)", "Default (GPT Lead)", "Default (high)"]);
  click("s-dev-multi");
  render();
  h.controls["s-dev-multi-ack"].on_change(true, h.cx);
  render();
  h.controls["s-dev-multi-allow"].on_change(true, h.cx);
  assert.deepEqual(render(), ["Default (GPT Lead)", "Default (high)"]);
  click("s-dev-agent-claude");
  render();
  await h.drain();
  assert.deepEqual(render(), ["Default (GPT Lead)", "Default (high)", "Default (Opus 5.5)", "Default (medium)"]);
  click("s-dev-agent-codex");
  assert.ok(render().includes("Default (GPT Extra)"));
  click("s-lead-e-claude");
  assert.ok(render().includes("Default (Opus 5.5)"));
  await h.drain();
  assert.equal(calls.length, 5);
  assert.equal(popup.draft.dev.agents.codex.model, "");
  assert.equal(popup.draft.lead.effort, "");
  assert.doesNotMatch(JSON.stringify(h.published), /GPT|Opus|\/extra/);
});

test("missing account folders use the engine default and failed lookups retry without blocking the dialog", async () => {
  const h = host(), calls = [];
  h.files[state] = JSON.stringify({ projects: { "/project": { lead: { account: "/missing" } } } });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  h.exec = (cmd, args) => {
    if (args[1] === "models") return { code: 0, stdout: '{"models":[]}' };
    if (cmd === "test") return { code: 1 };
    if (args[3] === "codex") return { code: 0, stdout: '{"model_label":null,"effort":"default"}' };
    calls.push(args[5]);
    return { code: 0, stdout: calls.length === 1 ? "invalid" : '{"model_label":"Opus","effort":"high"}' };
  };
  const render = () => { h.labels.length = 0; popup.render(h.cx); return h.labels; };
  render();
  await h.drain();
  assert.ok(render().includes("Default"));
  assert.ok(!h.labels.includes("Default (default)"));
  await h.drain();
  assert.deepEqual(calls, ["default"]);
  h.now += 31000;
  render();
  await h.drain();
  assert.ok(render().includes("Default (Opus)"));
  assert.equal(popup.draft.lead.account, "/missing");
  h.now += 181000;
  render();
  await h.drain();
  assert.deepEqual(calls, ["default", "default", "default"]);
});

test("restricted dev accounts stay saved and become available when the multi-account switch is enabled", async () => {
  const h = host();
  h.files[state] = JSON.stringify({ projects: { "/project": { dev: {
    engine: "codex", agents: { codex: { account: "/extra" } },
  } } } });
  h.files["/app/data/director/install.json"] = JSON.stringify({ version: "1.0.0" });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  popup.accounts = { codex: [{ dir: "/default", label: "Main", default: true }, { dir: "/extra", label: "devs@example.com" }] };
  const render = () => { h.labels.length = 0; popup.renderSettings(ui); return h.labels.join("\n"); };
  const click = id => h.clicks[id]({}, h.cx);
  assert.match(render(), /Main \(default\)[\s\S]*Saved account devs@example.com needs Multiple account devs. Using the default./);
  assert.ok(h.labels.includes("v1.0.0"));
  assert.ok(h.labels.includes("Multiple account devs (not recommended) ▸"));
  assert.ok(!h.labels.includes("I have read and understood"));
  assert.equal(popup.draft.dev.agents.codex.account, "/extra");
  click("s-dev-multi");
  assert.match(render(), /I have read and understood/);
  h.controls["s-dev-multi-ack"].on_change(true, h.cx);
  render();
  h.controls["s-dev-multi-allow"].on_change(true, h.cx);
  click("s-dev-multi");
  assert.doesNotMatch(render(), /Saved account|I have read and understood/);
  assert.ok(h.labels.includes("devs@example.com"));
  assert.ok(h.labels.includes("Multiple account devs · On (not recommended) ▸"));
});

test("full agents retain separate choices and enforce the account gate in both the picker and its callbacks", async () => {
  const h = host();
  const dev = { engine: "codex", engines: ["codex"], model: "custom", effort: "medium", mode: "safe", account: "/dev" };
  h.files[state] = JSON.stringify({ projects: { "/project": { lead: { account: "/lead" }, dev } } });
  h.files[config] = JSON.stringify({ models: { codex: ["custom", "small"] } });
  h.engines = [
    { key: "codex", name: "Codex", support: "full", installed: true, allowed: true, default: true },
    { key: "claude", name: "Claude", support: "full", installed: true, allowed: false,
      settings: { model: "haiku", mode: "yolo", effort: "low", account: "" } },
  ];
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  const accounts = ["default", "lead", "other"].map(label => ({ label, dir: "/" + label, default: label === "default" }));
  popup.accounts = { claude: accounts };
  h.exec = (_, args) => args[1] === "models" ? { code: 0, stdout: JSON.stringify(args[3] === "codex"
    ? { models: [], efforts: ["medium", "xhigh"] }
    : { models: [{ id: "sonnet" }], efforts: ["low", "max"] }) } : { code: 1 };
  const render = () => popup.renderSettings(ui, h.cx);
  const click = id => h.clicks[id]({}, h.cx);
  render();
  await h.drain();
  const resize = (width, height) => h.controls["director-settings"].on_size_change({ width, height }, h.cx);
  resize(1100, 900);
  render();
  assert.equal(h.controls["s-dev-list"].max_h, 680);
  for (const role of ["lead", "dev"]) assert.equal(h.controls[`s-${role}-account-field`].max_w, 360);
  click("s-dev-model-trigger");
  render();
  click("s-dev-model-2");
  click("s-dev-f-xhigh");
  click("s-dev-agent-claude");
  resize(540, 500);
  render();
  assert.equal(h.controls["s-dev-list"].max_h, 150);
  assert.equal(popup.draft.dev.agents.claude.model, "haiku");
  h.controls["s-dev-allowed"].on_change(true, h.cx);
  await h.drain();
  click("s-dev-model-trigger");
  render();
  click("s-dev-model-1");
  click("s-dev-f-max");
  click("s-dev-o-safe");
  assert.ok(h.labels.includes("Same as lead · lead"));
  assert.match(h.tips["s-dev-account-field"], /Allow multiple account devs/);
  assert.equal(popup.draft.dev.agents.claude.account, "");
  assert.equal(popup.teamAccount("claude", popup.draft), "/lead");
  assert.equal(h.controls["s-dev-multi-allow"], undefined);
  click("s-dev-multi");
  render();
  assert.equal(h.controls["s-dev-multi-allow"].disabled, true);
  h.controls["s-dev-multi-ack"].on_change(true, h.cx);
  render();
  h.controls["s-dev-multi-allow"].on_change(true, h.cx);
  render();
  click("s-dev-account-trigger");
  render();
  click("s-dev-account-1");
  assert.equal(popup.draft.dev.agents.claude.account, "default");
  assert.equal(popup.teamAccount("claude", popup.draft), "default");
  click("s-dev-account-trigger");
  render();
  click("s-dev-account-3");
  click("s-dev-agent-codex");
  render();
  click("s-save");
  await h.drain();
  assert.ok(h.closed, popup.error);
  const project = JSON.parse(h.files[state]).projects[space.folder];
  assert.deepEqual(project.dev.agents, {
    codex: { model: "small", effort: "xhigh", mode: "safe", account: "/dev" },
    claude: { model: "sonnet", effort: "max", mode: "safe", account: "/other" },
  });
  assert.equal(project.dev.engine, "codex");
  assert.deepEqual(project.dev.engines, ["codex", "claude"]);
  assert.equal(project.dev.multi_account.enabled, true);
  assert.equal(project.lead.account, "/lead");
  assert.equal(project.dev.model, "custom");
});

test("basic command overrides survive selection, clear to the redacted placeholder and stay local to the dialog", async () => {
  const h = host();
  h.files[state] = JSON.stringify({ projects: { "/project": { dev: {
    agents: { custom: { command: "old command", mode: "safe", extra: 7 } },
  } } } });
  h.engines = [
    { key: "codex", name: "Codex", support: "full", installed: true, allowed: true, default: true },
    { ...gemini, support: "basic", yolo_flags: ["--yolo"], settings: { mode: "safe", command: gemini.run } },
    { key: "custom", name: "Custom", installed: true, support: "basic", command: ["run", "--token", "<redacted>"] },
  ];
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  const render = () => { h.labels.length = 0; popup.renderSettings(ui); };
  const click = id => h.clicks[id]({}, h.cx);
  render();
  assert.equal(h.controls["s-dev-account"].disabled, true);
  assert.match(h.tips["s-dev-account-trigger"], /Allow multiple account devs/);
  click("s-dev-agent-gemini");
  render();
  assert.ok(h.labels.includes("Auto-approve adds --yolo"));
  const first = h.input;
  assert.equal(first.placeholder, "gemini --profile 'two words'");
  assert.equal(first.value(), "");
  assert.equal(popup.draft.dev.agents.gemini.mode, "safe");
  first.type("  A=value gemini --profile 'project one'  ");
  click("s-dev-o-yolo");
  click("s-dev-agent-custom");
  render();
  const second = h.input;
  assert.equal(second.value(), "old command");
  assert.match(second.placeholder, /redacted/);
  second.type("  ");
  click("s-dev-agent-gemini");
  render();
  assert.equal(h.input, first);
  click("s-apply");
  await h.drain();
  const project = JSON.parse(h.files[state]).projects[space.folder];
  assert.deepEqual(project.dev.agents.gemini, { mode: "yolo", command: "A=value gemini --profile 'project one'" });
  assert.deepEqual(project.dev.agents.custom, { mode: "safe", command: "", extra: 7 });
  assert.ok(!h.files[state].includes("redacted"));
  assert.ok(!JSON.stringify(h.published).includes("A=value"));
  assert.equal(h.shared["director.restart"].folder, space.folder);
  await popup.close(h.cx);
  assert.ok(first.released && second.released);
});

test("Settings applies a global accent live, ignores bad hex and restores orange without project writes", async () => {
  const h = host(), { view } = await h.main();
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  const click = id => h.clicks["s-accent-" + id]({}, h.cx);
  const input = popup.accentInput;
  assert.equal(input.value(), "#FF7952");
  const check = color => {
    popup.render(h.cx);
    assert.equal(h.shared["director.accent"], color);
    h.props = space;
    view.render(h.cx);
    assert.equal(h.controls["director-new-ticket"].bg, palette("dark", false, color).primary);
    h.props = { ...space, part: "settings" };
  };
  popup.render(h.cx);
  assert.equal(h.controls["s-accent-Orange"].aria_selected, true);
  click("Teal");
  check("#15B8AB");
  assert.equal(input.value(), "#15B8AB");
  input.type(" 00afF1 ");
  check("#00AFF1");
  for (const bad of ["#abc", "#abcdef00", "#12FG34", "", "##123456"]) {
    input.type(bad);
    check("#00AFF1");
    assert.equal(h.controls["s-accent-hex"].border_color, ui.danger);
  }
  h.clicks["s-cancel"]({}, h.cx);
  await popup.close(h.cx);
  assert.ok(input.released);
  const next = h.init({ ...space, folder: "/other", part: "settings" });
  await h.drain();
  next.render(h.cx);
  assert.equal(next.accentInput.value(), "#00AFF1");
  click("Orange");
  assert.equal(h.shared["director.accent"], "#FF7952");
  assert.equal(h.files[state], undefined);
  assert.equal(h.shared["director.restart"], undefined);
});

test("Project tag stays local to the main checkout, follows Settings save and fits both bars", async () => {
  const h = host();
  const other = { tag: "personal" };
  h.files[state] = JSON.stringify({ projects: { "/other": other, "/project": { extra: true } } });
  const { view } = await h.main();
  const open = async () => {
    const popup = h.init({ ...space, folder: "/linked", part: "settings" });
    await h.drain();
    popup.renderSettings(ui);
    return popup;
  };
  const click = id => h.clicks["s-" + id]({}, h.cx);
  for (const [before, after] of [["none", "work"], ["work", "personal"], ["personal", "none"]]) {
    const popup = await open();
    assert.equal(h.controls["s-tag-" + before].aria_selected, true);
    const original = h.files[state];
    click("tag-" + after);
    assert.equal(h.files[state], original);
    click("save");
    await h.drain();
    assert.ok(!popup.error, popup.error);
    const projects = JSON.parse(h.files[state]).projects;
    assert.equal(projects["/project"].tag, after === "none" ? undefined : after);
    assert.equal(projects["/project"].extra, true);
    assert.equal(projects["/linked"], undefined);
    assert.deepEqual(projects["/other"], other);
    await popup.close(h.cx);
    h.props = space;
    h.tick(200);
    await h.drain();
    const label = after === "work" ? "Work" : "Personal";
    for (const width of [1440, 680, 500]) {
      view.barWidth = width;
      h.labels.length = 0;
      view.renderBar(palette("light", false, "#FFFFFF"));
      if (width < 560) assert.equal(h.tips["director-title"].includes(label), after !== "none");
      else assert.equal(h.labels.includes(width < 960 ? label[0] : label), after !== "none");
    }
    assert.equal(h.shared["director.restart"], undefined);
  }
  const popup = await open();
  click("tag-work");
  h.files[state] = JSON.stringify({ projects: { "/project": { tag: "personal" } } });
  await assert.rejects(popup.saveRoles(popup.draft), /Project tag changed elsewhere/);
  h.git = () => ({ code: 0, stdout: "worktree /project\nbranch refs/heads/main\n\n" });
  publishBoard(h);
  const board = h.init({ ...space, part: "board" });
  await h.drain();
  assert.equal(board.board.tag, "personal");
  board.render(h.cx);
  assert.match(h.tips["director-project-tag"], /Personal/);
});

test("Settings validates, saves and clears the project dev limit without restarting", async () => {
  const h = host();
  const other = { dev: { max_concurrent: 7 } };
  h.files[state] = JSON.stringify({ projects: { "/project": { dev: { extra: true } }, "/other": other } });
  const { view } = await h.main();
  for (const [before, after] of [["", "4"], ["4", ""]]) {
    const popup = h.init({ ...space, part: "settings" });
    await h.drain();
    popup.renderSettings(ui);
    assert.ok(h.labels.includes("Max concurrent devs"));
    const input = popup.devLimitInput;
    assert.equal(input.value(), before);
    const save = async text => {
      input.type(text);
      h.now++;
      h.clicks["s-save"]({}, h.cx);
      await h.drain();
    };
    const initial = h.files[state];
    for (const invalid of ["0", "-1", "1.5", "1e2", "abc", "9007199254740992"]) {
      await save(invalid);
      assert.match(popup.error, /positive whole number/);
      assert.equal(h.files[state], initial);
    }
    await save(after);
    assert.ok(!popup.error, popup.error);
    const projects = JSON.parse(h.files[state]).projects;
    assert.deepEqual(projects["/other"], other);
    assert.equal(projects["/project"].dev.max_concurrent, after ? 4 : undefined);
    assert.equal(projects["/project"].dev.extra, true);
    assert.equal(h.shared["director.restart"], undefined);
    await popup.close(h.cx);
    assert.ok(input.released);
    h.props = space;
    h.tick(200);
    await h.drain();
    h.labels.length = 0;
    view.renderBar(ui);
    assert.equal(h.labels.includes("0/4 devs"), Boolean(after));
    if (after) {
      h.clicks["director-dev-slots"]({}, h.cx);
      assert.equal(h.overlay.props.part, "settings");
    }
  }
});

test("trying the other lead engine and coming back keeps the saved model, effort and account", async () => {
  const h = host();
  const lead = { engine: "claude", model: "opus", effort: "high", account: "/work", mode: "safe" };
  h.files[state] = JSON.stringify({ projects: { "/project": { lead } } });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  popup.renderSettings(ui);
  h.clicks["s-lead-e-codex"]({}, h.cx);
  const { engine, model, effort, account } = popup.draft.lead;
  assert.deepEqual([engine, model, effort, account], ["codex", "", "", ""], "nothing migrates to another engine");
  h.clicks["s-lead-e-claude"]({}, h.cx);
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  assert.ok(!popup.error, popup.error);
  assert.deepEqual(JSON.parse(h.files[state]).projects["/project"].lead, lead);
});

test("Settings picks its columns from the width at the current zoom", async () => {
  const h = host();
  h.files[state] = JSON.stringify({ projects: { "/project": {} } });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  popup.renderSettings(ui);
  const layout = (zoom, width) => {
    h.zoom = zoom;
    h.controls["director-settings"].on_size_change({ width, height: 800 * zoom }, h.cx);
    let columns = "one column";
    const list = popup.agentList.bind(popup);
    popup.agentList = (t, dev, stacked) => { if (stacked) columns = "stacked"; return list(t, dev, stacked); };
    h.widths = [];
    popup.renderSettings(ui);
    delete popup.agentList;
    return h.widths.includes(426) ? "two columns" : columns;
  };
  // Narrow window, demo and a maximized window at 0.56, then the same logical widths at other zooms.
  for (const [zoom, width, expected] of [[1, 900, "one column"], [1, 1040, "two columns"], [1, 600, "stacked"],
    [0.8, 860, "two columns"], [0.8, 700, "one column"], [0.56, 614, "two columns"], [0.56, 360, "stacked"], [1.5, 1100, "one column"]])
    assert.equal(layout(zoom, width), expected, `${width} px at ${zoom}`);
});

test("a failed reload keeps the open Settings form and its edits, then retries by itself", async () => {
  const h = host();
  h.files[state] = JSON.stringify({ projects: { "/project": {} } });
  const popup = h.init({ ...space, part: "settings" });
  const poll = h.timers.findLast(t => t.ms === 500);
  const render = () => { h.labels.length = 0; popup.renderSettings(ui); return h.labels.join("\n"); };
  const tick = async () => { h.now += 500; poll.fn(h.cx); await h.drain(); };
  await h.drain();
  render();
  h.clicks["s-lead-o-safe"]({}, h.cx);
  const good = h.files[state];
  h.files[state] = "{";
  h.shared["director.settings.rev"] = 50000;
  await tick();
  assert.match(render(), /Cannot read or parse state\.json/);
  assert.doesNotMatch(render(), /Lead paused/);
  assert.ok(h.labels.includes("Save"));
  h.files[state] = JSON.stringify({ projects: { "/project": { dev: { max_concurrent: 0 } } } });
  for (let i = 0; i < 6; i++) await tick();
  assert.match(render(), /leave it empty\. Your edits are kept/);
  h.files[state] = good;
  for (let i = 0; i < 6; i++) await tick();
  assert.doesNotMatch(render(), /Cannot read/);
  assert.equal(popup.draft.lead.mode, "safe");
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  assert.equal(JSON.parse(h.files[state]).projects["/project"].lead.mode, "safe");
});

test("without the engine list Settings still saves the lead and tag, and Retry brings the devs back", async () => {
  const h = host();
  const dev = { engine: "claude", max_concurrent: 3, extra: true };
  h.files[state] = JSON.stringify({ projects: { "/project": { dev } } });
  h.engines = [];
  const popup = h.init({ ...space, part: "settings" });
  const render = () => { h.labels.length = 0; popup.renderSettings(ui); return h.labels.join("\n"); };
  render();
  await h.drain();
  assert.match(render(), /Cannot list dev engines/);
  assert.ok(h.labels.includes("Tech lead") && h.labels.includes("Project tag"));
  assert.ok(!h.labels.includes("Max concurrent devs"));
  h.clicks["s-tag-work"]({}, h.cx);
  h.clicks["s-lead-integration-push"]({}, h.cx);
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  assert.ok(!popup.error, popup.error);
  assert.deepEqual(JSON.parse(h.files[state]).projects["/project"], { dev, tag: "work", lead: { integration: "push" } });
  h.clicks["s-lead-o-safe"]({}, h.cx);
  delete h.engines;
  h.clicks["s-retry"]({}, h.cx);
  await h.drain();
  assert.doesNotMatch(render(), /Cannot list/);
  assert.equal(popup.devLimitInput.value(), "3");
  assert.equal(popup.draft.lead.mode, "safe", "Retry keeps unsaved lead edits");
  assert.equal(h.engineCall.opts.timeout, 20000);
});

test("changing the lead engine without the agent list keeps the agents devs may use", async () => {
  const save = async (project, config, { list = "failed", engine = "codex" } = {}) => {
    const h = host();
    h.files["/app/data/director/config.json"] = JSON.stringify(config || {});
    h.files[state] = JSON.stringify({ projects: { "/project": project } });
    if (list === "failed") h.engines = () => ({ code: 1, stdout: "" });
    const popup = h.init({ ...space, part: "settings" });
    await h.drain();
    popup.renderSettings(ui);
    h.clicks[`s-lead-e-${engine}`]({}, h.cx);
    h.clicks["s-save"]({}, h.cx);
    await h.drain();
    assert.ok(!popup.error, popup.error);
    return JSON.parse(h.files[state]).projects["/project"];
  };
  // Without a saved list, director-dev allows the default and the lead's own engine.
  for (const [project, config, expected] of [
    [{}, null, { engines: ["codex", "claude"] }],
    [{ lead: { engine: "claude" }, dev: { engine: "codex", max_concurrent: 3 } }, null, { engine: "codex", max_concurrent: 3, engines: ["codex", "claude"] }],
    [{ dev: { engine: "pi" } }, null, { engine: "pi", engines: ["pi", "claude"] }],
    [{}, { roles: { lead: "claude", dev: "claude" } }, { engines: ["claude"] }], // no new permission for Codex
  ]) {
    const saved = await save(project, config);
    assert.equal(saved.lead.engine, "codex");
    assert.deepEqual(saved.dev, expected, JSON.stringify(project));
  }
  // Nothing to keep when the permission does not follow the lead's engine, or when that engine stays.
  for (const dev of [{ engine: "codex", engines: ["codex"] }, { engine: "codex", lead_as_dev: false },
    { engine: "codex", multi_account: { enabled: true, ack_at: "2026-01-01" } }])
    assert.deepEqual((await save({ dev })).dev, dev);
  assert.equal((await save({}, null, { engine: "claude" })).dev, undefined);
  // The list can arrive while the first save writes. The next save is no conflict.
  const second = host();
  second.files[state] = JSON.stringify({ projects: { "/project": {} } });
  second.engines = () => ({ code: 1, stdout: "" });
  const dialog = second.init({ ...space, part: "settings" });
  await second.drain();
  dialog.renderSettings(ui);
  second.clicks["s-lead-e-codex"]({}, second.cx);
  second.controls["s-auto-issue"].on_change(true, second.cx);
  second.issueFails = true;
  delete second.engines;
  let loading;
  second.exec = cmd => { if (cmd === "mkdir") loading ??= dialog.loadEngines(second.cx); };
  second.clicks["s-save"]({}, second.cx);
  await second.drain();
  await loading;
  assert.ok(dialog.engines && /Could not save Auto issue/.test(dialog.error));
  second.issueFails = false;
  dialog.renderSettings(ui);
  second.clicks["s-save"]({}, second.cx);
  await second.drain();
  assert.ok(!dialog.error, dialog.error);
  assert.deepEqual([...JSON.parse(second.files[state]).projects["/project"].dev.engines].sort(), ["claude", "codex"]);
  // The same choice with the list saves the same permission.
  assert.deepEqual([...(await save({}, null, { list: "shown" })).dev.engines].sort(), ["claude", "codex"]);
});

test("Settings that could not load offers Retry instead of a dead end", async () => {
  const h = host();
  h.files[state] = "{";
  const popup = h.init({ ...space, part: "settings" });
  const render = () => { h.labels.length = 0; popup.renderSettings(ui); return h.labels.join("\n"); };
  await h.drain();
  assert.match(render(), /Cannot read or parse state\.json/);
  h.files[state] = JSON.stringify({ projects: {} });
  h.clicks["s-retry"]({}, h.cx);
  await h.drain();
  assert.doesNotMatch(render(), /Cannot read/);
  assert.ok(h.labels.includes("Max concurrent devs"));
});

test("a failed Auto issue save says that the other settings were saved and the lead was not restarted", async () => {
  const h = host();
  h.files[state] = JSON.stringify({ projects: { "/project": {} } });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  popup.renderSettings(ui);
  h.clicks["s-lead-integration-push"]({}, h.cx);
  h.controls["s-auto-issue"].on_change(true, h.cx);
  h.issueFails = true;
  h.clicks["s-apply"]({}, h.cx);
  await h.drain();
  assert.equal(JSON.parse(h.files[state]).projects["/project"].lead.integration, "push");
  assert.equal(popup.error, "Settings saved. Could not save Auto issue. The lead was not restarted.");
  assert.equal(h.shared["director.restart"], undefined);
  assert.ok(!h.closed);
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  assert.equal(popup.error, "Settings saved. Could not save Auto issue.");
  h.issueFails = false;
  h.clicks["s-apply"]({}, h.cx);
  await h.drain();
  assert.ok(h.closed && h.shared["director.restart"]);
});

test("a value set back after a save where only Auto issue failed is written, not taken for unchanged", async () => {
  const start = { tag: "work", lead: { engine: "claude", mode: "yolo", integration: "ask" }, dev: { engine: "codex", engines: ["codex"], max_concurrent: 2 } };
  const open = async () => {
    const h = host();
    h.files[state] = JSON.stringify({ projects: { "/project": start } });
    const popup = h.init({ ...space, part: "settings" });
    await h.drain();
    popup.renderSettings(ui);
    h.controls["s-auto-issue"].on_change(true, h.cx);
    h.issueFails = true;
    const save = async () => { popup.renderSettings(ui); h.clicks["s-save"]({}, h.cx); await h.drain(); };
    return { h, popup, save, disk: () => JSON.parse(h.files[state]).projects["/project"],
      click: id => { popup.renderSettings(ui); h.clicks[id]({}, h.cx); } };
  };
  const partly = "Settings saved. Could not save Auto issue.";
  for (const reload of [false, true]) {
    const { h, popup, save, disk, click } = await open();
    for (const id of ["s-lead-integration-push", "s-lead-o-safe", "s-tag-personal"]) click(id);
    popup.devLimitInput.set_value("5");
    popup.draft.dev.agents.codex.mode = "safe";
    await save();
    assert.equal(popup.error, partly);
    const first = disk();
    assert.deepEqual([first.lead.integration, first.lead.mode, first.tag, first.dev.max_concurrent, first.dev.agents.codex.mode],
      ["push", "safe", "personal", 5, "safe"]);
    if (reload) { h.now += 500; h.tick(500); await h.drain(); }
    // Back to the values the dialog opened with.
    for (const id of ["s-lead-integration-ask", "s-lead-o-yolo", "s-tag-work"]) click(id);
    popup.devLimitInput.set_value("2");
    popup.draft.dev.agents.codex.mode = "yolo";
    h.issueFails = false;
    await save();
    assert.ok(!popup.error, popup.error);
    assert.ok(h.closed);
    const { lead, dev, tag } = disk();
    assert.deepEqual([lead.integration, lead.mode, tag, dev.max_concurrent, dev.agents.codex.mode], ["ask", "yolo", "work", 2, "yolo"], `reload ${reload}`);
  }
  // Several values in a row, including a grant that is removed from the file when off, are no conflict.
  const { popup, save, disk } = await open();
  for (const [branches, engine] of [[true, "codex"], [false, "claude"], [true, "codex"], [false, "claude"]]) {
    popup.draft.lead.branches = branches;
    popup.draft.lead.engine = engine;
    await save();
    assert.equal(popup.error, partly);
    assert.deepEqual([disk().lead.branches, disk().lead.engine], [branches, engine]);
  }
});

test("a choice made while Save is writing stays unsaved and goes with the next save", async () => {
  const h = host();
  h.files[state] = JSON.stringify({ projects: { "/project": {} } });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  popup.renderSettings(ui);
  h.clicks["s-lead-integration-push"]({}, h.cx);
  h.clicks["s-tag-work"]({}, h.cx);
  h.controls["s-auto-issue"].on_change(true, h.cx);
  h.issueFails = true;
  // "mkdir" runs after the values are merged and before the file is written.
  h.exec = cmd => {
    if (cmd !== "mkdir" || h.edited) return;
    h.edited = true;
    popup.draft.lead.integration = "ask";
    popup.tagDraft = "none";
  };
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  assert.ok(h.edited);
  const disk = () => JSON.parse(h.files[state]).projects["/project"];
  assert.deepEqual([disk().lead.integration, disk().tag], ["push", "work"]);
  h.issueFails = false;
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  assert.deepEqual([disk().lead.integration, disk().tag], ["ask", undefined]);
});

test("Save shows its progress, ignores a second click and offers itself again after an error", async () => {
  const h = host();
  h.files[state] = JSON.stringify({ projects: { "/project": {} } });
  const popup = h.init({ ...space, part: "settings" });
  const render = () => { h.labels.length = 0; for (const id of ["s-save", "s-apply", "s-cancel"]) delete h.clicks[id]; popup.renderSettings(ui); };
  await h.drain();
  render();
  h.clicks["s-lead-integration-push"]({}, h.cx);
  const save = h.clicks["s-save"], writes = () => h.writes.filter(([path]) => path === state).length;
  save({}, h.cx);
  save({}, h.cx);
  render();
  assert.ok(h.labels.includes("Saving…"));
  for (const id of ["s-save", "s-apply", "s-cancel"]) assert.equal(h.clicks[id], undefined, id);
  h.conflict = true;
  await h.drain();
  assert.equal(writes(), 1);
  assert.equal(popup.error, "changed");
  render();
  assert.ok(h.labels.includes("Save"));
  h.conflict = false;
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  assert.ok(!popup.error, popup.error);
  assert.equal(JSON.parse(h.files[state]).projects["/project"].lead.integration, "push");
});

test("Save merges once more when only another project was written meanwhile", async () => {
  const h = host();
  h.files[state] = JSON.stringify({ projects: { "/project": { extra: 1 } } });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  popup.renderSettings(ui);
  h.clicks["s-lead-integration-push"]({}, h.cx);
  const between = project => {
    let once = true;
    h.exec = cmd => {
      if (cmd === "mkdir" && once) {
        once = false;
        h.files[state] = JSON.stringify({ projects: { "/project": project, "/other": { tag: "work" } } });
      }
      return { code: 0, stdout: "{}" };
    };
  };
  between({ extra: 2 });
  await assert.rejects(popup.saveRoles(popup.draft), /changed/, "this project changed: nothing is merged unseen");
  between({ extra: 2 });
  h.files[state] = JSON.stringify({ projects: { "/project": { extra: 2 } } });
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  assert.ok(!popup.error, popup.error);
  const { "/project": project, "/other": other } = JSON.parse(h.files[state]).projects;
  assert.equal(project.lead.integration, "push");
  assert.equal(project.extra, 2);
  assert.deepEqual(other, { tag: "work" });
});

test("Settings saves Spread load for this project only, and keeps it on reopen", async () => {
  const h = host();
  const other = { dev: { max_concurrent: 7 } };
  h.files[state] = JSON.stringify({ projects: { "/project": { dev: { spread_load: "yes" } }, "/other": other } });
  await h.main();
  for (const [before, after, saved] of [[true, true, "yes"], [true, false, false], [false, false, false],
    [false, true, undefined], [true, true, undefined]]) {
    const popup = h.init({ ...space, part: "settings" });
    await h.drain();
    popup.renderSettings(ui);
    assert.ok(h.labels.includes("Spread load across providers"));
    assert.equal(h.controls["s-dev-spread-load"].checked, before);
    h.controls["s-dev-spread-load"].on_change(after, h.cx);
    h.now++;
    h.clicks["s-save"]({}, h.cx);
    await h.drain();
    assert.ok(!popup.error, popup.error);
    const projects = JSON.parse(h.files[state]).projects;
    assert.deepEqual(projects["/other"], other);
    assert.equal(projects["/project"].dev.spread_load, saved);
    assert.equal(h.shared["director.restart"], undefined);
    await popup.close(h.cx);
  }
});

test("Settings converts legacy auto only for the current project on unrelated edits", async () => {
  const keys = Object.keys(decisionLabels);
  const mixed = Object.fromEntries(keys.slice(1).filter(k => k !== "repo_changes").map((k, i) => [k, i % 2 === 0]));
  const other = { lead: { integration: "auto" } };
  const defaults = { lead: { integration: "auto", decisions: mixed } };
  for (const [lead, expected] of [
    [undefined, {}],
    [{ decisions: { product: false } }, { decisions: { product: false } }],
    [{ integration: "auto", decisions: mixed }, { integration: "push", decisions: { ...mixed, product: true, repo_changes: true } }],
    [{ integration: "auto", decisions: { repo_changes: false } },
      { integration: "push", decisions: { product: true, repo_changes: false } }],
    [{ integration: "push" }, { integration: "push" }],
  ]) {
    const h = host();
    const data = { defaults, projects: { "/project": lead && { lead }, "/other": other } };
    h.files[state] = JSON.stringify(data);
    const popup = h.init({ ...space, part: "settings" });
    await h.drain();
    assert.equal(h.files[state], JSON.stringify(data), "read only");
    assert.equal(popup.draft.lead.integration, expected.integration ?? "ask");
    assert.deepEqual(structuredClone(popup.draft.lead.decisions), expected.decisions);
    popup.draft.lead.watch = false;
    await popup.saveRoles(popup.draft);
    const saved = JSON.parse(h.files[state]);
    assert.deepEqual(saved.projects["/other"], other);
    assert.deepEqual(saved.defaults, defaults);
    assert.deepEqual(saved.projects["/project"].lead, { ...expected, watch: false });
    await popup.loadSettings();
    assert.deepEqual(structuredClone(popup.roles().lead.decisions), expected.decisions);
  }
});

test("an unsaved Settings choice retains conflict protection after a bar change", async () => {
  const h = host();
  const { view } = await h.main();
  const settings = h.init({ ...space, part: "settings" });
  await h.drain();
  settings.renderSettings(ui);
  h.clicks["s-lead-integration-push"]({}, h.cx);
  view.renderBar(ui);
  h.controls["director-integrations"].on_open_change(true, h.cx);
  view.renderBar(ui);
  h.clicks["director-integration-merge"]({}, h.cx);
  await h.drain();
  h.tick(500, 2);
  await h.drain();
  assert.equal(settings.draft.lead.integration, "push");
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  assert.match(settings.error, /Tech lead · Integration changed elsewhere/);
  assert.deepEqual(JSON.parse(h.files[state]).projects["/project"], { lead: { integration: "merge" } });
});

test("Branches and PR/MR save from the bar and Settings, for this project only", async () => {
  const h = host();
  const lead = { engine: "claude", integration: "push", extra: 7, merge_requests: "yes" };
  const other = { lead: { branches: true } };
  h.files[state] = JSON.stringify({ projects: { "/project": { lead }, "/other": other } });
  const { view } = await h.main();
  view.restartLead = () => assert.fail("Branches restarted the lead");
  const settings = h.init({ ...space, part: "settings" });
  await h.drain();
  const render = () => {
    h.labels.length = 0;
    view.renderBar(ui, h.cx);
    return h.labels;
  };
  const saved = () => JSON.parse(h.files[state]).projects;
  const open = () => { h.controls["director-integrations"].on_open_change(true, h.cx); render(); };
  const check = async (id, value) => {
    h.controls[id].on_change(value, h.cx);
    h.now++;
    await h.drain();
    render();
  };
  assert.ok(render().includes("Integration · Auto push ▾"));
  open();
  assert.equal(h.controls["director-branches"].checked, false);
  assert.equal(h.controls["director-merge-requests"].disabled, true);
  h.controls["director-merge-requests"].on_change(true, h.cx);
  await h.drain();
  assert.equal(saved()["/project"].lead.merge_requests, "yes", "a disabled checkbox changes nothing");

  await check("director-branches", true);
  assert.equal(saved()["/project"].lead.branches, true);
  assert.ok(h.labels.includes("Integration · Auto push + Branches ▾"));
  assert.match(h.tips["director-integration"], /feature branch and pushes it/);
  assert.match(h.tips["director-integration-merge"], /local feature branch/);
  assert.equal(h.controls["director-merge-requests"].disabled, false);
  await check("director-merge-requests", true);
  assert.deepEqual(saved()["/project"].lead, { ...lead, branches: true, merge_requests: true });
  assert.ok(h.labels.includes("Integration · Auto push + PR ▾"));
  assert.match(h.tips["director-integration"], /opens the PR\/MR/);

  // The open Settings dialog follows, then saves its own change.
  h.tick(500, 2);
  await h.drain();
  settings.renderSettings(ui);
  assert.equal(h.controls["s-lead-branches"].checked, true);
  assert.equal(h.controls["s-lead-merge-requests"].checked, true);
  h.controls["s-lead-branches"].on_change(false, h.cx);
  settings.renderSettings(ui);
  assert.equal(h.controls["s-lead-merge-requests"].checked, false);
  assert.equal(h.controls["s-lead-merge-requests"].disabled, true);
  h.now++;
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  assert.ok(!settings.error, settings.error);
  assert.equal(saved()["/project"].lead.branches, undefined);
  assert.equal(saved()["/project"].lead.merge_requests, true, "kept, without effect until Branches is back");
  assert.equal(saved()["/project"].lead.extra, 7);
  assert.deepEqual(saved()["/other"], other);
  assert.equal(h.shared["director.restart"], undefined);
});

test("Settings shows Ask for missing or invalid lead integration", async () => {
  for (const integration of [undefined, "AUTO", ["auto"], null]) {
    const h = host();
    h.files[state] = JSON.stringify({ projects: { "/project": { lead: { integration } } } });
    const popup = h.init({ ...space, part: "settings" });
    await h.drain();
    popup.renderSettings(ui);
    assert.equal(h.controls["s-lead-integration-ask"].aria_selected, true);
    assert.ok(h.labels.includes("The lead merges reviewed work locally when checks pass, then asks before pushing."));
  }
});

test("Save changes only this project's integration and keeps the lead running", async () => {
  const h = host();
  const lead = { engine: "claude", model: "sonnet", effort: "high", mode: "safe", account: "/lead", extra: 7 };
  const dev = { engine: "codex", engines: ["codex"], agents: { codex: { mode: "safe" } } };
  const projects = { "/project": { lead, dev }, "/other": { lead: { integration: "push" } } };
  h.files[state] = JSON.stringify({ projects });
  const { view } = await h.main();
  view.restartLead = () => assert.fail("Save restarted the lead");
  for (const integration of ["merge", "push", "ask"]) {
    const popup = h.init({ ...space, part: "settings" });
    await h.drain();
    popup.renderSettings(ui);
    assert.equal(h.controls[`s-lead-integration-${lead.integration ?? "ask"}`].aria_selected, true);
    h.clicks[`s-lead-integration-${integration}`]({}, h.cx);
    popup.renderSettings(ui);
    assert.equal(h.controls["s-lead-integration-auto"], undefined);
    assert.ok(h.labels.some(x => x.includes("sensitive actions") && x.includes("Decisions menu")));
    h.now++;
    h.clicks["s-save"]({}, h.cx);
    await h.drain();
    lead.integration = integration;
    assert.deepEqual(JSON.parse(h.files[state]), { projects });
    assert.equal(h.shared["director.restart"], undefined);
    h.props = space;
    h.tick(200);
    await h.drain();
    assert.equal(view.roles().lead.integration, integration);
  }
});

test("agent edits merge by field, preserve unknowns and reject competing edits", async () => {
  const h = host();
  const save = codex => { h.files[state] = JSON.stringify({ projects: { "/project": { dev: {
    engine: "codex", engines: ["codex"], model: "legacy", account: "/old", mode: "safe",
    agents: { codex, future: { extra: 17 } },
  } } } }); };
  save({ effort: "low" });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  h.exec = (_, args) => args[1] === "models" ? { code: 0, stdout: '{"models":[],"efforts":["high"]}' } : { code: 1 };
  popup.renderSettings(ui, h.cx);
  await h.drain();
  popup.renderSettings(ui, h.cx);
  const agent = popup.draft.dev.agents.codex;
  assert.equal(agent.model, "");
  assert.equal(agent.account, "");
  assert.equal(agent.mode, "safe");
  h.clicks["s-dev-f-high"]({}, h.cx);
  save({ effort: "medium" });
  await assert.rejects(popup.saveRoles(popup.draft), /Dev team · Codex · Reasoning changed elsewhere/);
  save({ effort: "low", model: "external", flag: true });
  await popup.saveRoles(popup.draft);
  assert.deepEqual(JSON.parse(h.files[state]).projects[space.folder].dev.agents,
    { codex: { effort: "high", model: "external", flag: true }, future: { extra: 17 } });
});

test("the first save records the CLI's inherited default and effective legacy permissions without touching other fields", async () => {
  const h = host();
  h.files[config] = JSON.stringify({ roles: { dev: "gemini" }, engines: { gemini: { command: "gemini --yolo" } } });
  h.files[state] = JSON.stringify({ projects: { "/project": { dev: { lead_as_dev: true }, extra: 7 } } });
  h.engines = [
    { key: "claude", name: "Claude Code", support: "full", installed: true, allowed: true },
    { key: "codex", name: "Codex", support: "full", installed: false, allowed: false },
    { ...gemini, support: "basic", allowed: true, default: true },
  ];
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  popup.renderSettings(ui);
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  assert.deepEqual(JSON.parse(h.files[state]).projects[space.folder],
    { dev: { lead_as_dev: true, engine: "gemini", engines: ["claude", "gemini"],
      agents: { gemini: { mode: "yolo", command: "" } } }, extra: 7 });
  h.labels.length = 0;
  popup.devBanner(palette("dark"), { address: "t5", status: "working" }, { engine: "other", engine_name: "Other CLI", mode: "yolo" });
  assert.ok(h.labels.some(label => label.endsWith("Other CLI")) && h.tooltips.some(tip => tip.includes("Mode: Auto-approve\nReported mode")));
  assert.ok(!h.labels.includes("Bypass permissions") && !h.labels.includes("default model"));
});

test("an explicit allow list wins over multi-account, conflicts are rejected and Swap leaves it with devs", async () => {
  const h = host();
  const dev = { engine: "codex", engines: [], lead_as_dev: true, multi_account: { enabled: true, ack_at: "yes" } };
  const save = engines => { h.files[state] = JSON.stringify({ projects: { "/project": { dev: { ...dev, engines } } } }); };
  save([]);
  h.engines = ["codex", "claude"].map(key => ({ key, name: key, support: "full", installed: true,
    allowed: key === "codex", default: key === "codex" }));
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  popup.renderSettings(ui);
  assert.equal(h.controls["s-dev-allow-claude"].checked, false);
  assert.equal(h.controls["s-dev-allow-codex"].checked, true);
  h.controls["s-dev-allow-claude"].on_change(true, h.cx);
  save(["pi"]);
  await assert.rejects(popup.saveRoles(popup.draft), /Dev team · Allowed agents changed elsewhere/);
  const { view } = await h.main();
  view.restartLead = () => {};
  view.swapRoles(h.cx);
  view.swapRoles(h.cx);
  await h.drain();
  const project = JSON.parse(h.files[state]).projects[space.folder];
  assert.equal(project.lead.engine, "codex");
  assert.equal(project.dev.engine, "claude");
  assert.deepEqual(project.dev.engines, ["pi"]);
  assert.equal(project.lead.engines, undefined);
});

test("Antigravity: the catalog alias is agy, with agy models, its efforts and modes, one account and its sign-in", async () => {
  const h = host();
  h.files[state] = JSON.stringify({ projects: { "/project": { dev: { engine: "codex", engines: ["codex", "antigravity"],
    agents: { antigravity: { model: "model-a-low", mode: "safe" } } } } } });
  h.engines = [
    { key: "codex", name: "Codex", support: "full", installed: true, allowed: true, default: true },
    { key: "agy", name: "Antigravity", support: "full", installed: true, allowed: true,
      settings: { model: "model-a-low", effort: "", mode: "safe", account: "" } },
  ];
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  const calls = [];
  h.exec = (cmd, args) => {
    if (cmd === "test") return { code: 0 };
    calls.push(args.slice(1, 4));
    if (args[1] === "models") {
      assert.ok(args.includes("--refresh") && args.includes("--details"));
      return { code: 0, stdout: JSON.stringify({ source: "agy", efforts: ["none", "low", "high", "max"],
        models: [{ id: "model-a-high", label: "Model A (High)" }, { id: "model-a-low", label: "Model A (Low)" }] }) };
    }
    return { code: 0, stdout: JSON.stringify({ model_label: "Model A (High)", effort: "high", auth: "Signed in with Google",
      account: { dir: "/home/test/.gemini/antigravity-cli", label: "user@example.com", default: true } }) };
  };
  const render = () => { h.labels.length = 0; popup.render(h.cx); return h.labels; };
  const click = id => h.clicks[id]({}, h.cx);
  assert.deepEqual([...popup.draft.dev.engines], ["codex", "agy"]);
  assert.equal(popup.draft.dev.agents.agy.model, "model-a-low");
  render();
  click("s-dev-agent-agy");
  // The saved model shows (by id) while the list loads; nothing waits on agy.
  assert.ok(render().includes("model-a-low"));
  assert.ok(h.labels.includes("Loading agy models…"));
  await h.drain();
  render();
  click("s-dev-model-trigger");
  const labels = render();
  for (const label of ["Default (Model A (High))", "Model A", "low",
    "user@example.com", "· one account", "Signed in with Google", "Models from agy models."])
    assert.ok(labels.includes(label), label);
  assert.equal(h.controls["s-dev-model-1"].aria_selected, true);
  assert.equal(h.controls["s-dev-model-2"], undefined);
  assert.equal(h.controls["s-dev-effort"].role, "slider");
  assert.equal(h.clicks["s-dev-f-none"], undefined);
  assert.equal(h.clicks["s-dev-f-max"], undefined);
  assert.ok(!labels.some(l => l.startsWith("Multiple account devs")));
  assert.equal(h.clicks["s-dev-account-trigger"], undefined);
  assert.match(h.tips["s-dev-o-yolo"], /^Skip permissions · --dangerously-skip-permissions/);
  assert.match(h.tips["s-dev-o-safe"], /^Agent mode · /);
  assert.deepEqual(calls.filter(c => c[0] === "models" && c[2] === "agy").map(c => [...c]), [["models", "--engine", "agy"]]);
  assert.equal(h.clicks["s-lead-e-agy"], undefined, "Antigravity cannot lead");
  click("s-dev-model-1");
  h.controls["s-dev-effort"].on_key_down({ key: "right" }, h.cx);
  assert.ok(render().includes("high"));
  assert.equal(popup.draft.dev.agents.agy.model, "model-a-high");
  click("s-dev-f-low");
  assert.equal(popup.draft.dev.agents.agy.model, "model-a-low");
  click("s-dev-f-high");
  click("s-dev-o-yolo");
  render();
  click("s-save");
  await h.drain();
  assert.ok(h.closed, popup.error);
  const dev = JSON.parse(h.files[state]).projects["/project"].dev;
  assert.deepEqual(dev.agents.agy, { model: "model-a-high", effort: "", mode: "yolo", account: "" });
  assert.equal(dev.engine, "codex");
});

test("Antigravity model list settles on failure, empty output and timeout instead of staying on Loading", async () => {
  const runCase = async (reply) => {
    const h = host();
    h.files[state] = JSON.stringify({ projects: { "/project": { dev: { engine: "agy", engines: ["agy"] } } } });
    h.engines = [{ key: "agy", name: "Antigravity", support: "full", installed: true, allowed: true, default: true,
      settings: { model: "", effort: "", mode: "safe", account: "" } }];
    const popup = h.init({ ...space, part: "settings" });
    await h.drain();
    h.exec = (_cmd, args) => args[1] === "models" ? reply() : { code: 1, stdout: "" };
    const render = () => { h.labels.length = 0; popup.render(h.cx); return [...h.labels]; };
    assert.ok(render().includes("Loading agy models…"));
    await h.drain();
    return render();
  };
  const failed = await runCase(() => ({ code: 1, stdout: "" }));
  assert.ok(failed.includes("Could not load agy models."));
  assert.ok(!failed.includes("Loading agy models…"));
  const badJson = await runCase(() => ({ code: 0, stdout: "not json" }));
  assert.ok(badJson.includes("Could not load agy models."));
  assert.ok(!badJson.includes("Loading agy models…"));
  const rejected = await runCase(() => { throw new Error("timeout"); });
  assert.ok(rejected.includes("Could not load agy models."));
  assert.ok(!rejected.includes("Loading agy models…"));
  const empty = await runCase(() => ({ code: 0, stdout: '{"models":[]}' }));
  assert.ok(empty.includes("No models returned by agy models."));
  assert.ok(!empty.includes("Loading agy models…"));
});

test("UiTest harness forwards cx to Director.render so Settings spawns defaults and agy models", () => {
  const uitest = readFileSync(new URL("../scripts/ui-sandbox-lib/uitest/main.js", import.meta.url), "utf8")
    .replace(/^import .*$/gm, "").replace("export default class", "class");
  const seen = [];
  class Director { render(cx) { seen.push(cx); return "rendered"; } }
  const base = uitest.match(/class UiTest extends (\w+)/)[1];
  const UiTest = vm.runInNewContext(`${uitest}\nUiTest;`, { [base]: Director, div: () => "blank" });
  const view = Object.create(UiTest.prototype);
  const cx = { spawn() {} };
  assert.equal(view.render(cx), "rendered");
  assert.equal(seen[0], cx);
  view.opener = true;
  assert.equal(view.render(cx), "blank");
});

test("Wake on events defaults on, and saving off while hidden stops polling only this project", async () => {
  const { h, view, tick, calls } = await watchHost();
  h.files[state] = JSON.stringify({ projects: { "/other": { lead: { watch: true } } } });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  popup.renderSettings(ui);
  assert.equal(h.controls["s-lead-watch"].checked, true);
  h.controls["s-lead-watch"].on_change(false, h.cx);
  h.now++;
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  h.props = space;
  h.tick(200);
  await h.drain();
  assert.equal(view.roles().lead.watch, false);
  assert.equal(JSON.parse(h.files[state]).projects["/other"].lead.watch, true);
  await tick(12);
  assert.deepEqual(calls, []);
});

test("Auto issue uses the main checkout and stays checked while shared access pauses and resumes", async () => {
  const h = host(), prefs = "/app/data/director/auto-issue.json";
  const open = async (folder = "/linked/subdir") => {
    h.git = () => ({ code: 0, stdout: (folder === "/other" ? "/other" : "/project") + "/.git\n" });
    const popup = h.init({ ...space, folder, part: "settings" });
    await h.drain();
    popup.renderSettings(ui);
    return popup;
  };
  const projects = { "/project": { enabled: true, generation: "fixture" } };
  h.files[prefs] = JSON.stringify({ enabled: true, generation: "legacy", status: "Active" });
  await open();
  assert.equal(h.controls["s-auto-issue"].checked, false);
  assert.ok(!h.labels.includes("All projects") && !h.labels.includes("Active"));
  assert.match(h.tips["s-issue-row"], /this project only/);
  assert.match(h.tips["s-issue-row"], /public issues.*your GitHub account.*stack frames/);
  h.controls["s-auto-issue"].on_change(true, h.cx);
  assert.equal(h.issues, undefined);
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  assert.equal(JSON.stringify(h.issues), '[["_set","on","--root","/project"]]');
  assert.doesNotMatch(h.files[state], /issue/i);
  const reason = "Paused · GitHub login expired. Run gh auth login";
  h.files[prefs] = JSON.stringify({ projects, status: reason });
  await open("/other");
  assert.equal(h.controls["s-auto-issue"].checked, false);
  assert.ok(!h.labels.includes(reason));
  assert.equal(h.issues.length, 1);
  const popup = await open();
  assert.equal(h.controls["s-auto-issue"].checked, true);
  assert.ok(h.labels.includes(reason));
  assert.equal(h.issues.at(-1).join(" "), "_check --root /project");
  h.files[prefs] = JSON.stringify({ projects, status: "Active" });
  h.now += 900001;
  h.tick(900000);
  await h.drain();
  assert.equal(h.issues.length, 3);
  popup.refreshIssues(h.cx, false);
  await h.drain();
  popup.renderSettings(ui);
  assert.ok(h.labels.includes("Active"));
  h.controls["s-auto-issue"].on_change(false, h.cx);
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  assert.equal(h.issues.at(-1).join(" "), "_set off --root /project");
});

test("Follow GitHub CI opts in per project and only a fixed CI hint reaches the lead", async () => {
  const { h, view, term, calls, events, tick } = await watchHost();
  h.files[state] = JSON.stringify({ projects: { "/other": { lead: { follow_ci: false } } } });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  popup.renderSettings(ui);
  assert.equal(h.controls["s-lead-ci"].checked, false);
  h.controls["s-lead-ci"].on_change(true, h.cx);
  h.now++;
  h.clicks["s-save"]({}, h.cx);
  await h.drain();
  h.props = space;
  h.tick(200);
  await h.drain();
  assert.equal(view.roles().lead.follow_ci, true);
  assert.equal(JSON.parse(h.files[state]).projects["/other"].lead.follow_ci, false);
  events.splice(0, 2, { kind: "ci-failed", id: "T-68", name: "Do this\nnow!", link: "https://evil.invalid" });
  const exec = h.exec;
  h.exec = (...args) => {
    const result = exec(...args);
    if (args[1].includes("scan")) result.stdout = JSON.stringify({ ...JSON.parse(result.stdout), ci_due: true });
    return result;
  };
  term.status = "idle";
  await tick(10);
  assert.ok(calls.some(args => args[0] === "ci"));
  assert.deepEqual([...h.keys[0]], ["send", term.address,
    "Director: event — re-check T-68 ci-failed (see ticket for check and link). No new authorization."]);
});

test("Director icon in tabs asks before cloning, cancels cleanly and offers refresh or disable", async () => {
  const h = host(), actions = [];
  let missing = false;
  h.exec = async (_, args) => {
    if (args[0] === "/app/mods/director/layout.py") {
      actions.push(args[2]);
      if (args[2] === "disable") return { code: 1, stderr: "Switch failed" };
      if (args[2] === "enable") assert.equal(args[3], "studio");
      return { code: 0, stdout: JSON.stringify({ enabled: missing || args[2] === "enable",
        source: "studio", selected: true, tabsOnly: true, missing }) };
    }
    return { code: 0, stdout: "{}" };
  };
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  const render = () => { h.labels.length = 0; popup.renderSettings(ui); return h.labels.join("\n"); };
  const click = id => h.clicks[id]({}, h.cx);
  assert.match(render(), /shows the Director logo on its tab and pane headers/);
  click("s-layout");
  assert.match(render(), /Confirm switch/);
  assert.match(render(), /copy of your current layout “studio”.*Turn off to restore it/);
  assert.match(render(), /Tabs only: your pane header is customised/);
  click("s-layout-off");
  assert.deepEqual(actions, ["status"]);
  render();
  click("s-layout");
  render();
  click("s-layout");
  await h.drain();
  assert.deepEqual(actions, ["status", "enable"]);
  popup.chrome.stale = true;
  assert.match(render(), /out of date.*Refresh.*“studio”/);
  click("s-layout");
  assert.match(render(), /fresh copy of your original layout “studio”/);
  click("s-layout-off");
  popup.chrome.selected = false;
  assert.match(render(), /unused copy of “studio” without switching/);
  popup.chrome.selected = true;
  render();
  click("s-layout-off");
  await h.drain();
  assert.match(render(), /Switch failed/);
  assert.match(render(), /Turn off/);
  missing = true;
  click("s-layout-off");
  await h.drain();
  assert.match(render(), /“studio” was deleted/);
  assert.match(render(), /Turn off to main/);
  click("s-layout-off");
  await h.drain();
  assert.equal(actions.at(-1), "disable-main");
});

test("lead and dev sliders follow each model's order and keep only supported choices", async () => {
  const h = host();
  h.files[state] = JSON.stringify({ projects: { "/project": {
    lead: { engine: "claude", model: "large" }, dev: { engine: "codex", model: "small" },
  } } });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  h.exec = (_, args) => args[1] !== "models" ? { code: 1 } : { code: 0, stdout: JSON.stringify({
    source: args[3], efforts: ["fallback"], models: args[3] === "claude" ? [
      { id: "large", efforts: ["quick", "deep", "deep", "max"] },
      { id: "medium", efforts: ["deep", "max"] }, { id: "tiny", efforts: [] },
    ] : [{ id: "small", efforts: ["minimal", "xhigh"] }],
  }) };
  const render = () => { h.labels.length = 0; popup.render(h.cx); };
  const key = (role, key) => { h.controls[`s-${role}-effort`].on_key_down({ key }, h.cx); render(); };
  const click = id => { h.clicks[id]({}, h.cx); render(); };
  render();
  await h.drain();
  render();
  assert.ok(h.labels.indexOf("Model") < h.labels.indexOf("Effort"));
  assert.equal(h.controls["s-lead-effort"].role, "slider");
  assert.match(h.controls["s-dev-effort"].accessibility_label, /Reasoning/);
  assert.equal(h.clicks["s-dev-f-max"], undefined);
  assert.equal(h.clicks["s-lead-f-fallback"], undefined);
  key("lead", "right");
  assert.ok(h.labels.includes("quick"));
  key("lead", "end");
  key("lead", "up");
  assert.equal(popup.draft.lead.effort, "max");
  key("lead", "left");
  assert.equal(popup.draft.lead.effort, "deep");
  click("s-lead-model-trigger");
  click("s-lead-model-2");
  assert.equal(popup.draft.lead.effort, "deep");
  key("lead", "home");
  assert.equal(popup.draft.lead.effort, "");
  click("s-lead-f-max");
  key("dev", "end");
  assert.equal(popup.draft.dev.agents.codex.effort, "xhigh");
  click("s-lead-model-trigger");
  click("s-lead-model-3");
  assert.equal(popup.draft.lead.effort, "");
  assert.ok(h.labels.includes("Not adjustable"));
});

test("Claude hides only alias targets and still uses a hidden default's own effort settings", () => {
  const full = { id: "claude-opus-5-6", label: "Opus 5.6", efforts: ["low", "high"], default_effort: "high" };
  const alias = { ...full, id: "opus", target: full.id, default_effort: "low" };
  const older = { id: "claude-opus-5-5", label: "Opus 5.5" };
  const catalog = { models: [full, alias, older], efforts: ["fallback"] };
  const draft = { model: "", effort: "" };
  const picker = () => terms.modelPicker("claude", draft, catalog, { modelId: full.id }, []);
  assert.deepEqual([...picker().ids], ["opus", older.id]);
  assert.equal(picker().current, "");
  assert.deepEqual(picker().levels, ["low", "high"]);
  assert.equal(picker().fallback, "high");
  picker().chooseEffort("high");
  assert.deepEqual(draft, { model: "", effort: "high" });
  picker().chooseModel("opus");
  assert.equal(picker().fallback, "low");
  picker().chooseModel("");
  assert.deepEqual(draft, { model: "", effort: "high" });
  catalog.models = [full, older];
  assert.deepEqual([...picker().ids], [full.id, older.id]);
});

test("Claude marks saved and pinned versions as fixed and keeps saved choices local to each role", async () => {
  const h = host();
  const saved = "claude-opus-5-6", pin = "claude-sonnet-5-6";
  h.engines = [{ key: "claude", name: "Claude", installed: true, allowed: true, default: true }];
  h.files[config] = JSON.stringify({ models: { claude: [pin] } });
  h.files[state] = JSON.stringify({ projects: { "/project": {
    lead: { engine: "claude", model: saved }, dev: { engine: "claude" },
  } } });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  h.exec = (_, args) => args[1] !== "models" ? { code: 1 } : { code: 0, stdout: JSON.stringify({
    source: "claude", efforts: ["low", "high"], models: [
      { id: "opus", target: saved, label: "Opus 5.6" },
      { id: "sonnet", target: pin, label: "Sonnet 5.6" },
      { id: saved, label: "Opus 5.6" }, { id: pin, label: "Sonnet 5.6" },
    ],
  }) };
  const render = () => { h.labels.length = 0; popup.render(h.cx); };
  const click = id => { h.clicks[id]({}, h.cx); render(); };
  render();
  await h.drain();
  click("s-lead-model-trigger");
  assert.ok(h.labels.includes("opus · Opus 5.6"));
  assert.ok(h.labels.includes("Opus 5.6 (fixed version)"));
  assert.ok(h.labels.includes("Sonnet 5.6 (fixed version)"));
  assert.equal(h.tips["s-lead-model-1"], `Sonnet 5.6 (fixed version) · ${pin} · config.json`);
  assert.equal(h.controls["s-lead-model-4"].aria_selected, true);
  click("s-lead-model-2");
  assert.equal(popup.draft.lead.model, "opus");
  click("s-lead-model-trigger");
  assert.ok(h.labels.includes("Opus 5.6 (fixed version)"));
  click("s-lead-model-4");
  click("s-dev-model-trigger");
  assert.equal(h.controls["s-dev-model-4"], undefined);
  click("s-dev-model-1");
  await popup.saveRoles(popup.draft);
  const project = JSON.parse(h.files[state]).projects["/project"];
  assert.equal(project.lead.model, saved);
  assert.equal(project.dev.agents.claude.model, pin);
});

test("Antigravity matches stems and labels, preserves plain IDs and never invents a model", () => {
  const catalog = { efforts: ["none", "low", "high", "xhigh"], models: [
    { id: "a-xhigh", label: "A (XHigh)" }, { id: "a-low", label: "A (Low)" },
    { id: "b-high", label: "B (High)" }, { id: "b-low", label: "B (Low)" },
    { id: "b", label: "B" }, { id: "other-high", label: "A (High)" },
    { id: "plain", label: "Plain" }, { id: "a-high", label: "A (Low)" },
    { id: "a-pro", label: "A (Pro)" },
  ] };
  const draft = { model: "a-low", effort: "high" };
  const picker = () => terms.modelPicker("agy", draft, catalog, { model: "A (Low)" }, ["a-xhigh", "a-low"]);
  assert.deepEqual([...picker().ids], ["a-xhigh", "b", "other-high", "plain", "a-high", "a-pro"]);
  assert.deepEqual(picker().levels, ["low", "xhigh"]);
  assert.equal(picker().level, "low");
  assert.equal(draft.effort, "high", "reading legacy settings leaves them untouched");
  picker().chooseModel("b");
  assert.deepEqual(draft, { model: "b-low", effort: "" });
  picker().chooseEffort("");
  assert.equal(draft.model, "b");
  picker().chooseEffort("high");
  assert.equal(draft.model, "b-high");
  picker().chooseModel("a-xhigh");
  assert.deepEqual(draft, { model: "a-xhigh", effort: "" });
  picker().chooseEffort("");
  assert.deepEqual(draft, { model: "", effort: "" });
  assert.deepEqual(picker().levels, ["low", "xhigh"]);
  picker().chooseEffort("low");
  assert.equal(draft.model, "a-low");
  picker().chooseModel("plain");
  picker().chooseEffort("none");
  assert.deepEqual(draft, { model: "plain", effort: "none" });
  picker().chooseModel("other-high");
  assert.deepEqual(picker().levels, ["high"]);
  assert.equal(picker().selected.label, "A (High)");
});

test("model dropdown keeps saved IDs, merges pins with live choices and follows keyboard selection", async () => {
  const h = host();
  h.files[config] = JSON.stringify({ models: { codex: ["pinned", "large", "pinned"] } });
  h.files[state] = JSON.stringify({ projects: { "/project": {
    lead: { engine: "codex", model: "retired", effort: "deep" },
    dev: { engine: "codex", agents: { codex: { model: "large" } } },
  } } });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  const render = () => { h.labels.length = 0; popup.render(h.cx); return [...h.labels]; };
  const click = id => h.clicks[id]({}, h.cx);
  const calls = [];
  h.exec = (_, args) => {
    if (args[1] === "defaults") return { code: 0, stdout: '{"model":"large","model_label":"Large"}' };
    calls.push(args.slice(1));
    return { code: 0, stdout: JSON.stringify({ source: args[3], efforts: ["deep", "fast"], models: [
      { id: "large", label: "Large", efforts: ["deep"], default_effort: "deep" },
      { id: "small", label: "Small", efforts: ["fast"], default_effort: "fast" },
      { id: "tiny", label: "Tiny", efforts: [] },
    ] }) };
  };
  assert.ok(render().includes("retired"));
  click("s-lead-model-trigger");
  render();
  await h.drain();
  const all = render();
  assert.equal(calls.filter(a => a[2] === "codex").length, 1);
  assert.equal(h.controls["s-lead-model-field"].max_w, 360);
  assert.ok(all.includes("Default (Large)") && all.includes("Default (deep)"));
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(i => h.tips[`s-lead-model-${i}`].split(" · ")[0]),
    ["Default (Large)", "pinned", "Large", "Small", "Tiny", "retired"]);
  assert.equal(h.controls["s-lead-model-5"].aria_selected, true);
  assert.equal(h.controls["s-lead-model-list"].h, 4 * h.controls["s-lead-model-5"].h);
  assert.equal(h.controls["s-lead-model-5"].flex_none, true);
  assert.equal(h.controls["s-lead-model-6"], undefined);
  h.controls["s-lead-model-list"].on_key_down({ key: "up" }, h.cx);
  render();
  h.controls["s-lead-model-list"].on_key_down({ key: "up" }, h.cx);
  render();
  h.controls["s-lead-model"].on_confirm({}, h.cx);
  assert.equal(popup.draft.lead.model, "small");
  assert.equal(popup.draft.lead.effort, "");
  const small = render();
  assert.ok(small.includes("Default (fast)") && small.includes("fast"));
  assert.equal(h.controls["s-lead-effort"].role, "group");
  assert.equal(popup.draft.dev.agents.codex.model, "large");
  click("s-lead-model-trigger");
  render();
  click("s-lead-model-4");
  assert.ok(!render().includes("fast"));
  await popup.saveRoles(popup.draft);
  assert.equal(JSON.parse(h.files[state]).projects["/project"].lead.model, "tiny");
});

test("reopening Settings and switching accounts reread catalogs and ignore a late reply", async () => {
  const h = host(), calls = [];
  h.files[state] = JSON.stringify({ projects: { "/project": {
    lead: { engine: "claude", account: "/one", model: "saved" }, dev: { engine: "claude", model: "saved" },
  } } });
  h.engines = [{ key: "claude", name: "Claude", support: "full", installed: true, allowed: true, default: true }];
  const open = async () => {
    const popup = h.init({ ...space, part: "settings" });
    await h.drain();
    popup.accounts = { claude: ["default", "one", "two"].map(label => ({ dir: "/" + label, label, default: label === "default" })) };
    return popup;
  };
  let popup = await open(), resolve;
  const render = () => { h.labels.length = 0; popup.render(h.cx); return [...h.labels]; };
  const click = id => h.clicks[id]({}, h.cx);
  const result = name => ({ code: 0, stdout: JSON.stringify({ source: "claude", models: [{ id: "saved", label: name }] }) });
  h.exec = (_, args) => {
    if (args[1] !== "models" || args[3] !== "claude") return { code: 0, stdout: "{}" };
    calls.push(args[5]);
    if (calls.length === 1) return new Promise(done => { resolve = done; });
    return result(args[5] === "/two" ? "Second" : "Fresh");
  };
  render();
  click("s-lead-account-trigger");
  render();
  click("s-lead-account-2");
  render();
  await new Promise(done => setImmediate(done));
  assert.equal(render().filter(x => x === "Second").length, 2);
  click("s-lead-account-trigger");
  render();
  click("s-lead-account-1");
  assert.ok(!render().includes("Second"));
  await new Promise(done => setImmediate(done));
  resolve(result("Obsolete"));
  await h.drain();
  assert.equal(render().filter(x => x === "Fresh").length, 2);
  popup = await open();
  render();
  await h.drain();
  assert.deepEqual(calls, ["/one", "/two", "/one", "/one"]);
  assert.doesNotMatch(JSON.stringify(h.published), /Fresh|Second|Obsolete/);
});

test("model capabilities can rule out Engine review without silently changing dev permissions", async () => {
  const h = host();
  h.engines = [{ key: "claude", name: "Claude", installed: true, allowed: true, default: true,
    auto_flags: ["--permission-mode", "auto"] }];
  h.files[state] = JSON.stringify({ projects: { "/project": { dev: { engine: "claude",
    agents: { claude: { model: "lite", mode: "auto" } } } } } });
  const popup = h.init({ ...space, part: "settings" });
  await h.drain();
  h.exec = (_, args) => args[1] === "models" ? { code: 0, stdout: JSON.stringify({ source: "claude",
    models: [{ id: "lite", auto_unavailable: true, efforts: [] }], efforts: ["extra"] }) } : { code: 1 };
  popup.render(h.cx);
  await h.drain();
  h.labels.length = 0;
  delete h.clicks["s-dev-o-auto"];
  popup.render(h.cx);
  assert.ok(h.labels.includes("Engine review unavailable for this model."));
  assert.equal(h.clicks["s-dev-o-auto"], undefined);
  assert.equal(h.clicks["s-dev-f-extra"], undefined);
  assert.equal(popup.draft.dev.agents.claude.mode, "auto");
});

test("Settings previews pointer drags locally and commits once, even on release outside the picker", async () => {
  const h = host(), popup = h.init({ ...space, part: "settings" });
  await h.drain();
  popup.render(h.cx);
  const control = id => h.controls["s-accent-" + id];
  assert.equal(control("field"), undefined);
  h.controls["s-accent-popup"].on_open_change(true, h.cx);
  popup.render(h.cx);
  const input = popup.accentInput, writes = () => h.published.filter(([key]) => key === "director.accent");
  const point = (x, y) => ({ bounds: { width: 300, height: 100 }, local_position: { x, y }, pressed_button: "left" });
  input.type("#FF0000");
  popup.render(h.cx);
  assert.match(control("field").accessibility_label, /Saturation 100%, brightness 100%/);
  control("hue").on_mouse_down(point(100, 8), h.cx);
  assert.equal(input.value(), "#00FF00");
  for (let x = 101; x <= 200; x++) control("hue").on_window_mouse_move(point(x, -10), h.cx);
  popup.render(h.cx);
  assert.equal(input.value(), "#0000FF");
  assert.match(control("picker").accessibility_label, /#0000FF/);
  assert.equal(writes().length, 1);
  assert.equal(h.shared["director.accent"], "#FF0000");
  control("hue").on_window_mouse_up(point(200, -10), h.cx);
  assert.equal(h.shared["director.accent"], "#0000FF");
  assert.equal(popup.pickerOpen, true);
  control("hue").on_window_mouse_move(point(0, 0), h.cx);
  assert.equal(writes().length, 2);
  input.type("invalid");
  control("field").on_mouse_down(point(150, 0), h.cx);
  assert.equal(input.value(), "#8080FF");
  assert.equal(popup.invalidAccent, false);
  control("popup").on_open_change(false, h.cx);
  assert.equal(popup.pickerOpen, true);
  control("field").on_window_mouse_up(point(360, 140), h.cx);
  assert.equal(input.value(), "#000000");
  assert.equal(popup.pickerOpen, false);
  control("popup").on_open_change(true, h.cx);
  popup.render(h.cx);
  control("hue").on_mouse_down(point(400, 0), h.cx);
  control("hue").on_window_mouse_up(point(400, 0), h.cx);
  assert.equal(writes().length, 3);
  assert.equal(popup.accentPosition.h, 360);
  control("field").on_mouse_down(point(300, 0), h.cx);
  control("field").on_window_mouse_up(point(300, 0), h.cx);
  assert.equal(input.value(), "#FF0000");
  assert.equal(popup.accentPosition.h, 360);
  assert.equal(writes().length, 4);
  await popup.close(h.cx);
});

test("Settings picker follows presets and hex, accepts keyboard adjustments and closes with Escape", async () => {
  const h = host(), popup = h.init({ ...space, part: "settings" });
  await h.drain();
  popup.render(h.cx);
  h.controls["s-accent-popup"].on_open_change(true, h.cx);
  h.clicks["s-accent-Blue"]({}, h.cx);
  popup.render(h.cx);
  const hue = h.controls["s-accent-hue"], field = h.controls["s-accent-field"];
  assert.equal(hue.role, "slider");
  assert.match(hue.accessibility_label, /Hue 215°/);
  assert.equal(h.controls["s-accent-Blue"].aria_selected, true);
  const press = (control, key, shift = false) => control.on_key_down({ key, modifiers: { shift } }, h.cx);
  popup.accentInput.type("00ff00");
  press(hue, "left", true);
  assert.equal(popup.accentPosition.h, 110);
  press(hue, "right", true);
  press(field, "down");
  press(field, "left", true);
  assert.equal(popup.accentInput.value(), "#19FC19");
  assert.equal(h.shared["director.accent"], "#19FC19");
  popup.render(h.cx);
  assert.equal(h.controls["s-accent-Blue"].aria_selected, false);
  assert.equal(popup.pickerOpen, true);
  press(field, "enter");
  assert.equal(popup.pickerOpen, false);
  h.controls["s-accent-popup"].on_open_change(true, h.cx);
  press(field, "escape");
  assert.equal(popup.pickerOpen, false);
  assert.equal(h.files[state], undefined);
  await popup.close(h.cx);
});
