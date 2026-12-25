import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { agentIdentity, buttonSize, dark, light, motionMs, palette, radius, resolveType, size, type } from "../mods/director/director.js";
import { accentHSV, accentHex, mix, presets } from "../mods/director/accent.js";
import { directorHost } from "./director-host.js";

function contrast(first, second) {
  function luminance(hex) {
    const [r, g, b] = hex.slice(1).match(/../g).map(pair => parseInt(pair, 16) / 255)
      .map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const a = luminance(first), b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test("Herdr's theme decides light or dark, whatever the system says, and a new theme shows at the next draw", () => {
  let own;
  const { directorTheme } = directorHost(undefined, undefined, undefined, { theme: () => own });
  const system = appearance => ({ theme: () => ({ appearance }) });
  own = { background: "#ffffff" };
  assert.equal(directorTheme(system("dark")).appearance, "light");
  assert.equal(directorTheme(system("dark"), true).appearance, "light");
  own = { background: "#141518" };
  assert.equal(directorTheme(system("light")).appearance, "dark");
  assert.equal(directorTheme(system("light")).backdrop, dark.backdrop);
  assert.equal(directorTheme().appearance, "dark", "a view without a context");
  // Without a color to read, the system's answer is the next best one.
  for (own of [undefined, {}, { background: "canvas" }]) for (const appearance of ["light", "dark"])
    assert.equal(directorTheme(system(appearance)).appearance, appearance);
});

test("without Herdr's colors, the same mounted view follows GPUI and ignores host accent overrides", () => {
  const { directorTheme } = directorHost();
  const theme = { appearance: "dark", colors: { accent: "#123456" } };
  const cx = { theme: () => theme };
  const night = directorTheme(cx);
  assert.equal(night.action, "#FF7952");
  assert.equal(night.backdrop, "#0D0E10");
  theme.appearance = "light";
  const day = directorTheme(cx);
  assert.equal(day.action, light.action);
  assert.equal(day.background, light.backdrop);
  assert.equal(day.ansi2, light.working);
  assert.equal(directorTheme(cx, true).reducedMotion, true);
  assert.equal(day.reducedMotion, false);
  theme.appearance = "dark";
  assert.equal(directorTheme(cx), night);
  assert.equal(palette({ background: "#ffffff" }).appearance, "light");
  assert.equal(palette({ background: "#141414" }).appearance, "dark");
  assert.equal(palette().appearance, "dark");
});

const surfaces = ["backdrop", "panel", "tile", "raised", "hover", "selected"];
test("AA ink on every surface, including hover and selection, with the minima RECIPE.md documents", () => {
  const minimum = { text: ["13.00", "13.65"], secondary: ["7.26", "7.48"], muted: ["4.99", "5.31"], action: ["5.63", "5.36"],
    attention: ["8.93", "5.62"], working: ["8.55", "5.69"], doing: ["7.02", "5.52"], review: ["6.98", "6.20"], danger: ["6.33", "5.46"] };
  for (const [i, mode] of ["dark", "light"].entries()) {
    const t = palette(mode);
    for (const [role, min] of Object.entries(minimum)) {
      const lowest = Math.min(...surfaces.map(bg => contrast(t[role], t[bg])));
      assert.ok(lowest >= 4.5, mode + " " + role);
      assert.equal(lowest.toFixed(2), min[i], mode + " " + role);
    }
    for (const bg of surfaces) assert.ok(contrast(t.control, t[bg]) >= 3, `${mode} control on ${bg}`);
    for (const role of Object.keys(minimum).slice(3))
      assert.ok(contrast(t[role], mix(t.panel, t[role], 0.12)) >= 5.5, `${mode} ${role} on its own tint`);
    assert.equal(contrast(t.ink, t.primary).toFixed(2), "7.36");
    assert.ok(contrast(t.ink, t.primaryHover) >= 9);
  }
});

test("a custom accent moves direction only: surfaces, hover, selection and control stay neutral", () => {
  for (const mode of ["dark", "light"]) {
    const base = palette(mode);
    for (const [, hex] of presets.slice(1)) {
      const t = palette(mode, false, hex);
      for (const role of [...surfaces, "divider", "stroke", "control", "text", "secondary", "muted"]) assert.equal(t[role], base[role], role);
      const changed = Object.keys(t).filter(key => t[key] !== base[key]).sort();
      assert.deepEqual(changed.filter(key => !["ink", "accent_foreground"].includes(key)),
        ["accent", "action", "mark", "primary", "primaryHover", "swatch"]);
    }
  }
});

test("the size scale of the design system", () => {
  assert.deepEqual([type.title, type.section, type.body, type.control, type.small, type.micro], [20, 15, 14, 13, 12, 11]);
  assert.deepEqual(radius, { mark: 4, action: 6, card: 8, panel: 10, dialog: 12 });
  for (const target of [buttonSize.height, buttonSize.small, size.row, size.compactRow, size.group, size.menuItem, size.property, size.sidebarItem])
    assert.ok(target >= 24, "a pointer target is at least 24 px");
  assert.ok(motionMs.hover < motionMs.menu && motionMs.menu < motionMs.view && motionMs.view < motionMs.drawer);
});

test("picker coordinates round-trip RGB and retain hue and saturation at the achromatic edges", () => {
  for (const hex of [...presets.map(([, color]) => color), "#FFFFFF", "#123456", "#000001", "#FEA702", "#ABABAB"]) {
    assert.equal(accentHex(accentHSV(hex)), hex);
  }
  for (const [i, hex] of ["#FF0000", "#FFFF00", "#00FF00", "#00FFFF", "#0000FF", "#FF00FF", "#FF0000"].entries())
    assert.equal(accentHex({ h: i * 60, s: 1, v: 1 }), hex);
  const blue = accentHSV("#0000FF");
  assert.deepEqual(accentHSV("#888888", blue), { h: 240, s: 0, v: 136 / 255 });
  assert.deepEqual(accentHSV("#000000", blue), { h: 240, s: 1, v: 0 });
});

test("the light theme greys the window behind a decision instead of blacking it out", () => {
  // Share of the surface's light that the backdrop removes.
  const veil = t => parseInt(t.scrim.slice(7), 16) / 255;
  assert.equal(palette("dark").scrim, dark.backdrop + "B0");
  assert.ok(veil(palette("light")) >= 0.3 && veil(palette("light")) <= 0.45);
  assert.equal(palette("light", true, "#539BFF").scrim, palette("light").scrim);
});

test("custom accents preserve AA contrast, semantic colors and the original orange reset", () => {
  const semantic = ["working", "attention", "doing", "review", "danger"];
  for (const mode of ["dark", "light"]) {
    const base = palette(mode);
    for (const value of ["#ff7952", null, 123, ["#abcdef"], "invalid", "#bad", "#abcdefff"])
      assert.equal(palette(mode, false, value), base);
    const values = [...presets.slice(1).map(([, hex]) => hex), ...semantic.map(role => base[role])];
    for (let i = 0; i < 512; i++) {
      values.push("#" + [0, 3, 6].map(shift => Math.round(((i >> shift) & 7) * 255 / 7)
        .toString(16).padStart(2, "0")).join("").toUpperCase());
    }
    for (const hex of values) {
      const t = palette(mode, false, hex);
      assert.equal(t.swatch, hex);
      assert.equal(t.action, t.accent);
      assert.equal(t.mark, t.action);
      assert.equal(t.scrim, base.scrim);
      assert.notEqual(t.primaryHover, t.primary);
      assert.notEqual(t.hover, t.selected);
      for (const role of semantic) {
        assert.equal(t[role], base[role]);
        assert.notEqual(t.action, t[role]);
      }
      for (const engine of ["claude", "codex", "agy", "other"])
        assert.equal(agentIdentity(t, engine).color, agentIdentity(base, engine).color);
      for (const fill of [t.primary, t.primaryHover]) assert.ok(contrast(fill, t.ink) >= 4.5);
      for (const bg of surfaces.map(name => t[name])) {
        for (const role of ["action", "text", "secondary", "muted", ...semantic])
          assert.ok(contrast(bg, t[role]) >= 4.5, [hex, mode, role, bg].join(" "));
        assert.ok(contrast(mix(bg, t.action, 0x22 / 255), t.action) >= 4.5, [hex, mode, bg, t.action].join(" "));
      }
    }
  }
});

test("font stacks resolve to one installed family in order", () => {
  assert.equal(resolveType(["Arial", "Helvetica", "Helvetica Neue"]).ui, "Helvetica Neue");
  assert.equal(resolveType(["Arial", "Helvetica"]).ui, "Helvetica");
  assert.equal(resolveType(["Arial"]).ui, "Arial");
  assert.equal(resolveType(["Consolas", "Menlo"]).data, "Menlo");
  assert.equal(resolveType(["Consolas"]).data, "Consolas");
  assert.equal(resolveType([], { font_family: "Local mono" }).data, "Local mono");
});

test("dev marks and accents follow the engine in both appearances", () => {
  for (const mode of ["dark", "light"]) {
    const t = palette(mode), c = mode === "dark" ? dark : light;
    for (const [engine, symbol, color] of [
      ["claude", "asterisk", c.action], ["codex", "slashes", c.doing],
      ["agy", "sparkle", c.attention], ["antigravity", "sparkle", c.attention],
      ["gemini", "grid", c.review], ["__proto__", "grid", c.review], [undefined, "grid", c.review],
    ]) {
      const identity = agentIdentity(t, engine);
      assert.equal(identity.symbol, symbol);
      assert.equal(identity.color, color);
      assert.ok(existsSync(new URL("../mods/director/brand/" + symbol + ".svg", import.meta.url)));
    }
  }
});

test("popup lists keep whole rows and frame margins in short and zoomed windows", () => {
  function element() {
    const attrs = {};
    const el = new Proxy({ attrs }, { get: (node, key) => node[key] ?? (value => {
      attrs[key] = value ?? true;
      return el;
    }) });
    return el;
  }
  const viewport = { height: 320, zoom: 1 };
  const { menuList } = directorHost(element, undefined, viewport);
  assert.equal(menuList("models", 4, 50).attrs.h, 200);
  assert.equal(menuList("accounts", 2, 50).attrs.h, 100);
  viewport.zoom = 2;
  for (const [rows, height] of [[4, 50], [7, 28]]) {
    const list = menuList("options", rows, height).attrs;
    assert.equal(list.overflow_y_scrollbar, true);
    assert.equal(list.h % height, 0);
    assert.ok(list.h >= height && list.h + 48 <= viewport.height / viewport.zoom);
  }
  const wrapping = menuList("decisions").attrs;
  assert.equal(wrapping.overflow_y_scroll, true);
  assert.equal(wrapping.max_h, 112);
});

// Herdr runs the body of cx.spawn at once, up to its first await, and refuses a focus handle during a render.
function controlsHost() {
  const tasks = [], handles = [];
  let rendering = false;
  const cx = { notify() {}, async sleep() {}, spawn(fn) { tasks.push((async () => fn(cx))()); }, focus_handle() {
    if (rendering) throw new Error("cx.focus_handle() cannot run during render");
    const handle = { release() { this.released = true; } };
    handles.push(handle);
    return handle;
  } };
  return { cx, handles, async drain() { while (tasks.length) await tasks.shift(); },
    render(draw) { rendering = true; try { draw(); } finally { rendering = false; } } };
}

test("a control drawn again before the handles are synced keeps its focus handle", async () => {
  const el = new Proxy({}, { get: (_, method) => (...args) => { if (method === "when" && args[0]) args[1](el); return el; } });
  const { initControls, syncControls, pressable } = directorHost(() => el);
  const view = {}, t = palette("dark"), { cx, drain, render, handles } = controlsHost();
  const draw = (...ids) => render(() => { for (const id of ids) pressable(t, view, el, id, () => {}); syncControls(view, cx); });
  initControls(view, cx, [], true);
  draw("a", "b");
  await drain();
  const handle = view.directorFocus.get("b");
  draw("a");
  draw("a", "b"); // back before the first draw's cleanup ran
  await drain();
  assert.equal(view.directorFocus.get("b"), handle);
  assert.ok(!handle.released);
  draw("a");
  await drain();
  assert.ok(handle.released && !view.directorFocus.has("b"));
  // Two draws before the first sync leave handles only for what the last one shows, and none is made twice.
  const before = handles.length;
  draw("a", "c");
  draw("a", "d");
  await drain();
  assert.deepEqual([...view.directorFocus.keys()], ["a", "d"]);
  assert.equal(handles.length, before + 1);
});

test("a view closed before its handles exist creates none and leaves none behind", async () => {
  const el = new Proxy({}, { get: (_, method) => (...args) => { if (method === "when" && args[0]) args[1](el); return el; } });
  const { initControls, releaseControls, syncControls, pressable } = directorHost(() => el);
  const view = {}, t = palette("dark"), { cx, drain, render, handles } = controlsHost();
  const draw = (...ids) => render(() => { for (const id of ids) pressable(t, view, el, id, () => {}); syncControls(view, cx); });
  initControls(view, cx, ["fixed"], true);
  draw("fixed", "a");
  releaseControls(view);
  await drain();
  assert.equal(view.directorFocus.size, 0);
  assert.equal(handles.length, 1, "only the one made in init");
  assert.ok(handles[0].released);
  draw("fixed", "a"); // a last render of the closed view
  await drain();
  assert.equal(handles.length, 1);
});

test("compact buttons, tabs and popover triggers share desktop sizes and focus rings", () => {
  assert.deepEqual(buttonSize, { height: 28, small: 24, padding: 10, smallPadding: 6, gap: 6, icon: 16, smallIcon: 14 });
  assert.equal(type.control, 13);
  function element() {
    const el = new Proxy({ attrs: {} }, { get: (node, key) => node[key] ?? ((value, apply) => {
      if (key === "when" && value) apply(el);
      else node.attrs[key] = value ?? true;
      return el;
    }) });
    return el;
  }
  const { button, smallButton, iconButton, navTab, popoverTrigger, directorIcon } = directorHost(element);
  const t = palette("dark"), click = () => {}, icon = directorIcon(t, "plus");
  assert.equal(icon.attrs.size, buttonSize.icon);
  for (const control of [button(t, null, "new", "New ticket", click), iconButton(t, null, "add", icon, "Add", click),
    navTab(t, null, "board", "Board", true, click), popoverTrigger(t, null, "more", "More", click, icon)]) {
    assert.equal(control.attrs.h, buttonSize.height);
    assert.equal(control.attrs.text_size, type.control);
    assert.equal(typeof control.attrs.focus, "function");
  }
  const small = smallButton(t, null, "brief", "Brief", click);
  assert.equal(small.attrs.h, buttonSize.small);
  assert.equal(small.attrs.px, buttonSize.smallPadding);
  assert.equal(typeof small.attrs.focus, "function");
});

test("activity and hover use native timing only while enabled, focus stays immediate", () => {
  const calls = [];
  function element() {
    const el = new Proxy({}, { get: (_, method) => (...args) => {
      calls.push([method, ...args]);
      if (method === "when" && args[0]) args[1](el);
      return el;
    } });
    return el;
  }
  const { initControls, releaseControls, activitySignal, button, directorTheme, agentTile } = directorHost(element);
  for (const reduced of [false, true]) {
    const t = directorTheme(null, reduced);
    for (const state of ["working", "doing", "waiting", "idle", "done"]) {
      calls.length = 0;
      activitySignal(t, state);
      const active = state === "working" || state === "doing";
      assert.deepEqual(calls.filter(([m]) => m === "text_color"), [["text_color", active ? t[state] : t.muted]]);
      assert.deepEqual(calls.filter(([m]) => m === "spin"), active && !reduced ? [["spin", 1100]] : []);
      assert.ok(!calls.some(([m]) => m === "loop"));
    }
    const view = {};
    let clicks = 0, releases = 0;
    const handle = { release: () => releases++ };
    initControls(view, { focus_handle: () => handle }, ["go"]);
    button(t, view, "go", "Go", () => clicks++, "primary");
    assert.ok(calls.some(([m]) => m === "focus"));
    assert.ok(calls.some(([m, h]) => m === "track_focus" && h === handle));
    const transitions = calls.filter(([m]) => m === "transition");
    assert.equal(transitions.length, reduced ? 0 : 1);
    if (!reduced) {
      assert.equal(transitions[0][2].duration, motionMs.hover);
      calls.find(([m]) => m === "on_hover")[1](true, { notify() {} });
      assert.equal(view.directorHover, "go");
    }
    const key = calls.find(([m]) => m === "on_key_down")[1];
    for (const keystroke of ["enter", "space", "a"]) key({ keystroke }, { stop_propagation() {} });
    key({ keystroke: "enter", is_held: true }, { stop_propagation() {} });
    assert.equal(clicks, 2);
    releaseControls(view);
    assert.equal(releases, 1);
    agentTile(t, 5);
    assert.ok(calls.some(([method, text]) => method === "child" && text === "Dev 05"));
  }
});
