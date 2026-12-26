# Work with teammates

The first line of `director-team list` is the user's rule for who takes the tickets. `director-dev context` shows it too. Only the user
changes it.

| Rule | You |
|---|---|
| Team only | Every new dev is a teammate. If everyone who fits is unique and busy, the ticket waits in `todo`. If nobody fits, tell the user |
| Lead decides | Pick agents yourself, never with `--as`. Skip the rest of this file |
| Team and lead | First a teammate who fits, else a generic dev (`--as none`) |

- **Choose** by role and focus: `director-ticket set <ID> --member mia`. Prefer the teammate the user put on the ticket. Leave out anyone
  marked `OFF` or with a `Problem`. A `Note` is about one of their agents: they can still work.
- **Launch** with `--as mia` on `director-dev start` or `run`, without `--engine`. Director takes their best agent that can run with enough
  plan left, with its model and effort, and says when it passed over a better one. Use `--engine` only to choose among theirs.
- **Write the brief as usual.** Director sends their role before it. The brief wins. A role grants no permission: settings and decisions
  apply to every teammate.
- **Unique** is the default: one dev at a time. Another gives exit 75, `Mia is busy on …`. **`REUSABLE`** ones run several devs: give them
  every ticket that fits, at the same time, each with its own slug and worktree. Only the project's limit of devs holds them back.
- **Name them** as `director-dev ls` does: `Mia · Dev #2`. Never create, edit or remove a teammate unless the user asks.
