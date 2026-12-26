# Contributing

How to run Director from your clone, test it, look at it without touching your own Herdr window, and send a change.

- [Run it from your clone](#run-it-from-your-clone)
- [Test](#test)
- [UI sandbox](#ui-sandbox)
- [Pictures](#pictures)
- [Documentation](#documentation)
- [Send a change](#send-a-change)
- [Versioning](#versioning)

## Where things are

| Folder | What it holds |
| --- | --- |
| `mods/director/` | The mod: the screens (`*.js`), the commands (`bin/`) and the lead's playbook (`lead/`) |
| `skill/` | The two skills for Claude Code |
| `migration/` | The upgrade from the project's earlier name |
| `hooks/` | Two optional Git hooks |
| `scripts/` | The release scripts and the UI sandbox |
| `tests/` | Python and Node.js tests |

[CONTRACT.md](CONTRACT.md) describes the commands and file formats. [RECIPE.md](RECIPE.md) describes the screens, and
[docs/DESIGN.md](docs/DESIGN.md) the design rules and the components. Read the part you are about to change.

## Run it from your clone

```bash
./install.sh --link
```

Herdr then runs Director from your clone. Run the command again after an edit to reload the tab. To go back to a normal copy, run `./install.sh`.

`--link` also adds a Git `commit-msg` hook to the clone: see [Documentation](#documentation). It skips it if you set `core.hooksPath`.

## Test

You need Node.js and [uv](https://docs.astral.sh/uv/), or Node.js and Python with `pytest` and `pytest-xdist`. The suites do not depend on each other, so run them at the same time.

```bash
./install.sh --check
uv run --no-project --with pytest --with pytest-xdist --with pyyaml python -m pytest -q -n auto tests
node --test tests/*.mjs
```

With pytest already installed, use `python3 -m pytest -q -n auto tests`. Without network, leave out what uv does not have yet, and `-n auto` with
`pytest-xdist`. Some tests install earlier versions from the Git history, so a shallow clone is not enough.

GitHub runs the suites in four parts at once ([tests.yml](.github/workflows/tests.yml)). A new test file joins one by itself. `tests/test_release.py` checks
that each file runs in exactly one part. Without PyYAML, it skips that check.

## UI sandbox

The sandbox is a second Herdr window with a sample project. Use it to look at Director without touching your own window, accounts or settings.

```bash
scripts/ui-sandbox start
scripts/ui-sandbox page board      # overview, decisions, board, chat, team or workflows
scripts/ui-sandbox open settings   # a view that needs a click
scripts/ui-sandbox size narrow     # or: wide, demo
scripts/ui-sandbox shot board.png
scripts/ui-sandbox stop            # close the window and delete the sandbox
```

It installs your clone into a private folder, `/tmp/director-ui-sandbox`, and makes an `acme-shop` project with tickets in every status, conversations, teammates and
devs. The agents are stand-ins: they call no model and cost nothing.

- `start --empty --up-to-date` shows a first start: a folder without Git and no ticket.
- To use another folder, set `DIRECTOR_UI_SANDBOX` to a path that does not exist yet, and keep it set until `stop`.
- Run one sandbox at a time, with the desktop unlocked: the window must be on screen.
- `scripts/ui-sandbox --help` lists every view and option.

## Pictures

The guides use the pictures in `docs/screenshots/`. To take them again:

1. Start with a neutral folder name, because it shows in the pictures:

   ```bash
   export DIRECTOR_UI_SANDBOX=/tmp/acme
   scripts/ui-sandbox start --demo --up-to-date
   ```

2. Take Overview first, while the lead's terminal is short. If the bar says **Lead hasn't read the playbook**, clear it as the lead would:

   ```bash
   (eval "$(scripts/ui-sandbox env)"; HC_TERMINAL_ID=t2 python3 mods/director/bin/director-dev lead-sync --ack)
   ```

   `t2` is the lead in a new sandbox. `scripts/ui-sandbox hc ls` shows it.
3. Open each page with `scripts/ui-sandbox page …`, then run `scripts/ui-sandbox shot FILE.png`. Some pictures need more:
   - `list.png`: on the Board, choose **List** in the display menu and press Space on T-11.
   - `workflows.png`: `scripts/ui-sandbox open workflows --n8n ready --flow wNightly --step n5`.
   - `away.png`: `scripts/ui-sandbox open away`.
   - `autonomy.png`: `scripts/ui-sandbox open settings --section autonomy`.
   - `settings.png`: set `"appearance": "light"` in the sandbox's `home/settings.json`, then `scripts/ui-sandbox open settings --section lead`.
4. Crop to Director's own page, without Herdr's tabs, and make it 1600 pixels wide at most: `sips -Z 1600 FILE.png`.
5. Look at every picture before you commit it. It must show no real name, account or path.

`preview.png` shows the full window for Herdr's gallery. The gallery leaves out a `RECIPE.md` above 64 KB, so keep ours under 60,000 bytes: a test checks it.

## Documentation

When you change what people see or type, change the guide that describes it in the same commit. [docs/README.md](docs/README.md) lists the guides.
[docs/BRAND.md](docs/BRAND.md) has the words, colors and artwork to use.

The `commit-msg` hook reminds you. If a commit changes `mods/director/`, `install.sh`, `hooks/`, `migration/` or `skill/`, it must also change `README.md`,
`CONTRIBUTING.md` or `docs/`. If there is nothing to document, say why in the last lines of the message:

```text
Docs: internal change, nothing visible
```

Merges and release commits are exempt.

## Send a change

1. For anything large, [open an issue](https://github.com/leo-kling/herdr-director/issues/new) first, to agree on what it should do.
2. Work on a branch, with a test for each fault you fix.
3. Run the tests above and `scripts/check-release`. It checks that the files of a release are all there.
4. Open a pull request. Say what changes for the user and how you checked it.

This repository is public. Keep real names, emails, companies and paths out of code, tests, pictures and messages. Examples use `acme-shop` and `you@example.com`.

## Versioning

Each push to `main` makes a release. The [Release workflow](.github/workflows/release.yml) runs the tests, adds one to the last number of `VERSION`, writes
[CHANGELOG.md](CHANGELOG.md) from the commit subjects and adds the tag `vX.Y.Z`. So a commit subject is a line that users read: write it for them.

- After a push to `main`, wait for the workflow, then run `git pull` to get the release commit.
- For a larger step, write the new number in `VERSION` yourself, such as `0.2.0`. The workflow keeps it.
