// The I'm away and Exit dialogs, with the card shown when you return.
// view is the main class's instance. Never import main.js.
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { exec, hc, appHome, readTextFile, terminals, run, props, openOverlay, closeOverlay, notify } from "herdr";
import { card, directorIcon, directorMarkPath, panelHeader } from "./components.js";
import { buttonSize, devTerminalName, radius, validDevSlug } from "./director.js";
import { READ } from "./gitstat.js";
import { DECISIONS_HINT, INTEGRATIONS, MOD, PROJECT, ROLE, TASK, awayActive, awayLimit, base, clock, commitDate, devNumber, devSlug, engineIn, integrationName, integrationTip, isFiles, isHead, live, localTerminal, numberedTitle, projectWorktrees, settingsDir, stateOf, tool, toolPath, validDevLimit } from "./common.js";
import { devCheckbox } from "./settings.js";

const DEFAULT_INTEGRATION = INTEGRATIONS.find(i => i.value === "ask");
export const awayTime = seconds => {
  const ms = seconds * 1000;
  return new Date(ms).toDateString() === new Date(Date.now()).toDateString() ? clock(ms) : commitDate(ms);
};
function awayDeadline(preset, custom) {
  const now = Date.now();
  if (preset === "1h" || preset === "4h") return Math.floor(now / 1000) + (preset === "1h" ? 3600 : 14400);
  const date = new Date(now);
  if (preset === "tomorrow") {
    date.setDate(date.getDate() + 1);
    date.setHours(9, 0, 0, 0);
  } else {
    if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(custom)) return null;
    const [y, m, d, h, min] = custom.split(/\D/).map(Number);
    date.setFullYear(y, m - 1, d);
    date.setHours(h, min, 0, 0);
    if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d
      || date.getHours() !== h || date.getMinutes() !== min || date.getTime() <= now) return null;
  }
  return date.getTime() / 1000;
}

export function awayButton(view, t, compact) {
  const m = view.live?.away, active = awayActive(m), count = m?.tickets.length;
  const label = active ? `Away until ${awayTime(m.until)} · ${count} ticket${count === 1 ? "" : "s"}`
    : m && !m.returned_at ? "Return summary" : "I'm away";
  const color = active ? t.attention : m && !m.returned_at ? t.action : t.secondary;
  const hint = active ? `${m.id} · Review or stop this mandate` : "Choose tickets and a deadline, or view the last return summary";
  return view.actionButton(t, "director-away", compact ? "" : label, `${label} · ${hint}`, () => {
    view.measureWindow();
    openOverlay({ mod: MOD, kind: "dialog", width: view.viewport?.width * 0.9 > 620 ? 620 : 0.9,
      height: active ? 0.62 : 0.72, props: { part: "away", space: view.spaceId, folder: view.folder() } });
  }, "ghost", directorIcon(t, "moon", color)).text_color(color).accessibility_label(label)
    .when(compact, el => el.w(buttonSize.height).gap(0).px(0)).when(active, el => el.border_color(color));
}

async function awayCall(view, ...args) {
  const result = await exec("env", [`HERDR_APP_HOME=${appHome()}`, "python3", toolPath("director-dev"),
    "away", ...args, "--root", view.folder()], { timeout: 10000 });
  if (result.code !== 0) throw new Error(result.stderr?.trim() || "Cannot read the mandate.");
  return JSON.parse(result.stdout);
}

function defaultAwayLimit(view) {
  const cap = view.roles().dev.max_concurrent;
  const count = view.awayReady.filter(t => t.assignee === "dev" && view.selectedTickets.has(t.id)).length;
  return String(cap || Math.max(1, count));
}

function syncAwayLimit(view) {
  if (view.awayLimitEdited) return;
  const value = defaultAwayLimit(view);
  if (view.awayFields.limit.value() !== value) view.awayFields.limit.set_value(value);
}

export async function loadAway(view) {
  view.loadingAway = true;
  try {
    const data = await awayCall(view, "show");
    if (view.closed) return;
    // A late return summary must never reselect a box the user cleared in a new draft.
    if (!view.awayFields || view.mandates.some(m => m.status === "active")) {
      view.awayReady = data.ready;
      view.selectedTickets = new Set(data.ready.map(t => t.id));
      if (view.awayFields) syncAwayLimit(view);
    }
    view.mandates = data.mandates;
    view.awayError = data.error || view.settingsError;
    if (!view.awayFields) {
      view.preset = "1h";
      view.awayFields = {
        limit: InputState.new({ placeholder: "1", value: defaultAwayLimit(view) }),
        custom: InputState.new({ placeholder: "YYYY-MM-DD HH:MM", value: "" }),
        note: InputState.new({ placeholder: "Optional instructions for the lead", value: "" }),
      };
      for (const field of Object.values(view.awayFields)) field.on("change", (_, cx) => {
        if (field === view.awayFields.limit && field.value() !== defaultAwayLimit(view)) view.awayLimitEdited = true;
        view.awayError = null;
        cx.notify();
      });
    }
  } catch (e) { view.awayError = String(e.message || e); }
  finally { view.loadingAway = false; }
}

function changeAway(view, action, m, cx) {
  if (view.awaySaving) return;
  let args = [];
  if (action === "start") {
    const { limit, custom, note } = view.awayFields;
    const until = awayDeadline(view.preset, custom.value().trim()), value = limit.value().trim();
    if (!until) view.awayError = "Enter a future local time as YYYY-MM-DD HH:MM.";
    else if (!/^\d+$/.test(value) || !validDevLimit(Number(value))) view.awayError = "Enter a positive whole number of devs.";
    else if (!view.selectedTickets.size) view.awayError = "Choose at least one ready ticket.";
    else view.awayError = null;
    if (view.awayError) { cx.notify(); return; }
    const selected = view.awayReady.filter(t => view.selectedTickets.has(t.id));
    args = ["--tickets", selected.map(t => t.id).join(","), "--snapshots", selected.map(t => t.snapshot).join(","),
      "--until", String(until),
      "--max-concurrent", value, `--note=${note.value()}`];
  } else args = action === "stop" ? [m.id, "--revision", String(m.revision)] : [m.id];
  view.awaySaving = true;
  view.awayError = null;
  cx.notify();
  cx.spawn(async cx => {
    try {
      await awayCall(view, action, ...args);
      if (view.closed) return;
      if (action === "stop") await loadAway(view);
      else closeOverlay(props().overlay);
    } catch (e) { view.awayError = String(e.message || e); }
    finally { view.awaySaving = false; cx.notify(); }
  });
}

function awayLinks(view, t, m) {
  const ids = new Set([...m.tickets, ...(Object.values(m.summary || {}).join(" ").match(/\bD-\d+\b/g) || [])]);
  const active = awayActive(m);
  const links = (active ? v_flex() : h_flex().flex_wrap()).gap(6);
  for (const id of ids) {
    const link = view.btn(t, `away-${m.id}-${id}`, id, `Open ${id} on the Board`, cx => {
      const data = live.get(view.spaceId);
      if (!data || view.folder() !== data.folder) {
        view.awayError = "Return to this project before opening its Board.";
        cx.notify();
        return;
      }
      view.openItem({ id, folder: data.folder });
      if (view.part === "away") closeOverlay(props().overlay);
    }, id.startsWith("D-") ? t.ansi3 : t.accent);
    const title = active && m.scope?.[id]?.title;
    links.child(title ? h_flex().gap(10).items_center().child(link).child(div().min_w(0).child(title)) : link);
  }
  return links;
}

export function returnCard(view, t, m) {
  const summary = card(t).flex_none()
    .child(div().font_semibold().child(`Return summary · ${m.id} · ${m.stopped_at ? "Stopped" : "Expired"} ${commitDate((m.stopped_at || m.until) * 1000)}`));
  if (!m.summary) summary.child(div().text_color(t.dim).child("Waiting for the lead to report verified results."));
  else for (const [key, title] of [["verified", "Done and verified"], ["integrated", "Merged / pushed"],
    ["failed", "Failed or unfinished"], ["decisions", "Open decisions"], ["flagged", "Flagged for review"]]) {
    if (!m.summary[key]) continue;
    summary.child(v_flex().gap(2).child(div().text_size(13).text_color(key === "failed" ? t.danger : key === "decisions" ? t.action : t.secondary).child(title))
      .child(div().child(m.summary[key])));
  }
  return summary.child(awayLinks(view, t, m));
}

export function renderAway(view, t) {
  const m = view.mandates?.[view.mandates.length - 1], active = awayActive(m);
  const row = () => h_flex().flex_none().items_center().flex_wrap().gap(8);
  const hint = text => div().text_color(t.dim).text_size(12).child(text);
  const heading = active ? `Away until ${awayTime(m.until)} · ${m.id}`
    : m && !m.returned_at && !view.newAway ? "Welcome back" : "I'm away";
  const root = v_flex().size_full().min_h(0).bg(t.panel).text_color(t.text).text_size(14)
    .child(panelHeader(t, heading, { branded: true, icon: directorIcon(t, "moon", active ? t.attention : t.action, 24),
      subtitle: base(view.folder()), actions: [view.actionButton(t, "away-close", "Close", "Close the dialog",
        () => closeOverlay(props().overlay), "ghost")] }));
  const body = v_flex().id("away-scroll").flex_1().min_h(0).overflow_y_scrollbar();
  const content = v_flex().flex_none().p(16).gap(16);
  const footer = row().px(16).py(12).border_t_1().border_color(t.divider);
  const action = (key, label, tip) => footer.child(view.actionButton(t, "away-" + key, label, tip,
    view.awaySaving || (key === "start" && view.settingsError) ? null : cx => changeAway(view, key, m, cx),
    key === "stop" ? "danger" : "primary"));
  if (view.awayError) root.child(div().px(16).py(8).text_color(t.danger).child(view.awayError));
  if (!view.awayFields) return view.awayError ? root : root.child(hint("Loading tickets…"));
  const { lead, dev } = view.roles(), integration = INTEGRATIONS.find(i => i.value === lead.integration) || DEFAULT_INTEGRATION;
  const policy = card(t).gap(8)
    .child(div().font_semibold().child(`Integration · ${integrationName(integration, lead)}`))
    .child(hint(integrationTip(integration, lead)))
    .child(hint(DECISIONS_HINT))
    .when(lead.watch === false, el => el.child(div().text_color(t.ansi3)
      .child("Wake on events is off. Only the return reminder will wake the lead automatically.")));
  if (active) {
    content.child(policy).child(div().font_semibold().child(`Authorized tickets · ${m.tickets.length}`))
      .child(awayLinks(view, t, m)).child(hint(`Max concurrent devs · ${awayLimit(dev.max_concurrent, m)}`))
      .when(Boolean(m.changed?.length), el => el.child(div().text_color(t.ansi3)
        .child(`On hold after changes · ${m.changed.join(", ")}`)))
      .when(Boolean(m.note), el => el.child(div().child(m.note)));
    footer.child(hint("Stopping prevents new starts. Current turns can finish.")).child(div().flex_1());
    action("stop", "Stop", "End this mandate now");
  } else {
    const summaries = () => {
      for (const record of [...view.mandates].reverse()) content.child(returnCard(view, t, record));
    };
    if (m && !m.returned_at && !view.newAway) {
      summaries();
      content.child(hint("New dispatches are on hold. Resume to allow ordinary requests again."));
      footer.child(view.actionButton(t, "away-new", "New mandate", "Choose another set of tickets", cx => {
        view.newAway = true; cx.notify();
      })).child(div().flex_1());
      action("resume", "Resume normal dispatch", "End the hold without authorizing any new tickets");
    } else {
      const { limit, custom, note } = view.awayFields;
      const field = (state, width) => div().h(36).px(8).rounded(radius.action).border_1().border_color(t.input).bg(t.background)
        .when(Boolean(width), el => el.w(width)).cursor_text().on_mouse_down("left", (_, cx) => cx.stop_propagation())
        .child(Input.new(state).h_full().w_full().text_size(13).text_color(t.foreground));
      const presets = row();
      for (const [key, label] of [["1h", "1h"], ["4h", "4h"], ["tomorrow", "Tomorrow 09:00"], ["custom", "Custom"]])
        presets.child(view.actionButton(t, "away-" + key, label, label, cx => {
          view.preset = key; view.awayError = null; cx.notify();
        }).when(view.preset === key, el => el.text_color(t.action).border_color(t.action)));
      const end = awayDeadline(view.preset, custom.value().trim());
      content.child(policy).child(v_flex().gap(8).child(div().font_semibold().child("End time")).child(presets)
        .when(view.preset === "custom", el => el.child(field(custom)))
        .child(hint(end ? `${commitDate(end * 1000)} · Local time` : "Local time · YYYY-MM-DD HH:MM")))
        .child(row().child("Max concurrent devs").child(field(limit, 72))
          .child(hint(dev.max_concurrent ? `Project limit · ${dev.max_concurrent}` : "Across the project")))
        .child(field(note));
      const list = v_flex().gap(10).child(div().font_semibold().child(`Ready tickets · ${view.selectedTickets.size} selected`));
      for (const ticket of view.awayReady) list.child(devCheckbox(view, t, "away-" + ticket.id,
        `${ticket.id}  ${ticket.title} · ${ticket.assignee === "dev" ? "Dev" : "Lead"}${ticket.kind === "investigation" ? " · Investigation" : ""}`,
        view.selectedTickets.has(ticket.id), checked => {
          if (checked) view.selectedTickets.add(ticket.id); else view.selectedTickets.delete(ticket.id);
          syncAwayLimit(view);
        }));
      if (!view.awayReady.length) list.child(hint("No ready Lead or Dev tickets in todo. Check the Board for waits and pauses."));
      content.child(list);
      summaries();
      footer.child(hint("Only selected tickets. Keep the Director tab open.")).child(div().flex_1());
      action("start", "Start", "Authorize this mandate");
    }
  }
  return root.child(body.child(content)).child(footer);
}

// ── Exit: the dialog owns the preview, the pinned main copy owns shutdown ──
export function openExit(view) {
  const bar = view.mine();
  if (!bar || view.exiting) return;
  view.live.exit = { main: view, tab: bar.tab, pane: bar.pane, root: view.project, folder: view.folder(),
    target: view.leadOf(view.inTab()) && view.owned.lead };
  openOverlay({ mod: MOD, kind: "dialog", width: view.viewport?.width < 620 ? 0.9 : 560, height: 0.6,
    props: { part: "exit", space: view.spaceId, pane: bar.pane } });
}

export function initExit(view, cx, P) {
  const request = live.get(view.spaceId)?.exit;
  if (!request || request.pane !== P.pane) return;
  view.exitRequest = request;
  cx.spawn(async cx => {
    try {
      const trees = await projectWorktrees(request.root);
      view.exitTrees = await Promise.all(trees.map(async w => {
        const git = (...args) => exec("env", ["LC_ALL=C", "git", ...READ, ...args], { cwd: w.path, timeout: 5000 });
        const changes = [];
        try {
          const status = await git("status", "--porcelain", "--untracked-files=normal");
          if (status.code !== 0) throw new Error();
          if (status.stdout) changes.push("uncommitted");
          if (w !== trees[0] && w.head !== trees[0].head) {
            const merged = await git("merge-base", "--is-ancestor", w.head, trees[0].head);
            if (merged.code === 1) changes.push("unmerged");
            else if (merged.code !== 0) throw new Error();
          }
        } catch { changes.push("could not check changes"); }
        return changes.length ? `${w.branch || w.path} · ${changes.join(" and ")}` : null;
      }));
      view.exitTrees = view.exitTrees.filter(Boolean);
    } catch { view.exitTrees = ["Could not check worktrees"]; }
    cx.notify();
  });
}

export function exitDevs(view, root) {
  // Display heuristics may use cwd for legacy cards. Shutdown requires an exact project label.
  return view.devs(terminals()).filter(d => d.labels[PROJECT] === root);
}

export function exitCurrent(view, req) {
  const bar = view.mine();
  if (req.changed || !bar || bar.tab !== req.tab || bar.pane !== req.pane || view.live.exit !== req
      || !req.root || view.project !== req.root || view.folder() !== req.folder) return false;
  const lead = view.leadOf(view.inTab());
  if (!lead) return !req.target;
  const term = terminals().find(t => t.address === lead.terminal);
  return req.target === view.owned.lead && term?.labels?.[ROLE] !== "dev" && view.leadFolder(term) === req.folder;
}

export function renderExit(view, t) {
  const req = view.exitRequest, main = req?.main, current = main?.exitCurrent(req);
  const overlay = props().overlay;
  const root = v_flex().size_full().min_h(0).bg(t.panel).text_color(t.text).text_size(14);
  const body = v_flex().id("exit-scroll").flex_1().min_h(0).overflow_y_scrollbar();
  const list = v_flex().flex_none().p(16).gap(8);
  const heading = (label, color = t.secondary) => list.child(div().font_semibold().text_color(color).child(label));
  const line = label => list.child(div().whitespace_normal().child(label));
  root.child(panelHeader(t, "Exit Director?", { branded: true,
    subtitle: req?.root || "" }));
  const busy = () => !main.ready || main.launching || main.restarting || main.recovering || main.building;
  if (!current) line("Project or panes changed. Cancel and open Exit again.");
  else {
    const term = terminals().find(t => t.address === req.target?.terminal);
    const devs = main.exitDevs(req.root);
    const running = term && !main.paneShell(main.leadOf(main.inTab()));
    // First, or a long list pushes it out of view.
    line("Close this project’s panes? Worktrees, tickets and settings stay.");
    if (running || devs.length) heading("Will stop", t.danger);
    if (running) line(`Lead · ${stateOf(term) || "unknown"}`);
    for (const dev of devs) line(numberedTitle(devNumber(dev, main.live.review?.cards),
      `${devSlug(dev) || dev.address} · ${stateOf(dev) || "starting"}`));
    if (!view.exitTrees) line("Checking worktrees…");
    else if (view.exitTrees.length) {
      heading("Worktrees kept");
      for (const label of view.exitTrees) line(label);
    }
    if (busy()) line("Waiting for the lead or layout to finish starting…");
  }
  const confirm = () => {
    if (busy() || !main.exitCurrent(req)) return;
    main.exiting = true;
    main.ready = false; // suspend repairs, restarts, scans and delivery, including in-flight readiness checks
    main.restartPending = null;
    main.exitPending = req;
    closeOverlay(overlay);
  };
  return root.child(body.child(list)).child(h_flex().flex_none().items_center().gap(8).px(16).py(12)
    .border_t_1().border_color(t.border).child(div().flex_1())
    .child(view.actionButton(t, "exit-cancel", "Cancel", "Keep Director open", () => closeOverlay(overlay)))
    .child(view.actionButton(t, "exit-confirm", "Exit Director", "Stop this project and close its panes",
      current && !busy() && view.exitTrees ? confirm : null, "danger")));
}

async function rememberExit(view, req, engine) {
  const { target } = req;
  let st = engine && await view.leadStatus(target.terminal);
  if (!st?.session_id || st.engine !== engine || !st.account?.dir) {
    // The agent may already be back at the shell. Only transfer its own last pinned record.
    st = JSON.parse(await readTextFile(view.sessionPath()));
    if (st?.terminal !== target.terminal || st.created !== target.created || st.marker !== target.marker
        || st.folder !== req.folder || (engine && engine !== st.engine)) return;
  }
  if (view.exitCurrent(req)) await view.saveLeadSession(target, st, true);
}

async function quitLead(view, req, engine, cx) {
  const { target } = req;
  const get = async () => {
    const r = await exec("hc", ["get", target.terminal, "--json"], { timeout: 1000 });
    if (r.code !== 0) throw new Error();
    const term = JSON.parse(r.stdout);
    if (!localTerminal(term) || term.address !== target.terminal || term.created_ms !== target.created
        || term.labels?.[ROLE] === "dev" || view.leadFolder(term) !== req.folder) {
      // Core can know about a replacement before panes() does. Do not close its tab or end its registry entry.
      req.changed = true;
      throw new Error();
    }
    return term;
  };
  const term = await get();
  if (!view.exitCurrent(req) || engineIn(view.leadOf(view.inTab())) !== engine
      || engineIn({ app: term.status?.app }) !== engine) throw new Error();
  // Same single interrupt as restart. Never send text or retry against a replacement process.
  const result = await hc(["keys", target.terminal, "ctrl+c", "ctrl+c"]);
  if (result.code !== 0) throw new Error();
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    await cx.sleep(100);
    if (view.verifiedShell(target, await get())) return;
  }
  throw new Error();
}

export async function exitProject(view, req, cx) {
  const failures = [];
  const attempt = async (label, action) => {
    try { await action(); } catch { failures.push(label); }
  };
  const { root, target } = req;
  const stopped = new Set();
  const stopDevs = () => Promise.all(view.exitDevs(root).map(dev => {
    if (stopped.has(dev.address)) return;
    stopped.add(dev.address);
    return attempt(devSlug(dev) || dev.address, async () => {
      const slug = dev.labels["director.slug"];
      if (!validDevSlug(slug) || !dev.labels[TASK] || dev.name !== devTerminalName(slug)) throw new Error();
      // stop rechecks role, project and full slug, addresses the verified terminal and updates doing tickets.
      const r = await exec("python3", [toolPath("director-dev"), "stop", "--", slug], { cwd: root, timeout: 15000 });
      if (r.code !== 0) throw new Error();
    });
  }));
  if (view.exitCurrent(req)) await stopDevs();
  if (target && view.exitCurrent(req)) {
    const engine = engineIn(view.leadOf(view.inTab()));
    await attempt("lead session", () => rememberExit(view, req, engine));
    if (engine) await attempt("graceful lead shutdown", () => quitLead(view, req, engine, cx));
    await attempt("lead registry", async () => {
      if (!view.exitCurrent(req)) throw new Error();
      const r = await tool("director-dev", ["_lead", "end", settingsDir(), root, engine || view.roles().lead.engine,
        target.terminal, String(target.created)], 5000);
      if (r.code !== 0) throw new Error();
    });
    if (view.exitCurrent(req)) await stopDevs(); // a busy lead may have launched one more while stopping
  }
  // No persistent CI daemon. The main copy owns the scan and CI timers. Preserve pending queue entries.
  if (view.exitCurrent(req)) await attempt("Files watcher", () => view.live.review?.files?.cancelWatch());
  await attempt("Director tab", async () => {
    if (!view.exitCurrent(req)) throw new Error();
    const tab = view.inTab(), lead = view.leadOf(tab), feed = view.feedOf(tab);
    const ours = tab.filter(p => p.pane === req.pane || p === lead || p === feed || isHead(p) || isFiles(p));
    if (ours.length === tab.length) run("tab.close", { id: req.tab, confirmed: true });
    else {
      // Never let tab.close end a terminal the user split in alongside Director.
      for (const p of ours) if (p.pane !== req.pane) {
        await attempt(p.name || p.pane, () => {
          if (view.inTab().some(q => q.pane === p.pane && q.terminal === p.terminal))
            run("pane.close", { pane: p.pane });
        });
        await cx.sleep(100);
      }
      if (view.mine()?.pane !== req.pane) throw new Error();
      run("pane.close", { pane: req.pane });
    }
  });
  if (failures.includes("Director tab")) {
    view.exiting = false;
    view.ready = true;
    cx.notify();
  }
  if (failures.length) notify({ title: "Director exit incomplete", icon: directorMarkPath, level: "warning", timeout: 12000,
    body: `Could not finish: ${failures.join(", ")}` });
}
