// Render the real lead, team and dev banners against a small GPUI tree recorder.
import test from "node:test";
import { directorHost } from "./director-host.js";
import { palette, paneHeader } from "../mods/director/director.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import * as terms from "../mods/director/terms.js";

const source = readFileSync(new URL("../mods/director/main.js", import.meta.url), "utf8")
  .replace(/^import .*$/gm, "").replace("export default class", "class");
const theme = palette("dark");
const five = { label: "5h", percent: 13.2, resets_at: 1893456000 };
const week = { label: "week", percent: 54, resets_at: 1893459600 };
const lead = { engine: "claude", limits: [five, week], model: "Opus", effort: "high", mode: "yolo",
  cost_usd: 2, skill: "director", context: { percent: 42 }, account: { label: "long-account@example.org" } };
const dev = { ...lead, engine: "codex", limits: [week], model: "GPT", tokens: { total: 1234 } };

function element(path) {
  const node = { path, kids: [], attrs: {} };
  const el = new Proxy(node, { get(target, key) {
    if (key in target) return target[key];
    return (...args) => {
      if (key === "when") { if (args[0]) args[1](el); }
      else if (key === "child") node.kids.push(args[0]);
      else if (key === "children") node.kids.push(...args[0]);
      else node.attrs[key] = args[0] ?? true;
      return el;
    };
  } });
  return el;
}

function tree(el) {
  return [el, ...el.kids.filter(child => typeof child !== "string").flatMap(tree)];
}

function render(slot, width, stacked, { theme: t = theme, zoom = 1, opened = false, status = lead, multi = false, session = dev, state = "working", progress,
  created_ms, denseTeam, engines = ["codex"], agents = null, profiles = { codex: { profile: dev, account: "default" } }, devRole = {}, devLabels = {} } = {}) {
  const h = { ...directorHost(element), ...terms, View: class {}, TicketsPart: { devNumber: (n) => /^[1-9]\d*$/.test(String(n ?? "")) ? Number(n) : null }, div: element, h_flex: element, v_flex: element, svg: element, image: element,
    props: () => ({ slot, space: "s", folder: "/repo" }), spaces: () => [{ id: "s" }], panes: () => [],
    settings: () => ({ zoom }),
    terminals: () => [{ address: "t2", state: "live", cwd: "/repo", name: "dr-task", status: state, created_ms,
      labels: { "director.role": "dev", "director.slug": "task", "director.task": "A long task title ".repeat(10), ...devLabels } }] };
  const { Director, live, setPrograms } = vm.runInNewContext(source + "\n({ Director, live, setPrograms: (m) => { programs = m; } })", h);
  if (agents) setPrograms(new Map(agents.map(a => [a.key, a])));
  live.set("s", { batch: { lead: "t1", status: { t1: status, t2: session }, profiles }, review: { cards: { progress: { task: progress } } } });
  const view = Object.assign(new Director(), { ready: true, spaceId: "s", denseTeam, shownDev: () => opened ? "t2" : null,
    roles: () => ({ lead, dev: { engine: "codex", account: "default", mode: "yolo", multi_account: { enabled: multi }, engines,
      agents: { claude: { account: "/claude-b", mode: "safe" }, codex: { account: "default", mode: "yolo" } }, ...devRole } }) });
  const header = tree(view.renderHead(t)).find(el => el.attrs.id === "director-head-" + slot);
  header.attrs.on_size_change({ width: width * zoom, height: (stacked ? 52 : 32) * zoom }, { notify() {} });
  const nodes = tree(view.renderHead(t));
  return Object.assign(id => tree(nodes.find(el => el.attrs.id === id)), { view });
}

const turning = el => el.path?.endsWith("/spinner.svg") && el.attrs.spin;
const labels = nodes => nodes.flatMap(el => el.kids.filter(child => typeof child === "string"));

test("the launch warning names the command and shows the fix on compact and stacked banners", () => {
  for (const stacked of [true, false]) {
    const status = { ...lead, dropped_args: "mise run lead" };
    const header = render("lead", 380, stacked, { status })("director-head-lead");
    const session = { ...dev, dropped_args: "launch" };
    const card = render("feed", 320, stacked, { session })("director-dev-t2");
    for (const [nodes, command] of [[header, "mise run lead"], [card, "launch"]]) {
      const message = '⚠ ' + command + ' drops arguments. Forward "$@".';
      assert.equal(nodes.find(el => el.kids.includes(message)).attrs.tooltip, message);
    }
    assert.ok(header.some(el => el.attrs.id === "director-gear-lead"));
  }
});

test("the context tooltip names the limit behind the percentage when it is not the window", () => {
  const tip = (context, engine = "claude") => render("lead", 900, true, { status: { ...lead, engine, context } })("director-head-lead")
    .map(el => el.attrs.tooltip).find(text => /^Context:/.test(text));
  assert.equal(tip({ used: 227430, window: 1000000, percent: 57, limit: 400000 }),
    "Context: 227k / 1M tokens\n57% of about 400k, the limit behind Claude Code's own percentage");
  assert.match(tip({ used: 313395, window: 1000000, percent: 78, limit: 400000 }), /of about 400k/);
  assert.equal(tip({ used: 24000, window: 200000, percent: 13, limit: 180000 }),
    "Context: 24k / 200k tokens\n13% of about 180k, the limit behind Claude Code's own percentage");
  // Without a limit from director-status, and for other engines, keep the short text. The two figures alone name a wrong one.
  for (const context of [{ used: 10000, window: 1000000, percent: 3 }, { used: 227430, window: 1000000, percent: 57 },
    { used: 92000, window: 1000000, percent: 9.2 }, { used: 4000, window: 1000000, percent: 1 },
    { used: 144000, window: 200000, percent: 72.4 }, { used: 0, window: 200000, percent: 0 }, { used: 50000, window: 200000 }])
    assert.match(tip(context), /^Context: \S+ \/ \S+ tokens$/);
  assert.match(tip({ used: 100000, window: 400000, percent: 40, limit: 250000 }, "codex"), /tokens$/);
});

test("narrow lead and team headings start with one fixed-size themed role icon", () => {
  for (const theme of [palette("dark"), palette("light", false, "#539BFF")]) {
    for (const [slot, name] of [["lead", "lead"], ["feed", "team"]]) {
      const header = render(slot, 300, true, { theme })("director-head-" + slot);
      const [icon, title] = header[0].kids[0].kids;
      assert.equal(icon.path, `mods/director/brand/${name}.svg`);
      assert.equal(icon.attrs.size, 18);
      assert.equal(icon.attrs.flex_none, true);
      assert.equal(icon.attrs.text_color, theme.secondary);
      assert.equal(title.kids[0], slot === "lead" ? "Tech lead" : "Dev team");
      assert.ok(!header.some(el => el.path?.includes("/Director")));
    }
  }
});

test("the session or terminal engine identifies devs independently of their number and default role", () => {
  for (const [number, engine, label, symbol, color] of [
    [1, "codex", "claude", "slashes", theme.doing], [2, "claude", "codex", "asterisk", theme.action],
    [4, null, "codex", "slashes", theme.doing], [5, "agy", null, "sparkle", theme.attention],
    [6, "custom", null, "grid", theme.review], [7, null, null, "grid", theme.review],
  ]) {
    const nodes = render("feed", 440, true, { session: engine && { ...dev, engine },
      devLabels: { "director.number": String(number), "director.engine": label } })("director-dev-t2");
    assert.ok(labels(nodes).includes(`Dev 0${number}`));
    const icon = nodes.find(node => node.path === `mods/director/brand/${symbol}.svg`);
    assert.equal(icon?.attrs.text_color, color);
  }
});

for (const stacked of [true, false]) for (const width of [300, 380, 440]) {
  test(`usage at ${width}px, ${stacked ? "two lines" : "one line"}`, () => {
    const header = render("lead", width, stacked)("director-head-lead");
    assert.ok(labels(header).includes("5h 13%"));
    const feed = render("feed", width, stacked);
    const opened = render("feed", width, stacked, { opened: true })("director-dev-t2");
    assert.ok(labels(opened).includes("← Devs"));
    assert.ok(!labels(feed("director-head-feed")).includes("wk 54%"));
    for (const banner of [header, feed("director-dev-t2"), opened]) {
      const chip = banner.find(el => el.kids.includes("wk 54%"));
      assert.ok(chip);
      assert.equal(chip.attrs.flex_none, true);
      assert.equal(chip.attrs.tooltip, `Weekly usage limit · 54% used · resets ${terms.fmtReset(week.resets_at)}`);
    }
  });
}

test("one compact limit outlasts all other figures, then disappears if even that cannot fit", () => {
  const narrow = width => render("lead", width, true)("director-head-lead");
  const one = narrow(90);
  assert.deepEqual(labels(tree(one[0].kids[1])), ["5h 13%"]);
  assert.ok(!labels(narrow(40)).includes("5h 13%"));
  const wide = narrow(900);
  const bar = wide.find(el => el.kids.includes("5h"));
  assert.ok(labels(wide).includes("week"));
  const compact = one.find(el => el.kids.includes("5h 13%"));
  assert.equal(compact.attrs.tooltip, bar.attrs.tooltip);
  assert.match(compact.attrs.tooltip, /13\.2% used/);
  assert.equal(compact.attrs.text_color, tree(bar).find(el => el.attrs.h_full === true).attrs.bg);
});

test("missing and multi-account usage stay distinct from zero usage", () => {
  const status = { ...lead, limits: [{ ...five, percent: null }, { ...week, percent: 0 }] };
  const header = render("lead", 300, true, { status })("director-head-lead");
  assert.ok(labels(header).includes("wk 0%"));
  assert.ok(!labels(header).includes("5h 0%"));
  const feed = render("feed", 300, false, { multi: true });
  assert.ok(!labels(feed("director-head-feed")).includes("wk 54%"));
  assert.ok(labels(feed("director-dev-t2")).includes("wk 54%"));
});

test("lead and team share the title row, chip row, insets and bottom border", () => {
  assert.equal(paneHeader.height, 52);
  for (const width of [320, 960]) for (const slot of ["lead", "feed"]) {
    const [header] = render(slot, width, true)("director-head-" + slot);
    assert.equal(header.attrs.h, paneHeader.height);
    assert.equal(header.attrs.px, paneHeader.inset);
    assert.equal(header.attrs.pt, paneHeader.gap);
    assert.equal(header.attrs.gap, paneHeader.gap);
    assert.equal(header.attrs.border_b_1, true);
    assert.equal(header.attrs.border_color, theme.stroke);
    assert.deepEqual(header.kids.map(row => row.attrs.h), [24, 20]);
  }
});

test("the lead header stays compact and gives the place priority below 700px", () => {
  const status = { ...lead, place: { cwd: "/acme-shop", repo_name: "acme-shop", branch: "main" } };
  const header = width => render("lead", width, true, { status })("director-head-lead");
  const narrow = header(620);
  assert.ok(labels(narrow).includes("Tech lead"));
  assert.ok(labels(narrow).includes("· Claude Code"));
  assert.ok(labels(narrow).includes("Brief"));
  assert.ok(labels(narrow).includes("Terminal"));
  assert.equal(narrow[0].attrs.h, paneHeader.height);
  assert.equal(narrow[0].attrs.justify_center, undefined);
  assert.ok(labels(narrow).includes("acme-shop · main"));
  assert.ok(!labels(narrow).includes(lead.account.label));
  assert.ok(narrow.some(el => el.attrs.tooltip?.includes(lead.account.label)));
  assert.ok(labels(header(700)).includes(lead.account.label));
  const team = render("feed", 620, true, { status })("director-head-feed");
  assert.ok(!labels(team).includes("acme-shop · main"));
  assert.ok(labels(team).includes("1 · 1 working"));
});

test("limits stay dim below 70% in both compact and expanded form", () => {
  const status = { ...lead, limits: [{ ...five, percent: 69 }, { ...week, percent: 70 }] };
  const compact = render("lead", 320, true, { status })("director-head-lead");
  assert.equal(compact.find(el => el.kids.includes("5h 69%")).attrs.text_color, theme.dim);
  assert.equal(compact.find(el => el.kids.includes("wk 70%")).attrs.text_color, theme.attention);
  const expanded = render("lead", 900, true, { status })("director-head-lead");
  const fill = label => tree(expanded.find(el => el.kids.includes(label))).find(el => el.attrs.h_full).attrs.bg;
  assert.equal(fill("5h"), theme.dim);
  assert.equal(fill("week"), theme.attention);
});

test("dev age stays visible beside progress and before the first report, even in dense cards", () => {
  for (const denseTeam of [true, false]) for (const opened of [true, false]) {
    for (const [minutes, expected, progress] of [[12, "12m"], [65, "1h 5m", { pct: 42 }]]) {
      const created_ms = Date.now() - minutes * 60000;
      const card = render("feed", 270, true, { denseTeam, opened, created_ms, progress })("director-dev-t2");
      const age = card.find(el => el.attrs.tooltip === "Time since start");
      assert.ok(age.kids.includes(expected));
      assert.equal(age.attrs.flex_none, true);
      assert.equal(age.attrs.text_color, theme.muted);
      const row = card.find(el => el.kids.includes(age));
      assert.equal(labels(tree(row)).includes("42%"), !!progress);
    }
  }
});

test("dev title, state, slug, mode and progress have distinct space at 320px and on a wide screen", () => {
  for (const width of [320, 1000]) {
    const session = { engine: "gemini", engine_name: "Gemini" };
    const card = render("feed", width, true, { state: "blocked", session, progress: { pct: 30 } })("director-dev-t2");
    for (const text of ["A long task title ".repeat(10), "Needs lead", "task", "Gemini · Auto-approve", "30%"])
      assert.ok(labels(card).includes(text), text);
    assert.ok(card.some(el => el.attrs.tooltip?.includes("Configured mode")));
    assert.ok(card.some(el => el.attrs.w === "30%" && el.attrs.bg === theme.attention));
    assert.equal(card.find(el => el.kids.includes("30%")).attrs.text_color, theme.attention);
    const full = render("feed", width, true, { state: "working" })("director-dev-t2");
    assert.ok(labels(full).includes("Working"));
    assert.equal(full.filter(turning).length, 1);
  }
});

// The Dev Team header: every allowed agent, the default first, with usage in badge tooltips.
const catalog = [{ key: "claude", name: "Claude", installed: true }, { key: "codex", name: "Codex", installed: true },
  { key: "agy", name: "Antigravity", installed: false }, { key: "pi", name: "Pi", installed: true }];
const claudeProfile = { engine: "claude", account: { label: "b@example.org", dir: "/claude-b" }, limits: [five, week] };
const codexProfile = { ...dev, account: { label: "c@example.org", dir: "/codex-c" }, limits: [{ ...week, percent: 30 }] };
const team = (width, stacked, options = {}) => render("feed", width, stacked, { engines: ["agy", "pi", "claude", "codex"],
  agents: catalog, profiles: { codex: { profile: codexProfile, account: "default" }, claude: { profile: claudeProfile, account: "" } },
  ...options })("director-head-feed");
const badge = (header, name) => header.find(el => el.attrs.tooltip?.startsWith(`${name} · `) && el.attrs.font_semibold);

test("the team header shows every allowed agent, the default first, then the Settings order", () => {
  const header = team(1200, true);
  const names = header.filter(el => el.attrs.font_semibold && el.attrs.border_1).map(el => labels(tree(el))[0]);
  assert.deepEqual(names, ["Codex", "Claude", "Pi", "Antigravity"]);
  const codex = badge(header, "Codex");
  const accountLine = ({ account }) => `Account: ${account.label} (${account.dir})`;
  assert.ok(codex.attrs.tooltip.startsWith([
    "Codex · Default for new devs", "Running now: 1 dev (A long task title A lon…)", accountLine(codexProfile),
    "Model and reasoning: Default · Default", "Mode: Full access", "", "Plan usage", "",
  ].join("\n")));
  assert.match(codex.attrs.tooltip, /\nWeek ▓▓▓░{7} 30% used · resets .+\nPlenty left$/);
  assert.deepEqual(labels(tree(codex)), ["Codex", "1"]);
  assert.notEqual(codex.attrs.border_color, badge(header, "Claude").attrs.border_color);
  assert.ok(badge(header, "Claude").attrs.tooltip.startsWith([
    "Claude · Allowed for new devs", "No dev running on it", accountLine(claudeProfile),
    "Model and effort: Default · Default", "Mode: Default permissions", "",
  ].join("\n")));
  const agy = badge(header, "Antigravity");
  assert.equal(agy.attrs.opacity, 0.45);
  assert.match(agy.attrs.tooltip, /Not installed/);
  assert.equal(badge(header, "Pi").attrs.opacity, undefined);
  assert.match(badge(header, "Pi").attrs.tooltip, /Configured mode: Auto-approve/);
});

test("legacy settings allow the lead engine, and a dev on a removed agent still shows", () => {
  const legacy = team(1200, true, { engines: null, session: { engine: "pi" } });
  assert.deepEqual(legacy.filter(el => el.attrs.font_semibold && el.attrs.border_1).map(el => labels(tree(el))[0]),
    ["Codex", "Claude", "Pi"]);
  assert.match(badge(legacy, "Pi").attrs.tooltip, /^Pi · No longer allowed for new devs\nRunning now: 1 dev \(/);
  const off = team(1200, true, { engines: null, devRole: { lead_as_dev: false } });
  assert.deepEqual(off.filter(el => el.attrs.font_semibold && el.attrs.border_1).map(el => labels(tree(el))[0]), ["Codex"]);
});

// roles() keeps Claude's saved /claude-b, but without the lead on that account director-dev starts it on the default one.
test("the team header keeps plan usage in badge tooltips at every width", () => {
  for (const stacked of [true, false]) for (const width of [200, 380, 700, 1200]) {
    const header = team(width, stacked);
    const shown = labels(header);
    assert.ok(shown.includes("Dev team") && shown.includes("1 · 1 working") && shown.includes("⚙"));
    assert.ok(!shown.some(l => /%|^(5h|day|wk|week|n\/a)$/.test(l)));
    assert.match(badge(header, "Claude").attrs.tooltip, /\nPlan usage\n5h ▓░{9} 13% used · resets .+\nWeek ▓{5}░{5} 54% used · resets .+\nWeek: On track$/);
    assert.match(badge(header, "Codex").attrs.tooltip, /\nWeek ▓▓▓░{7} 30% used/);
    assert.match(badge(header, "Pi").attrs.tooltip, /\nPlan usage\nBasic agent: no usage data$/);
  }
  assert.equal(team(120, false).find(el => el.kids.includes("Dev team")).attrs.flex_none, true);
});

test("team account pills appear from 320px when all badges and accounts fit", () => {
  for (const stacked of [true, false]) {
    const single = width => labels(team(width, stacked, { engines: ["codex"] }));
    assert.ok(!single(319).includes("c@example.org"));
    assert.equal(single(320).includes("c@example.org"), stacked, "only the second line has enough room");
    assert.ok(single(440).includes("c@example.org"));
    const narrow = labels(team(440, stacked)), wide = labels(team(800, stacked));
    for (const account of ["b@example.org", "c@example.org"]) {
      assert.ok(!narrow.includes(account));
      assert.ok(wide.includes(account));
    }
  }
});

test("a profile for another account is ignored, multiple accounts keep the warning and hide usage", () => {
  const stale = team(1200, true, { profiles: { claude: { profile: claudeProfile, account: "/other" } } });
  assert.ok(!labels(stale).includes("b@example.org"));
  assert.match(badge(stale, "Claude").attrs.tooltip, /\nPlan usage\nNo usage report yet$/);
  const multi = team(1200, true, { multi: true });
  const text = labels(multi);
  assert.ok(text.includes("⚠ MULTI") && text.includes("multi user"));
  assert.ok(badge(multi, "Codex") && badge(multi, "Claude"));
  assert.ok(!text.some(l => /%$|^week$|@/.test(l)));
});

test("usage words: levels at 75 and 90 %, ten-cell bars, 5h before week, rounded percentages", () => {
  assert.deepEqual([0, 74.9, 75, 89.9, 90, 100].map(terms.usageLevel), ["ok", "ok", "high", "high", "out", "out"]);
  assert.equal(terms.usageVerdict([{ label: "5h", percent: 20 }, { label: "week", percent: 76 }]), "Week: Getting high");
  assert.equal(terms.usageVerdict([{ label: "week", percent: 91 }]), "Nearly out");
  assert.equal(terms.usageVerdict([{ label: "5h", percent: null }]), null);
  assert.equal(terms.usageBar(31), "▓▓▓░░░░░░░");
  assert.equal(terms.usageBar(0), "░".repeat(10));
  assert.equal(terms.usageBar(140), "▓".repeat(10));
  assert.deepEqual(terms.usageLimits([{ label: "week opus", percent: 3 }, week, { label: "day", percent: null }, five])
    .map(l => l.label), ["5h", "week", "week opus"]);
  assert.equal(terms.usageLine({ ...five, percent: 31.4 }), `5h ▓▓▓░░░░░░░ 31% used · resets ${terms.fmtReset(five.resets_at)}`);
  assert.equal(terms.usageLine({ label: "week", percent: 54, resets_at: null }), "Week ▓▓▓▓▓░░░░░ 54% used");
});

// A fixed "now" (ms) and resets placed relative to it: the share of each window gone is exact.
const NOW = Date.UTC(2026, 11, 19, 12, 0, 0);
const inWindow = (label, percent, gone, length) => ({ label, percent, resets_at: NOW / 1000 + (1 - gone) * length });
const weekAt = (percent, gone) => inWindow("week", percent, gone, 7 * 86400);
const fiveAt = (percent, gone) => inWindow("5h", percent, gone, 5 * 3600);

test("usage pace: window lengths, share gone, projection at the reset and when it would run out", () => {
  assert.deepEqual(["5h", "week", "week opus", "day", "2d", "90m", "?", null].map(terms.windowSeconds),
    [18000, 604800, 604800, 86400, 172800, 5400, null, null]);
  const pace = terms.usagePace(weekAt(58, 2 / 7), NOW);
  assert.ok(Math.abs(pace.elapsed - 2 / 7) < 1e-9 && Math.abs(pace.projected - 203) < 1e-9);
  assert.equal(pace.outAt, Math.round(NOW / 1000 + (42 / 58) * 2 * 86400));
  assert.deepEqual(terms.usagePace(weekAt(10, 0.5), NOW).outAt, null, "on course to stay under 100%: no run-out time");
  const early = terms.usagePace(fiveAt(30, 0.04), NOW);
  assert.ok(Math.abs(early.elapsed - 0.04) < 1e-9 && Math.abs(early.projected - 600) < 1e-9, "early in the window: time gone floored at 5%");
  assert.equal(terms.usagePace({ label: "week", percent: 40, resets_at: null }, NOW).elapsed, null);
  assert.equal(terms.usagePace({ label: "?", percent: 40, resets_at: NOW / 1000 + 60 }, NOW).elapsed, null);
  assert.equal(terms.usagePace({ label: "5h", percent: 40, resets_at: NOW / 1000 + 86400 }, NOW).elapsed, null,
    "a reset further away than the window is long gives no pace");
  assert.equal(terms.usagePace({ label: "5h", percent: 40, resets_at: NOW / 1000 - 60 }, NOW).elapsed, 1);
});

test("a few percent used right after a reset never announce running out now", () => {
  for (const [percent, gone, outAfter] of [[5, 0, 0.95], [6, 0.01, 47 / 60]]) {
    const { outAt, projected } = terms.usagePace(fiveAt(percent, gone), NOW);
    assert.ok(projected >= 100, "still burning fast");
    assert.ok(Math.abs(outAt - (NOW / 1000 + outAfter * 5 * 3600)) <= 1, `${percent}%: ${(outAt - NOW / 1000) / 60} min`);
  }
});

test("usage verdicts follow the pace: plenty, on track, getting high, burning fast, nearly out", () => {
  const one = (limit) => terms.usageVerdict([limit], NOW);
  assert.equal(one(weekAt(20, 0.5)), "Plenty left");
  assert.equal(one(weekAt(40, 0.5)), "On track");
  assert.equal(one(weekAt(55, 0.9)), "On track", "half used but on course: not plenty");
  assert.equal(one(weekAt(45, 0.5)), "Getting high", "projected 90%");
  assert.equal(one(weekAt(76, 0.95)), "Getting high", "75% used, whatever the pace");
  const outAt = terms.usagePace(weekAt(58, 2 / 7), NOW).outAt;
  assert.equal(one(weekAt(58, 2 / 7)), `Burning fast: out around ${terms.fmtReset(outAt, NOW)} at this pace`);
  assert.equal(one(weekAt(91, 0.99)), "Nearly out");
  assert.ok(one(fiveAt(55, 0.02)).startsWith("Burning fast"), "a burst early in the window still projects");
  assert.equal(one(fiveAt(2, 0.02)), "Plenty left");
  // The reported case: 58% and 67% of the week used a third of the way in are not "Plenty left".
  assert.match(terms.usageVerdict([fiveAt(10, 0.5), weekAt(58, 0.31)], NOW), /^Week: Burning fast: out around .+ at this pace$/);
  assert.match(terms.usageVerdict([weekAt(67, 0.31)], NOW), /^Burning fast/);
  assert.equal(terms.usageVerdict([fiveAt(10, 0.5), weekAt(20, 0.5)], NOW), "Plenty left", "no window to name");
  assert.equal(terms.usageVerdict([fiveAt(95, 0.5), weekAt(58, 0.31)], NOW), "5h: Nearly out", "the worst window wins");
  const status = terms.usageStatus([fiveAt(10, 0.5), weekAt(58, 0.31)], NOW);
  assert.deepEqual([status.level, status.label, status.window], ["high", "Burning fast", "week"]);
  assert.deepEqual([weekAt(20, 0.5), weekAt(40, 0.5), weekAt(45, 0.5), weekAt(58, 0.31), weekAt(91, 0.99)]
    .map((l) => terms.usageLevel(l, NOW)), ["ok", "ok", "high", "high", "out"]);
});

test("each usage line shows how much of its window is gone", () => {
  const week58 = weekAt(58, 2 / 7);
  assert.equal(terms.usageLine(week58, NOW),
    `Week ▓▓▓▓▓▓░░░░ 58% used · 29% of the week gone · resets ${terms.fmtReset(week58.resets_at, NOW)}`);
  assert.equal(terms.usagePaceText(fiveAt(30, 0.5), NOW), "50% of the 5h gone");
  assert.equal(terms.usagePaceText(inWindow("week opus", 5, 0.1, 7 * 86400), NOW), "10% of the week gone");
  assert.equal(terms.usagePaceText(inWindow("day", 5, 0.25, 86400), NOW), "25% of the day gone");
  assert.equal(terms.usagePaceText({ label: "week", percent: 5, resets_at: null }, NOW), null);
});

test("a header limit chip on course to run out is coloured and says so on hover", () => {
  const nowSec = Date.now() / 1000;
  const burning = { label: "week", percent: 40, resets_at: Math.round(nowSec + 5 * 86400) };
  const header = render("lead", 380, true, { status: { ...lead, limits: [burning] } })("director-head-lead");
  const chip = header.find(el => el.kids.includes("wk 40%"));
  assert.ok(chip);
  assert.notEqual(chip.attrs.text_color, theme.dim);
  assert.match(chip.attrs.tooltip, /^Weekly usage limit · 40% used · 29% of the week gone · resets .+\nBurning fast: out around .+ at this pace$/);
});

test("a badge tooltip names its devs, warns as usage climbs and says why usage is missing", () => {
  const high = { ...codexProfile, limits: [{ ...five, percent: 80 }, { ...week, percent: 40 }] };
  const tip = (options, name = "Codex") => badge(team(1200, true, options), name).attrs.tooltip;
  const codex = tip({ devLabels: { "director.number": "3" }, profiles: { codex: { profile: high, account: "default" } } });
  assert.match(codex, /\nRunning now: 1 dev \(Dev #3\)\n/);
  assert.match(codex, /\n5h ▓{8}░░ 80% used · resets .+\nWeek ▓{4}░{6} 40% used · resets .+\n5h: Getting high$/);
  const out = { ...codexProfile, limits: [{ ...week, percent: 95 }] };
  assert.match(tip({ profiles: { codex: { profile: out, account: "default" } } }), /\nNearly out$/);
  assert.match(tip({ profiles: {} }), /\nAccount: default account\n[\s\S]*\nPlan usage\nNo usage report yet$/);
  const missing = team(1200, true, { profiles: { codex: { profile: { ...codexProfile, limits: null }, account: "default" } } });
  assert.ok(!labels(missing).includes("n/a"));
  assert.ok(labels(missing).includes("c@example.org"));
  assert.match(badge(missing, "Codex").attrs.tooltip,
    /\nPlan usage\nNo usage report yet for this account: it shows after its first session$/);
  assert.match(tip({ multi: true }), /\nPlan usage\nMultiple account devs: each dev's header shows its own usage$/);
  assert.ok(!tip({ multi: true }).includes("Account:"));
  assert.match(tip({}, "Claude"), /\nNo dev running on it\n/);
});

test("planUsage lists each polled account with usage once, then the lead's own account", () => {
  const usage = options => render("feed", 1200, true, options).view.planUsage();
  const leadAccount = { label: "lead@example.org", dir: "/claude-lead", default: true };
  const rows = usage({ status: { ...lead, account: leadAccount },
    profiles: { codex: { profile: codexProfile, account: "default" }, claude: { profile: claudeProfile, account: "" },
      pi: { profile: { engine: "pi", account: null, limits: null }, account: "" } } });
  assert.deepEqual(JSON.parse(JSON.stringify(rows)).map(r => [r.engine, r.account?.label, r.roles.join("+"), r.limits.map(l => l.label).join(",")]), [
    ["codex", "c@example.org", "devs", "week"], ["claude", "b@example.org", "devs", "5h,week"],
    ["claude", "lead@example.org", "lead", "5h,week"]]);
  assert.equal(rows[2].account.default, true);
  const shared = usage({ status: { ...lead, account: claudeProfile.account },
    profiles: { claude: { profile: claudeProfile, account: "" } } });
  assert.equal(JSON.stringify(shared.map(r => r.roles)), '[["devs","lead"]]');
  assert.equal(usage({ status: { ...lead, limits: null }, profiles: {} }).length, 0);
});

test("an Antigravity dev and its team badge tooltip show its weekly limit, effort and permission mode", () => {
  const agyWeek = { label: "week", percent: 40, resets_at: 1893459600, group: "Gemini Models" };
  const session = { engine: "agy", engine_name: "Antigravity", model: "model-a-low", model_label: "Model A (Low)",
    effort: "low", mode: "yolo", limits: [agyWeek], account: { label: "user@example.org", dir: "/home/u/.gemini/antigravity-cli", default: true } };
  const card = render("feed", 900, true, { opened: true, session })("director-dev-t2");
  const text = labels(card);
  for (const label of ["Model A · low", "Skip permissions", "week"]) assert.ok(text.includes(label), label);
  const chip = card.find(el => el.attrs.tooltip?.startsWith("Weekly usage limit · 40% used"));
  assert.ok(chip);
  assert.ok(labels(render("feed", 400, true, { opened: true, session })("director-dev-t2")).includes("wk 40%"));
  assert.ok(!text.includes("limits: n/a"));
  const header = team(1200, true, { engines: ["agy"], agents: [...catalog.slice(0, 2), { key: "agy", name: "Antigravity", installed: true }],
    profiles: { codex: { profile: codexProfile, account: "default" },
      agy: { profile: { engine: "agy", account: session.account, limits: [agyWeek] }, account: "" } },
    devRole: { agents: { codex: { account: "default", mode: "yolo" }, agy: { account: "", mode: "safe" } } } });
  assert.match(badge(header, "Antigravity").attrs.tooltip,
    /^Antigravity · Allowed for new devs\n[\s\S]*\nAccount: user@example.org \(default account\)\n[\s\S]*\nMode: Agent mode\n\nPlan usage\nWeek ▓{4}░{6} 40% used · resets .+\nPlenty left$/);
  assert.ok(!labels(header).includes("week"));
  // A day window, when agy reports one, shows before the week in the tooltip and the side panel's Plan usage card.
  const agyDay = { label: "day", percent: 80, resets_at: 1893459600 };
  const profiles = { agy: { profile: { engine: "agy", account: session.account, limits: [agyWeek, agyDay] }, account: "" } };
  const both = team(1200, true, { engines: ["agy"], agents: [...catalog.slice(0, 2), { key: "agy", name: "Antigravity", installed: true }],
    profiles, devRole: { agents: { agy: { account: "", mode: "yolo" } } } });
  assert.match(badge(both, "Antigravity").attrs.tooltip, /\nPlan usage\nDay ▓{8}░░ 80% used · resets .+\nWeek ▓{4}░{6} 40% used · resets .+\nDay: Getting high$/);
  for (const label of ["day", "week"]) assert.ok(!labels(both).includes(label), label);
  const rows = render("feed", 1200, true, { status: lead, profiles }).view.planUsage();
  const agyRow = rows.find(r => r.engine === "agy");
  assert.equal(agyRow.name, "Antigravity");
  assert.equal(agyRow.limits.map(l => l.label).join(","), "day,week");
  assert.equal(agyRow.roles.join("+"), "devs");
});

test("a live dev without agent status has a dim unknown state and no engine background", () => {
  for (const opened of [false, true]) {
    const card = render("feed", 640, true, { state: null, opened, session: { ...dev, state: "live" } })("director-dev-t2");
    assert.equal(card[0].attrs.bg, theme.tile);
    assert.ok(card.some(el => el.attrs.text_color === theme.muted && labels(tree(el)).includes("Unknown")));
    assert.ok(!labels(card).includes("Idle"));
    const idle = render("feed", 640, true, { state: "idle", opened })("director-dev-t2");
    assert.ok(labels(idle).includes("Idle"));
    assert.equal(idle[0].attrs.bg, theme.tile);
  }
});

test("only active work animates, including on the lead, and a quota warning alone never stops work", () => {
  for (const [state, percent, text, color] of [
    ["working", 95, "Working", theme.working], ["working", 100, "Working", theme.working],
    ["blocked", 99, "Needs lead", theme.attention], ["idle", 100, "Quota reached", theme.danger],
    ["disconnected", 100, "Disconnected", theme.danger], ["exited", 12, "Stopped", theme.muted],
    ["starting", 0, "Starting", theme.doing], ["queued", 0, "Queued", theme.muted],
  ]) {
    const limits = [{ ...week, percent }];
    const session = { ...dev, state, limits };
    const nodes = render("feed", 430, true, { session, state, progress: { pct: 42 } })("director-dev-t2");
    assert.ok(labels(nodes).includes(text), text);
    assert.ok(nodes.some(el => el.attrs.w === "42%" && el.attrs.bg === color));
    for (const panel of [nodes, render("lead", 850, true, { status: { ...lead, state, limits } })("director-head-lead")])
      assert.equal(panel.filter(turning).length, state === "working" ? 1 : 0);
  }
});

test("engine filters toggle without changing the configured default or terminal selection", () => {
  const feed = render("feed", 600, true, { engines: ["claude", "codex"] });
  const click = key => feed("director-head-feed").find(el => el.attrs.id === "director-filter-" + key).attrs.on_click({}, { notify() {} });
  click("claude");
  assert.equal(feed.view.teamFilter, "claude");
  const filtered = labels(tree(feed.view.renderHead(theme)));
  assert.ok(filtered.includes("Show all") && !filtered.includes("Working"));
  assert.equal(feed.view.roles().dev.engine, "codex");
  assert.equal(feed.view.shownDev(), null);
  click("codex");
  assert.ok(labels(tree(feed.view.renderHead(theme))).includes("Working"));
  const active = tree(feed.view.renderHead(theme)).find(el => el.attrs.id === "director-filter-codex");
  active.attrs.on_click({}, { notify() {} });
  assert.equal(feed.view.teamFilter, null);
});

test("one session tag attributes both values and retains the tooltip at narrow widths", () => {
  for (const [slot, id, label, tip] of [
    ["lead", "director-head-lead", "Opus · high", "Model: Opus · Session status\nEffort: high · Session status"],
    ["feed", "director-dev-t2", "GPT · high", "Model: GPT · Session status\nReasoning: high · Session status"],
  ]) {
    const wide = render(slot, 900, true)(id);
    assert.deepEqual(labels(wide.filter(node => node.attrs.truncate)).filter(text => text.includes("high")), [label]);
    assert.equal(wide.filter(node => node.attrs.tooltip === tip).length, 1);
  }
  const preview = render("lead", 800, true, { status: { engine: "claude", model_label: "New" } })("director-head-lead");
  assert.ok(preview.some(node => node.attrs.tooltip === "Model: New · Session status\nEffort: high · Director settings"));
  const compact = render("lead", 230, true)("director-head-lead");
  assert.ok(labels(compact).includes("Opus"));
  assert.ok(compact.some(node => node.attrs.tooltip?.includes("Effort: high")));
  assert.ok(labels(compact).includes("wk 54%"));
});

test("zoomed headers use logical pixels for account, effort, skill and usage", () => {
  for (const zoom of [0.56, 1, 1.5]) {
    const wide = render("lead", 840, true, { zoom })("director-head-lead");
    for (const label of [lead.account.label, "Opus · high", "skill: director", "week"])
      assert.ok(labels(wide).includes(label), label);
    assert.ok(labels(render("lead", 380, true, { zoom })("director-head-lead")).includes("wk 54%"));
  }
});

test("selected detail keeps the dev symbol, notes and Back with an accent border", () => {
  const devLabels = { "director.number": "5", "director.slug": "task", "director.project": "/repo" };
  for (const opened of [true, false]) {
    const panel = render("feed", 430, true, { devLabels, opened, session: dev })("director-dev-t2");
    assert.equal(panel[0].attrs.border_color, opened ? theme.action : theme.stroke);
    assert.ok(labels(panel).includes("Dev 05") && labels(panel).includes("+ Note"));
    assert.ok(labels(panel).includes(opened ? "← Devs" : "Terminal ↗"));
    assert.ok(panel.some(el => el.attrs.bg === theme.doing + "22"));
  }
});

test("narrow cards and the narrow lead header drop what does not fit instead of cutting it", () => {
  const session = { ...dev, engine: "claude", model_label: "Sonnet 5.5", effort: "medium", limits: [five, week], context: { used: 24000, window: 200000, percent: 12 } };
  const card = (width, options) => labels(render("feed", width, true, { session, ...options })("director-dev-t2"));
  const devLabels = { "director.number": "4", "director.slug": "task" };
  // 320 px is a dev card in a 1280 px window. The number is in the title already.
  const narrow = card(320, { devLabels });
  assert.ok(narrow.includes("Dev 04") && narrow.includes("Terminal ↗") && narrow.includes("Sonnet 5.5"));
  assert.ok(!narrow.some(label => /^Dev 04 terminal/.test(label)));
  assert.ok(card(900, { devLabels }).includes("Sonnet 5.5 · medium"));
  assert.ok(card(320, {}).includes("Show terminal ↗"), "a dev without a number keeps the full label");
  const header = width => render("lead", width, true)("director-head-lead");
  assert.ok(!labels(header(336)).some(label => label.startsWith("· ")));
  assert.ok(header(336).some(el => /^claude\b.* · account /i.test(el.attrs.tooltip)), "the tooltip still names the engine");
  for (const width of [460, 620, 1000]) assert.ok(labels(header(width)).includes("· Claude Code"), String(width));
});

test("the narrow lead header leaves the project and branch out instead of cutting them to a few letters", () => {
  const place = { cwd: "/work/acme-shop", repo_name: "acme-shop", branch: "main", worktree: true };
  const header = (width, status = { ...lead, place }) => render("lead", width, true, { status })("director-head-lead");
  for (const width of [240, 337, 449]) {
    const nodes = header(width), [title] = nodes[0].kids;
    assert.ok(!labels(nodes).some(label => /acme-shop|worktree/.test(label)), String(width));
    assert.match(title.attrs.tooltip, /^claude\b.* · account .+\nacme-shop · main · worktree\n\/work\/acme-shop$/i);
    // Something still pushes the Brief switch and the gear to the right edge.
    assert.equal(title.kids.filter(kid => kid.attrs?.flex_1).length, 1, String(width));
  }
  for (const width of [450, 1000]) {
    const nodes = header(width), [title] = nodes[0].kids;
    assert.ok(labels(nodes).includes("acme-shop · main") && labels(nodes).includes("worktree"), String(width));
    assert.doesNotMatch(title.attrs.tooltip, /acme-shop/);
    assert.equal(title.kids.filter(kid => kid.attrs?.flex_1).length, 1, String(width));
  }
  // Without a place, before the first status, and for an engine without figures.
  for (const status of [lead, null, { engine: "pi", state: "idle" }]) for (const width of [337, 1000])
    assert.equal(header(width, status)[0].kids[0].kids.filter(kid => kid.attrs?.flex_1).length, 1, `${status?.engine} ${width}`);
});

test("model and access tags show whole or not at all, at every header and card width", () => {
  const place = { cwd: "/work/acme-shop", repo_name: "acme-shop", branch: "main" };
  const limits = [{ ...five, percent: 41 }, { ...week, percent: 38 }];
  const claude = { ...lead, model_label: "Opus 5.5", effort: "high", mode: null, permission_mode: "bypassPermissions", limits, place, context: { percent: 34 } };
  const sonnet = { ...claude, model_label: "Sonnet 5.5", effort: "medium", permission_mode: "default" };
  const codex = { ...dev, model_label: "GPT-6.3 Astra", effort: "high", mode: "yolo", limits, context: { percent: 22 }, cost_usd: null };
  const figures = (slot, width, status) => {
    const nodes = render(slot, width, true, slot === "lead" ? { status } : { session: status })(slot === "lead" ? "director-head-lead" : "director-dev-t2");
    return nodes[0].kids.at(-1);
  };
  const tags = (...args) => figures(...args).kids.filter(kid => kid.attrs.min_w === 40).map(kid => labels(tree(kid))[0]);
  // A 1420 px window: a 400 px lead header and 398 px of dev cards.
  assert.deepEqual(tags("lead", 400, claude), ["Opus 5.5", "Bypass permissions"]);
  assert.deepEqual(tags("feed", 398, codex), ["GPT-6.3 Astra", "Full access"]);
  assert.deepEqual(tags("feed", 398, sonnet), ["Sonnet 5.5 · medium"], "no room for the access even beside the model alone");
  // 1280 px stays as it was, and a wide header has everything.
  assert.deepEqual(tags("lead", 337, claude), ["Opus 5.5 · high"]);
  assert.deepEqual(tags("feed", 321, codex), ["GPT-6.3 Astra"]);
  assert.deepEqual(tags("feed", 321, claude), ["Opus 5.5 · high"]);
  assert.deepEqual(tags("lead", 700, claude), ["Opus 5.5 · high", "Bypass permissions", "skill: director"]);
  // Text widths measured in a real window: 5.3 px a character in a tag, up to 7 px in a compact limit, 6 px elsewhere.
  const size = kid => {
    const text = labels(tree(kid)).join("");
    return kid.attrs.min_w === 40 ? text.length * 5.3 + 14 : text.length * (/^(5h|wk) \d/.test(text) ? 7 : 6) + (tree(kid).some(el => [38, 46].includes(el.attrs.w)) ? 46 : 0);
  };
  const long = { ...claude, skill: "a-very-long-skill-name-here", cost_usd: 123.45 };
  for (const [slot, status] of [["lead", claude], ["lead", long], ["lead", { ...codex, place }], ["feed", claude], ["feed", sonnet], ["feed", codex]])
    for (let width = 300; width <= 1000; width += 5) {
      const { kids } = figures(slot, width, status);
      const inside = slot === "lead" ? width - 16 : Math.min(width - 48, 640);
      const used = kids.reduce((sum, kid) => sum + size(kid), 6 * (kids.length - 1));
      assert.ok(used <= inside, `${slot} ${status.model_label} ${width}: ${Math.round(used)} > ${inside}: ${labels(kids.flatMap(tree))}`);
    }
});

test("session banners use reported windows even when the engine adds a new one", () => {
  const status = { ...dev, limits: [{ label: "2h", percent: 22 }, five] };
  const labelsShown = labels(render("lead", 380, true, { status })("director-head-lead"));
  assert.ok(labelsShown.includes("5h 13%") && labelsShown.includes("2h 22%"));
});
