# Changelog

Every push to main bumps the patch version; entries come from commit subjects.

## [0.1.76] - 2026-12-24

- Let the Update button work while a Director tab is open (6ecebcd)
- All shows a new file in an open dev folder at once again (5802c17)
- Save writes the file at once, so closing the window cannot lose it (ab1e36a)
- A closed view no longer blocks the others, nor leaves Checking or Updating on screen (d65e4d1)
- Closing the editor right after Save still writes the file (5361b91)
- Closing the Board during its first ticket read no longer leaves the others loading (00ad87a)
- Keep New ticket on the first line of the Board at 1280 px (f94bfbc)
- Write the time of the last good ticket read like the other dates (b8bc2cc)
- Headers and dev cards leave out a tag that does not fit instead of cutting it (c02b18c)
- The narrow Tech lead header leaves the project and branch out instead of showing "ac…n" (cf7405a)
- Opening Director no longer writes an error in Herdr's log at each redraw (c2fdfb5)
- Clear Herdr's error banner soon after an interrupted draw (c76089a)
- Size the bar again when Herdr reopens at another zoom or window size (f18a005)
- Closing a view early no longer leaves the others loading (6acd39c)
- Accept the usage lookups of a spread launch in any order in its test (f701005)
- Name the context limit only when director-status knows it (6b64ade)
- Restart a lead whose account cannot be read (752ae54)
- Say that commands were added only when one was (20a1d9e)
- Keep your own copy of a command after leaving Director's out (7e19f67)
- Remove the New tab entry too when an install is stopped (a4e59ba)
- Never leave skill links nobody owns in a new Claude account (fd340ac)
- Let a stopped uninstall be finished by running it again (d128e60)
- Accept issue reports that say GitHub from a name+github address (f6304e2)
- Finish an update when only the end of the pull was cut (8c27d02)
- Say that an update was cut instead of blaming the files it wrote (51fb1a2)
- Say what syncing the ticket files does and does not guarantee (6973862)
- A small clock correction no longer sends the lead the same wake-up twice (54eb1e5)
- Check who owns a ticket even when another ticket has no status (f7fe1a5)
- A new lead engine saved without the agent list no longer changes which agents devs may use (527af2e)
- A Settings value set back after a partly failed save is really saved (ec3c3a0)
- Remove the unused fresh option of readBoard (e3d4461)
- Stop polling the ticket command in a project without tickets (1460498)
- Keep the keyboard where it was when a List row or heading is clicked (dadd68a)
- Open what was asked on the Board once tickets can be read again (d44b8a2)
- Stop starting a process every two seconds for unchanged Dev Team cards (a567965)
- Keep the header filled in while the machine is too busy to answer (f61e914)
- Keep the lead's playbook out of every command line (64a84f8)
- Free the Inspector's ticket view when it goes away (0f60913)
- Run the lead launch tests on several cores by splitting their file (30912ce)
- Keep the restart requests of two leads apart (4738003)
- Name the Settings panels as the window does (c7d89e9)
- Send an answer that starts with a dash (bef568c)
- Follow an answered dev correctly and faster (c0d5b79)
- Pick an engine without waiting for each usage lookup in turn (c6a1fec)
- Say that a handoff is too long, not that it is badly encoded (c6807f4)
- Keep the previous report visible when ask is interrupted (3fad0cc)
- Point out a mistyped dev name in stop and note (0689694)
- Do not lose track of a dev that Herdr was slow to start (0f51f14)
- Say why a dev exited at startup (c9a645f)
- Launch a dev even when another one closes at that moment (d9b10b5)
- Refuse a bad brief before launching the dev (22d3d23)
- Check who owns a ticket without starting director-ticket (a844b49)
- Keep waiting for a dev when Herdr is slow to answer (e01d85e)
- Never lose a disk change or an attribute without saying so in the editor (1243650)
- Say when Git lists too many files for Files to show (b8d50ba)
- Show whole rows of worktree chips in Files (7fc9480)
- Show a single rounded corner around the file editor (26ada8e)
- Show the files of a new repository that uses SHA-256 (5b15aa2)
- Stop offering to open submodules and nested repositories as files (8bcdac8)
- Move to the next match on every fast F3 press (b18ed37)
- Say in plain words that another layout change is running (2a33af2)
- Keep line endings and extended attributes when the editor saves (42feb71)
- Tell a deleted file from a changed one, and save only real edits (d9cbb36)
- Stop the open editor from starting Python on unrelated file changes (3cbda93)
- Pause between Files scans while a dev is writing (e8112fc)
- Name the model group of Antigravity limits that share a window (c3c33a0)
- Count new binary files as binary in Files on macOS (99c621a)
- Stop announcing "out around" now just after a usage reset (51c2fec)
- Insert real tabs with the Tab key in Makefiles and Go files (68bd18a)
- Keep the saved text in the editor when a disk read overlaps Save (d5ac02c)
- Finish a layout cut by a reload or by sleep (c57d868)
- Never announce an update that installed nothing (24ff4c0)
- Say when the status is slow instead of blaming the installation (fa9e386)
- Keep the lead's conversation when its session cannot be read in time (dd547c4)
- Restart every lead that asked, not only the last one (e5d6af9)
- Read account usage every 16 s, and redraw only when something changed (414c37d)
- Release the dev notes text field when its dialog closes (d8953ba)
- Explain a missing project folder in the lead pane (6568088)
- Never leave Checking or Loading on screen after a reload (6fc675c)
- Type each user request once, into one lead (78aba0a)
- Open one Director tab on a double launch, and survive closing a duplicate (d6400a3)
- Keep a new choice in the bar when an older settings read ends late (76b6989)
- Keep Start lead and queued restarts when settings are saved meanwhile (468abaa)
- Recover the Director tab after a failed project check (9ab7746)
- Let migration tests finish on a busy machine (d74b88f)
- Offer the newer release in the UI sandbox again (42d855f)
- Point to stop after a failed sandbox start (9173557)
- Say when a reinstall leaves link mode or adds the commands back (b6a9ca2)
- Say that an install is waiting for another one (547b3c5)
- Bring back a Git hook an interrupted install had moved aside (b24c17a)
- Install from any folder without running its Python files (a58e0f1)
- Finish an interrupted install instead of freezing its commands (b192ee8)
- Delete the statusline snapshots of terminals closed long ago (602175e)
- Start the statusline and the header refresh with less work (1c27d98)
- Show the real context size right after a Claude session is compacted (a35e97a)
- Follow long Codex turns and large transcripts without reading them again (1a28f86)
- Let a repeated reply command close the issue when only the close had failed (1e5888b)
- Stop pausing Auto issue for an unrelated file or a damaged queue (268f456)
- Keep the user, organization and repository names out of public issue reports (d367152)
- Explain what blocks an update instead of showing a raw git failure (bf849d5)
- Notice a release within the hour after an offline update check (ff6c9a5)
- Offer an update again in link mode when its install step failed (78e7e71)
- Say when the clone's branch does not contain the offered release (2db0748)
- Check for updates with the SSH key or program configured for the clone (c6f2130)
- Report the limit a Claude context percentage is measured against (ddf6d2e)
- Keep the headers of a project with many devs from missing their refresh on a loaded machine (45dd797)
- Refresh Claude and Codex headers on macOS without asking ps again for each session (7f8488b)
- Each live dev no longer starts a process every second (7641871)
- A power cut can no longer leave an empty ticket file or queue (0671ee5)
- Ticket commands start about 20 ms sooner (07d0674)
- List and show stay usable when a ticket was edited by hand (6a6f3f6)
- A request survives a command killed while a newer one is being saved (42105a1)
- Closing the Dev team pane leaves no temporary folder behind (3e227a2)
- An unreadable dev number no longer stops the activity rows (3ac5371)
- Wake-ups and CI checks continue after the clock moves back (7c9cafa)
- The lead is told once that a ticket is ready, not after every edit (1248e8b)
- A failed New ticket can be retried without creating duplicates (6dd90a7)
- Stop starting a process every two seconds for an unchanged Board (74e9875)
- Point Board messages to Settings → Tech lead (bd8cddd)
- Open and edit tickets from the keyboard (8cbd25a)
- Name ticket fields plainly and say when filters hide a new ticket (4615025)
- Ask before Esc discards typed text (355791e)
- Explain in the editor that a CI target can only be replaced (6ff70c3)
- Keep tickets on screen when a read fails, and let messages be dismissed (2c82c59)
- Show the right block reason again after a failed read (18702d7)
- Tell the user when the Brief withholds a message (66dfaa8)
- Keep the Brief short on projects with many closed tickets (b57b8c1)
- Move to todo no longer pulls back a ticket the lead already started (62758b9)
- Narrow dev cards and the narrow lead header drop what does not fit instead of cutting it (9bbaf2d)
- The hint for agents without a known flag no longer contradicts Auto-approve (e9ad0bc)
- Changelog says when the release notes could not be loaded, and dates read like the rest (a7e8d00)
- Decision dialogs grey the Board in the light theme instead of turning it black (cc23798)
- Exit says first that worktrees, tickets and settings stay (9033910)
- Decisions shows "!" instead of "0" when the tickets cannot be read (4d81a36)
- Settings shows its two columns when Herdr is zoomed out (33c8deb)
- Clicking a card, a choice or a gear leaves the keyboard where the user was typing (17554aa)
- The Settings footer no longer doubles the period in a reload error (4732931)
- A control that leaves and returns between two draws keeps its keyboard access (0260875)
- Messages, cards and docs use the names shown in Settings (9efdefa)
- Every control in the bar, the headers, Settings and the dialogs works from the keyboard (afacc26)
- The context tooltip names the limit behind Claude Code's percentage (a98473e)
- The Board says why a requested ticket did not open, and disables its button during a decision (b366c8b)
- Save in Settings shows its progress and says what was kept when something fails (58001f8)
- Settings stays usable when the agent list or a reload of the saved settings fails (af2d9ef)
- Settings keeps the lead's model, effort and account after trying the other engine (c3ddcfd)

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
