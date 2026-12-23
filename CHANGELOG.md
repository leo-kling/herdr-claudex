# Changelog

Every push to main bumps the patch version; entries come from commit subjects.

## [0.1.75] - 2026-12-23

- Settings hides duplicate Claude models and labels saved or pinned versions as fixed (cbc85f9)
- Add links to GitHub, the issue form and the MIT license at the bottom of the Changelog (58aea18)

## [0.1.74] - 2026-12-23

- Say that the Director layout option only adds the Director icon (66d6d77)

## [0.1.73] - 2026-12-23

- Retry the project check while an install holds the lock (d693fd3)

## [0.1.72] - 2026-12-23

- Tell the lead not to wait on dev rows (ca5c868)
- Fix watcher tests on Python 3.12 (383c723)
- Keep one sidebar row per live dev, working or idle (95e0c55)
- Add Branches and Open PR/MR delivery options (8644b45)
- Order levels Local, Ask, Auto push: Ask now merges locally and asks before pushing (fc186c7)
- Spread load across providers by default (098c742)
- Show activity watcher work as lead helper rows (cd0fbf8)

## [0.1.71] - 2026-12-23

- Keep a successful turn when its log cannot be saved (c227810)
- Give each integration level its own icon (d566f86)
- Add Spread load across providers for new devs (5bce579)
- Forget plan limits when a config folder signs in to another account (5e79afe)
- Keep every Claude plan window of an account shown (a50be0d)

## [0.1.70] - 2026-12-23

- Keep integration and lead decisions project-specific (acf65d6)
- Separate integration levels from lead decision presets (999e6bf)

## [0.1.69] - 2026-12-23

- Install the issues skill across migrations and make copy updates retryable (014e28c)
- Check the GitHub command and both Claude skills in the distribution (f05e0d2)
- Let a pasted issue link and a named issue be handled (2138538)
- Teach Director leads to triage GitHub issues and announce verified fixes (015d2b0)
- Respect skip timing and prior resolutions in GitHub issue triage (4bd3e7a)
- Add director-github for issue triage and duplicate-checked replies (ce81df6)

## [0.1.68] - 2026-12-23

- Show a working lead only once in Herdr’s Agents list (279fc82)
- Show Tech lead and Dev team icons on ticket assignments (0c3d223)

## [0.1.67] - 2026-12-23

- Keep migrated projects working after macOS renumbers the volume (a40fd3d)

## [0.1.66] - 2026-12-22

- docs: move the video link into the header links (c2ee73a)

## [0.1.65] - 2026-12-22

- docs: shrink the README video to one line (d9f5cfb)

## [0.1.64] - 2026-12-22

- Require Git 2.31 or later before installing, upgrading or migrating (7bdc1b2)
- ci: pin setup-uv to an existing tag (81a0a07)
- ci: require Python and Node tests before releasing the tested commit (f28b9b9)

## [0.1.63] - 2026-12-22

- docs: add the product video to the README (6c7ca46)

## [0.1.62] - 2026-12-22

- Give Tech lead, Dev team and Inspector distinct header icons (cbdfdbe)

## [0.1.61] - 2026-12-22

- Keep the last dropdown option visible in short windows (91d24e6)
- Add a mouse and keyboard accent picker to Settings (55f7831)

## [0.1.60] - 2026-12-22

- Refresh verified Dev team feeds after monitor updates (5327e97)

## [0.1.59] - 2026-12-22

- Report project activity to Herdr from the Dev team pane (7d4c035)

## [0.1.58] - 2026-12-22

- Warn when a lead or dev launcher drops Director arguments (70e7663)
- Show elapsed time beside progress on live dev cards (aca99f9)

## [0.1.57] - 2026-12-22

- Move the upgrade guide for earlier installs to docs/UPGRADING.md (854248f)

## [0.1.56] - 2026-12-22

- Customize the Director accent and label projects in Settings (7a3018a)
- Select effort by model and combine model and effort in session headers (348d9b1)

## [0.1.55] - 2026-12-22

- Refresh account model menus and effort choices from local engine catalogs (ed41505)
- Require per-project consent for Auto issue (5a0895f)

## [0.1.54] - 2026-12-21

- feat(layout): copy the active personal layout and preserve custom renderers (bbf3b9c)
- feat(layout): add opt-in Director marks to Herdr tabs and pane headers (b24870f)
- fix(director): match private report names on word boundaries and explain refusals (58fc925)
- feat(director): add opt-in public issue reporting for Director faults (36774ab)

## [0.1.53] - 2026-12-21

- fix(migration): serialize project first use and preserve existing Director branches (db3d587)
- Use the lead account for devs on the same engine (b83545b)
- fix(director): reject delegated lead questions even without --wait (d9f1b5e)
- feat(director): prevent lead waits for delegated decisions (9750f85)
- Keep decision forms and actions reachable in small panes (f9a7884)

## [0.1.52] - 2026-12-21

- feat(director): guide upgrades and finish the sandbox and release cutover (8590215)
- feat(migration): integrate Director cutover and first-open project recovery (55efeb2)
- feat(director): switch Herdr views, storage and lead messages to Director (78a6420)
- feat(director): switch Python tools and lead sessions to the Director runtime (14bea04)
- docs(migration): agree on Director runtime names across CLI and UI (968919f)
- refactor(director): move the mod, commands and skill to their Director paths (2280a86)
- feat(migration): prepare verified upgrades before changing linked checkouts (ace3821)
- feat(migration): plan reversible project, worktree and report migrations (b3b3e1c)
- feat(migration): journal home changes and rebind verified Herdr panes (ca2e330)
- test(migration): freeze the pre-cutover baseline and define transaction interfaces (3799b7a)

## [0.1.51] - 2026-12-21

- fix(director): fill the Inspector pane and identify devs by engine (30bd34f)

## [0.1.50] - 2026-12-21

- fix(update): swap verified copies and defer busy linked pulls (807dd0c)

## [0.1.49] - 2026-12-21

- Align Director pane headers and terminal titles, compact controls and keep the version visible (03bbf73)

## [0.1.48] - 2026-12-21

- Add a 1280x640 Director social preview image for GitHub (f45aed8)

## [0.1.47] - 2026-12-21

- Point the README clone URL at the renamed herdr-director repository (f1225d1)

## [0.1.46] - 2026-12-21

- feat: add Director command, environment and skill aliases alongside Claudex (be5d71a)

## [0.1.45] - 2026-12-21

- Add a project-specific Brief beside the native Tech lead terminal (84e2210)

## [0.1.44] - 2026-12-21

- Introduce Director and explain how to delegate product decisions in Herdr (37a4f84)

## [0.1.43] - 2026-12-21

- Reuse Director navigation icons on the Board and check linked decision counts (0bf213d)
- Tighten Director section labels and separate decision metadata (87f4828)
- Redesign the Director Board, ticket drawer and decision flow (7bf1e3d)

## [0.1.42] - 2026-12-21

- Redesign Director navigation, controls and project settings (5cd027d)

## [0.1.41] - 2026-12-21

- T-94 Redesign the Director tech lead and dev team panes (5f9812d)

## [0.1.40] - 2026-12-21

- T-96 Redesign the Inspector and file editor with Director controls (4776a70)

## [0.1.39] - 2026-12-21

- Build the Director design system and migrate Herdr surfaces (9bcf4a2)

## [0.1.38] - 2026-12-21

- Files: dim Git-ignored entries in All for each worktree (d75c388)

## [0.1.37] - 2026-12-21

- Read the live checkout version for linked Claudex installs (9756639)

## [0.1.36] - 2026-12-21

- Make playbook re-read reminders silent for the user (8b2a06c)

## [0.1.35] - 2026-12-21

- Add confirmed project exit to the Claudex bar and resume on Start lead (8ef5a3b)

## [0.1.34] - 2026-12-21

- Read the shared lead handoff at startup and clarify same-version playbook changes (1880798)
- Give leads their role at launch and flag missing playbook acknowledgements (a1e3788)

## [0.1.33] - 2026-12-21

- Share lead handoffs, project memory and instructions across engines (7973bba)

## [0.1.32] - 2026-12-21

- Wrap long decision text and let answer buttons grow to fit (fcc754d)

## [0.1.31] - 2026-12-21

- Scope ticket progress to each handoff, exclude pauses and retain investigation reports (f712761)

## [0.1.30] - 2026-12-21

- Files: create and open a new file in the selected worktree (ef91d82)
- Supersede queued ticket requests when the user reassigns or withdraws them (c771265)
- Describe queued and dev starting in the README and contract (22c4491)
- Distinguish queued requests, dev startup and history on cards and explain CI review (0aeb4e7)

## [0.1.29] - 2026-12-21

- Add the per-project Decisions menu beside Integration (51ea13d)
- Restore repo change approvals below Full auto and document Decisions (e6f16f9)
- Read per-project Decisions and apply them to lead choices and actions (cceebe0)

## [0.1.28] - 2026-12-20

- Clear "Updating…" as soon as a reloaded mod finds an apply it did not start (d9da0f0)

## [0.1.27] - 2026-12-20

- Allow revision-only edits and Resume on paused tickets (99425a4)
- Guard editor saves with the ticket revision and refresh on conflicts (0d57d3c)
- Verify ticket dev identity, show live activity and reconcile concurrent edits (166f6f5)
- Tell the lead to show its activity on dev tickets (c150bed)

## [0.1.26] - 2026-12-20

- Detect outdated lead playbooks and request a full re-read (8e94c82)
- Guard automatic ticket transitions and track lead activity (916cc5d)

## [0.1.25] - 2026-12-20

- Choose the project integration level from the bar and move Swap to the ⋯ menu (1821fe7)

## [0.1.24] - 2026-12-20

- Clear a stuck "Updating…" when a mod reload ends the apply task (12c5522)

## [0.1.23] - 2026-12-20

- Add Full auto integration with reviewable lead decisions and flagged changes (4001129)

## [0.1.22] - 2026-12-20

- Keep UI sandbox sockets below the macOS path limit (22df35a)
- RECIPE: new tickets default to backlog, play button moves them to todo (07eddf5)
- Default new tickets to backlog in the UI and add a one-click move to todo (db6cff6)

## [0.1.21] - 2026-12-20

- Default uncapped away concurrency to the selected Dev ticket count (4ce59f9)
- Add bounded away mandates, dispatch checks and linked return summaries (384943f)

## [0.1.20] - 2026-12-20

- Follow GitHub checks on reviewed tickets and wake the lead on new failures (17ce47b)
- Queue private dev notes from cards and remind verified idle sessions (39b106d)

## [0.1.19] - 2026-12-20

- Wake verified idle leads with private project event batches (8af6530)
- Add investigation tickets with Markdown review and confirmed implementation (c5e9613)
- Add To decide to the Board with revision-checked answers and linked ticket waits (04cde53)

## [0.1.18] - 2026-12-20

- Add engine-reviewed dev permissions for Claude Code and Codex (32bb7eb)
- Cap concurrent devs per project and show ready tickets waiting for a slot (3669787)

## [0.1.17] - 2026-12-19

- Retake the Settings shot with the Integration choices (658af46)

## [0.1.16] - 2026-12-19

- Resume the last verified lead session after a core restart (c3bee5f)
- Recover the lead and feed in their own panes after a reboot (6faa208)

## [0.1.15] - 2026-12-19

- Note extra Codex prompts through symlinked folders in Ask first mode (9e31186)
- Lead the Claudex README with five benefits of parallel coding (d1a4562)
- Require a README update or a Docs trailer for user-facing changes (0e48a2e)
- Keep looking for parallel work across lead tasks and project tools (f72a813)
- Make parallel work the default for Claudex leads (b878688)
- Run the Python tests in parallel and both suites at once (0529e43)

## [0.1.14] - 2026-12-19

- Read the integration level per project only, as Settings shows it (ef23a60)
- Gate lead integration on the current project setting and full checks (eca3530)
- Add per-project integration choices to Lead settings (6acf80d)
- Report flow metrics for all completed tickets in claudex-ticket stats (5e56fdd)
- Retake the README picture on v0.1.13 (e3863ce)

## [0.1.13] - 2026-12-19

- Use Auto as the initial Board layout (0a202a8)
- Show Dev Team plan usage only in badge tooltips (614d878)

## [0.1.12] - 2026-12-19

- Tell Update when the clone has local commits origin lacks (20da11b)
- Start the lead in the login shell a core restart leaves in a lost terminal (3326246)
- Retake the Settings shot with Antigravity's detail now that the harness forwards cx (ee4ad78)
- Forward render cx in ui-sandbox harness and settle agy model load failures (a3a2ebd)

## [0.1.11] - 2026-12-19

- Open Claudex in the current tab's folder, like a new Claude or zsh tab (#1) (57ab57e)

## [0.1.10] - 2026-12-19

- Retake the README picture with the real claudex-dev syntax and calmer usage (2f64f9e)
- Use real claudex-dev syntax and calmer usage in the sandbox demo (726a05b)
- Refresh the README picture and add Board, List and Settings shots from the demo sandbox (dd7916b)
- Make the UI sandbox an anonymized demo: fake agy, own HOME, numbered devs (5061f2b)

## [0.1.9] - 2026-12-19

- Name the window in the Antigravity badge verdict after the pace merge (bb8de9f)
- Hide Gemini CLI: Antigravity supersedes it (T-39) (b6a4fbf)
- Run agy devs through known launchers and find agy without mise on PATH (7ff0835)
- docs: document Antigravity (agy) as a full dev engine (3633643)
- Show Antigravity as a full dev engine in Settings, headers and dev cards (796208a)
- Add Antigravity (agy) as a full dev engine in claudex-dev and claudex-status (5081ad2)
- Make the Board's Auto width really fit the window and caption the switch (945cb4d)
- Project early-window bursts conservatively and list the pace verdicts in the README (da46c65)
- Judge plan usage by pace, not only by the share used (a12500b)
- Show agent stats on Dev Team badges, a Plan usage card, and rename Files to Side panel (3f51815)

## [0.1.8] - 2026-12-19

- docs: mention the Board width switch in the README (d8b8582)
- Add a Default / Auto width switch to the Claudex Board (0499331)
- Retry a timed-out hc send to an idle dev without sending twice (8d9b2dd)
- docs: describe the multi-agent Dev Team header (1bc91bd)
- Show every allowed dev agent in the Dev Team header (cc109bc)
- docs: mention Check for updates and the Board List view in the README (7db4a3c)
- Add Check for updates beside the version in the bar and Changelog (c618623)
- Rename restored Board tabs while preserving custom titles (2c9897d)
- Give Claudex Board fixed-width columns and a per-project List view (47d7c52)
- docs: describe the reordered bar in the README and RECIPE (7024f2e)
- Reorder the Claudex bar and show the installed version and Update beside the logo (62f6cf9)
- docs: rewrite the README for newcomers and align RECIPE and the skill description (dd0077b)
- Show account model and effort defaults and number live and review dev cards (8f9bc3b)
- Assign project-local dev numbers and retain them on tickets (3da5ea1)
- Resolve Claude and Codex account defaults for new sessions and terminal headers (ea80ef8)
- Open the project Kanban in a reusable Board tab from the Claudex bar (11251ea)
- Show dev numbers in Tickets and Files worktree tooltips (b2bdf6f)
- Separate the Tickets list from the full-tab Board and keep cards visible while editing (6671a4c)
- Compact the Claudex bar, headers, dev cards and Settings (8f20606)
- Compact the Tickets list, adapt the board to panel width and move actions into the editor (a92815b)
- Hide internal changes and commit metadata in release notes (17d62cc)
- Compact the Files panel and keep the selected worktree across Git lookup failures (e2b940e)
- Add a UI sandbox: an isolated Herdr window with Claudex and a fake project (de1b00b)
- Keep tests from inheriting the calling terminal's Herdr identity (8fc32b2)
- Only update the project label on the Claudex lead terminal (756c683)
- Track ticket dependencies and show waiting work in List and Board (1bddb7b)
- Show per-agent dev settings beside a compact agent list (0ffca26)
- Resolve dev settings per engine, add Gemini auto-approval and skip zero-minute ticket samples (c81f5ac)
- Use the engine tint from Files for ticket dots and cards (7702d2c)
- Notify the lead of cancellations, blocks and comments and show progress in Devs (b4115fd)
- Show ticket estimates, time spent, progress and comments in List and Board (5f37cf5)
- Track ticket estimates, time, progress, comments and blocked or canceled work (43750bd)
- Choose allowed Herdr dev engines in Settings and distinguish backlog notifications (393a755)
- Keep Claude and Codex commands independent of the Herdr catalog (f88566f)
- Support project-approved Herdr agents as dev engines (05cd2c4)
- Add a filterable Kanban board to Tickets and remember the view per project (c1a9aa9)
- Park backlog tickets until the user moves them to todo (46b411c)

## [0.1.7] - 2026-12-19

- Send lead commands and ticket notes as no terminal (de1e558)

## [0.1.6] - 2026-12-19

- ci: use actions/checkout@v5 in the release workflow (a96cfbe)

## [0.1.5] - 2026-12-19

- Show available Claudex updates in the bar and add a Changelog tab to Settings (0fd1978)
- ci: release main pushes with GitHub Actions (572b429)

## [0.1.4] - 2026-12-19

- Keep usage limits visible in narrow lead and dev banners (ff45070)

## [0.1.3] - 2026-12-19

- feat: check and apply Claudex updates and list release notes (2e076a3)

## [0.1.2] - 2026-12-19

- Follow the verified lead's Git project and require consent outside Git (dcebfbc)
- Cancel stale lead restarts and start directly from a verified shell (4975143)

## [0.1.1] - 2026-12-19

- feat: bump the version and generate release notes on main pushes (0bd6a42)

## [0.1.0] - 2026-12-19

- test: make lead_launch tests pass on macOS (4612ba4)
- fix: build the Claudex tab opened from the New tab "+" menu (a7c4f42)
- fix: recognise Claudex panes after a herdr-core restart (f87b523)
- docs: mention the in-review card in the first session (4eecadb)
- Adopt empty Herdr JSON files left by older uninstallers while preserving symlinks (48aaed9)
- Keep finished devs visible in review and open their branch in Files (1c8024b)
- Reapply Claudex pane sizes after large window resizes (21172a7)
- Resolve Claude header effort from the session and per-model settings (2c0b4cd)
- docs: explain Claude Code’s folder trust prompt on first lead launch (fde848e)
- Target the installed Herdr window, clarify engine setup and clean up empty installer-created JSON files (060b7ee)
- Show why Claudex setup is waiting for a hidden window (de41193)
- Initial commit (bbca822)
