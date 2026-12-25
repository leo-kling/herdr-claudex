// What the cockpit's files share: names, settings values, small formatters, and calls to the bundled commands.
// Never import main.js or a screen (shell.js, overview.js, settings.js, dialogs.js) here.
import { exec, home, appHome, readTextFile, shared, setShared } from "herdr";
import { TicketsPart } from "./tickets.js";
import { READ, parseWorktrees } from "./gitstat.js";

export const MOD = "director";
export const HEAD = { lead: "Tech lead", feed: "Dev team" };
// Copies of this source share a module. Only the main copy owns the live data for a space.
export const live = new Map();
export const localTerminal = (t) => t?.state === "live" && !t.machine && t.address && !t.address.includes("/");
export const redraw = () => setShared("director.rev", (Number(shared("director.rev")) || 0) + 1);
export const isHead = (p) => p?.mod === MOD && Object.values(HEAD).includes(p?.name);
export const FILES_NAME = "Inspector";              // the Files column pane (recognised by its name, like the headers)
export const isFiles = (p) => p?.mod === MOD && [FILES_NAME, "Director files"].includes(p.name);

// Match Files' main checkout, including spaces opened inside a linked worktree.
export async function projectWorktrees(folder) {
  const wt = await exec("env", ["LC_ALL=C", "git", ...READ, "worktree", "list", "--porcelain"], { cwd: folder, timeout: 10000 });
  if (wt.code !== 0 && /not a git repository/i.test(wt.stderr)) return [];
  const list = wt.code === 0 ? parseWorktrees(wt.stdout).filter(w => !w.bare && !w.prunable) : [];
  if (!list.length) throw new Error(wt.stderr?.trim() || "Cannot find the main checkout");
  return list;
}
export const ROLE = "director.role", TASK = "director.task", PROJECT = "director.project", ENGINE = "director.engine";
export const LEAD_ENGINES = ["claude", "codex"];           // can lead; their accounts are folders
// In order of autonomy: the index is the permission rank.
export const INTEGRATIONS = [
  { value: "merge", label: "Local", icon: "merge", color: "action", tip: "The lead merges reviewed work locally when checks pass and reports what remains unpushed. It never prompts for a push and pushes only on request.",
    branchTip: "The lead keeps reviewed work on a local feature branch per ticket. It never prompts for a push and pushes only on request.",
    prTip: "When you ask for a push, it also opens the PR/MR." },
  { value: "ask", label: "Ask", icon: "shield", color: "working", tip: "The lead merges reviewed work locally when checks pass, then asks before pushing.",
    branchTip: "The lead puts each ticket's reviewed work on a feature branch and asks before pushing it.",
    prTip: "With the push, it opens the PR/MR." },
  { value: "push", label: "Auto push", icon: "push", color: "attention", tip: "The lead merges reviewed work and pushes the branch when checks pass.",
    branchTip: "The lead puts each ticket's reviewed work on a feature branch and pushes it when checks pass.",
    prTip: "It also opens the PR/MR." },
];
export const integrationTip = (level, lead) => !lead.branches ? level.tip
  : lead.merge_requests ? `${level.branchTip} ${level.prTip}` : level.branchTip;
export const integrationName = (level, lead) => level.label + (!lead.branches ? "" : lead.merge_requests ? " + PR" : " + Branches");
export const DECISIONS_HINT = "Use the Decisions menu to delegate choices, repository changes and sensitive actions.";

export const FULL_ENGINES = [...LEAD_ENGINES, "agy"];       // full dev support (agy: Antigravity CLI, one account)
export const validText = (value) => typeof value === "string" && Boolean(value.trim()) && !value.includes("\0");
export const fullEngine = (key) => FULL_ENGINES.includes(key);
export const acpEngine = (key) => String(key).startsWith("acp:"); // an agent added with director-agents
export let programs = new Map();
export function setPrograms(next) { programs = next; }
export const modDir = () => `${appHome()}/mods/director`;
export const toolPath = (name) => `${modDir()}/bin/${name}`;
export const interpreter = () => "python3"; // every bundled tool is a Python script (bin/*: #!/usr/bin/env python3)
export const tool = (name, args, timeout) => exec(interpreter(name), [toolPath(name), ...args], { timeout });

export const issueTool = (...args) => exec("env", [`HERDR_APP_HOME=${appHome()}`, "python3", "-I",
  toolPath("director-issue"), ...args], { timeout: args[0] === "_check" ? 90000 : 4000 });
export async function issuePrefs(root) {
  const prefs = JSON.parse(await readTextFile(settingsDir() + "/auto-issue.json") ?? "{}");
  const entry = prefs.projects?.[root];
  const enabled = entry?.enabled === true && typeof entry.generation === "string" && !!entry.generation;
  return { enabled, status: enabled ? prefs.status : "Off" };
}

export const REPO_URL = "https://github.com/leo-kling/herdr-director";

// One installation for all spaces. Keep the in-flight click across popup closes and mod reloads,
// but never persist an install request. Only the revision used to redraw the views goes to disk.
export const updates = globalThis[Symbol.for("director.updates")] ??= {};
// Each load of this module gets its own token. An apply started by an earlier copy cannot report back.
export const MODULE = {};

export async function updateTool(command, args = [], timeout = 60000) {
  const result = await tool("director-update", [command, ...args], timeout);
  if (result.code !== 0) throw new Error(result.stderr?.trim() || `director-update ${command} failed`);
  return JSON.parse(result.stdout);
}
export const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);

export const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export const norm = (p) => (p ?? "").replace(/\/+$/, "");
export const tilde = (p) => (p === "~" || p?.startsWith("~/") ? `${home()}${p.slice(1)}` : p);
export const base = (f) => norm(f).split("/").pop() || f;
export const stateOf = (t) => (typeof t?.status === "string" ? t.status : t?.status?.state) || null;
export const devSlug = (d) => d.labels?.["director.slug"];
export const numberedTitle = (number, title) => number ? `Dev #${number} · ${title}` : title;
export const devNumber = (t, cards) => {
  const label = t.labels?.["director.number"];
  const number = label && TicketsPart.devNumber(label);
  const saved = cards?.numbers?.[t.labels?.["director.slug"]];
  if (number || !saved) return number;
  return TicketsPart.matchDev(saved, TicketsPart.liveDevs(cards.root, [t])) ? saved.number : null;
};

export const concrete = value => validText(value) && !/^default( model)?$/i.test(value.trim()) ? value : "";
// Account defaults are shared by the dialog, bar and headers. Publish only a redraw, never account data.
export const defaultsCache = new Map();
export const validDevLimit = n => Number.isSafeInteger(n) && n > 0;

// An agent runs in the pane (not its shell): Claude Code or Codex.
export const engineIn = (p) => {
  const k = p?.program?.key, a = p?.app;
  if (p?.program?.shell) return null;
  if (k === "claude" || a === "claude-code") return "claude";
  if (k === "codex" || a === "codex") return "codex";
  return null;
};
export const settingsDir = () => `${appHome()}/data/director`;
export const commitDate = (iso) => {
  const d = new Date(iso);
  if (!iso || !Number.isFinite(d.getTime())) return "";
  const month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[d.getMonth()];
  const pad = (n) => String(n).padStart(2, "0");
  return `${month} ${d.getDate()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const awayActive = m => Boolean(m && m.stopped_at == null && m.until * 1000 > Date.now());
export const awayLimit = (limit, m) => awayActive(m) ? Math.min(limit || Infinity, m.max_concurrent) : limit;
