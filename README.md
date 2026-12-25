![Director — an open coral D with a forward arrow and parallel lines on graphite](assets/brand/Director-banner.png)

# You direct. Your AI team delivers.

**Director** is a [Herdr](https://herdr.dev) mod for leading an AI team from idea to merge.
Tell one lead what you want. It breaks the work into tickets, briefs dev agents and reviews their changes.
When a product question comes up, see the trade-offs behind each option and the lead’s recommendation.
Make the call yourself or delegate it to the lead.

[Quick start](#quick-start) · [See how decisions work](#the-decisions-page) · [Update](#update) · [Watch the video](https://youtu.be/hQsPNk3Fm7k) · [MIT license](LICENSE)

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
  Answer in [Decisions](#the-decisions-page) or delegate **Product choices** in [Decisions](#decisions).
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
faster. The last line of the Inspector shows your [usage](#usage-limits).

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
  the **Tech lead** and as the default of **Agents**.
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

The lead opens a ticket, creates a worktree and starts a dev. **Dev #1** appears in the middle column.
Click it to watch the dev work and the arrow to return to the list. When the dev finishes, it moves to
**In review**. The branch's changes are in **Inspector → Files**.

### 4. Read the result

The lead reviews the work, reruns the checks, merges it locally and reports back. Ask for changes, or say
when to push. To check a change before it is merged, say so.

> Don't merge the README change until I've read it.

## A short tour

[RECIPE.md](RECIPE.md) describes every screen in detail.

### The Director tab

- **Bar** is one row. The project menu on the left holds **Search** (⌘K or Ctrl+K), **Settings**, **Changelog**,
  **Check for updates**, **Restart lead**, **Swap lead and devs**, **Reset the layout** and **Exit Director**.
  Then come the pages: **Overview** for the lead and team, **Decisions** with the number of questions that wait for you,
  **Board** with its open tickets, **Chat** for [what your agents say to each other](#let-agents-talk-to-each-other),
  **Team** for your [named teammates](#team) and **Workflows**. They open under the bar, in the same tab, and the bar stays as it is:
  only the highlight moves. **Overview** brings the terminals back, with the keyboard where it was. With less room the last
  pages go in a **More** menu, then all of them in one. The menu says when one of them waits for you.
- On the right, one message at a time says what needs attention, and **+2** means two more. Click it for the details and
  what to do. **Start lead** appears when needed. The shield opens [**Autonomy**](#decisions): what the lead does
  alone. The moon is [**I'm away**](#im-away), **+** a new ticket, and the last button opens **Settings**.
- **Tech lead** keeps the lead’s terminal ready for your first goal. Its header shows the state, engine,
  model, effort and context, and a red shield when the session never asks for permission. Hover over the state
  for the account, cost and usage. **Terminal** opens by default.
  Select **Brief** for recent messages, dev activity, checks, decisions and the handoff, each with its
  source. Director remembers the view per project and keeps the terminal running.
  In **Message your lead…**, press Enter or click **Send**. **Queued** waits for an idle lead.
  Keep the tab open until you see **Sent**. Switch back to **Terminal** for prompts and shortcuts.
- **Dev team** groups your devs, with those that need attention first. A dev shows its task, progress, age, teammate or
  number, ticket and context. Click it to show its terminal, and the arrow to return. **Needs lead** means
  the dev is waiting for an answer, and **Waiting for …** names an outside dependency. Point at a dev for its notes, its ticket
  and its files. Use the filter to see one agent; hover over an agent there for its account, defaults and plan usage
  per window with a plain verdict judged by your pace (**Plenty left**, **On track**, **Getting high**,
  **Burning fast**, **Nearly out**).
- **Inspector** on the right has **Files**, **Tickets** and **Notes** tabs. Pick a worktree in the menu to see the files
  it changed with `+`/`−` counts. The same menu compares the whole branch or just **Uncommitted** changes. Click a file to open it in
  the built-in editor (**Ctrl+S** saves, **Ctrl+F** finds, **Ctrl+G** goes to a line).
  Click **+** and enter a path to create and open a file in the selected worktree.
  **All** dims files and folders that Git ignores in the selected worktree. **Notes** leaves an instruction for the dev
  of that worktree. The last line shows the plan usage of each agent. Click it to see every account.

Director follows the project the lead works on. When the lead creates a ticket or starts a dev in another
Git repository, the bar, devs, the Inspector and Settings switch to that repository.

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

Point at a dev in **Dev team** and click the note icon. A number on the row counts the pending notes. Type an instruction and click **Add note**.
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

![A conversation in Chat: two devs, the lead and you agree on how long a session lasts](docs/screenshots/chat.png)

- **You stay in charge.** What an agent writes is information. It never approves a command, a merge or a decision.
- **They cannot go on forever.** A dev stops after 20 messages without you or the lead, and a conversation after 200 without you.
- **Private.** Conversations stay in Herdr's data on your computer, outside Git. No account and no server.

**Chat** in the bar shows who talks to whom, about what, and what waits for you. A dot marks it when one does.

- **Read along.** Reading never makes you a member. New messages stay marked until you have seen them.
- **Step in.** Write a message and type `@` to pick who to wake. `Cmd Enter` or `Ctrl Enter` sends. Unsent text is kept for each conversation.
- **Let them go on.** A conversation that reached its limit says so, with one button to continue.
- **Start, invite, close.** **+** starts a conversation. At the top of one, the first icon invites someone and the check closes it, with an
  optional summary. **Reopen** brings it back.
- **From the keyboard.** The arrows, or `J` and `K`, go through the conversations, `T` folds a group and `Esc` goes back.

From any terminal in the project, `director-chat list --all` lists the conversations and `director-chat show C-1` shows one.
Agents write from their own terminal, which is how Director knows who is speaking. Try `director-chat --help`.

### Tickets and the Board

The lead opens a ticket for each change. Add your own with **+** in **Inspector → Tickets**,
with **+** in the bar or with **C**. It starts for **Dev** in `backlog`, which sends no notification to the lead.
The **+** of a column or of a group starts a ticket with that status, priority or owner, and so do the filters in use.

**Board** has one column per status, or the same tickets as a **List**.
**Open**, **Active**, **Backlog** and **All** at the top choose which tickets show. The display button groups them by status,
priority or owner, orders them and picks the properties to see. Each project remembers its view.

![The Board page under the bar, with tickets grouped by status, including work in progress, dependencies and tickets in review](docs/screenshots/board.png)

Follow each ticket from the backlog through review.

| Status | Meaning |
| --- | --- |
| `backlog` | Parked. The lead ignores it until you move it to `todo`. |
| `todo` | Ready to start. |
| `doing` | A dev or the lead is working on it. |
| `blocked` | Waiting for you or an external dependency. Needs a comment that says why. |
| `review` | Ready for review, or waiting for something before it can be closed. |
| `done` / `canceled` | Closed. Shown under **All**. |

Change a ticket without opening it: point at it, or move to it with the arrows, then press a letter. The change shows at
once, and **Undo** takes it back for five seconds. A right click, or **⋯** on a card, opens the same choices as a menu.

| Key | What it does |
| --- | --- |
| **↑ ↓ ← →**, **J K** | Move between the tickets |
| **Enter** | Open the ticket |
| **S P A L** | Change its status, priority, owner or labels |
| **M** | Write a comment |
| **X**, **Shift ↑ ↓**, **⌘ A** | Select one ticket, several or all. The next change is for all of them |
| **C** | New ticket |
| **/** | Search by title, ID or link |
| **F**, **Shift F** | Add a filter, clear them |
| **Shift V**, **⌘ B** | Display options, switch between Board and List |
| **⌘ K** | Every action, and any ticket by its name |
| **⌘ Z** | Undo the last change |
| **Esc** | Close, then clear the selection, then the search |

On Windows and Linux, **⌘** is **Ctrl**.

Drag a card to another column to change its status, or the priority or owner the columns stand for. A line shows where the order
will put it. **Esc** or a release outside the columns puts it back. The menu of a column collapses or hides it.
Moving to **Blocked** or **Canceled** asks why first, and closing a ticket whose dev is running asks you to confirm.
If someone changed the same property meanwhile, nothing is overwritten: the message says who did and offers **Overwrite**.

Filters show as a line you can read, such as **Owner is Sam, Mia**. Click **is** to turn it into **is not**. They combine, and
reach the status, priority, owner, teammate, label, kind, waits, questions, pauses and links.

A card shows one line in color when something needs attention, the most urgent first: a question for you, failed checks, why it is blocked,
a dependency that was canceled, a report to read. Hover over it for the rest. The status icon fills with the progress the dev reports, and
the estimate turns amber with the time spent when it runs over. The picture at the right is who has the ticket: the starred person
is the **Lead**, the group is **Dev**, a teammate has their own and a green dot means their dev is working now.

Click a ticket to open its page, or press **Space** to look at it beside the Board: the arrows then go from one to the next.
There is no Save button. Click the title or the description to edit it, and leave the field to save. **Esc** takes the edit back.
Every property is a menu, and what it waits for or blocks is a link. **Activity** is one list of the changes and comments.
A text that could not be saved stays there with **Edit again**, and a comment you did not send waits for you on its ticket.

| Key on an open ticket | What it does |
| --- | --- |
| **J K** | Next and previous ticket |
| **S P A L** | Change its status, priority, owner or labels |
| **E**, **M** | Edit the title, write a comment |
| **⌘ Enter** | Save the text, or send the comment |
| **Esc** | Leave the field, then the ticket |

**C** writes a new ticket over the page you are on. **+** in the bar does the same. It goes to a dev, in the backlog, unless the filters or the column you started from say
otherwise. **Create more** keeps the window open for the next one. **Esc** closes it and keeps your text for the next time.

If the tickets cannot be read, the last ones stay on screen under the error. You can change them again at the next good read.
A ticket or decision you ask for in the meantime opens then, if you are still on the Board.

![List view with tickets grouped by status and the invoice export open beside it](docs/screenshots/list.png)

A ticket can have a high, medium or low priority and up to 10 labels. They help you sort and find tickets. Only **Force now** jumps the queue.

| Action | What happens |
| --- | --- |
| **Pause** / **Resume** | Director interrupts the working dev. On resume, the lead continues with the same dev. |
| **Force now** | Moves the ticket to the front of the queue and resumes it if paused. |
| Status `done` or `canceled` | Stops the work. The lead asks what to do with unmerged work or keeps it if you delegated that decision. |

Director types your ticket actions into the lead terminal once the lead is idle, so keep the tab open.
**Queued** means the lead has not picked up your action yet. **Dev starting** means a dev is being launched for the ticket.

With a dev limit set, Dev team shows how many slots are in use, for example **3/4 devs**, and so does the title of the Board on hover.
When all slots are taken, ready Dev tickets stay in
`todo` with **Waiting for a dev slot** in both Board and List. Dev team lists the first 20 of them. The lead rechecks the queue when
a dev exits. **Force now** gives a ready ticket priority within the limit.

With **Wake on events** on, the lead also checks back when a dev finishes, writes a report, needs an
answer or disappears, when the last dependency or decision clears, when a ready ticket sits
untouched for two minutes (at once when a workflow waits for it), or when a workflow run ends with work to review.
Keep the Director tab open. You can switch tabs or hide the window. Hover over the title of the
Board for the number of pending events and when Director last woke the lead.

Director waits for the lead to be idle and groups updates into one `Director: event` message.
A Claude Code lead whose turn is over counts as idle even while its own commands still run in the background.
These reminders grant no permissions. Your own ticket actions still arrive separately as
`Director: the user` messages when the Director tab is visible.

#### Follow GitHub CI

Open **Settings → Automation**, leave **Wake on events** on and turn on **Follow GitHub CI**.
This option starts off for each project. It needs GitHub CLI (`gh`) signed in
to github.com and a GitHub remote. Without a PR, Director uses GitHub `origin` or the only
GitHub repository in the remotes.

The lead records the full commit SHA after a push. To follow an existing push yourself, open
the ticket on the Board or in **Tickets**, click **Set a commit** beside **CI**, paste the full SHA and optionally
the PR URL, then save. Keep the ticket in **review** and the Director tab open. Director checks
about every two minutes and waits longer after errors. It stops when all checks finish, the
PR moves to another SHA, the ticket closes or 24 hours pass. Save the new SHA after another push.
A saved SHA can be replaced, not removed.

**CI pending** includes commits with no checks yet. **CI not followed** means tracking is off,
has stopped or cannot reach the checks. Click **CI failed** to open the failing check on GitHub.
The ticket links each failure. The lead also gets a reminder to verify the failure and resume
the authorized work. **Show done and canceled** in the **Display** menu of **Tickets**, or **All** on the Board, keeps the last result visible after closure.

#### Handle GitHub issues

Sign in to GitHub CLI (`gh`) and ask the lead to “Handle issue #42” or “Triage all GitHub issues”.
You can also paste an issue link. The lead checks the discussion and existing tickets, investigates
bugs, answers questions and puts feature requests in the backlog unless you ask for implementation.

Asking the lead to handle issues lets it reply from your GitHub account and update labels,
assignees and milestones. Replies identify Director as AI. Fix announcements link the commit
once it's on the default branch and, for projects with releases, available in a release.
The lead runs one pass and reports what it posted and what still needs attention.

#### I'm away

Click the moon (**I'm away**) in the bar. Ready **Dev** and **Lead** tickets in `todo` start checked.
Untick any you want to leave alone. Choose **1 hour**, **4 hours**, **Tomorrow 09:00** or **Custom**
(local time), set **Devs at once** and optionally add a note. The limit starts
at the project cap in Settings. Without a cap, it follows the number of selected **Dev** tickets
(minimum 1) until you edit it. The project cap always applies when set.

Click **Start** (Cmd+Enter, or Ctrl+Enter) and keep the Director tab open. **Start** stays off, with the reason beside it,
while no ticket is chosen or the lead is not running. You can hide it. The bar shows the deadline
and ticket count. Click it to review the mandate or **Stop** early. Director keeps the mandate
in Herdr's private data for this project. New tickets stay outside it. Pauses and waits still apply.

The lead follows your current **Integration** setting. Every level merges reviewed work locally after
checks pass. **Local** reports what remains unpushed. **Ask** puts the push question in **Decisions**.
**Auto push** pushes that work. [Decisions](#decisions) apply only within the selected work.
Investigations stay report-only while you're away.
Required approvals wait under **Decisions** while unrelated tickets continue.
The lead follows these rules through its playbook. Away mode keeps the agents' usual tool permissions.

At Stop or expiry, current turns can finish and new dispatches go on hold. The lead gets a
return reminder even if **Wake on events** is off. Check **Summary** in the bar or the
card in **Dev team** for verified results, merges and pushes, failures, open decisions and
changes flagged during the mandate.
Click a ticket's ID to open it on the Board, or a decision's to open it in Decisions. If the lead is busy or offline, the card waits for its report.
Choose **Resume** to lift the hold or **New mandate** to select another set of tickets.

#### The Decisions page

Open **Decisions** in the bar. Its count is the number of questions that wait for you, including those on
closed tickets. No count means nothing needs you, even when the lead made choices.
**Needs you** comes first, then what the **lead chose**, what you put off for **later** and what is **done**.

Select a question to read who asked, which tickets wait, what the lead recommends and what each option costs. Choose an
option, add a note if you like, and click **Send answer**. A note alone is an answer in your own words. The lead gets it when
idle and the next question opens. Merge and push approvals stay separate.

An answer you have not sent waits for you, even if you change page or close the tab. If the question changes in the meantime,
Director says so and sends nothing until you have read it again.

With the keyboard: `↑` `↓` to move, `1` to `9` to choose, `Cmd Enter` to send, `H` for later, `/` to search.

![The lead asks what an empty invoice export should contain and recommends keeping the column headers](docs/screenshots/decision.png)

**Later** puts a question off until tomorrow, next Monday or any day you type. In **⋯**, **Ask the lead** sends a question about it as a
comment on its ticket, and **Drop question** closes it without approving anything.
Comments and ticket closure leave questions unresolved.

For a choice the lead made, **OK** keeps it, **OK to all** keeps them all and **Revert** asks the lead to undo it.

Use **+** at the top of the list to ask a question yourself. Enter the ticket IDs, options and what each one costs, then choose
the recommendation and explain why. Select **A step only you can do** when an account or a person outside the project is needed.
With **Its tickets wait for the answer** checked, each linked ticket waits until the question is answered or
dropped. Other waits, pauses and manual blocks stay in place.

#### Decisions

Each project starts with **Integration** set to **Ask** and all decisions off.
Open **Autonomy** (the shield) in the bar to choose what the lead handles on its own for this project.
Choose **Cautious** (all off), **Product** (only product choices) or **Free** (all on, including sensitive actions).
**Customize** lists every choice and says how many are on.
Run `director-dev decisions` from any project folder to see each setting.

- **The lead decides** covers product choices, merge conflicts, checks that can't run locally,
  implementing investigation recommendations, canceled or closed work, canceled dependencies,
  ambiguous scope and the lead's own follow-ups. **Files, CI, migrations and dependencies**
  delegates [repository changes](#safety-and-control). Look for a line that starts with **Flagged** on the ticket and hover for details.
- **Sensitive** covers secrets and credentials, spending, data outside the repo, Git history and
  public actions such as publishing or deploying to production, all off by default.

When all applicable categories are checked, the lead chooses the safest option that meets
your request, records it under **Decisions → Lead chose** or flags the action on
the ticket, and proceeds without asking in chat or in **Decisions**. If a necessary category
is off, the lead can hold the affected tickets and continue unrelated work.

Enable a category or raise **Integration** and Director prompts the idle lead to revisit
open questions. It can adopt its recommendation and release the wait. Your own questions,
explicit limits and steps only you can perform (such as signing in) stay with you.
Each decision shows the categories and any quoted limit. Assignments, pauses, cancellations,
away mandates and integration permissions still apply.

- Click **OK** to mark a choice reviewed. It moves to **Done**, where you can still revert it.
- Click **Revert…** and **Revert choice** to create a linked `todo` ticket and notify the lead.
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

Open **Team** in the bar to give your devs a name, a role, a picture and a way of working. The lead picks from
this team when it hands out work. The team is optional: without one, devs work as before.

![The Team page with the tech lead, four teammates, their agents and the ticket each one works on](docs/screenshots/team.png)

- **Start** with one click: **Product trio**, **Quality squad** or **Solo helper**. Or add someone with **+**.
  **Import** appears when another project on this computer has a team.
- **Roles** fills the role, **What to give them** (your lead reads it to pick someone) and **How they work** (the teammate reads it
  before each task). Your own text is never replaced.
- **How the lead assigns work**, in the header, applies to the whole project:
  - **Team only**: every new dev is one of your teammates. The page warns you when none of them can work.
  - **Team and lead** (the default): a teammate who fits, else a dev without a name.
  - **Lead decides**: the lead picks the agents itself, and your teammates get no new ticket.
- **Runs on** is **Any agent**, or up to six agents, best first, each with its own model and effort. A new task goes to one that
  can run and has plan left. **⋯** beside an agent changes the order. **Same as Settings** follows the value set there.
  Allowed agents, approvals, accounts and limits stay in **Settings → Dev team** and **Agents**, where you can also [add agents](#use-another-agent).
- **Several tickets at once** gives a teammate more than one ticket, with one dev for each, within **Max concurrent devs**.
  Their page lists every dev with its ticket. Changing this never stops a dev.
- **Picture**: click it to choose a character and a color, keep the initials, or use your own PNG, JPEG or WebP file up to 5 MB.
  Drop it on the picture or select **Choose a file**. A picture that is gone shows the initials.
- Turn off **Gets work** to keep a teammate without handing them tasks. **⋯** on their row also moves, duplicates and removes.
  Tickets keep the name of a teammate you remove.

A row says what someone does now: click it to open the ticket. The lead’s page holds only a name and a picture. A dev running as a teammate shows both, as in **Mia · Dev #2**, on its
card, in its header and on its ticket. In a ticket assigned to a dev, **Teammate** asks for someone in particular.
Teams stay on your computer, outside the repository. From a terminal, use `director-team`, for example
`director-team add Mia --role Frontend --focus "Screens and forms" --agents '[{"engine": "claude"}]'` or
`director-team assign team` (see `director-team --help`).

#### Investigations

Choose **Kind → Investigation** in a new ticket for a diagnosis, audit or plan.
**Code change** is the default. The lead asks for a Markdown report with evidence and recommendations.
An investigation can finish without any commits.

In review, its card says **Report ready**. Click **Open report** in the ticket or in **Dev team**.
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

![A workflow that runs the tests every night and asks a dev to fix what fails, with the settings of that step](docs/screenshots/workflows.png)

- **Start n8n** runs it in Docker, on this machine only, and connects Director to it. The first time downloads about 310 MB. You can
  also use an n8n you already have: add it in **Settings → Connections**, with an API key and its MCP access token.
- **Five examples** are ready to use: nightly tests fixed by a dev, a weekly dependency check, GitHub issues triaged with you, a
  database report, and a ticket from any tool.
- **A step can ask the team**: a dev, your lead, or you in [**Decisions**](#the-decisions-page). The workflow waits for the answer and goes on.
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

Choose **Exit Director** in the project menu. It says how many agents stop, and warns when a worktree holds
uncommitted work. **Details** lists the agents and the worktrees with changes. Choose **Cancel** to keep working or **Exit Director** to stop
this project's agents and CI polling and close the Director tab. Other projects stay open.
A warning lists anything that could not be closed.

Worktrees, branches, tickets, decisions, runs, `learned.md` and settings stay in place.
Active dev tickets normally move to **review** with a **Dev stopped** comment.
Pending notifications wait for the next lead so requests are not lost.
Reopen Director in the same space and folder. When a session was saved, click **Start lead**
to resume it with the same engine and account. A failed resume starts a new conversation.

### Settings

Open **Settings** from the project menu, with **G** then **S**, or from the lead header. A list on the left names every
section. **Every change is saved at once**: its row says
**Saved**. If a save fails, the row keeps the old value, says why and offers **Retry**. Two windows can stay open: each
change writes its own field only.

![Director Settings with the list of sections and the settings of the tech lead](docs/screenshots/settings.png)

**This project**

- **General**: a **Project tag** (**Work** or **Personal**, none by default) that the project menu shows, and [Auto issue](#auto-issue).
- **Tech lead**: its engine (Claude Code or Codex), model, effort, permissions and account.
- **Autonomy**: what the lead does without asking you. **Integration** says what happens after a review, and
  [Decisions](#decisions) what the lead may decide alone. Both apply without a restart, and the bar changes the same values.
- **Automation**: **Wake on events** (on by default) and [Follow GitHub CI](#follow-github-ci). Each wake can use your plan.

**Devs**

- **Dev team**: the rules every dev follows. **Max concurrent devs** is one limit across all agents and worktrees of the
  project, empty for no limit. Each live dev holds a slot until it exits, even while idle or paused. Lowering the limit
  keeps current devs running. **Spread load across providers** (on by default) starts each new dev on the allowed agent with
  the most plan left, unless the lead names an engine. It switches providers, never accounts.
- **Agents**: the agents the lead may start here, and the default one. Click an agent for its own settings. Claude Code,
  Codex and Antigravity (`agy`) have **full support** (model, effort, permissions, account; Antigravity has one signed-in
  account). Other agents Herdr knows have **basic support** (permissions and an optional command). Gemini CLI is hidden:
  Antigravity replaces it (add `"engines": {"gemini": {}}` to `config.json` to keep it). **Add agent** brings in more: see
  [Use another agent](#use-another-agent). Named teammates live in the [**Team**](#team) tab.

**App**, for every project

- **Appearance**: the accent color and the Director icon in tabs.
- **Connections**: the outside tools Director can use. See [Connections](#connections).
- **Keyboard**: every shortcut.
- **Changelog**: what each release changed, with the same **Update** button as the bar. At the bottom, **GitHub** opens the
  repository, **MIT license** the license, and **Report a problem** a blank GitHub issue form.

#### Models, effort and permissions

- **Model** lists what the selected account offers. Director refreshes it in the background when Settings opens and when you
  switch engine or account. **Default** shows the engine's own choice when known. A saved model stays selected if it disappears.
- Claude Code and Codex use their local catalogs. When a Claude alias like `opus` points to a specific version, Settings lists
  the alias and hides the matching full ID. If you saved that ID or pinned it in `config.json`, it also shows as
  **(fixed version)**.
- Antigravity runs `agy models` again, which contacts Google. It lists each model once: choosing a level selects its variant.
- **Effort** (**Reasoning** in Codex) follows the model. Switching models keeps a supported level and resets another one.
- A note below **Model** tells you when Director uses fallback choices. To pin IDs, add them to `models` in `config.json`.
- **Auto-approve** lets an agent act without asking. **Ask first** keeps the tool's own approval prompts. The lead answers the
  devs' prompts within the scope of their task.
- **Engine review** is a third choice for Claude Code and Codex devs. Claude Code reviews tool requests in auto mode. Codex
  reviews approval requests for the initial conversation in its workspace-write sandbox. Paths outside the project, including a
  report in another folder, may still need approval. The lead handles remaining prompts. Swap is disabled while the default dev
  uses Engine review.

A dev takes new settings at its next start. When the running lead differs from its settings, a line at the bottom of **Tech lead**
says so: **Restart lead** restarts it once it is idle and resumes the conversation when the engine and account are unchanged.

#### Integration

Every level merges reviewed work locally when checks pass, with any [Decisions](#decisions) preset.

- **Local** reports what remains unpushed. The lead never asks to push and pushes only when you request it.
- **Ask** (default) asks before pushing.
- **Auto push** pushes the branch.

**Branches** and **Open PR/MR** are for projects whose base branch only changes through pull requests (GitHub) or merge requests
(GitLab). With **Branches**, the lead puts each ticket's reviewed work on its own feature branch and never commits to, merges into
or pushes the base branch. **Local** keeps the branch on your machine, **Ask** asks before pushing it and **Auto push** pushes it.
**Open PR/MR** also opens the request with `gh` or `glab` when signed in, else gives you the link to create it. The lead never
merges it unless you ask. The ticket stays in **review** until the branch is merged. These are instructions to the lead, not a
protection: protect the branch on the host too.

#### Appearance

**Accent color** applies to all projects. Choose a preset, type a hex value such as `#539BFF`, or open the color picker: click or
drag along the rainbow to choose a hue, then move right in the box for more saturation or up for more brightness. Release to apply.
You can also Tab between the controls and use the arrow keys, with Shift for larger steps. An invalid value keeps the last valid
color. Director adjusts the shades for light and dark themes. Engine and status colors stay the same.

**Director icon in tabs** is cosmetic: it shows the Director logo on Herdr tabs, the overflow list and pane headers instead of the
agent icon. Herdr switches all spaces to a copy of your current layout, including its options and clicks. Choose **Turn on**, check
the name of your current layout, then **Confirm switch**. **Turn off** restores the original. If it was deleted, choose **Turn off to
main**. If another layout is active, turning off removes the unused copy without switching layouts.

This option is off by default and survives a restart. It supports Herdr 0.1.21 and compatible personal layouts. Settings shows
**Tabs only** for an incompatible pane header. An incompatible tab renderer keeps the option off. Exiting a project releases its pane
associations. Status indicators stay in place. Settings flags an outdated copy after a renderer change or Herdr update: choose
**Refresh** and confirm to pick up changes to the original. Turning off or uninstalling Director removes only unchanged copies. If you
edited the copy, Director keeps it. Switch back in Herdr’s layout picker and review your edits.

#### Launchers and restarts

If a launcher drops Director's arguments, look for a warning in the **Tech lead** header or on the
dev card, and in **Settings** under **Tech lead** or **Dev team**. A shell script or mise file task
must forward the arguments to the engine, for example `exec codex "$@"` or `exec claude "$@"`.
Otherwise the engine can miss the selected model, effort, settings, resume request or lead prompt.
After fixing the launcher, restart the lead or start a new dev. Changing the model or effort inside
a session does not trigger this warning.

After a reboot or a Herdr core restart, reopen the Director tab. Director reuses the lead and feed panes and
tries to resume the lead's last conversation with the same engine and account. If the engine or account changed,
the session ID is unavailable, or the resume command fails, the lead starts a new conversation in the same pane.
If something cuts the restart short, such as an update, the next start still resumes it.
Outside Git, click **Start anyway** to allow recovery.

#### Use another agent

Devs run on three kinds of agents. The lead stays on Claude Code or Codex.

| Kind | Which | What it needs | What you get |
|---|---|---|---|
| **Built in** | Claude Code, Codex, Antigravity | your own plan, signed in as usual | everything in this guide |
| **Added** | any agent of the public [Agent Client Protocol](https://agentclientprotocol.com) (ACP) registry, such as OpenCode, goose or Cursor, or your own command | its own sign-in or API key | tickets, notes, questions, state and logs like any dev, and the models and efforts it offers |
| **Basic** | other agents Herdr knows, once installed | its own sign-in, and a version that tells Herdr what it is doing | tickets, notes, state and logs. No model or effort choice |

When an agent exists in both of the last two, use the added one. **Settings → Agents** says so on the page of the basic one.

**Add one.**

1. In **Settings → Agents**, click **Add agent** and search by name, description or publisher. An agent that cannot run on
   this computer says why. Some need Node.js (`npx`) or uv (`uvx`).
2. Check the publisher and the exact command, then confirm. **Adding an agent runs its publisher's code with your rights, now
   and at each update.** Director then starts it once, without a task, to read its models and efforts.
3. If it says **Sign-in needed**, click **Sign in**. A terminal opens with the ways that agent offers. Director keeps no
   copy of your sign-in. An agent that offers none has its own sign-in command to run in a terminal. Then **Check again**.
4. Turn on **Allowed** to let the devs of this project use it.

Use an API key, or a plan whose vendor allows that agent. Never route a plan through a proxy that resells or shares its sign-in:
vendors forbid it, and Director does not support it. **Use a custom command** adds any other ACP program. The command runs exactly
as written, without a shell, and is shown on its page: do not put a key in it.

**Keep it up to date.** An agent is added for all your projects, and these choices apply at once:

- **Update automatically** (on by default) starts each new dev on the registry's latest version. Running devs keep theirs.
  Turn it off to stay on the last version that worked.
- **Update to review**: the publisher or the way it is downloaded changed. New devs keep the version that worked until you
  choose **Accept update**.
- **Update failed**: the new version did not start, so new devs keep the one that worked. Choose **Retry** to try it again.

**What Director cannot show.** The plan usage or remaining credit of an added or basic agent, and its accounts. Each added agent
decides which model, context and cost it reports and which actions it asks about.

**Remove it** at the bottom of its page. This deletes its downloads, not its own sign-in. Choose another default agent first if it is
this project's default, and wait for its devs to stop. From a terminal, use `director-agents --help`.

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
**Settings → General → Auto issue** in a project to let Director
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

If access stops working, Settings keeps it on and shows the reason. Run `gh auth login`
yourself if prompted. When GitHub does not expose token scopes, issue write access stays unverified
until an actual submission. A network failure is temporary. Director retries when Settings opens,
before delivery and every 15 minutes while running. Up to 20 filtered reports wait in a private local
queue. If GitHub might have received a post before the connection dropped, Director skips resending
it to prevent duplicates. Turn it off to stop collection and clear only this project's pending
reports. Published issues remain public.

### What carries over when you switch leads

At startup and after **Swap lead and devs**, the lead runs `director-dev context`. It reads the same local files
from the main checkout across all worktrees. Keep `.director/` out of Git and keep secrets out of these files.

| File in `.director/` | What it holds |
|---|---|
| `lead-state.md` | Active tickets and devs, waits, recent requests and next steps, with a timestamp and the engine name |
| `memory.md` | Project facts and preferences shared across engines, one per line |
| `learned.md` | Lessons from reassignments, read separately with `director-ticket learned` |
| `tickets.json` | Tickets and decisions |

Use `director-dev state --show` to check the handoff or `director-dev state --file F` to replace it.
Run `director-dev memory add "Reply in French"`, `director-dev memory show` or
`director-dev memory rm "Reply in French"` to manage shared preferences.

The read-only context also shows Claude's project memory index and the other engines' global and
repository instructions, with paths. To choose the instruction files yourself, set
`"shared_instructions": ["~/rules.md", "docs/preferences.md"]` in Herdr's `data/director/config.json`.
This list replaces the defaults. Use `[]` to omit instructions. See the [limits and file selection](CONTRACT.md#shared-lead-context).

### Usage limits

The last line of the Inspector shows how much of the reported plan limits each agent has **used**, at its fullest window.
Click it to list every account in use with its five-hour, daily and weekly windows. Hover for exact figures, reset times and a
verdict on your pace. The lead header and a dev show a warning only when a limit is near its end.
If your provider resets a window early, the lower percent shows after the next response of any Claude Code session.

## Safety and control

- **Isolation.** Each dev works in `.director/worktrees/<slug>` on its own `director/<slug>` branch and commits
  only there. Your working files stay untouched until a merge.
- **Review.** The lead reads every diff and reruns the checks itself. Merges target the branch you had checked
  out when the task started. With **Branches** on, nothing is merged into it.
- **Repository changes.** The lead asks before deleting repo files or user data, editing migrations,
  CI or workflow files, manifests or lockfiles, or adding dependencies. Turn on **Files, CI, migrations
  and dependencies** to let it proceed and flag the changes. Sensitive permissions still apply.
- **Escalation.** The lead groups blocking questions in **Decisions**. Production deployments require
  explicit approval or the **Public actions** permission within your request.
- **Stopping work.** Pause, resume, force or close any ticket from its menu. Closing a ticket stops its dev.
- **Permissions.** Agents start with auto-approval by default. Switch a role to **Ask first** in Settings to keep
  the tool's own prompts. With **Ask first**, each prompt a dev raises goes to the lead, which answers it.
  Codex's sandbox checks a symlink's real target and may ask again when a command retries outside the sandbox,
  so a dev that works through symlinked shared folders can get more prompts than you expect.
- **One account per engine.** Devs on the lead’s engine follow the lead’s account, including a folder set by
  the launch command. **Settings → Agents** shows **Same as lead**. Changing the lead’s account applies to the
  next dev launch. If the lead folder is missing, Director warns and uses the engine default for both roles.
  **Multiple account devs** is off by default. If enabled, a saved or explicit dev account
  takes precedence. An empty choice still follows the lead. Running devs on several accounts can breach
  your providers’ terms. Read the warning before you turn it on.
- **Privacy.** With **Follow GitHub CI** enabled, Director uses `gh` to read check runs for the saved
  commit and verify the optional PR head on GitHub. [Auto issue](#auto-issue) can publish public reports
  with `gh` if enabled. Other network calls are update checks against your Director
  clone's Git remote and, for Antigravity, `agy usage` and `agy models`, which ask the provider’s servers. If you
  [add agents](#use-another-agent), it also reads their public registry and downloads the ones you added. It reads
  account emails and usage from your local Claude Code and Codex folders and Antigravity's logs, and never reads
  out tokens.

## Update

### Upgrading from an earlier install

Installed before the project was called Director? Follow [the upgrade guide](docs/UPGRADING.md)
**before pulling**.

### Getting updates

Director checks for new releases after startup and about once an hour. When **Update to v…** appears in the bar,
click it to see what's new, then **Update**. Commit or stash any tracked changes in your Director clone first.
The button fetches and inspects the upstream revision before advancing your clone and reinstalling
with your saved options.
If you typed something and did not save it, Update lists where and asks before it discards it.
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
defer the pull if a lead or dev is busy, a notification waits for a running lead or Director cannot verify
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
Your settings, tickets, backups and edited files stay. So do downloaded [added agents](#use-another-agent), which can be large: delete
`~/.config/herdr-app/data/director/acp/bin/` to free the space, or remove each agent in **Settings** before uninstalling.

## Troubleshooting

**Director is missing from New tab.**
Search for **Director** in Herdr's command palette. If you installed Director from the Herdr gallery, also run
`./install.sh` from a clone of this repository. It adds the menu entry, the editor shortcuts and the Claude Code skills.

**The installer says Claude Code or Codex is missing.**
One tool is enough. Select it in **Settings** for the **Tech lead** and as the default of **Agents**. With Codex alone, the first
Claude launch may leave a shell prompt in the lead pane: click **Start lead** after saving.

**Engine review is missing or unavailable.**
Director checks the local CLI's help when you open Settings and again before launch. Claude Code must
list `auto` under `--permission-mode` and Codex must offer `--approve-for-me`. Check that the configured
command runs the CLI directly, without a wrapper or custom permission flags. If support disappears,
Director keeps the saved choice and refuses to launch. Update the CLI or choose another mode in Settings.

**A dev card says Needs lead.**
The dev is waiting for an answer or an approval. Click its card to see the prompt. The lead answers technical
questions and brings decisions to you. If a ticket shows **Dev stopped**, ask the lead to check the run.

**Hovering over the lead shows "No usage limit reported yet".**
The Claude lead was started outside Director. Restart it from Director with **Start lead** in the bar or **Restart lead** in the project menu.

**Panes are missing or sized oddly.**
Choose **Reset the layout** in the project menu to recreate missing panes and reset their sizes.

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

Without a global pytest, `uv run --no-project --with pytest --with pytest-xdist --with pyyaml python -m pytest -q
-n auto tests` works too. Offline without pytest-xdist in uv's cache, drop `--with pytest-xdist` and `-n auto`.
GitHub runs the suites in four parts at once (`.github/workflows/tests.yml`). A new test file joins one by itself, and
`tests/test_release.py` checks that each file runs in exactly one: without PyYAML it skips that check.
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
scripts/ui-sandbox page board         # a page of the bar: overview, decisions, board, chat, team, workflows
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

To check a first start, use `scripts/ui-sandbox start --empty --up-to-date`: a folder without Git, and no ticket,
dev, teammate, conversation or connection. The bar then has nothing to say either.

The window must be on screen, so keep your desktop unlocked. Run `scripts/ui-sandbox --help` for every option.

To refresh the images in `docs/screenshots/`, set `export DIRECTOR_UI_SANDBOX=/tmp/acme` before
starting the sandbox with `scripts/ui-sandbox start --demo --up-to-date`. Capture Overview, then
`scripts/ui-sandbox page board`, `decisions`, `chat` and `team`. For the list, choose **List** in the
display menu and press `Space` on T-11. The workflow is
`scripts/ui-sandbox open workflows --n8n ready --flow wNightly --step n5`. Set `"appearance": "light"` in the
sandbox's `home/settings.json` before `scripts/ui-sandbox open settings --section lead`.
Use `scripts/ui-sandbox shot` with a PNG path for each view.
Crop to the page, without Herdr's own tabs, and scale large captures to 1600 px wide (`sips -Z 1600`).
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
