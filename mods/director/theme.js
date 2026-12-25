import { fonts, settings, shared, theme } from "herdr";
import { accentKey } from "./accent.js";
import { palette, resolveType } from "./director.js";

let nativeType;
const variants = new WeakMap();

// Herdr's own theme decides, light or dark: it can differ from the system, which is what GPUI's theme follows.
// Both are read on every draw, so a new theme shows at once. The available fonts are resolved once.
export function directorTheme(cx, reducedMotion = false) {
  const own = theme(), known = /^#[\da-f]{6}/i.test(own?.background);
  const colors = palette(known ? own : cx?.theme?.()?.appearance, reducedMotion, shared(accentKey));
  if (!variants.has(colors)) {
    nativeType ??= resolveType(fonts(), settings());
    variants.set(colors, Object.freeze({ ...colors, type: nativeType }));
  }
  return variants.get(colors);
}
