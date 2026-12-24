// Feed GPUI recorders through the same component and theme code as the native views.
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import * as accent from "../mods/director/accent.js";
import * as tokens from "../mods/director/director.js";

function load(name, result, imports) {
  const source = readFileSync(new URL("../mods/director/" + name + ".js", import.meta.url), "utf8")
    .replace(/^import .*$/gm, "").replace(/^export /gm, "");
  return Function(...Object.keys(imports), source + "\nreturn " + result)(...Object.values(imports));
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

export function directorHost(element, shared = () => null, viewport = { height: 800, zoom: 1 }) {
  const directorTheme = load("theme", "directorTheme", {
    ...tokens, ...accent, shared, fonts: () => ["Helvetica Neue", "Menlo"], settings: () => ({}), theme: () => ({}),
  });
  const components = load("components", "({ initControls, releaseControls, syncControls, pressable, hover, focusRing, transition, menuList, button, smallButton, navTab, paneBanner, paneIcon, panelHeader, data, badge, iconButton, activitySignal, statusPill, engineIcon, agentTile, effortSlider, progressBar, statusPillColor, countPill, card, emptyState, chip, directorIcon, directorMark, directorMarkPath, popoverTrigger, sectionLabel, toggle, toast })",
    { ...tokens, window: { viewport_size: () => viewport }, settings: () => ({ zoom: viewport.zoom }),
      Switch: { new: element }, div: element, h_flex: element, v_flex: element, image: element, svg: element });
  return { ...tokens, ...accent, ...components, directorTheme, svg: element };
}
