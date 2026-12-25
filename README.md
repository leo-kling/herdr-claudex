![Director — an open coral D with a forward arrow and parallel lines on graphite](assets/brand/Director-banner.png)

# You direct. Your AI team delivers.

**Director** is a [Herdr](https://herdr.dev) mod for leading an AI team from idea to merge.
Tell one lead what you want. It breaks the work into tickets, briefs dev agents and reviews their changes.
When a product question comes up, see the trade-offs behind each option and the lead’s recommendation.
Make the call yourself or delegate it to the lead.

[Quick start](#quick-start) · [See how decisions work](#to-decide) · [Update](#update) · [Watch the video](https://youtu.be/hQsPNk3Fm7k) · [MIT license](LICENSE)

![Director Overview in the acme-shop demo with a Claude Code lead, four devs and the Inspector showing changed files and plan usage](docs/screenshots/overview.png)

*In this demo, one request sends three devs to work on sign-in, search and documentation.
The invoice export is ready for review.*

## What you get

- **One conversation, parallel work.** Claude Code or Codex acts as tech lead. Mix Claude Code,
  Codex, Antigravity and other Herdr agents as devs, each in its own Git worktree.
- **A [Board](#tickets-and-the-board) you can steer.** Set priorities and dependencies, pause a ticket
  or send a [note](#leave-a-note-for-a-busy-dev) to a running dev. Ask for an [investigation](#investigations)
  when you want evidence before committing to a change.
- **Product decisions in context.** Should an empty invoice export still include column headers?
  Answer on the ticket’s [decision card](#to-decide) or delegate **Product choices** in [Decisions](#decisions).
  Integration is a separate setting.
- **Review in the same workspace.** Watch a dev’s terminal, inspect changed files and line counts in the
  Inspector, and open a file in the editor. The lead reviews diffs, reruns checks and can [follow GitHub CI](#follow-github-ci).
- **Control over pushes.** Reviewed work is merged locally. Choose **Local** to never be asked about
  pushing, **Ask** to approve each push or **Auto push**. With [I’m away](#im-away), choose the tickets, deadline and maximum number of devs.
- **Continuity across engines.** Switch leads with a [shared handoff](#what-carries-over-when-you-switch-leads)
  and project memory. Director checks that the lead has read the current playbook and shows
  [plan usage](#usage-limits) per account.

Director is free and [open source](LICENSE). Agents use your existing plans.


## Who it's for

You can start with a customer problem, a feature request or a bug. By default, you make the product
decisions and the lead answers the devs’ technical questions. If you already use Claude Code or Codex,
either can fill both roles.

### What you need

- [Herdr](https://herdr.dev), with its `herdr-app` and `hc` commands, and a **local** Herdr space. Remote spaces are not supported.
- macOS or Linux. Windows only through WSL, untested.
- Git 2.31 or later, Bash and Python 3.9 or later (`python3`).
- [Claude Code](https://claude.com/claude-code) (`claude`) or the [Codex CLI](https://github.com/openai/codex)
  (`codex`), installed and signed in.
- Optional: Antigravity CLI (`agy`), signed in, to run devs on it (it cannot lead).
- A Git project to work on. Director can run outside Git, but only after you confirm it.

### What it costs

The lead and each dev run separate sessions. Running more sessions in parallel can use up your plan limits
faster. Hover over an agent badge in the Dev team header to check [usage](#usage-limits).

> [!IMPORTANT]
> **By default, agents run commands without approval prompts or a sandbox.** Use Director on projects you trust.
> Agents can edit files and access the network. Director reads local account and session files to show usage.
> You can switch each role to **Ask first** in [Settings](#settings) before your first request.

## Quick start

### 1. Install

Clone the repository.

```bash
git clone https://github.com/leo-kling/herdr-director.git
cd herdr-director
./install.sh
```

Before making any changes, the installer checks for Herdr and `hc` and verifies the Git and Python versions.
It adds the Director tab to Herdr's **New tab** menu, installs the `director` and `director-issues` skills
for Claude Code and copies the command-line tools to `~/.local/bin`.
Run `./install.sh --help` for the options.

### 2. Open the tab

In your project's Herdr space, choose **New tab → Director**. Keep the tab on screen while it sets up.

- Claude Code leads and Codex runs the devs by default. **Only have one?** Open **Settings**, choose it for
  both roles and click **Save**.
- On first launch, Claude Code may ask whether you trust the folder. Choose **Yes, I trust this folder** only
  if you trust the project. If the lead exits or you see a shell prompt on the left, click **Start lead** in the bar.
- If the space is not a Git project, the bar says so. Open a space in your project folder, or click
  **Start anyway** to run the lead in the folder shown.

Claude Code receives its role and the full lead playbook in its system prompt, even if the
`director` skill is unavailable. Codex receives the same role and a path to the playbook in
its first message. Both leads must read it in full, run `director-dev lead-sync --ack`, then run
`director-dev context` and read the [handoff](#what-carries-over-when-you-switch-leads) before work.

### 3. Ask for something

Try a small change in the lead terminal on the left.

> Have a dev add a short overview to README.md. Check it against the code and show me the changes before merging.

The lead opens a ticket, creates a worktree and starts a dev. A **Dev 01** card appears in the middle column.
Click it to watch the dev work and **← Devs** to return to the list. When the dev finishes, its card shows
**in review**. Click it to see the branch's changes in **Inspector → Files**.

### 4. Read the result

The lead reviews the work, reruns the checks, merges it locally and reports back. Ask for changes, or say
when to push. To check a change before it is merged, say so.

> Don't merge the README change until I've read it.

## A short tour

[RECIPE.md](RECIPE.md) describes every screen in detail.

### The Director tab

The column headers use a person with a star for **Tech lead**, a group for **Dev team** and a
magnifying glass for **Inspector**.

- **Bar** shows the Director logo, version and project. **Overview** returns to the lead and team.
  **Board** counts open tickets. **Decisions** lights up when a question waits for you.
  **Chat** shows [what your agents say to each other](#let-agents-talk-to-each-other).
  **Team** opens your [named teammates](#team).
  Click **Check for updates** (↻ in narrow windows) to check now. It becomes **Update to v…** when a release is available.
  Use **Side panel** to toggle the Inspector or **Settings** to configure the project.
  Open **⋯** for **Settings**, **⇄ Swap** (click twice within four seconds to exchange roles and restart the lead),
  **Layout** (rebuild the panes) and **Exit**.
- **Second row** shows the branch, notices, dev count and **Start lead** when needed. Hover over an
  **Integration** level for details and click to apply it immediately.
  The **Decisions** menu beside it sets what the lead may decide. Use **I'm away** to plan a work session
  or **New ticket** to open the Board’s ticket form.
- **Tech lead** keeps the lead’s terminal ready for your first goal. Its header shows the engine, state,
  account, model, effort, permissions, context and usage. **Terminal** opens by default.
  Select **Brief** for recent messages, dev activity, checks, decisions and the handoff, each with its
  source. Director remembers the view per project and keeps the terminal running.
  In **Message your lead…**, press Enter or click **↑**. **Queued** waits for an idle lead.
  Keep the tab open until you see **Sent**. Switch back to **Terminal** for prompts and shortcuts.
- **Dev team** lists the allowed engines, with the default outlined and missing ones dimmed. Click an
  engine to filter live devs, then click it again to clear the filter. Hover over a badge to see the devs running
  on that agent, its account, model and effort, plan usage per window (5h, day, week) with reset times, and a
  plain verdict judged by your pace in the window (**Plenty left**, **On track**, **Getting high**,
  **Burning fast**, **Nearly out**). Each live card shows the dev’s symbol, engine, state, task and usage.
  Ticket IDs and progress appear when available. Click a live card to show its terminal and **← Devs**
  to return. **Needs lead** means the dev is waiting for an answer. **Waiting external** marks a dependency.
  Click a finished dev’s **In review** card to inspect its branch in Files.
- **Inspector** on the right has **Files** and **Tickets** tabs. Pick a worktree to see the files
  it changed with `+`/`−` counts. Compare the whole branch or just **Uncommitted** changes. Click a file to open it in
  the built-in editor (**Ctrl+S** saves, **Ctrl+F** finds, **Ctrl+G** goes to a line). A small **Plan usage**
  card at the bottom shows each account's 5h, day and weekly usage (click **Plan usage** to hide or show it).
  In **Files**, click **+** and enter a path to create and open a file in the selected worktree.
  **Files → All** dims files and folders that Git ignores in the selected worktree.

Director follows the project the lead works on. When the lead creates a ticket or starts a dev in another
Git repository, the bar, devs, the side panel and Settings switch to that repository.

**Sidebar activity.** The Dev team pane never reports its own agent status, so Herdr lists only the
lead at the top level. Director keeps one quiet headless helper row indented under the lead for each
live dev of the project, in dev number order (named like `dev1-<slug>`, with a line pointing to
Director’s Dev team column), whether the lead is working or not. A row switches in place between
**Working** and **Idle** (it never reports **Blocked**, **Done** or **Error**) and disappears when the
dev is gone. When the lead is not **Working** and no dev is working, one `background-<lead>` helper
reports **Working** for lead background tasks or `hc` commands. Helpers never send input to the lead
and exit if the watcher dies. Since they are children of the lead, `hc wait --children` there also
waits for the working ones. Real dev terminals stay independent of the lead. If no lead terminal
exists, no helper is shown. Detached jobs that neither the engine nor Herdr can see have no activity
signal. Herdr ranks a parent by its most urgent helper;
each sidebar chooses how to display that status.

After an update, Director refreshes an older Dev team monitor or blank feed automatically when the
tab is visible and setup and lead restarts have finished. The lead and devs keep running in place.
If Director cannot verify the old feed and its running program, it leaves the pane open.

### Leave a note for a busy dev

On a dev card, click **+ Note** or the note count. Type an instruction and click **Add note**.
The dev keeps working and checks its inbox at each milestone. With the Director tab open,
an idle dev gets one reminder for a batch of new notes, even with **Wake on events** off.
The reminder contains no note text. A stopped dev can pick up notes when it resumes the same task.

**2 notes pending / 1 read** means two instructions still need acknowledgement and one is
in progress. Opening the list leaves them unchanged. **Cancel** withdraws an unfinished note
without interrupting work or undoing edits. **Mark read** acknowledges it for the dev and stops
reminders. **Mark done** records completion. The history stays in Herdr's private data for that
project and task, outside Git.

The lead can also run `director-dev note <slug> "Check the empty result"` or use `--file F`.
Use `director-dev inbox <slug> --json` to check progress and `director-dev note <slug> --cancel N`
to withdraw a note. In its worktree the dev runs `director-dev inbox --mine` to read open notes
and `director-dev inbox --mine --done N` after handling each one.

### Let agents talk to each other

Your devs and the lead can ask each other questions without going through you. A dev opens a conversation, invites
someone, mentions them with `@mia` or `@dev-2`, and closes it with a summary. A mention wakes an idle agent. A busy one
sees it at its next milestone. Paused tickets, stopped devs and **I'm away** are respected.

- **You stay in charge.** What an agent writes is information. It never approves a command, a merge or a decision.
- **They cannot go on forever.** A dev stops after 20 messages without you or the lead, and a conversation after 200 without you.
- **Private.** Conversations stay in Herdr's data on your computer, outside Git. No account and no server.

**Chat** in the top row shows who talks to whom, about what, and what waits for you.

- **Read along.** Reading never makes you a member. New messages stay marked until you have seen them.
- **Step in.** Write a message and type `@` to pick who to wake. `Cmd Enter` or `Ctrl Enter` sends. Unsent text is kept for each conversation.
- **Let them go on.** A conversation that reached its limit says so, with one button to continue.
- **Start, invite, close.** **+** starts a conversation. At the top of one, the first icon invites someone and the check closes it, with an
  optional summary. **Reopen** brings it back.
- **From the keyboard.** The arrows, or `J` and `K`, go through the conversations, `T` folds a group and `Esc` goes back.

From any terminal in the project, `director-chat list --all` lists the conversations and `director-chat show C-1` shows one.
Agents write from their own terminal, which is how Director knows who is speaking. Try `director-chat --help`.

### Tickets and the Board

The lead opens a ticket for each change. Add your own with **+ New** in **Inspector → Tickets**
or **+ New ticket** on the Board. Both default to **Dev** and `backlog`. The **+** in **To do** starts a
ticket in `todo`. Creating a backlog ticket sends no notification to the lead.
You can choose a different status or assign the ticket to the **Lead** or to **You** before saving.

**Board** opens **Director Board** in its own Herdr tab. Switch between **Board** (Kanban, one column per status)
and **List** (compact rows under collapsible status headings). Each project remembers your choice, and both views
share the filters, **Show done** and the editor. The **Default | Auto** switch in the header
starts on **Auto**, which fits the columns and the list to the window. Choose **Default** for 300 px columns.

![Director Board with tickets grouped by status, including work in progress, dependencies and tickets in review](docs/screenshots/board.png)

Follow each ticket from the backlog through review.

| Status | Meaning |
| --- | --- |
| `backlog` | Parked. The lead ignores it until you move it to `todo`. |
| `todo` | Ready to start. |
| `doing` | A dev or the lead is working on it. |
| `blocked` | Waiting for you or an external dependency. Needs a comment that says why. |
| `review` | Ready for review, or waiting for something before it can be closed. |
| `done` / `canceled` | Closed. Shown with **Show done**. |

In **Board** or **List**, click **▶** on a backlog ticket to move it to `todo` and notify the lead without opening the editor.
If the ticket has already left the backlog, nothing changes and the Board says so.
In **Board**, drag a card to another column to change its status. Columns keep their own order, so the whole column lights up.
Moving to **Blocked** or **Canceled** asks for the comment first, and closing a ticket whose dev is running asks you to confirm.
Press **Esc** or release outside the columns to cancel. Without a mouse, or when the column is hidden, use **⋯ → Move to…** on the card.
Click a ticket to edit its title, detail, estimate, dependencies, owner and status, or to post a comment.
Expand **History** to read earlier changes. In List, Filters and the editor, use **Tab** to reach a control and **Enter** or **Space** to press it.
Press **Esc** to close the editor without saving. If you changed something, it asks first and a second **Esc** discards it.
If the tickets cannot be read, the last ones stay on screen under the error. Editing resumes at the next good read.
A ticket, decision or new ticket you ask for in the meantime opens then, if you are still on the Board.
Cards show the estimate, the time spent in `doing`, the progress the dev reports and the comment count.
On the Board, in List, in the Inspector and under **Assign to**, the starred person means **Lead**,
the group means **Dev** and a green dot means **You**. Devs with a number or a known engine
keep their engine badge.
**Filters** narrows the Board by status or owner, or to `NOW`, paused or waiting tickets. If they hide a ticket you just created, the Board says so.

![List view with tickets grouped by status and the invoice export open in the ticket editor](docs/screenshots/list.png)

Use the editor to put a ticket first or stop work. A ticket can also have a high, medium or low priority and up to 10 labels:
ask your lead, or run `director-ticket set T-12 --priority high --label Bug --label UI`. Only **Force now** jumps the queue.

| Action | What happens |
| --- | --- |
| **Pause** / **Resume** | Director interrupts the working dev. On resume, the lead continues with the same dev. |
| **Force now** | Moves the ticket to the front of the queue and resumes it if paused. |
| Status `done` or `canceled` | Stops the work. The lead asks what to do with unmerged work or keeps it if you delegated that decision. |

Director types your ticket actions into the lead terminal once the lead is idle, so keep the tab open.
**queued** means the lead has not picked up your action yet. **dev starting** means a dev is being launched for the ticket.

With a dev limit set, the bar and Board show how many slots are in use, for example **3/4 devs**.
Click the count in the bar to open Settings. When all slots are taken, ready Dev tickets stay in
`todo` with **waiting for a dev slot** in both Board and List. The lead rechecks the queue when
a dev exits. **Force now** gives a ready ticket priority within the limit.

With **Wake on events** on, the lead also checks back when a dev finishes, writes a report, needs an
answer or disappears, when the last dependency or decision clears, or when a ready ticket sits
untouched for two minutes. Keep the Director tab open. You can switch tabs or hide the window. The Board header shows
the number of pending events and when Director last woke the lead. In a narrow window, hover over the open count instead.
It changes color while events wait or if the event queue cannot be read.

Director waits for the lead to be idle and groups updates into one `Director: event` message.
These reminders grant no permissions. Your own ticket actions still arrive separately as
`Director: the user` messages when the Director tab is visible.

#### Follow GitHub CI

Open **Settings → Tech lead**, leave **Wake on events** on and select **Follow GitHub CI**.
Click **Save**. This option starts off for each project. It needs GitHub CLI (`gh`) signed in
to github.com and a GitHub remote. Without a PR, Director uses GitHub `origin` or the only
GitHub repository in the remotes.

The lead records the full commit SHA after a push. To follow an existing push yourself, open
the ticket on the Board or in **Tickets**, expand **GitHub CI**, paste the full SHA and optionally
the PR URL, then save. Keep the ticket in **review** and the Director tab open. Director checks
about every two minutes and waits longer after errors. It stops when all checks finish, the
PR moves to another SHA, the ticket closes or 24 hours pass. Save the new SHA after another push.
A saved SHA can be replaced, not removed.

**CI pending** includes commits with no checks yet. **CI not followed** means tracking is off,
has stopped or cannot reach the checks. Click **CI failed** to open the failing check on GitHub.
The editor links each failure. The lead also gets a reminder to verify the failure and resume
the authorized work. **Show done** keeps the last result visible after closure.

#### Handle GitHub issues

Sign in to GitHub CLI (`gh`) and ask the lead to “Handle issue #42” or “Triage all GitHub issues”.
You can also paste an issue link. The lead checks the discussion and existing tickets, investigates
bugs, answers questions and puts feature requests in the backlog unless you ask for implementation.

Asking the lead to handle issues lets it reply from your GitHub account and update labels,
assignees and milestones. Replies identify Director as AI. Fix announcements link the commit
once it's on the default branch and, for projects with releases, available in a release.
The lead runs one pass and reports what it posted and what still needs attention.

#### I'm away

Click **I'm away** in the bar. Ready **Dev** and **Lead** tickets in `todo` start checked.
Untick any you want to leave alone. Choose **1h**, **4h**, **Tomorrow 09:00** or **Custom**
(local time), set the maximum number of live devs and optionally add a note. The limit starts
at the project cap in Settings. Without a cap, it follows the number of selected **Dev** tickets
(minimum 1) until you edit it. The project cap always applies when set.

Click **Start** and keep the Director tab open. You can hide it. The bar shows the deadline
and ticket count. Click it to review the mandate or **Stop** early. Director keeps the mandate
in Herdr's private data for this project. New tickets stay outside it. Pauses and waits still apply.

The lead follows your current **Integration** setting. Every level merges reviewed work locally after
checks pass. **Local** reports what remains unpushed. **Ask** puts the push question on the Board.
**Auto push** pushes that work. [Decisions](#decisions) apply only within the selected work.
Investigations stay report-only while you're away.
Required approvals wait under **Decisions** while unrelated tickets continue.
The lead follows these rules through its playbook. Away mode keeps the agents' usual tool permissions.

At Stop or expiry, current turns can finish and new dispatches go on hold. The lead gets a
return reminder even if **Wake on events** is off. Check **Return summary** in the bar or the
card in **Dev team** for verified results, merges and pushes, failures, open decisions and
changes flagged during the mandate.
Click an ID to open it on the Board. If the lead is busy or offline, the card waits for its report.
Choose **Resume normal dispatch** to lift the hold or **New mandate** to select another set of tickets.

#### To decide

Click **Decisions** in the top row. The tab lights up with a dot when questions wait for you, including those
on closed tickets. Hover for how many. A plain tab means nothing needs you, even when the lead made choices.
**Needs you** comes first. **Decided by your lead** lists its choices below, or beside it in a wide window: **OK**
keeps one, **OK to all** keeps them all, **Revert** asks the lead to undo one and **Details** shows the other options.
The **Board** tab takes you back to the Board or List, whichever you used last.
Each question lists the affected tickets. Choose **Make decision** to review the options and their
trade-offs. You can change the recommended selection, add a note or choose **Text only** for your own answer.
Scroll through long questions and options while **Cancel** and **Send decision** stay in view. With an
option focused, use ↑ and ↓ to change your selection. In very small panes, scroll the whole form to
reach the buttons. **Send decision** saves your answer and tells the lead when idle. Merge and push
approvals stay separate.

![The lead asks what an empty invoice export should contain and recommends keeping the column headers](docs/screenshots/decision.png)

Use **Open ticket** to see the first linked ticket in the drawer. **Add text** opens the dialog in **Text only** mode.
**Later** hides a question until the date you enter (YYYY-MM-DD, local time). **Show all** includes
deferred questions and past answers. **Drop** removes the question without granting approval.
Comments and ticket closure leave questions unresolved.

Use **+ Decision** to ask a question yourself. Enter the ticket IDs, options and trade-offs, then choose
the recommendation and explain why. Select **External wait** when work depends on someone else.
With **Wait for answer** selected, each linked ticket shows a wait until the question is answered or
dropped. Other waits, pauses and manual blocks stay in place.

#### Decisions

Each project starts with **Integration** set to **Ask** and all decisions off.
Open **Decisions** beside **Integration** to choose what the lead handles on its own for this project.
Choose **Cautious** (all off), **Product** (only product choices) or **Free** (all on, including sensitive actions).
A check marks the current preset. For a custom mix the bar shows the count, for example **Decisions · 3/14**.
Run `director-dev decisions` from any project folder to see each setting.

- **The lead decides alone** covers product choices, merge conflicts, checks that can't run locally,
  implementing investigation recommendations, canceled or closed work, canceled dependencies,
  ambiguous scope and the lead's own follow-ups. **Files, CI, migrations and dependencies**
  delegates [repository changes](#safety-and-control). Look for **Flagged** on the ticket and hover for details.
- **Sensitive** covers secrets and credentials, spending, data outside the repo, Git history and
  public actions such as publishing or deploying to production, all off by default.

When all applicable categories are checked, the lead chooses the safest option that meets
your request, records it under **Decisions → Decided by your lead** or flags the action on
the ticket, and proceeds without asking in chat or on the Board. If a necessary category
is off, the lead can hold the affected tickets and continue unrelated work.

Enable a category or raise **Integration** and Director prompts the idle lead to revisit
open questions. It can adopt its recommendation and release the wait. Your own questions,
explicit limits and steps only you can perform (such as signing in) stay with you.
Decision cards show the categories and any quoted limit. Assignments, pauses, cancellations,
away mandates and integration permissions still apply.

- Click **OK** to mark a choice reviewed. **Show all** brings it back for later review.
- Click **Revert** and **Confirm revert** to create a linked `todo` ticket and notify the lead.
  The original choice stays in the history. Code stays unchanged until the follow-up is done.
  A new ticket stays outside any active away mandate.

Existing projects with `integration: "auto"` keep **Auto push** with **Product choices** and
**Files, CI, migrations and dependencies** enabled unless you explicitly disabled them.
Saving settings preserves those choices. Changing integration leaves decisions alone.

The CLI rejects lead questions about delegated choices even when they leave tickets free to proceed.
Tool permissions stay the same.
The lead still reviews the diff and runs the checks on the combined changes. A failed check
always stops integration.

#### Team

Click **Team** in the top row to give your devs a name, a role, a picture and a way of working. The lead picks from
this team when it hands out work. The team is optional: without one, devs work as before.

- **Start** with one click: **Product trio**, **Quality squad** or **Solo helper**. Or select **Add teammate**.
  **Import from a project…** appears when another project on this computer has a team.
- **Role** fills **What to give them** (your lead reads it to pick someone) and **How they work** (the teammate reads it
  before each task). Your own text is never replaced.
- **Who takes the tickets**, above the cards, applies to the whole project:
  - **Team only**: every new dev is one of your teammates. The page warns you when none of them can work.
  - **Team and lead** (the default): a teammate who fits, else a dev without a name.
  - **Lead decides**: the lead picks the agents itself, and your teammates get no new ticket.
- **Runs on** is **Any agent**, or up to six agents, best first, each with its own model and effort. A new task goes to one that
  can run and has plan left. Use the arrows to change the order. **Same as Settings** follows the value set there.
  Allowed agents, approvals, accounts and limits stay in **Settings → Dev team**, where you can also [add agents](#add-agents).
- **Tickets at once**: a **Unique** teammate takes one ticket at a time. A **Reusable** one takes several, with one dev for each,
  within **Max concurrent devs**. Their card then lists every dev with its ticket. Changing this never stops a dev.
- **Picture**: choose a character and a color, keep the initials, or use your own PNG, JPEG or WebP file up to 5 MB.
  Drop it on the picture or select **Choose a picture…**. A picture that is gone shows the initials.
- Turn off **Gets work** to keep a teammate without handing them tasks. **⋯** on a card also moves, duplicates and removes.
  Tickets keep the name of a teammate you remove.

The lead’s card holds only a name and a picture. A dev running as a teammate shows both, as in **Mia · Dev 02**, on its
card, in its header and on its ticket. In a ticket assigned to a dev, **Teammate** asks for someone in particular.
Teams stay on your computer, outside the repository. From a terminal, use `director-team`, for example
`director-team add Mia --role Frontend --focus "Screens and forms" --agents '[{"engine": "claude"}]'` or
`director-team assign team` (see `director-team --help`).

#### Investigations

Choose **Kind → Investigation** in **+ New ticket** on the Board or **+ New** in **Tickets** for a diagnosis, audit or plan.
**Change** is the default. The lead asks for a Markdown report with evidence and recommendations.
An investigation can finish without any commits.

In review, click **Open report** on the Board card, in the ticket editor or in **Dev team**.
The report opens in the built-in editor even after the dev has stopped. Close the ticket if the
report answers your question. To request code, click **Implement** and **Confirm** or answer the
lead's question in **Decisions** if the ticket is waiting. Approval returns the
same ticket to `todo` as a change, keeping its discussion and dependencies. The lead writes a new brief
and reuses the idle dev if its worktree is clean and the base unchanged. Otherwise a fresh dev starts
from the report. Turn on **Implement investigations** in [Decisions](#decisions) to let the lead
act on its recommendation within your request.

### Workflows

A workflow repeats a job on a schedule, when something happens or when you ask: run the tests every night and hand the failures to a
dev, look into each new issue and ask you what to do. Workflows run in [n8n](https://n8n.io), on your own machine. Your lead
writes them. You look at them, run them and touch them up on the **Workflows** page, or in n8n's own editor.

- **Set up** starts n8n in Docker, on this machine only, and connects Director to it. The first time downloads about 310 MB. You can
  also use an n8n you already have: add it in **Settings → Connections**, with an API key and its MCP access token.
- **Five examples** are ready to use: nightly tests fixed by a dev, a weekly dependency check, GitHub issues triaged with you, a
  database report, and a ticket from any tool.
- **A step can ask the team**: a dev, your lead, or you in [**To decide**](#to-decide). The workflow waits for the answer and goes on.
  A dev with a question asks your lead, and the workflow waits for that too.
  Your limits, approvals and pauses apply. A dev's work stays on its branch until your lead reviews it.
- **Commands** in your project folder are off until you allow them for that project.
- A new workflow is off: it only runs by itself once you turn it on. While n8n or your computer is stopped, nothing runs.

From a terminal, use `director-workflow`:

```sh
director-workflow setup --local
director-workflow example nightly-tests --save
director-workflow run ID
director-workflow run-show RUN
```

`director-workflow stop` stops n8n, and `remove` removes it but keeps your workflows (`--data-too` deletes them as well). n8n has its
[own license](https://docs.n8n.io/sustainable-use-license/), free for personal and internal use. Director ships no part of it, and
turns off its telemetry. [CONTRACT.md](CONTRACT.md) describes the calls a workflow can make to the team.

### Exit Director

Choose **⋯ → Exit** in the bar. Check the lead and devs still running and the worktrees with
uncommitted or unmerged changes. Choose **Cancel** to keep working or **Exit Director** to stop
this project's agents and CI polling and close the Director tab. Other projects stay open.
A warning lists anything that could not be closed.

Worktrees, branches, tickets, decisions, runs, `learned.md` and settings stay in place.
Active dev tickets normally move to **review** with a **Dev stopped** comment.
Pending notifications wait for the next lead so requests are not lost.
Reopen Director in the same space and folder. When a session was saved, click **Start lead**
to resume it with the same engine and account. A failed resume starts a new conversation.

### Settings

Open **Settings** directly in the bar, from **⋯** or the ⚙ in the lead header. Agent settings and
[Auto issue](#auto-issue) apply to the current project. **Accent color** and **Director icon in tabs** apply to all projects.

**Project tag** adds a **Work** or **Personal** label to the project bar. Choose **None** (the default)
to hide it. Save stores the label locally for this project and its Git worktrees. It has no effect on
accounts or Auto issue.

**Accent color** applies to all projects, even if you cancel other edits. Open **Pick color** and
click or drag along the rainbow to choose a hue. In the box, move right for more saturation or up
for more brightness. The swatch and hex field preview the color as you drag. Release to apply it.
Choosing a shade closes the picker. Changing the hue keeps it open. You can also Tab between the
controls and use the arrow keys. Hold Shift for larger steps and press Enter to finish.

Choose a preset or type a six-digit hex value such as `#539BFF` to apply it immediately. An invalid
entry keeps the last valid color. Director remembers your choice across restarts and adjusts the
displayed shades for light and dark themes. Choose **Default** to restore orange. Engine and status
colors stay the same.

**Director icon in tabs** is cosmetic: it shows the Director logo on Herdr tabs, the overflow list and pane
headers instead of the agent icon.
Herdr switches all spaces to a copy of your current layout, including its options and clicks.
Choose **Turn on**, check the name of your current layout, then **Confirm switch**. **Turn off**
restores the original. If it was deleted, choose **Turn off to main**. If another layout is active,
turning off removes the unused copy without switching layouts.

This option is off by default and survives a restart. It supports Herdr 0.1.21 and compatible personal
layouts. Settings shows **Tabs only** for an incompatible pane header. An incompatible tab renderer
keeps the option off. Exiting a project releases its pane associations. Status indicators stay in place.

Settings flags an outdated copy after a renderer change or Herdr update. Choose **Refresh** and
confirm to pick up changes to the original or enable accent colors on an older copy. Custom icon
builders may keep the orange mark. Turning off or uninstalling Director removes only unchanged
copies. If you edited the copy, Director keeps it. Switch back in Herdr’s layout picker and review your edits.

![Director Settings in light mode with lead and dev engines, permissions and integration controls](docs/screenshots/settings.png)

- Under **Tech lead**, choose Claude Code or Codex and set the account, model, effort and permissions.
- For the lead and fully supported devs, **Model** opens a list for the selected account.
  Director refreshes it in the background when Settings opens and when you switch engines or accounts.
  **Default** shows the engine’s choice when known. Click or drag the **Effort** slider (**Reasoning** in
  Codex), or focus it and use the arrow keys. Home selects **Default** and End selects the highest level.
  Switching models keeps a supported level and resets an incompatible one. A saved model stays selected
  if it disappears. Hover over the **Model · effort** tag in a lead or dev header to see each value’s source.
- Claude Code and Codex use their local catalogs. When a Claude alias like `opus` points to a specific
  version, Settings lists the alias and hides the matching full ID. If you saved that ID for the role
  or pinned it in `config.json`, it also appears as **(fixed version)**. Other versions stay available.
- Antigravity runs `agy models` again, which contacts Google.
  Antigravity lists each model once. Choosing a level selects its matching variant. When the CLI offers
  only variants, **Default** on the slider restores both the engine’s model and its effort.
- The note below **Model** tells you when Director is using fallback choices. To pin IDs after **Default**,
  add them to `models` in `config.json`.
- **Tech lead → Wake on events** is on by default for each project. Each wake can use your agent plan.
  Untick it and click **Save** to suspend automatic reminders without restarting the lead.
- **Branches** and **Open PR/MR**, under the Integration levels, are for projects whose base branch only
  changes through pull requests (GitHub) or merge requests (GitLab). With **Branches**, the lead puts each
  ticket's reviewed work on its own feature branch and never commits to, merges into or pushes the base
  branch. **Local** keeps the branch on your machine, **Ask** asks before pushing it and **Auto push** pushes
  it. **Open PR/MR** also opens the request with `gh` or `glab` when signed in, else gives you the link to
  create it. The lead never merges it unless you ask. The ticket stays in **review** until the branch is
  merged. These are instructions to the lead, not a protection: protect the branch on the host too.
- **Tech lead → Integration** controls what happens after review. Every level merges reviewed work locally when
  checks pass. **Local** reports what remains unpushed: the lead never asks to push at this level and pushes
  only on explicit request. **Ask** (default) asks before pushing. **Auto push** pushes the branch. Any level works with any [Decisions](#decisions) preset.
  Click **Save** to apply the choice. The **Integration** menu in the bar changes the same setting immediately.
  The lead reads it before each integration without restarting.
- Under **Dev team**, tick the agents the lead may start for this project and pick a default. Claude Code, Codex and
  Antigravity (`agy`) have **full support** (model, effort, permissions, account; Antigravity has one signed-in
  account and shows its weekly limit). Other agents Herdr knows have **basic support** (mode and an optional
  command). Gemini CLI is hidden: Antigravity replaces it (add `"engines": {"gemini": {}}` to `config.json` to keep it).
  **Add agent** brings in more: see [Add agents](#add-agents).
- **Dev team → Spread load across providers** (on by default) starts each new dev on the allowed agent with the
  most plan left, unless the lead names an engine. It switches providers, never accounts. With one allowed
  agent it changes nothing. Untick it to always start on the default.
- **Dev team → Max concurrent devs** sets one limit across all agents and worktrees of this project.
  Enter a positive whole number or leave it empty for no limit (default). Each live dev holds a slot
  until it exits, even while idle or paused. Lowering the limit keeps current devs running.
- **Auto-approve** lets an agent act without asking. **Ask first** keeps the tool's own approval prompts.
  The lead answers the devs' prompts within the scope of their task.
- **Named teammates** live in the [**Team**](#team) tab. Settings still decide what every dev may do.
- **Engine review** is a third choice under **Dev team**. Select Claude Code or Codex, choose **Engine review**
  and click **Save**. Claude Code reviews tool requests in auto mode. Codex reviews approval requests
  for the initial conversation in its workspace-write sandbox. Paths outside the project, including
  a report in another folder, may still need approval. The lead handles remaining prompts.
  Integration stays separate. Swap is disabled while the default dev uses Engine review.
- **Save** keeps the lead running. **Save and restart lead** restarts it once it is idle and resumes the conversation
  when the engine and account are unchanged. Devs pick up new settings at their next start.
- **Changelog** lists the releases and has the same **Update** button as the bar.
  At the bottom, **GitHub** opens the repository and **MIT license** opens the license in your browser.
  **Report a problem** opens a blank GitHub issue form. You choose what to write and when to submit it.

If a launcher drops Director's arguments, look for a warning in the **Tech lead** header or on the
dev card, and in **Settings** beside **Save and restart lead**. A shell script or mise file task
must forward the arguments to the engine, for example `exec codex "$@"` or `exec claude "$@"`.
Otherwise the engine can miss the selected model, effort, settings, resume request or lead prompt.
After fixing the launcher, restart the lead or start a new dev. Changing the model or effort inside
a session does not trigger this warning.

After a reboot or a Herdr core restart, reopen the Director tab. Director reuses the lead and feed panes and
tries to resume the lead's last conversation with the same engine and account. If the engine or account changed,
the session ID is unavailable, or the resume command fails, the lead starts a new conversation in the same pane.
Outside Git, click **Start anyway** to allow recovery.

#### Add agents

Your devs can also run on agents that speak the [Agent Client Protocol](https://agentclientprotocol.com) (ACP), such as
OpenCode, goose or Cursor. Director reads their public registry, so new agents and versions appear without updating Director.

1. In **Settings → Dev team**, click **Add agent** and search by name, description or publisher. An agent that cannot run on
   this computer says why. Some need Node.js (`npx`) or uv (`uvx`). Claude Code, Codex and Antigravity are already built in.
2. Check the publisher and the exact command, then confirm. **Adding an agent runs its publisher's code with your rights, now
   and at each update.** Director then starts it once, without a task, to read its models and efforts.
3. Tick **Allowed** and click **Save** to let the devs of this project use it.

**Use a custom command…** adds any other ACP program. The command runs exactly as written, without a shell.

An agent is added for all your projects, and these choices apply at once:

- **Update automatically** (on by default) starts each new dev on the registry's latest version. Running devs keep theirs.
  Turn it off to stay on the last version that worked.
- **Update to review**: the publisher or the way it is downloaded changed. New devs keep the version that worked until you
  choose **Accept update**.
- **Update failed**: the new version did not start, so new devs keep the one that worked. Choose **Retry** to try it again.
- **Sign-in needed**: start a dev on this agent. Its terminal shows how to sign in.
- **Remove…** deletes the agent and its downloads. Choose another default agent first if it is this project's default.

Added agents work as devs, not as the lead. They have no account choice or plan usage in Director, and each one decides
which model, context and cost it reports and which actions it asks about. From a terminal, use `director-agents --help`.

[CONTRACT.md](CONTRACT.md) covers account discovery, custom commands, model lists and `config.json` defaults.

#### Connections

**Settings → Connections** lists the outside tools Director can use in every project: **n8n**, **Postgres**, **MCP servers**, **Linear** and any
**HTTP API**. Each one can be checked, turned off without losing its settings, edited or removed.

- **Check** uses the connection once without changing anything, then shows what answered or why it failed.
- **Off** refuses its use everywhere.
- **Secrets** stay on this machine: in the login Keychain on macOS, in private files elsewhere. They are never shown again, and
  Director asks for them again when you point a connection at another server.
- **MCP servers already set up** for Claude Code or Codex are listed, and nothing starts them until you copy one. A command runs with
  your rights on this machine at each check or call.
- **Postgres** runs every query in a read-only transaction until you allow changes. For a real limit, give Director a database
  user that can only read. **Encrypted** does not prove which server answers: choose **Encrypted, server verified** when you can.

From a terminal, use `director-connect`:

```sh
director-connect providers
echo '{"password": "…"}' | director-connect add postgres --name "Shop database" --secrets-file - \
  --config '{"host": "127.0.0.1", "database": "shop", "user": "reader"}'
director-connect check shop-database
echo '{"query": "select count(*) from orders where day > $1", "params": ["2026-12-01"]}' | director-connect call shop-database --file -
```

### Auto issue

**Off by default for each project**, even if you previously enabled it globally. Select
**Settings → Auto issue** and **Save** in a project to let Director
file **public issues from your GitHub account** in
[Director’s issue tracker](https://github.com/leo-kling/herdr-director/issues). Anyone can see your
GitHub identity and the report. Director uses your existing GitHub CLI (`gh`) login for github.com.
It never signs you in or asks for a token.

The choice covers this project and its Git worktrees. Director skips collection, queuing and
delivery for projects you haven't enabled or that it can't identify.

- Unexpected command failures can include the Director, OS and Herdr versions, engine kind,
  command and subcommand, exception type and up to ten Director frames (relative file, function,
  line). Mod failures identify the affected feature and error type. No exception messages,
  arguments, environment, terminal output, local paths, account labels or project content are copied.
- The lead can also describe a Director malfunction in three public lines of up to 240 characters
  each (summary, expected and actual behavior). Director refuses paths, mentions, email addresses,
  external links, likely secrets and recognized project names, branches, ticket titles, and dev, teammate, connection and private agent names.
  The local error identifies the rule without echoing your text. Names match whole words even
  when case or separators change. Public Director names and common default branches are allowed.
  This filter cannot recognize every private detail. Use generic wording only.
- Each report includes a fingerprint. Director searches open and closed issues, skips duplicates
  without commenting and opens at most three issues per installation in 24 hours.

If access stops working, Settings keeps the box checked and shows the reason. Run `gh auth login`
yourself if prompted. When GitHub does not expose token scopes, issue write access stays unverified
until an actual submission. A network failure is temporary. Director retries when Settings opens,
before delivery and every 15 minutes while running. Up to 20 filtered reports wait in a private local
queue. If GitHub might have received a post before the connection dropped, Director skips resending
it to prevent duplicates. Uncheck and save to stop collection and clear only this project's pending
reports. Published issues remain public.

### What carries over when you switch leads

At startup and after **⇄ Swap**, the lead runs `director-dev context`. It reads the same local files
from the main checkout across all worktrees. Keep `.director/` out of Git and keep secrets out of these files.

| File in `.director/` | What it holds |
|---|---|
| `lead-state.md` | Active tickets and devs, waits, recent requests and next steps, with a timestamp and the engine name |
| `memory.md` | Project facts and preferences shared across engines, one per line |
| `learned.md` | Lessons from reassignments, read separately with `director-ticket learned` |
| `tickets.json` | Tickets and decisions on the Board |

Use `director-dev state --show` to check the handoff or `director-dev state --file F` to replace it.
Run `director-dev memory add "Reply in French"`, `director-dev memory show` or
`director-dev memory rm "Reply in French"` to manage shared preferences.

The read-only context also shows Claude's project memory index and the other engines' global and
repository instructions, with paths. To choose the instruction files yourself, set
`"shared_instructions": ["~/rules.md", "docs/preferences.md"]` in Herdr's `data/director/config.json`.
This list replaces the defaults. Use `[]` to omit instructions. See the [limits and file selection](CONTRACT.md#shared-lead-context).

### Usage limits

The lead header and each dev card show how much of the reported plan limits is **used**.
Up to two windows fit in a banner, with five-hour, daily and weekly windows shown first.
In narrow panes they shrink to `5h 41%` and `wk 63%`. Hover for exact figures, reset times and a
verdict on your pace. In the Dev team header, usage appears only when you hover over an agent badge.
The **Plan usage** card at the bottom of the Inspector lists every account in use.
If your provider resets a window early, the lower percent shows after the next response of any Claude Code session.

## Safety and control

- **Isolation.** Each dev works in `.director/worktrees/<slug>` on its own `director/<slug>` branch and commits
  only there. Your working files stay untouched until a merge.
- **Review.** The lead reads every diff and reruns the checks itself. Merges target the branch you had checked
  out when the task started. With **Branches** on, nothing is merged into it.
- **Repository changes.** The lead asks before deleting repo files or user data, editing migrations,
  CI or workflow files, manifests or lockfiles, or adding dependencies. Turn on **Files, CI, migrations
  and dependencies** to let it proceed and flag the changes. Sensitive permissions still apply.
- **Escalation.** The lead groups blocking questions on the Board. Production deployments require
  explicit approval or the **Public actions** permission within your request.
- **Stopping work.** Pause, resume, force or close any ticket from the editor. Closing a ticket stops its dev.
- **Permissions.** Agents start with auto-approval by default. Switch a role to **Ask first** in Settings to keep
  the tool's own prompts. With **Ask first**, each prompt a dev raises goes to the lead, which answers it.
  Codex's sandbox checks a symlink's real target and may ask again when a command retries outside the sandbox,
  so a dev that works through symlinked shared folders can get more prompts than you expect.
- **One account per engine.** Devs on the lead’s engine follow the lead’s account, including a folder set by
  the launch command. **Settings → Dev team** shows **Same as lead**. Changing the lead’s account applies to the
  next dev launch. If the lead folder is missing, Director warns and uses the engine default for both roles.
  **Multiple account devs** is off by default. If enabled, a saved or explicit dev account
  takes precedence. An empty choice still follows the lead. Running devs on several accounts can breach
  your providers’ terms. Read the warning before you turn it on.
- **Privacy.** With **Follow GitHub CI** enabled, Director uses `gh` to read check runs for the saved
  commit and verify the optional PR head on GitHub. [Auto issue](#auto-issue) can publish public reports
  with `gh` if enabled. Other network calls are update checks against your Director
  clone's Git remote and, for Antigravity, `agy usage` and `agy models`, which ask the provider’s servers. If you
  [add agents](#add-agents), it also reads their public registry and downloads the ones you added. It reads
  account emails and usage from your local Claude Code and Codex folders and Antigravity's logs, and never reads
  out tokens.

## Update

### Upgrading from an earlier install

Installed before the project was called Director? Follow [the upgrade guide](docs/UPGRADING.md)
**before pulling**.

### Getting updates

Director checks for new releases after startup and about once an hour. When **Update to v…** appears in the bar,
hover over it to see what's new, then click it. Commit or stash any tracked changes in your Director clone first.
The button fetches and inspects the upstream revision before advancing your clone and reinstalling
with your saved options.
It waits for other installations in the same Herdr home. If a message is pending in any open
Director space, let it finish and click Update again. Updating leaves agents running.
To pick up the new startup prompt, you can click **Restart lead** when the lead is idle.

**Copy installs** can update while agents work. Director verifies the new files, then swaps the
mod and playbook directories into place separately. If the filesystem cannot swap directories,
Director keeps the update staged while any Director session is running or its status is unclear.
Retry after sessions have ended. To put the previous copy back, run `./install.sh --rollback`
from the clone with the same `HERDR_APP_HOME`. It checks for later edits and leaves your
settings, messages, projects and Git checkout alone. Rolling back to a release that predates
a Claude skill removes its unchanged files and account links. Updating again reinstalls the skill.

**Linked installs** run directly from the checkout. The button and `director-update apply`
defer the pull if a lead or dev is busy, a notification is pending or Director cannot verify
session status. Retry when idle. Let sends finish and avoid starting work during the pull.
For the first upgrade from an older updater, or before pulling by hand, wait for all projects
to be idle yourself. Git's automatic reinstall hook runs after the checkout has changed.

**Lead outdated** means the running lead has an older or unknown playbook. **Lead hasn't read
the playbook** means Director has no acknowledgement of the current playbook after the first
turn ends or runs for two minutes. In either case Director sends one reminder when the lead is
idle, even with **Wake on events** off. The lead re-reads silently and replies only if the change affects
pending work. The reminder grants no new permissions. Click the badge
for **Tell it to re-read** or **Restart lead**. Acknowledging the current playbook clears the badge.

Versions older than 0.1.3 have no Update button. Update them once by hand from your Director clone,
repeating any `--link` or `--no-bin` option you installed with:

```bash
git pull --ff-only && ./install.sh
```

Without them the installer goes back to a copy and to the shell commands, and says so.

<details>
<summary>Install locations, backups and automatic updates</summary>

The installer adds the Herdr extension, the **New tab** entry, editor shortcuts and the lead's instructions.
It installs the `director` and `director-issues` skills for Claude Code and copies the tools to `~/.local/bin`.
Use `--no-bin` to skip those copies. Director runs its own copies from the extension folder.

The installer links both skills into extra Claude accounts it detects or finds in `accounts.claude`
in `config.json`. Launching a Claude lead or dev on another account also adds a missing link there.
Director only retargets links it owns. It skips occupied Director command and skill names even with
`--backup`. Resolve the conflict before using that command or skill.
If a foreign command is inside the mod itself, installation stops to keep that directory intact.

Director keeps its data in `~/.config/herdr-app/data/director/` (Herdr's default). The installer records
its files in `install.json` there and backs up files you edited under `backup/` before replacing them.
If it reports a conflict with files it didn't install, inspect the paths first. Then run
`./install.sh --backup` to back up those files and continue.
If an install is interrupted, run it again: it first restores the files the interrupted run had replaced.
If another install or update is running, it says so and waits.

To reinstall automatically whenever a Git pull changes Director, run `./install.sh --hooks` in your clone.
If the installer or hooks themselves change, the hook shows the diff and you reinstall by hand.
`./install.sh --no-hooks` turns automatic updates off.

</details>

## Uninstall

Run this in your Director clone:

```bash
./install.sh --uninstall
```

It removes the installed files and menu entries that you haven't changed and turns off this clone's update hooks.
Your settings, tickets, backups and edited files stay. So do downloaded [added agents](#add-agents), which can be large: delete
`~/.config/herdr-app/data/director/acp/bin/` to free the space, or remove each agent in **Settings** before uninstalling.

## Troubleshooting

**Director is missing from New tab.**
Search for **Director** in Herdr's command palette. If you installed Director from the Herdr gallery, also run
`./install.sh` from a clone of this repository. It adds the menu entry, the editor shortcuts and the Claude Code skills.

**The installer says Claude Code or Codex is missing.**
One tool is enough. Select it for both roles in **Settings** and click **Save**. With Codex alone, the first
Claude launch may leave a shell prompt in the lead pane: click **Start lead** after saving.

**Engine review is missing or unavailable.**
Director checks the local CLI's help when you open Settings and again before launch. Claude Code must
list `auto` under `--permission-mode` and Codex must offer `--approve-for-me`. Check that the configured
command runs the CLI directly, without a wrapper or custom permission flags. If support disappears,
Director keeps the saved choice and refuses to launch. Update the CLI or choose another mode in Settings.

**A dev card says Needs lead.**
The dev is waiting for an answer or an approval. Click its card to see the prompt. The lead answers technical
questions and brings decisions to you. If a ticket shows **dev stopped**, ask the lead to check the run.

**The lead header shows `limits: n/a`.**
The Claude lead was started outside Director. Restart it from Director with **Start lead** or **Save and restart lead**.

**Panes are missing or sized oddly.**
Choose **⋯ → Layout** in the bar to recreate missing panes and reset their sizes.

## Develop and test

Run `./install.sh --link` to run Director straight from your checkout. Repeat it after edits to reload the tab.
The bar, `director-dev lead-sync` and update checks follow the checkout's `VERSION` without a reinstall.
If Director can't read a valid version there, it uses the one recorded at install time.

`--link` also installs a Git `commit-msg` hook for all worktrees unless you set `core.hooksPath`. When you
change `mods/director/`, `install.sh`, `hooks/`, `migration/` or `skill/`, stage `README.md` too or explain the omission in a
commit trailer such as `Docs: internal refactor, no visible change`. Merges and `release: v…` commits are exempt.
Use `git commit --no-verify` only as a last resort.

Run the checks from the repository root with pytest, pytest-xdist and Node.js installed. The two suites are
independent: run them at the same time (two terminals or two background jobs).

```bash
./install.sh --check
python3 -m pytest -q -n auto tests
node --test tests/*.mjs
```

Without a global pytest, `uv run --no-project --with pytest --with pytest-xdist python -m pytest -q -n auto tests`
works too (about 25 s instead of 105 s on 8 cores). Offline without pytest-xdist in uv's cache, drop
`--with pytest-xdist` and `-n auto`.
See [RECIPE.md](RECIPE.md) for the tab's layout and behavior and [CONTRACT.md](CONTRACT.md) for the
command-line tools and file formats. See [the brand guide](docs/BRAND.md) for assets, colors and voice.

### UI sandbox

`scripts/ui-sandbox start` opens a separate Herdr window so you can review the tab without touching your own.
It installs this checkout into a private Herdr home under `/tmp/director-ui-sandbox` with its own herdr-core,
creates a sample "acme-shop" Git project with worktrees and about 25 tickets in every status, and starts a
stand-in lead and four stand-in devs on Claude Code, Codex, Antigravity and an added agent that call no model. Every
command runs with the sandbox's own `HOME` and fake `claude`, `codex`, `agy`, `npx` and `uvx`, so your accounts, keyring and
Herdr window are never read or touched and nothing is installed. The agents to add come from a small registry on this computer,
and the outside tools of Settings → Connections are stand-ins with invented keys.

```bash
scripts/ui-sandbox start
scripts/ui-sandbox view list          # or: view board, view files
scripts/ui-sandbox open settings      # views that need a click: settings, form, tickets, board
scripts/ui-sandbox open settings --agent codex --models dev  # show the dev model menu
scripts/ui-sandbox open settings --agents list               # show the agents to add
scripts/ui-sandbox open settings --connections               # show the connections, in every state
scripts/ui-sandbox size narrow        # or: size wide, size demo
scripts/ui-sandbox shot board.png
scripts/ui-sandbox stop               # close the window, end its core, delete the sandbox
```

To use another folder, set `DIRECTOR_UI_SANDBOX` to an unused path and keep it set through `stop`.
Even with a long path, the window and terminal sockets stay within macOS's 103-byte limit.
The script creates a short link under `/tmp/dr-<hash>` to the sandbox and removes it on `stop`.
Run `scripts/ui-sandbox env` to see the paths and session it uses.

The window must be on screen, so keep your desktop unlocked. Run `scripts/ui-sandbox --help` for every option.

To refresh the images in `docs/screenshots/`, set `export DIRECTOR_UI_SANDBOX=/tmp/acme` before
starting the sandbox with `scripts/ui-sandbox start --demo --up-to-date`. Capture Overview, then
`scripts/ui-sandbox open board --board` and `scripts/ui-sandbox open board --list --form T-11`.
Use `scripts/ui-sandbox open board --decision T-11` for the seeded invoice question.
Set `"appearance": "light"` in the sandbox's `home/settings.json` before
`scripts/ui-sandbox open settings --agent codex`. Use `scripts/ui-sandbox shot` with a PNG path for each view.
Crop to the relevant panel and scale large captures to 1600 px wide (`sips -Z 1600`).
Check every picture for account details, paths and names before you commit it.

## Versioning

Run `scripts/check-release` locally to check the tracked commands, migration files, brand assets,
previews and remaining historical names. On each push to `main`, including a merged pull request, the
[Release workflow](.github/workflows/release.yml) checks the distribution, bumps the patch version in `VERSION`, adds the commit
subjects to [`CHANGELOG.md`](CHANGELOG.md) and tags the release commit `vX.Y.Z`.
When the workflow finishes, run `git pull` on `main` to get the release commit.

For a minor or major release, set `VERSION` to the new version (for example, `0.2.0`) in your commit or
pull request. The workflow keeps it.

If you installed the old pre-push hook, check that `.git/hooks/pre-push` still starts with the
`# Installed by scripts/push --install-hook` comment after the shebang. Only then run
`rm .git/hooks/pre-push` from the main checkout.

## License

[MIT](LICENSE)
