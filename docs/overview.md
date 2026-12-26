# Overview: see where the work stands

You come back to your desk and want to know three things: what is happening, whether anything waits for you, and what to say next. Overview is the page for that.

The **lead** is the agent you talk to. The **devs** are the agents it gives the work to, each in its own copy of the project (a Git worktree).

![The Overview page: the lead's terminal on the left, the dev team in the middle, the Inspector on the right](screenshots/overview.png)

## Read the page in ten seconds

1. **Look at the bar**, at the top. An orange number next to **Decisions** means a question waits for you. Open it first: work may be held until you answer. See [Decisions](decisions.md).
2. **Look at Tech lead**, on the left. Its header says **Working**, **Idle** or **Needs you**.
3. **Look at Dev team**, in the middle. **Needs attention** comes first, then who is working and how far they are.
4. **Talk to the lead.** Type in its terminal, as you would with any coding agent. Say what you want, not who should do it.

You do not need to talk to the devs. The lead tells them what to do, answers them and checks their work.

## The lead

The header shows its agent, model and effort. A small gauge shows how full its context is, which is the amount of conversation it can keep in mind. It turns amber from 85%. A red shield means the lead acts without asking permission for each command. See [Agents](choosing-agents.md).

Two views share the same space:

- **Terminal** is the lead's real session.
- **Brief** is the short version: what needs you, the latest exchange, results, who is working and what waits. You can write to the lead from there. Press Enter or **Send**.

The **⋯** menu has **Lead settings** and **Restart lead**. The restart waits until the lead is idle.

## The dev team

Each row is one dev: the title of its ticket, its progress, and who it is (a [teammate](team.md), or **Dev #3**). The groups are **Needs attention**, **Working**, **In review**, **Waiting to start** and **Idle**.

- Click a row to see that dev's terminal. **All devs** brings the list back.
- Point at a row for its notes and its ticket. **More** has its terminal and its files.
- **Needs lead** means the dev asked the lead something. You have nothing to do.

To tell a dev something, prefer [a note](tickets.md#leave-a-note-to-a-dev) to typing in its terminal. A note does not interrupt it.

Herdr's own sidebar also has one line for each dev. It says **Working** or **Idle**, never that something is wrong. The Dev team does.

## The Inspector

The Inspector, on the right, has three tabs.

- **Files** shows what changed. The menu at the top picks whose files you see: yours or a dev's. **Changed** lists the changed files only, **All** lists every file. Click a file to read or edit it. In the editor, ⌘S saves, ⌘F finds and ⌘G goes to a line. **+** creates a file.
- **Tickets** is a short list of the open tickets.
- **Notes** holds the notes for the dev whose files you are looking at.

The last line is your **plan usage**: the highest limit of each agent. Click it to see every limit and a verdict, from **Plenty left** to **Nearly out**.

The cross hides the Inspector. To bring it back, click **Show the Inspector**, the panel icon on the right of the Dev team header.

## The bar

The project's name, at the far left, opens a menu with the search, Settings, the changelog, updates, **Restart lead**, **Reset the layout** and **Exit Director**. Then come the pages: Overview, Decisions, Board, Chat, Team and Workflows.

**In a narrow window, the last pages are under More.** The shield then has no word beside it: click it to see the level.

On the right:

| On screen | What it does |
| --- | --- |
| A short message | Something to know, such as an update. Click it for the details and what to do |
| Shield | [Autonomy](decisions.md#choose-what-the-lead-decides-alone): what the lead decides, and whether it may push |
| Moon | [I'm away](away.md): let chosen tickets go on without you |
| **+** | A new ticket |
| Sliders | [Settings](settings.md) |

⌘K (Ctrl K outside macOS) searches pages, tickets, settings and actions, such as **Show the brief** or **Show the lead's terminal**. **?** lists every shortcut. While you type in a terminal, every key goes to that terminal: click outside it first.

## Two projects at once

Open each project in its own Herdr space, with its own Director tab. Each one has its own lead, devs, tickets and team. The limit on devs is also set for each project, but your plan is shared: two projects use it faster.

The devs' news reaches a lead even when its tab is hidden. What you change on a ticket reaches it only while its tab is on screen.

## If something goes wrong

- **The lead says "Not running".** Press **Start lead** in the bar.
- **The columns are too narrow to read.** Widen the window. At around 700 pixels the three columns do not fit well. Hiding the Inspector helps.
- **A column is missing.** After a restart, wait about ten seconds: the columns can move. Then open the project menu and choose **Reset the layout**.
- **The page shows another project.** The lead started work in another repository, and the page followed it. The name in the bar tells you where you are.
- **The plan usage says "not reported yet".** It appears after the first session of an agent.

For anything else, see [Troubleshooting](troubleshooting.md).

Next: [Tickets](tickets.md), where every piece of work is written down.
