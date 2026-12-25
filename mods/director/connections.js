/*
 * Settings → Connections: the outside tools Director can use, in every project. See CONTRACT.md, "Connections".
 * director-connect stores, checks and calls them. This file runs it and draws what it says. A change applies at once,
 * without Save. A secret only passes through here: typed, written to a private file for the command, then forgotten.
 */
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, ScrollHandle } from "gpui-base";
import { appHome, exec, settings, writeTextFile } from "herdr";
import { ago } from "./terms.js";
import { radius, type } from "./director.js";
import { splitCommand } from "./agents.js";
import { activitySignal, button, chip, data, directorIcon, iconButton, initControls, pressable, releaseControls, smallButton, syncControls, toggle } from "./components.js";

const CHECK_MS = 120000; // an MCP server can download itself at its first start
const COLUMN = 760, NARROW = 560;
const ICONS = ["n8n", "postgres", "mcp", "linear", "http"], CHANGED = 4; // the exit code of a change made elsewhere
const message = e => String(e?.message ?? e).slice(0, 300);
const when = iso => ago(Date.parse(iso))?.replace(/^now$/, "just now");
const rows = list => (Array.isArray(list) ? list : []).filter(item => item && typeof item === "object");
const plain = text => String(text || "").replace(/\.$/, "");
const icon = (t, name, color = t.text, size = 20) => directorIcon(t, ICONS.includes(name) ? name : "http", color, size);
const isSecret = field => ["secret", "env"].includes(field.kind);
const variable = name => name.startsWith("env.") ? name.slice(4) : null;
// A saved command back to one line that splitCommand reads the same way.
const joinCommand = words => (Array.isArray(words) ? words : []).map(word =>
  /^[^\s'"\\]+$/.test(word) ? word : `"${word.replace(/["\\]/g, "\\$&")}"`).join(" ");

export async function connectCommand(args, timeout = 20000, run = exec) {
  const r = await run("env", [`HERDR_APP_HOME=${appHome()}`, "python3", `${appHome()}/mods/director/bin/director-connect`,
    ...args, "--json"], { timeout });
  if (r?.code === 0) return r.stdout;
  const error = new Error((r?.stderr || "").trim().split("\n").at(-1).replace(/^director-connect(?: \w+)?: (?:error: )?/, "")
    || `director-connect stopped with code ${r?.code}.`);
  error.code = r?.code;
  throw error;
}

// An empty private file, and no other one left behind by a window that closed at the wrong moment.
const PRIVATE_FILE = String.raw`
import os, stat, sys, tempfile, time
folder = sys.argv[1]
os.makedirs(folder, mode=0o700, exist_ok=True)
info = os.lstat(folder)
if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid():
    sys.exit("Unsafe draft directory")
os.chmod(folder, 0o700)
for name in os.listdir(folder):
    path = os.path.join(folder, name)
    if name.startswith("connection.") and time.time() - os.lstat(path).st_mtime > 600:
        os.unlink(path)
fd, path = tempfile.mkstemp(prefix="connection.", dir=folder)
os.close(fd)
sys.stdout.write(path)
`;

// One connection's state in words. The color only repeats them.
export function connectionState(entry, checking = false, problem = "", provider = null) {
  if (checking) return { tone: "secondary", text: "Checking…", busy: true };
  if (problem) return { tone: "danger", text: problem };
  if (!entry.enabled) return { tone: "muted", text: "Off · nothing can use it" };
  const label = name => variable(name) || provider?.fields?.find(field => field.key === name)?.label || name;
  const needs = (entry.missing || []).map(label);
  if (needs.length) return { tone: "attention", text: `Needs ${needs.join(", ")}` };
  const at = when(entry.checked_at), checked = at && `checked ${at}`;
  if (entry.state === "ok") return { tone: "working", text: ["Works", entry.detail, checked].filter(Boolean).join(" · ") };
  if (entry.state === "failed") return { tone: "danger", text: [plain(entry.error) || "Does not work", checked].filter(Boolean).join(" · ") };
  return { tone: "muted", text: "Not checked" };
}

export class ConnectionsPart {
  // owner: the Settings view. shown: this page is on screen. view: "list", "add" (the providers) or "form".
  constructor(owner) {
    Object.assign(this, { owner, shown: false, view: "list", list: null, providers: [], found: null, failed: null, form: null,
      checking: new Set(), switching: new Set(), copying: null, problems: new Map() });
  }

  init(cx) {
    this.scroll = ScrollHandle.new();
    initControls(this, cx, [], true);
  }
  // A page starts at its top, not where the last one was scrolled to.
  show(view) {
    this.view = view;
    this.scroll?.scroll_to_item(0);
  }
  close() {
    this.closed = true;
    this.closeForm();
    if (!this.directorFocus) return;
    releaseControls(this);
    this.scroll.release();
    this.directorFocus = this.scroll = null;
  }

  // ── Reading ──
  async read() {
    const turn = this.turn = (this.turn || 0) + 1;
    try {
      const answer = JSON.parse(await connectCommand(["list"]));
      if (turn !== this.turn) return;
      this.list = rows(answer.connections);
      this.revision = answer.revision;
      this.failed = null;
    } catch (e) { if (turn === this.turn) this.failed = message(e); }
  }
  async readFound() {
    try { this.found = { rows: rows(JSON.parse(await connectCommand(["found", "--root", this.owner.folder()])).servers) }; }
    catch (e) { this.found = { rows: this.found?.rows || [], error: message(e) }; }
  }
  open(cx) {
    this.shown = true;
    cx.notify();
    const load = async (cx, work) => { await work; cx.notify(); };
    cx.spawn(cx => load(cx, this.read()));
    cx.spawn(cx => load(cx, this.readFound()));
    if (!this.providers.length) cx.spawn(cx => load(cx, connectCommand(["providers"]).then(
      out => { this.providers = rows(JSON.parse(out)); }, e => { this.failed = message(e); })));
  }
  entry(id) { return this.list?.find(row => row.id === id); }
  provider(key) { return this.providers.find(row => row.provider === key); }

  // ── Changing ──
  // Each check is its own process: the page stays usable and several run at once.
  check(cx, id) {
    if (this.checking.has(id)) return;
    this.checking.add(id);
    this.problems.delete(id);
    cx.notify();
    cx.spawn(async cx => {
      let problem = null;
      try { await connectCommand(["check", id], CHECK_MS); } catch (e) { problem = message(e); }
      await this.read();
      this.checking.delete(id);
      // A refused password is the connection's own state. Only a check that could not run is said here.
      if (problem && this.entry(id)?.state !== "failed") this.problems.set(id, problem);
      cx.notify();
    });
  }
  get checkable() { return (this.list || []).filter(row => row.enabled && !row.missing?.length); }
  checkAll(cx) { for (const { id } of this.checkable) this.check(cx, id); }
  flip(cx, entry, on) {
    if (this.switching.has(entry.id)) return;
    this.switching.add(entry.id);
    this.problems.delete(entry.id);
    entry.enabled = on; // the switch moves now, the next read tells what was saved
    cx.notify();
    cx.spawn(async cx => {
      let problem = null;
      try { await connectCommand([on ? "on" : "off", entry.id]); } catch (e) { problem = message(e); }
      await this.read();
      this.switching.delete(entry.id);
      if (problem) this.problems.set(entry.id, problem);
      cx.notify();
    });
  }
  // Copies the settings, never starts the server: that waits for Check.
  copy(cx, id) {
    if (this.copying) return;
    this.copying = id;
    this.copyError = null;
    cx.notify();
    cx.spawn(async cx => {
      try { await connectCommand(["add", "--from-found", id, "--root", this.owner.folder()]); }
      catch (e) { this.copyError = { id, text: message(e) }; }
      await Promise.all([this.read(), this.readFound()]);
      this.copying = null;
      cx.notify();
    });
  }

  // ── Form: only what `providers` describes ──
  startForm(provider, entry, cx) {
    this.closeForm();
    const form = this.form = { provider, before: entry, revision: this.revision, id: entry?.id ?? null, enabled: entry?.enabled ?? true, input: {}, value: {}, env: [], forget: new Set(),
      saved: new Set(entry?.secrets || []), error: null, saving: false, removing: false };
    const changed = (_e, cx) => { form.error = null; cx.notify(); };
    const input = (key, placeholder, value, secret) => {
      const state = form.input[key] = InputState.new({ placeholder: String(placeholder || ""), value: String(value ?? "") });
      if (secret) state.set_masked(true);
      state.on("change", changed);
      state.on("submit", (_e, cx) => this.submit(cx));
      return state;
    };
    form.makeInput = input;
    const taken = new Set((this.list || []).map(row => row.name));
    let name = entry?.name ?? provider.label;
    for (let n = 2; !entry && taken.has(name); n++) name = `${provider.label} ${n}`;
    input("name", "How you and your lead call it", name);
    for (const field of rows(provider.fields)) {
      const saved = entry?.config?.[field.key] ?? field.default;
      if (field.kind === "toggle") form.value[field.key] = saved === true;
      else if (field.kind === "select") form.value[field.key] = saved ?? field.options?.[0]?.value;
      else if (field.kind === "secret") input(field.key, this.savedHint(field.key), "", true);
      else if (field.kind === "env") {
        const names = [...(entry?.secrets || []), ...(entry?.missing || [])].map(variable).filter(Boolean);
        for (const name of new Set(names)) this.addVariable(name);
      } else input(field.key, field.placeholder, field.kind === "argv" ? joinCommand(saved) : saved);
    }
    form.start = JSON.stringify(this.typed());
    this.show("form");
    form.input.name.focus();
    cx.notify();
  }
  savedHint(key) { return this.form.saved.has(key) ? "Saved" : ""; }
  // name: a variable the connection already has or still needs. Without one, the user types it.
  addVariable(name = null) {
    const { form } = this, n = form.count = (form.count || 0) + 1;
    if (!name) form.makeInput(`env-name-${n}`, "NAME", "");
    form.makeInput(`env-value-${n}`, name ? this.savedHint("env." + name) || "Missing" : "Value", "", true);
    form.env.push({ n, name });
  }
  dropVariable(row) {
    const { form } = this;
    if (row.name && form.saved.has("env." + row.name)) form.forget.add("env." + row.name);
    form.env = form.env.filter(other => other !== row);
    for (const key of [`env-name-${row.n}`, `env-value-${row.n}`]) { form.input[key]?.release(); delete form.input[key]; }
  }
  closeForm() {
    for (const state of Object.values(this.form?.input || {})) { state.set_value(""); state.blur(); state.release(); }
    this.form = null;
  }
  leave(cx) {
    if (this.form?.saving) return;
    this.closeForm();
    this.show("list");
    cx.notify();
  }
  // Escape never drops typed text.
  escape(cx) {
    if (this.form && !this.form.saving && JSON.stringify(this.typed()) !== this.form.start) {
      this.form.error = { text: "Save or cancel your changes first." };
      cx.notify();
    } else this.leave(cx);
  }
  // Only in memory, to know whether something was typed.
  typed() {
    const { input, value, forget, env } = this.form;
    return [Object.entries(input).map(([key, state]) => [key, state.value()]), value, [...forget], env.length];
  }
  // The fields that go with the choices made so far.
  fields() {
    const { provider, value } = this.form;
    return rows(provider.fields).filter(field => Object.entries(field.when || {}).every(([key, wanted]) => value[key] === wanted));
  }
  // What the command needs, or the first field that is wrong. Its own rules stay in director-connect.
  answers() {
    const { form } = this, config = {}, secrets = {}, wrong = (field, text) => ({ error: { field, text } });
    const name = form.input.name.value().trim();
    if (!name) return wrong("name", "Give this connection a name.");
    for (const field of this.fields()) {
      const { key, label, kind } = field;
      if (kind === "toggle" || kind === "select") { config[key] = form.value[key]; continue; }
      if (kind === "env") {
        const env = {};
        for (const name of form.forget) if (variable(name)) env[variable(name)] = null;
        for (const row of form.env) {
          const name = row.name || form.input[`env-name-${row.n}`].value().trim(), value = form.input[`env-value-${row.n}`].value();
          if (!row.name && !name && !value) continue;
          if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return wrong(key, "Give each variable a name, such as API_KEY.");
          if (value) env[name] = value;
          else if (!row.name) return wrong(key, `${name} has no value.`);
        }
        if (Object.keys(env).length) secrets[key] = env;
        continue;
      }
      const text = form.input[key].value().trim();
      if (kind === "secret") {
        if (text) secrets[key] = text;
        else if (form.forget.has(key)) secrets[key] = null;
        else if (field.required && !form.saved.has(key)) return wrong(key, `${label} is missing.`);
      } else if (!text) {
        if (field.required) return wrong(key, `${label} is missing.`);
        config[key] = null; // clears a saved value
      } else if (kind === "number") {
        if (!/^\d+$/.test(text)) return wrong(key, `${label} must be a number.`);
        config[key] = Number(text);
      } else if (kind === "argv") {
        const words = splitCommand(text);
        if (!words) return wrong(key, `${label}: a quote is not closed.`);
        config[key] = words;
      } else config[key] = text;
    }
    return { name, config, secrets };
  }
  // The command deletes the file as soon as it has read it. If Settings closed meanwhile, nothing starts and the file is emptied.
  async save(args, secrets) {
    if (!Object.keys(secrets).length) return connectCommand(args);
    const made = await exec("python3", ["-I", "-c", PRIVATE_FILE, `${appHome()}/data/director/drafts`], { timeout: 10000 });
    if (made?.code !== 0 || !made.stdout) throw new Error("The secrets could not be passed on: no private file.");
    const file = made.stdout, text = JSON.stringify(secrets);
    try {
      await writeTextFile(file, text, "");
      if (this.closed) { await writeTextFile(file, "", text); return null; }
      return await connectCommand([...args, "--secrets-file", file]);
    } finally { await exec("rm", ["-f", file]); }
  }
  submit(cx) {
    const { form } = this;
    if (!form || form.saving) return;
    const { name, config, secrets, error } = this.answers();
    if (error) { form.error = error; cx.notify(); return; }
    form.saving = true;
    form.error = null;
    cx.notify();
    cx.spawn(async cx => {
      let id = form.id;
      // With "=", a value that starts with a dash stays a value.
      const send = () => this.save([...(id ? ["set", id, `--if-revision=${form.revision}`] : ["add", form.provider.provider]),
        `--name=${name}`, `--config=${JSON.stringify(config)}`], secrets);
      try {
        const answer = await send().catch(async e => {
          if (!id || e.code !== CHANGED) throw e;
          // Someone changed the list. Only a change to this very connection needs the user.
          await this.read();
          const now = this.entry(id), same = row => JSON.stringify([row?.name, row?.config, row?.secrets]);
          if (!now) throw new Error("This connection was removed meanwhile.");
          const kept = same(now) === same(form.before);
          Object.assign(form, { revision: this.revision, before: now });
          if (!kept) throw new Error("Someone changed this connection meanwhile. Save again to replace it with yours.");
          return send();
        });
        if (this.closed) return;
        id ??= JSON.parse(answer).id;
      } catch (e) {
        const text = message(e), field = this.fields().find(field => text.startsWith(field.label));
        Object.assign(form, { saving: false, error: { field: field?.key, text } });
        cx.notify();
        return;
      }
      await this.read(); // the list never shows without it
      if (this.closed) return;
      this.closeForm();
      this.show("list");
      this.problems.delete(id);
      cx.notify();
      if (this.checkable.some(row => row.id === id)) this.check(cx, id);
    });
  }
  remove(cx) {
    const { form } = this;
    if (form.saving) return;
    form.saving = true;
    cx.notify();
    cx.spawn(async cx => {
      try { await connectCommand(["rm", form.id]); }
      catch (e) {
        Object.assign(form, { saving: false, removing: false, error: { text: message(e) } });
        cx.notify();
        return;
      }
      await Promise.all([this.read(), this.readFound()]);
      if (this.closed) return;
      this.closeForm();
      this.show("list");
      cx.notify();
    });
  }

  // ── Drawing. Quiet rows: a name and a line of help on the left, the control on the right, a thin rule between. ──
  note(t, text, color = t.muted) { return div().min_w(0).whitespace_normal().text_size(12).text_color(color).child(text); }
  section(t, title, hint, children, action) {
    return v_flex().w_full().min_w(0)
      .child(h_flex().w_full().gap(12).items_end().pb(8).border_b_1().border_color(t.divider)
        .child(v_flex().flex_1().min_w(0).gap(4).child(div().text_size(type.body).font_semibold().child(title)).when(hint, el => el.child(this.note(t, hint))))
        .when(action, el => el.child(action)))
      .children(children);
  }
  row(t, last) { return h_flex().w_full().min_w(0).gap(12).py(12).items_center().when(!last, el => el.border_b_1().border_color(t.divider)); }

  render(t, cx) {
    const width = (this.owner.sw || 720) / (settings().zoom || 1), narrow = width < NARROW, pad = narrow ? 16 : 32;
    const page = this.view === "form" ? this.editor(t, narrow) : this.view === "add" ? this.choose(t) : this.main(t, narrow);
    const root = v_flex().id("connections-page").flex_1().min_h(0).min_w(0)
      .on_key_down((e, cx) => {
        if (e.key !== "escape" || this.view === "list") return;
        cx.stop_propagation();
        this.escape(cx);
      })
      .child(v_flex().id("connections-scroll").flex_1().min_h(0).track_scroll(this.scroll).overflow_y_scrollbar()
        .items_center().px(pad).py(narrow ? 20 : 32).gap(narrow ? 24 : 32).children(page.map(part => part.w_full().max_w(COLUMN).flex_none())));
    syncControls(this, cx);
    return root;
  }
  title(t, text, hint, actions = []) {
    return h_flex().w_full().gap(12).items_start().flex_wrap()
      .child(v_flex().flex_1().min_w(220).gap(4).child(div().text_size(type.title).font_semibold().child(text)).child(div().whitespace_normal().text_color(t.secondary).child(hint)))
      .child(h_flex().flex_none().gap(8).children(actions));
  }
  back(t, label) {
    return h_flex().child(button(t, this, "connections-back", "← " + label, this.form?.saving ? null : (_e, cx) => this.escape(cx), "ghost").ml(-12).text_color(t.secondary).tooltip("Back (Esc)"));
  }

  main(t, narrow) {
    const { list, failed } = this, some = list?.length > 0;
    const add = button(t, this, "connections-add", "Add connection", this.providers.length ? (_e, cx) => { this.show("add"); cx.notify(); } : null, "primary", directorIcon(t, "plus", t.ink));
    const again = smallButton(t, this, "connections-again", "Try again", (_e, cx) => this.open(cx));
    const all = this.checkable, busy = all.length > 0 && all.every(row => this.checking.has(row.id));
    const problem = failed && h_flex().w_full().gap(12).items_center().child(this.note(t, failed, t.danger).flex_1()).child(again);
    const page = [this.title(t, "Connections", "The outside tools Director can use, in every project. Changes apply at once.", some ? [add] : [])];
    if (problem) page.push(problem);
    if (!list) return failed ? page : [...page, this.note(t, "Loading your connections…")];
    if (some) page.push(this.section(t, "Your connections", "", list.map((entry, i) => this.connection(t, entry, i === list.length - 1, narrow)),
      smallButton(t, this, "connections-check-all", busy ? "Checking…" : "Check all", all.length && !busy ? (_e, cx) => this.checkAll(cx) : null, "ghost").mr(-8).text_color(t.secondary)));
    else page.push(this.catalog(t, "Add your first connection"));
    return [...page, ...this.nearby(t)];
  }
  connection(t, entry, last, narrow) {
    const { id } = entry, checking = this.checking.has(id), state = connectionState(entry, checking, this.problems.get(id), this.provider(entry.provider));
    const line = h_flex().min_w(0).gap(6).items_start()
      .child(h_flex().h(18).flex_none().items_center().child(state.busy ? activitySignal(t, "working") : div().size(7).rounded_full().bg(t[state.tone])))
      .child(this.note(t, state.text, state.tone === "working" ? t.secondary : t[state.tone]).flex_1());
    const ready = entry.enabled && !entry.missing?.length;
    const about = h_flex().id("connection-" + id).flex_1().min_w(0).gap(12).items_start().rounded(radius.action).hover(s => s.opacity(0.8))
      .child(div().flex_none().pt(2).child(icon(t, entry.provider, entry.enabled ? t.text : t.muted)))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().min_w(0).gap(8).items_center()
          .child(div().min_w(0).truncate().font_semibold().text_color(entry.enabled ? t.text : t.secondary).child(entry.name))
          .when(!narrow, el => el.child(data(t, entry.address || "", 12).flex_1().min_w(0).truncate().text_color(t.muted).tooltip(entry.address || ""))))
        .when(narrow, el => el.child(data(t, entry.address || "", 12).min_w(0).truncate().text_color(t.muted)))
        .child(line));
    const provider = this.provider(entry.provider);
    return this.row(t, last)
      .child(pressable(t, this, about, "connection-" + id, (_e, cx) => { if (provider) this.startForm(provider, entry, cx); }, `Edit ${entry.name}`).tooltip("Edit"))
      .child(h_flex().flex_none().gap(narrow ? 4 : 12).items_center()
        .child(smallButton(t, this, `connection-${id}-check`, "Check", ready && !checking ? (_e, cx) => this.check(cx, id) : null)
          .tooltip(!entry.enabled ? "Turn it on to check it" : ready ? "Try its address and its credentials now" : "Fill in what is missing first"))
        .child(toggle(t, `connection-${id}-on`, `${entry.name}, on`, entry.enabled, (on, cx) => this.flip(cx, entry, on), this.switching.has(id), true)));
  }
  catalog(t, title) {
    const { providers } = this;
    return this.section(t, title, "", !providers.length ? [this.note(t, "Loading…").py(12)] : providers.map((provider, i) => this.row(t, i === providers.length - 1)
      .child(icon(t, provider.icon))
      .child(v_flex().flex_1().min_w(0).gap(2).child(div().font_semibold().child(provider.label)).child(this.note(t, provider.hint || "")))
      .child(smallButton(t, this, "connections-add-" + provider.provider, "Add", (_e, cx) => this.startForm(provider, null, cx)).accessibility_label("Add " + provider.label))));
  }
  choose(t) {
    return [v_flex().gap(12).child(this.back(t, "Connections")).child(this.title(t, "Add a connection", "Choose what to connect. You can check it before anything uses it.")),
      this.catalog(t, "Providers")];
  }
  // MCP servers set up for the agents on this computer.
  nearby(t) {
    const { found } = this;
    if (!found || (!found.rows.length && !found.error)) return [];
    const list = found.rows.map((server, i) => {
      const error = server.problem || (this.copyError?.id === server.id && this.copyError.text);
      return this.row(t, i === found.rows.length - 1).child(icon(t, "mcp", t.secondary))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(h_flex().min_w(0).gap(8).items_center().child(div().min_w(0).truncate().font_semibold().child(server.name || server.id))
            .child(div().flex_none().text_size(12).text_color(t.muted).child(server.where || "")))
          .child(data(t, server.address || "", 12).min_w(0).truncate().text_color(t.muted).tooltip(server.address || ""))
          .when(error, el => el.child(this.note(t, error, server.problem ? t.muted : t.danger))))
        .child(server.added ? this.note(t, "Copied") : smallButton(t, this, "connections-copy-" + server.id, this.copying === server.id ? "Copying…" : "Copy to Director",
          this.copying || server.problem ? null : (_e, cx) => this.copy(cx, server.id)));
    });
    return [this.section(t, "Already on this computer", "MCP servers of Claude Code and Codex. Copying brings a server and its keys into Director. The originals are not changed, and nothing starts until you check it.",
      [...list, ...(found.error ? [this.note(t, found.error, t.danger).py(12)] : [])])];
  }

  // One field: its label and help on the left, its control on the right. Narrow, one above the other.
  field(t, narrow, last, key, label, help, control, optional) {
    const wrong = this.form.error?.field === key && this.form.error.text;
    const words = v_flex().min_w(0).gap(2).child(h_flex().gap(6).items_center().child(div().font_semibold().child(label))
      .when(optional, el => el.child(div().text_size(12).text_color(t.muted).child("optional")))).when(help, el => el.child(this.note(t, help)));
    const side = v_flex().min_w(0).gap(4).child(control).when(wrong, el => el.child(this.note(t, wrong, t.danger)));
    return (narrow ? v_flex().w_full().gap(8) : h_flex().w_full().gap(24).items_start()).min_w(0).py(14)
      .when(!last, el => el.border_b_1().border_color(t.divider))
      .child(narrow ? words : words.flex_1().pt(help ? 0 : 7)).child(narrow ? side.w_full() : side.w(340).flex_none());
  }
  box(t, key, label, { mono, wrong } = {}) {
    return div().id("connections-field-" + key).h(34).flex_1().min_w(0).px(10).flex().items_center().rounded(radius.action).border_1()
      .border_color(wrong ? t.danger : t.input).bg(t.tile).cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(Input.new(this.form.input[key]).h_full().w_full().text_size(type.control).text_color(this.form.input[key].value() ? t.text : t.muted)
        .when(mono, el => el.font_family(t.type.data)).accessibility_label(label));
  }
  control(t, field) {
    const { form } = this, { key, label, kind } = field, wrong = form.error?.field === key;
    if (kind === "toggle") return h_flex().w_full().justify_end().pt(6).child(toggle(t, "connections-field-" + key, label, form.value[key], on => { form.value[key] = on; form.error = null; }, form.saving, true));
    if (kind === "select") return h_flex().w_full().flex_wrap().gap(4).children(rows(field.options).map(({ value, label }) => {
      const on = form.value[key] === value, id = `connections-${key}-${value}`;
      return pressable(t, this, chip(t, label, on).id(id).font_normal().hover(s => s.bg(t.hover)), id,
        (_e, cx) => { if (form.saving) return; form.value[key] = value; form.error = null; cx.notify(); }, on ? `${label}, selected` : label);
    }));
    if (kind === "env") return v_flex().w_full().gap(8)
      .children(form.env.map(row => h_flex().w_full().gap(6).items_center()
        .child(row.name ? data(t, row.name, 12).w(130).flex_none().truncate().tooltip(row.name) : this.box(t, `env-name-${row.n}`, "Variable name", { mono: true }))
        .child(this.box(t, `env-value-${row.n}`, `Value of ${row.name || "the variable"}`))
        .child(iconButton(t, this, `connections-env-${row.n}-drop`, directorIcon(t, "close"), row.name ? `Remove ${row.name}` : "Remove this variable",
          form.saving ? null : (_e, cx) => { this.dropVariable(row); cx.notify(); }))))
      .child(h_flex().child(smallButton(t, this, "connections-env-add", "Add variable", form.saving ? null : (_e, cx) => { this.addVariable(); cx.notify(); }, "ghost", directorIcon(t, "plus"))
        .ml(form.env.length ? 0 : -8)));
    const line = h_flex().w_full().gap(6).items_center().child(this.box(t, key, label, { mono: kind === "argv" || key === "url", wrong }));
    if (kind !== "secret" || field.required || !form.saved.has(key)) return line;
    const gone = form.forget.has(key);
    return line.child(smallButton(t, this, `connections-forget-${key}`, gone ? "Keep" : "Forget", form.saving ? null : (_e, cx) => {
      form.forget[gone ? "delete" : "add"](key);
      cx.notify();
    }, "ghost").text_color(t.secondary).tooltip(gone ? "Keep the saved one" : "Deletes the saved one when you save"));
  }
  editor(t, narrow) {
    const { form } = this, { provider, saving, error } = form, fields = this.fields();
    const open = /^https:\/\//.test(provider.url || "") && smallButton(t, this, "connections-help", "Where to find these ↗", (_e, cx) => cx.open_url(provider.url), "ghost").text_color(t.action).tooltip(provider.url);
    const helpOf = field => form.forget.has(field.key) ? "The saved one will be deleted."
      : isSecret(field) && form.saved.has(field.key) ? "Saved. Type a new one to replace it." : field.help;
    const general = error && ![...fields.map(field => field.key), "name"].includes(error.field) && error.text;
    const save = saving ? "Saving…" : form.enabled ? "Save and check" : "Save";
    const page = [v_flex().gap(12).child(this.back(t, "Connections")).child(h_flex().w_full().gap(12).items_center().child(icon(t, provider.icon, t.text, 28))
        .child(v_flex().flex_1().min_w(0).gap(2).child(div().truncate().text_size(type.title).font_semibold().child(form.id ? this.entry(form.id)?.name || provider.label : `Connect ${provider.label}`))
          .child(div().whitespace_normal().text_color(t.secondary).child(provider.hint || ""))).when(open && !narrow, el => el.child(open.mr(-8)))),
      v_flex().w_full().border_t_1().border_color(t.divider)
        .child(this.field(t, narrow, false, "name", "Name", "", h_flex().w_full().child(this.box(t, "name", "Name", { wrong: error?.field === "name" }))))
        .children(fields.map((field, i) => this.field(t, narrow, i === fields.length - 1, field.key, field.label, helpOf(field), this.control(t, field),
          !field.required && !["toggle", "select"].includes(field.kind)))),
      v_flex().w_full().gap(12)
        .when(fields.some(isSecret), el => el.child(this.note(t, "Keys and passwords are stored only on this computer. Director never shows them again.")))
        .when(general, el => el.child(this.note(t, general, t.danger)))
        .child(h_flex().gap(8).items_center().flex_wrap()
          .child(button(t, this, "connections-save", save, saving ? null : (_e, cx) => this.submit(cx), "primary"))
          .child(button(t, this, "connections-cancel", "Cancel", saving ? null : (_e, cx) => this.leave(cx), "ghost"))
          .when(open && narrow, el => el.child(open)))];
    if (form.id) page.push(form.removing
      ? h_flex().w_full().gap(8).items_center().flex_wrap().pt(16).border_t_1().border_color(t.divider)
        .child(div().flex_1().min_w(220).whitespace_normal().child(`Remove ${this.entry(form.id)?.name || "this connection"} and its saved secrets? What uses it will stop working.`))
        .child(button(t, this, "connections-remove-yes", "Remove", saving ? null : (_e, cx) => this.remove(cx), "danger"))
        .child(button(t, this, "connections-remove-no", "Keep", saving ? null : (_e, cx) => { form.removing = false; cx.notify(); }, "ghost"))
      : h_flex().w_full().gap(12).items_center().pt(16).border_t_1().border_color(t.divider)
        .child(v_flex().flex_1().min_w(0).gap(2).child(div().font_semibold().child("Remove connection")).child(this.note(t, "Deletes it and its secrets from Director, in every project.")))
        .child(button(t, this, "connections-remove", "Remove…", saving ? null : (_e, cx) => { form.removing = true; cx.notify(); }, "ghost").mr(-12).text_color(t.danger)));
    return page;
  }
}
