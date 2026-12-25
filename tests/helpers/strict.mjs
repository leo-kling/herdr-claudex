// Fake elements that refuse what the real GPUI refuses. A render that passes null to child() replaces the whole view with an
// error line in Herdr: a test host that accepts it hides the fault. Rules measured in a real window.
import assert from "node:assert/strict";

const elements = new WeakSet(), entities = new WeakSet(), used = new WeakSet();
const kind = value => value === null ? "null" : Array.isArray(value) ? "an array" : typeof value;
const refuse = (method, why) => assert.fail(`${method}: ${why}`);

// What cx.new(Class, props) hands back: it can be a child too.
export const entity = value => { entities.add(value); return value; };

function child(method, value) {
  if (typeof value === "string" || typeof value === "number" || entities.has(Object(value))) return;
  // GPUI takes a boolean and writes "true" or "false" on the screen: here it is always a condition that was left in.
  if (typeof value === "boolean") refuse(method, `${value} would be written on the screen`);
  if (!elements.has(Object(value))) refuse(method, `expects an element, a string, or an entity from cx.new(Class, props), got ${kind(value)}`);
  if (used.has(value)) refuse(method, "this element was already added to a parent; elements are single-use values");
  used.add(value);
}

const rules = {
  child: ([value]) => child("child", value),
  content: ([value]) => { if (typeof value !== "function") child("content", value); },
  children: ([list]) => {
    if (typeof list !== "object" || !list?.[Symbol.iterator]) refuse("children", `expects a list, got ${kind(list)}`);
    for (const value of list) child("children", value);
  },
  id: ([value]) => { if (typeof value !== "string") refuse("id", `expects a string, got ${kind(value)}`); },
  tooltip: ([value]) => { if (typeof value !== "string") refuse("tooltip", `expects a string, got ${kind(value)}`); },
  on_click: ([value]) => { if (typeof value !== "function") refuse("on_click", `expects a function, got ${kind(value)}`); },
};
for (const method of ["w", "h", "size", "min_w", "max_w", "min_h", "max_h", "gap", "p", "px", "py", "text_color", "bg", "border_color"])
  rules[method] = ([value]) => { if (value == null || typeof value === "boolean") refuse(method, `got ${kind(value)}`); };

// In place of new Proxy(node, handler) for a fake element. handler sees every call but when(), which runs here.
export function strict(node, handler) {
  const el = new Proxy(node, { ...handler, get(target, key, self) {
    if (typeof key !== "string" || key === "then" || key in target) return handler.get(target, key, self);
    if (key === "when") return (condition, change) => {
      if (condition && change(el) !== el) refuse("when", "must return the element");
      return el;
    };
    const call = handler.get(target, key, self);
    if (typeof call !== "function") return call;
    return (...args) => {
      // A list that can be read once is read here, then handed over as an array.
      if (key === "children" && args[0]?.[Symbol.iterator] && typeof args[0] !== "string") args[0] = [...args[0]];
      rules[key]?.(args);
      return call(...args);
    };
  } });
  elements.add(el);
  return el;
}
