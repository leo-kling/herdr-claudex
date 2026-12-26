# Settings: change how Director works

Something does not work the way you want, and you look for the switch. Open **Settings** with the sliders at the end of the bar, or press `G` then `S`.

![The Settings page: the sections on the left, one section on the right](screenshots/settings.png)

Each change is saved at once. There is no button to press. If a change cannot be saved, the page says so and offers **Retry**.

## Find the right section

| You want to | Go to | Guide |
| --- | --- | --- |
| Change the lead's agent, model or permissions | **Tech lead** | [Agents](choosing-agents.md) |
| Let the lead decide more, or less | **Autonomy** | [Decisions](decisions.md#choose-what-the-lead-decides-alone) |
| Let the lead push, or stop it | **Autonomy** | [Integration](integration.md) |
| Stop the lead from starting a turn by itself | **Automation** | [Below](#automation) |
| Be told when GitHub CI fails | **Automation** | [Tickets](tickets.md#follow-github-ci) |
| Limit how many devs run at once | **Dev team** | [Agents](choosing-agents.md#usage-limits) |
| Choose which agents can be devs, or add one | **Agents** | [Agents](choosing-agents.md#add-another-agent) |
| Connect a database or another tool | **Connections** | [Connections](connections.md) |
| Change the accent color | **Appearance** | [Below](#appearance) |
| See every shortcut | **Keyboard** | [Below](#keyboard) |
| Read what changed, or report a problem | **Changelog** | [Below](#changelog) |

**General**, **Tech lead**, **Autonomy**, **Automation**, **Dev team** and **Agents** apply to the project you are in. **Appearance**, **Connections**, **Keyboard** and **Changelog** are the same everywhere.

The lead is the agent you talk to. The devs are the agents it gives work to.

## What you start with

| Setting | Default |
| --- | --- |
| The lead's agent | Claude Code |
| The devs' agent | Codex first. The lead's agent is allowed too |
| Permissions, for both | **Auto-approve** |
| **Integration** | **Ask**: the lead asks before it pushes |
| **The lead decides** | **Cautious**: it asks you |
| **Wake on events** | On |
| **Follow GitHub CI** | Off |
| **Max concurrent devs** | Empty: no limit |
| **Spread load across providers** | On |
| **Auto issue** | Off |

## The sections with no guide of their own

### General

- **Project tag** marks the project as **Work** or **Personal**. You see it in the project menu. It changes nothing else.
- **Auto issue** reports Director's own errors. When it is on, it posts **public** issues to Director's repository, from your GitHub account. It includes versions, your system, the agent, the command, the type of error and, in some cases, a filtered description from the lead. Leave it off if your project's details must stay private. [Safety](safety.md#auto-issue) says exactly what is sent.

### Automation

**Wake on events** tells the lead when a dev finishes or a ticket changes, so the work goes on without a message from you. Each wake uses your plan. If you turn it off, the lead waits for you to write.

### Appearance

The accent color, and the Director icon in the tabs. The icon changes Herdr's own layout, so it asks you to confirm. You can turn it off again there.

### Keyboard

The list of shortcuts. These five are enough to start:

| Keys | What they do |
| --- | --- |
| ⌘K | Search pages, tickets, settings and actions |
| `C` | New ticket |
| `G` then a letter | Go to a page: `O` Overview, `D` Decisions, `B` Board, `C` Chat, `T` Team, `W` Workflows, `S` Settings |
| ⌘Enter | Send, create or save |
| Esc | Close or go back |

Outside macOS, use Ctrl in place of ⌘. While you type in a terminal, such as the lead's, every key goes to that terminal. Click outside it first. The shortcuts cannot be changed.

### Changelog

What changed in each version, with links to GitHub and **Report a problem**. To install a new version, see [Updating](updating.md).

## What the lead remembers

The lead can lose its conversation, or you can swap Claude Code and Codex. So it keeps what matters in files, in the `.director/` folder of your project:

| File | What it holds |
| --- | --- |
| `lead-state.md` | Where the work stands: running tickets, what waits, next steps |
| `memory.md` | Facts and preferences about the project, one per line |
| `learned.md` | Lessons from tickets that went wrong or changed hands |
| `tickets.json` | Tickets and decisions |

Each new lead reads the first three before it starts. They must stay short: when `learned.md` is long, `director-ticket learned` shows only the rule of its oldest lessons. The file keeps everything, and `director-ticket learned --all` prints it. It also reads the instructions you wrote for the other agents, such as `CLAUDE.md` or `AGENTS.md`.

To add a preference, tell the lead, or run this in your project:

```bash
director-dev memory add "Write commit messages in English"
director-dev memory show
director-dev memory rm "Write commit messages in English"
```

`director-dev state --show` prints where the work stands. Do not put secrets in these files. The lead keeps `.director/` out of your commits.
To choose which instruction files are read, see [Shared lead context](../CONTRACT.md#shared-lead-context).

## What the page does not offer

A few rare choices live in a file you write yourself: `~/.config/herdr-app/data/director/config.json`. You do not need it to use Director. [CONTRACT.md](../CONTRACT.md) says what it can hold, such as another command to start an agent.

## If something goes wrong

- **A change has no effect.** Changes for the lead need **Restart lead**, in the project menu. Changes for devs apply to the next one.
- **The settings of another project appear.** Most sections belong to one project. Its name is next to the title of the page.

Next: [Integration](integration.md), for how finished work reaches your branch and GitHub.
