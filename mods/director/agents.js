/*
 * Settings → Dev team: find, add, check, update and remove ACP agents. See CONTRACT.md, "ACP agents".
 * director-agents owns the registry copy, the added agents and their versions. This file runs it and draws what it says.
 * Changes here apply at once, to every project. What a project allows and its defaults stay in the Settings draft.
 */
import { div } from "gpui-kit";
import { h_flex, v_flex, v_virtual_list, Input, InputState, Scrollbar, VirtualListScrollHandle } from "gpui-base";
import { appHome, exec, settings } from "herdr";
import { ago } from "./terms.js";
import { radius, type } from "./director.js";
import { acpAgents, activitySignal, badge, button, chip, data, directorIcon, emptyState, engineIcon, iconButton, initControls, pressable, releaseControls, sectionLabel, smallButton, syncControls, toggle } from "./components.js";

const ROW = 56, HEADING = 36, FIRST_START_MS = 600000; // the first start can download the agent
const message = e => String(e?.message ?? e).slice(0, 300);
const texts = list => (Array.isArray(list) ? list : []).filter(item => item && typeof item === "object" && typeof item.id === "string");
const when = iso => ago(Date.parse(iso))?.replace(/^now$/, "just now"); // null without a date
const host = url => /^https?:\/\/([^/?#]+)/.exec(url || "")?.[1] || "";
const publisher = row => (row.authors || []).map(name => String(name).replace(/\s*<[^>]*>/, "")).filter(Boolean).join(", ");

export async function agentsCommand(args, timeout = 20000, run = exec) {
  const at = args.indexOf("--"), end = at < 0 ? args.length : at; // what follows -- belongs to a custom command
  const r = await run("env", [`HERDR_APP_HOME=${appHome()}`, "python3", `${appHome()}/mods/director/bin/director-agents`,
    ...args.slice(0, end), "--json", ...args.slice(end)], { timeout });
  if (r?.code === 0) return r.stdout;
  const error = new Error((r?.stderr || "").trim().split("\n").at(-1).replace(/^director-agents(?: \w+)?: (?:error: )?/, "")
    || `director-agents stopped with code ${r?.code}.`);
  error.code = r?.code;
  throw error;
}

// What an agent offers, in the shape the model and effort pickers read for every other engine.
// One agent can offer hundreds of models: they are read once per answer, not at each draw.
const catalogs = new WeakMap(), NO_OPTIONS = {};
export function acpCatalog(key) {
  const options = acpAgents.get(key)?.options || NO_OPTIONS;
  if (!catalogs.has(options)) catalogs.set(options, { models: texts(options.models).map(m => ({ id: m.id, label: m.name || m.id, about: m.description })),
    efforts: texts(options.efforts).map(e => e.id), source: "agent" });
  return catalogs.get(options);
}
export function acpDefaults(key) {
  const options = acpAgents.get(key)?.options, model = options?.model || "";
  return { modelId: model, model: texts(options?.models).find(m => m.id === model)?.name || model, modelSource: "agent",
    effort: options?.effort || "", effortSource: "agent", accountLabel: "", accountDir: "" };
}

// One line of text to the exact words to run. No shell reads it: quotes only keep a word together.
export function splitCommand(line) {
  const words = [];
  let word = null, quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === "\\" && quote === '"' && /["\\]/.test(line[i + 1] || "")) word += line[++i];
      else word += ch;
    } else if (ch === "'" || ch === '"') { quote = ch; word ??= ""; }
    else if (/\s/.test(ch)) { if (word != null) words.push(word); word = null; }
    else if (ch === "\\" && i + 1 < line.length) word = (word ?? "") + line[++i];
    else word = (word ?? "") + ch;
  }
  if (quote) return null;
  return word == null ? words : [...words, word];
}

// The rows of the Add page: what can be added first, then what Director already runs, then what cannot run here.
export function addRows(agents, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = texts(agents).filter(a => {
    const text = [a.id, a.name, a.description, publisher(a)].join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  });
  const group = (title, rows) => rows.length ? [...(title ? [{ title: `${title} (${rows.length})` }] : []), ...rows] : [];
  return [...group("", found.filter(a => !a.native && (a.available || a.added))), ...group("Already built in", found.filter(a => a.native)),
    ...group("Cannot run on this machine", found.filter(a => !a.native && !a.available && !a.added))];
}

export class AgentsPart {
  // owner: the Settings view. It keeps the project's choices and hears of each change through agentsChanged().
  constructor(owner) { Object.assign(this, { owner, list: null, view: null, at: 0, busy: null, error: null, rows: [] }); }

  init(cx) {
    this.scroll = VirtualListScrollHandle.new();
    this.input = Object.fromEntries([["search", "Search agents"], ["name", "e.g. Our agent"], ["command", "e.g. /opt/tools/agent --acp"]]
      .map(([key, placeholder]) => [key, InputState.new({ placeholder, value: "" })]));
    this.input.search.on("change", (_e, cx) => { this.at = 0; this.filter(); this.scroll.scroll_to_item(0); cx.notify(); });
    this.input.search.on("submit", (_e, cx) => this.pick(this.rows[this.at], cx));
    for (const key of ["name", "command"]) {
      this.input[key].on("change", (_e, cx) => { this.error = null; cx.notify(); });
      this.input[key].on("submit", (_e, cx) => this.addCustom(cx));
    }
    initControls(this, cx, [], true);
  }
  close() {
    if (!this.directorFocus) return;
    releaseControls(this);
    this.scroll.release();
    for (const input of Object.values(this.input)) { input.blur(); input.release(); }
    this.directorFocus = null;
  }

  // ── Reading ──
  // The saved copy answers at once. The registry is asked after it, so a slow network never holds the page.
  async read(refresh = false) {
    const turn = this.turn = (this.turn || 0) + 1;
    this.reading = refresh ? "registry" : "copy";
    try {
      const answer = JSON.parse(await agentsCommand(["list", ...(refresh ? ["--refresh"] : [])], refresh ? 45000 : 15000));
      if (turn !== this.turn) return;
      this.list = { registry: answer.registry || {}, agents: texts(answer.agents), added: texts(answer.added) };
      this.failed = null;
      this.filter();
    } catch (e) { if (turn === this.turn) this.failed = message(e); }
    if (turn === this.turn) this.reading = null;
  }
  added(key) { return this.list?.added.find(row => row.engine === key); }
  known(id) { return this.list?.agents.find(row => row.id === id); }
  filter() {
    this.rows = addRows(this.list?.agents, this.input.search.value());
    if (!this.rows[this.at] || this.rows[this.at].title) this.at = Math.max(0, this.rows.findIndex(row => !row.title));
  }
  refresh(cx) {
    if (this.reading === "registry") return;
    cx.spawn(async cx => {
      const reading = this.read(true);
      cx.notify();
      await reading;
      cx.notify();
    });
  }
  open(cx) {
    this.view = "list";
    this.error = this.picked = null;
    this.input.search.set_value(""); // says no "change"
    this.filter();
    this.input.search.focus();
    cx.notify();
    cx.spawn(async cx => {
      await this.read();
      cx.notify();
      if (this.failed || !this.list?.registry.fetched_at || this.list.registry.stale) this.refresh(cx);
    });
  }
  leave(cx) {
    const back = this.view !== "list" && this.view;
    this.view = back ? "list" : null;
    this.error = null;
    if (back) this.input.search.focus();
    cx.notify();
  }

  // ── Changing ──
  // key: the engine shown as busy. One command at a time: they all write the same file.
  run(cx, key, label, args, { timeout, done } = {}) {
    if (this.busy) return;
    this.busy = { key, label };
    this.error = this.removing = null;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const answer = await agentsCommand(args, timeout);
        await done?.(answer, cx);
      } catch (e) { this.error = { key: this.busy.key, text: message(e) }; } // the agent now on screen
      await this.read();
      await this.owner.agentsChanged(cx);
      this.busy = null;
      cx.notify();
    });
  }
  check(cx, key) { this.run(cx, key, "check", ["check", key.slice(4)], { timeout: FIRST_START_MS }); }
  // Adding ends with the first start, on the agent's own settings: it is what says which models it has.
  add(cx, key, args) {
    this.run(cx, key, "add", args, { timeout: FIRST_START_MS, done: async (answer, cx) => {
      let engine = key;
      try { const row = JSON.parse(answer); engine = row.engine || (row.id ? "acp:" + row.id : key); } catch {}
      this.busy = { key: engine, label: "check" };
      await this.read();
      await this.owner.agentsChanged(cx, engine);
      this.view = null;
      cx.notify();
      await agentsCommand(["check", engine.slice(4)], FIRST_START_MS);
    } });
  }
  pick(row, cx) {
    if (!row || row.title || this.busy) return;
    if (row.added) { this.view = null; this.owner.showAgent("acp:" + row.id); }
    else Object.assign(this, { view: "confirm", picked: row.id, local: false, error: null });
    cx.notify();
  }
  addCustom(cx) {
    const name = this.input.name.value().trim(), words = splitCommand(this.input.command.value().trim());
    const wrong = !name ? "Give this agent a name." : !words ? "A quote is not closed in the command." : !words.length ? "Type the command that starts the agent." : "";
    if (wrong) { this.error = { key: "custom", text: wrong }; cx.notify(); return; }
    this.add(cx, "custom", ["add", "--custom", name, "--", ...words]);
  }

  // ── Drawing ──
  note(t, text, color = t.muted) { return div().min_w(0).whitespace_normal().text_color(color).child(text); }
  strip(t, color, title, text, actions = []) {
    return h_flex().flex_none().gap(8).items_center().flex_wrap().px(12).py(8).rounded(radius.action).bg(color + "18")
      .child(v_flex().flex_1().min_w(180).gap(2).when(title, el => el.child(div().whitespace_normal().font_semibold().text_color(color).child(title)))
        .when(text, el => el.child(div().whitespace_normal().text_color(title ? t.text : color).child(text))))
      .when(actions.length, el => el.child(h_flex().flex_none().gap(4).children(actions)));
  }
  working(t, text) {
    return h_flex().flex_none().gap(8).items_center().child(activitySignal(t, "working")).child(this.note(t, text, t.secondary).flex_1());
  }
  commandBox(t, text) {
    return data(t, text, 12).id("agents-command").w_full().min_w(0).max_h(120).overflow_y_scroll().whitespace_normal().p(8)
      .rounded(radius.action).bg(t.backdrop).border_1().border_color(t.stroke).text_color(t.text);
  }
  links(t, row, id) {
    return [["Website", row?.website], ["Source code", row?.repository]].filter(([, url]) => host(url))
      .map(([label, url], i) => smallButton(t, this, `${id}-link-${i}`, label, (_e, cx) => cx.open_url(url), "ghost")
        .text_color(t.action).font_normal().tooltip(url));
  }

  // The pages that replace the Settings form while an agent is being added. The form's edits wait behind them.
  render(t, cx) {
    const width = (this.owner.sw || 720) / (settings().zoom || 1), pad = width < 480 ? 12 : 16;
    const title = { list: "Add an agent", confirm: this.known(this.picked)?.name || "Add an agent", custom: "Custom agent" }[this.view];
    const root = v_flex().id("agents-page").flex_1().min_h(0).min_w(0)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && !this.busy) { cx.stop_propagation(); this.leave(cx); return; }
        const step = this.view === "list" && { down: 1, up: -1 }[e.key];
        if (!step) return;
        cx.stop_propagation();
        let at = this.at + step;
        while (this.rows[at]?.title) at += step;
        if (this.rows[at]) { this.at = at; this.scroll.scroll_to_item(at, "center"); cx.notify(); }
      })
      .child(h_flex().flex_none().h(48).px(pad).gap(8).items_center().border_b_1().border_color(t.divider)
        .child(button(t, this, "agents-back", this.view === "list" ? "← Settings" : "← All agents", this.busy ? null : (_e, cx) => this.leave(cx), "ghost").tooltip("Back (Esc)"))
        .child(div().flex_1().min_w(0).truncate().text_size(type.body).font_semibold().child(title))
        .when(this.view === "list", el => el.child(this.freshness(t))));
    root.child(this.view === "list" ? this.browse(t, pad) : v_flex().id("agents-form").flex_1().min_h(0).overflow_y_scrollbar()
      .child(v_flex().w_full().items_center().child(v_flex().w_full().max_w(680).p(pad).pt(20).gap(16)
        .children(this.view === "confirm" ? this.confirm(t) : this.custom(t)))));
    syncControls(this, cx);
    return root;
  }
  freshness(t) {
    const { registry } = this.list || {}, busy = Boolean(this.reading), at = when(registry?.fetched_at);
    return h_flex().flex_none().gap(4).items_center().text_size(12).text_color(t.muted)
      .child(busy ? "Updating the list…" : at ? `Updated ${at}` : "")
      .child(iconButton(t, this, "agents-refresh", busy ? activitySignal(t, "working") : "⟳", "Update the list now", busy ? null : (_e, cx) => this.refresh(cx)));
  }
  browse(t, pad) {
    const { list, rows } = this, query = this.input.search.value().trim(), problem = this.failed || list?.registry.error;
    const custom = () => button(t, this, "agents-custom", "Use a custom command…", (_e, cx) => {
      this.view = "custom";
      this.error = null;
      this.input.name.focus();
      cx.notify();
    }, "ghost").text_color(t.action);
    const again = () => smallButton(t, this, "agents-again", "Try again", this.reading ? null : (_e, cx) => this.refresh(cx));
    const page = v_flex().flex_1().min_h(0).child(v_flex().flex_none().px(pad).py(12).gap(8)
      .child(h_flex().id("agents-search").h(36).px(8).gap(8).items_center().rounded(radius.action).border_1().border_color(t.input).bg(t.tile).cursor_text()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Input.new(this.input.search).h_full().flex_1().min_w(0).text_size(type.control).text_color(t.text).accessibility_label("Search agents")))
      .child(this.note(t, "From the public ACP registry. Nothing is installed until you add an agent.").text_size(12))
      .when(problem && list?.agents.length, el => el.child(this.strip(t, t.attention, "",
        `Showing the list${list.registry.fetched_at ? ` from ${when(list.registry.fetched_at)}` : " last read"}. ${problem}`, [again()]))));
    if (!list?.agents.length) page.child(v_flex().flex_1().items_center().justify_center().child(problem && !this.reading
      ? emptyState(t, "The list of agents cannot be loaded", problem, h_flex().gap(8).flex_wrap().justify_center().child(again()))
      : this.working(t, "Loading the list of agents…").w(240)));
    else if (!rows.length) page.child(v_flex().flex_1().justify_center().child(emptyState(t, `No agent matches “${query}”`, "Try another word, or use a custom command.")));
    else page.child(v_flex().id("agents-viewport").relative().flex_1().min_h(0).overflow_hidden()
      .on_size_change(({ height }, cx) => { if (height !== this.height) { this.height = height; cx.notify(); } })
      .child(v_virtual_list("agents-list", rows.length, rows.map(row => row.title ? HEADING : ROW), i => rows[i].id ? "a" + rows[i].id : "h" + rows[i].title,
        ({ start, end }) => rows.slice(start, end).map((row, i) => row.title ? this.heading(t, row, pad) : this.row(t, row, start + i === this.at)))
        .w_full().h(Math.max(1, (this.height || 0) / (settings().zoom || 1))).flex_none().track_scroll(this.scroll)
        .on_item_click((key, cx) => { if (key[0] === "a") this.pick(rows.find(row => row.id === key.slice(1)), cx); }))
      .child(Scrollbar.vertical("agents-list").absolute().inset_0()));
    return page.child(h_flex().flex_none().px(pad).py(8).gap(8).items_center().border_t_1().border_color(t.divider)
      .child(custom()).child(div().flex_1())
      .when(list?.agents.length, el => el.child(div().text_size(12).text_color(t.muted).child(`${rows.filter(row => !row.title).length} of ${list.agents.length}`))));
  }
  heading(t, { title }, pad) {
    return h_flex().h(HEADING).w_full().px(pad).pb(4).items_end().text_size(12).font_semibold().text_color(t.muted).child(title);
  }
  // Rows of a lazy list take no handler. The list reports the click, the search field keeps the keyboard.
  row(t, row, on) {
    const off = !row.available && !row.added && !row.native;
    const state = row.added ? badge(t, "Added", t.working) : row.native ? badge(t, "Built in") : off ? null : badge(t, "Add", t.action);
    return h_flex().h(ROW).w_full().px(8).child(h_flex().size_full().px(8).gap(12).items_center().rounded(radius.action).cursor_pointer()
      .when(on, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
      .child(engineIcon(t, "acp:" + row.id, 24).when(off, el => el.opacity(0.5)))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().min_w(0).gap(8).items_center().child(div().min_w(0).truncate().font_semibold().text_color(off ? t.secondary : t.text).child(row.name || row.id))
          .child(data(t, row.version || "", 11).flex_none().text_color(t.muted)))
        .child(div().truncate().text_size(12).text_color(off ? t.attention : t.secondary).child(off ? row.reason || "Not available for this machine." : row.description || publisher(row) || "")))
      .when(state, el => el.child(state)));
  }

  fact(t, label, value) {
    return h_flex().gap(8).items_start().child(div().w(84).flex_none().text_color(t.muted).child(label))
      .child((typeof value === "string" ? div().whitespace_normal().child(value) : value).flex_1().min_w(0));
  }
  confirm(t) {
    const row = this.known(this.picked);
    if (!row) return [this.note(t, "This agent is no longer in the registry.")];
    const by = publisher(row), local = this.local && row.local, name = row.name || row.id;
    const how = { binary: "A program, downloaded once per version", npx: "An npm package, run with npx", uvx: "A Python package, run with uvx" }[row.launch];
    const head = h_flex().gap(16).items_center().child(engineIcon(t, "acp:" + row.id, 40))
      .child(v_flex().flex_1().min_w(0).gap(4).child(h_flex().gap(8).items_center().flex_wrap()
        .child(div().min_w(0).text_size(type.section).font_semibold().whitespace_normal().child(name)).child(data(t, row.version || "", 12).text_color(t.muted)))
        .child(this.note(t, row.description || "", t.secondary)));
    const facts = v_flex().gap(8)
      .child(this.fact(t, "Publisher", h_flex().gap(4).items_center().flex_wrap().child(div().whitespace_normal().child(by || "Not named")).children(this.links(t, row, "agents-confirm"))))
      .when(row.license, el => el.child(this.fact(t, "License", row.license)));
    if (row.native) return [head, facts, this.note(t, `Director already runs ${name} in its own terminal, with full support. There is nothing to add.`, t.text)];
    if (!row.available) return [head, facts, this.strip(t, t.attention, "Cannot run on this machine", row.reason || "")];
    const source = (id, on, label) => pressable(t, this, chip(t, label, on).id(id).font_normal().hover(s => s.bg(t.hover)), id,
      (_e, cx) => { this.local = id === "agents-local"; cx.notify(); }, on ? `${label}, selected` : label);
    if (row.local) facts.child(this.fact(t, "Use", h_flex().gap(4).flex_wrap()
      .child(source("agents-registry", !local, `Registry version ${row.version}`)).child(source("agents-local", Boolean(local), "The copy on this machine"))));
    else if (how) facts.child(this.fact(t, "Install", how));
    if (!local && row.launch === "binary") facts.child(this.fact(t, "Checksum", row.checksum ? "Published. Each download is checked against it." : "Not published. Director remembers the first one it sees for a version."));
    const busy = this.busy?.label === "add";
    return [head, facts,
      v_flex().gap(4).child(div().text_color(t.muted).child("Director will run")).child(this.commandBox(t, local ? row.local : row.command || "")),
      this.strip(t, t.attention, "", local ? `Adding ${name} runs this program with your rights on this machine. It follows its own updates.`
        : `Adding ${name} runs code published by ${by || "someone the registry does not name"}, with your rights on this machine, now and at each update.`),
      ...(this.error ? [this.note(t, this.error.text, t.danger)] : []),
      h_flex().gap(8).items_center().flex_wrap()
        .child(button(t, this, "agents-add", busy ? "Adding…" : `Add ${name}`, this.busy ? null : (_e, cx) => this.add(cx, "acp:" + row.id, ["add", row.id, ...(local ? ["--local"] : [])]), "primary"))
        .child(button(t, this, "agents-cancel", "Cancel", busy ? null : (_e, cx) => this.leave(cx), "ghost"))];
  }
  custom(t) {
    const busy = this.busy?.label === "add";
    const field = (key, label, mono) => v_flex().gap(4).child(div().font_semibold().child(label))
      .child(div().id("agents-field-" + key).h(36).w_full().px(8).flex().items_center().rounded(radius.action).border_1().border_color(t.input).bg(t.tile).cursor_text()
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Input.new(this.input[key]).h_full().w_full().text_size(type.control).text_color(t.text).when(mono, el => el.font_family(t.type.data))));
    return [this.note(t, "Any program that speaks the Agent Client Protocol, for example a private agent.", t.secondary),
      field("name", "Name"), v_flex().gap(4).child(field("command", "Command", true))
        .child(this.note(t, "Runs exactly as written, without a shell: use full paths and quotes, not ~, $ or |.").text_size(12)),
      this.strip(t, t.attention, "", "Adding it runs this command with your rights on this machine. It follows its own updates."),
      ...(this.error ? [this.note(t, this.error.text, t.danger)] : []),
      h_flex().gap(8).items_center().child(button(t, this, "agents-add-custom", busy ? "Adding…" : "Add agent", this.busy ? null : (_e, cx) => this.addCustom(cx), "primary"))
        .child(button(t, this, "agents-cancel", "Cancel", busy ? null : (_e, cx) => this.leave(cx), "ghost"))];
  }

  // ── One added agent, inside Settings' own detail column ──
  // state: from the engine row, so it shows before the list has been read.
  status(t, key, name, acp) {
    const row = { ...acp, ...this.added(key) }, { version, latest, state, problem } = row, options = row.options || {};
    const busy = this.busy?.key === key ? this.busy.label : "", id = key.slice(4);
    const act = (slug, label, click, variant, off) => smallButton(t, this, "agents-" + slug, label, this.busy || off ? null : (_e, cx) => click(cx), variant);
    const check = (label, variant) => act("check", label, cx => this.check(cx, key), variant);
    const apply = (verb, ...args) => cx => this.run(cx, key, verb, [verb, id, ...args], { timeout: FIRST_START_MS });
    if (busy === "check") return this.working(t, `Starting ${name} once to see what it offers. The first start can take a few minutes.`);
    if (busy) return this.working(t, "Applying…");
    // hold names exactly what is shown. It comes with the list: until then, and once it changed, nothing can be accepted unseen.
    // A first start that failed says why instead of "not checked yet".
    if (state === "new" && this.error?.key === key) return this.strip(t, t.danger, "It did not start", this.error.text, [check("Check again")]);
    const meanwhile = version && version !== latest ? ` New devs run ${version} meanwhile.` : "";
    const [color, title, text, actions] = {
      held: [t.attention, `Update ${latest || ""} needs your review`, `${problem || "Its publisher or download changed."}${meanwhile}`, [act("accept", "Accept update", apply("accept", "--hold", row.hold), "primary", !row.hold)]],
      failed: [t.danger, meanwhile ? `Update ${latest} failed` : "It did not start", `${problem || ""}${meanwhile}`.trim(), [act("retry", "Retry", apply("retry"))]],
      sign_in: [t.attention, "Sign-in needed", problem || `Start a dev on ${name}: its terminal shows how to sign in${texts(options.sign_in).length
        ? ` (${options.sign_in.map(m => m.name || m.id).join(", ")})` : ""}.`, [check("Check again")]],
      missing: [t.danger, "Cannot run on this machine", problem || "", [check("Check again")]],
      new: [t.doing, "Not checked yet", "A check starts it once, without a task, to see its models and whether it needs sign-in.", [check("Check now", "primary")]],
    }[state] || [];
    const error = this.error?.key === key && this.strip(t, t.danger, "", this.error.text);
    const box = title ? this.strip(t, color, title, text, actions)
      : h_flex().gap(8).items_center().child(div().size(8).flex_none().rounded_full().bg(t.working))
        .child(this.note(t, `Ready${options.checked_at ? ` · checked ${when(options.checked_at)}` : ""}`, t.secondary)).child(check("Check again", "ghost"));
    return v_flex().gap(8).child(box).when(error, el => el.child(error));
  }
  // What belongs to the agent itself, whatever the project.
  about(t, key, name, acp, line, isDefault) {
    const row = this.added(key), id = key.slice(4), known = this.known(id), busy = Boolean(this.busy);
    const { version, latest } = { ...acp, ...row };
    const box = v_flex().gap(8).pt(12).border_t_1().border_color(t.stroke)
      .child(h_flex().gap(8).items_center().flex_wrap().child(sectionLabel(t, "In every project")).child(this.note(t, "Applies at once, without Save.").text_size(12)));
    if (!row) return box.child(this.failed ? this.note(t, this.failed, t.danger) : this.note(t, "Loading…"));
    const set = (...args) => cx => this.run(cx, key, "set", ["set", id, ...args]);
    const source = { local: "your copy on this machine", custom: "your command" }[row.source] || "from the registry";
    box.child(line("Version", [h_flex().min_h(28).gap(8).items_center().flex_wrap()
      .child(version ? data(t, version, 12) : div().text_color(t.muted).child("Known after the first check"))
      .child(div().text_color(t.muted).child(`${source}${latest && version && latest !== version ? ` · ${latest} available` : ""}`))]));
    if (row.source === "registry") box.child(toggle(t, "agents-follow", "Update automatically", row.follow !== false, (value, cx) => set("--follow", value ? "yes" : "no")(cx), busy))
      .child(this.note(t, row.follow !== false ? "Each new dev starts on the latest version in the registry. Running devs keep theirs."
        : `Stays on ${version || "the last version that worked"}.`).text_size(12));
    if (known?.local || row.source === "local") {
      const choice = (value, label) => {
        const on = row.source === value, cid = "agents-source-" + value;
        return pressable(t, this, chip(t, label, on).id(cid).font_normal().hover(s => s.bg(t.hover)), cid,
          (_e, cx) => { if (!on) set("--source", value)(cx); }, on ? `${label}, selected` : label);
      };
      box.child(line("Use", [choice("registry", "Registry version"), choice("local", "The copy on this machine")]));
    }
    const command = row.source === "local" ? known?.local : row.command || known?.command;
    const waits = row.source === "registry" && row.latest && row.latest !== row.version; // the registry's command is the next one
    if (command) box.child(line(waits ? "Update runs" : "Runs", [this.commandBox(t, command)]));
    if (this.removing === key) return box.child(this.note(t, `Remove ${name} from every project? Its downloads are deleted. Teammates set to it will need another agent.`, t.text))
      .child(h_flex().gap(8).child(smallButton(t, this, "agents-remove-yes", "Remove", busy ? null : (_e, cx) => this.run(cx, key, "rm", ["rm", id]), "danger"))
        .child(smallButton(t, this, "agents-remove-no", "Keep", (_e, cx) => { this.removing = null; cx.notify(); })));
    return box.child(h_flex().gap(4).items_center().flex_wrap().children(this.links(t, known, "agents-about"))
      .child(smallButton(t, this, "agents-remove", "Remove…", busy || isDefault ? null : (_e, cx) => { this.removing = key; cx.notify(); }, "ghost")
        .text_color(t.danger).font_normal().tooltip(isDefault ? "Choose another default agent first" : `Remove ${name} from Director`)));
  }
}
