// node --test tests/lead_launch.test.mjs. Start lead and the first launch. The fixture is in helpers/lead.mjs.
import assert from "node:assert/strict";
import { symlinkSync, writeFileSync, existsSync } from "node:fs";
import { test } from "node:test";
import { devTool, fixture } from "./helpers/lead.mjs";

for (const engine of ["claude", "codex"]) test(`${engine} lead and dev dry run use one folder in a linked worktree`, async t => {
  const f = fixture(t), view = f.view(), home = f.env.HOME;
  const variable = engine === "claude" ? "CLAUDE_CONFIG_DIR" : "CODEX_HOME";
  symlinkSync(f.account, home + "/alias");
  const lead = { engine }, dev = { engine, agents: { [engine]: { account: home } } };
  const config = { [engine]: engine };
  const check = async expected => {
    f.save({ lead, dev });
    writeFileSync(f.config, JSON.stringify(config));
    assert.ok(await view.loadSettings(), view.settingsError);
    assert.equal(view.teamAccount(engine, view.roles()), expected);
    const assignment = view.leadBase.prefix.find(word => word.startsWith(variable + "="));
    assert.equal(assignment, expected ? variable + "=" + expected : undefined);
  };
  await check("");
  config[engine] = `${variable}=~/alias ${engine}`;
  await check(f.account);
  config.rules = [{ prefix: "~", [engine]: `env -u ${variable} ${variable}="$HOME/.work dir" ${engine}` }];
  config[engine] = engine;
  await check(f.account);
  symlinkSync(f.root, home + "/project");
  config.projects = { "~/project": { [engine]: `${variable}=~/alias env --unset=${variable} ${engine}` } };
  await check("");
  config.projects["~/project"][engine] = `env ${variable}=~/alias ${engine}`;
  await check(f.account);
  f.ok(...view.leadArgv());
  const actual = f.records().at(-1).env[variable];
  assert.equal(actual, f.account);
  const dry = (...args) => f.ok("env", "HERDR_APP_HOME=" + f.app, "python3", devTool,
    "start", "probe", "--cwd", f.folder, "--dry-run", ...args);
  const preview = dry();
  assert.ok(preview.includes(variable + "=<redacted>"));
  // The preview includes a hash of the unredacted launch. Only the real lead folder is permitted.
  assert.equal(dry("--account", actual), preview);
  assert.throws(() => dry("--account", home), /differs from the lead account/);
  lead.account = "~/gone";
  await check("");
  assert.match(view.notice, /Lead account folder not found/);
});

test("Start lead before the reboot timer resumes once and falls back when Codex exits with an error", async (t) => {
  const f = fixture(t), original = f.view();
  f.save({ lead: { engine: "codex", account: f.account } });
  f.pane.program = { key: "codex" };
  assert.ok(await original.loadSettings());
  original.poll(f.cx, []);
  await f.cx.task;

  f.pane.program = { shell: true };
  f.term.labels = { "director.marker": "lead-marker" };
  f.term.argv = f.term.foreground.argv = ["/bin/bash", "-l"];
  const restored = f.view();
  await restored.loadPrompts();
  restored.startLead(f.cx);
  await f.cx.task;
  assert.deepEqual(f.sent.map(a => a[0]), ["send"]);
  assert.doesNotMatch(JSON.stringify(f.sent), /test-session/);
  const fresh = [`Start ${f.folder} ${f.mod}/lead/LEAD.md`];
  assert.deepEqual(f.records().map(r => r.args.slice(-1)), [["test-session"], fresh]);
  // A later click in the same shell after quitting is an ordinary fresh start.
  restored.startLead(f.cx);
  await f.cx.task;
  assert.deepEqual(f.records().map(r => r.args.slice(-1)), [["test-session"], fresh, fresh]);
});

test("worktree, quoted env, safe Codex on first launch, Start, resume and fallback", async (t) => {
  const f = fixture(t), v = f.view();
  f.save({ lead: { engine: "codex", account: f.account, mode: "safe", model: "new", effort: "high" } });
  const command = `"env" -u "CODEX_HOME" "CODEX_HOME=/old dir" API_KEY='secret value' "codex" --yolo --dangerously-bypass-approvals-and-sandbox --no-daemon -m old --model=old -c model_reasoning_effort=low --config=keep=1 -a never --sandbox=danger-full-access -c='approval_policy="never"'`;
  writeFileSync(f.config, JSON.stringify({ codex: "wrong", projects: { [f.root]: { codex: command } } }));
  assert.ok(await v.loadSettings(), v.settingsError);
  await v.loadPrompts();
  assert.equal(v.project, f.root);
  const dev = { address: "dev", labels: { "director.role": "dev", "director.project": f.root }, state: "live" };
  assert.deepEqual(v.devs([dev]), [dev]);
  assert.match(v.leadSummary(v.roles().lead), /^Codex · account work · Default approvals · model new$/);
  f.ok(...v.leadArgv());
  v.startLead(f.cx);
  await f.cx.task;
  f.pane.program = { key: "codex" };
  await f.restart(v);
  assert.deepEqual(f.sent.map((a) => a[0]), ["send", "keys", "send"]);
  assert.doesNotMatch(JSON.stringify(f.sent), /secret|API_KEY|test-session/);
  const launches = f.records();
  assert.equal(launches.length, 4, v.notice);
  launches.forEach(({ args, cwd, tools, env }, index) => {
    assert.equal(cwd, f.folder);
    assert.equal(env.CODEX_HOME, f.account);
    assert.equal(env.API_KEY, "secret value");
    assert.equal(env.HERDR_APP_HOME, f.app);
    assert.ok(env.PATH.includes(f.mod + "/bin:"));
    assert.deepEqual(tools, ["dev", "ticket", "restart-lead", "issue"]);
    assert.deepEqual(args, ["--no-daemon", "--config=keep=1", "-c", 'tui.alternate_screen="never"', "-m", "new", "-c",
      'model_reasoning_effort="high"', ...(index === 2 ? ["resume", "test-session"] : [`Start ${f.folder} ${f.mod}/lead/LEAD.md`])]);
  });
  v.folder = () => f.folder + "/gone";
  assert.throws(() => f.ok(...v.leadArgv()), /gone/);
  assert.equal(f.records().length, 4);
  assert.throws(() => f.ok(...v.leadArgv("resume", false)), /gone/);
  assert.equal(f.records().length, 4);
});

test("Start lead accepts the login shell a core restart relaunches a lost lead terminal with", async (t) => {
  for (const flag of ["-l", "--login"]) {
    const f = fixture(t), v = f.view(), { probe } = f;
    const term = probe.get();
    probe.get = () => ({ ...term, foreground: { pid: 42, argv: ["/bin/bash", flag] } });
    v.startLead(f.cx);
    await f.cx.task;
    assert.deepEqual(f.sent.map((a) => a[0]), ["send"]);
    assert.ok(!v.notice);
  }
});

test("Start lead allows a slow configured shell to consume the launch after four seconds", async (t) => {
  const f = fixture(t), v = f.view(), { probe } = f;
  f.env.SHELL = "/bin/zsh";
  const term = probe.get();
  probe.get = () => ({ ...term, foreground: { pid: 42, argv: ["zsh", "-i"] } });
  f.pane.dropSend = true;
  probe.onSleep = (now) => {
    if (now - probe.calls[0].now >= 4000) f.ok("/bin/sh", "-c", f.sent[0][2]);
  };
  v.startLead(f.cx);
  await f.cx.task;
  assert.deepEqual(f.sent.map((a) => a[0]), ["send"]);
  assert.equal(f.records().length, 1);
  assert.ok(!v.notice);
  assert.equal(existsSync(probe.dirs[0]), false);
});

test("an unconsumed launch expires with a notice and is never sent twice", async (t) => {
  const f = fixture(t), v = f.view();
  f.pane.program = { key: "claude" };
  f.pane.dropSend = true;
  await f.restart(v);
  for (let i = 0; i < 10; i++) v.checkRestart(f.cx);
  assert.deepEqual(f.sent.map((a) => a[0]), ["keys", "send"]);
  assert.equal(f.cx.now - f.probe.calls.at(-1).now, 5000);
  assert.match(v.notice, /did not start.*Start lead/);
  assert.equal(f.probe.dirs.length, 1);
  assert.equal(existsSync(f.probe.dirs[0]), false);
  assert.deepEqual(f.records(), []);
});
