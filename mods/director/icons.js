// Icons. Status and priority are shapes first and colors second. Interface icons are the masks in brand/.
// Each shape is one filled path in percentages of its box, so one cached path serves every size and zoom.
import { PathBuilder, div, svg } from "gpui-kit";
import { buttonSize, motionMs } from "./director.js";

export const uiIcon = (t, name, size = buttonSize.icon, color = t.secondary) =>
  svg("mods/director/brand/" + name + ".svg").flex_none().size(size).text_color(color);
// The older order of the same arguments.
export const directorIcon = (t, name, color = t.secondary, size = buttonSize.icon) => uiIcon(t, name, size, color);

// One mode of Autonomy, from integrationOf() or decisionLevel(). Its shape says which one. Amber says that the lead acts without the user.
export const modeInk = (t, mode, calm = t.secondary) => mode.alone ? t.attention : calm;
export const modeIcon = (t, mode, size = buttonSize.icon) => uiIcon(t, mode.icon, size, modeInk(t, mode));

// A pen over a square grid. A hole is drawn the other way round.
function pen(grid) {
  const path = PathBuilder.fill(), at = value => value / grid * 100 + "%", middle = grid / 2;
  const point = (radius, turn) => [middle + radius * Math.sin(turn * 2 * Math.PI), middle - radius * Math.cos(turn * 2 * Math.PI)];
  // arc_to resolves a radius and a point apart, so a circle bulges at some zooms. A curve per quarter turn stays round.
  const arc = (radius, from, to) => {
    const parts = Math.max(1, Math.ceil(Math.abs(to - from) * 4 - 1e-9)), step = (to - from) / parts, reach = 4 / 3 * Math.tan(step * Math.PI / 2) * radius;
    for (let i = 0; i < parts; i++) {
      const a = from + i * step, b = a + step, [x1, y1] = point(radius, a), [x2, y2] = point(radius, b);
      const slope = turn => [Math.cos(turn * 2 * Math.PI) * reach, Math.sin(turn * 2 * Math.PI) * reach], [dx, dy] = slope(a), [ex, ey] = slope(b);
      path.cubic_bezier_to(at(x2), at(y2), at(x1 + dx), at(y1 + dy), at(x2 - ex), at(y2 - ey));
    }
  };
  const self = {
    circle(radius, hole = false) {
      path.move_to(...point(radius, 0).map(at));
      arc(radius, 0, hole ? -1 : 1);
      path.close();
      return self;
    },
    ring: () => self.circle(grid / 2 - 0.05).circle(grid / 2 - 1.55, true),
    // Clockwise from 12 o'clock. A full turn has no visible edge.
    pie(radius, share) {
      if (share >= 1) return self.circle(radius);
      path.move_to(at(middle), at(middle));
      path.line_to(...point(radius, 0).map(at));
      arc(radius, 0, share);
      path.close();
      return self;
    },
    // A part of the ring, clockwise from 12 o'clock.
    slice(share) {
      const outer = grid / 2 - 0.05, inner = grid / 2 - 1.55;
      path.move_to(...point(outer, 0).map(at));
      arc(outer, 0, share);
      path.line_to(...point(inner, share).map(at));
      arc(inner, share, 0);
      path.close();
      return self;
    },
    dashes(count, share) {
      const outer = grid / 2 - 0.05, inner = grid / 2 - 1.55;
      for (let i = 0; i < count; i++) {
        const from = (i + 0.5 - share / 2) / count, to = (i + 0.5 + share / 2) / count;
        path.move_to(...point(outer, from).map(at));
        arc(outer, from, to);
        path.line_to(...point(inner, to).map(at));
        arc(inner, to, from);
        path.close();
      }
      return self;
    },
    polygon(points, hole = false) {
      const [first, ...rest] = hole ? [...points].reverse() : points;
      path.move_to(...first.map(at));
      for (const p of rest) path.line_to(...p.map(at));
      path.close();
      return self;
    },
    box: (x, y, width, height, hole) => self.polygon([[x, y], [x + width, y], [x + width, y + height], [x, y + height]], hole),
    round(x, y, side, radius) {
      const far = x + side, low = y + side;
      path.move_to(at(x + radius), at(y));
      // A side, then its corner with the point both sides aim at.
      for (const [line, corner, tip] of [[[far - radius, y], [far, y + radius], [far, y]], [[far, low - radius], [far - radius, low], [far, low]],
        [[x + radius, low], [x, low - radius], [x, low]], [[x, y + radius], [x + radius, y], [x, y]]]) {
        const pull = i => [0, 1].map(axis => i[axis] + (tip[axis] - i[axis]) * 0.5523);
        path.line_to(...line.map(at));
        path.cubic_bezier_to(...corner.map(at), ...pull(line).map(at), ...pull(corner).map(at));
      }
      path.close();
      return self;
    },
    // up or down, as thick as the ring once measured across the slope.
    chevron(top, half, height, down = false, hole = false) {
      const y = value => down ? 2 * top + height + 2 - value : value, thick = 2;
      const points = [[middle, top], [middle + half, top + height], [middle + half, top + height + thick], [middle, top + thick],
        [middle - half, top + height + thick], [middle - half, top + height]].map(([x, v]) => [x, y(v)]);
      return self.polygon(down ? points.reverse() : points, hole);
    },
    build: () => path.build(),
  };
  return self;
}
const paths = new Map();
function drawn(key, build) {
  if (!paths.has(key)) paths.set(key, build());
  return paths.get(key);
}
const shape = (path, size, color, name) => div().flex_none().size(size).role("image").accessibility_label(name)
  .child(window.paint_path(path, color).size(size));

const bars = (p, x, y, width, height) => p.box(x, y, width, height).box(14 - x - width, y, width, height);
const shapes = {
  backlog: p => p.dashes(8, 0.58),
  todo: p => p.ring(),
  doing: (p, pct) => p.ring().pie(3.9, pct / 100),
  blocked: p => bars(p.ring(), 4.6, 4.5, 1.5, 5),
  review: p => p.ring().circle(2.5),
  done: p => p.circle(6.95).polygon([[3.7, 7.3], [4.8, 6.2], [6.2, 7.6], [9.4, 4.4], [10.5, 5.5], [6.2, 9.8]], true),
  canceled: p => p.circle(6.95).polygon([[7, 5.9], [8.9, 4], [10, 5.1], [8.1, 7], [10, 8.9], [8.9, 10], [7, 8.1], [5.1, 10], [4, 8.9],
    [5.9, 7], [4, 5.1], [5.1, 4]], true),
  // Without a ring, so it never looks like blocked, not even in grey.
  paused: p => bars(p, 3.75, 2.75, 2.25, 8.5),
  decision: p => p.polygon([[7, 0.4], [13.6, 7], [7, 13.6], [0.4, 7]]).box(6.25, 3.9, 1.5, 3.7, true).box(6.25, 8.7, 1.5, 1.5, true),
  disconnected: p => p.dashes(8, 0.58).polygon([[7, 5.9], [8.4, 4.5], [9.5, 5.6], [8.1, 7], [9.5, 8.4], [8.4, 9.5], [7, 8.1], [5.6, 9.5],
    [4.5, 8.4], [5.9, 7], [4.5, 5.6], [5.6, 4.5]]),
  alert: p => p.ring().box(6.25, 3.4, 1.5, 4.4).box(6.25, 8.9, 1.5, 1.5),
};
// Ticket statuses, then what a terminal can be: [shape, color, name].
const states = {
  backlog: ["backlog", "muted", "Backlog"], todo: ["todo", "control", "To do"], doing: ["doing", "doing", "Doing"],
  blocked: ["blocked", "attention", "Blocked"], review: ["review", "review", "In review"], done: ["done", "working", "Done"],
  canceled: ["canceled", "muted", "Canceled"], decision: ["decision", "action", "Needs your answer"],
  working: ["doing", "doing", "Working"], starting: ["doing", "doing", "Starting"], idle: ["todo", "control", "Idle"],
  queued: ["backlog", "muted", "Queued"], stopped: ["canceled", "muted", "Stopped"], waiting: ["blocked", "attention", "Needs lead"],
  external: ["blocked", "attention", "Waiting external"], disconnected: ["disconnected", "danger", "Disconnected"],
  error: ["alert", "danger", "Error"], quota: ["alert", "danger", "Quota reached"], warning: ["alert", "attention", "Warning"],
};
export const statusName = status => Object.hasOwn(states, status) ? states[status][2] : "Unknown";

// The ring of a working dev: 8 positions in a strip, 3 a second. Each step draws the window again: with 10 devs, 3 a second
// take 1.4 % of a core more than a still icon, and 8 a second nearly as much as spin(). All rings step together. The text is
// empty lines as high as the ring, above the strip: one line less brings the next position, whatever the font.
const TURN = Array.from({ length: 8 }, (_, i) => Array(8 - i).fill(" ").join("\n"));
const turning = (size, color, name) => div().relative().flex_none().size(size).overflow_hidden().role("image").accessibility_label(name)
  .child(div().absolute().left(0).top(-8 * size).w(size)
    .child(div().w(size).text_size(1).line_height(size + "px").frames(TURN, motionMs.activityStep))
    .child(svg("mods/director/brand/spinner-steps.svg").w(size).h(8 * size).flex_none().text_color(color)));

// status: a ticket status, "decision" for one that waits for the user, or a terminal state. pct: the reported progress.
// Working and starting turn while motion is on. label replaces the spoken name.
export function statusIcon(t, status, { pct, size = 14, paused = false, label } = {}) {
  const [name, role, title] = Object.hasOwn(states, status) ? states[status] : ["backlog", "muted", "Unknown"];
  const known = Number.isFinite(pct) && name === "doing";
  const said = label || (paused ? "Paused, " : "") + title + (known ? `, ${Math.round(pct)}%` : "");
  if (paused) return shape(drawn("paused", () => shapes.paused(pen(14)).build()), size, t.muted, said);
  if ((status === "working" || status === "starting") && !t.reducedMotion) return turning(size, t[role], said);
  // Without a report a small slice says it has started. Steps of 5 keep the cache small.
  const step = name === "doing" ? known ? Math.min(100, Math.max(5, Math.round(pct / 5) * 5)) : 12 : 0;
  return shape(drawn(name + step, () => shapes[name](pen(14), step).build()), size, t[role], said);
}

const priorities = {
  now: ["attention", "Now", p => p.round(1, 1, 14, 3.5).chevron(3.6, 3.4, 2.8, false, true).chevron(7.6, 3.4, 2.8, false, true)],
  high: ["text", "High", p => p.chevron(2.9, 4.5, 3.8).chevron(7.3, 4.5, 3.8)],
  medium: ["secondary", "Medium", p => p.chevron(5.1, 4.5, 3.8)],
  low: ["muted", "Low", p => p.chevron(5.1, 4.5, 3.8, true)],
  none: ["muted", "No priority", p => p.box(4.5, 7.25, 7, 1.5)],
};
export const priorityName = priority => (priorities[priority] || priorities.none)[1];
// priority: "now", "high", "medium", "low" or null. In a row, leave the cell empty for null: the dash is for menus.
export function priorityIcon(t, priority, size = 16) {
  const name = Object.hasOwn(priorities, priority) ? priority : "none", [role, title, draw] = priorities[name];
  return shape(drawn("priority-" + name, () => draw(pen(16)).build()), size, t[role], name === "none" ? title : `${title} priority`);
}

// A measured share as a ring that fills up, such as the context of a session. Pair it with its number.
export function gaugeIcon(t, pct, color = t.secondary, size = 14) {
  const step = Math.min(100, Math.max(5, Math.round(pct / 5) * 5));
  const full = drawn("todo0", () => shapes.todo(pen(14)).build());
  const part = step === 100 ? full : drawn("gauge" + step, () => pen(14).slice(step / 100).build());
  return div().relative().flex_none().size(size).role("image").accessibility_label(`${Math.round(pct)}%`)
    .child(window.paint_path(full, t.stroke).absolute().top(0).left(0).size(size)).child(window.paint_path(part, color).absolute().top(0).left(0).size(size));
}
