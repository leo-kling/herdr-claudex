/*
 * The Workflows page: n8n runs the workflows, the lead writes them, and here the user looks at them, runs them, touches
 * them up and follows each step. Everything goes through director-workflow (CONTRACT.md, "Workflows"): nothing here
 * knows n8n itself.
 * Keep one WorkflowsPart per Board tab. Call poll(cx) every 500 ms while the page shows, render(t, cx) and close().
 * owner: openTicket(id, cx), openDecision(id, cx) and openConnections(cx), each optional.
 */
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, Popup, ScrollHandle, Textarea, TextareaState } from "gpui-base";
import { appHome, exec, pickFiles, readTextFile, settings } from "herdr";
import { buttonSize, radius, type } from "./director.js";
import { activitySignal, button, card, chip, countPill, data, directorIcon, emptyState, hover, iconButton, initControls, menuList, pressable, releaseControls, smallButton, syncControls, toggle } from "./components.js";
import { ago } from "./terms.js";
import { saveArgs, ticketCommand, ticketQueue } from "./ticket-model.js";
import { History, nodeById, ports, renameError, sameEdge, isMain } from "./flow.js";
import { FlowCanvas, RUN_COLOR, canvasParts, nodeIcon, nodeTint } from "./canvas.js";

const NARROW = 760, PANEL = 360, PAGE = 1360;
export const LICENSE = "https://docs.n8n.io/sustainable-use-license/";
const DOCKER = "https://www.docker.com/products/docker-desktop/";
const message = e => String(e?.message ?? e).slice(0, 400);
const COMMAND = "Run a command"; // the step's label in director-workflow
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function when(iso, now = Date.now()) {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return "";
  const day = new Date(at);
  return now - at < 7 * 86400000 ? ago(at, now) === "now" ? "just now" : ago(at, now) : `${MONTHS[day.getMonth()]} ${day.getDate()}`;
}
export function took(ms) {
  if (!Number.isFinite(ms)) return "";
  const s = Math.max(0, ms) / 1000;
  if (s < 10) return `${s.toFixed(1)} s`;
  if (s < 60) return `${Math.floor(s)} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${Math.floor(s % 60)} s`;
  return `${Math.floor(s / 3600)} h ${Math.floor(s % 3600 / 60)} min`;
}
const STATES = { success: ["✓", "Succeeded"], error: ["!", "Failed"], running: ["", "Running"], waiting: ["Ⅱ", "Waiting"], queued: ["…", "Queued"], canceled: ["–", "Canceled"] };
export const liveRun = run => ["queued", "running", "waiting"].includes(run?.status);
// Steps that did not start are in the answer too.
export const ranSteps = run => (run?.nodes || []).filter(n => !["pending", "skipped"].includes(n.state));
const elapsed = run => run.duration ?? (liveRun(run) ? Date.now() - Date.parse(run.started_at) : null);

// A switch shows no tooltip of its own: this goes on the box around it.
const byItself = w => w.active ? `Runs by itself: ${w.trigger}` : `Off: runs only when you start it. When on: ${w.trigger}`;

// Who has the next move, and where to go for it.
export function waitingFor(w) {
  if (!w) return null;
  const about = w.detail ? `: ${w.detail}` : "", ticket = w.ticket ? ` · ${w.ticket}` : "";
  if (w.for === "answer") return { text: `Waiting for your answer${about}`, action: "Answer in Decisions", decision: w.decision, you: true };
  if (w.for === "lead") return { text: `Waiting for the lead${ticket}${about}`, action: w.ticket && `Open ${w.ticket}`, ticket: w.ticket };
  if (w.for === "dev") return { text: `Waiting for a dev${ticket}${about}`, action: w.ticket && `Open ${w.ticket}`, ticket: w.ticket };
  if (w.for === "time") {
    const at = new Date(w.until);
    return { text: Number.isFinite(at.getTime()) ? `Waiting until ${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}` : "Waiting for the time to come" };
  }
  return { text: `${w.for === "command" ? "Waiting for the command to end" : "Waiting for a call to its address"}${about}` };
}
// The lead writes the workflow, so what the person types becomes a ticket.
export function askTicket(sentence) {
  const wish = sentence.trim().replace(/\s+/g, " ").replace(/^(please )?(create|make|write|build)( me)? a workflow (that|which|to) /i, "").replace(/[.\s]+$/, "");
  const first = wish.split(/(?<=[.!?;]) /)[0].replace(/[.;]$/, "");
  return { title: `Create a workflow that ${[...first].length > 90 ? [...first].slice(0, 89).join("").trimEnd() + "…" : first}`,
    detail: `Create an n8n workflow for this project that ${wish}.\n\nWrite it with director-workflow, show it, and leave it off: the user turns it on from the Workflows page.` };
}

// The sandbox puts its stand-in here.
export const cli = { path: null };
export async function workflowCommand(root, args, { run = exec, timeout = 30000 } = {}) {
  const r = await run("env", [`HERDR_APP_HOME=${appHome()}`, "python3", cli.path || `${appHome()}/mods/director/bin/director-workflow`,
    "--root", root, ...args, "--json"], { timeout });
  if (r?.code === 0) return r.stdout?.trim() ? JSON.parse(r.stdout) : null;
  const error = new Error((r?.stderr || "").trim().split("\n").at(-1).replace(/^director-workflow(?: [\w-]+)?: (?:error: )?/, "")
    || `director-workflow stopped with code ${r?.code}.`);
  error.code = r?.code;
  throw error;
}
// Scheduled workflows reach the team through the bridge, which a reboot stops. Nothing runs until n8n is set up, and
// nothing is said here: the Workflows page shows what is wrong.
export async function wakeBridge(root) {
  try {
    const saved = JSON.parse(await readTextFile(`${appHome()}/data/director/workflows/settings.json`));
    if (saved?.connection) await workflowCommand(root, ["bridge", "--ensure"]);
  } catch {}
}

const shown = value => value == null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
// A number field also takes an n8n expression. Returns { value } or { error }.
export function readField(field, text) {
  if (field.kind !== "number" || text.trim().startsWith("=")) return { value: text };
  const value = Number(text.trim().replace(",", "."));
  return text.trim() && Number.isFinite(value) ? { value } : { error: "Enter a number." };
}
const optionList = field => (field.options || []).map(o => typeof o === "object" && o ? { value: o.value, label: (o.label ?? shown(o.value)) || "None" } : { value: o, label: shown(o) || "None" });

let nextKey = 0;
export class WorkflowsPart {
  constructor(root, owner) {
    Object.assign(this, { root, owner, status: null, list: null, error: null, failed: null, notice: null, open: null, examples: null, all: false,
      saving: false, menu: null, due: {}, key: "flow-" + ++nextKey, jobs: [] });
  }
  took(ms) { return took(ms); }

  init(cx) {
    this.scroll = ScrollHandle.new();
    this.panelScroll = ScrollHandle.new();
    initControls(this, cx, [], true);
    this.ask = InputState.new({ placeholder: "runs the tests every night and asks a dev to fix what fails" });
    this.ask.on("change", (_e, cx) => { this.askError = null; cx.notify(); });
    this.ask.on("submit", (_e, cx) => this.askLead(cx));
    canvasParts.set(this.key, this);
    this.canvas = cx.new(FlowCanvas, { key: this.key, turn: 0 });
    this.listen(cx);
  }
  // What the drawing asks of the page runs here, in a task of the page. See canvas.js.
  listen(cx) {
    cx.spawn(async cx => {
      while (this.directorFocus) {
        while (this.jobs.length) {
          try { this.jobs.shift()(cx); } catch (e) { this.failed = message(e); }
          this.redraw(cx);
        }
        await new Promise(resolve => { this.wake = resolve; });
      }
    });
  }
  act(job) { this.jobs.push(job); this.wake?.(); }
  // Both views. Never call it from render.
  redraw(cx) {
    cx.notify();
    if (this.canvas) this.canvas.set_props({ key: this.key, turn: this.turn = (this.turn || 0) + 1 });
  }
  close() {
    this.closed = true;
    this.closeFlow();
    if (!this.directorFocus) return;
    releaseControls(this);
    for (const handle of [this.scroll, this.panelScroll, this.ask, this.canvas]) handle.release();
    canvasParts.delete(this.key);
    this.directorFocus = this.canvas = null;
    this.wake?.();
  }
  // A project switch waits for this, as it waits for an open ticket.
  get busy() { return Boolean(this.saving || this.open?.history?.dirty); }
  get ready() { return this.status?.state === "ready"; }
  command(args, options) { return workflowCommand(this.root, args, options); }

  // ── Reading. One command at a time: each is a process and a request to n8n ──
  poll(cx) {
    if (!this.directorFocus) this.init(cx);
    if (this.reading || this.saving) return;
    if (!this.nextRead()) return;
    this.reading = true;
    cx.spawn(async cx => {
      // Everything that is due, so that a live run never holds back the rest.
      try { for (let task; !this.closed && !this.saving && (task = this.nextRead());) await this.read(task, cx); }
      finally { this.reading = false; }
    });
  }
  nextRead() {
    const now = Date.now(), late = (what, ms) => now - (this.due[what] ?? 0) >= ms, o = this.open;
    return late("status", this.ready ? 15000 : this.status?.state === "starting" || this.working ? 1500 : 5000) ? "status"
      : !this.ready ? null
        : o && !o.history ? late("flow", 5000) && "flow"
          : o?.shown && (!o.run || liveRun(o.run)) && late("run", 1000) ? "run"
            : late("list", 4000) ? "list"
              : o?.panel === "runs" && late("runs", 5000) ? "runs" : null;
  }
  async read(task, cx) {
    const o = this.open;
    this.due[task] = Date.now();
    try { if (await this["read_" + task](o, cx) !== false && !this.closed) this.redraw(cx); }
    catch (e) {
      if (this.closed) return;
      if (e.code === 5) this.due.status = 0; // n8n went away: list is not due again before status says so
      else if (task === "list" || task === "status") this.error = message(e);
      else if (this.open === o && o) o.error = message(e);
      this.redraw(cx);
    }
  }
  same(key, value) { // redraw only for news
    const text = JSON.stringify(value);
    if (this[key + "Seen"] === text) return true;
    this[key + "Seen"] = text;
    return false;
  }
  async read_status() {
    const status = await this.command(["status"]), was = this.status?.state;
    this.error = null;
    if (this.same("status", status)) return false;
    this.status = status;
    if (status.state === "ready" && was !== "ready") this.due = { status: this.due.status };
    if (status.state !== "starting") this.setupFailed = status.state === "ready" ? null : this.setupFailed;
  }
  async read_list(o) {
    const list = await this.command(["list", ...(this.all ? ["--all"] : [])]);
    const quiet = !this.error && this.same("list", list);
    this.error = null;
    this.list = list;
    const row = o && this.open === o && o.history && list.find(w => w.id === o.id);
    if (row) {
      // Edited in n8n or by the lead meanwhile.
      if (o.updated && row.updated_at !== o.updated) await this.refresh(o);
      o.updated = row.updated_at;
      // Started by its trigger while the person watches: follow it.
      if (row.live && row.live !== o.lastLive && !(o.shown && liveRun(o.run)) && !o.pinned) this.showRun(row.live);
      o.lastLive = row.live;
      return;
    }
    return quiet ? false : undefined;
  }
  async read_flow(o) {
    const graph = await this.command(["show", o.id]);
    if (this.open !== o) return;
    o.history = new History(graph);
    o.error = null;
    if (!o.width) Object.assign(o, this.canvasView?.size);
    if (o.width) this.canvasView.fit(true);
  }
  async refresh(o) {
    const graph = await this.command(["show", o.id]);
    if (this.open !== o || graph.revision === o.history.base.revision) return;
    if (o.history.dirty) { o.conflict = { graph }; return; }
    o.history.reset(graph);
    this.settle();
  }
  async read_run(o) {
    const id = o.shown, run = await this.command(["run-show", id]);
    if (this.open !== o || o.shown !== id) return false;
    const was = o.run;
    o.run = run;
    if (was && liveRun(was) && !liveRun(run)) this.due.runs = this.due.list = 0;
    if (this.same("run", [run, o.panel, liveRun(run) && took(elapsed(run))])) return false;
  }
  async read_runs(o) {
    const runs = await this.command(["runs", o.id, "--limit", "30"]);
    if (this.open !== o) return false;
    if (this.same("runs", [o.id, runs, runs.map(r => when(r.started_at))])) return false;
    o.runs = runs;
  }

  // Everything that writes. One at a time, and the page says what went wrong.
  write(cx, what, action) {
    if (this.saving) return;
    this.saving = what;
    this.failed = this.notice = null;
    this.redraw(cx);
    cx.spawn(async cx => {
      try { await action(cx); } catch (e) {
        this.failed = message(e);
        if (e.code === 5) this.due.status = 0;
      }
      this.saving = false;
      this.due.list = 0;
      this.redraw(cx);
    });
  }

  // ── n8n itself ──
  setup(verb, cx) {
    if (this.working) return;
    this.working = verb;
    this.setupFailed = null;
    this.due.status = 0;
    cx.notify();
    // The first download can take minutes. Meanwhile poll() reads the step from status.
    cx.spawn(async cx => {
      try { await this.command(verb === "setup" ? ["setup", "--local", "--background"] : ["start"], { timeout: 1200000 }); } catch (e) { this.setupFailed = message(e); }
      this.working = null;
      this.due.status = 0;
      cx.notify();
    });
  }

  // ── List ──
  toggleActive(w, on, cx) {
    this.write(cx, "active", async () => {
      await this.command([on ? "on" : "off", w.id]);
      w.active = on;
      const o = this.open;
      if (o?.id === w.id && o.history) for (const graph of [o.history.base, o.history.graph]) graph.active = on;
    });
  }
  run(id, cx) {
    this.write(cx, "run " + id, async () => {
      if (this.open?.history?.dirty && this.open.id === id && !await this.sendEdits()) return;
      const { run } = await this.command(["run", id]);
      if (this.open?.id !== id) this.openFlow(id);
      this.open.pinned = false;
      this.showRun(run);
    });
  }
  openIn(id, cx) { this.write(cx, "open", () => this.command(["open", ...(id ? [id] : [])])); }
  askLead(cx) {
    const wish = this.ask.value().trim();
    if (!wish || this.saving) { this.askError = wish ? null : "Say what the workflow should do."; this.ask.focus(); cx.notify(); return; }
    this.write(cx, "ask", async () => {
      const { title, detail } = askTicket(wish);
      const out = JSON.parse(await ticketCommand(saveArgs(this.root, null, { title, detail, assignee: "lead", status: "todo" }, ticketQueue())) || "null");
      this.ask.set_value("");
      const id = out?.id ?? out?.ticket?.id;
      this.notice = { text: `${id ? id + " is" : "Your request is"} with the lead. The workflow shows up here when it is written.`, ticket: id };
    });
  }
  upload(paths, cx) {
    if (!paths?.length) return;
    this.write(cx, "upload", async () => this.added(await this.command(["save", "--file", paths[0]])));
  }
  pick(cx) {
    cx.spawn(async cx => {
      try { this.upload(await pickFiles({ prompt: "Upload workflow" }), cx); }
      catch (e) { this.failed = `Could not open the file picker: ${message(e)}`; cx.notify(); }
    });
  }
  added(saved) {
    this.examples = null;
    this.openFlow(saved.id);
    const names = list => [...new Set((list || []).map(item => item.node))].join(", "), missing = names(saved.missing), unknown = names(saved.unknown);
    this.open.needs = [missing && `Add an account in n8n for: ${missing}.`, unknown && `This n8n does not have the steps: ${unknown}.`,
      saved.dropped?.length && `Left out: ${saved.dropped.join(", ")}.`].filter(Boolean).join(" ") || null;
  }
  showExamples(cx) {
    this.examples = {};
    cx.notify();
    cx.spawn(async cx => {
      const mine = this.examples;
      try { mine.list = await this.command(["examples"]); } catch (e) { mine.error = message(e); }
      cx.notify();
    });
  }

  allowCommands(on, cx) {
    this.write(cx, "commands", async () => {
      await this.command(["commands", on ? "on" : "off"]);
      this.status = { ...this.status, bridge: { ...this.status.bridge, commands: on } };
      this.due.status = 0;
    });
  }

  // ── One workflow ──
  openFlow(id) {
    this.closeFlow();
    this.failed = this.menu = null;
    this.open = { id, history: null, sel: null, panel: null, shown: null, run: null, runs: null, view: null };
    this.due.flow = 0;
    this.runSeen = this.runsSeen = null;
  }
  closeFlow() {
    this.dropStep();
    this.open = null;
    if (this.canvasView) this.canvasView.drag = this.canvasView.hovered = null;
  }
  leave(cx) {
    const o = this.open;
    if (o.history?.dirty) { o.leaving = true; cx.notify(); return; }
    this.closeFlow();
    this.redraw(cx);
  }
  get graph() { return this.open?.history?.graph; }

  dropStep() {
    for (const state of Object.values(this.step?.input || {})) { state.blur(); state.release(); }
    this.step = null;
  }
  // The step panel keeps its own inputs. Typing goes to the history, undo and Reload write back to them.
  buildStep(id) {
    const node = nodeById(this.graph, id);
    if (this.step?.id === id) return;
    this.dropStep();
    if (!node) return;
    const step = this.step = { id, input: {}, wrong: {} };
    const listen = (key, state, change) => {
      step.input[key] = state;
      state.on("change", (_e, cx) => { if (this.step === step) change(state.value(), cx); });
      state.on("blur", () => this.open?.history?.seal());
    };
    listen("name", InputState.new({ placeholder: "Name", value: node.name }), (text, cx) => {
      const now = nodeById(this.graph, id);
      if (!now || text.trim() === now.name) { step.wrong.name = null; return this.redraw(cx); }
      step.wrong.name = renameError(this.graph, id, text);
      if (!step.wrong.name) this.edit([{ op: "rename", node: id, name: text.trim() }], "name " + id, cx);
      else this.redraw(cx);
    });
    for (const field of node.fields || []) {
      if (!["text", "code", "number"].includes(field.kind)) continue;
      const value = shown(field.value), long = field.kind === "code" || field.kind === "text" && (value.includes("\n") || value.length > 60);
      const state = long ? TextareaState.new({ value, rows: Math.min(12, value.split("\n").length + 1) }) : InputState.new({ value });
      if (long) (step.long ||= {})[field.path] = true;
      listen("field " + field.path, state, (text, cx) => {
        const read = readField(field, text);
        step.wrong[field.path] = read.error;
        if (read.error) return this.redraw(cx);
        this.edit([{ op: "set", node: id, path: field.path, value: read.value }], `set ${id} ${field.path}`, cx);
      });
    }
  }
  // After undo, redo or a new version: drop what is gone and show the values of the graph.
  settle() {
    const o = this.open, { graph } = o.history;
    if (o.sel?.node && !nodeById(graph, o.sel.node)) o.sel = null;
    if (o.sel?.edge && !graph.edges.some(e => sameEdge(e, o.sel.edge))) o.sel = null;
    if (o.panel === "step" && !o.sel?.node) { o.panel = null; this.dropStep(); }
    const { step } = this, node = step && nodeById(graph, step.id);
    if (!node) return this.dropStep();
    step.wrong = {};
    const put = (key, value) => { const state = step.input[key]; if (state && state.value() !== value) state.set_value(value); };
    put("name", node.name);
    for (const f of node.fields || []) put("field " + f.path, shown(f.value));
  }

  edit(ops, key, cx) {
    const o = this.open;
    if (!o?.history || this.saving) return;
    if (o.history.do(ops, key)) { o.leaving = false; o.saved = false; }
    if (!key) this.settle();
    this.redraw(cx);
  }
  undo(cx, back = true) {
    if (this.saving || !this.open?.history?.[back ? "undo" : "redo"]()) return;
    this.settle();
    this.redraw(cx);
  }
  moved(id, cx) { if (this.open.panel === "step") this.select({ node: id }, cx); }
  select(sel, cx, panel = true, focus = false) {
    const o = this.open;
    if (!o?.history) return;
    o.sel = sel;
    o.linkMenu = null;
    if (sel?.node && panel) {
      this.buildStep(sel.node);
      if (o.panel !== "step") { o.back = o.panel; o.panel = "step"; }
      if (focus) this.step?.input.name.focus();
    } else if (o.panel === "step" && !sel?.node) this.closePanel();
    this.redraw(cx);
  }
  closePanel() {
    const o = this.open;
    if (o.panel === "step") { this.dropStep(); o.panel = o.back === "runs" ? "runs" : null; o.back = null; }
    else o.panel = null;
  }
  // From the innermost thing to the outermost, never out of the workflow.
  escape(cx) {
    const o = this.open;
    if (!o) return;
    if (this.menu) this.menu = null;
    else if (o.leaving) o.leaving = false;
    else if (o.panel) { this.closePanel(); this.canvasView?.focus(); }
    else o.sel = null;
    this.redraw(cx);
  }
  remove(cx) {
    const { sel } = this.open;
    if (sel?.node) this.edit([{ op: "delete", node: sel.node }], null, cx);
    else if (sel?.edge) this.edit([{ ...sel.edge, op: "disconnect" }], null, cx);
  }
  showRuns(cx) {
    const o = this.open;
    if (o.panel === "runs") o.panel = null;
    else { this.dropStep(); o.panel = "runs"; o.sel = null; this.due.runs = 0; }
    this.redraw(cx);
  }
  showRun(id) {
    const o = this.open;
    Object.assign(o, { shown: id, run: o.run?.id === id ? o.run : null });
    this.due.run = this.due.runs = 0;
  }

  get wrong() { return this.step && Object.values(this.step.wrong).some(Boolean); }
  // True once n8n has them. The page stays locked meanwhile, so nothing typed is lost between the two.
  async sendEdits() {
    const o = this.open, { history } = o;
    if (this.wrong) throw new Error("Correct the marked setting first.");
    if (!history.dirty) return true;
    try {
      const graph = await this.command(["edit", o.id, "--ops", JSON.stringify(history.ops), "--if-revision", String(history.base.revision)], { timeout: 60000 });
      if (this.open !== o) return false;
      history.reset(graph);
      Object.assign(o, { conflict: null, merged: null, leaving: false, updated: null });
      this.settle();
      return true;
    } catch (e) {
      if (e.code !== 4) throw e;
      o.conflict = {};
      return false;
    }
  }
  save(cx, then) {
    if (!this.open?.history?.dirty) return;
    this.write(cx, "save", async cx => { if (await this.sendEdits()) then?.(cx); });
  }
  reload(cx) {
    this.write(cx, "reload", async () => {
      const o = this.open, graph = o.conflict?.graph || await this.command(["show", o.id]);
      if (this.open !== o) return;
      const { clash, lost } = o.history.rebase(graph);
      Object.assign(o, { conflict: null, merged: { clash, lost, kept: o.history.ops.length }, updated: null });
      this.settle();
    });
  }
  discard(cx) {
    this.closeFlow();
    this.redraw(cx);
  }
  cancelRun(cx) { this.write(cx, "cancel", async () => { await this.command(["cancel", this.open.shown]); this.due.run = this.due.runs = 0; }); }
  retryRun(cx) { this.write(cx, "retry", async () => { const { run } = await this.command(["retry", this.open.shown]); this.showRun(run); }); }
  goto(next, cx) {
    if (next.decision || next.you) this.owner.openDecision?.(next.decision, cx);
    else if (next.ticket) this.owner.openTicket?.(next.ticket, cx);
  }

  // ── Drawing ──
  render(t, cx) {
    this.reducedMotion = t.reducedMotion;
    const root = v_flex().id("workflows-page").relative().size_full().min_h(0).min_w(0).overflow_hidden()
      .bg(t.backdrop).text_color(t.text).font_family(t.type.ui).text_size(type.control)
      .on_size_change(({ width }, cx) => {
        const logical = Math.round(width / (settings().zoom || 1));
        if (this.width !== logical) { this.width = logical; cx.notify(); }
      });
    const width = this.width || 960;
    if (!this.directorFocus) return root;
    if (!this.status) root.child(this.error
      ? emptyState(t, "Workflows cannot be read", this.error, button(t, this, "flows-retry", "Try again", (_, cx) => this.again(cx)))
      : div().p(24).text_color(t.muted).child("Looking for n8n…"));
    else if (this.open && (this.ready || this.open.history)) root.child(this.viewer(t, width));
    else root.child(this.page(t, width));
    syncControls(this, cx);
    return root;
  }
  again(cx) { this.error = null; this.due = {}; cx.notify(); this.poll(cx); }
  strip(t, id, text, color, { actions = [], clear } = {}) {
    return h_flex().id(id).flex_none().gap(8).items_center().flex_wrap().px(12).py(6).rounded(radius.action).bg(color + "18")
      .child(div().flex_1().min_w(160).whitespace_normal().text_color(color === t.action ? t.text : color).child(text)).children(actions)
      .when(clear, el => el.child(iconButton(t, this, id + "-close", directorIcon(t, "close", t.secondary, 12), "Dismiss", (_, cx) => { clear(); cx.notify(); }).size(buttonSize.small)));
  }

  page(t, width) {
    const pad = width < 480 ? 8 : 16, inner = Math.min(width, PAGE) - pad * 2, { status } = this, ready = this.ready;
    const state = ready ? `n8n ${status.version || ""}`.trim() : null;
    const body = v_flex().w(inner).gap(16);
    if (this.examples) body.child(this.examplesPage(t, inner));
    else {
      body.child(h_flex().id("flows-header").items_center().justify_between().gap(12).flex_wrap().pt(24)
        .child(v_flex().min_w(0).gap(4)
          .child(h_flex().gap(8).items_center().child(div().text_size(type.title).font_bold().child("Workflows"))
            .when(ready && this.list?.length, el => el.child(countPill(t, this.list.length))))
          .child(div().text_color(t.secondary).whitespace_normal().child("Your lead writes them. n8n runs them. Look, adjust and run them here.")))
        .when(ready, el => el.child(h_flex().flex_none().max_w("100%").gap(8).items_center().flex_wrap()
          .child(button(t, this, "flows-n8n", state, this.saving ? null : (_, cx) => this.openIn(null, cx), "ghost", directorIcon(t, "external", t.secondary, 14))
            .text_color(t.secondary).font_normal().tooltip(`Open n8n${status.local ? " on this computer" : ""}: ${status.url || ""}`))
          .child(button(t, this, "flows-examples", "From an example", (_, cx) => this.showExamples(cx)))
          .child(button(t, this, "flows-upload", this.saving === "upload" ? "Uploading…" : "Upload a file", this.saving ? null : (_, cx) => this.pick(cx), "secondary", directorIcon(t, "upload", t.text, 14))
            .tooltip("A workflow exported from n8n or found online. You can also drop the file here.")))));
      if (this.failed) body.child(this.strip(t, "flows-failed", this.failed, t.danger, { clear: () => { this.failed = null; } }));
      if (this.error) body.child(this.strip(t, "flows-stale", `Showing the last list read. ${this.error}`, t.attention, { clear: () => { this.error = null; } }));
      if (this.notice) body.child(this.strip(t, "flows-notice", this.notice.text, t.working, { clear: () => { this.notice = null; },
        actions: this.notice.ticket && this.owner.openTicket ? [smallButton(t, this, "flows-notice-open", `Open ${this.notice.ticket}`, (_, cx) => this.owner.openTicket(this.notice.ticket, cx))] : [] }));
      if (!ready) body.child(this.setupPage(t, inner));
      else body.child(this.composer(t, inner)).child(this.table(t, inner));
    }
    return v_flex().id("flows-scroll").flex_1().min_w(0).min_h(0).track_scroll(this.scroll).overflow_y_scrollbar()
      .on_drop((e, cx) => { if (this.ready) this.upload(e.paths, cx); })
      .child(v_flex().flex_none().items_center().px(pad).pb(24).child(body));
  }

  setupPage(t, width) {
    const { status } = this, wide = width >= 720, text = (value, color = t.secondary) => div().whitespace_normal().text_color(color).child(value);
    const link = (id, label, url) => smallButton(t, this, id, label, (_, cx) => cx.open_url(url), "ghost").text_color(t.action).font_normal().px(0);
    const box = (id, title, children) => card(t).id(id).flex_none().bg(t.panel).p(20).gap(12).when(wide, el => el.w(Math.floor((width - 16) / 2)))
      .child(div().text_size(type.body).font_semibold().child(title)).children(children);
    if (this.working || status.state === "starting") return card(t).id("flows-starting").bg(t.panel).p(20).gap(8)
      .child(h_flex().gap(8).items_center().child(activitySignal(t, "doing")).child(div().text_size(type.body).font_semibold().child(status.progress || "Starting n8n…")))
      .child(text(this.working === "setup" || status.progress ? "The first start downloads n8n once, which can take a few minutes. You can leave this page." : "This takes a few seconds."));
    const problem = this.setupFailed || (status.state === "failed" && status.problem);
    if (status.state === "stopped" || (status.state === "failed" && status.connection)) return card(t).id("flows-stopped").bg(t.panel).p(20).gap(12)
      .child(div().text_size(type.body).font_semibold().child(status.state === "stopped" ? "n8n is stopped" : "n8n cannot be reached"))
      .child(text(problem || (status.state === "stopped" ? "Your workflows are kept. None of them runs until n8n starts again." : "Check that it runs, then try again."), problem ? t.danger : t.secondary))
      .child(h_flex().gap(8).flex_wrap()
        .child(!status.local ? button(t, this, "flows-check", "Try again", (_, cx) => this.again(cx), "primary") : button(t, this, "flows-start", "Start n8n", (_, cx) => this.setup("start", cx), "primary"))
        .child(button(t, this, "flows-connections", "Open Connections", (_, cx) => this.owner.openConnections?.(cx))));
    const noDocker = ["stopped", "missing"].includes(status.docker);
    const here = box("flows-local", "Start n8n on this computer", [
      text("Director downloads the official n8n, starts it for you only and connects to it. Your workflows and accounts stay on this computer."),
      ...(problem ? [text(problem, t.danger)] : []),
      ...(noDocker ? [text(status.docker === "missing" ? "It needs Docker, which is not installed here." : "It needs Docker, which is not running. Start it, then check again.", t.attention)] : [text("It runs in Docker.", t.muted)]),
      div().flex_1(),
      h_flex().gap(8).items_center().flex_wrap().child(button(t, this, "flows-setup", problem ? "Try again" : "Start n8n", noDocker ? null : (_, cx) => this.setup("setup", cx), "primary"))
        .when(status.docker === "missing", el => el.child(button(t, this, "flows-docker", "Get Docker", (_, cx) => cx.open_url(DOCKER)))).when(noDocker, el => el.child(button(t, this, "flows-docker-again", "Check again", (_, cx) => this.again(cx), "ghost"))),
    ]);
    const mine = box("flows-own", "Use an n8n I already have", [
      text("On n8n Cloud, on your server or on this computer. You need its address and an API key from its settings."),
      div().flex_1(),
      h_flex().child(button(t, this, "flows-connections", "Open Connections", (_, cx) => this.owner.openConnections?.(cx))),
    ]);
    return v_flex().gap(16)
      .child((wide ? h_flex().items_stretch() : v_flex()).gap(16).child(here).child(mine))
      .child(h_flex().gap(4).items_center().flex_wrap().text_size(12).text_color(t.muted)
        .child("n8n is made by n8n GmbH. It is free for your own and your company's internal use.").child(link("flows-license", "Read its license", LICENSE)));
  }

  composer(t, width) {
    const wide = width >= 640, busy = this.saving === "ask";
    return v_flex().gap(4)
      .child((wide ? h_flex().items_center() : v_flex()).id("flows-ask").gap(8).pl(12).pr(4).py(4).rounded(radius.card).border_1().border_color(this.askError ? t.danger : t.stroke).bg(t.panel)
        .child(div().flex_none().text_color(t.secondary).child("Create a workflow that"))
        .child(h_flex().h(32).flex_1().min_w(0).when(!wide, el => el.w_full().flex_none()).items_center().cursor_text()
          .child(Input.new(this.ask).size_full().text_size(type.control).text_color(this.ask.value() ? t.text : t.muted)))
        .child(button(t, this, "flows-ask-send", busy ? "Sending…" : "Ask the lead", this.saving ? null : (_, cx) => this.askLead(cx), "primary")))
      .when(this.askError, el => el.child(div().px(12).text_size(12).text_color(t.danger).child(this.askError)));
  }

  state(t, state, text) {
    const [icon, name] = STATES[state] || ["?", "Unknown"], color = t[RUN_COLOR[state]] || t.muted;
    return h_flex().flex_none().gap(6).items_center().text_color(color)
      .child(icon ? div().w(14).text_center().font_semibold().child(icon) : activitySignal(t, "doing")).child(div().truncate().child(text || name));
  }
  table(t, width) {
    if (!this.list) return div().text_color(t.muted).child("Reading your workflows…");
    const more = toggle(t, "flows-all", "Show workflows of other projects", this.all, value => { this.all = value; this.due.list = 0; });
    const commands = toggle(t, "flows-commands", "Let workflows run commands in this project", Boolean(this.status.bridge?.commands), (value, cx) => this.allowCommands(value, cx), Boolean(this.saving));
    if (!this.list.length) return v_flex().gap(16)
      .child(v_flex().rounded(radius.card).border_1().border_color(t.stroke).bg(t.panel).child(emptyState(t, "No workflow yet",
        "Tell the lead what you want above, or start from an example.", button(t, this, "flows-empty-examples", "See the examples", (_, cx) => this.showExamples(cx)))))
      .child(h_flex().gap(24).flex_wrap().text_color(t.secondary).child(more).child(commands));
    const wide = width >= 720;
    const rows = this.list.map((w, i) => {
      const id = "flow-row-" + w.id, last = w.last_run, live = w.live && last?.id === w.live ? last.status : w.live ? "running" : null;
      const el = h_flex().id(id).w_full().min_w(0).gap(12).items_center().px(12).py(8).when(i, el => el.border_t_1().border_color(t.divider));
      el.hover(s => s.bg(t.hover));
      const run = live ? this.state(t, live) : last ? h_flex().gap(6).items_center().child(this.state(t, last.status, when(last.started_at))) : div().text_color(t.muted).child("Never run");
      const own = control => div().flex_none().on_mouse_down("left", (_, cx) => cx.stop_propagation()).on_click((_, cx) => cx.stop_propagation()).child(control);
      const swap = own(toggle(t, id + "-on", w.active ? "On" : "Off", w.active, (value, cx) => this.toggleActive(w, value, cx), Boolean(this.saving))
        .accessibility_label(`${w.name} runs by itself`)).id(id + "-when").tooltip(byItself(w));
      const actions = h_flex().flex_none().gap(4).items_center()
        .child(own(smallButton(t, this, id + "-run", this.saving === "run " + w.id ? "Starting…" : "Run", this.saving ? null : (_, cx) => { cx.stop_propagation(); this.run(w.id, cx); }, "secondary", directorIcon(t, "play", t.text, 12))))
        .child(own(iconButton(t, this, id + "-n8n", directorIcon(t, "external", t.secondary, 14), "Open in n8n", (_, cx) => { cx.stop_propagation(); this.openIn(w.id, cx); }).size(buttonSize.small)));
      const name = v_flex().flex_1().min_w(0).gap(1).child(div().truncate().font_semibold().child(w.name))
        .child(div().truncate().text_size(12).text_color(t.muted).child([w.trigger, this.all && !w.mine && (w.project || "Another project")].filter(Boolean).join(" · ")));
      pressable(t, this, el, id, (_, cx) => { this.openFlow(w.id); this.redraw(cx); this.poll(cx); }, `${w.name}. ${w.trigger}. ${w.active ? "On" : "Off"}. ${last ? `Last run ${STATES[last.status]?.[1] || last.status}` : "Never run"}`, 0);
      return wide ? el.child(directorIcon(t, "workflow", t.muted, 16)).child(name).child(div().flex_none().w(140).child(run)).child(div().flex_none().w(76).child(swap)).child(actions)
        : el.child(v_flex().flex_1().min_w(0).gap(6).child(name).child(h_flex().gap(12).items_center().flex_wrap().child(swap).child(run).child(actions)));
    });
    return v_flex().gap(12).child(v_flex().rounded(radius.card).border_1().border_color(t.stroke).bg(t.panel).overflow_hidden().children(rows))
      .child(h_flex().gap(24).flex_wrap().text_color(t.secondary).child(more).child(commands));
  }

  examplesPage(t, width) {
    const { list, error } = this.examples, columns = width >= 780 ? 2 : 1, size = Math.floor((width - 16 * (columns - 1)) / columns);
    const cards = (list || []).map(item => card(t).id("flow-example-" + item.name).flex_none().w(size).bg(t.panel).gap(8)
      .child(div().text_size(type.body).font_semibold().whitespace_normal().child(item.title))
      .child(div().flex_1().whitespace_normal().text_color(t.secondary).child(item.description))
      .child(h_flex().gap(8).items_center().justify_between().flex_wrap().pt(4)
        .child(div().flex_1().min_w(0).whitespace_normal().text_size(12).text_color(t.muted).child(item.needs?.length ? `Needs: ${item.needs.join(". ")}` : "Works right away"))
        .child(button(t, this, "flow-example-use-" + item.name, "Use this", this.saving ? null : (_, cx) => this.write(cx, "example", async () => this.added(await this.command(["example", item.name, "--save"])))))));
    const rows = [];
    for (let i = 0; i < cards.length; i += columns) rows.push(h_flex().gap(16).items_stretch().children(cards.slice(i, i + columns)));
    return v_flex().gap(16).pt(16)
      .child(h_flex().child(button(t, this, "flow-examples-back", "Workflows", (_, cx) => { this.examples = null; cx.notify(); }, "ghost", directorIcon(t, "back", t.secondary, 14)).text_color(t.secondary)))
      .child(v_flex().gap(4).child(div().text_size(type.title).font_bold().child("Start from an example"))
        .child(div().whitespace_normal().text_color(t.secondary).child("It is added turned off. Look at it, change what you need, then run it.")))
      .when(this.failed, el => el.child(this.strip(t, "flows-failed", this.failed, t.danger, { clear: () => { this.failed = null; } })))
      .when(error, el => el.child(div().whitespace_normal().text_color(t.danger).child(error)))
      .when(!list && !error, el => el.child(div().text_color(t.muted).child("Loading the examples…")))
      .children(rows);
  }

  // ── Viewer ──
  viewer(t, width) {
    const o = this.open, narrow = width < NARROW, { history } = o, graph = history?.graph, row = this.list?.find(w => w.id === o.id);
    const root = v_flex().id("flow-viewer").size_full().min_h(0).on_key_down((e, cx) => {
      const { platform, control, shift } = e.modifiers, command = platform || control;
      if (e.key === "escape") { cx.stop_propagation(); return this.escape(cx); }
      const run = command && { s: () => this.save(cx), z: () => this.undo(cx, !shift), y: () => this.undo(cx, false) }[e.key];
      if (!run) return;
      cx.stop_propagation();
      run();
    });
    root.child(this.toolbar(t, width, row));
    const strips = this.viewerStrips(t);
    if (strips.length) root.child(v_flex().flex_none().gap(4).px(8).py(8).bg(t.panel).border_b_1().border_color(t.divider).children(strips));
    if (!graph) return root.child(o.error ? emptyState(t, "This workflow cannot be read", o.error, button(t, this, "flow-again", "Try again", (_, cx) => { o.error = null; this.due.flow = 0; cx.notify(); }))
      : div().p(24).text_color(t.muted).child("Reading the workflow…"));
    const panel = o.panel && v_flex().id("flow-panel").flex_none().min_h(0).min_w(0).bg(t.panel).when(narrow, el => el.size_full())
      .when(!narrow, el => el.w(Math.min(PANEL, Math.round(width * 0.45))).h_full().border_l_1().border_color(t.stroke))
      .child(o.panel === "step" && this.step ? this.stepPanel(t) : this.runsPanel(t));
    const drawing = !(panel && narrow) && div().relative().flex_1().min_w(0).h_full().child(this.canvas)
      .child(this.zoomBar(t)).when(o.shown, el => el.child(this.runStrip(t, width)));
    return root.child(h_flex().flex_1().min_h(0).min_w(0).items_stretch().when(drawing, el => el.child(drawing)).when(panel, el => el.child(panel)));
  }

  toolbar(t, width, row) {
    const o = this.open, { history } = o, dirty = history?.dirty, count = history?.ops.length || 0, small = width < 1000, tiny = width < NARROW, busy = Boolean(this.saving);
    const icon = (id, name, tip, click) => iconButton(t, this, id, directorIcon(t, name, t.secondary, 16), tip, click);
    const left = h_flex().flex_1().min_w(160).gap(4).items_center()
      .child(button(t, this, "flow-back", tiny ? "" : "Workflows", (_, cx) => this.leave(cx), "ghost", directorIcon(t, "back", t.secondary, 14)).text_color(t.secondary).font_normal().accessibility_label("Back to Workflows"))
      .when(!tiny, el => el.child(div().flex_none().text_color(t.muted).child("/")))
      .child(div().min_w(0).truncate().px(4).font_semibold().tooltip(history?.graph.name || row?.name || "").child(history?.graph.name || row?.name || "…"))
      .when(!small && row?.trigger, el => el.child(div().min_w(0).truncate().text_size(12).text_color(t.muted).child(row.trigger)));
    const right = h_flex().flex_none().max_w("100%").gap(4).items_center().flex_wrap();
    if (history) right
      .child(icon("flow-undo", "undo", "Undo (⌘Z)", history.past.length && !busy ? (_, cx) => this.undo(cx) : null))
      .child(icon("flow-redo", "redo", "Redo (⇧⌘Z)", history.future.length && !busy ? (_, cx) => this.undo(cx, false) : null))
      .child(button(t, this, "flow-save", this.saving === "save" ? "Saving…" : dirty ? tiny ? "Save" : `Save ${plural(count, "change")}` : "Saved", dirty && !busy && !o.conflict ? (_, cx) => this.save(cx) : null, dirty ? "primary" : "ghost")
        .tooltip(dirty ? `Send ${plural(count, "change")} to n8n (⌘S)` : "n8n has this version"))
      .child(div().w(1).h(16).mx(4).bg(t.stroke))
      .when(row, el => el.child(div().id("flow-active-when").px(4).tooltip(byItself(row)).child(toggle(t, "flow-active", row.active ? "On" : "Off", row.active, (value, cx) => this.toggleActive(row, value, cx), busy)
        .accessibility_label("Runs by itself"))))
      .child(button(t, this, "flow-runs", small ? "" : "Runs", (_, cx) => this.showRuns(cx), "ghost", directorIcon(t, "history", o.panel === "runs" ? t.action : t.secondary, 16)).tooltip("Past runs").accessibility_label("Runs")
        .when(o.panel === "runs", el => el.bg(t.selected)))
      .child(icon("flow-n8n", "external", dirty ? "Open in n8n. Save first: your changes are not there yet" : "Open in n8n", busy ? null : (_, cx) => this.openIn(o.id, cx)))
      .child(button(t, this, "flow-run", this.saving?.startsWith?.("run") ? "Starting…" : dirty && !tiny ? "Save and run" : "Run", busy || o.conflict || (o.run && liveRun(o.run)) ? null : (_, cx) => this.run(o.id, cx), dirty ? "secondary" : "primary",
        directorIcon(t, "play", dirty ? t.text : t.ink, 14)).tooltip(dirty ? "Save your changes, then run it" : "Run it now"));
    return h_flex().id("flow-toolbar").flex_none().w_full().min_h(44).px(8).py(6).gap(8).items_center().flex_wrap().bg(t.panel).border_b_1().border_color(t.stroke).child(left).child(right);
  }

  viewerStrips(t) {
    const o = this.open, out = [], busy = Boolean(this.saving);
    if (!this.ready) out.push(this.strip(t, "flow-offline", "n8n does not answer. You can look, but not save or run.", t.attention));
    if (o.conflict) out.push(this.strip(t, "flow-conflict", "Changed in n8n. Reload to see the new version: your changes are kept on top of it.", t.attention,
      { actions: [smallButton(t, this, "flow-reload", this.saving === "reload" ? "Reloading…" : "Reload", busy ? null : (_, cx) => this.reload(cx), "primary")] }));
    if (o.merged) {
      const { clash, lost, kept } = o.merged;
      out.push(this.strip(t, "flow-merged", [kept ? `${plural(kept, "change")} kept on top of the new version.` : "This is the new version.",
        clash.length && `Changed on both sides, yours is shown: ${clash.join(", ")}.`, lost.length && `Could not be kept: ${lost.join(", ")}.`, kept && "Save when it looks right."].filter(Boolean).join(" "),
      clash.length || lost.length ? t.attention : t.working, { clear: () => { o.merged = null; } }));
    }
    if (o.leaving) out.push(this.strip(t, "flow-leaving", `Save your ${plural(o.history.ops.length, "change")} before you leave?`, t.action, { actions: [
      smallButton(t, this, "flow-leave-save", "Save", busy || o.conflict ? null : (_, cx) => this.save(cx, () => this.closeFlow()), "primary"),
      smallButton(t, this, "flow-leave-discard", "Discard", busy ? null : (_, cx) => this.discard(cx), "danger"),
      smallButton(t, this, "flow-leave-stay", "Stay", (_, cx) => { o.leaving = false; cx.notify(); }, "ghost")] }));
    // Only the person decides whether a workflow may run commands here.
    const bridge = this.status?.bridge, asks = o.history?.graph.nodes.filter(n => n.group === "agent" && !n.disabled) || [];
    if (asks.length && bridge?.problem) out.push(this.strip(t, "flow-bridge", bridge.problem, t.attention));
    else if (bridge?.commands === false && asks.some(n => n.label === COMMAND)) out.push(this.strip(t, "flow-commands", "This workflow runs commands in your project folder. They are off for this project.", t.attention,
      { actions: [smallButton(t, this, "flow-commands-on", "Allow commands", this.saving ? null : (_, cx) => this.allowCommands(true, cx), "primary")] }));
    if (o.needs) out.push(this.strip(t, "flow-needs", o.needs, t.attention, { clear: () => { o.needs = null; }, actions: [smallButton(t, this, "flow-needs-open", "Open in n8n", (_, cx) => this.openIn(o.id, cx))] }));
    if (this.failed) out.push(this.strip(t, "flow-failed", this.failed, t.danger, { clear: () => { this.failed = null; } }));
    return out;
  }

  zoomBar(t) {
    const o = this.open, view = this.canvasView, tool = (id, name, tip, run) => iconButton(t, this, id, directorIcon(t, name, t.secondary, 14), tip, (_, cx) => { run(cx); this.redraw(cx); }).size(buttonSize.small);
    return h_flex().id("flow-zoom").absolute().left(12).bottom(12).gap(2).p(2).items_center().rounded(radius.action).bg(t.panel).border_1().border_color(t.stroke)
      .child(tool("flow-zoom-out", "minus", "Zoom out (−)", cx => view.zoom(0.8, null, cx)))
      .child(tool("flow-zoom-in", "plus", "Zoom in (+)", cx => view.zoom(1.25, null, cx)))
      .child(tool("flow-zoom-fit", "fit", "Show everything (1)", () => { if (o.width) view.fit(); }));
  }

  // What the run on screen is doing, and who has the next move.
  runStrip(t, width) {
    const o = this.open, { run } = o, live = liveRun(run), steps = ranSteps(run), at = steps.find(n => n.state === "waiting") || steps.find(n => n.state === "running"), step = at && nodeById(this.graph, at.id), next = waitingFor(at?.waiting);
    const failed = run?.status === "error" && steps.find(n => n.state === "error"), wrong = failed && nodeById(this.graph, failed.id);
    const text = !run ? "Reading the run…" : next ? "" : live && step ? step.name : wrong ? `at ${wrong.name}` : run.error || "";
    const el = h_flex().id("flow-run-strip").absolute().top(12).left(12).max_w(width < NARROW ? "92%" : "80%").min_h(36).pl(12).pr(4).py(3).gap(8).items_center().flex_wrap().rounded(radius.action)
      .bg(t.panel).border_1().border_color(next?.you ? t.action : t.stroke).shadow_md();
    if (run) el.child(this.state(t, run.status, next?.text).max_w(420).min_w(0)).child(data(t, took(elapsed(run)), 12).flex_none().min_w(44).text_color(t.muted));
    if (text) el.child(div().min_w(0).max_w(420).truncate().text_color(run ? t.text : t.muted).tooltip(text).child(text));
    if (next?.action) el.child(smallButton(t, this, "flow-run-next", next.action, (_, cx) => this.goto(next, cx), next.you ? "primary" : "secondary"));
    if (wrong) el.child(smallButton(t, this, "flow-run-error", "See the error", (_, cx) => this.select({ node: failed.id }, cx)));
    if (live) el.child(smallButton(t, this, "flow-run-cancel", this.saving === "cancel" ? "Canceling…" : "Cancel", this.saving ? null : (_, cx) => this.cancelRun(cx), "ghost"));
    else if (run) el.child(smallButton(t, this, "flow-run-retry", "Retry", this.saving ? null : (_, cx) => this.retryRun(cx), "ghost", directorIcon(t, "retry", t.secondary, 12)));
    return el.child(iconButton(t, this, "flow-run-hide", directorIcon(t, "close", t.muted, 12), "Hide this run", (_, cx) => { Object.assign(o, { shown: null, run: null, pinned: true }); this.redraw(cx); }).size(buttonSize.small));
  }

  panelHead(t, title, icon, tail) {
    return h_flex().flex_none().h(44).px(12).gap(8).items_center().border_b_1().border_color(t.divider).when(icon, el => el.child(icon))
      .child(div().flex_1().min_w(0).truncate().font_semibold().child(title)).children(tail || [])
      .child(iconButton(t, this, "flow-panel-close", directorIcon(t, "close", t.secondary, 12), "Close (Esc)", (_, cx) => { if (this.open.panel === "step") this.open.sel = null; this.closePanel(); this.redraw(cx); }));
  }
  runsPanel(t) {
    const o = this.open, body = v_flex().id("flow-runs").flex_1().min_h(0).track_scroll(this.panelScroll).overflow_y_scrollbar().p(8).gap(2);
    if (!o.runs) body.child(div().p(8).text_color(t.muted).child("Reading the runs…"));
    else if (!o.runs.length) body.child(emptyState(t, "No run yet", "Press Run to try it now."));
    for (const run of o.runs || []) {
      const id = "flow-run-" + run.id, on = o.shown === run.id, el = h_flex().id(id).flex_none().w_full().px(8).py(6).gap(8).items_center().rounded(radius.action).when(on, el => el.bg(t.selected));
      hover(t, el, this, id);
      body.child(pressable(t, this, el, id, (_, cx) => {
        o.pinned = true;
        this.showRun(run.id);
        if (this.width < NARROW) this.closePanel(); // the drawing shows it
        this.redraw(cx);
      }, `Run ${run.id}, ${STATES[run.status]?.[1] || run.status}, ${when(run.started_at)}`)
        .child(v_flex().flex_1().min_w(0).child(this.state(t, run.status))
          .child(div().pl(20).truncate().text_size(12).text_color(t.muted).child([when(run.started_at), run.retry_of ? "retried" : ["trigger", "webhook"].includes(run.mode) ? "by its trigger" : "started by hand"].filter(Boolean).join(" · "))))
        .child(data(t, took(elapsed(run)), 12).flex_none().text_color(t.muted)));
    }
    return v_flex().size_full().min_h(0).child(this.panelHead(t, "Runs", directorIcon(t, "history", t.secondary))).child(body);
  }

  box(t, id, state, { height = 32, wrong, area } = {}) {
    return div().id(id).h(height).w_full().px(8).py(area ? 4 : 0).flex_none().flex().items_center().rounded(radius.action).border_1()
      .border_color(wrong ? t.danger : t.input).bg(t.tile).cursor_text().child((area ? Textarea : Input).new(state).size_full().text_size(type.control).text_color(t.text));
  }
  // A menu under a button: the arrow keys move between its items.
  chooser(t, id, trigger, items, name) {
    const open = this.menu === id, ids = items.map((_, i) => `${id}-${i}`);
    const el = pressable(t, this, trigger.id(id), id, (_, cx) => {
      this.menu = open ? null : id;
      cx.notify();
      if (!open) cx.timer.after(60, () => { if (this.menu === id) this.directorFocus?.get(ids[Math.max(0, items.findIndex(item => item.on))])?.focus(); });
    }, name);
    const popup = Popup.new(id + "-popup", el).anchor("top_left");
    if (!open) return popup;
    const dismiss = cx => { this.menu = null; cx.notify(); };
    return popup.content(v_flex().id(id + "-menu").min_w(200).max_w(320).p(4).rounded(radius.card).shadow_md().bg(t.panel).border_1().border_color(t.stroke).font_family(t.type.ui).text_size(type.control).text_color(t.text)
      .on_mouse_down_out((_, cx) => dismiss(cx))
      .on_key_down((e, cx) => {
        const step = { down: 1, up: -1 }[e.key];
        if (!step && e.key !== "escape") return;
        cx.stop_propagation();
        if (!step) { dismiss(cx); this.directorFocus.get(id)?.focus(); return; }
        const at = ids.findIndex(key => this.directorFocus.get(key)?.is_focused?.());
        this.directorFocus.get(ids[(at + step + ids.length) % ids.length])?.focus();
      })
      .child(menuList(id + "-list", items.length, 28).children(items.map((item, i) => button(t, this, ids[i], item.label, (_, cx) => { dismiss(cx); item.run(cx); }, "ghost")
        .w_full().justify_start().font_normal().when(item.on, el => el.text_color(t.action))))));
  }

  stepPanel(t) {
    const o = this.open, { step } = this, graph = o.history.graph, node = nodeById(graph, step.id), busy = Boolean(this.saving), ran = o.shown && ranSteps(o.run).find(n => n.id === step.id);
    if (!node) return div();
    const section = (title, children) => v_flex().flex_none().gap(8).child(div().text_size(12).font_semibold().text_color(t.secondary).child(title)).children(children);
    const quiet = text => div().whitespace_normal().text_size(12).text_color(t.muted).child(text), wrong = text => div().whitespace_normal().text_size(12).text_color(t.danger).child(text);
    const body = v_flex().id("flow-step").flex_1().min_h(0).track_scroll(this.panelScroll).overflow_y_scrollbar().px(12).py(12).gap(20);
    if (node.problem) body.child(this.strip(t, "flow-step-problem", node.problem, t.attention));
    if (ran) body.child(this.ranSection(t, ran, section));
    body.child(section("Name", [this.box(t, "flow-step-name", step.input.name, { wrong: step.wrong.name }), ...(step.wrong.name ? [wrong(step.wrong.name)] : [])]));

    const fields = (node.fields || []).map(field => {
      const id = "flow-field-" + field.path, label = div().text_size(12).text_color(t.secondary).child(field.label), set = (value, cx) => this.edit([{ op: "set", node: node.id, path: field.path, value }], null, cx);
      if (field.kind === "toggle") return toggle(t, id, field.label, Boolean(field.value), (value, cx) => set(value, cx), busy);
      const line = v_flex().flex_none().gap(4).child(label);
      if (field.kind === "select") {
        const options = optionList(field), now = options.find(item => item.value === field.value);
        if (options.length <= 4 && options.every(item => item.label.length < 16)) return line.child(h_flex().flex_wrap().gap(4).children(options.map((item, i) =>
          pressable(t, this, chip(t, item.label, item === now).id(`${id}-${i}`).font_normal().hover(s => s.bg(t.hover)), `${id}-${i}`, (_, cx) => set(item.value, cx), `${field.label}: ${item.label}${item === now ? ", selected" : ""}`))));
        return line.child(this.chooser(t, id, h_flex().h(32).w_full().px(8).items_center().justify_between().rounded(radius.action).border_1().border_color(t.input).bg(t.tile)
          .child(div().min_w(0).truncate().child(now?.label ?? shown(field.value))).child(div().text_color(t.muted).child("▾")),
        options.map(item => ({ label: item.label, on: item === now, run: cx => set(item.value, cx) })), `${field.label}: ${now?.label ?? shown(field.value)}`));
      }
      const state = step.input["field " + field.path], long = step.long?.[field.path];
      if (!state) return line.child(div().truncate().child(shown(field.value)));
      return line.child(this.box(t, id, state, { wrong: step.wrong[field.path], area: long, height: long ? Math.min(236, 28 + 18 * Math.max(3, shown(field.value).split("\n").length + 1)) : 32 }))
        .when(step.wrong[field.path], el => el.child(wrong(step.wrong[field.path])));
    });
    body.child(section("Settings", fields.length ? fields : [quiet("Nothing to change here. Open it in n8n for the rest.")]));
    if (node.credentials?.length) body.child(section("Account", [h_flex().gap(8).items_center().child(directorIcon(t, "shield", t.muted, 14)).child(div().min_w(0).truncate().child(node.credentials.join(", ")))]));
    body.child(this.linksSection(t, graph, node, section, quiet));
    body.child(h_flex().flex_none().pt(12).gap(8).items_center().justify_between().border_t_1().border_color(t.divider)
      .child(toggle(t, "flow-step-on", node.disabled ? "Off: this step is skipped" : "On", !node.disabled, (value, cx) => this.edit([{ op: "disable", node: node.id, value: !value }], null, cx), busy))
      .child(smallButton(t, this, "flow-step-delete", "Delete", busy ? null : (_, cx) => this.remove(cx), "danger").tooltip("Delete this step (⌫). Undo brings it back.")));
    return v_flex().size_full().min_h(0).child(this.panelHead(t, node.label || node.name, directorIcon(t, nodeIcon(node), nodeTint(t, node), 18))).child(body);
  }
  linksSection(t, graph, node, section, quiet) {
    const known = ports(graph), { outputs } = known.get(node.id), busy = Boolean(this.saving), name = id => nodeById(graph, id)?.name || id;
    const targets = graph.nodes.filter(n => n.id !== node.id && known.get(n.id).inputs);
    const row = (key, edge, text) => h_flex().h(28).gap(8).items_center().child(div().flex_1().min_w(0).truncate().child(text))
      .when(isMain(edge), el => el.child(iconButton(t, this, key, directorIcon(t, "close", t.muted, 12), `Disconnect ${text}`, busy ? null : (_, cx) => this.edit([{ op: "disconnect", from: edge.from, out: edge.out || 0, to: edge.to, in: edge.in || 0 }], null, cx)).size(buttonSize.small)));
    const from = graph.edges.filter(e => e.to === node.id), lines = [];
    from.forEach((e, i) => lines.push(row("flow-in-" + i, e, `From ${name(e.from)}${e.label && isMain(e) ? ` · ${e.label}` : ""}`)));
    outputs.forEach((label, out) => {
      const next = graph.edges.filter(e => e.from === node.id && isMain(e) && (e.out || 0) === out), free = targets.filter(n => !next.some(e => e.to === n.id));
      next.forEach((e, i) => lines.push(row(`flow-out-${out}-${i}`, e, `${label ? `${label} → ` : "To "}${name(e.to)}`)));
      if (free.length && !busy) lines.push(h_flex().child(this.chooser(t, "flow-link-" + out, h_flex().h(buttonSize.small).px(5).gap(4).items_center().rounded(radius.action).text_size(12).text_color(t.secondary).hover(s => s.bg(t.hover))
        .child(directorIcon(t, "plus", t.muted, 12)).child(label ? `Connect “${label}” to…` : "Connect to…"),
      free.map(n => ({ label: n.name, run: cx => this.edit([{ op: "connect", from: node.id, out, to: n.id, in: 0 }], null, cx) })), `Connect ${label || "this step"} to another step`)));
    });
    for (const e of graph.edges) if (e.from === node.id && !isMain(e)) lines.push(quiet(`Used by ${name(e.to)}. Change this in n8n.`));
    return section("Links", lines.length ? lines : [quiet("No link.")]);
  }
  ranSection(t, ran, section) {
    const next = waitingFor(ran.waiting), text = ran.error || ran.output, items = (ran.items || []).reduce((a, b) => a + b, 0);
    return section("This run", [
      h_flex().gap(8).items_center().child(this.state(t, ran.state)).child(data(t, took(ran.duration), 12).text_color(t.muted))
        .when(items > 1 || ran.times > 1, el => el.child(div().text_size(12).text_color(t.muted).child([items > 1 && plural(items, "item"), ran.times > 1 && `ran ${ran.times} times`].filter(Boolean).join(" · ")))),
      ...(next ? [div().whitespace_normal().child(next.text), ...(next.action ? [h_flex().child(smallButton(t, this, "flow-step-next", next.action, (_, cx) => this.goto(next, cx), next.you ? "primary" : "secondary"))] : [])] : []),
      ...(text ? [v_flex().id("flow-step-output").max_h(260).min_h(0).overflow_y_scroll().p(8).rounded(radius.action).border_1().border_color(ran.error ? t.danger + "60" : t.stroke).bg(t.backdrop)
        .font_family(t.type.data).text_size(11.5).line_height("17px").text_color(ran.error ? t.danger : t.secondary)
        .children(String(text).split("\n").slice(0, 400).map(line => div().flex_none().whitespace_normal().child(line || " "))),
      h_flex().gap(8).items_center().child(smallButton(t, this, "flow-step-copy", "Copy", (_, cx) => cx.write_to_clipboard(String(text)), "ghost"))
        .when(ran.truncated, el => el.child(div().text_size(12).text_color(t.muted).child("Only the start. The rest is in n8n.")))] : []),
    ]);
  }
}
