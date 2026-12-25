// What the cockpit's files share: names, settings values, small formatters, and calls to the bundled commands.
// Never import main.js or a screen (shell.js, overview.js, settings.js, dialogs.js) here.
import { exec, home, appHome, readTextFile, shared, setShared } from "herdr";
import { TicketsPart } from "./tickets.js";

export const MOD = "director";
export const HEAD = { lead: "Tech lead", feed: "Dev team" };
export const redraw = () => setShared("director.rev", (Number(shared("director.rev")) || 0) + 1);
export const FILES_NAME = "Inspector";              // the Files column pane (recognised by its name, like the headers)
export const ROLE = "director.role", TASK = "director.task", PROJECT = "director.project", ENGINE = "director.engine";
export const LEAD_ENGINES = ["claude", "codex"];           // can lead; their accounts are folders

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

export const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export const norm = (p) => (p ?? "").replace(/\/+$/, "");
export const tilde = (p) => (p === "~" || p?.startsWith("~/") ? `${home()}${p.slice(1)}` : p);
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
export const settingsDir = () => `${appHome()}/data/director`;
export const awayActive = m => Boolean(m && m.stopped_at == null && m.until * 1000 > Date.now());
