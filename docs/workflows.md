# Workflows: work that runs by itself

Every night you want the tests to run and, if they fail, a dev to look for the cause before you wake up. A workflow does that. It is a chain of steps with a start: a time, a button or a message from another tool.

Workflows run in [n8n](https://n8n.io), a separate tool for automation. Director shows them, runs them, and adds steps that ask your lead (the agent you talk to), a dev (an agent that does a ticket) or you.

## What you need

One of these two:

- **Docker, on this computer.** Director then installs its own n8n for you. The first start downloads about 310 MB.
- **An n8n you already have.** Give its address and an API key in **Settings → Connections**. To start runs from Director, it also needs an MCP access token, which you create in n8n.

If your n8n runs on another machine, its workflows cannot ask your team. The steps for the lead, a dev or you work only with an n8n on this computer.

n8n is free for your own use and for the internal use of your company. Its license has limits beyond that. Director does not include any part of it.

## What never happens without you

- **Installing n8n.** Only when you press **Start n8n**, or ask the lead to do it.
- **Turning a workflow on.** An example, or a workflow the lead writes, is added turned off. The lead turns it on only if you asked for that.
- **Running commands in your project.** Off for each project until you press **Allow commands**.
- **Deleting n8n's data.**

The lead is told to follow these rules. They are instructions, not a lock.

Director's own steps never merge or push the work of a dev. A command that you put in a workflow can. Otherwise, the work stays on its own branch, with a ticket **In review**. The lead then checks it and treats it like any other ticket: with the default settings, it merges good work on your computer and asks before it pushes. See [Integration](integration.md).

Two warnings:

- **There is no test mode.** Running a workflow does its steps for real. If a step sends a message, the message is sent.
- Once you allow commands, any workflow linked to the project can run them, with your rights on this computer.

## Your first workflow, from start to end

This one runs your tests every night at 02:00, and asks a dev to fix them when they fail.

1. Start Docker, then open **Workflows** in the bar and press **Start n8n**. In a narrow window, the page is under **More**. Wait until the page offers **From an example**.
2. Choose **From an example**, then **Nightly tests, fixed by a dev**, then **Use this**. It is added turned off.
3. The workflow opens. Click the step **Run the tests** and replace `npm test` with the command of your project. Save with ⌘S.
4. A line says that this workflow runs commands in your project folder. Press **Allow commands** if you agree.
5. Press **Run** to try it now. Each step shows its state as the run goes on. If the tests pass, it ends there.
6. If they fail, a ticket appears on the [Board](tickets.md) and a dev starts. The run shows that it waits for a dev. You can close the page.
7. When the dev is done, its ticket is **In review**, and the lead checks the work.
8. If you like the result, turn on the switch at the top right. It then says **On**, and the workflow runs by itself.

An open workflow looks like this one, which is a little different from yours. The steps go from left to right. The settings of the step you click are on the right.

![A workflow open in Director: its steps, linked from left to right, and the settings of one step](screenshots/workflows.png)

It runs only while your computer is awake, with Docker and n8n started. After you restart the computer, open Director once: until then, a workflow cannot run commands or ask your team. A dev started at night uses your plan like any other.

## The ready-made examples

| Example | Starts | Before you turn it on |
| --- | --- | --- |
| Nightly tests, fixed by a dev | Every day at 02:00 | Set your test command and allow commands |
| Weekly dependency check | Mondays at 09:00 | Nothing |
| New GitHub issues, triaged with you | Every 30 minutes | Set your repository. A private one needs a GitHub credential in n8n |
| Weekly database report | Mondays at 08:00 | Add a Postgres credential in n8n |
| A ticket from any tool | When another tool sends a request | Nothing. The ticket waits in **Backlog** |

The database example uses a credential stored in n8n. It does not use the Postgres connection of Director's Settings.

## Make your own

- **Ask for it.** Finish the sentence **Create a workflow that** and press **Ask the lead**. It becomes a ticket, and the workflow comes back turned off for you to read.
- **Upload** an n8n workflow file, or drop it on the page.
- **Draw it in n8n.** **Open in n8n** opens its full editor in your browser.

## When a run waits

A run can wait for someone without using anything meanwhile:

- **Waiting for your answer.** The question is on the [Decisions](decisions.md) page.
- **Waiting for the lead** or **Waiting for a dev.** The run names the ticket. A dev has up to 7 days.

**Runs** shows what happened before. On a failed run, press **See the error**, then **Retry**. **Cancel** ends a run. If a dev is already at work, it is left as it is, and the lead takes care of it.

## What has been tried

We ran n8n 3.7.6 in Docker Desktop on macOS. The five examples ran there with a stand-in in place of the agents. Other workflows ran with real Claude Code agents: a dev, a check, the lead, then an answer from a person.

Not tried for real: Docker on Linux, n8n Cloud, and an n8n on another machine.

## If something goes wrong

- **"n8n is stopped".** No workflow runs until it starts again. Start it from the page.
- **Docker is not found.** Install it with **Get Docker**, start it, then press **Check again**.
- **You want to remove it.** Ask the lead, or use a terminal: `director-workflow stop` stops n8n. `director-workflow remove` removes it and keeps your workflows. Adding `--data-too` deletes them for good.

Next: [Connections](connections.md), to let your agents use a database or another tool.
