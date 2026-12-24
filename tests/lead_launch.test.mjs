// node --test tests/lead_launch.test.mjs. Only fake engines, tools and hc in temporary projects.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { test } from "node:test";

const devTool = fileURLToPath(new URL("../mods/director/bin/director-dev", import.meta.url));
const source = readFileSync(new URL("../mods/director/main.js", import.meta.url), "utf8")
  .replace(/^import {.*$/gm, "").replace("export default class", "class") + "\nreturn { Director, live };";

// macOS has no /bin/true; merged-/usr Linux has both.
const TRUE = ["/usr/bin/true", "/bin/true"].find(existsSync);

// The mod types text as no terminal: env -u HC_TERMINAL_ID -u HC_SCOPE hc <args>, never with Herdr's inherited id.
const anonHc = (args, hc) => {
  assert.equal(args.slice(0, 5).join(" "), "-u HC_TERMINAL_ID -u HC_SCOPE hc"); // the mod runs in another realm
  return hc(args.slice(5));
};

function fixture(t) {
  // realpath: on macOS tmpdir() is a symlink (/var -> /private/var) and git reports resolved paths.
  const home = mkdtempSync(realpathSync(tmpdir()) + "/lead-");
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const root = home + "/main repo", folder = home + "/other's tree/sub", account = home + "/.work dir";
  const app = home + "/app's home", data = app + "/data/director", mod = app + "/mods/director", bin = mod + "/bin";
  const state = data + "/state.json", config = data + "/config.json", log = home + "/log";
  for (const dir of [root, account, bin, data + "/lead", mod + "/lead"]) mkdirSync(dir, { recursive: true });
  const env = { HOME: home, SHELL: TRUE, PATH: home + ":/usr/bin:/bin", CODEX_HOME: "inherited",
    CLAUDE_CONFIG_DIR: "inherited", GIT_CONFIG_NOSYSTEM: "1", LOG: log };
  // Keep even the one-use launch scripts inside this fixture's private home.
  const sandbox = (s) => s.replaceAll("/tmp/director.", home + "/director.");
  const exec = (command, args) => {
    assert.notEqual(command, "hc");
    const result = spawnSync(command, args.map(sandbox), { env, cwd: home, encoding: "utf8" });
    if (result.error) throw result.error;
    return { code: result.status, stdout: result.stdout, stderr: result.stderr };
  };
  const ok = (command, ...args) => {
    const r = exec(command, args);
    assert.equal(r.code, 0, r.stderr);
    return r.stdout;
  };
  ok("git", "init", "-q", root);
  ok("git", "-C", root, "-c", "user.name=Test", "-c", "user.email=t@example.org", "commit", "-qm", "base", "--allow-empty");
  ok("git", "-C", root, "worktree", "add", "-q", "--detach", folder.slice(0, -4));
  mkdirSync(folder);
  for (const engine of ["codex", "claude"]) {
    writeFileSync(mod + "/lead/" + engine + "-lead-prompt.md", "Start {{PROJECT}} {{LEAD_MD}}");
    writeFileSync(home + "/" + engine, `#!/usr/bin/python3
import json, os, sys, subprocess
tools = [subprocess.check_output([name], text=True).strip() for name in
         ["director-dev", "director-ticket", "director-restart-lead", "director-issue"]]
with open(os.environ["LOG"], "a") as log:
    print(json.dumps(dict(args=sys.argv[1:], cwd=os.getcwd(), tools=tools, env=dict(os.environ))), file=log)
sys.exit(int("resume" in sys.argv or "--resume" in sys.argv))
`, { mode: 0o700 });
  }
  writeFileSync(mod + "/lead/LEAD.md", "playbook");
  // Use the real account resolver during preparation, with a stub CLI in the fake terminal.
  writeFileSync(bin + "/director-dev", `import runpy
if __name__ == "__main__":
    print("dev")
else:
    globals().update(runpy.run_path(${JSON.stringify(devTool)}))
`);
  for (const name of ["ticket", "statusline", "restart-lead", "issue"])
    writeFileSync(bin + "/director-" + name, 'print("' + name + '")');
  writeFileSync(bin + "/director-accounts", `import json
print(json.dumps({"codex": [{"dir": ${JSON.stringify(account)}, "label": "work"}]}))
`);
  writeFileSync(bin + "/director-status", `import json, sys
print(json.dumps({"args":sys.argv[1:], "t":{"engine":"codex","session_id":"test-session","account":{"dir":${JSON.stringify(account)}}}}))
`);
  const pane = { tab: "tab", pane: "p", terminal: "t", program: { shell: true } }, sent = [], pub = {};
  const term = { address: "t", state: "live", status: null, created_ms: 1, argv: ["lead-marker"],
    pid: 42, foreground: { pid: 42, argv: ["/bin/bash", "-i"] } };
  const probe = { calls: [], dirs: [], get: () => ({ ...term }) };
  let now = 10000;
  const hc = async (args) => {
    sent.push(args);
    if (args[0] === "keys") {
      pane.program = { shell: true };
      term.status = null;
      probe.afterKeys?.(term);
    } else {
      assert.match(args[2], /^bash -c '/);
      const dir = sandbox(args[2].match(/\/tmp\/director\.\w+/)[0]);
      if (pane.failSend) return { code: 1 };
      if (pane.dropSend) return { code: 0 };
      ok("/bin/sh", "-c", args[2]);
      assert.equal(existsSync(dir), false);
    }
    return { code: 0 };
  };
  const read = (file) => existsSync(file) ? readFileSync(file, "utf8") : null;
  const stubs = { View: class {}, hc: (args) => { assert.notEqual(args[0], "send"); return hc(args); }, home: () => home, appHome: () => app, readTextFile: async (file) => read(file),
    async exec(cmd, args, options) {
      if (cmd === "env" && args[4] === "hc") return anonHc(args, hc);
      if (cmd === "hc") {
        probe.calls.push({ args, options, now, dirs: probe.dirs.length });
        return { code: 0, stdout: JSON.stringify(probe.get(probe.calls.length)) };
      }
      const r = exec(cmd, args);
      if (cmd === "mktemp") {
        probe.dirs.push(r.stdout.trim());
        r.stdout = r.stdout.replace(home + "/", "/tmp/");
      }
      return r;
    },
    writeTextFile: async (file, text, expected) => {
      file = sandbox(file);
      if (read(file) !== expected) throw new Error("stale");
      writeFileSync(file, sandbox(text));
    },
    shared: (key) => pub[key], setShared: (key, val) => { pub[key] = val; }, Date: { now: () => now },
    panes: () => [pane], terminals: () => [term], localStorage: { setItem() {} }, run() {} };
  const { Director, live } = Function(...Object.keys(stubs), source)(...Object.values(stubs));
  const view = (part = "main") => {
    const data = { bar: { tab: "tab" } };
    if (part === "main") live.set("s", data);
    return Object.assign(new Director(), { part, ready: true, folder: () => folder, live: data, spaceId: "s",
      owned: { lead: { tab: "tab", pane: "p", terminal: "t", created: 1, marker: "lead-marker" } },
      inTab: () => [pane], onScreen: () => true, space: () => ({ id: "s" }), config: {}, stateFile: {} });
  };
  const cx = { spawn(fn) { this.task = fn(cx); }, notify() {}, get now() { return now; },
    async sleep(ms) { now += ms; probe.onSleep?.(now, term); } };
  const restart = async (v) => {
    term.status = "idle";
    assert.ok(v.restartLead(cx, "test"));
    for (let i = 0; i < 4; i++) { now += 500; v.checkRestart(cx); }
    await cx.task;
  };
  const save = (roles) => writeFileSync(state, JSON.stringify({ projects: { [root]: roles } }));
  const records = () => read(log)?.trim().split("\n").map((line) => JSON.parse(line)) || [];
  return { root, folder, mod, app, data, config, state, account, env, pane, term, pub, sent, view, cx, ok, save, records, restart, probe };
}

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

test("the full Claude playbook survives both Bash launch paths, Codex gets just the core and path", async t => {
  const f = fixture(t), v = f.view();
  const source = name => readFileSync(new URL("../mods/director/lead/" + name, import.meta.url), "utf8");
  for (const name of ["claude-lead-prompt.md", "codex-lead-prompt.md", "LEAD.md"])
    writeFileSync(f.mod + "/lead/" + name, source(name));
  const core = source("claude-lead-prompt.md").trim()
    .replace("{{PROJECT}}", f.folder).replace("{{LEAD_MD}}", f.mod + "/lead/LEAD.md");
  assert.match(core, /Director lead.*Do not implement.*director-dev.*review.*integrate/s);
  assert.match(core, /LEAD.md.*before your first action.*director-dev lead-sync --ack/is);
  assert.match(core, /lead-sync --ack`\. Before acting, run `director-dev context` and read the handoff/);
  assert.match(core, /previous lead's state, project memory and user instructions from other engines/);
  f.save({ lead: { engine: "claude", account: f.account } });
  assert.ok(await v.loadSettings());
  await v.loadPrompts();
  const argv = v.leadArgv();
  assert.ok(Buffer.byteLength(argv[2]) < 64 * 1024); // the whole bash -c script is one argument
  f.ok(...argv);
  const book = source("LEAD.md");
  for (const instructions of [book, core]) {
    assert.ok(instructions.includes("Use the bundled `director-*` commands"));
    assert.ok(instructions.includes("Generated messages start with `Director:`"));
  }
  assert.ok(book.includes("`Director: event`") && book.includes("`Director: the user`"));
  const update = book + "\nIt's literal: '$HOME' $(exit 19) `exit 20` {{PROJECT}} \"$&\"\n";
  writeFileSync(f.mod + "/lead/LEAD.md", update);
  await v.launchLead(v.owned.lead, "previous", f.cx);
  const records = f.records();
  assert.equal(records.length, 3);
  for (const [i, { args, env }] of records.entries()) {
    const index = args.indexOf("--append-system-prompt");
    assert.ok(index >= 0);
    assert.equal(args[index + 1], core + "\n\n" + (i ? update : book));
    assert.equal(env.CLAUDE_CONFIG_DIR, f.account);
  }
  assert.doesNotMatch(JSON.stringify(f.sent), /playbook|lead-sync/);
  f.save({ lead: { engine: "codex" } });
  assert.ok(await v.loadSettings());
  f.ok(...v.leadArgv());
  const message = f.records().at(-1).args.at(-1);
  assert.ok(message.startsWith(core));
  assert.ok(message.length < 1024 && message.includes("greet the user"));
});

test("wrapper checks follow each lead launch path and exclude private command values", async t => {
  const f = fixture(t), v = f.view();
  for (const [engine, command, marker] of [
    ["claude", "VAR=private mise run lead --option private", "system:mise run lead"],
    ["claude", "bash /bin/launch.sh private", "system:bash launch.sh"],
    ["codex", "/bin/wrapper --option private", "playbook:wrapper"],
  ]) {
    f.save({ lead: { engine } });
    writeFileSync(f.config, JSON.stringify({ [engine]: command }));
    assert.ok(await v.loadSettings());
    v.prompts = { [engine]: "Run director-dev context" };
    const script = v.leadArgv("previous", false)[2];
    const stamps = [...script.matchAll(/--wrapper '([^']+)'/g)].map(m => m[1]);
    assert.deepEqual(stamps, [marker.replace(/^\w+:/, "resume:"), marker]);
    v.prompts = {};
    assert.doesNotMatch(v.leadArgv()[2], /--wrapper/);
  }
});

test("Director lead overrides use the configured command when the environment value is empty", async t => {
  const f = fixture(t), v = f.view();
  f.save({ lead: { engine: "codex" } });
  f.env.DIRECTOR_CODEX = "codex --new-private";
  assert.ok(await v.loadSettings());
  assert.ok(v.leadBase.argv.includes("--new-private"));
  f.env.DIRECTOR_CODEX = "";
  assert.ok(await v.loadSettings());
  assert.ok(!v.leadBase.argv.includes("--new-private"));
});

test("environment beats config, Claude settings and safe mode on all paths, default account", async (t) => {
  const f = fixture(t), v = f.view();
  f.save({ lead: { model: "opus", effort: "max", mode: "safe" } });
  writeFileSync(f.config, JSON.stringify({ claude: "wrong", projects: { [f.root]: { claude: "wrong" } } }));
  f.env.DIRECTOR_CLAUDE = `'CLAUDE_CONFIG_DIR=/stale account' env --unset=CLAUDE_CONFIG_DIR claude --model=old -m=old --effort low --effort=high --dangerously-skip-permissions --permission-mode bypassPermissions --permission-mode=bypassPermissions --settings='{"keep":true,"permissions":{"defaultMode":"bypassPermissions"}}'`;
  assert.ok(await v.loadSettings(), v.settingsError);
  f.ok(...v.leadArgv());
  await v.launchLead(v.owned.lead, "test-session", f.cx);
  const launches = f.records();
  assert.equal(launches.length, 3);
  for (const { args, env } of launches) {
    assert.equal(env.CLAUDE_CONFIG_DIR, undefined);
    assert.doesNotMatch(JSON.stringify(args), /bypass|dangerously/);
    // Whole values only: temporary paths may contain "old" (macOS "folders").
    assert.ok(!args.some((a) => /(^|=)(old|low|high)$/.test(a)), JSON.stringify(args));
    assert.deepEqual(args.slice(2, 6), ["--model", "opus", "--effort", "max"]);
    assert.equal(args[0], "--settings");
    const settings = JSON.parse(args[1]);
    assert.ok(settings.keep);
    assert.equal(f.ok("bash", "-c", settings.statusLine.command).trim(), "statusline");
  }
  f.env.DIRECTOR_CODEX = "codex --yolo --dangerously-bypass-approvals-and-sandbox";
  f.save({ lead: { engine: "codex" } });
  assert.ok(await v.loadSettings());
  assert.deepEqual(v.leadBase.argv.slice(0, 3),
    ["codex", "--dangerously-bypass-approvals-and-sandbox", "--no-daemon"]);
});

test("recognized launchers preserve unrelated options, opaque commands own mode", (t) => {
  const v = fixture(t).view();
  const lead = { engine: "codex", mode: "safe" };
  for (const cmd of ["mise codex", "mise x node -- codex", "bunx --bun @openai/codex@latest", "npx -y codex@1"]) {
    const prefix = cmd.split(" ");
    assert.deepEqual(v.leadEngineFlags(lead, [...prefix, "--yolo", "--no-alt-screen", "-anever", "-sdanger-full-access"]),
      [...prefix, "--no-alt-screen", "--no-daemon"]);
  }
  assert.deepEqual(v.leadEngineFlags(lead, ["wrapper", "codex", "--yolo"]), ["wrapper", "codex", "--yolo"]);
  const claude = { engine: "claude", mode: "safe" };
  const launcher = ["mise", "exec", "node", "--", "npx", "--yes", "@anthropic-ai/claude-code"];
  assert.deepEqual(v.leadEngineFlags(claude, [...launcher, "--permission-mode=bypassPermissions", "--settings=data.json"]),
    [...launcher, "--settings", "data.json"]);
});

test("missing settings are optional, malformed and unreadable settings stop auto-start and restart", async (t) => {
  const f = fixture(t), v = f.view();
  assert.ok(await v.loadSettings());
  f.pane.program = { key: "claude" };
  for (const file of [f.state, f.config]) {
    for (const text of ["{", "null", "[]", '{"projects":[]}', null]) {
      if (text === null) { rmSync(file); mkdirSync(file); } else writeFileSync(file, text);
      assert.equal(await v.loadSettings(), false);
      assert.match(v.settingsError, /\.json/);
      f.ok(...v.leadArgv());
      await f.restart(v);
      assert.deepEqual(f.sent, []);
      assert.deepEqual(f.records(), []);
    }
    rmSync(file, { recursive: true });
  }
  f.save({ lead: { mode: "typo" } });
  assert.equal(await v.loadSettings(), false);
  f.save({ lead: { mode: "safe" } });
  assert.ok(await v.loadSettings());
  assert.equal(v.settingsError, null);
});

test("merge only edited fields, preserve unknowns, reject concurrent conflicts and same-engine Swap preserves permissions", async (t) => {
  const f = fixture(t), v = f.view("settings");
  const lead = { engine: "codex", account: "A", mode: "safe" };
  const dev = { engine: "codex", account: "B", lead_as_dev: false, multi_account: { enabled: true, ack_at: "now" } };
  f.save({ lead, dev });
  assert.ok(await v.loadSettings());
  v.draftBase = v.roles();
  const edit = v.roles();
  edit.dev.agents.codex.model = "new";
  f.save({ lead: { ...lead, account: "C" }, dev, custom: 1 });
  await v.saveRoles(edit);
  const project = () => JSON.parse(readFileSync(f.state)).projects[f.root];
  assert.deepEqual(project(), { lead: { ...lead, account: "C" }, dev: { ...dev,
    agents: { codex: { model: "new", account: "B", mode: "yolo", effort: "" } } }, custom: 1 });
  edit.lead.account = "D";
  await assert.rejects(v.saveRoles(edit), /Tech lead · Account changed/);
  assert.equal(project().lead.account, "C");
  const main = f.view();
  assert.ok(await main.loadSettings());
  const original = main.roles();
  await main.saveRoles({ lead: original.dev, dev: original.lead }, original);
  assert.equal(project().lead.account, "B");
  assert.equal(project().lead.model, "new");
  assert.deepEqual(project().dev.agents.codex, { account: "C", model: "", mode: "safe", effort: "" });
  assert.equal(project().dev.account, "B");
  assert.equal(project().dev.lead_as_dev, false);
  assert.deepEqual(project().dev.multi_account, dev.multi_account);
  assert.equal(project().lead.multi_account, undefined);
});

test("partial role defaults, missing accounts, bundled tool errors and legacy prompt fallback", async (t) => {
  const f = fixture(t), v = f.view();
  writeFileSync(f.config, JSON.stringify({ roles: { lead: "codex" } }));
  f.save({ dev: { account: "/missing" } });
  rmSync(f.mod + "/lead", { recursive: true });
  writeFileSync(f.data + "/lead/codex-lead-prompt.md", "old {{LEAD_MD}}");
  await v.loadPrompts();
  assert.equal(v.prompts.codex, "old " + f.data + "/lead/LEAD.md");
  assert.match(v.prompts.claude, /Generated messages start with `Director:`\. A wake-up grants no authority\./);
  assert.ok(await v.loadSettings());
  v.poll(f.cx, []);
  await f.cx.task;
  assert.equal(f.pub["director.status.s"], undefined);
  assert.deepEqual(v.live.batch.profiles.codex.profile.args, ["--profile", "codex"]);
  rmSync(f.mod + "/bin/director-status");
  assert.ok(await v.loadSettings());
  assert.match(v.toolError, /director-status/);
  v.poll(f.cx, []);
  await f.cx.task;
  assert.ok(v.statusMissing);
});

test("choosing an engine twice is a no-op, switching one role leaves the other intact", (t) => {
  const v = fixture(t).view("settings");
  const lead = { engine: "claude", account: "A", model: "sonnet", mode: "safe", effort: "max" };
  const dev = { engine: "codex", account: "B", model: "custom" };
  v.draft = { lead: { ...lead }, dev: { ...dev } };
  v.chooseEngine(v.draft.lead, "claude");
  assert.deepEqual(v.draft, { lead, dev });
  v.chooseEngine(v.draft.lead, "codex");
  assert.deepEqual(v.draft, { lead: { engine: "codex", account: "", model: "", mode: "safe", effort: "" }, dev });
  v.chooseEngine(v.draft.dev, "codex");
  assert.deepEqual(v.draft.dev, dev);
});

test("stale final write, concurrent engine change and out-of-order loads cannot restore earlier choices", async (t) => {
  const f = fixture(t), v = f.view("settings");
  assert.ok(await v.loadSettings());
  v.draftBase = v.roles();
  const edit = v.roles();
  edit.lead.account = f.account;
  f.save({ lead: { engine: "codex" } });
  await assert.rejects(v.saveRoles(edit), /Tech lead · Account changed/);
  f.save({ lead: { engine: "claude" } });
  const read = v.readSettings.bind(v);
  v.readSettings = async () => {
    const snapshot = await read();
    f.save({ lead: { mode: "safe" } });
    return snapshot;
  };
  await assert.rejects(v.saveRoles(edit), /stale/);
  const main = f.view(), slow = await main.readSettings();
  let resolve;
  const delayed = new Promise((done) => { resolve = done; });
  main.readSettings = () => delayed;
  const earlier = main.loadSettings();
  delete main.readSettings;
  writeFileSync(f.state, "broken");
  assert.equal(await main.loadSettings(), false);
  resolve(slow);
  assert.equal(await earlier, false);
  assert.match(main.settingsError, /state.json/);
  f.ok(...main.leadArgv());
  assert.deepEqual(f.records(), []);
});

test("rules match the main checkout from a subdirectory and safe options stay in place", async (t) => {
  const f = fixture(t), v = f.view();
  mkdirSync(f.root + "/sub");
  v.folder = () => f.root + "/sub";
  f.save({ lead: { engine: "codex", mode: "safe", effort: "high", model: "custom" } });
  writeFileSync(f.config, JSON.stringify({ codex: "wrong", rules: [
    { prefix: f.root.split("/main repo")[0], codex: "wrong" },
    { prefix: "~/main repo/", codex: 'codex -m=old -cmodel_reasoning_effort=low --config=model=old --sandbox read-only --ask-for-approval=on-request --config=sandbox_mode=danger-full-access --no-alt-screen' }
  ] }));
  assert.ok(await v.loadSettings());
  assert.deepEqual(v.leadBase.argv, ["codex", "--sandbox", "read-only", "--ask-for-approval=on-request", "--no-alt-screen",
    "--no-daemon", "-m", "custom", "-c", 'model_reasoning_effort="high"']);
});

test("failed sends remove the private script, invalid commands never reach hc", async (t) => {
  const f = fixture(t), v = f.view();
  f.env.DIRECTOR_CLAUDE = "SECRET=private claude";
  assert.ok(await v.loadSettings());
  f.pane.failSend = true;
  await v.launchLead(v.owned.lead, null, f.cx);
  const input = f.sent[0][2];
  assert.doesNotMatch(input, /private/);
  assert.equal(existsSync(f.probe.dirs[0]), false);
  assert.match(v.notice, /Could not send/);
  for (const command of ["env -C /elsewhere claude", "env --split-string='claude --dangerously-skip-permissions'", "claude '"]) {
    f.env.DIRECTOR_CLAUDE = command;
    v.startLead(f.cx);
    await f.cx.task;
    assert.ok(v.settingsError);
    assert.equal(f.sent.length, 1);
  }
});

test("direct mise claude remains a program until it exits back to bash -i", async (t) => {
  const f = fixture(t), v = f.view(), { probe, pane, cx } = f;
  pane.program = { key: "claude" };
  pane.app = "claude-code"; // Can outlast the agent.
  let start;
  probe.afterKeys = (term) => {
    start = cx.now;
    pane.program = term.program = { key: "program", shell: false };
    term.foreground = { pid: 43, argv: ["mise", "claude"] };
  };
  probe.onSleep = (now, term) => {
    if (now - start < 1125) return;
    pane.program = term.program = { key: "shell", shell: true };
    term.foreground = { pid: 42, argv: ["bash", "-i"] };
  };
  await f.restart(v);
  assert.deepEqual(probe.calls.map((c) => c.now - start), [1125, 1200, 1200]);
  assert.deepEqual(f.sent.map((a) => a[0]), ["keys", "send"]);
  assert.equal(f.records().length, 1);
});

test("stale shell flags during a slow nested bash -c exit cannot trigger an early restart", async (t) => {
  const f = fixture(t), v = f.view(), { probe, pane, cx } = f;
  pane.program = { key: "claude" };
  const get = probe.get;
  probe.afterKeys = (term) => { term.program = { shell: true }; };
  probe.get = () => cx.now - probe.calls[0].now < 3675
    ? { ...get(), argv: ["bash", "-i"], foreground: { pid: 43, argv: ["bash", "-c", "source lead"] } }
    : get();
  await f.restart(v);
  assert.deepEqual(probe.calls.slice(-3).map((c) => c.now - probe.calls[0].now), [3675, 3750, 3750]);
  assert.deepEqual(f.sent.map((a) => a[0]), ["keys", "send"]);
  assert.equal(f.records().length, 1);
  assert.equal(v.notice, null);
});

test("restart never sends to a foreground bash -c wrapper after agent status disappears", async (t) => {
  const f = fixture(t), v = f.view(), { probe } = f;
  f.pane.program = { key: "claude" };
  const get = probe.get;
  probe.get = () => ({ ...get(), foreground: { pid: 43, argv: ["bash", "-c", "source lead"] } });
  await f.restart(v);
  assert.equal(get().status, null);
  assert.deepEqual(f.sent, [["keys", "t", "ctrl+c", "ctrl+c"]]);
  assert.deepEqual(probe.dirs, []);
  assert.match(v.notice, /shell.*Start lead/);
  assert.ok(f.cx.now - probe.calls[0].now >= 10000 && f.cx.now - probe.calls[0].now < 10075);
});

test("same-PID exec needs two consecutive interactive samples and a fresh check before the only send", async (t) => {
  const f = fixture(t), v = f.view(), { probe } = f;
  f.pane.program = { key: "claude" };
  const get = probe.get;
  probe.get = (n) => n === 1 || n === 3
    ? { ...get(), foreground: { pid: 42, argv: ["bash", "-c", "exec bash -i", "-i"] } }
    : get();
  await f.restart(v);
  assert.deepEqual(probe.calls.map((c) => c.dirs), [0, 0, 0, 0, 0, 1]);
  assert.equal(probe.calls[4].now - probe.calls[3].now, 75);
  for (const { args, options } of probe.calls) {
    assert.deepEqual(args, ["get", "t", "--json"]);
    assert.ok(options.timeout > 0 && options.timeout <= 1000);
  }
  assert.deepEqual(f.sent.map((a) => a[0]), ["keys", "send"]);
  assert.equal(f.records().length, 1);
  assert.equal(v.notice, null);
});

test("restart cancels and cleans up if the foreground changes during script preparation", async (t) => {
  const f = fixture(t), v = f.view(), { probe } = f;
  f.pane.program = { key: "claude" };
  const get = probe.get;
  probe.get = (n) => n < 3 ? get() : { ...get(), foreground: null };
  await f.restart(v);
  assert.deepEqual(f.sent.map((a) => a[0]), ["keys"]);
  assert.match(v.notice, /Start lead/);
  assert.equal(probe.dirs.length, 1);
  assert.equal(existsSync(probe.dirs[0]), false);
});

test("Start lead fails closed on missing, stale or non-interactive foreground data", async (t) => {
  const f = fixture(t), v = f.view(), { probe } = f;
  const term = probe.get();
  for (const change of [
    { status: "idle" }, { status: { state: "working" } }, { status: undefined },
    { foreground: null }, { foreground: { pid: 42 } }, { foreground: { pid: 43, argv: ["bash", "-i"] } },
    { foreground: { pid: 42, argv: ["bash", "-c", "source lead"] } },
    { foreground: { pid: 42, argv: ["bash", "-lc", "-i"] } },
    { foreground: { pid: 42, argv: ["bash", "-ic", "source lead"] } },
    { foreground: { pid: 42, argv: ["bash", "wrapper.sh", "-i"] } },
    { foreground: { pid: 42, argv: ["bash", "-i", "wrapper.sh"] } },
    { foreground: { pid: 42, argv: ["python", "-i"] } },
    { pid: 0, foreground: { pid: 0, argv: ["bash", "-i"] } }, { created_ms: 2 },
    { state: "finished" }, { address: "another" }, { machine: "remote" }, null,
  ]) {
    v.notice = null;
    probe.get = () => {
      if (!change) throw Error("timeout");
      return { ...term, ...change };
    };
    v.startLead(f.cx);
    await f.cx.task;
    assert.deepEqual(f.sent, []);
    assert.match(v.notice, /Start lead/);
    assert.equal(existsSync(probe.dirs.at(-1)), false);
  }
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
