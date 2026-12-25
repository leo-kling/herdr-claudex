/*
 * Settings → Agents: find, add, check, update and remove ACP agents. See CONTRACT.md, "ACP agents".
 * director-agents owns the registry copy, the added agents and their versions. This file runs it and draws what it says.
 * Changes here apply at once, to every project. What a project allows and its defaults are saved by settings.js.
 */
import { div } from "gpui-kit";
import { v_flex, v_virtual_list, Scrollbar, VirtualListScrollHandle } from "gpui-base";
import { appHome, closeOverlay, exec, props, run as herdr, settings } from "herdr";
import { ago } from "./terms.js";
import { buttonSize, radius } from "./director.js";
import { acpAgents, button, createInput, data, emptyState, engineIcon, initControls, input, line, releaseControls, row, rowText, rowTitle, segmented, settingGroup, settingRow, smallButton, syncControls, text, toggle, uiIcon, statusIcon } from "./components.js";

const ROW = 44, HEADING = 36, COLUMN = 640, FIRST_START_MS = 600000; // the first start can download the agent
const message = e => String(e?.message ?? e).slice(0, 300);
const texts = list => (Array.isArray(list) ? list : []).filter(item => item && typeof item === "object" && typeof item.id === "string");
const host = url => /^https?:\/\/([^/?#]+)/.exec(url || "")?.[1] || "";
const publisher = row => (row.authors || []).map(name => String(name).replace(/\s*<[^>]*>/, "")).filter(Boolean).join(", ");

async function agentsCommand(args, timeout = 20000, run = exec) {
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
function addRows(agents, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = texts(agents).filter(a => {
    const text = [a.id, a.name, a.description, publisher(a)].join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  });
  // A name that starts with the search comes before a description that only mentions it.
  const named = a => words.length && `${a.id} ${a.name}`.toLowerCase().split(/[^a-z0-9]+/).some(word => word.startsWith(words[0])) ? 0 : 1;
  found.sort((a, b) => named(a) - named(b));
  const group = (title, rows) => rows.length ? [...(title ? [{ title: `${title} (${rows.length})` }] : []), ...rows] : [];
  return [...group("", found.filter(a => !a.native && (a.available || a.added))), ...group("Already built in", found.filter(a => a.native)),
    ...group("Cannot run on this machine", found.filter(a => !a.native && !a.available && !a.added))];
}

export class AgentsPart {
  // owner: the Settings view. It keeps the project's choices and hears of each change through agentsChanged().
  constructor(owner) { Object.assign(this, { owner, list: null, view: null, at: 0, busy: null, error: null, rows: [] }); }

  init(cx) {
    this.scroll = VirtualListScrollHandle.new();
    initControls(this, cx, [], true);
    const custom = placeholder => ({ placeholder, onChange: () => { this.error = null; }, onSubmit: (_, cx) => this.addCustom(cx) });
    this.input = {
      search: createInput(this, "agents-search", { placeholder: "Search by name, description or publisher", onSubmit: (_, cx) => this.pick(this.rows[this.at], cx),
        onChange: () => { this.at = 0; this.filter(); this.scroll.scroll_to_item(0); } }),
      name: createInput(this, "agents-field-name", custom("e.g. Our agent")),
      command: createInput(this, "agents-field-command", custom("e.g. /opt/tools/agent --acp")),
    };
  }
  close() {
    if (!this.directorFocus) return;
    releaseControls(this);
    this.scroll.release();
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
  // The registry's agents that are the same product as a basic engine.
  twins(key) { return (this.list?.agents || []).filter(row => row.engines?.includes(key)); }
  // One word to tell two rows of the same name apart.
  kind(key) {
    if (!key.startsWith("acp:")) return this.twins(key).some(row => row.added) ? "Basic, prefer the ACP one" : "Basic";
    return this.known(key.slice(4))?.engines?.some(twin => this.owner.engines?.some(row => row.key === twin && row.installed)) ? "ACP" : "";
  }
  // The page of a basic engine says whether the registry has a better one: the saved copy is enough.
  learn(cx) { if (!this.list && !this.reading) cx.spawn(async cx => { await this.read(); cx.notify(); }); }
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
  open(cx, search = "") {
    this.view = "list";
    this.at = 0;
    this.error = this.picked = null;
    this.input.search.set_value(search); // says no "change"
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
  // The agent's own sign-in, in a tab of its own. It ends once the agent is ready and Settings shows it at the next opening.
  signIn(cx, key, name) {
    herdr("tab.new", { name: `Sign in to ${name}`, folder: this.owner.folder(),
      argv: ["env", `HERDR_APP_HOME=${appHome()}`, "python3", `${appHome()}/mods/director/bin/director-acp`, "sign-in", key.slice(4)] });
    const { overlay } = props() || {};
    if (overlay) closeOverlay(overlay);
    cx.notify();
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
    if (row.added) { this.view = null; this.owner.showAgent("acp:" + row.id, cx); }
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
  note(t, words, color = t.muted, step = "small") { return text(t, words, step, color).min_w(0).whitespace_normal(); }
  // Something to know or to do, before the rest of the page. Only its title takes the color.
  strip(t, color, title, words, actions = []) {
    return line(12).flex_none().w_full().px(12).py(10).rounded(radius.card).bg(t.tile).role("status")
      .child(v_flex().flex_1().min_w(0).gap(2).when(title, el => el.child(this.note(t, title, color, "control").font_medium()))
        .when(words, el => el.child(this.note(t, words, title ? t.secondary : color))))
      .children(actions);
  }
  working(t, words) {
    return line().flex_none().child(statusIcon(t, "working", { label: "Working" })).child(this.note(t, words, t.secondary, "control").flex_1());
  }
  commandBox(t, words) {
    return data(t, words, 12).id("agents-command").w_full().min_w(0).max_h(120).overflow_y_scroll().whitespace_normal().p(8)
      .rounded(radius.action).bg(t.backdrop).border_1().border_color(t.divider).text_color(t.text);
  }
  links(t, row, id) {
    return [["Website", row?.website], ["Source code", row?.repository]].filter(([, url]) => host(url))
      .map(([label, url], i) => smallButton(t, this, `${id}-link-${i}`, label, (_e, cx) => cx.open_url(url), "ghost", uiIcon(t, "external", 12, t.muted), { tip: url }));
  }

  // The pages that replace the list of agents while one is being added.
  render(t, cx) {
    const pad = this.owner.pageNarrow ? 16 : 32, list = this.view === "list";
    const title = { list: "Add an agent", confirm: this.known(this.picked)?.name || "Add an agent", custom: "Custom agent" }[this.view];
    const head = v_flex().w_full().gap(12)
      .child(line(0).child(smallButton(t, this, "agents-back", list ? "Agents" : "All agents", this.busy ? null : (_e, cx) => this.leave(cx), "ghost",
        uiIcon(t, "back", buttonSize.smallIcon), { tip: "Back (Esc)" }).ml(-8)))
      .child(line(12).w_full().child(text(t, title, "title", t.text).font_semibold().flex_1().min_w(0).truncate()).when(list, el => el.child(this.freshness(t))));
    const page = (el, ...children) => el.w_full().max_w(COLUMN + 2 * pad).px(pad).pt(24).children(children);
    const root = v_flex().id("agents-page").flex_1().min_h(0).min_w(0).items_center()
      .on_key_down((e, cx) => {
        if (e.key === "escape" && !this.busy) { cx.stop_propagation(); this.leave(cx); return; }
        const step = this.view === "list" && { down: 1, up: -1 }[e.key];
        if (!step) return;
        cx.stop_propagation();
        let at = this.at + step;
        while (this.rows[at]?.title) at += step;
        if (this.rows[at]) { this.at = at; this.scroll.scroll_to_item(at, "center"); cx.notify(); }
      });
    if (list) root.child(page(v_flex().flex_1().min_h(0).gap(16), head, this.browse(t)));
    else root.child(v_flex().id("agents-form").w_full().flex_1().min_h(0).overflow_y_scrollbar().items_center()
      .child(page(v_flex().flex_none().pb(32).gap(20), head, ...this.view === "confirm" ? this.confirm(t) : this.custom(t))));
    syncControls(this, cx);
    return root;
  }
  freshness(t) {
    const { registry } = this.list || {}, busy = Boolean(this.reading), at = ago(registry?.fetched_at);
    return line(4).flex_none().when(!busy && at, el => el.child(this.note(t, `Updated ${at}`)))
      .child(smallButton(t, this, "agents-refresh", busy ? "Updating the list" : "Refresh", (_e, cx) => this.refresh(cx), "ghost", null, { loading: busy, tip: "Update the list now" }));
  }
  browse(t) {
    const { list, rows } = this, query = this.input.search.value().trim(), problem = this.failed || list?.registry.error;
    const custom = button(t, this, "agents-custom", "Use a custom command", (_e, cx) => {
      this.view = "custom";
      this.error = null;
      this.input.name.focus();
      cx.notify();
    }, "ghost").ml(-12);
    const again = () => smallButton(t, this, "agents-again", "Try again", this.reading ? null : (_e, cx) => this.refresh(cx));
    const page = v_flex().w_full().flex_1().min_h(0).gap(12).child(v_flex().flex_none().gap(6)
      .child(input(t, this, "agents-search", { label: "Search agents", icon: "search" }))
      .child(this.note(t, "From the public ACP registry. Nothing is installed until you add an agent."))
      .when(problem && list?.agents.length, el => el.child(this.strip(t, t.attention, "",
        `Showing the list${list.registry.fetched_at ? ` from ${ago(list.registry.fetched_at)}` : " last read"}. ${problem}`, [again()]))));
    if (!list?.agents.length) page.child(v_flex().flex_1().items_center().justify_center().child(problem && !this.reading
      ? emptyState(t, { title: "The list of agents cannot be loaded", text: problem, action: again() })
      : this.working(t, "Loading the list of agents…").w(240)));
    else if (!rows.length) page.child(v_flex().flex_1().justify_center().child(emptyState(t, { icon: "search", title: `No agent matches “${query}”`, text: "Try another word, or use a custom command." })));
    else page.child(v_flex().id("agents-viewport").relative().flex_1().min_h(0).mx(-12).overflow_hidden()
      .on_size_change(({ height }, cx) => { if (height !== this.height) { this.height = height; cx.notify(); } })
      .child(v_virtual_list("agents-list", rows.length, rows.map(row => row.title ? HEADING : ROW), i => rows[i].id ? "a" + rows[i].id : "h" + rows[i].title,
        ({ start, end }) => rows.slice(start, end).map((about, i) => about.title ? this.heading(t, about) : this.row(t, about, start + i === this.at)))
        .w_full().h(Math.max(1, (this.height || 0) / (settings().zoom || 1))).flex_none().track_scroll(this.scroll)
        .on_item_click((key, cx) => { if (key[0] === "a") this.pick(rows.find(row => row.id === key.slice(1)), cx); }))
      .child(Scrollbar.vertical("agents-list").absolute().inset_0()));
    return page.child(line().flex_none().h(52).border_t_1().border_color(t.divider)
      .child(custom).child(div().flex_1())
      .when(list?.agents.length, el => el.child(this.note(t, `${rows.filter(row => !row.title).length} of ${list.agents.length}`))));
  }
  heading(t, { title }) { return line(0).h(HEADING).w_full().px(12).pb(4).items_end().child(this.note(t, title)); }
  // Rows of a lazy list take no handler. The list reports the click, the search field keeps the keyboard.
  row(t, about, on) {
    const off = !about.available && !about.added && !about.native;
    return row(t, this, "agents-row-" + about.id, { active: on, ring: false, height: ROW })
      .child(engineIcon(t, "acp:" + about.id, 20).when(off, el => el.opacity(0.6)))
      .child(rowTitle(t, about.name || about.id, off ? t.secondary : t.text).flex_none().max_w("45%"))
      .child(rowText(t, off ? about.reason || "Not available for this machine." : about.description || publisher(about) || "", off ? t.attention : t.muted).flex_1().min_w(0))
      .child(rowText(t, about.added ? "Added" : about.native ? "Built in" : about.version || "", about.added ? t.secondary : t.muted).flex_none());
  }

  fact(t, label, value) {
    return line(16).w_full().items_start().child(this.note(t, label, t.muted, "control").w(88).flex_none())
      .child((typeof value === "string" ? this.note(t, value, t.text, "control") : value).flex_1().min_w(0));
  }
  confirm(t) {
    const about = this.known(this.picked);
    if (!about) return [this.note(t, "This agent is no longer in the registry.", t.secondary, "control")];
    const by = publisher(about), local = this.local && about.local, name = about.name || about.id;
    const how = { binary: "A program, downloaded once per version", npx: "An npm package, run with npx", uvx: "A Python package, run with uvx" }[about.launch];
    const head = line(16).w_full().items_start().child(engineIcon(t, "acp:" + about.id, 40))
      .child(v_flex().flex_1().min_w(0).gap(4).child(this.note(t, about.description || name, t.text, "body")).child(data(t, about.version || "", 12).text_color(t.muted)));
    const facts = v_flex().w_full().gap(10)
      .child(this.fact(t, "Publisher", line(4).flex_wrap().child(this.note(t, by || "Not named", t.text, "control")).children(this.links(t, about, "agents-confirm"))))
      .when(about.license, el => el.child(this.fact(t, "License", about.license)));
    if (!about.native && about.available) facts.child(this.fact(t, "Account", "Its own. If it needs a sign-in or an API key, Director says so once it is added."));
    if (about.native) return [head, facts, this.note(t, `Director already runs ${name} in its own terminal, with full support. There is nothing to add.`, t.text, "control")];
    if (!about.available) return [head, facts, this.strip(t, t.attention, "Cannot run on this machine", about.reason || "")];
    if (about.local) facts.child(this.fact(t, "Use", line(0).child(segmented(t, this, "agents-use", { label: "Use", value: local ? "local" : "registry",
      options: [{ value: "registry", label: `Registry version ${about.version}` }, { value: "local", label: "The copy on this machine" }],
      onChange: value => { this.local = value === "local"; } }))));
    else if (how) facts.child(this.fact(t, "Install", how));
    if (!local && about.launch === "binary") facts.child(this.fact(t, "Checksum", about.checksum ? "Published. Each download is checked against it." : "Not published. Director remembers the first one it sees for a version."));
    const busy = this.busy?.label === "add";
    return [head, facts,
      v_flex().w_full().gap(6).child(this.note(t, "Director will run")).child(this.commandBox(t, local ? about.local : about.command || "")),
      this.strip(t, t.attention, "", local ? `Adding ${name} runs this program with your rights on this machine. It follows its own updates.`
        : `Adding ${name} runs code published by ${by || "someone the registry does not name"}, with your rights on this machine, now and at each update.`),
      ...(this.error ? [this.note(t, this.error.text, t.danger, "control").role("alert")] : []),
      this.actions(t, button(t, this, "agents-add", busy ? "Adding…" : `Add ${name}`, this.busy ? null : (_e, cx) => this.add(cx, "acp:" + about.id, ["add", about.id, ...(local ? ["--local"] : [])]), "primary"), busy)];
  }
  actions(t, main, busy) {
    return line().flex_wrap().child(main).child(button(t, this, "agents-cancel", "Cancel", busy ? null : (_e, cx) => this.leave(cx), "ghost"));
  }
  custom(t) {
    const busy = this.busy?.label === "add";
    const field = (key, label, hint, mono) => v_flex().w_full().gap(6).child(text(t, label, "control", t.text).font_medium())
      .child(input(t, this, "agents-field-" + key, { label, mono, error: this.error?.key === "custom" })).when(hint, el => el.child(this.note(t, hint)));
    return [this.note(t, "Any program that speaks the Agent Client Protocol, for example a private agent.", t.secondary, "control"),
      field("name", "Name"), field("command", "Command", "Runs exactly as written, without a shell: use full paths and quotes, not ~, $ or |.", true),
      this.strip(t, t.attention, "", "Adding it runs this command with your rights on this machine. It follows its own updates."),
      ...(this.error ? [this.note(t, this.error.text, t.danger, "control").role("alert")] : []),
      this.actions(t, button(t, this, "agents-add-custom", busy ? "Adding…" : "Add agent", this.busy ? null : (_e, cx) => this.addCustom(cx), "primary"), busy)];
  }

  // ── One added agent, on its own page in Settings ──
  // state: from the engine row, so it shows before the list has been read.
  status(t, key, name, acp) {
    const row = { ...acp, ...this.added(key) }, { version, latest, state, problem } = row, options = row.options || {};
    const busy = this.busy?.key === key ? this.busy.label : "", id = key.slice(4);
    const act = (slug, label, click, variant, off) => smallButton(t, this, "agents-" + slug, label, this.busy || off ? null : (_e, cx) => click(cx), variant);
    const check = (label, variant) => act("check", label, cx => this.check(cx, key), variant);
    const apply = (verb, ...args) => cx => this.run(cx, key, verb, [verb, id, ...args], { timeout: FIRST_START_MS });
    if (busy === "check") return this.working(t, `Starting ${name} once to see what it offers. The first start can take a few minutes.`);
    if (busy) return this.working(t, "Applying…");
    // A first start that failed says why instead of "not checked yet".
    if (state === "new" && this.error?.key === key) return this.strip(t, t.danger, "It did not start", this.error.text, [check("Check again")]);
    const ways = texts(options.sign_in).filter(m => m.id).map(m => m.name || m.id), allowed = this.owner.draft?.dev.engines;
    const meanwhile = version && version !== latest ? ` New devs run ${version} meanwhile.` : "";
    // hold names exactly what is shown and comes with the list: until then, nothing can be accepted unseen.
    const [color, title, words, actions] = {
      held: [t.attention, `Update ${latest || ""} needs your review`, `${problem || "Its publisher or download changed."}${meanwhile}`, [act("accept", "Accept update", apply("accept", "--hold", row.hold), "primary", !row.hold)]],
      failed: [t.danger, meanwhile ? `Update ${latest} failed` : "It did not start", `${problem || ""}${meanwhile}`.trim(), [act("retry", "Retry", apply("retry"))]],
      sign_in: [t.attention, "Sign-in needed", problem || (ways.length ? `It uses your own account or API key. Sign in opens a terminal with what it offers: ${ways.join(", ")}.`
        : "It uses your own account or API key, and offers no sign-in from here. Sign in with its own command in a terminal, then check again."),
      [...ways.length ? [act("sign-in", "Sign in", cx => this.signIn(cx, key, name), "primary")] : [], check("Check again")]],
      missing: [t.danger, "Cannot run on this machine", problem || "", [check("Check again")]],
      new: [t.text, "Not checked yet", "A check starts it once, without a task, to see its models and whether it needs sign-in.", [check("Check now", "primary")]],
    }[state] || [];
    const error = this.error?.key === key && this.strip(t, t.danger, "", this.error.text);
    const box = title ? this.strip(t, color, title, words, actions)
      : line().w_full().child(div().size(6).flex_none().rounded_full().bg(t.working))
        .child(this.note(t, `Ready${options.checked_at ? ` · checked ${ago(options.checked_at)}` : ""}${allowed && !allowed.includes(key) ? ". Turn on Allowed to use it in this project." : ""}`, t.secondary, "control").flex_1()).child(check("Check again", "ghost").mr(-8));
    return v_flex().w_full().gap(8).child(box).when(error, el => el.child(error));
  }
  // A basic engine's own page: what it depends on, and the ACP agent of the same product when there is one.
  basic(t, key, name) {
    const twins = this.twins(key), added = twins.find(row => row.added), unknown = !this.list?.agents.length;
    const limits = `Basic support needs ${name} to tell Herdr what it is doing. If its version never does, it cannot take a ticket.`;
    const go = (label, click) => [smallButton(t, this, "agents-twin", label, (_e, cx) => click(cx))];
    if (added) return this.strip(t, t.text, `Use ${added.name} over ACP instead`, `You already added it. It always shows its state and can offer models. ${limits}`,
      go("Open it", cx => this.owner.showAgent("acp:" + added.id, cx)));
    if (twins.length) return this.strip(t, t.text, "Better over ACP", `The registry has ${twins.map(row => row.name).join(" and ")}, which always shows its state and can offer models. ${limits}`,
      go("See it", cx => twins.length === 1 ? this.pick(twins[0], cx) : this.open(cx, key)));
    return this.strip(t, t.text, "", limits + (unknown ? " The ACP registry may have a better one." : ""), unknown ? go("Look for it", cx => this.open(cx, key)) : []);
  }
  // What belongs to the agent itself, whatever the project.
  about(t, key, name, acp, narrow, isDefault) {
    const row = this.added(key), id = key.slice(4), known = this.known(id), busy = Boolean(this.busy), { version, latest } = { ...acp, ...row };
    const box = v_flex().w_full().child(text(t, "In every project", "section", t.text).font_semibold().pb(4));
    if (!row) return box.child(this.failed ? this.note(t, this.failed, t.danger) : this.note(t, "Loading…"));
    const set = (...args) => cx => this.run(cx, key, "set", ["set", id, ...args]);
    const source = { local: "Your copy on this machine", custom: "Your command" }[row.source] || "From the registry";
    const rows = [settingRow(t, { label: "Version", hint: `${source}${latest && version && latest !== version ? ` · ${latest} available` : ""}`, narrow,
      control: version ? data(t, version, 12).text_color(t.text) : this.note(t, "Known after the first check") })];
    if (row.source === "registry") rows.push(settingRow(t, { label: "Update automatically", narrow,
      hint: row.follow !== false ? "Each new dev starts on the latest version in the registry. Running devs keep theirs." : `Stays on ${version || "the last version that worked"}.`,
      control: toggle(t, "agents-follow", "Update automatically", row.follow !== false, (value, cx) => set("--follow", value ? "yes" : "no")(cx), busy, true) }));
    if (known?.local || row.source === "local") rows.push(settingRow(t, { label: "Use", narrow, control: segmented(t, this, "agents-source", { label: "Use", value: row.source, disabled: busy,
      options: [{ value: "registry", label: "Registry version" }, { value: "local", label: "The copy on this machine" }], onChange: (value, cx) => set("--source", value)(cx) }) }));
    const command = row.source === "local" ? known?.local : row.command || known?.command;
    const waits = row.source === "registry" && row.latest && row.latest !== row.version; // the registry's command is the next one
    if (command) rows.push(v_flex().w_full().gap(8).py(12).child(text(t, waits ? "The update runs" : "Runs", "control", t.text).font_medium()).child(this.commandBox(t, command)));
    const links = this.links(t, known, "agents-about");
    if (links.length) rows.push(settingRow(t, { label: "Publisher", hint: publisher(known) || "Not named", narrow, control: line(4).children(links) }));
    if (this.removing === key) rows.push(settingRow(t, { label: `Remove ${name} from every project?`, hint: "Its downloads are deleted. Teammates set to it will need another agent.", narrow,
      control: line(8).child(button(t, this, "agents-remove-no", "Keep", (_e, cx) => { this.removing = null; cx.notify(); }, "ghost"))
        .child(button(t, this, "agents-remove-yes", "Remove", busy ? null : (_e, cx) => this.run(cx, key, "rm", ["rm", id]), "danger-solid")) }));
    else rows.push(settingRow(t, { label: "Remove", hint: isDefault ? "Choose another default agent first." : `Takes ${name} out of Director, in every project.`, narrow,
      control: button(t, this, "agents-remove", "Remove", busy || isDefault ? null : (_e, cx) => { this.removing = key; cx.notify(); }, "danger") }));
    return box.child(settingGroup(t, null, rows));
  }
}
