/*
 * The Team page: the project's named teammates (who does the work). Settings → Dev team keeps the rules, this page
 * only reads them. Every change goes through director-team, which owns the private file. See CONTRACT.md, "Team".
 * Keep one TeamPart per Board tab. Call poll(cx) every 500 ms while the page shows (it reads the files every 2 s and
 * runs the command only when one changed), render(t, cx, { work, rules }) and close().
 * Cards, headers and tickets only need a name and a picture: they call readTeam(root) with their own poll, then teammate().
 */
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, Popup, ScrollHandle, Textarea, TextareaState } from "gpui-base";
import { createHash } from "crypto";
import { appHome, exec, pickFiles, readTextFile, settings } from "herdr";
import { buttonSize, radius, type } from "./director.js";
import { activitySignal, avatar, avatarColor, avatarColors, avatarFile, avatarIds, badge, button, card, chip, countPill, directorIcon, emptyState, engineIcon, hover, iconButton, initControls, menuList, pressable, releaseControls, sectionLabel, settingRow, smallButton, syncControls, text, titleLines, toggle, transition } from "./components.js";

const POLL_MS = 2000;
const LIMITS = { name: 24, role: 40, focus: 300, instructions: 4000 };
export const MAX_MEMBERS = 24, MAX_AGENTS = 6;
const NARROW = 760, DRAWER = 480, CARD_MIN = 280, GAP = 16, PAGE = 1360; // PAGE: as wide as Decisions
// An older director-dev has no "supports": only the agents it runs fully take a model and an effort.
const supports = (engine, what) => engine?.supports ? engine.supports[what] === true : engine?.support === "full";
const message = e => String(e?.message ?? e).slice(0, 240);
const length = text => [...text].length;

// Short enough to read at a glance: focus tells the lead what to hand over, instructions tell the teammate how to work.
export const ROLES = [
  ["Frontend", "Screens, components, forms and accessibility.",
    "Reuse the project's components before adding one. Check each screen at a narrow and a wide width, with the keyboard, in light and dark. Attach a screenshot to your report."],
  ["Backend", "APIs, data models, jobs and integrations.",
    "Validate input at the edges and keep errors explicit. Make data changes safe to run twice. Cover the main path and the failures with tests."],
  ["Full-stack", "Features that go from the data to the screen.",
    "Start with the smallest version that works end to end, then refine it. Keep the server and the client in step, and test both sides."],
  ["Designer", "Layout, wording, visual polish and usability.",
    "Look at the result in a real window before you say it is done. Remove before you add. Keep labels short and plain, and say what you changed and why."],
  ["Tester", "Reproducing bugs, test plans and missing tests.",
    "Reproduce the problem first and write a test that fails. Try empty, long and unexpected values. Report what you could not check."],
  ["Reviewer", "Reading changes for bugs, risks and needless complexity.",
    "Read the whole change and the code around it. Report only real problems, with the file, the line and what goes wrong. Do not rewrite code unless asked."],
  ["Writer", "Documentation, guides, release notes and interface text.",
    "Write for someone who sees this for the first time. Use short sentences and real examples. Run every command you document."],
  ["Researcher", "Exploring options, reading docs and comparing solutions.",
    "Do not change code. Give a recommendation first, then the evidence with its sources. Say what is certain, likely or unknown."],
  ["DevOps", "Builds, CI, deployments and tooling.",
    "Prefer small, reversible changes. Never print or store secrets. Say how to check the change and how to undo it."],
  ["Security", "Permissions, secrets, input handling and dependencies.",
    "Think like an attacker, then explain like a colleague. Rank findings by real impact, show how each one happens and propose the smallest fix."],
].map(([role, focus, instructions]) => ({ role, focus, instructions }));
// Who takes the tickets, for the whole project: [value, name, what happens].
const ASSIGN = [
  ["team", "Team only", "Every new dev is one of your teammates. Nobody else is started."],
  ["both", "Team and lead", "The lead gives a ticket to a teammate who fits, else to a dev without a name."],
  ["lead", "Lead decides", "The lead picks the agents itself. Your teammates get no new ticket."],
];
// How many tickets one teammate can take at once: [reusable, name, what happens].
const REUSE = [
  [false, "Unique", "One ticket at a time."],
  [true, "Reusable", "Several tickets at once, one dev for each."],
];
const preset = role => ROLES.find(item => item.role === role);

// Made in one click on an empty page.
const ready = (name, role, id, color) => ({ name, ...preset(role), avatar: { kind: "preset", id, color: avatarColors.find(c => c[0] === color)[1] } });
export const READY_TEAMS = [
  { id: "product", title: "Product trio", hint: "Design, build and ship features.",
    members: [ready("Mia", "Designer", "fox", "Coral"), ready("Sam", "Frontend", "cat", "Blue"), ready("Noa", "Backend", "bear", "Green")] },
  { id: "quality", title: "Quality squad", hint: "Find what breaks before your users do.",
    members: [ready("Ada", "Tester", "owl", "Violet"), ready("Kit", "Reviewer", "penguin", "Teal"), ready("Rio", "Security", "robot", "Slate")] },
  { id: "solo", title: "Solo helper", hint: "One generalist for everything.",
    members: [ready("Zoe", "Full-stack", "rabbit", "Amber")] },
];

// ── The file, shared by every view of this process ──
const teams = new Map();
const dataDir = () => `${appHome()}/data/director`;
export const teamPath = root => `${dataDir()}/team/${createHash("sha256").update(root).digest("hex")}.json`;
const words = value => typeof value === "string" ? value : "";

export function parseTeam(source) {
  const file = JSON.parse(source);
  if (!Array.isArray(file?.members)) throw new Error("invalid team");
  const known = file.members.filter(m => words(m?.id) && words(m.name));
  const gone = Array.isArray(file.retired) ? file.retired : Object.entries(file.retired || {}).map(([id, value]) =>
    ({ id, name: value?.name ?? value }));
  const byId = new Map(gone.filter(m => words(m?.id) && words(m.name)).map(m => [m.id, { id: m.id, name: m.name, retired: true }]));
  for (const m of known) byId.set(m.id, m);
  return { revision: file.revision, lead: file.lead || {}, members: known, byId };
}

// Herdr draws nothing for a picture that is gone: mark it, so its circle shows the initials.
const markLost = people => Promise.all(people.map(async who => {
  const file = avatarFile(who?.avatar);
  // null means absent. A picture is not text, so reading one that exists fails.
  if (file && await readTextFile(`${appHome()}/${file}`).catch(() => "") === null) who.avatar.lost = true;
}));

// Resolves with the team now in place, or null. A caller redraws when it differs from the one it drew.
export async function readTeam(root) {
  const last = teams.get(root);
  let source;
  try { source = await readTextFile(teamPath(root)); } catch { return last?.team ?? null; }
  if (last && last.source === source) return last.team;
  let team = null;
  try { team = source == null ? null : parseTeam(source); } catch { return last?.team ?? null; } // half written: next poll
  if (team) await markLost([team.lead, ...team.members]);
  teams.set(root, { source, team });
  return team;
}
export const teamOf = root => teams.get(root)?.team ?? null;
// Who a ticket or a terminal names. An id that came with a clone has no teammate here: show it as it is.
export const teammate = (root, id) => typeof id === "string" && id ? teamOf(root)?.byId.get(id) ?? { id, name: id, unknown: true } : null;

export async function teamCommand(root, args, run = exec) {
  const r = await run("env", [`HERDR_APP_HOME=${appHome()}`, "python3", `${appHome()}/mods/director/bin/director-team`,
    "--root", root, ...args], { timeout: 15000 });
  if (r?.code === 0) return r.stdout;
  // argparse prints its usage first and Python its traceback: the last line says what went wrong.
  const error = new Error((r?.stderr || "").trim().split("\n").at(-1).replace(/^director-team(?: \w+)?: (?:error: )?/, "")
    || `director-team stopped with code ${r?.code}.`);
  error.code = r?.code;
  throw error;
}

// ── A teammate as the form edits it: every field is a string or a boolean ──
const DRAFTS = "data/director/team-drafts";
const imageDir = () => `${dataDir()}/team/images/`;
export function avatarArg(pic) {
  if (pic?.kind === "preset") return `preset:${pic.id}:${pic.color}`;
  if (pic?.kind === "image") return "image:" + (pic.path || imageDir() + pic.file);
  return "none";
}
// The list is saved whole, so the form compares it as one text.
const agentsJson = agents => JSON.stringify((Array.isArray(agents) ? agents : []).filter(a => words(a?.engine))
  .map(a => ({ engine: a.engine, model: words(a.model), effort: words(a.effort) })));
export const memberFields = m => ({ name: words(m?.name), role: words(m?.role), focus: words(m?.focus), instructions: words(m?.instructions),
  avatar: avatarArg(m?.avatar), agents: agentsJson(m?.agents), active: m?.active !== false, reusable: m?.reusable === true });
const FIELD_LABEL = { name: "name", role: "role", focus: "what to give them", instructions: "how they work", avatar: "picture",
  agents: "agents", active: "gets work", reusable: "tickets at once" };

export function memberArgs(fields, base) {
  const args = [];
  for (const [key, value] of Object.entries(fields)) {
    if (base ? value === base[key] : key === "name" || ["", "none", "[]", key === "active"].includes(value)) continue;
    if (typeof value === "boolean") args.push(...(base ? ["--" + key, value ? "yes" : "no"] : [key === "active" ? "--inactive" : "--" + key]));
    else args.push(`--${key}=${value}`);
  }
  return args;
}
export function memberError({ name, role, focus, instructions }, others = []) {
  const n = name.trim();
  if (!n) return ["name", "Give your teammate a name."];
  if (length(n) > LIMITS.name) return ["name", `Keep the name to ${LIMITS.name} characters or fewer.`];
  if (others.some(m => m.name.toLowerCase() === n.toLowerCase())) return ["name", `${n} is already on this team. Choose another name.`];
  if (!role.trim()) return ["role", "Choose a role, or write your own."];
  if (length(role.trim()) > LIMITS.role) return ["role", `Keep the role to ${LIMITS.role} characters or fewer.`];
  if (length(focus) > LIMITS.focus) return ["focus", `Keep “What to give them” to ${LIMITS.focus} characters or fewer.`];
  if (length(instructions) > LIMITS.instructions) return ["instructions", `Keep “How they work” to ${LIMITS.instructions} characters or fewer.`];
  return null;
}
export function freeName(name, members) {
  const used = new Set(members.map(m => m.name.toLowerCase()));
  for (let n = 2; ; n++) {
    const next = [...name].slice(0, LIMITS.name - String(n).length - 1).join("").trimEnd() + " " + n;
    if (!used.has(next.toLowerCase())) return next;
  }
}

// What a teammate is doing now, from one of their live terminals and its ticket.
export function doing(member, work) {
  const on = work && (work.ticket || work.slug);
  if (work?.state === "working") return { state: "working", label: on ? `Working on ${on}` : "Working" };
  if (work?.state === "blocked") return { state: "blocked", label: on ? `Needs the lead · ${on}` : "Needs the lead" };
  const [state, label] = member.active === false ? ["off", "Off"] : ["idle", "Idle"];
  return { state, label: on ? `${label} · ${on}` : label }; // a dev at rest still holds its ticket
}

// With several devs, each line says which one it is.
const devLine = (member, dev, devs) => (devs.length > 1 && dev.number ? `Dev ${String(dev.number).padStart(2, "0")} · ` : "") + doing(member, dev).label;

// The system picker and a drop can hand over anything. Say what is wrong before the person saves, and cut a photo to
// a square: GPUI cannot crop one into a circle. Without a tool for that, the whole picture shows. The copy sits in
// Director's private data, the only place image() reads. director-team takes its own on save, so old ones go here.
const PREPARE_IMAGE = `import json, os, shutil, struct, subprocess, sys, tempfile, time
def done(**out): print(json.dumps(out)); sys.exit()
path, folder = sys.argv[1:]
try:
    size = os.path.getsize(path)
    with open(path, "rb") as f: head = f.read(16)
except OSError: done(error="Director cannot read this file.")
if not (head.startswith(b"\\x89PNG\\r\\n\\x1a\\n") or head.startswith(b"\\xff\\xd8\\xff") or (head[:4] == b"RIFF" and head[8:12] == b"WEBP")):
    done(error="Choose a PNG, JPEG or WebP picture.")
if size > 5 * 1024 * 1024: done(error="This picture is %.1f MB. The limit is 5 MB." % (size / 1e6))
os.makedirs(folder, mode=0o700, exist_ok=True)
for name in os.listdir(folder):
    old = os.path.join(folder, name)
    if time.time() - os.path.getmtime(old) > 3600: os.unlink(old)
def new(suffix):
    fd, out = tempfile.mkstemp(suffix=suffix, dir=folder)
    os.close(fd)
    return out
out = new(".png")
def run(*args): return subprocess.run(args, capture_output=True, text=True, timeout=8, check=True).stdout
try:
    if shutil.which("sips"):
        info = run("sips", "-g", "pixelWidth", "-g", "pixelHeight", path).split()
        side = min(int(info[info.index(key) + 1]) for key in ("pixelWidth:", "pixelHeight:"))
        run("sips", "-s", "format", "png", "-c", str(side), str(side), path, "--out", out)
        if side > 512: run("sips", "-z", "512", "512", out)
    elif shutil.which("magick"):
        run("magick", path, "-auto-orient", "-resize", "512x512^", "-gravity", "center", "-extent", "512x512", out)
    with open(out, "rb") as f: width, height = struct.unpack(">II", f.read(24)[16:])
    if width == height > 0: done(path=out)
except (OSError, ValueError, struct.error, subprocess.SubprocessError): pass
os.unlink(out)
out = new(".png" if head[:4] == b"\\x89PNG" else ".webp" if head[:4] == b"RIFF" else ".jpg")
shutil.copyfile(path, out)
done(path=out)`;

export class TeamPart {
  // owner: the Herdr view this page is drawn in. root: the main checkout.
  constructor(root, owner) {
    Object.assign(this, { root, owner, team: null, error: null, form: null, saving: false });
  }

  static loading(t) { return div().p(24).text_size(type.control).text_color(t.muted).child("Loading your team…"); }

  init(cx) {
    this.scroll = ScrollHandle.new();
    initControls(this, cx, ["s-teammate-effort"], true);
  }
  close() {
    this.closeForm();
    if (!this.directorFocus) return;
    releaseControls(this);
    this.scroll.release();
    this.directorFocus = this.scroll = null;
  }
  // A project switch waits for this, as it waits for an open ticket.
  get busy() { return Boolean(this.saving || (this.form && this.dirty)); }

  poll(cx) {
    if (!this.directorFocus) this.init(cx);
    const now = Date.now();
    if (this.reading || this.saving || (this.lastAt != null && now - this.lastAt < POLL_MS)) return;
    this.lastAt = now;
    this.reading = true;
    cx.spawn(async cx => {
      try {
        // allowed and problem also depend on Settings and on the installed agents.
        const files = await Promise.all([teamPath(this.root), ...["state.json", "config.json", "agents.json", "acp/agents.json"].map(name => `${dataDir()}/${name}`)]
          .map(path => readTextFile(path).catch(() => undefined)));
        const seen = JSON.stringify(files);
        if (seen !== this.seen) await this.load(cx, seen);
      } finally { this.reading = false; }
      if (!this.others) await this.loadOthers(cx);
    });
  }
  async load(cx, seen = null) {
    const writes = this.writes;
    try {
      const file = JSON.parse(await teamCommand(this.root, ["list", "--json"]));
      if (!Array.isArray(file?.members)) throw new Error("The team file is not readable.");
      await markLost([file.lead, ...file.members]);
      if (writes !== this.writes) return; // a save started while this read was in flight
      this.team = file;
      this.error = null;
      this.seen = seen;
      if (this.form) this.mergeForm(file);
      await readTeam(this.root);
    } catch (e) {
      this.error = message(e);
      this.seen = seen; // the same files give the same answer: wait for a change or Retry
    }
    cx.notify();
  }
  async loadOthers(cx) {
    this.others = [];
    try {
      const found = JSON.parse(await teamCommand(this.root, ["teams", "--json"]));
      this.others = (Array.isArray(found) ? found : found?.teams || []).filter(team => words(team?.root) && team.root !== this.root && team.members > 0);
    } catch {} // an offer, never an error
    if (this.others.length) cx.notify();
  }

  // Everything that writes. Nothing else is read or drawn as saved until the command has answered.
  write(cx, action) {
    if (this.saving) return;
    this.saving = true;
    this.writes = (this.writes || 0) + 1;
    this.failed = this.notice = null;
    cx.notify();
    cx.spawn(async cx => {
      try { await action(cx); } catch (e) { this.failed = message(e); }
      this.saving = false;
      await this.load(cx);
      cx.notify();
    });
  }

  // ── Form ──
  get members() { return this.team?.members || []; }
  member(id) { return this.members.find(m => m.id === id); }
  get draft() {
    const f = this.form;
    return { ...Object.fromEntries(["name", "role", "focus", "instructions"].map(key => [key, f.input[key]?.value() ?? f.base[key]])),
      avatar: avatarArg(f.avatar), agents: agentsJson(f.agents), active: f.active, reusable: f.reusable };
  }
  get dirty() {
    const draft = this.draft, { base, blank } = this.form;
    return Object.keys(base).some(key => draft[key] !== (blank || base)[key]);
  }
  // Never drop typed text for another click.
  held(cx) {
    if (!this.form || !this.dirty) return false;
    this.form.hold = `Save or cancel your changes${this.form.name ? " to " + this.form.name : ""} first.`;
    cx.notify();
    return true;
  }
  // { member } edits, { copy } starts from a teammate's values, { lead: true } edits the lead's name and picture.
  startForm({ member, copy, lead } = {}, cx) {
    if (this.saving || this.held(cx)) return;
    this.closeForm();
    this.menu = this.importing = null;
    const source = lead ? this.team.lead : member || copy, base = memberFields(source);
    if (copy) base.name = freeName(copy.name, this.members);
    const form = this.form = { lead: Boolean(lead), id: member?.id ?? null, name: member?.name, base, avatar: source?.avatar ?? null,
      // A copy is worth saving as it is, and nothing typed is lost by closing it.
      blank: member || lead ? null : { ...base }, agents: JSON.parse(base.agents), openAgent: null,
      active: base.active, reusable: base.reusable, conflicts: new Set(), scroll: ScrollHandle.new(), input: {} };
    const input = (key, state) => { form.input[key] = state; state.on("change", (_e, cx) => { form.error = form.hold = null; cx.notify(); }); };
    input("name", InputState.new({ placeholder: lead ? "Tech lead" : "e.g. Mia", value: base.name }));
    form.input.name.on("submit", (_e, cx) => this.submit(cx));
    if (!lead) {
      input("role", InputState.new({ placeholder: "Or write your own", value: base.role }));
      form.input.role.on("submit", (_e, cx) => this.submit(cx));
      input("focus", TextareaState.new({ placeholder: "What the lead should hand over to them", value: base.focus, rows: 3 }));
      input("instructions", TextareaState.new({ placeholder: "How they should work: habits, checks, what to avoid", value: base.instructions, rows: 6 }));
    }
    form.input.name.focus();
    if (!this.reducedMotion) cx.timer.after(32, cx => { if (this.form === form) { form.entered = true; cx.notify(); } });
    cx.notify();
  }
  closeForm() {
    const form = this.form;
    if (!form) return;
    for (const state of Object.values(form.input)) { state.blur(); state.release(); }
    form.scroll.release();
    this.form = null;
  }
  leave(cx) {
    const back = this.form?.lead ? "team-lead" : this.form?.id ? "team-card-" + this.form.id : "team-add";
    this.closeForm();
    this.importing = this.failed = null;
    this.directorFocus.get(back)?.focus();
    cx.notify();
  }
  escape(cx) {
    if (this.saving) return;
    if (this.form && this.dirty) {
      const state = JSON.stringify(this.draft);
      if (state !== this.form.discard) { this.form.discard = state; cx.notify(); return; }
    }
    this.leave(cx);
  }
  // The file changed while the form is open: follow the fields left alone, keep the draft of the others and say so.
  mergeForm(file) {
    const form = this.form, now = form.lead ? file.lead : file.members.find(m => m.id === form.id);
    if (!form.lead && form.id && !now) {
      form.id = null;
      form.blank = null;
      form.error = ["name", `${form.name} was removed meanwhile. Save to add them again.`];
      return;
    }
    if (!now && !form.lead) return;
    const next = memberFields(now), draft = this.draft;
    for (const [key, value] of Object.entries(next)) {
      if (value === form.base[key]) continue;
      if (draft[key] === form.base[key]) {
        if (form.input[key]) form.input[key].set_value(value);
        else if (key === "avatar") form.avatar = now?.avatar ?? null;
        else if (typeof value === "boolean") form[key] = value;
        else form.agents = JSON.parse(value);
      } else if (draft[key] !== value) form.conflicts.add(key);
      form.base[key] = value;
    }
  }
  choosePreset(item, cx) {
    const { input } = this.form;
    input.role.set_value(item.role);
    for (const key of ["focus", "instructions"]) {
      const value = input[key].value().trim();
      if (!value || ROLES.some(role => role[key] === value)) input[key].set_value(item[key]);
    }
    cx.notify();
  }
  useImage(paths, cx) {
    const form = this.form;
    if (!form || !paths?.length) return;
    if (paths.length > 1) { form.pictureError = "Drop one picture at a time."; cx.notify(); return; }
    cx.spawn(async cx => {
      let error, path;
      try { ({ error, path } = JSON.parse((await exec("python3", ["-I", "-c", PREPARE_IMAGE, paths[0], `${appHome()}/${DRAFTS}`],
        { timeout: 20000 })).stdout)); }
      catch { error = "Director cannot read this file."; }
      if (this.form !== form) return;
      form.pictureError = error;
      if (path) form.avatar = { kind: "image", path, preview: `${DRAFTS}/${path.split("/").pop()}` };
      cx.notify();
    });
  }
  pickImage(cx) {
    const form = this.form;
    cx.spawn(async cx => {
      try { this.useImage(await pickFiles({ prompt: "Use picture" }), cx); }
      catch (e) { if (this.form === form) { form.pictureError = `Could not open the file picker: ${message(e)}`; cx.notify(); } }
    });
  }

  submit(cx) {
    const form = this.form;
    if (!form || this.saving) return;
    const error = form.lead ? length(this.draft.name.trim()) > LIMITS.name && ["name", `Keep the name to ${LIMITS.name} characters or fewer.`]
      : memberError(this.draft, this.members.filter(m => m.id !== form.id));
    if (error) {
      form.error = error;
      form.input[error[0]].focus();
      cx.notify();
      return;
    }
    const existing = form.lead || form.id;
    if (existing && !this.dirty) return this.leave(cx);
    const overwrite = form.conflicts.size > 0; // the person has read the warning and pressed Save again
    this.write(cx, async cx => {
      // The revision covers the whole file. When another teammate changed, only the revision was old: send it again.
      for (let turn = 0; ; turn++) {
        const draft = this.draft;
        for (const key of ["name", "role"]) draft[key] = draft[key].trim();
        const target = form.lead ? ["lead"] : form.id ? ["set", form.id] : ["add"];
        const args = memberArgs(draft, form.lead || form.id ? form.base : null);
        const revision = this.team.revision;
        try {
          await teamCommand(this.root, [...target, ...args, "--json",
            ...(target[0] === "add" ? ["--", draft.name] : ["--if-revision", String(revision)])]);
          break;
        } catch (e) {
          if (e.code !== 4 || !existing || turn > 2) throw e;
          const file = JSON.parse(await teamCommand(this.root, ["list", "--json"]));
          if (file.revision === revision) throw e; // refused for another reason
          const before = form.conflicts.size;
          this.team = file;
          this.mergeForm(file);
          if (!form.id && !form.lead) return;
          if (form.conflicts.size > (overwrite ? before : 0)) return; // the drawer now names what changed
        }
      }
      if (this.form === form) this.leave(cx);
    });
  }
  change(cx, args) {
    this.menu = null;
    this.write(cx, () => teamCommand(this.root, [...args, "--json"]));
  }
  move(id, step, cx) {
    const at = this.members.findIndex(m => m.id === id), before = this.members[at + (step < 0 ? -1 : 2)];
    this.change(cx, ["move", id, ...(before ? ["--before", before.id] : ["--last"])]);
  }
  remove(cx) {
    const { id } = this.form;
    this.write(cx, async cx => {
      await teamCommand(this.root, ["rm", id, "--json"]);
      if (this.form?.id === id) this.leave(cx);
    });
  }
  createTeam(team, cx) {
    this.write(cx, async () => {
      let done = 0;
      try {
        for (const m of team.members) {
          await teamCommand(this.root, ["add", ...memberArgs(memberFields(m)), "--json", "--", m.name]);
          done++;
        }
      } catch (e) { throw done ? new Error(`Added ${done} of ${team.members.length} teammates. ${message(e)}`) : e; }
    });
  }

  // ── Import ──
  startImport(cx) {
    if (this.held(cx)) return;
    this.closeForm();
    this.importing = {};
    cx.notify();
    if (this.others.length === 1) this.openSource(this.others[0], cx);
  }
  openSource(source, cx) {
    const state = this.importing = { source, picked: new Set() };
    cx.notify();
    cx.spawn(async cx => {
      try {
        state.members = JSON.parse(await teamCommand(source.root, ["list", "--json"])).members;
        await markLost(state.members);
        for (const m of state.members) if (!this.taken(m)) state.picked.add(m.id);
      } catch (e) { state.error = message(e); }
      if (this.importing === state) cx.notify();
    });
  }
  taken(m) { return this.members.some(own => own.name.toLowerCase() === m.name.toLowerCase()); }
  importPicked(cx) {
    const { source, picked } = this.importing;
    this.write(cx, async () => {
      const out = JSON.parse(await teamCommand(this.root, ["import", "--from", source.root, "--json", ...picked]) || "{}");
      this.importing = null;
      const skipped = Array.isArray(out?.skipped) ? out.skipped.map(m => m?.name ?? m) : [];
      if (skipped.length) this.notice = `Not imported, the name is already used: ${skipped.join(", ")}.`;
    });
  }

  // ── Drawing ──
  render(t, cx, { work = () => [], rules = null } = {}) {
    this.reducedMotion = t.reducedMotion;
    const root = v_flex().id("team-page").relative().size_full().min_h(0).min_w(0).overflow_hidden()
      .bg(t.backdrop).text_color(t.text).font_family(t.type.ui).text_size(type.control)
      .on_size_change(({ width }, cx) => {
        const logical = Math.round(width / (settings().zoom || 1));
        if (this.width !== logical) { this.width = logical; cx.notify(); }
      });
    if (!this.team) return root.child(this.error
      ? emptyState(t, "Your team cannot be read", this.error, button(t, this, "team-retry", "Try again", (_, cx) => this.retry(cx)))
      : TeamPart.loading(t));
    const width = this.width || 960, open = Boolean(this.form || this.importing), narrow = width < NARROW;
    const side = Math.min(DRAWER, Math.round(width * 0.5));
    const page = open && narrow ? null : this.page(t, width - (open ? side : 0), work, rules);
    const drawer = open && v_flex().id("team-drawer").flex_none().min_h(0).min_w(0).overflow_hidden().bg(t.panel)
      .when(narrow, el => el.size_full()).when(!narrow, el => el.w(side).border_l_1().border_color(t.stroke))
      .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); this.escape(cx); } })
      .child(this.form ? this.editor(t, cx, rules, narrow ? width : side) : this.importer(t));
    if (drawer && !narrow && this.form && !t.reducedMotion)
      transition(t, drawer.relative().left(this.form.entered ? 0 : side), "left", "drawer");
    root.child(h_flex().size_full().min_h(0).min_w(0).items_stretch().when(page, el => el.child(page)).when(drawer, el => el.child(drawer)));
    syncControls(this, cx);
    return root;
  }
  retry(cx) {
    this.error = this.seen = this.lastAt = null;
    cx.notify();
    this.poll(cx);
  }

  page(t, width, work, rules) {
    // Same margins and header as the Decisions page.
    const pad = width < 260 ? 4 : width < 480 ? 8 : 16, inner = Math.min(width, PAGE) - pad * 2;
    const columns = Math.max(1, Math.floor((inner + GAP) / (CARD_MIN + GAP)));
    const size = Math.floor((inner - GAP * (columns - 1)) / columns);
    const full = this.members.length >= MAX_MEMBERS;
    const actions = h_flex().flex_none().max_w("100%").gap(8).items_center().flex_wrap()
      .when(this.others?.length > 0, el => el.child(button(t, this, "team-import", "Import from a project…",
        this.saving || full ? null : (_, cx) => this.startImport(cx))))
      .child(button(t, this, "team-add", "Add teammate", this.saving || full ? null : (_, cx) => this.startForm({}, cx), "primary",
        directorIcon(t, "plus", t.ink)).tooltip(full ? `A team has up to ${MAX_MEMBERS} teammates` : "Add a teammate"));
    const body = v_flex().w(inner).gap(GAP)
      .child(h_flex().id("team-header").items_center().justify_between().gap(12).flex_wrap().pt(24).pb(8)
        .child(v_flex().min_w(0).gap(4)
          .child(h_flex().gap(8).items_center().child(div().text_size(type.title).font_bold().child("Team"))
            .when(this.members.length > 0, el => el.child(countPill(t, this.members.length))))
          .child(div().text_color(t.secondary).whitespace_normal()
            .child((this.members.length && this.team.assign === "lead" ? "Your team is waiting: the lead picks the agents itself for now."
              : "Your lead picks from this team when it hands out work.") + (full ? ` A team has up to ${MAX_MEMBERS} teammates.` : ""))))
        .child(actions));
    const strip = (id, value, color, clear) => h_flex().gap(8).items_center().px(12).py(8).rounded(radius.action).bg(color + "18")
      .child(div().flex_1().min_w(0).whitespace_normal().text_color(color).child(value))
      .child(iconButton(t, this, id, directorIcon(t, "close"), "Dismiss", (_, cx) => { clear(); cx.notify(); }));
    if (this.failed && !this.form) body.child(strip("team-dismiss-error", this.failed, t.danger, () => { this.failed = null; }));
    if (this.error) body.child(strip("team-dismiss-read", `Showing the last team read. ${this.error}`, t.attention, () => { this.error = null; }));
    if (this.notice) body.child(strip("team-dismiss-notice", this.notice, t.attention, () => { this.notice = null; }));
    if (this.members.length) body.child(this.assignChoice(t, inner));
    body.child(this.leadCard(t, inner, rules));
    if (!this.members.length) body.child(this.welcome(t, inner));
    else {
      for (let i = 0; i < this.members.length; i += columns) body.child(h_flex().gap(GAP).items_stretch()
        .children(this.members.slice(i, i + columns).map(m => this.memberCard(t, m, size, work(m.id), rules))));
    }
    return v_flex().id("team-scroll").flex_1().min_w(0).min_h(0).track_scroll(this.scroll).overflow_y_scrollbar()
      .child(v_flex().flex_none().items_center().px(pad).pb(pad).child(body));
  }

  leadCard(t, width, rules) {
    const lead = this.team.lead || {}, id = "team-lead", wide = width >= 720;
    const agent = rules?.lead && h_flex().min_w(0).gap(8).items_center()
      .child(engineIcon(t, rules.lead.engine, 18))
      .child(div().min_w(0).truncate().text_color(t.text).child(rules.lead.label));
    const el = (wide ? h_flex().items_center() : v_flex()).id(id).flex_none().w(width).min_w(0).gap(16).p(16).rounded(radius.card)
      .bg(t.panel).border_1().border_color(this.form?.lead ? t.action : t.stroke);
    hover(t, el, this, id, t.hover, radius.card);
    pressable(t, this, el, id, (_, cx) => this.startForm({ lead: true }, cx), "Edit the lead's name and picture", radius.card)
      .child(h_flex().flex_1().min_w(0).gap(16).items_center()
        .child(avatar(t, { id: "lead", name: lead.name || "Tech lead", avatar: lead.avatar }, 56))
        .child(v_flex().min_w(0).gap(4)
          .child(h_flex().min_w(0).gap(8).items_center()
            .child(div().min_w(0).truncate().text_size(type.section).font_semibold().child(lead.name || "Tech lead"))
            .child(directorIcon(t, "lead", t.action, 18)))
          .child(div().text_color(t.secondary).whitespace_normal().child(lead.name ? "Tech lead · splits the work and reviews it" : "Splits the work and reviews it. Click to give them a name."))));
    return el.child(h_flex().flex_none().max_w("100%").gap(12).items_center()
      .when(agent, row => row.child(agent))
      .child(this.settingsLink(t, "team-lead-settings", "Edit in Settings")));
  }
  settingsLink(t, id, label) {
    return smallButton(t, this, id, label, (_, cx) => { cx.stop_propagation(); this.owner.openSettings(); }, "ghost")
      .text_color(t.action).font_normal().px(0);
  }

  // One choice among a few, each with its line of help.
  radios(t, id, options, now, choose, wide) {
    return (wide ? h_flex().items_stretch() : v_flex()).id(id).role("radio_group").gap(8).children(options.map(([value, name, hint]) => {
      const on = value === now, key = `${id}-${value}`;
      const el = v_flex().id(key).min_w(0).gap(4).px(12).py(8).rounded(radius.card).border_1().border_color(on ? t.action : t.stroke)
        .bg(on ? t.action + "14" : t.tile).when(wide, el => el.flex_1()).when(!on, el => el.hover(s => s.bg(t.hover)));
      return pressable(t, this, el, key, (_, cx) => { if (!on && !this.saving) choose(value, cx); }, `${name}${on ? ", selected" : ""}. ${hint}`, radius.card)
        .child(h_flex().gap(8).items_center().child(h_flex().flex_none().size(14).items_center().justify_center().rounded_full().border_1().border_color(on ? t.action : t.muted)
          .when(on, dot => dot.child(div().size(8).rounded_full().bg(t.action)))).child(div().font_semibold().child(name)))
        .child(div().whitespace_normal().text_size(12).text_color(t.secondary).child(hint));
    }));
  }

  // One choice for the project, above everyone it concerns. It has no effect without a teammate, so it waits for one.
  assignChoice(t, width) {
    const now = ASSIGN.some(([value]) => value === this.team.assign) ? this.team.assign : "both";
    const box = v_flex().gap(8).child(div().font_semibold().child("Who takes the tickets"))
      .child(this.radios(t, "team-assign", ASSIGN, now, (value, cx) => this.change(cx, ["assign", value]), width >= 640));
    const able = this.members.some(m => m.active !== false && m.allowed !== false);
    if (now !== "team" || able) return box;
    const why = this.members.every(m => m.active === false) ? "Every teammate is off. Turn on “Gets work” for one of them, or choose another option."
      : "No teammate who gets work has an agent that can run here. Give one another agent, or allow theirs in Settings.";
    return box.child(h_flex().id("team-stuck").gap(8).items_center().flex_wrap().px(12).py(8).rounded(radius.action).bg(t.attention + "18")
      .child(v_flex().flex_1().min_w(200).gap(2).child(div().font_semibold().text_color(t.attention).child("Nobody can take a ticket now"))
        .child(div().whitespace_normal().child(why)))
      .child(this.settingsLink(t, "team-stuck-settings", "Open Settings")));
  }

  // The agents a teammate can run on, best first: every icon, then the first one's name.
  agentChip(t, m, rules) {
    const row = h_flex().min_w(0).gap(4).items_center().text_color(t.secondary), agents = m.agents || [];
    if (!agents.length) return row.child(directorIcon(t, "layers", t.muted, 16)).child(div().truncate().child("Any agent"));
    const name = a => rules?.name?.(a.engine) || a.engine;
    const model = a => a.model && (rules?.model?.(a.engine, a.model) || a.model);
    const [first] = agents, label = agents.length > 1 ? `${name(first)} +${agents.length - 1}` : [model(first) || name(first), first.effort].filter(Boolean).join(" · ");
    return row.tooltip(agents.map((a, i) => `${agents.length > 1 ? `${i + 1}. ` : ""}${name(a)} · ${model(a) || "Model from Settings"} · ${a.effort || "Effort from Settings"}${a.problem ? `\n${a.problem}` : ""}`).join("\n"))
      .children(agents.map(a => engineIcon(t, a.engine).when(a.allowed === false, el => el.opacity(0.35)))).child(div().min_w(0).truncate().child(label));
  }

  memberCard(t, m, width, work, rules) {
    const id = "team-card-" + m.id, devs = work?.length ? work : [null], off = m.active === false, selected = this.form?.id === m.id;
    const el = card(t, selected).id(id).flex_none().w(width).gap(12).p(16);
    el.hover(s => s.bg(t.hover)); // native: a full team is not drawn again each time the pointer crosses a card
    pressable(t, this, el, id, (_, cx) => this.startForm({ member: m }, cx), `${m.name}, ${m.role}. ${devs.map(dev => devLine(m, dev, devs)).join(", ")}. Edit`, radius.card);
    const signal = dev => {
      const { state } = doing(m, dev), label = devLine(m, dev, devs), color = { working: t.working, blocked: t.attention }[state] || t.muted;
      return h_flex().min_w(0).gap(6).items_center().text_color(color)
        .child(state === "working" ? activitySignal(t, "working") : div().size(8).flex_none().rounded_full()
          .when(state === "off", dot => dot.border_1().border_color(t.muted)).when(state !== "off", dot => dot.bg(color)))
        .child(div().min_w(0).truncate().tooltip(label).child(label));
    };
    el.child(h_flex().gap(12).items_center()
        .child(avatar(t, m, 48).when(off, pic => pic.opacity(0.5)))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().truncate().text_size(type.body).font_semibold().when(off, name => name.text_color(t.muted)).tooltip(m.name).child(m.name))
          .child(div().truncate().text_color(t.secondary).tooltip(m.role).child(m.role)))
        .when(m.reusable === true, el => el.child(badge(t, "Reusable").tooltip("Takes several tickets at once")))
        .child(this.cardMenu(t, m)))
      .child(v_flex().flex_1().min_h(36).line_height("18px").text_color(m.focus ? t.secondary : t.muted).when(m.focus, el => el.tooltip(m.focus))
        .children(titleLines(m.focus || "Takes any task that fits the role.", width - 34, type.control).map(line => div().min_w(0).truncate().child(line))));
    if (m.problem) el.child(h_flex().gap(8).items_center().flex_wrap().px(8).py(4).rounded(radius.action).bg(t.attention + "18")
      .child(div().flex_1().min_w(120).whitespace_normal().text_color(t.attention).child(m.problem))
      .child(this.settingsLink(t, id + "-fix", "Open Settings")));
    // One dev sits beside the agents. Several get a line each.
    return el.child(v_flex().gap(8).pt(12).border_t_1().border_color(t.divider)
      .child(h_flex().gap(8).items_center().justify_between().child(this.agentChip(t, m, rules))
        .child(devs.length > 1 ? div().flex_none().text_color(t.secondary).child(`${devs.length} devs`) : signal(devs[0]).flex_none().max_w("60%")))
      .when(devs.length > 1, el => el.child(v_flex().id(id + "-devs").gap(4).children(devs.map(signal)))));
  }

  // One menu for a card and the drawer. The arrow keys move between its items.
  menuButton(t, id, name, items) {
    const open = this.menu === id, ids = items.map((_, i) => `${id}-${i}`);
    const trigger = pressable(t, this, h_flex().id(id).flex_none().size(buttonSize.small).items_center().justify_center()
      .rounded(radius.action).text_size(buttonSize.icon).text_color(t.muted).tooltip("More").hover(s => s.bg(t.selected)).child("⋯"), id, (_, cx) => {
      cx.stop_propagation();
      if (this.saving) return;
      this.menu = open ? null : id;
      cx.notify();
      // The items get their focus handles right after the next draw.
      if (!open) cx.timer.after(60, () => { if (this.menu === id) this.directorFocus?.get(ids[0])?.focus(); });
    }, `More for ${name}`);
    const popup = Popup.new(id + "-popup", trigger).anchor("top_right");
    if (!open) return popup;
    const dismiss = cx => { this.menu = null; cx.notify(); };
    const list = menuList(id + "-options").children(items.map(([label, run, danger], i) =>
      button(t, this, ids[i], label, run && ((_, cx) => { cx.stop_propagation(); dismiss(cx); run(cx); }), "ghost")
        .justify_start().font_normal().when(danger, el => el.text_color(t.danger))));
    return popup.content(v_flex().id(id + "-menu").min_w(148).p(4).rounded(radius.card).shadow_md().bg(t.panel).border_1().border_color(t.stroke)
      .on_key_down((e, cx) => {
        const step = { down: 1, up: -1 }[e.key];
        if (!step && e.key !== "escape") return;
        cx.stop_propagation();
        if (!step) { dismiss(cx); this.directorFocus.get(id)?.focus(); return; }
        const usable = ids.filter((_, i) => items[i][1]), at = usable.findIndex(key => this.directorFocus.get(key)?.is_focused?.());
        this.directorFocus.get(usable[(at + step + usable.length) % usable.length])?.focus();
      })
      .on_mouse_down_out((_, cx) => dismiss(cx)).child(list));
  }
  cardMenu(t, m) {
    const at = this.members.indexOf(m), last = this.members.length - 1;
    return this.menuButton(t, `team-menu-${m.id}`, m.name, [
      ["Edit", cx => this.startForm({ member: m }, cx)],
      [m.active === false ? "Give work again" : "Stop giving work", cx => this.change(cx, ["set", m.id, "--active", m.active === false ? "yes" : "no"])],
      ["Move up", at > 0 ? cx => this.move(m.id, -1, cx) : null],
      ["Move down", at < last ? cx => this.move(m.id, 1, cx) : null],
      ["Duplicate", this.members.length < MAX_MEMBERS ? cx => this.startForm({ copy: m }, cx) : null],
      ["Remove…", cx => { this.startForm({ member: m }, cx); if (this.form?.id === m.id) this.form.removing = true; }, true],
    ]);
  }

  welcome(t, width) {
    const columns = width >= 780 ? 3 : 1, size = Math.floor((width - GAP * (columns - 1)) / columns);
    const cards = READY_TEAMS.map(team => {
      const id = "team-ready-" + team.id;
      return card(t).id(id + "-card").flex_none().w(size).p(16).gap(16).bg(t.panel)
        .child(v_flex().gap(4).child(div().text_size(type.body).font_semibold().child(team.title))
          .child(div().text_color(t.secondary).whitespace_normal().child(team.hint)))
        .child(v_flex().gap(8).children(team.members.map(m => h_flex().gap(12).items_center().child(avatar(t, m, 36))
          .child(v_flex().min_w(0).child(div().truncate().font_semibold().child(m.name)).child(div().truncate().text_color(t.secondary).child(m.role))))))
        .child(div().flex_1())
        .child(button(t, this, id, this.saving ? "Creating…" : team.members.length > 1 ? "Create this team" : `Add ${team.members[0].name}`,
          this.saving ? null : (_, cx) => this.createTeam(team, cx)).w_full());
    });
    return v_flex().gap(GAP).pt(16)
      .child(v_flex().gap(4).child(div().text_size(type.section).font_semibold().child("Build your team"))
        .child(div().text_color(t.secondary).whitespace_normal()
          .child("Give your devs a name, a role and a way of working. Start with one of these and change anything later.")))
      .child((columns > 1 ? h_flex().items_stretch() : v_flex()).gap(GAP).children(cards))
      .child(h_flex().gap(4).items_center().flex_wrap().text_color(t.secondary).child("Prefer to choose everyone yourself?")
        .child(button(t, this, "team-scratch", "Start from scratch", this.saving ? null : (_, cx) => this.startForm({}, cx), "ghost").text_color(t.action)));
  }

  // ── Drawer ──
  field(t, name, state, height, area) {
    const wrong = this.form.error?.[0] === name;
    return div().id("team-field-" + name).h(height).w_full().px(8).py(area ? 4 : 0).flex_none().flex().items_center()
      .rounded(radius.action).border_1().border_color(wrong ? t.danger : t.input).bg(t.tile).cursor_text()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child((area ? Textarea : Input).new(state).h_full().w_full().text_size(type.control).text_color(state.value() ? t.text : t.muted));
  }
  section(t, title, hint, children, key) {
    const used = key && length(this.form.input[key].value()), limit = LIMITS[key];
    return v_flex().flex_none().gap(8)
      .child(h_flex().gap(8).items_center().child(div().text_size(type.control).font_semibold().child(title))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(hint || ""))
        .when(key && used > limit * 0.8, el => el.child(div().flex_none().text_size(12).text_color(used > limit ? t.danger : t.muted).child(`${used}/${limit}`))))
      .children(children)
      .when(key && this.form.error?.[0] === key, el => el.child(div().whitespace_normal().text_color(t.danger).child(this.form.error[1])));
  }

  editor(t, cx, rules, width) {
    const form = this.form, draft = this.draft, pad = width < 380 ? 12 : 20;
    const title = form.lead ? "Your lead" : form.id ? `Edit ${form.name}` : "New teammate";
    const line = (value, color = t.attention) => div().flex_none().whitespace_normal().text_color(color).child(value);
    const head = v_flex().flex_none().gap(8).px(pad).py(12).border_b_1().border_color(t.divider)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(type.section).font_semibold().child(title))
        .when(form.id, el => el.child(this.menuButton(t, "team-form-menu", form.name, [
          ["Duplicate", this.dirty || this.members.length >= MAX_MEMBERS ? null : cx => this.startForm({ copy: this.member(form.id) }, cx)],
          ["Remove…", cx => { form.removing = true; cx.notify(); }, true]])))
        .child(button(t, this, "team-cancel", "Cancel", this.saving ? null : (_, cx) => this.leave(cx), "ghost").tooltip("Cancel (Esc)"))
        .child(button(t, this, "team-save", this.saving ? "Saving…" : form.id || form.lead ? "Save" : "Add", this.saving ? null : (_, cx) => this.submit(cx), "primary")
          .tooltip("Save (Enter in the name)")));
    if (form.removing) head.child(line(`Remove ${form.name} from the team? Tickets keep the name.`, t.text))
      .child(h_flex().gap(8)
        .child(smallButton(t, this, "team-remove", "Remove", this.saving ? null : (_, cx) => this.remove(cx), "danger"))
        .child(smallButton(t, this, "team-keep", "Keep", (_, cx) => { form.removing = false; cx.notify(); })));
    if (form.discard === JSON.stringify(draft)) head.child(line("Discard changes? Press Esc again to discard them."));
    if (form.hold) head.child(line(form.hold));
    if (form.conflicts.size) head.child(line(`Changed elsewhere meanwhile: ${[...form.conflicts].map(key => FIELD_LABEL[key]).join(", ")}. Save again to keep your version.`));
    if (this.failed) head.child(line(this.failed, t.danger));

    const body = v_flex().id("team-form").flex_1().min_h(0).track_scroll(form.scroll).overflow_y_scrollbar().px(pad).py(16).gap(20)
      .child(this.pictureAndName(t, draft));
    if (form.lead) return v_flex().size_full().min_h(0).child(head).child(body
      .child(this.section(t, "Runs on", null, [h_flex().gap(8).items_center().flex_wrap()
        .when(rules?.lead, el => el.child(engineIcon(t, rules.lead.engine, 18)).child(rules.lead.label))
        .child(this.settingsLink(t, "team-form-lead-settings", "Edit in Settings"))])));
    body.child(this.section(t, "Role", "What they are on this team", [
      h_flex().flex_wrap().gap(4).children(ROLES.map(item => {
        const on = draft.role === item.role, id = "team-role-" + item.role.toLowerCase();
        return pressable(t, this, chip(t, item.role, on).id(id).font_normal().hover(s => s.bg(t.hover)), id,
          (_, cx) => this.choosePreset(item, cx), on ? `${item.role}, selected` : item.role).tooltip(item.focus);
      })), this.field(t, "role", form.input.role, 32)], "role"))
      .child(this.section(t, "What to give them", "Your lead reads this to pick", [this.field(t, "focus", form.input.focus, 72, true)], "focus"))
      .child(this.section(t, "How they work", "They read this before each task", [this.field(t, "instructions", form.input.instructions, 128, true)], "instructions"))
      .child(this.runsOn(t, cx, rules, width - pad * 2))
      .child(this.section(t, "Tickets at once", form.reusable ? "The project's dev limit still applies" : null,
        [this.radios(t, "team-reusable", REUSE, form.reusable, (value, cx) => { form.reusable = value; cx.notify(); }, width - pad * 2 >= 300)]))
      .child(v_flex().flex_none().gap(4).child(toggle(t, "team-active", "Gets work", form.active, value => { form.active = value; }))
        .child(div().text_size(12).text_color(t.muted).whitespace_normal()
          .child(form.active ? "The lead can hand them tasks." : "They stay on the team, but the lead gives them nothing.")));
    return v_flex().size_full().min_h(0).child(head).child(body);
  }

  pictureAndName(t, draft) {
    const form = this.form, who = { id: form.id || (form.lead ? "lead" : draft.name), name: draft.name || (form.lead ? "Tech lead" : "?"), avatar: form.avatar };
    const color = avatarColor(who), kind = form.avatar?.kind;
    const pick = (pic, cx) => { form.avatar = pic; form.pictureError = null; cx.notify(); };
    const choice = (id, size, on, click, name, content) => pressable(t, this, h_flex().id(id).flex_none().size(size + 8).items_center().justify_center()
      .rounded_full().border_2().border_color(on ? t.action : "#00000000").hover(s => s.border_color(on ? t.action : t.stroke)),
    id, click, on ? name + ", selected" : name, (size + 8) / 2).tooltip(name).child(content);
    return this.section(t, "Picture and name", null, [
      h_flex().gap(16).items_center()
        .child(div().id("team-drop").flex_none().on_drop((event, cx) => this.useImage(event.paths, cx))
          .tooltip("Drop a picture here").child(avatar(t, who, 72)))
        .child(v_flex().flex_1().min_w(0).gap(8).child(this.field(t, "name", form.input.name, 36))
          .child(h_flex().gap(4).flex_wrap()
            .child(smallButton(t, this, "team-picture-file", "Choose a picture…", (_, cx) => this.pickImage(cx)))
            .when(kind, el => el.child(smallButton(t, this, "team-picture-none", "Use initials", (_, cx) => pick(null, cx), "ghost"))))),
      h_flex().flex_wrap().children(avatarIds.map(id => choice("team-avatar-" + id, 28, kind === "preset" && form.avatar.id === id,
        (_, cx) => pick({ kind: "preset", id, color }, cx), id[0].toUpperCase() + id.slice(1), avatar(t, { avatar: { kind: "preset", id, color } }, 28)))),
      ...(kind === "preset" ? [h_flex().flex_wrap().gap(2).children(avatarColors.map(([name, hex]) =>
        choice("team-color-" + name.toLowerCase(), 18, form.avatar.color.toLowerCase() === hex.toLowerCase(),
          (_, cx) => pick({ ...form.avatar, color: hex }, cx), name, div().size(18).rounded_full().bg(hex))))] : []),
      ...(form.pictureError ? [div().whitespace_normal().text_color(t.danger).child(form.pictureError)] : []),
    ], "name");
  }

  runsOn(t, cx, rules, width) {
    const form = this.form, { agents } = form;
    if (!rules?.engines) return this.section(t, "Runs on", null, [div().whitespace_normal().text_color(rules?.error ? t.danger : t.muted)
      .child(rules?.error || "Loading the agents allowed in Settings…")]);
    const quiet = value => div().min_w(0).max_w("100%").whitespace_normal().text_size(12).text_color(t.muted).child(value);
    const find = key => rules.engines.find(e => e.key === key), name = key => find(key)?.name || rules.name(key);
    // Agents installed but not allowed are named: Settings is where that changes.
    const free = rules.engines.filter(e => e.installed && !agents.some(a => a.engine === e.key));
    const refused = free.filter(e => !e.allowed && e.support !== "basic").map(e => e.name);
    const add = e => {
      const id = "team-engine-" + e.key;
      const el = h_flex().id(id).flex_none().max_w("100%").h(buttonSize.height).px(8).gap(6).items_center().rounded(radius.action).border_1()
        .border_color(t.stroke).bg(t.panel).child(directorIcon(t, "plus", t.muted, 12)).child(engineIcon(t, e.key)).child(div().min_w(0).truncate().child(e.name));
      return pressable(t, this, el.hover(s => s.bg(t.hover)), id, (_, cx) => {
        agents.push({ engine: e.key, model: "", effort: "" });
        form.openAgent = null;
        cx.notify();
      }, `Add ${e.name}`).tooltip(`Let them run on ${e.name}`);
    };
    const allowed = free.filter(e => e.allowed), full = agents.length >= MAX_AGENTS;
    return this.section(t, "Runs on", agents.length > 1 ? "Best first" : null, [
      agents.length ? v_flex().gap(4).children(agents.map((a, i) => this.agentRow(t, cx, rules, a, i, find(a.engine), name(a.engine), width)))
        : h_flex().id("team-any-agent").px(12).py(8).gap(8).items_center().rounded(radius.action).border_1().border_color(t.action).bg(t.action + "14")
          .child(directorIcon(t, "layers", t.action, 16)).child(v_flex().flex_1().min_w(0).child(div().font_semibold().child("Any agent"))
            .child(quiet(`Same as Settings (${rules.any}).`))),
      ...(agents.length > 1 ? [quiet(rules.spread ? "Each task goes to the one with the most plan left. The order decides between equals."
        : "Each task goes to the first one that can run and has plan left.")] : []),
      ...(allowed.length && !full ? [v_flex().gap(4).child(div().text_size(12).text_color(t.secondary).child(agents.length ? "Add another agent" : "Or choose their agents"))
        .child(h_flex().flex_wrap().gap(4).children(allowed.map(add)))] : []),
      ...(full ? [quiet(`A teammate has up to ${MAX_AGENTS} agents.`)] : []),
      ...(refused.length ? [quiet(`Not allowed in Settings → Dev team: ${refused.join(", ")}.`)] : []),
      h_flex().flex_wrap().gap(4).items_center().pt(4).child(quiet(rules.facts(agents.length === 1 ? agents[0].engine : "")))
        .child(this.settingsLink(t, "team-facts-settings", "Open Settings")),
    ]);
  }
  // One agent of the list. Only one shows its model and effort at a time: with a single agent, always that one.
  modelRows(t, cx, rules, a, can) {
    const { rows, note } = rules.pickers(t, cx, "team-agent-" + a.engine, a, can, (cx, run) => { Object.assign(a, run); cx.notify(); });
    return v_flex().gap(4).pb(8).children(rows.map(({ label, control }) => settingRow(t, { label, control }))).when(note, el => el.child(text(t, note, "small", t.muted)));
  }
  agentRow(t, cx, rules, a, i, engine, name, width) {
    const form = this.form, { agents } = form, id = "team-agent-" + a.engine, alone = agents.length === 1;
    const can = { model: supports(engine, "model"), effort: supports(engine, "effort") }, choices = can.model || can.effort;
    const open = choices && (alone || form.openAgent === a.engine);
    const problem = !engine ? `${name} is not on this machine any more.` : !engine.installed ? engine.acp?.problem || `${name} is not installed.`
      : !engine.allowed ? `${name} is not allowed in Settings → Dev team.` : "";
    const edit = run => (_, cx) => { cx.stop_propagation(); run(); cx.notify(); };
    const shift = step => edit(() => { agents.splice(i, 1); agents.splice(i + step, 0, a); });
    const small = (slug, glyph, tip, run) => iconButton(t, this, `${id}-${slug}`, glyph, tip, run).size(buttonSize.small);
    const says = [a.model && (rules.model(a.engine, a.model) || a.model), a.effort].filter(Boolean).join(" · ") || (choices ? "Same as Settings" : "Uses its own model");
    const title = h_flex().id(id).flex_1().min_w(0).h(36).gap(8).items_center().child(engineIcon(t, a.engine, 18).when(problem, el => el.opacity(0.5)))
      .child(v_flex().flex_1().min_w(0).child(div().truncate().font_semibold().child(name))
        .when(!open || !choices, el => el.child(div().truncate().text_size(12).text_color(t.muted).child(says))))
      .when(choices && !alone, el => el.child(div().flex_none().text_color(t.muted).child(open ? "▾" : "▸")));
    return v_flex().id(id + "-row").px(8).py(4).gap(8).rounded(radius.action).border_1().border_color(problem ? t.attention : t.stroke).bg(t.tile)
      .child(h_flex().gap(4).items_center().when(!alone, el => el.child(div().w(16).flex_none().text_color(t.muted).child(String(i + 1))))
        .child(choices && !alone ? pressable(t, this, title, id, edit(() => { form.openAgent = open ? null : a.engine; }), `${name}, ${says}. ${open ? "Close" : "Choose model and effort"}`) : title)
        .when(!alone, el => el.child(small("up", "↑", `Move ${name} up`, i ? shift(-1) : null)).child(small("down", "↓", `Move ${name} down`, i < agents.length - 1 ? shift(1) : null)))
        .child(small("remove", directorIcon(t, "close", t.secondary, 12), `Remove ${name}`, edit(() => { agents.splice(i, 1); }))))
      .when(problem, el => el.child(div().whitespace_normal().text_size(12).text_color(t.attention).child(problem)))
      .when(open, el => el.child(this.modelRows(t, cx, rules, a, can)));
  }

  importer(t) {
    const { source, members, picked, error } = this.importing;
    const back = source && this.others.length > 1;
    const head = h_flex().flex_none().px(20).py(12).gap(8).items_center().border_b_1().border_color(t.divider)
      .child(div().flex_1().min_w(0).truncate().text_size(type.section).font_semibold().child("Import teammates"))
      .child(button(t, this, "team-import-cancel", "Cancel", this.saving ? null : (_, cx) => this.leave(cx), "ghost").tooltip("Cancel (Esc)"))
      .when(source, el => el.child(button(t, this, "team-import-go", this.saving ? "Importing…" : picked.size ? `Import ${picked.size}` : "Import",
        this.saving || !picked.size ? null : (_, cx) => this.importPicked(cx), "primary")));
    const name = root => root.replace(/\/+$/, "").split("/").pop() || root;
    const body = v_flex().id("team-import-list").flex_1().min_h(0).overflow_y_scrollbar().px(20).py(16).gap(8);
    if (this.failed) body.child(div().whitespace_normal().text_color(t.danger).child(this.failed));
    if (!source) body.child(div().text_color(t.secondary).child("Copy teammates from another project."))
      .children(this.others.map((team, i) => {
        const id = "team-source-" + i, el = card(t).id(id).flex_none().p(12).gap(2);
        hover(t, el, this, id, t.hover, radius.card);
        return pressable(t, this, el, id, (_, cx) => this.openSource(team, cx), `${name(team.root)}, ${team.members} teammates`, radius.card)
          .tooltip(team.root).child(div().truncate().font_semibold().child(name(team.root)))
          .child(div().text_color(t.secondary).child(`${team.members} teammate${team.members === 1 ? "" : "s"}`));
      }));
    else {
      body.child(h_flex().gap(8).items_center().child(sectionLabel(t, "From").flex_none())
        .child(div().flex_1().min_w(0).truncate().font_semibold().tooltip(source.root).child(name(source.root)))
        .when(back, el => el.child(smallButton(t, this, "team-import-back", "Other project", (_, cx) => { this.importing = {}; cx.notify(); }, "ghost"))));
      if (!members) body.child(div().whitespace_normal().text_color(error ? t.danger : t.muted).child(error || "Loading…"));
      for (const m of members || []) {
        const id = "team-pick-" + m.id, taken = this.taken(m), on = picked.has(m.id);
        const el = h_flex().id(id).flex_none().p(8).gap(12).items_center().rounded(radius.card).border_1().border_color(on ? t.action : t.stroke)
          .when(taken, row => row.opacity(0.6)).child(avatar(t, m, 36))
          .child(v_flex().flex_1().min_w(0).child(div().truncate().font_semibold().child(m.name)).child(div().truncate().text_color(t.secondary).child(m.role)))
          .child(taken ? badge(t, "Already here") : div().w(16).text_color(t.action).child(on ? "✓" : ""));
        body.child(taken ? el : pressable(t, this, el, id, (_, cx) => { on ? picked.delete(m.id) : picked.add(m.id); cx.notify(); },
          `${m.name}, ${on ? "selected" : "not selected"}`, radius.card));
      }
    }
    return v_flex().size_full().min_h(0).child(head).child(body);
  }
}
