![Director: an open coral D with a forward arrow on graphite](assets/brand/Director-banner.png)

# You direct. Your AI team delivers.

**Director** adds a team of agents to [Herdr](https://herdr.dev), a native app for running coding agents. You talk to one agent, the **lead**.
It splits your request into tickets, hands each one to another agent, a **dev**, and reviews what comes back.

[Quick start](#quick-start) · [Guides](docs/README.md) · [Watch the video](https://youtu.be/hQsPNk3Fm7k) · [Update](#update) · [MIT license](LICENSE)

![The Director tab on a demo project: the lead's terminal on the left, four devs grouped by state in the middle, and the changed files on the right](docs/screenshots/overview.png)

*A demo project. The lead is on the left, its devs are in the middle, and the files they change are on the right.*

## Who it is for

You already use Claude Code or Codex, and you want more than one thing done at a time.

With several terminals, you split the work, keep the copies apart, answer every question and merge.
Here the lead does that, and brings you the choices that are yours.

## What you get

- **One conversation.** You talk to the lead only. It answers the devs' technical questions itself.
- **Work in parallel.** Each dev works in its own copy of your project, on its own Git branch.
- **A review before each merge.** The lead reads the changes and runs the checks again itself.
- **Your decisions, in one place.** When a choice is yours, the lead puts it in [Decisions](docs/decisions.md) with the options, what each one costs and what it recommends.
- **A board of tickets.** Follow, reorder, pause or stop any piece of work on the [Board](docs/tickets.md).
- **You set the limits.** Choose [what the lead decides alone](docs/decisions.md) and [when it may push](docs/integration.md).
- **Work while you are out.** [I'm away](docs/away.md) lets the lead go on with the tickets you pick, until the time you set.
- **Work that comes back.** [Workflows](docs/workflows.md) run a job every night or on each new issue, in your own n8n.

Devs can run on Claude Code, Codex, Antigravity and [other agents](docs/choosing-agents.md). The lead runs on Claude Code or Codex.

## How it works

```mermaid
flowchart TD
  You(["You"]) -->|a request| Lead["Lead"]
  Lead -->|tickets| Devs["Devs, each in its own copy"]
  Devs -->|changes| Review["Review and checks"]
  Review -->|not right yet| Devs
  Review -->|good| Merge["Merge on your computer,<br/>then you say when to push"]
  Lead <-->|decisions| You
```

By default the lead merges reviewed work on your computer without asking, and asks before it pushes.
[How it works](docs/how-it-works.md) follows one request from start to end.

## Quick start

You need:

- [Herdr](https://herdr.dev) on macOS or Linux, with its `herdr-app` and `hc` commands. Herdr also runs on Windows, but Director does not. WSL may work: nobody has tested it.
- Git 2.31 or later, Bash, and Python 3.9 or later.
- [Claude Code](https://claude.com/claude-code) or the [Codex CLI](https://github.com/openai/codex), installed and signed in. One is enough.

> [!IMPORTANT]
> **By default, agents run commands without asking and without a sandbox.** Use Director on projects you trust,
> or choose **Ask first** in Settings for the lead and the devs, then **restart the lead**, before your first request.
> Until it restarts, the lead still runs without asking. [How to do it](docs/getting-started.md#to-be-asked-first).

**1. Install.**

```bash
git clone https://github.com/leo-kling/herdr-director.git
cd herdr-director
./install.sh
```

Keep this folder: updates go through it.

**2. Open it.** In Herdr, open a space on your project's folder. Then choose **New tab → Director**.

**3. Check the agents.** Claude Code leads. Devs run on Codex or Claude Code, whichever has more of your plan left.
If you have only one of them, change one setting first: see [Getting started](docs/getting-started.md#3-choose-your-agents).

**4. Ask for something small,** in the terminal on the left:

> Have a dev add a short overview to README.md. Check it against the code, and don't merge it until I've read it.

**Dev #1** appears in the middle column. Click it to watch it work.

[Getting started](docs/getting-started.md) says what you should see after each step, and what to do when you see something else.

## What it costs

Director is free and [open source](LICENSE). Your agents use the plans you already have.

The lead and each dev are separate sessions, so several devs reach your plan's limits sooner than one agent would.
If you pay by use, with an API key for example, each session adds to your bill.

There is no limit on the number of devs until you [set one](docs/settings.md).
The last line of the **Inspector**, on the right, shows how much of each plan is used.

## Safety and control

- **Devs work in their own copies,** on their own branches. Your files change when the lead merges.
- **Nothing is pushed without your yes,** unless you turn on **Auto push**.
- **The lead asks first** before it adds a dependency, deletes files, changes CI, uses a secret, spends money or publishes. You can allow each of these.
- **All of this is instructions to the agents, not a wall.** An agent that runs without a sandbox can reach whatever you can reach.
- **No Director account or server.** Tickets, conversations and settings stay on your computer. Your agents still talk to their own providers.

[Safety](docs/safety.md) covers permissions, what Director reads and every network call it makes.

## Where to go next

| You want to | Read |
| --- | --- |
| Install and finish a first ticket | [Getting started](docs/getting-started.md) |
| Understand what the lead and the devs do | [How it works](docs/how-it-works.md) |
| Find your way on the screen | [Overview](docs/overview.md) |
| Follow and steer the work | [Tickets](docs/tickets.md) |
| Decide who does what | [Team](docs/team.md) and [Agents](docs/choosing-agents.md) |
| Choose when work is pushed | [Integration](docs/integration.md) |

[All the guides](docs/README.md)

## Update

When **Update to v…** appears in the bar, click it, read what changed, then click **Update**.
Your agents keep running. [Updating](docs/updating.md) covers updates by hand and going back.

If you installed it when it had another name, before Director, follow [the upgrade guide](docs/UPGRADING.md) **before you pull**.

## Uninstall

In each open project, click its name in the bar and choose **Exit Director**. This stops its lead and devs.
If you used Workflows or Connections, [remove them now](docs/updating.md#uninstall): the uninstall leaves them.
Then, in the folder you cloned:

```bash
./install.sh --uninstall
```

Your settings and tickets stay. [What is removed and what stays](docs/updating.md#uninstall).

## Troubleshooting

[Troubleshooting](docs/troubleshooting.md) lists the messages you can meet and what to do about each one.
If yours is not there, [open an issue](https://github.com/leo-kling/herdr-director/issues/new).

## Develop

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to run Director from your clone, test it and send a change.

## License

[MIT](LICENSE)
