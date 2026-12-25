// Feed GPUI recorders through the same component and theme code as the native views.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as accent from "../mods/director/accent.js";
import * as tokens from "../mods/director/director.js";
import { ago } from "../mods/director/terms.js";

// A screen's code is spread over several files that import each other. The tests run them as one script.
const PARTS = {
  tickets: ["ticket-model", "decisions", "ticket-page", "tickets"],
  main: ["common", "dialogs", "settings", "overview", "shell", "main"],
};
export const moduleSource = name => (PARTS[name] ?? [name]).map(part =>
  readFileSync(new URL("../mods/director/" + part + ".js", import.meta.url), "utf8")
    .replace(/^import {.*$/gm, "").replace(/^export (default )?/gm, "")).join("\n");

function load(name, result, imports) {
  return Function(...Object.keys(imports), moduleSource(name) + "\nreturn " + result)(...Object.values(imports));
}

/* Measured in a real window: a command or a sleep belongs to the view it was started from, even in a task without an
 * owner. Once that view has closed, the command still runs to its end but its answer is never delivered, and nothing
 * after the await runs. Reading or writing a file does answer. A reload can also replace a view without calling its
 * close(), and keep the module when two reloads follow closely: tests set view.dropped for that. */
export function viewScope() {
  const scope = new AsyncLocalStorage();
  const over = store => Boolean(store?.view.closed || store?.view.dropped);
  const within = (store, fn) => (...args) => scope.run(store, () => fn(...args));
  return {
    run: (view, fn) => scope.run({ view }, fn),
    // A timer of a closed view never fires again.
    closed: () => { const store = scope.getStore(); return () => over(store); },
    // A callback keeps the view that registered it.
    bind(fn) {
      const store = scope.getStore();
      return store && typeof fn === "function" ? within(store, fn) : fn;
    },
    // The result of drain() must not wait for a task that can never go on.
    task(fn) {
      const store = scope.getStore();
      if (!store) return fn();
      return new Promise((resolve, reject) => {
        scope.run({ view: store.view, stop: resolve }, async () => { try { resolve(await fn()); } catch (error) { reject(error); } });
      });
    },
    host: fn => async (...args) => {
      const store = scope.getStore();
      try { return await fn(...args); } finally {
        if (over(store)) { store.stop?.(); await new Promise(() => {}); }
      }
    },
  };
}

// host: what team.js, chat.js and agents.js take from Herdr and gpui-base beyond the plain elements. Without it, no project has a team.
export function directorHost(element, shared = () => null, viewport = { height: 800, zoom: 1 }, host = {}) {
  const directorTheme = load("theme", "directorTheme", {
    ...tokens, ...accent, shared, fonts: () => ["Helvetica Neue", "Menlo"], settings: () => ({}), theme: () => ({}),
  });
  const components = load("components", "({ initControls, releaseControls, syncControls, pressable, hover, focusRing, transition, menuList, button, smallButton, navTab, paneBanner, paneIcon, panelHeader, data, badge, iconButton, activitySignal, statusPill, engineIcon, agentTile, effortSlider, progressBar, statusPillColor, countPill, card, emptyState, chip, directorIcon, directorMark, directorMarkPath, popoverTrigger, sectionLabel, toggle, toast, avatar, avatarColor, avatarColors, avatarFile, avatarIds, initials, titleLines, acpAgents, acpName, isAcp, programIcons })",
    { ...tokens, window: { viewport_size: () => viewport }, settings: () => ({ zoom: viewport.zoom }),
      Switch: { new: element }, div: element, h_flex: element, v_flex: element, image: element, svg: element });
  const team = load("team", "({ TeamPart, readTeam, teamOf, teammate, teamPath, parseTeam, memberArgs, memberFields, memberError, avatarArg, freeName, doing, ROLES, READY_TEAMS })", {
    ...tokens, ...components, div: element, h_flex: element, v_flex: element, createHash, settings: () => ({ zoom: viewport.zoom }),
    ...Object.fromEntries(["Popup", "Input", "Textarea", "ScrollHandle"].map(name => [name, { new: element }])),
    InputState: {}, TextareaState: {}, pickFiles: async () => null, exec: async () => ({ code: 1 }), readTextFile: async () => null,
    appHome: () => "/app", ...host });
  const agents = load("agents", "({ AgentsPart, acpCatalog, acpDefaults, addRows, agentsCommand, splitCommand })", {
    ...tokens, ...components, ago, div: element, h_flex: element, v_flex: element, v_virtual_list: (id, count, sizes, key, render) =>
      element().id(id).children(render({ start: 0, end: count })), Scrollbar: { vertical: () => element() }, Input: { new: element },
    VirtualListScrollHandle: { new: () => ({ scroll_to_item() {}, release() {} }) }, InputState: { new: () => ({ on() {}, value: () => "", blur() {}, release() {} }) },
    settings: () => ({ zoom: viewport.zoom }), exec: async () => ({ code: 1 }), appHome: () => "/app", ...host });
  const connections = load("connections", "({ ConnectionsPart, connectCommand, connectionState })", {
    ...tokens, ...components, ...agents, ago, div: element, h_flex: element, v_flex: element, Input: { new: element }, ScrollHandle: { new: () => ({ scroll_to_item() {}, release() {} }) },
    InputState: {}, writeTextFile: async () => null, settings: () => ({ zoom: viewport.zoom }), exec: async () => ({ code: 1 }), appHome: () => "/app", ...host });
  const text = { new: () => ({ on() {}, value: () => "", set_value() {}, set_selected_range() {}, selected_range: () => ({ start: 0, end: 0 }),
    set_auto_grow() {}, focus() {}, blur() {}, release() {} }) };
  const chat = load("chat", "({ ChatPart, chatPath, blocks, excerpt, plain, pieces, handlesOf, rowsOf, dayName, sections, mentionAt, listed })", {
    ...tokens, ...components, ...team, ago, div: element, h_flex: element, v_flex: element, settings: () => ({ zoom: viewport.zoom }),
    ...Object.fromEntries(["Input", "Textarea", "ScrollHandle"].map(name => [name, { new: element }])),
    InputState: text, TextareaState: text, exec: async () => ({ code: 1 }), readTextFile: async () => null, appHome: () => "/app", ...host });
  return { ...tokens, ...accent, ...components, ...team, ...agents, ...connections, ...chat, directorTheme, svg: element };
}
