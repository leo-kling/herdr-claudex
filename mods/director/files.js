// The side panel of a Director tab (copy {space, folder, part: "files"}, pane "Inspector"): its Files tab shows the
// changed files and their +/− lines of the main checkout or of a dev's worktree, its Tickets tab the project's tickets,
// and a Plan usage card at the bottom each polled account's 5h and weekly usage (view.planUsage(): no poll of its own).
// Marks and status dots on each worktree chip show which dev works where (a dev's terminal cwd under a `git worktree list` path).
// Click a file to edit it in Director's editor.
// Stats: the main checkout is measured against HEAD (the empty tree before the first commit); a dev worktree from
// merge-base(HEAD, <main checkout branch>) by default (its commits plus its uncommitted work), or against HEAD.
// Untracked files count all their lines as added. Every git call is read-only (READ, see gitstat.js).
// Refresh: watch the shown worktree, poll Git every 10 s and the project ticket count every 2 s on either tab.
// While files keep changing, scans leave a pause (REST_MS, or as long as the last scan took). A change during a
// scan or a pause stays in dirtyAt, so one more scan always follows the last one.
// Must not import main.js: the view it gets is the main class's instance (devs(), folder(), space(), onScreen()).
import { agentTile, badge, button, smallButton, data, engineIcon, hover, iconButton, initControls, navTab, paneBanner, paneIcon, progressBar, releaseControls, transition } from "./components.js";
import { buttonSize, devEngine, devTerminalName, paneHeader, radius } from "./director.js";
import { directorTheme } from "./theme.js";
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, v_virtual_list, Scrollbar, VirtualListScrollHandle, Input, InputState } from "gpui-base";
import { exec, openOverlay, props, run, settings, terminals, watchFolder } from "herdr";
import { READ, EMPTY_TREE, EMPTY_TREE_SHA256, RANK, parseWorktrees, parseNumstatZ, parseNameStatusZ, parseStatusZ, parseSubmodulesZ, parseCounts, totals, devWorktree, stateOf as fileState } from "./gitstat.js";
import { openEditor } from "./editor.js";
import { TicketsPart, readBoard } from "./tickets.js";
import { engineTint, limitName, usageBars, usageLevel, usageLine, usageStatus } from "./terms.js";

const VIEW_KEY = "director.files.view";      // localStorage: { "<abs folder>": { sel, filter, base, usage } }
const PER_FOLDER = 500, TOTAL = 5000;       // "All" tree limits
const MAX_UNTRACKED = 400;                  // untracked files whose lines are counted
const MAX_ROWS = 2000;                      // rows of the "Changed" list
const POLL_MS = 10000, DEBOUNCE_MS = 300, REST_MS = 2000;
// Changes that Git does not report for the main checkout: files inside a dev's worktree and Git's own storage.
// They show only in All, in an open folder (showsInTree).
const ELSEWHERE = /^(\.director\/worktrees\/[^/]+|\.git\/objects|\.git\/worktrees\/[^/]+)\//;
const FEW_WORKTREES = 6;                    // more than this: the selector shows the useful ones and "+N"
const USAGE_ROWS = 4, TREE_HEIGHT = 28, CHANGE_HEIGHT = 40;
const usageColor = (t, level, normal) => level === "out" ? t.danger : level === "high" ? t.attention : normal;
const fileIcon = (t) => svg("mods/director/brand/file.svg").size(16).flex_none().text_color(t.muted);
const MARK = { M: "M", T: "M", A: "A", C: "A", "?": "A", D: "D", R: "R", U: "U" };

const norm = (p) => (p ?? "").replace(/\/+$/, "");
const cut = (s, n) => (s && s.length > n ? s.slice(0, n - 1) + "…" : s || "");
const base = (p) => norm(p).split("/").pop() || p;
const parent = (rel) => (rel.includes("/") ? rel.slice(0, rel.lastIndexOf("/")) : "");
const real = (p) => p.replace(/^\/private\//, "/"); // macOS reports /private/tmp for /tmp
const termState = (t) => (typeof t?.status === "string" ? t.status : t?.status?.state) || null;
const thousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const plural = (n, word) => `${thousands(n)} ${word}${n === 1 ? "" : "s"}`;
// Theme colours by state, as VS Code does; folders take their most severe child's colour, faded.
function gitColor(state, t) {
  return state === "conflict" ? t.ansi9 || t.ansi1 : state === "deleted" ? t.ansi1 : state === "renamed" ? t.ansi6
    : state === "added" ? t.ansi2 : state === "modified" ? t.ansi3 : null;
}
const fade = (c, alpha) => (c && /^#[0-9a-fA-F]{6}$/.test(c) ? c + alpha : c);

// One folder's entries (no .git), at most 501: [{ name, dir }]. This machine only.
async function directory(path) {
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  const r = await exec("sh", ["-c", script, "files", path], { timeout: 10000 });
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

async function ignoredNames(root, path, entries, above) {
  if (!entries.length) return new Set();
  if (above && (await above.ready).has(base(path))) return new Set(entries.map(e => e.name));
  // Herdr's exec has no stdin option. Pass names as arguments and feed Git NUL-separated
  // worktree paths. The ./ also protects names beginning with a pathspec magic colon.
  const prefix = path ? `./${path}/` : "./";
  const script = `prefix=$1; shift; for name do printf '%s%s\\0' "$prefix" "$name"; done | git ${READ.join(" ")} check-ignore --stdin -z`;
  const r = await exec("sh", ["-c", script, "files", prefix, ...entries.map(e => e.name)], { cwd: root, timeout: 5000 });
  return new Set(r.code === 0 ? r.stdout.split("\0").filter(Boolean).map(p => p.slice(prefix.length)) : []);
}

// Walk one directory at a time without following links out of the selected worktree.
// O_EXCL decides who created the file even if a dev writes it at the same time.
const CREATE_FILE = String.raw`
import os, stat, sys
root, path = sys.argv[1:]
*parents, name = path.split("/")
flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
folder = os.open(root, flags)
for part in parents:
    try:
        os.mkdir(part, dir_fd=folder)
    except FileExistsError:
        pass
    child = os.open(part, flags, dir_fd=folder)
    os.close(folder)
    folder = child
try:
    os.close(os.open(name, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o666, dir_fd=folder))
except FileExistsError:
    print("file" if stat.S_ISREG(os.lstat(name, dir_fd=folder).st_mode) else "exists")
`;

// Run grep on untracked files, except symlinks: Git stores a link as one line of text, so "<link><mark>" stands for it.
// -cH counts lines, a last line without a newline included, as Git does. -lI lists the text files that are not empty.
// (Listing the binary ones with -L fails on macOS.)
const GREP = 'flags=$1 mark=$2; shift 2; for f do shift; if [ -L "$f" ]; then printf "%s%s\\n" "$f" "$mark"; else set -- "$@" "$f"; fi; done; '
  + '[ $# -eq 0 ] || LC_ALL=C exec grep "$flags" -s "" -- "$@"';

async function worktreeList(folder) {
  const wt = await exec("env", ["LC_ALL=C", "git", ...READ, "worktree", "list", "--porcelain"], { cwd: folder, timeout: 10000 });
  const list = wt.code === 0 ? parseWorktrees(wt.stdout).filter((w) => !w.bare && !w.prunable) : [];
  return { wt, list };
}

export class FilesPart {
  // Use the column's existing polls. With Files hidden, read only the board and, for reviews, the Git list.
  static async devCards(files, folder, view, cx) {
    const tickets = files ? (files.tickets?.error ? [] : files.tickets?.open || [])
      : JSON.parse(await readBoard(folder, { done: 0 }, view, cx)).tickets;
    const progress = Object.create(null);
    for (const { status, dev, dev_instance, progress: pct, progress_at } of tickets) {
      if ((status !== "doing" && status !== "blocked") || typeof dev !== "string" || !dev
        || !Number.isFinite(pct) || pct < 0 || pct > 100) continue;
      // One dev can have several tickets. Show its most recent report.
      const at = typeof progress_at === "string" ? Date.parse(progress_at) : NaN;
      if (!progress[dev] || at > (progress[dev].at ?? -Infinity))
        progress[dev] = { dev, dev_instance, pct, at: Number.isFinite(at) ? at : null };
    }
    const reviews = tickets.filter((t) => t.status === "review" && typeof t.dev === "string" && t.dev
      && typeof t.title === "string" && /^T-\d+$/.test(t.id));
    if (!reviews.length) return { progress, reviews: [] };
    const list = files ? files.worktrees : (await worktreeList(folder)).list;
    const branches = new Set(list.slice(1).map((w) => w.branch));
    const cards = reviews.map(({ id, title, dev, dev_instance, dev_number }) =>
      ({ id, title, dev, dev_instance, dev_number, branch: `director/${dev}` }))
      .filter((card) => branches.has(card.branch));
    return { progress, reviews: cards };
  }

  constructor(view) {
    this.view = view;
    this.worktrees = []; this.mainPath = null; this.sel = null;
    this.filter = "changed"; this.baseMode = "branch";
    this.stats = null;
    this.entries = new Map(); this.folders = new Set(); this.treeRoot = null;
    this.ignored = new Map();
    this.dirtyAt = this.restUntil = 0;
  }

  init(cx) {
    initControls(this, cx, ["prev", "next", "refresh", "collapse", "files", "tickets", "notes", "ticket", "wt-more",
      "filter-changed", "filter-all", "base-branch", "base-head", "new", "open-existing", "usage-show", "usage-hide"]
      .map(id => "director-files-" + id));
    this.ready = true;
    this.tabKey = `director.files.tab.${this.view.space()?.id || props()?.space || this.view.folder()}`;
    this.showTickets = localStorage.getItem(this.tabKey) === "tickets";
    this.loadView();
    if (!this.followReview(cx)) this.refresh(cx);
    cx.timer.every(500, (cx) => {
      if (this.closed) return;
      const on = this.view.onScreen(), back = on && this.wasOff;
      this.wasOff = !on;
      if (!on) { this.cancelWatch(); return; }
      const usage = JSON.stringify(this.view.planUsage?.() ?? null); // the main copy's poll, every 4 s
      if (usage !== this.usageSig) { this.usageSig = usage; cx.notify(); }
      if (this.followReview(cx)) return;
      if (this.fromFiles && !this.tickets?.form && !this.tickets?.saving) {
        this.switchTab(false, cx);
        return;
      }
      this.tickets?.poll(cx);
      const now = Date.now(), changed = this.dirtyAt && now - this.dirtyAt >= DEBOUNCE_MS && now >= this.restUntil;
      if (back || (!this.loading && (changed || now - this.lastAt >= POLL_MS))) { this.refresh(cx); return; }
      if (this.local && !this.showTickets) return;
      const sig = this.devSig(); // Follow devs even when tickets.json hasn't changed.
      if (sig !== this.sig) { this.sig = sig; cx.notify(); }
    });
  }

  async close() {
    this.closed = true;
    if (this.directorFocus) releaseControls(this);
    this.endFile();
    this.treeScroll?.release();
    const state = this.view.reviewState();
    if (state?.files === this) delete state.files;
    this.tickets?.close();
    this.cancelWatch();
  }

  followReview(cx) {
    const state = this.view.reviewState();
    if (!state) return false;
    state.files = this;
    // Follow a newly displayed live terminal once. A manual checkout choice then sticks.
    const address = this.view.shownDev?.(), changed = address !== this.shown;
    this.shown = address;
    if (!state.branch) {
      if (!address || !changed || this.tickets?.form || this.tickets?.saving || this.newFile) return false;
      const dev = this.devs().find(d => d.address === address);
      const path = devWorktree(dev?.cwd || dev?.foreground?.cwd, this.worktrees);
      if (!path) { this.shown = null; return false; }
      this.select(path, cx);
      return true;
    }
    this.reviewBranch = state.branch;
    delete state.branch;
    if (this.showTickets) this.switchTab(false, cx);
    else this.refresh(cx);
    return true;
  }

  switchTab(tickets, cx) {
    if (tickets === this.showTickets) return;
    this.endFile();
    this.fromFiles = false;
    this.showTickets = tickets;
    localStorage.setItem(this.tabKey, tickets ? "tickets" : "files");
    this.cancelWatch();
    // The checkout is already known while a potentially slow diff is still running.
    if (tickets && this.tickets) this.tickets.poll(cx);
    else {
      this.tickets?.blurForm();
      this.refresh(cx);
    }
    cx.notify();
  }

  // ── Saved view (per project): selected worktree, filter, base ──
  loadView() {
    this.endFile();
    const all = Object.create(null);
    try { Object.assign(all, JSON.parse(localStorage.getItem(VIEW_KEY) || "{}")); } catch {}
    const v = all[this.view.folder()] || {};
    this.sel = typeof v.sel === "string" ? v.sel : null;
    this.filter = v.filter === "all" ? "all" : "changed";
    this.baseMode = v.base === "head" ? "head" : "branch";
    this.usageHidden = v.usage === false;
  }
  saveView() {
    const all = Object.create(null);
    try { Object.assign(all, JSON.parse(localStorage.getItem(VIEW_KEY) || "{}")); } catch {}
    all[this.view.folder()] = { sel: this.sel, filter: this.filter, base: this.baseMode, ...(this.usageHidden ? { usage: false } : {}) };
    localStorage.setItem(VIEW_KEY, JSON.stringify(all));
  }
  select(path, cx) {
    this.reviewBranch = null;
    if (path !== this.sel) {
      this.endFile();
      this.sel = path; this.stats = null; this.error = null; this.saveView();
      if (!this.showTickets) this.refresh(cx);
    }
    if (this.showTickets) this.switchTab(false, cx);
    cx.notify();
  }
  collapse() {
    // Let the bar remember the native pane closure, just as when using Herdr's close control.
    // Never close the focused pane implicitly or guess between two copies.
    if (props()?.overlay || this.tickets?.form || this.tickets?.saving || this.newFile || !this.view.onScreen()) return;
    const matches = this.view.inTab().filter(p => this.view.filesOf([p]));
    if (matches.length === 1 && matches[0].pane) run("pane.close", { pane: matches[0].pane });
  }
  setFilter(f, cx) {
    if (f !== this.filter) { this.filter = f; this.saveView(); if (f === "all") this.refresh(cx); }
    cx.notify();
  }
  showUsage(on, cx) {
    if (this.usageHidden === !on) return;
    this.usageHidden = !on; this.saveView();
    cx.notify();
  }
  setBase(m, cx) {
    if (m !== this.baseMode) { this.baseMode = m; this.stats = null; this.saveView(); this.refresh(cx); }
    cx.notify();
  }

  devs() {
    try {
      const all = terminals();
      // In a linked worktree, devs carry the main checkout's project label.
      if (this.showTickets && this.tickets && this.tickets.root !== this.view.folder())
        return all.filter((d) => d.state === "live" && d.labels?.["director.role"] === "dev"
          && norm(d.labels["director.project"]) === this.tickets.root);
      return this.view.devs(all);
    } catch { return []; }
  }
  devSig() {
    return TicketsPart.devSig(this.devs());
  }

  // ── Watch the selected worktree while Files is visible. ──
  watch(root, cx) {
    if (this.watching?.root === root) return;
    this.cancelWatch();
    const w = this.watching = { root };
    cx.spawn(async (cx) => {
      while (this.watching === w && !this.closed) {
        try {
          w.pending = watchFolder(root);
          const paths = await w.pending;
          if (this.watching !== w) return;
          const inside = real(root) + "/";
          const matters = (p) => !p.startsWith(inside) || !ELSEWHERE.test(p.slice(inside.length)) || this.showsInTree(root, p.slice(inside.length));
          if (paths.some((p) => matters(real(p)))) this.dirtyAt ||= Date.now();
        } catch {
          if (this.watching !== w) return;
          await cx.sleep(60000); // missing or too big to watch: the timer polls meanwhile
        }
      }
    });
  }
  // Whether a change at rel can add or remove a row of All: it is in an open folder, is one, or holds one.
  showsInTree(root, rel) {
    if (this.filter !== "all" || this.treeRoot !== root) return false;
    return this.folders.has(parent(rel)) || [...this.folders].some((f) => f === rel || f.startsWith(`${rel}/`));
  }
  cancelWatch() {
    this.watching?.pending?.cancel();
    this.watching = null;
    this.dirtyAt = 0;
  }

  // ── Refresh: worktrees, then the stats of the selected one ──
  refresh(cx) {
    if (this.closed) return;
    if (this.loading) { this.again = true; return; }
    this.loading = true; this.again = false; this.dirtyAt = 0; this.lastAt = Date.now();
    const folder = this.view.folder();
    cx.spawn(async (cx) => {
      try {
        const { wt, list } = await worktreeList(folder);
        if (this.closed) return;
        // Git lists the main checkout first, even when the space itself is inside a linked worktree.
        const main = list[0];
        this.worktrees = list; this.mainPath = main?.path || null;
        this.local = wt.code !== 0 && /not a git repository/i.test(wt.stderr);
        const project = this.local ? folder : this.mainPath;
        if (!project) {
          this.endFile();
          this.cancelWatch();
          // A failed worktree lookup shouldn't discard a draft for the known checkout.
          if (!this.tickets?.form) { this.tickets?.close(); this.tickets = null; }
          // Keep the saved selection until a successful lookup can validate it.
          this.stats = null;
          this.error = wt.code === 0 ? "No worktree" : cut(wt.stderr.trim(), 200) || "git worktree list failed";
          return;
        }
        this.error = null;
        if (this.tickets?.root !== project) {
          this.tickets?.close();
          this.tickets = new TicketsPart(project, { owner: this.view });
        }
        if (this.view.onScreen()) this.tickets.poll(cx);
        if (this.reviewBranch) {
          const target = list.find((w) => w !== main && w.branch === this.reviewBranch);
          if (target) { this.sel = target.path; this.stats = null; this.saveView(); cx.notify(); }
          this.reviewBranch = null;
        }
        if (!list.some((w) => w.path === this.sel)) this.sel = devWorktree(folder, list) || project;
        if (this.newFile && (this.local || this.newFile.root !== this.sel)) this.endFile();
        if (this.local) this.stats = null;
        if (this.showTickets) return;
        if (this.local) { this.cancelWatch(); this.ignored.clear(); await this.loadTree(folder, cx); return; }
        const root = this.sel;
        this.watch(root, cx);
        const mode = this.baseMode, stats = await this.measure(root, main);
        if (this.closed || this.showTickets) return;
        if (this.sel !== root || mode !== this.baseMode) { this.again = true; return; }
        this.stats = stats; this.error = stats.error || null;
        if (this.filter === "all") await this.loadTree(root, cx);
      } catch (e) {
        if (!this.closed) this.error = cut(String(e?.message ?? e), 200);
      } finally {
        this.loading = false;
        this.restUntil = Date.now() + Math.max(REST_MS, Date.now() - this.lastAt);
        if (!this.closed) { cx.notify(); if (this.again) this.refresh(cx); }
      }
    });
  }

  async measure(root, main) {
    const git = (args) => exec("git", [...READ, ...args], { cwd: root, timeout: 20000 });
    const isMain = root === main?.path;
    const head = await git(["rev-parse", "--verify", "-q", "HEAD"]);
    const sha = head.code === 0 ? head.stdout.trim() : null;
    let against = sha || EMPTY_TREE, label;
    if (!sha) {
      label = "No commits yet: every file is new";
      const format = await git(["rev-parse", "--show-object-format"]);
      if (format.stdout?.trim() === "sha256") against = EMPTY_TREE_SHA256;
    }
    else if (isMain || this.baseMode === "head") label = "Uncommitted changes (vs HEAD)";
    else {
      const ref = main?.branch || main?.head;
      const mb = ref ? await git(["merge-base", "HEAD", ref]) : null;
      const name = main?.branch || (ref ? ref.slice(0, 7) : "main");
      if (mb?.code === 0 && mb.stdout.trim()) { against = mb.stdout.trim(); label = `Since ${name}: its commits and uncommitted work`; }
      else label = `No common history with ${name}: uncommitted changes only`;
    }
    const [ns, st, us] = await Promise.all([
      git(["diff", "--numstat", "-z", "-M", against, "--"]),
      git(["diff", "--raw", "--abbrev=4", "-z", "-M", against, "--"]),
      git(["status", "--porcelain=v1", "-z", "--untracked-files=all"]),
    ]);
    if (ns.code !== 0) return { root, label, items: [], error: cut(ns.stderr.trim(), 200) || "git diff failed" };
    // exec() keeps the first 8 MiB and reports success: drop the half record and say that files are missing.
    let partial = false;
    for (const r of [ns, st, us]) {
      const end = r.stdout.lastIndexOf("\0") + 1;
      if (r.code === 0 && (end < r.stdout.length || end >= 8 << 20)) { partial = true; r.stdout = r.stdout.slice(0, end); }
    }
    const lines = parseNumstatZ(ns.stdout);
    const codes = st.code === 0 ? parseNameStatusZ(st.stdout) : Object.create(null);
    const status = us.code === 0 ? parseStatusZ(us.stdout) : { untracked: [], conflicts: [], changed: [] };
    const items = new Map();
    // numstat compares contents: a name-status entry it leaves out only had its stat info change, and is dropped.
    for (const [rel, v] of Object.entries(lines)) items.set(rel, { rel, code: codes[rel] || (v.from ? "R" : "M"), ...v });
    for (const rel of status.conflicts) { const it = items.get(rel); if (it) it.code = "U"; else items.set(rel, { rel, code: "U" }); }
    const untracked = status.untracked.filter((rel) => !items.has(rel));
    const counted = untracked.slice(0, MAX_UNTRACKED);
    let counts = Object.create(null), binary = new Set();
    if (counted.length) {
      const grep = (flags, mark) => exec("sh", ["-c", GREP, "files", flags, mark, ...counted], { cwd: root, timeout: 10000 }).catch(() => null);
      const [c, l] = await Promise.all([grep("-cH", ":1"), grep("-lI", "")]);
      counts = parseCounts(c?.stdout);
      const text = l && l.code >= 0 && l.code <= 2 && new Set(l.stdout.split("\n")); // else stopped before the end
      binary = new Set(text ? counted.filter((rel) => counts[rel] > 0 && !text.has(rel)) : []);
    }
    for (const rel of untracked) {
      const n = counts[rel];
      items.set(rel, { rel, code: "?", ...(n == null ? {} : binary.has(rel) ? { bin: true } : { a: n, d: 0 }) });
    }
    // Another repository: a changed submodule, or an untracked folder with its own .git ("<rel>/").
    for (const rel of st.code === 0 ? parseSubmodulesZ(st.stdout) : []) if (items.has(rel)) items.get(rel).dir = true;
    for (const rel of untracked) if (rel.endsWith("/")) items.get(rel).dir = true;
    const list = [...items.values()].sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
    const dirLines = Object.create(null), dirStates = Object.create(null);
    for (const it of list) {
      const state = fileState(it.code);
      for (let dir = parent(it.rel); dir; dir = parent(dir)) {
        if (!it.bin && (it.a || it.d)) { const d = dirLines[dir] ??= { a: 0, d: 0 }; d.a += it.a || 0; d.d += it.d || 0; }
        if ((RANK[dirStates[dir]] ?? 0) < RANK[state]) dirStates[dir] = state;
      }
    }
    const sum = totals(list);
    return { root, label, isMain, items: list, byRel: new Map(list.map((it) => [it.rel, it])), dirLines, dirStates, sum, partial,
      uncounted: Math.max(0, untracked.length - counted.length) };
  }

  // ── "All": a lazy tree of the selected worktree ──
  resetTree(root) {
    if (this.treeRoot === root) return;
    this.treeRowsCache = this.selected = this.reveal = null;
    this.treeRoot = root; this.entries = new Map(); this.folders = new Set();
    this.ignored.clear();
  }
  async loadTree(root, cx) {
    this.resetTree(root);
    this.limited = false;
    for (const path of ["", ...this.folders]) {
      if (this.closed || this.showTickets || this.treeRoot !== root) return;
      await this.loadFolder(path, root, cx);
    }
    if (this.reveal && !this.closed && this.treeRoot === root) {
      this.treeRowsCache = this.treeRows("", 0, []);
      const index = this.treeRowsCache.findIndex(row => row.path === this.reveal);
      if (index >= 0) { this.treeScroll.scroll_to_item(index, "center"); this.reveal = null; }
    }
  }
  async loadFolder(path, root, cx) {
    let entries;
    try { entries = await directory(path ? `${root}/${path}` : root); }
    catch (e) {
      if (this.treeRoot !== root) return;
      if (!path) throw e;
      this.treeRowsCache = null;
      this.folders.delete(path); this.entries.delete(path); this.ignored.delete(path); return;
    }
    if (this.treeRoot !== root || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.treeRowsCache = null;
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used)))
      .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
    if (!this.local) this.checkIgnored(path, root, this.entries.get(path), cx);
  }
  checkIgnored(path, root, entries, cx) {
    // Keep the last result visible through a refresh. Only the Git checks wait for parents.
    const above = path && this.ignored.get(parent(path));
    const previous = this.ignored.get(path)?.names ?? new Set();
    const batch = { names: previous, ready: ignoredNames(root, path, entries, above).catch(() => new Set()) };
    this.ignored.set(path, batch);
    cx.spawn(async cx => {
      const names = await batch.ready;
      if (this.closed || this.ignored.get(path) !== batch) return;
      batch.names = names;
      if (entries.some(e => previous.has(e.name) !== names.has(e.name))) cx.notify();
    });
  }
  toggleFolder(path, cx) {
    this.treeRowsCache = null;
    this.reveal = null;
    this.selected = this.folders.has(path) ? parent(path) : path;
    if (this.folders.has(path)) {
      for (const f of [...this.folders]) if (f === path || f.startsWith(`${path}/`)) {
        this.folders.delete(f); this.entries.delete(f); this.ignored.delete(f);
      }
    } else {
      this.folders.add(path);
      const root = this.treeRoot;
      cx.spawn(async (cx) => {
        try { await this.loadFolder(path, root, cx); } catch (e) { this.error = cut(String(e?.message ?? e), 200); }
        cx.notify();
      });
    }
    cx.notify();
  }

  open(rel) {
    if (!this.sel) return;
    if (this.treeRoot === this.sel) this.selected = rel;
    openEditor(`${this.sel}/${rel}`, { space: (props() || {}).space, folder: this.view.folder(), root: this.sel });
  }

  // ── New file ──
  endFile() {
    const form = this.newFile;
    if (!form) return;
    this.newFile = null;
    form.input.blur();
    form.input.release();
  }

  beginFile(cx) {
    if (this.newFile) return this.newFile.input.focus();
    const selected = this.filter === "all" && this.treeRoot === this.sel ? this.selected || "" : "";
    const dir = this.folders.has(selected) ? selected : parent(selected);
    const value = dir && this.folders.has(dir) ? dir + "/" : "";
    const input = InputState.new({ placeholder: "path/to/name.ext", value });
    const form = this.newFile = { root: this.sel, input };
    input.set_selected_range({ start: value.length, end: value.length });
    input.on("change", (_e, cx) => { form.error = form.existing = null; cx.notify(); });
    input.on("submit", (_e, cx) => this.submitFile(form, cx));
    input.on("blur", (_e, cx) => { if (this.newFile === form) { this.endFile(); cx.notify(); } });
    input.focus();
    cx.notify();
  }

  submitFile(form, cx) {
    if (this.newFile !== form || form.root !== this.sel || form.busy) return;
    const rel = form.input.value();
    if (!rel.trim() || rel.includes("\0") || /^(?:[a-z]:[\\/]|\\\\)/i.test(rel)
      || rel.split("/").some(part => !part || part === "." || part === ".." || part.toLowerCase() === ".git")) {
      form.error = "Enter a relative file path without .. or .git";
      cx.notify(); return;
    }
    form.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("python3", ["-I", "-c", CREATE_FILE, form.root, rel], { timeout: 5000 });
        if (this.newFile !== form || form.root !== this.sel) return;
        if (r.code !== 0) throw new Error(r.stderr?.trim().split("\n").pop() || "Cannot create file");
        if (r.stdout.trim()) {
          form.error = "Already exists";
          if (r.stdout.trim() === "file") form.existing = rel;
        } else {
          this.endFile();
          this.resetTree(form.root);
          const dirs = [];
          for (let dir = parent(rel); dir; dir = parent(dir)) dirs.push(dir);
          for (const dir of dirs.reverse()) this.folders.add(dir);
          this.treeScroll ??= VirtualListScrollHandle.new();
          this.reveal = rel;
          this.filter = "all"; this.saveView(); this.refresh(cx);
          this.open(rel);
        }
      } catch (e) { form.error = cut(String(e?.message ?? e), 200); }
      finally { form.busy = false; if (!this.closed) cx.notify(); }
    });
  }

  newFileRow(t, form, warnings) {
    return v_flex().id("director-files-new-row").flex_none().px(4).py(3).gap(3).text_size(11.5)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { cx.stop_propagation(); this.endFile(); cx.notify(); }
      })
      .on_mouse_down_out((_e, cx) => { this.endFile(); cx.notify(); })
      .children(warnings.map(text => div().text_color(t.ansi3).child(text)))
      .child(div().h(32).px(8).rounded(radius.action).bg(t.backdrop).border_1().border_color(form.error ? t.danger : t.action)
        .cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Input.new(form.input).h_full().w_full().font_family(t.type.data).text_size(t.type.code).text_color(t.text)))
      .when(Boolean(form.error), el => el.child(h_flex().items_center().gap(6)
        .child(div().text_color(t.ansi1).child(form.error))
        .when(Boolean(form.existing), row => row.child(this.choice(t, "director-files-open-existing", "Open", false, form.existing, cx => {
          if (form === this.newFile) { this.endFile(); this.open(form.existing); cx.notify(); }
        }).on_mouse_down("left", (_e, cx) => cx.stop_propagation())))));
  }

  // ── Drawing ──
  seg(t, id, text, on, tip, action) {
    const button = h_flex().id(id).h(buttonSize.small).px(buttonSize.smallPadding).flex_none().items_center().rounded(5).cursor_pointer().text_size(11)
      .border_1().border_color(on ? t.accent : t.border).text_color(on ? t.foreground : t.dim);
    return hover(t, button, this, id, t.hover, 5)
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => action(cx)).child(text);
  }

  choice(t, id, label, on, tip, action) {
    return smallButton(t, this, id, label, (_, cx) => action(cx))
      .border_color(on ? t.action : t.stroke).text_color(on ? t.action : t.secondary).tooltip(tip);
  }

  counts(t, v, dir) {
    if (!v || (!v.bin && !v.a && !v.d)) return null;
    const box = h_flex().flex_none().gap(12).text_size(12).font_family(t.type.data).when(dir, el => el.opacity(0.8));
    if (v.bin) return box.child(div().text_color(t.dim).child("bin"));
    return box.when(v.a != null, (el) => el.child(div().text_color(t.working).child(`+${thousands(v.a)}`)))
      .when(v.d != null, (el) => el.child(div().text_color(t.danger).child(`−${thousands(v.d)}`)));
  }

  devTag(t, d, live = TicketsPart.liveDevs(this.tickets?.root || this.mainPath, [d])) {
    const st = termState(d), eng = devEngine(d, this.view.statusOf?.(d.address));
    const slug = d.labels?.["director.slug"];
    const tickets = this.tickets?.error ? [] : (this.tickets?.open || []).filter(ticket =>
      TicketsPart.matchDev(ticket, live)?.address === d.address);
    const task = d.labels?.["director.task"];
    const number = TicketsPart.devNumber(d.labels?.["director.number"])
      ?? tickets.map((ticket) => TicketsPart.devNumber(ticket.dev_number)).find(Boolean);
    const name = number ? `Dev #${number}` : d.name || slug || d.address;
    const identity = slug && name !== devTerminalName(slug) && name !== slug ? `${name} · ${slug}` : name;
    const lines = [`${identity} · ${eng ? this.view.engineName(eng) : "Unknown engine"} · ${st || "unknown"}`];
    if (task && task !== slug && !tickets.some((ticket) => ticket.title === task)) lines.push(task);
    for (const ticket of tickets) lines.push(`${ticket.id} · ${ticket.title}`);
    const tip = lines.join("\n");
    const dot = div().id(`director-files-dev-${d.address}`).size(6).flex_none().rounded_full().tooltip(tip)
      .bg(st === "working" ? t.working : st === "blocked" ? t.ansi3 : t.dim)
      .when(st === "working" && !t.reducedMotion, (el) => el.loop("opacity", { from: 0.4, to: 1, period: 1200 }));
    return { dot, engine: eng, tip, name, number, tickets, address: d.address,
      slug: slug && live.get(slug)?.address === d.address ? slug : null };
  }

  // Follow the selected terminal when several share a checkout. A stopped review may
  // still own its branch, but never borrow its number for a replacement terminal.
  inspectorAgent(w, tags) {
    const tag = tags.find(tag => tag.address === this.shown) || tags[0];
    const ticket = tag ? tag.tickets[0] : !this.tickets?.error && w.path !== this.mainPath
      && this.tickets?.open?.find(item => item.status === "review" && item.dev && w.branch === `director/${item.dev}`);
    if (!tag && !ticket) return null;
    return { tag, ticket, number: tag ? tag.number : TicketsPart.devNumber(ticket.dev_number),
      slug: tag ? tag.slug : ticket.dev };
  }

  openTicket(ticket, path, cx) {
    if (this.sel !== path || !this.tickets || this.tickets.error || this.tickets.saving || this.tickets.form) return;
    const current = this.tickets.open?.find(item => item.id === ticket.id);
    if (!current) return;
    this.switchTab(true, cx);
    this.tickets.startForm(current, cx);
    this.fromFiles = true;
  }

  worktreeName(w) {
    return w.path === this.mainPath ? w.branch || w.head?.slice(0, 7) || "detached"
      : w.branch ? w.branch.replace(/^director\//, "") : base(w.path);
  }

  wtChip(t, w, tags) {
    const on = w.path === this.sel, isMain = w.path === this.mainPath;
    const name = this.worktreeName(w);
    const tip = [isMain ? "Main checkout" : "", w.path, w.branch ? `Branch ${w.branch}` : w.detached ? "Detached HEAD" : "",
      ...tags.map((tag) => tag.tip)].filter(Boolean).join("\n");
    const label = h_flex().gap(4).min_w(0).items_center().children(tags.flatMap(tag => [tag.dot, engineIcon(t, tag.engine)]))
      .child(div().min_w(0).truncate().child(name));
    return smallButton(t, this, `director-files-wt-${w.path}`, label, (_, cx) => this.select(w.path, cx))
      .max_w_full().border_color(on ? t.action : t.stroke)
      .text_color(on ? t.action : t.secondary).tooltip(tip);
  }

  worktreeTags(t) {
    const paths = this.worktrees.map((w) => w.path), byWt = new Map();
    const devs = this.devs(), live = TicketsPart.liveDevs(this.tickets?.root || this.mainPath, devs);
    for (const d of devs) {
      const p = devWorktree(d.cwd || d.foreground?.cwd, paths);
      if (p) { if (!byWt.has(p)) byWt.set(p, []); byWt.get(p).push(this.devTag(t, d, live)); }
    }
    return byWt;
  }

  selector(t, byWt = this.worktreeTags(t)) {
    const mine = (w) => w.path === this.mainPath || w.path === this.sel || byWt.has(w.path)
      || (this.mainPath && w.path.startsWith(`${this.mainPath}/.director/worktrees/`));
    const many = this.worktrees.length > FEW_WORKTREES;
    const shown = many && !this.allWorktrees ? this.worktrees.filter(mine) : this.worktrees;
    const hidden = this.worktrees.length - shown.length;
    // The padding stays outside the scroller, so its height is exactly three rows of chips.
    return v_flex().flex_none().py(8).child(h_flex().id("director-files-worktrees").flex_wrap().gap(4).px(12).items_center().content_start()
      .max_h(3 * buttonSize.small + 2 * 4).overflow_y_scrollbar()
      .children(shown.map((w) => this.wtChip(t, w, byWt.get(w.path) || [])))
      .when(many && (hidden > 0 || this.allWorktrees), (el) => el.child(this.choice(t, "director-files-wt-more", this.allWorktrees ? "Fewer" : `+${hidden}`, false,
        this.allWorktrees ? "Show the main checkout, Director worktrees and worktrees with a dev only" : "Show every worktree of the repository",
        (cx) => { this.allWorktrees = !this.allWorktrees; cx.notify(); }))));
  }

  fileRow(t, it) {
    const color = gitColor(fileState(it.code), t), deleted = it.code === "D", nums = this.counts(t, it);
    return h_flex().id(`director-files-f-${it.rel}`).h(CHANGE_HEIGHT).flex_none().px(8).gap(8).items_center().rounded(radius.action)
      .tooltip(deleted ? `${it.rel} · Deleted` : it.dir ? `${it.rel} · Another Git repository` : it.from ? `${it.rel}\nRenamed from ${it.from}` : it.rel)
      .when(!deleted && !it.dir, el => el.cursor_pointer().hover(s => s.bg(t.hover)))
      .child(fileIcon(t))
      .child(data(t, it.rel, 12).flex_1().min_w(0).truncate().text_ellipsis_middle().when(deleted, el => el.line_through()))
      .child(data(t, MARK[it.code] || it.code, 11).flex_none().text_color(color || t.muted))
      .when(Boolean(nums), el => el.child(nums));
  }

  // GPUI consumes each element once. Cache the flattened paths until a folder changes,
  // then build only the visible elements with the current theme and Git snapshot.
  treeRows(prefix, depth, out) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path);
      out.push({ path, entry, depth, open });
      if (entry.dir && open) this.treeRows(path, depth + 1, out);
    }
    return out;
  }

  treeRow(t, { path, entry, depth, open }, S) {
    const ignored = this.ignored.get(parent(path))?.names.has(entry.name);
    const it = entry.dir ? null : S?.byRel?.get(path);
    const state = entry.dir ? S?.dirStates?.[path] : it ? fileState(it.code) : null;
    const color = ignored ? t.dim : entry.dir ? fade(gitColor(state, t), "b3") : gitColor(state, t);
    const nums = this.counts(t, entry.dir ? S?.dirLines?.[path] : it, entry.dir);
    return h_flex().id(`director-files-t-${path}`).h(TREE_HEIGHT).flex_none().pl(8 + depth * 12).pr(8).gap(4).items_center().rounded(radius.action).font_family(t.type.data).cursor_pointer()
      .when(Boolean(ignored), el => el.tooltip("Ignored by git"))
      .when(path === this.selected, el => el.bg(t.selected || t.hover))
      .hover((s) => s.bg(t.hover))
      .child(entry.dir ? div().w(16).flex_none().text_color(ignored ? fade(t.muted, "b3") : t.muted).child(open ? "▾" : "▸") : fileIcon(t))
      .child(div().flex_1().min_w(0).truncate().when(Boolean(color), (el) => el.text_color(color)).child(entry.dir ? `${entry.name}/` : entry.name))
      .when(Boolean(nums), (el) => el.child(nums))
      .when(Boolean(it), (el) => el.child(div().flex_none().w(10).text_size(11).text_color(color || t.dim).child(MARK[it.code] || it.code)));
  }

  fileList(t, tree, S, rows, count) {
    const root = this.sel, s = settings(), id = tree ? "director-files-tree" : "director-files-changed";
    const key = (i) => tree ? (rows[i].entry.dir ? "d" : "f") + rows[i].path
      : (rows[i].code === "D" || rows[i].dir ? "x" : "f") + rows[i].rel;
    // Lazy lists need an explicit height. Measure the space left by the header and any limit notes.
    return v_flex().id("director-files-viewport").relative().flex_1().min_h(0).overflow_hidden()
      .on_size_change(({ height }, cx) => {
        if (height !== this.viewportHeight) { this.viewportHeight = height; cx.notify(); }
      })
      .child(v_virtual_list(id, count, tree ? TREE_HEIGHT : CHANGE_HEIGHT, key, ({ start, end }) => rows.slice(start, end)
        .map((row) => tree ? this.treeRow(t, row, S) : this.fileRow(t, row)))
        .w_full().h(Math.max(1, (this.viewportHeight || 0) / (s.zoom || 1))).flex_none()
        .when(Boolean(tree && this.treeScroll), el => el.track_scroll(this.treeScroll))
        .on_item_click((key, cx) => {
          if (root !== this.sel || (!this.local && !this.mainPath)) return;
          if (key[0] === "f") this.open(key.slice(1));
          else if (key[0] === "d" && this.treeRoot === root) this.toggleFolder(key.slice(1), cx);
        }))
      .child(Scrollbar.vertical(id).absolute().inset_0());
  }

  header(t, w, agent, editing) {
    const actions = [iconButton(t, this, "director-files-refresh", this.loading ? "…" : "⟳", "Refresh now", (_, cx) => {
      if (this.ready) { this.tickets?.refresh(cx); this.refresh(cx); }
      cx.notify();
    })];
    if (w && this.worktrees.length > 1) {
      const index = this.worktrees.indexOf(w), length = this.worktrees.length;
      for (const [id, glyph, direction, step] of [["prev", "‹", "Previous", -1], ["next", "›", "Next", 1]]) {
        const next = this.worktrees[(index + step + length) % length];
        actions.push(iconButton(t, this, "director-files-" + id, glyph, `${direction} worktree · ${this.worktreeName(next)}`,
          (_, cx) => this.select(next.path, cx)).text_size(buttonSize.icon).font_normal());
      }
    }
    if (!props()?.overlay && !this.tickets?.form && !this.tickets?.saving && !this.newFile)
      actions.push(iconButton(t, this, "director-files-collapse", "×", "Hide Inspector · reopen from the top bar", () => this.collapse())
        .accessibility_label("Hide Inspector").text_size(buttonSize.icon).font_normal());
    // Herdr already labels the pane. Only a standalone overlay needs its own heading.
    const block = paneBanner(t, "director-files-header", false);
    const title = h_flex().flex_none().items_center().gap(buttonSize.gap).h(buttonSize.height).min_w(0)
      .child(paneIcon(t, "inspector"));
    if (props()?.overlay) title.child(div().font_semibold().child("Inspector"));
    if (!this.ready || editing || (!this.local && !w))
      return block.child(title.child(div().flex_1()).children(actions));
    if (this.local) return block.tooltip(this.sel)
      .child(title.child(data(t, this.sel).flex_1().min_w(0).truncate().text_ellipsis_middle()).children(actions))
      .child(div().text_color(t.secondary).child("Local folder outside Git"));
    const branch = w.branch || `detached ${w.head?.slice(0, 7) || "HEAD"}`;
    const detail = h_flex().gap(8).items_center().h(paneHeader.metrics).min_w(0).text_color(t.secondary)
      .tooltip(`Git · ${base(this.mainPath)}\n${w.path}\n${branch}\nTickets: ${this.tickets?.path}`)
      .child(svg("mods/director/brand/branch.svg").size(16).flex_none())
      .child(data(t, w.branch ? this.worktreeName(w) : branch).flex_1().min_w(0).truncate().text_ellipsis_middle());
    if (agent) {
      const dev = h_flex().items_center().flex_1().min_w(0).gap(8)
        .child(agentTile(t, agent.number, paneHeader.title, { engine: agent.tag?.engine }))
        .when(!agent.number, el => el.child(div().min_w(0).truncate().child(agent.tag?.name || agent.slug)));
      if (agent.tag) dev.tooltip(agent.tag.tip);
      title.child(dev);
      if (!agent.tag) detail.child(badge(t, "Review", t.review).py(1));
      if (agent.ticket) detail.child(data(t, agent.ticket.id).tooltip(agent.ticket.title));
    } else {
      title.child(div().flex_1().min_w(0).truncate().font_semibold().text_size(t.type.control).child(base(this.mainPath)));
      detail.child(badge(t, w.path === this.mainPath ? "Main checkout" : "Worktree").py(1));
    }
    return block.child(title.children(actions)).child(detail);
  }

  tabs(t, agent) {
    const count = this.tickets?.error ? "!" : this.tickets?.open?.length ?? "…";
    const tabs = h_flex().flex_none().px(8).items_center().border_b_1().border_color(t.divider)
      .child(navTab(t, this, "director-files-files", "Files", !this.showTickets, (_, cx) => this.switchTab(false, cx))
        .flex_1().px(4).tooltip("Browse files"))
      .child(navTab(t, this, "director-files-tickets", "Tickets", this.showTickets, (_, cx) => this.switchTab(true, cx), count)
        .flex_1().px(4).tooltip(this.tickets?.error || "Open project tickets across all worktrees"));
    const slug = agent?.slug, root = this.tickets?.root;
    if (root && slug && /^[a-z0-9_-]+$/.test(slug)) {
      const label = agent.number ? `Dev ${String(agent.number).padStart(2, "0")} · ${slug}` : slug;
      tabs.child(button(t, this, "director-files-notes", "Notes", () => {
        openOverlay({ mod: "director", kind: "dialog", width: 580, height: 0.68,
          props: { part: "inbox", space: this.view.space()?.id, folder: root, slug, label } });
      }, "ghost").flex_1().px(4).text_color(t.secondary).tooltip(`View or leave notes for ${label}`));
    }
    return tabs;
  }

  // The branch and list share one transition. Never pair a new checkout with stale rows.
  render(t = directorTheme()) {
    const w = this.worktrees.find(x => x.path === this.sel);
    const tags = w ? this.worktreeTags(t) : new Map();
    const agent = w && this.inspectorAgent(w, tags.get(w.path) || []);
    const editing = this.showTickets && (this.tickets?.form || this.tickets?.saving);
    const root = v_flex().id("director-files").size_full().min_h(0).overflow_hidden().bg(t.panel).text_color(t.text)
      .font_family(t.type.ui).text_size(12.5);
    const header = this.header(t, w, agent, editing);
    if (!this.ready) return root.child(header);
    const pending = w && !this.showTickets && !this.stats && this.loading;
    const body = v_flex().id("director-files-inspection").flex_1().min_h(0).overflow_hidden()
      .opacity(pending && !t.reducedMotion ? 0.65 : 1);
    body.child(header).child(this.tabs(t, agent));
    if (this.showTickets && this.tickets) {
      const live = TicketsPart.liveDevs(this.tickets.root, this.devs(), d => this.view.statusOf?.(d.address));
      body.child(this.tickets.render(t, this.seg.bind(this), live));
    } else {
      this.renderFiles(body, t, w, tags);
      const ticket = agent?.ticket;
      if (ticket) {
        const busy = this.tickets.form || this.tickets.saving;
        body.child(div().flex_none().px(16).py(8).child(button(t, this, "director-files-ticket", `Open ticket ${ticket.id}`,
          busy ? null : (_, cx) => this.openTicket(ticket, w.path, cx), "secondary", "→").w_full().justify_start()
          .tooltip(busy ? "Finish editing the current ticket first" : ticket.title)));
      }
    }
    root.child(transition(t, body, "opacity", "view"));
    return editing ? root : root.child(this.usageCard(t));
  }

  usageBar(t, limit, tint, id) {
    const used = Math.max(0, Math.min(100, Number(limit.percent))), level = usageLevel(limit);
    return h_flex().id(id).flex_1().min_w(0).gap(8).items_center().tooltip(usageLine(limit))
      .child(div().flex_none().text_color(t.muted)
        .child((limit.label === "week" ? "wk" : limitName(limit.label)) + (limit.model ? ` ${cut(limit.model, 7)}` : "")))
      .child(div().flex_1().min_w(0).child(progressBar(t, used, usageColor(t, level, tint))))
      .child(data(t, `${Math.round(used)}%`, 12).flex_none().text_color(usageColor(t, level, t.text)));
  }

  usageRow(t, row, index) {
    const status = usageStatus(row.limits), tint = engineTint(row.engine, t);
    const account = row.account ? `${row.account.label}${row.account.default ? " (default account)" : ""}` : "Default account";
    const who = row.roles.length > 1 ? "Lead and devs" : row.roles[0] === "lead" ? "Lead" : "Devs";
    const tip = [`${row.name} · ${who}`, `Account: ${account}`, ...row.limits.map(l => usageLine(l)), status?.text].filter(Boolean).join("\n");
    const id = `director-files-usage-${row.engine}-${index}`;
    return v_flex().id(id).gap(4).py(4).tooltip(tip)
      .child(h_flex().gap(8).items_center()
        .child(engineIcon(t, row.engine, 18))
        .child(div().flex_none().text_size(13).font_semibold().child(row.name))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(cut(row.account?.label ?? "default", 28)))
        .child(div().flex_none().text_color(usageColor(t, status?.level, t.secondary)).child(status?.label ?? "")))
      .child(h_flex().gap(16).items_center().children(usageBars(row.limits).map((l, i) => this.usageBar(t, l, tint, `${id}-${i}`))));
  }

  usageCard(t) {
    const hidden = this.usageHidden;
    const card = v_flex().id("director-files-usage").flex_none().border_t_1().border_color(t.divider).px(16).py(4).text_size(11.5)
      .child(button(t, this, hidden ? "director-files-usage-show" : "director-files-usage-hide", "Plan usage",
        (_, cx) => this.showUsage(hidden, cx), "ghost").px(0)
        .tooltip(hidden ? "Show the Plan usage card" : "Hide the Plan usage card")
        .child(div().flex_1()).child(div().text_color(t.secondary).child(hidden ? "▸" : "▾")));
    if (hidden) return card;
    const rows = this.view.planUsage?.();
    if (!rows?.length) return card.child(div().pb(8).text_color(t.muted)
      .child(rows == null ? "Waiting for the first usage report…" : "No usage reported yet: it shows after each agent's first session"));
    return card.child(v_flex().id("director-files-usage-rows").max_h(this.newFile ? 96 : 156).overflow_y_scrollbar()
      .children(rows.slice(0, USAGE_ROWS).map((row, i) => this.usageRow(t, row, i))));
  }

  renderFiles(root, t, w, tags) {
    const S = this.stats?.root === this.sel ? this.stats : null;
    const list = v_flex().id("director-files-list").flex_1().min_h(0).overflow_hidden().px(8).py(4);
    const note = (text, color) => div().p(8).text_size(12).text_color(color || t.dim).child(text);
    if (!w && this.error) return root.child(list.child(note(this.error, t.ansi1)));
    if (!this.local && !w) return root.child(list.child(note("Loading…")));
    if (this.local) return this.renderTree(root, list, note, t);
    const warnings = (tags.get(this.sel) || []).map(tag => `${tag.name} is working in this worktree`);
    const tip = [`New file in ${this.worktreeName(w)}`, ...warnings].join("\n");
    root.child(this.selector(t, tags));
    const isMain = this.sel && this.sel === this.mainPath;
    const mainName = this.worktrees.find((x) => x.path === this.mainPath)?.branch || "main";
    root.child(h_flex().flex_none().flex_wrap().gap(4).px(12).pb(4).items_center()
      .when(Boolean(this.sel) && !isMain && Boolean(w), (el) => el
        .child(this.choice(t, "director-files-base-branch", `Since ${cut(mainName, 18)}`, this.baseMode === "branch",
          `This worktree's commits and uncommitted work, from where it left ${mainName}`, (cx) => this.setBase("branch", cx)))
        .child(this.choice(t, "director-files-base-head", "Uncommitted", this.baseMode === "head", "Only the changes not committed yet (vs HEAD)", (cx) => this.setBase("head", cx))))
      .child(div().flex_1())
      .child(h_flex().flex_none().gap(4)
        .child(this.choice(t, "director-files-filter-changed", "Changed", this.filter === "changed", "Changed files only", (cx) => this.setFilter("changed", cx)))
        .child(this.choice(t, "director-files-filter-all", "All", this.filter === "all", "Every file, with the counts of the changed ones", (cx) => this.setFilter("all", cx)))
        .child(this.choice(t, "director-files-new", "+", Boolean(this.newFile), tip, cx => this.beginFile(cx)).text_size(15).text_color(t.foreground))));
    if (this.newFile) list.child(this.newFileRow(t, this.newFile, warnings));
    if (S && !S.error) {
      root.child(h_flex().id("director-files-totals").flex_none().px(16).h(32).gap(16).items_center()
        .text_size(t.type.control).text_color(t.secondary).tooltip(S.label)
        .child(div().flex_1().min_w(0).truncate().child(plural(S.sum.files, "changed file")))
        .child(data(t, `+${thousands(S.sum.a)}`).text_color(t.working))
        .child(data(t, `−${thousands(S.sum.d)}`).text_color(t.danger)));
      if (/^(No commits|No common)/.test(S.label)) root.child(note(S.label, t.attention));
    }
    if (!S) return root.child(list.child(this.error ? note(this.error, t.ansi1) : note("Loading…")));
    if (S.error) return root.child(list.child(note(S.error, t.ansi1)));
    if (this.filter === "all") return this.renderTree(root, list, note, t);
    if (S.items.length) list.child(this.fileList(t, false, S, S.items, Math.min(MAX_ROWS, S.items.length)));
    else list.child(note("No changes"));
    return root.child(list
      .when(Boolean(S.partial), (el) => el.child(note("Too many files for Git to list here: some are missing", t.attention)))
      .when(S.items.length > MAX_ROWS, (el) => el.child(note(`Showing ${thousands(MAX_ROWS)} of ${thousands(S.items.length)} files`)))
      .when(S.uncounted > 0, (el) => el.child(note(`Lines not counted for ${plural(S.uncounted, "untracked file")} (over ${MAX_UNTRACKED})`))));
  }

  renderTree(root, list, note, t) {
    const rows = this.treeRoot === this.sel ? (this.treeRowsCache ??= this.treeRows("", 0, [])) : [];
    if (rows.length) list.child(this.fileList(t, true, this.stats?.root === this.sel ? this.stats : null, rows, rows.length));
    else list.child(note(this.loading ? "Loading files…" : "No files"));
    return root.child(list
      .when(Boolean(this.limited), (el) => el.child(note("List limited to 500 entries per folder and 5,000 in all"))));
  }
}
