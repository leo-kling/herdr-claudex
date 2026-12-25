import { Background, PathBuilder, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { accentHex } from "./accent.js";
import { radius, type } from "./director.js";

const clamp = (x, max = 1) => Math.min(max, Math.max(0, x));
const percent = n => n * 100 + "%";
const pure = h => accentHex({ h, s: 1, v: 1 });

// Only the solid color under the white and black overlays changes with hue.
let paint;
function gradients() {
  const gradient = (from, to, angle = 90) => Background.linear_gradient(angle, from, to).color_space("srgb");
  return {
    rect: PathBuilder.fill().add_polygon([[0, 0], ["100%", 0], ["100%", "100%"], [0, "100%"]], true).build(),
    saturation: gradient("#FFFFFF", "#FFFFFF00"),
    brightness: gradient("#00000000", "#000000", 180),
    hue: [0, 60, 120, 180, 240, 300].map(h => gradient(pure(h), pure(h + 60))),
  };
}

export function accentPicker(t, view, close, width) {
  paint ??= gradients();
  const layer = bg => window.paint_path(paint.rect, bg).size_full();
  const { h, s, v } = view.accentPosition;
  const fieldLabel = `Saturation ${Math.round(s * 100)}%, brightness ${Math.round(v * 100)}%`;
  const hueLabel = `Hue ${Math.round(h)}°`;

  function track(hue, label, content) {
    const id = hue ? "s-accent-hue" : "s-accent-field", focus = view.directorFocus.get(id);
    const pointer = (e, cx, release = false) => {
      const p = e.local_position, b = e.bounds;
      let next = view.accentPosition;
      if (p && b?.width > 0 && b.height > 0) {
        const x = clamp(p.x / b.width);
        next = hue ? { ...next, h: x * 360 } : { ...next, s: x, v: 1 - clamp(p.y / b.height) };
      }
      const current = view.accentPosition;
      if (!release && current.h === next.h && current.s === next.s && current.v === next.v && !view.invalidAccent) return;
      if (release) view.accentDrag = null;
      view.applyAccent(null, cx, next);
      if (release && !hue) close(cx);
    };
    const slider = div().id(id).role("slider").track_focus(focus).tab_stop(true)
      .accessibility_label(label + (hue ? ". Left and right adjust hue." : ". Left and right adjust saturation, up and down adjust brightness."))
      .relative().w_full().h(hue ? 20 : 120).cursor_crosshair()
      .on_mouse_down("left", (e, cx) => {
        cx.stop_propagation();
        focus.focus();
        view.accentDrag = id;
        pointer(e, cx);
      })
      .on_window_mouse_move((e, cx) => {
        if (view.accentDrag !== id) return;
        // A release outside the window can leave only an unpressed move on return.
        if (e.pressed_button === "left") pointer(e, cx);
        else pointer({}, cx, true);
      })
      .on_window_mouse_up("left", (e, cx) => {
        if (view.accentDrag === id) pointer(e, cx, true);
      })
      .on_key_down((e, cx) => {
        if (e.key === "escape" || e.key === "enter") {
          cx.stop_propagation();
          close(cx);
          return;
        }
        const dx = Number(e.key === "right") - Number(e.key === "left");
        const dy = Number(e.key === "up") - Number(e.key === "down");
        if (!dx && !dy) return;
        cx.stop_propagation();
        const step = e.modifiers.shift ? 10 : 1;
        const pos = view.accentPosition;
        view.applyAccent(null, cx, hue ? { ...pos, h: clamp(pos.h + (dx + dy) * step, 360) }
          : { ...pos, s: clamp(pos.s + dx * step / 100), v: clamp(pos.v + dy * step / 100) });
      })
      .child(content)
      .child(div().absolute().left(percent(hue ? h / 360 : s)).top(percent(hue ? 0.5 : 1 - v))
        .ml(-8).mt(-8).size(16).rounded_full().border_1().border_color("#000000")
        .child(div().size_full().rounded_full().border_2().border_color("#FFFFFF")
          .bg(hue ? pure(h) : view.accentColor)));
    return div().w_full().p(4).rounded(radius.action).border_1()
      .border_color(focus.is_focused() ? t.action : "#00000000").child(slider);
  }

  // The popover around it has the frame. The margin keeps the track on the line of the text above it.
  return v_flex().w(width).mx(-4).text_size(type.control).text_color(t.text).on_scroll_wheel((_e, cx) => cx.stop_propagation())
    .child(h_flex().px(4).justify_between().text_size(type.small).text_color(t.secondary)
      .child(fieldLabel).child(hueLabel))
    .child(track(false, fieldLabel, div().relative().size_full().bg(pure(h))
      .child(layer(paint.saturation).absolute().inset_0())
      .child(layer(paint.brightness).absolute().inset_0())))
    .child(track(true, hueLabel, h_flex().size_full().children(paint.hue.map(bg => layer(bg).flex_1().min_w(0)))));
}
