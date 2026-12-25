# Director migration interfaces · T-109

See [the upgrade guide](UPGRADING.md) for user instructions. The guide runs from a fetched
revision or the installer. It stages the helper outside the installation clone. The helper
coordinates preparation, the home transaction and first use through the following Python
3.9+ standard-library APIs.

## File ownership

| Commit | Production files | Tests |
|---|---|---|
| 2A | `migration/home/__init__.py`, `migration/home/journal.py`, `migration/home/drain.py`, `migration/home/herdr.py` | `tests/migration/test_home.py`, `tests/migration/test_herdr.py` |
| 2B | `migration/project/__init__.py`, `migration/project/git.py`, `migration/project/records.py` | `tests/migration/test_project.py`, `tests/migration/test_records.py` |

Use the implicit `migration` namespace. Neither package imports the other or edits shared fixtures.
Export the functions below from each package. Inputs are absolute canonical `pathlib.Path` objects.
On disk and between packages use JSON values with UTF-8 strings, absolute paths and full Git OIDs.
Use `ValueError` for invalid input or conflicts, `BlockingIOError` for deferrals, and propagate unexpected
I/O failures. Include the operation and affected path or ID in errors, omit contents and credentials.

## Action protocol and durable journal · 2A

The coordinator builds a complete ordered list before writing any product state. Each package implements
the same two functions for **its own** action types.

```python
inspect(action: dict) -> str                 # "before", "after" or "conflict"
apply(action: dict, *, reverse: bool) -> None
```

An action describes one recoverable mutation. Inspection is read-only and tests both source and destination.
Applying forward requires the exact before state, applying in reverse requires the exact after state.
Recheck at mutation time and refuse replacement of unknown data. Never execute commands taken from JSON.
Handlers validate types, operation allowlists and containment against the caller's trusted scope, including on resume.
Each package exports `Adapter(root: Path)` with these two bound methods. The home adapter also
accepts keyword-only `rpc=None` and rejects document operations if no transport is supplied.
For example, 2B can test its own actions without importing 2A.

```python
from migration import project

ops = project.plan(lab.root, stage=lab.root / ".director-stage-test")
handler = project.Adapter(lab.root)
for action in ops:
    assert handler.inspect(action) == "before"
    handler.apply(action, reverse=False)
    assert handler.inspect(action) == "after"
```

The example is for isolated tests. Production passes the bound methods to the runner below.

The home package exports the transaction runner.

```python
run(directory: Path, *, scope: str, root: Path, actions: list, inspect, apply,
    check, reverse: bool = False, checkpoint=None) -> dict
```

`directory` is the locked private journal directory, outside either renamed tree. For home use
`H/data/.director-migration`, for a Git project use `<absolute-common-git-dir>/.director-migration`.
Bind to the canonical app home H or main worktree P respectively. Reject symlinks, foreign ownership,
wrong scope, changed root identity and unknown versions. Keep one current `journal.json` per scope.
Each rename records the exact source and destination and their before and after identities.
A null identity requires the path to be absent. The [project tests](../tests/migration/test_project.py)
exercise the journal on either side of the move.

* Each new plan gets a random transaction ID. Step identity is its zero-based index. Action keys are exactly
  `kind`, `args`, `before`, `after`. The latter three are objects specific to the handler. Store both
  directions, including old and new exact bytes encoded as base64 for small structured edits or verified private sidecar
  references. Fingerprints include file type, mode and SHA-256 for files, literal link text for symlinks.
  A directory rename binds device and inode. Keep large payloads in place. Never journal credentials.
* Use directory mode 0700, file mode 0600. Write a sibling temporary, fsync, atomically replace and
  fsync the parent at every transition. Save the complete plan with all steps `pending` before the first
  mutation. Phases are `planned`, `applying`, `committed`, `reversing`, `rolled_back`.
* For each pending step call `check()`, verify before, persist `intent`, apply, verify after, persist
  `done`. Invoke optional `checkpoint(index, point)` at `intent`, `applied` (before saving done) and
  `done`. Inject failures by raising there. Never mark completion on error. Leave recoverable state.
* Resume with `actions=[]` and the saved plan. A nonempty replacement must match exactly. For intent,
  advance if after, retry if before, otherwise stop. Never replay a completed prefix whose paths may
  have moved again. Reverse in descending order, settling any in-flight intent first. Use `undo_intent`
  and `undone` with the same checks inverted. Skip never-started steps. Interrupted reverse resumes
  in reverse only. Return the final journal. Repeating a finished direction performs no writes.
  Rolling back after new user edits needs a newly validated inverse plan at integration time.

## Drain gate · 2A

```python
gate(home: Path, *, project: Optional[Path], probe) -> None
```

The coordinator passes a zero-argument `check` closure calling this API. Acquire the stable home gate
before the per-install lock and data flock, then the common project lock before folder, counter and
queue locks. Never re-open a moved lock path. Hold the relevant locks across validation and execution.
Preflight before locking is advisory. Run again under lock, before each mutation and on resume or undo.

`probe()` returns a fresh object with these required keys.

| Key | Meaning |
|---|---|
| `complete` | True only after checking the exact local core(s), homes, all sessions and writers. |
| `window_closed` | Required true for a home cutover. For an open project, the coordinator must instead pause its UI writers. |
| `terminals` | List of complete local hc get records. Enumerate with hc ls, then fetch each address. Include hidden sessions and pane-less devs. |
| `leads` | Private leads registry keyed by terminal address, including ended records. |
| `blockers` | List of objects with `project` (canonical string or null for global) and `reason` covering writers, saves, callbacks, pending sends, active claims and unstable scope. |

Return normally only when safe. Missing, stale, malformed or ambiguous evidence defers. For
`project=None` consider the entire installation. Otherwise filter by verified root and include all
unscoped blockers. Match current and legacy role/marker labels, registry and cwd, including worktrees.
An old idle agent can still run callbacks. Require its orderly exit. A verified returned shell with no
pending input is eligible to preserve. A durable queued event alone is not an active send. Never kill,
relabel, type, launch or acknowledge as part of this check. Commit 2B uses a stub `check()` in its
tests. No production default permitting an unobserved migration.

## Home and Herdr · 2A

```python
plan(home: Path) -> list
rebind(document: dict, *, pane_ids: set) -> dict
read_document(rpc) -> dict
write_document(rpc, *, version: int, value: dict) -> int
```

Plan read-only operations for moving the owned data directory and converting stores and shared settings.
Use `home.*` action kinds. Fail on both directories or conflicting keys absent an existing journal.
Preserve private queue, inbox, settings, account, draft and session contents. Keep store filenames and
nested serialized values. Translate the layout stamp to `director-9`. Defer worktree path changes until
the corresponding project commits. Installer publication, hook migration and real discovery follow later.

The injected `rpc(method, params)` returns the decoded JSON-RPC result or raises. Use `doc.get` and
`doc.set` on local document `herdr-app`, with expected version and full value on set. Return the new
version and verify readback. The home adapter uses kind `home.document` with `args` containing
`pane_ids` (array of strings), `version` (initial expected version) and `core_id` (validated by the
coordinator on each attempt). Store the respective document values in `before.value` and `after.value`.
The current version can advance even during rollback. Compare the content before writing, and never
issue a second set if a previous write succeeded before a crash. A conflict requires another read and validation. Never overwrite another
writer's version. Reject unrecognized shapes and oversized writes (1 MiB). Bind the document action
to the selected core and store both subtrees for an inverse using the then-current version.
`rebind` takes the get result `{version, value}`, returns an independent result of the same shape,
and changes only approved block `content.mod` values under `spaces[].tabs[].root`. Walk nested children.
Reject ambiguous, missing or foreign IDs. Preserve props order, custom titles, IDs, weights, terminals,
focus, unrelated metadata and **Inspector**. Do not edit core files, shipped layouts or host renderers.

## Project and Git · 2B

```python
plan(root: Path, *, stage: Path) -> list
```

Return ordered `project.*` actions for one verified main worktree. The coordinator supplies a unique
absent sibling stage under P on the same filesystem and calls the gate before using the plan.
No migration on import, no home or core writes. A second plan on an already verified destination
is empty. An interrupted migration uses the saved journal before attempting new discovery.

1. Inspect both real metadata paths and tracking, common excludes, NUL-delimited worktree registrations,
   attached and detached HEADs, local refs, branch config, backlinks and ownership. Refuse collisions,
   locked, missing, nested, cross-device, unsafe or ambiguous cases before mutation. Keep unrelated refs
   and custom paths intact. Snapshot tips, index, staged and unstaged contents, untracked and ignored data.
2. Protect source, destination and staging via narrow common excludes, preserving user lines and modes.
   Move each eligible tree to staging with Git, rename the metadata directory once, then move each tree
   back under the new path with Git. Rename checked-out branches from the owning worktree with
   `git branch -m`. Preserve upstream and detached state. Verify both registrations and contents after
   each leg. No force, checkout, reset, stash, clean, prune or remote changes. Repair only a uniquely
   proven interrupted registration. Otherwise stop with the paths needed for recovery.
3. Translate validated structured paths including ticket `investigation_report` and its matching run
   `report.json`. Reject links and paths escaping the run. Preserve evidence bytes, history, decisions,
   handoff, memory, IDs, counters, timestamps and user prose. Outstanding review tokens need fresh
   confirmation. Leave the project ready for a later coordinator to translate draft and store selections
   using the verified `src` and `dst` pairs in move actions. Use `project.move` for each Git leg with
   `args` containing `src`, `dst` and `slug`. Pair legs by slug. Use `project.rename` for the metadata
   parent as shown in the journal example. Remove only owned temporary excludes and
   empty staging. Verify reverse and retry on the same dirty tree.

## Frozen fixtures and acceptance

Run `python -m pytest -q tests/migration` with pytest installed. The `lab` fixture in
`tests/migration/conftest.py` gives each test its own temporary HOME, Git project, app, stub commands
and local-only Git environment. It changes cwd to `lab.root`. Use `lab.run(*argv, cwd=...)` for stdout
or `lab.git(*args, cwd=...)` for Git. Do not use the caller's home, sockets, hooks, account or branch.

| Input | Purpose |
|---|---|
| `baseline/tree.txt`, `install.json` | Git modes and blob inventory at the pinned pre-cutover revision, with expected launcher, keys, command families, manifest labels and hooks. `lab.install("copy")` or `lab.install("link")` materializes one real historical install per test and returns its manifest. Requires local history at the pinned commit. Only those cases skip in a shallow export. |
| `tickets.json`, `report.json`, `queue.json`, `inbox.json`, `events.json` | Outputs from the pinned CLIs on synthetic inputs. `@ROOT@` expands to the canonical temporary project. Includes a reviewed investigation, linked decision, pending comment, note cancellation and blocked dev event. |
| `home.json`, `core.json`, `terminals.json` | Synthetic app files, nested Herdr document and busy session records. `@APP@` and `@ACCOUNT@` are private test paths. `lab.fixture(name)` returns a fresh expanded object. The core starts without live terminals. Write the busy list to `lab.core / "terminals.json"` to exercise deferral. `fake_hc.py` supports ls, get and sequential newline JSON-RPC over connect. |
| `lab.root`, `lab.meta`, `lab.work`, `lab.app`, `lab.data` | Two real linked worktrees, one dirty with both index and filesystem edits, a second slug already starting with `dr-`, draft revisions and private data. Compare `lab.inventory(path)` for modes, links and contents and `lab.git_inventory(work)` for refs, registrations, HEAD, status and index. Check admin backlinks separately. |

2A tests must cover interruption on both sides of mutation, stale versions, mixed unrelated panes,
untrusted ownership, blocked and incomplete observations, scoped deferral and no-op retry.
2B tests must cover dirty round trips, interrupted moves, ref/path collisions, unsafe report targets,
locked trees, preserved user excludes and no-op retry. Run both complete suites before integration.

Later commits use `dr-<slug>` with the entire raw slug, Director-only commands and no runtime aliases.
Preserve the D in the launcher and Director-owned views. The optional personal Herdr layout is a
separate ticket. The interface names above do not authorize any live migration.

## Runtime contract

These names bind the Python tools and the Herdr UI after cutover. Historical spellings are
migration inputs only. Keep the existing CLI arguments, JSON shapes, exit codes, event IDs and
revision checks.

### Paths and state

- Use `director` for the mod, program and tab id, `mod:director` for the keys section and
  `director.{save,find,goto,find-next,find-prev}` for editor actions. Keep the Inspector title.
- H is `HERDR_APP_HOME` (default `~/.config/herdr-app`), D is `H/data/director`. Run tools
  from `H/mods/director/bin/director-*`. Read the playbook and prompts from
  `H/mods/director/lead/`, with the mirror in `D/lead/`. Use the `director` skill only.
- P is the canonical main checkout. Resolve worktree registrations before using P as the
  project key. Use `P/.director/{tickets.json,learned.md,lead-state.md,memory.md,dev-number.lock}`,
  `P/.director/{runs,worktrees}/<slug>` and the local branch `director/<slug>`.
- Python and JS share D's `config.json`, `state.json`, `agents.json`, `install.json`,
  `update.json`, `restart.json`, `leads.json`, `lead-sessions/<encoded-space>.json`,
  `ticket-queue.json`, `events/<root-hash>.json`, `inboxes/<root-hash>/<slug>.json` and
  `drafts/`. Keep the SHA-256 of UTF-8 P for root hashes, with no trailing slash added.
  The UI passes D to private commands and D's queue path to ticket operations. Keep private
  authority out of the checkout. The status cache root is `${XDG_CACHE_HOME:-~/.cache}/director`.
- Only the UI writes Herdr localStorage during normal operation. Under D keep `store-*.json`
  and use `director.panes`, `director.layout` (stamp `director-9`), `director.brief.<root>`,
  `director.files`, `director.files.view`, `director.files.tab.<space-or-folder>` and
  `director.tickets.view.<root>`. Shared keys are `director.rev`, `director.settings.rev`
  and `director.editor.wrap`. Preserve serialized props, revisions and unknown fields.

### Launch and delivery

- A dev slug is 1–29 characters from `[a-z0-9_-]`, without outer hyphens. Accept raw slugs,
  including `dr-x`. The terminal name is exactly `dr-` plus that slug, so `dr-x` becomes
  `dr-dr-x`. Read the complete slug from `director.slug`. Never strip a prefix from a slug.
- Dev labels are `director.role=dev`, `director.engine`, `director.task`, `director.slug`,
  `director.number`, `director.launch`, `director.instance`, `director.project` and
  `director.lead` when the parent terminal is known. The project is P. The lead is the
  parent's hc address. The launch fingerprint covers the effective launch and the instance
  distinguishes successive devs. Check ownership, address, project and instance before acting.
  A matching terminal name alone grants no authority.
- Lead and feed markers use `director-lead-<time>-<random>` and `director-feed-<time>-<random>`
  in argv and `director.marker`. Keep hc addresses, `herdr.*` labels and engine session IDs
  intact. Match space, project, shell, engine and account before resuming.
- Keep `_lead start|resume|observe|notified|end` and `_feed`. Preserve the real read stamp in
  `resumed_from` until explicit acknowledgement. Read the full book, run
  `director-dev lead-sync --ack`, then `director-dev context` before dispatch. Send at most
  one automatic idle reminder per playbook hash and launch. Claude receives the core and
  full book. Codex receives the core and path. Expand `{{CORE}}`, `{{PROJECT}}` and `{{LEAD_MD}}`.
- Use only `DIRECTOR_{CLAUDE,CODEX,AGY,BIN,DEBUG,USER_STATUSLINE,NO_AUTO_UPDATE,UI_SANDBOX}`
  for product overrides. Empty `DIRECTOR_USER_STATUSLINE` suppresses the user's hook. Keep
  `CLAUDE_CONFIG_DIR`, `CLAUDE_SKILLS`, `CODEX_HOME`, Herdr, hc and XDG variables unchanged.
- Prefix all generated messages with `Director: `. A wake-up starts with `Director: event`
  and grants no authorization. Explicit UI actions start with `Director: the user`. An inbox
  wake-up starts with `Director: run director-dev inbox --mine`. Reminders use the same
  product prefix. Brief excludes generated messages and lead prompts from user turns.
  Preserve claims, turn guards, idempotency and pending work across restarts.
