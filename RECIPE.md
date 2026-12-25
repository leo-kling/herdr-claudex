# Director

A Herdr tab where one coding agent leads and others work for it. The lead (Claude Code or Codex) runs in the left
half and is the only one you talk to: it splits your request, hands each task to a dev (Claude Code, Codex,
Antigravity or another agent Herdr knows, each in its own Git worktree), answers their questions, reviews and
asks before merging by default. The right half lists the project's devs live, with their state and usage, and shows a dev's
own terminal when you click it. A side panel on the far right shows what changed in each worktree, the project's tickets and each
account's plan usage. A thin
bar on top shows the project, notices and controls.

![The Director tab on a demo project: the lead's conversation on the left, the Dev Team header and four dev cards in the middle, the side panel with changed files and Plan usage on the right, the bar on top](preview.png)

## Director design system

**You direct. Your AI team delivers.** Keep the lead terminal available from the first prompt.
Use the open D at 16 px or larger with a quarter of its width clear on each side.
Use `directorMark(t)` for the in-app mark. It draws the original coral SVG by default and the mono
mask with the current action color for custom accents. Keep the graphite icon in New tab.
Use the wordmark on dark backgrounds at 136 px or wider. The banner, icon, wordmark and presentation-only motion SVG live in
`assets/brand/`. Reserve the line pattern for the banner and decision card. Keep reading surfaces plain.

### Rules

1. The accent (`action`, `primary`) means the user's direction: a decision that waits for them, the single primary button
   of a view and the focus ring. **Selection is neutral.** A link is `text`, underlined on hover.
2. A color is a state. Neutral text is `text`, `secondary` or `muted`. In a list, never color an account, a model, a
   branch or an engine.
3. No outline on something that is not a control. No outlined pill in a row.
4. One change of surface or one line between two zones, never both.
5. Color never carries a meaning alone: a shape, an icon or a word says it too.
6. Weight 400 is for reading, 500 for titles, names and buttons, 600 for page and section titles only.
7. No emoji and no text glyph as an icon. Use `statusIcon`, `priorityIcon` or `uiIcon`.

### Choosing colors

`mods/director/director.js` exports the two palettes, `palette(appearance, reducedMotion, accent)`,
`agentIdentity`, `type`, `lineHeight`, `size`, `buttonSize`, `spacing`, `radius`, `motionMs` and `easing`. In a view, call
`directorTheme(cx, reducedMotion)` from `theme.js` on every render and pass the result down as
`t`. Most surfaces already receive it. Use the named roles below. The adapter follows
`cx.theme().appearance` live and falls back to the terminal background on hosts without this field.
Herdr draws native terminal contents and system controls. Director owns its panels and syntax colors.
GPUI fixes syntax at editor creation, so a change of appearance rebuilds the code control from
the current buffer and selection. Its native undo history and scroll position may reset.

The table describes the default orange. A custom swatch changes `action`, `primary`, `ink`, `mark` and `primaryHover`,
nothing else. `accent.js` adjusts its brightness to keep the action readable on every surface and distinct from the
status colors. Herdr persists the swatch and repaints all views when it changes.

| Surface or line | Dark | Light | Use |
| --- | --- | --- | --- |
| backdrop | #0D0E10 | #F3F3F1 | Sidebar, column, page behind a dialog |
| panel | #131416 | #FFFFFF | Page, headers, pane headers |
| tile | #1A1B1E | #FAFAF9 | Quiet fill: input, code, group header |
| raised | #1C1D20 | #FFFFFF | Card, menu, dialog, toast |
| hover | #1E2023 | #EFEFED | Hovered row or ghost button |
| selected | #27292D | #E5E5E2 | Active item, checked row, open trigger |
| divider | #202226 | #E8E8E5 | Line inside a surface, card border |
| stroke | #2C2E33 | #D9D9D5 | Border of a menu, a dialog or a secondary button |
| control | #6E727A | #7F8186 | Border of an input, empty checkbox, off switch, empty status ring |

`divider` and `stroke` are decoration. Never let them alone mark a control: that is what `control` is for (3:1 on
every surface). `primary` is a fill under `ink`. In light it is too pale for text or a thin icon: use `action`.

Contrast uses WCAG relative luminance. The minimum is the lowest across backdrop, panel, tile, raised, hover and selected.

| Ink | Dark | Light | Lowest contrast, dark · light | Use |
| --- | --- | --- | --- | --- |
| text | #F2F2F0 | #1A1B1D | 13.00 · 13.65 | Reading, titles |
| secondary | #B5B7BC | #44464B | 7.26 · 7.48 | Context, interface icons |
| muted | #9497A0 | #595C62 | 4.99 · 5.31 | Metadata, hints, idle |
| action | #FF7952 | #A53414 | 5.63 · 5.36 | Waiting decision, focus ring |
| working | #66DBB0 | #076448 | 8.55 · 5.69 | Success, done |
| doing | #89B5FF | #2359A1 | 7.02 · 5.52 | Work in progress |
| attention | #F4C36D | #795000 | 8.93 · 5.62 | Waiting, needs lead, near a limit |
| review | #C5A3FF | #6937A4 | 6.98 · 6.20 | Review |
| danger | #FF8791 | #AD203B | 6.33 · 5.46 | Failure, interruption, destructive action |
| primary / ink | #FF7952 / #0E1013 | same | 7.36 | Primary button and its text |
| primaryHover / ink | #FF997A / #0E1013 | same | 9.15 | Hovered primary button |

Say who or what is blocking work. Keep failures distinct from usage warnings and idle or disconnected sessions.
Keep permission settings separate from integration and push approval. The older names (`chrome`, `popover`, `border`,
`input`, `dim`, `accent`, `ansi1…6`, `ansi9`) are aliases of these roles. Do not use them in new code.

### Type and geometry

Use Helvetica Neue, Helvetica, Arial, then system sans for UI. Use Menlo, Consolas, then system
monospace for code, paths, branches and commands only. IDs, counts, times and percentages use the UI font in right-aligned
boxes of a fixed width. GPUI accepts one family per `font_family`, so `t.type.ui` and `t.type.data` select an installed
font once, with Herdr's fonts as fallback. Honor the editor font size.

| `type` | Size / line | Weight | Use |
| --- | --- | --- | --- |
| title | 20 / 28 | 600 | Ticket title, question |
| section | 15 / 22 | 600 | Section of a page or of Settings |
| body | 14 / 22 | 400 | Description, question context, comment |
| control | 13 / 18 | 400 or 500 | Rows, buttons, inputs, menus, sidebar |
| small | 12 / 16 | 400 | Metadata, IDs, counts, hints |
| micro | 11 / 14 | 400 | Key caps and tab badges only |
| code | 13 | 400 | Code in the editor. 12 in metadata |

`spacing` is 2, 4, 6, 8, 12, 16, 24, 32. `radius` is 4 for a mark, 6 for a control or a row, 8 for a card or a menu,
10 for a panel, 12 for a dialog. `size` holds the fixed heights and widths: `size.row` 36, `size.compactRow` 32,
`size.group` 32, `size.menuItem`, `size.property` and `size.input` 28, `size.viewHeader` 44, `size.filterBar` 36,
`size.paneHeader` 36, `size.sidebar` 208, `size.rail` 48, `size.pageMax` 1200, `size.readMax` 720, `size.properties` 264,
`size.peek` 440. A button is 28 px tall (`buttonSize`), a small one 24. Every pointer target is at least 24 × 24.
Only a menu, a dialog, a toast and a dragged card have a shadow: `shadow_lg()` with a 1 px `stroke`.
Keep the installed version in muted 11 px type beside the update action at every width.
Truncate it if needed and keep the full installation details in its tooltip.

Today Tech lead, Dev team and Inspector share `paneBanner`, a block of 52 px (`paneHeader`) with a 24 px title row, a 20 px
metrics row and one bottom rule. Start its title with `paneIcon(t, name)` at 18 px: `lead`, `team` or `inspector`.
Keep the rule in both Brief and Terminal. In Brief, both native terminal titles use the same lift
from minimum height. Resize the existing split in two steps to keep the lead attached.

### Components

Import everything from `./components.js`. The code is in `icons.js`, `controls.js`, `menu.js`, `rows.js` and `keys.js`, and
`scripts/ui-sandbox open gallery` shows each one in each state. A component takes `(t, view, id, …)`: `t` from `directorTheme(cx)`,
the view that owns its focus and hover, and an ID unique in that view. Callbacks of a control take `(event, cx)`, those of a choice
`(value, cx)`.

A view that uses them does four things. Focus handles, fields, lists and the router are made in `init` or in an event, because
Herdr refuses to make them during a render. `syncControls` gives a handle to each control just drawn. `releaseControls` frees all.

```js
init(cx) {
  initControls(this, cx, [], true);
  this.title = createInput(this, "title", { placeholder: "Title", onSubmit: (words, cx) => this.save(words, cx) });
  this.list = createList(this, "tickets");
  this.keys = keyRouter(this, cx, { list: () => this.list, page: { c: cx => this.create(cx), s: cx => openMenu(this, "status", cx, { back: this.keys.handle }) },
    global: { "mod-k": cx => openCommands(this, cx, { back: this.keys.handle }), "g b": cx => this.go("board", cx) } });
}
render(cx) {
  const t = directorTheme(cx);
  const page = this.keys.root(v_flex().id("page").relative().size_full())
    .child(rowList(t, this, "tickets", { … })).child(toastLayer(t, this)).child(this.keys.hint(t)).child(commandMenu(t, this, { commands }));
  syncControls(this, cx);
  return page;
}
close() { releaseControls(this); }
```

| To show | Use | Example |
| --- | --- | --- |
| A status | `statusIcon`, `statusName` | `statusIcon(t, "doing", { pct: 60 })` |
| A priority | `priorityIcon`, `priorityName` | `priorityIcon(t, "high")` |
| A measured share | `gaugeIcon` | `gaugeIcon(t, 34)` beside `34%` |
| Any other icon | `uiIcon` | `uiIcon(t, "filter", 14, t.muted)` |
| Text of the scale | `text` | `text(t, "Saved", "small", t.muted)` |
| Children on one line | `line` | `line(6).child(icon).child(words)` |
| A button | `button`, `smallButton` | `button(t, this, "save", "Save", click, "primary", icon, { loading })` |
| An icon button | `iconButton` | `iconButton(t, this, "more", uiIcon(t, "more"), "More", click)` |
| 2 or 3 choices | `segmented` | `segmented(t, this, "layout", { label: "Layout", value, options: [{ value, label, icon }], onChange })` |
| More choices | `select` | `select(t, this, "model", { label: "Model", value, items, onPick })` |
| On or off | `toggle`, `checkbox` | `toggle(t, "wake", "Wake on events", on, change)`, `checkbox(t, this, "all", { label, checked, onChange })` |
| A field | `createInput`, `input`, `textarea` | `input(t, this, "title", { label: "Title", icon: "search", error })` |
| A line of settings | `settingGroup`, `settingRow` | `settingGroup(t, "Lead", [settingRow(t, { label, hint, control, saved, error, narrow })])` |
| A menu | `menu` | `menu(t, this, "status", { label: "Status", items, onPick, trigger: toggle => button(t, this, "status", "Status", toggle) })` |
| A small panel | `popover` | `popover(t, this, "display", { label, trigger, content: close => … })` |
| A property | `propertyRow` | `propertyRow(t, this, "priority", { label: "Priority", icon, value, empty: "Set priority", items, onPick })` |
| Every command | `commandMenu`, `openCommands` | `commandMenu(t, this, { commands: () => [{ id, label, section, keys, run }] })` |
| A long list | `createList`, `rowList` | `rowList(t, this, "tickets", { items, checks: true, onOpen, row: ticket => [cell(48).child(…), rowTitle(t, ticket.title)] })` |
| A few rows | `row`, `cell`, `rowTitle`, `rowText` | `row(t, this, "dev-1", { onOpen, label: "Mia" }).child(rowTitle(t, "Mia"))` |
| A group title | `groupHeader` | `groupHeader(t, this, "doing", { icon, label: "Doing", count: 4, open, onToggle, onAdd })` |
| A board card | `card` | `card(t, this, "T-6", { active, checked, onOpen, label })` |
| A label | `labelChip`, `labelDot` | `labelChip(t, { name: "backend", color: "#5B8DEF" })` |
| A shortcut | `keycap`, `keyText` | `keycap(t, "mod-k")` |
| Nothing yet | `emptyState` | `emptyState(t, { icon: "board", title, text, action, keys: "c" })` |
| What just happened | `showToast`, `toastLayer` | `showToast(this, cx, { text: "T-6 moved", action: { label: "Undo", run } })` |

- **Buttons.** One `primary` a view, else `secondary` (default) or `ghost`. `danger` is outlined, and `danger-solid` is for the step that
  confirms. No click means disabled: say why in `tip`.
- **Menus.** The `trigger` has the ID of the menu. Without a `trigger`, the menu opens where it is drawn, from `openMenu`. An item is
  `{ id, label, icon, hint, checked, keys, danger, disabled, tip, keywords, run, items }` or `"-"` for a line, and `items` opens a second level.
  More than seven items get a search field, `multi` keeps the menu open, and `loading`, `error` with `onRetry` and `empty` have their own look.
  One menu is open at a time, over one popover at most. The keyboard goes back to the trigger, or to `back`.
  For names offered while the user types, open it with `beside: true` and `search: false`: the field keeps the keyboard and gives `menuKey` its arrows.
- **Lists.** `items` is flat: rows `{ id, … }`, and group headers `{ group, label, icon, count, open }`, with the rows of open groups only.
  Only the rows on screen are drawn, and Herdr refuses a handler or a focus handle inside them: `row()` returns plain cells, and the
  list reports `onOpen`, `onPeek`, `onMenu`, `onToggle` and `onAdd`. Draw menus for the row under the cursor with `menus: [menu(…)]`.
  `onOpen(id, cx, click)` also says how far the click was from each edge (`click.right`, null from the keyboard): a row can draw
  `switchMark(t, on)` or an icon at its end and act on it. Give the same action a key and a place in the menu of the row.
  `list.targets()` gives what a letter acts on: the checked rows, else the one under the cursor. `fit: true` is for a short list in a page that scrolls.
  With a part beside the list that shows one row, pass `selected`, and `onMove` to follow the cursor.
  A board feeds the same list with `list.set([[ids of a column], …])` and sets `list.on = { open, peek, move }` itself.
- **Keys.** A key goes to an open menu, the focused control, the list, the page, then `global`. A chord is `c`, `shift-f`, `mod-k`
  (Cmd on macOS, Ctrl elsewhere), `escape`, `?` or `g b`. Letters do nothing while typing. A dialog in the page passes `dialog: () => map or null`
  and mutes the rest. Call `this.keys.focus()` from an event or a timer when the page appears. `quiet: true` is for a bar beside a terminal.
  `part: () => object` names the object that draws the page when it holds its own menus, fields and toast.
- **Beside a terminal.** Pass `quiet: true` to `button`, `iconButton`, `menu` and `popover` in a pane of the Director tab. A click on the button leaves the
  keyboard where it was. A menu takes it while it is open, then gives it back to the pane that had it. `segmented` and `row` are always quiet.
- **Fields.** A field drawn by hand goes in `typing(view, element)`, or its letters run the shortcuts of the page.

**A page of the Board tab** (`shell.js`, `commands.js`). The shell draws the sidebar, the keyboard, the command menu and the project menu.
A page is a line in `appPages` (`commands.js`), its name in `boardPages` (`director.js`) and its content in `renderBoard()` (`main.js`).
A page that is not in `boardPages` is listed nowhere.

```js
return pageFrame(t, this, {                       // also draws the toast of this
  header: viewHeader(t, this, { title: "Team", count: 4, back: null, left: [], right: [iconButton(…)] }),
  filters: null,                                  // a 36 px line, only when there is something in it
  body: this.list(t), side: this.editor(t),       // side: a panel at the right
});
```

`viewHeader` is 44 px and starts with the pages menu when the window has no room for the sidebar: it finds it through `this.owner`, the Herdr
view. The tab has one router, `owner.keys`. The object of a page answers it with optional methods: `pageKeys()` a map of chords, `pageList()`
the list on screen, `pageDialog()` the keys of an open dialog or null, and `pageCommands()` its commands, such as **This ticket**.
`mod-k`, `?`, `C` and `G` then a letter belong to the shell. Every other action goes in `commands.js` once: menus, shortcuts and tooltips read it there.

The builders below came first. They still work and take the new colors: prefer the table for a new screen.
`card(t, selected)`, `emptyState(t, title, hint, action)` and `toast(t, message, failed)` keep their older form.

```js
const save = button(t, this, "ticket-save", "Save", (_event, cx) => this.submit(cx), "primary");
const heading = panelHeader(t, "Ticket", { subtitle: "Changes awaiting review", actions: [save] });
return card(t).child(heading).child(data(t, ticket.id)).child(statusPill(t, "review"));
```

- `navTab(t, view, id, label, active, click, count)` underlines the active destination. Its optional final argument accepts `{ icon, compact, waiting }` for icon-only tabs and highlighted counts.
  `directorIcon(t, name, color, size)` is `uiIcon` with an older order of arguments.
- Use `pressable(t, view, element, id, click, name, rounding)` to make any other element with an ID a button:
  a card, a row or a chip. It adds the click, tab stop, focus ring, Enter, Space and the spoken `name`. A
  click on it never takes the keyboard from a terminal: the focus handle is on a child without a size.
  Never put `track_focus` on the element itself, and never call `on_click` alone: a test fails when a
  Director view draws a control without a focus handle.
- Use `popoverTrigger(t, view, id, tip, toggle, icon, text)` inside a controlled Popover.
  The host handles pointer presses and dismissal. The trigger handles Enter and Space.
- Use `chip(t, text, selected)` for choices, `badge(t, text, color)` for metadata,
  `countPill(t, n)` for counts, `data(t, value, size)` for metrics, and `sectionLabel(t, text)`
  for short headings. A chip is passive until `pressable` makes it a choice.
- Use `card(t, selected)` for a group and `panelHeader(t, title, { icon, subtitle, actions })`
  for its heading. Set `compact: true` for a single row in a terminal header.
  Use `emptyState(t, title, hint, action)` to offer a next step and
  `toast(t, message, failed)` for transient feedback. The caller owns placement and dismissal.
- `agentTile(t, devNumber, size, { engine, caption, history, member })` pairs the number with the engine mark.
  With a teammate in `member`, it shows their picture and **Mia · Dev 02** instead.
- `avatar(t, { id, name, avatar }, size)` draws a teammate's picture, a shipped character or their initials.
  `image()` cannot crop, so the Team page cuts a photo to a square in `data/director/team-drafts/` before saving it.
- Use `engineIcon(t, engine, size, tint)` in compact rows, with `t.secondary` as the tint in a list or a header. Claude Code uses the coral asterisk, Codex the
  blue slashes, Antigravity the amber sparkle and other or unknown engines the purple grid. An added agent takes
  Herdr's own icon when it has one, else a gray grid.
  Resolve the engine from session status, then the terminal label. Never infer it from the dev
  number or a role default. Resolve the live number before the saved ticket number.
- `statusPill(t, state, label)` accepts working, doing, waiting, blocked (Needs lead), review,
  error, decision, idle, done, success, queued, starting, stopped, external, quota and disconnected.
  Unknown states use a neutral style. Get the matching color from `statusPillColor(t, state)`.
  Use `progressBar(t, percent, color)`
  for measured 0–100 progress and pair it with the numeric value. Use `activitySignal(t, state)`
  for live work only. Its ring turns natively while working and stands still otherwise.

### Interaction and verification

`focusRing(t, element)` gives immediate keyboard feedback. `hover(t, element, view, id)`
cross-fades a background layer over 80 ms. Add the layer before the content. Retain the
terminal's shortcuts. Use `transition(t, element, property, timing)` with `view` (120 ms)
for a change of view, `drawer` (160 ms) for opening, `move` (180 ms) after saving a move and
`confirm` (240 ms) for confirmation. Keyboard actions, focus and selection are instant, and a page change does not animate. Preserve the previous context on Escape and keep scroll
position on a move. The design curve is cubic-bezier(0.2, 0.8, 0.2, 1). GPUI supports named
easings on opacity, width, height, left and top. Use ease-out for transitions and ease-in-out
for loops. Native spring is available for those same properties.

Set `"reduced_motion": true` in Herdr's `data/director/config.json` and reload Director for
immediate end states and static signals. This GPUI version exposes no motion preference.
Always keep labels and contrast. Test both appearances with `scripts/ui-sandbox open gallery`
after starting the sandbox, then toggle **Motion on** to preview reduced motion.
Run `node --test tests/director.test.mjs tests/ui.test.mjs` to check contrast, symbols, typography, native policies, menus, lists and keys.

## What you see

The tab has four regions; every pane is a copy of the `director` mod except the two terminals.

1. **Bar** (full width, top, Herdr's minimum height + 110px). The first row shows the Director mark,
   installed version and project. The mark's tooltip includes the version, commit, date and install mode.
   An asterisk marks local changes at installation. **Overview** selects the terminal tab, **Board** opens
   the project Board, **Decisions** shows the questions and the lead's choices, **Chat** what the agents say to each other, **Team** the named
   teammates and **Workflows** what runs by itself. The current destination is underlined. Board and Decisions show **!** when the tickets cannot be read.
   Board counts open tickets. Decisions has no count: with open questions it takes the accent color, a soft
   accent background and a dot, and its tooltip and accessibility label say **2 decisions need you**. Otherwise it
   stays plain, even with unreviewed lead choices.
   A quiet **Check for updates** (**↻** in a bar under 1200px) runs a fresh check
   (`director-update check --max-age 0`) and shows **Checking…**, then **✓ Up to date** or **Check failed** (reason
   on hover) for 5 s. When a release is known, from that click or the hourly check, it becomes **Update to vX** in
   the accent color. Hover for release notes. Settings → Changelog shows the same button.
   **Lead outdated** appears when the lead's playbook is older or unknown. **Lead hasn't read the playbook**
   appears if the first turn ends or runs for two minutes without acknowledgement. Either badge triggers
   one reminder when idle. Hover for details and the last reminder.
   Click for **Tell it to re-read** (again when idle) or **Restart lead**. The badge
   disappears once the lead acknowledges the current playbook.
   **Side panel** is filled while open. **Settings** opens the project dialog. The **⋯** menu keeps
   **Settings**, **⇄ Swap** (hover to see the roles), **Layout** and **Exit**.
   The second row shows the lead's branch when available for this project. **Integration** shows the project's current level
   with a dropdown arrow. The menu marks the current level
   with a check, explains each choice on hover and saves a selection immediately without restarting the lead.
   Beside it, **Decisions** shows the current preset or **N/14** for a custom mix. Hover for the
   checked keys. The menu uses up to 288 px and wraps the presets, labels, tooltips and footer.
   Mark the matching preset with a check. **Cautious** clears all switches, **Product** enables only
   **Product choices** and **Free** enables every switch, including sensitive actions.
   Group switches under **The lead decides alone** (including **Files, CI, migrations and dependencies**)
   and **Sensitive**. Hover over each row for its meaning. Use `ansi3` for **Free**, **Sensitive**
   and the bar button when any sensitive choice is on. Read both menus from the current project only.
   With no saved choices, show **Ask** and **Cautious**.
   Save immediately to `projects[<root>].lead.decisions` in `state.json` without restarting the lead.
   Choices stay within your request and the lead records each on the Board or in a `Flagged:` ticket comment.
   Enabling categories or raising Integration in the bar or Settings sends one reminder to the
   idle lead to revisit open choices with `decide take`. Rapid clicks count as one change.
   Skip the reminder if only user questions, quoted limits, deferred or external waits remain.
   Next come **I'm away**, playbook reminders and notices with the full text on hover. A bare shell offers
   **Start lead** or **Start anyway**. The live dev count opens Settings. **New ticket** opens the Board's
   form and preserves an existing draft. Narrow panes collapse controls to icons with tooltips.
   During setup the bar shows a loader with
   `brand/Director.svg` 40px, "Setting up Director…" 15px, a dim 12px phase and a 240×5px progress bar in the Director
   accent. Below 140px high it switches to a row with a 16px icon, "Director" 13px, the same phase and a
   120×5px progress bar. The phase reads "Starting…", "Creating panes…", "Sizing panes…" or "Balancing columns…".
   While the window is hidden it reads "Waiting for this window to be on screen to set up Director…".
2. **Tech lead** (left half). The header pane named `Tech lead` sits above the native terminal.
   **Terminal** is the default. The segmented **Brief | Terminal** control remembers the view per project.
   Brief expands this header above the still-attached terminal. Returning restores the terminal and its focus.
   The header uses up to 52px for two lines when space permits.
   - Brief shows recent plain-text exchanges, the latest report’s check totals, Board decisions,
     CI, integration evidence, waits, live dev states and the handoff. Each update names its source.
     Closed tickets contribute their results only while among the ten most recently updated.
     **Make decision** opens the Board’s answer form. Empty projects offer **Open terminal**.
     If the Board is editing another ticket, it keeps that edit, asks you to finish it first and drops the request.
     If the tickets cannot be read, the Board says so and opens the latest request at the next good read. Leaving the
     Board or changing project cancels it.
     Keep the last sync and **Message your lead…** below the scrolling updates. In a short Brief
     with decisions, let them scroll with the cards so the questions remain reachable. Enter and **↑**
     submit one message. **Queued** waits for an idle lead and **Sent** confirms delivery.
   - The first line shows the lead icon, **Tech lead**, engine, session status, account pill from 700px
     wide, repository and branch with a worktree tag when applicable, and the Settings gear.
     Hover over the heading for the account and over the repository for its path. Below 450px the engine, the
     repository and the branch show only in the heading's tooltip.
   - The second line shows one model and effort tag (e.g. `Opus 5.5 · high`), the
     access pill (`Bypass permissions`, `Full access`… with an `ansi1` border when nothing is asked), a 46×6px
     context meter (`ansi2` up to 60%, `ansi3` to 85%, `ansi1` above) with its percent (hover for the tokens, and for
     the limit Claude Code measures against when it is not the full window), the session cost
     (`$1.60`, Claude only), up to two usage bars for reported windows with 38×7px tracks showing what is
     left, then the token total (Codex) or a `skill: <name>` pill (Claude). Narrow banners prioritize usage
     and show percentages used instead of bars. A tag that does not fit is left out, never cut: first the skill,
     then the effort (still in the model's tooltip), then the access. Limits stay dim below 70% usage and turn
     amber at 70% and red at 90%.
3. **Dev team** (right half, balanced with the lead in terminal columns). The `Dev team` header
   shows the live count and engine filters. Click an engine to see its live devs and click it again
   to clear the filter. There is one badge per agent allowed for new devs
   (Settings → Dev team), the default first with a ring, then Settings order. A badge counts the devs running
   on it (`Codex 2`); an agent that is not installed is dimmed; a dev still running on an agent removed
   from the list keeps its badge. The count highlights waiting devs first, then working devs. Hover for
   both counts. From 320px wide, account pills appear beside the badges if they all fit. Plan usage appears
   only in the badge tooltips. Hovering a badge shows its stats, from data already polled (no process
   per hover): name and default or allowed status, the devs running on it (`Running now: 2 devs (Dev #3,
   Dev #5)`), the account (`default account` when none is set), model and effort defaults, the mode, then
   **Plan usage** with one text bar per window (`5h ▓▓▓░░░░░░░ 31% used · resets 15:40`, then `Day …` and
   `Week ▓▓▓▓▓▓░░░░ 58% used · 31% of the week gone · resets Dec 22 09:00`) and a verdict from the worst window,
   named when several are shown (`Week: …`), by share used and pace (projected use at the reset = used ÷ share of
   the window gone, floored at 5%): **Nearly out** from 90% used, **Burning fast: out around 14:20 at this pace**
   when projected at 100% or more, **Getting high** from 75% used or 85% projected, **Plenty left** under 50% used
   and 60% projected, else **On track**.
   Without figures it says why: `No usage report yet`, `… for this account: it shows after its first
   session`, `Basic agent: no usage data`, or multiple account devs. On two
   lines the badges sit on the second line. Multiple accounts add a red `⚠ MULTI` badge and a `multi user`
   pill after the count and hide account usage.
   - **List** — Live devs appear newest first. Each card pairs the dev symbol and number with its engine.
     A terminal number takes precedence over a saved ticket number. The status shows a turning ring
     only during work. **Needs lead** marks a blocked session and **Waiting external** a dependency.
     The ticket ID and title, worktree slug, reported progress and session figures follow.
     Hover over the identity for the account. Basic agents show their reported or configured mode.
     Select a branch in Files to highlight its card. Click a live card to watch its terminal unless it
     already has its own pane. **+ Note** opens the inbox without switching terminals.
     Below the live cards, a review keeps its branch link while a worktree has `director/<slug>` checked out.
     The saved number appears as **Last Dev 01**, for example. Click to open Files on that branch.
     Queued requests, starting devs and stopped assignments stay separate from the live count.
     An empty list invites the user to enter a first goal in the lead terminal.
   - **one dev** — The card has a **← Devs** button. The bottom pane shows the dev's live terminal under
     `Director · Dev #N · <task>` or `Director · <task>` when unnumbered. With the list shown, that pane
     shrinks to its minimum, 12px above the window's bottom edge, and holds a blank, silent shell.
4. **Side panel** (optional, far right, full height under the bar, minimum + 320px, pane `Inspector`). Herdr supplies the pane title. The Inspector fills the
   pane and shares the 52px header height with Tech lead and Dev team. The header shows the selected
   checkout or dev, branch and actions. **Files** and **Tickets** follow, with an open ticket count.
   **Plan usage** stays at the bottom while the list above it scrolls.
   - **Files** shows one chip per worktree (main branch first, then each linked branch without its
     `director/` prefix). Each dev has an engine mark and a 6px state dot, mint while working. Hover over
     the chip for the checkout path, branch and each dev's number, slug, task and open tickets. Hover over
     a dot for one dev's details. Up to three rows of chips show, then they scroll. Below the chips are `Since <branch>` / `Uncommitted` for a dev worktree,
     `Changed` / `All` and **+** (New file), a total line
     (`12 files · +340 −25`), and the files: name, folder dim, `+n` in `ansi2`, `−n` in `ansi1`, and a status
     letter (M `ansi3`, A `ansi2`, D `ansi1`, R `ansi6`, U conflict in `ansi9`). Outside Git, a plain tree of the folder.
   - **Tickets** shows the open count, **+ New** and **Show done** above a compact list. Each ticket
     shows its `NOW` badge when applicable, ID, title, status pill, owner dot and progress
     or estimate when available. Lead activity and warnings wrap under the title.
     `NOW` comes first, then `blocked`, `review`, `doing`, `todo` and `backlog`,
     newest first in each group. Hover over the title for details, time and comment count.
   - **Plan usage** card, at the bottom (top border, 156px of rows at most, then they scroll). One row per account
     with usage data, from the main copy's poll (the accounts the Dev Team header reads, every 16 s and as soon as
     the account changes or a limit resets, then the lead's own when it is another one), generic over engines: the engine icon and name, the account label dim
     (`default` when unknown) and the short verdict on the right (dim while ok, `ansi3` for **Getting high** or
     **Burning fast**, `ansi1` for **Nearly out**); below, its first two windows (`5h`, `Day`, then `wk`), the
     second giving way to a later one with a worse verdict, each with a
     5px bar and the percentage, in the engine's tint, or `ansi3` or `ansi1` when that window's verdict says so, pace included.
     When two limits of an account share a window (Antigravity's model groups), each also names its group.
     Hover over a bar for its window, share used and reset time, over a row for the engine,
     who uses the account (Lead, Devs or both), the account and every window. Before the first poll it reads
     "Waiting for the first usage report…"; with no data, "No usage reported yet: it shows after each agent's
     first session". Click its **Plan usage** header to hide or show the rows; the choice
     is remembered per project. The card steps aside while a ticket is edited in the panel.

The separate **Director Board** tab shows **Director Board**, the open count, a **Board | List** switch,
**Filters · N**, **Show done** and **+ New ticket**. Each project remembers its last view.
Without room for the wake status on that line, the open count takes its color and tooltip, so **New ticket** does not
wrap alone.
The **Default | Auto** switch, captioned **Board layout**, shows in the Board view and starts on **Auto**.
**Auto** shares the space left by the drawer evenly between the visible columns, with no minimum
and no horizontal scroll (card titles use up to two lines, the rest wraps, each column keeps its own
vertical scroll), and lets the list use the full width. **Default** uses the fixed sizes below.
The narrow stacked layout does not change.

- **Board** (default) places 300 px status columns side by side from the left. Scroll horizontally
  when the columns do not fit. Below 700 px of available space, cards stack under collapsible status
  headings. Each card starts with the ID and title. Its footer shows the owner, estimate, nonzero
  time spent, comment count and progress when available. Whole hours read `1h`, `2h`, and so on.
  Drag a card by any part except its controls: past 5 px it lifts, follows the pointer and leaves a dashed
  place behind. The column under the pointer lights up as a whole, because only the status changes and never the
  order. Near an edge the column, or the board in **Default** width, scrolls one card or one column at a time.
  A Board that cannot be edited says why beside the pointer. **Esc**, a release outside the columns, another
  window, a resize or a view change puts the card back. Stacked cards and List rows do not drag: use
  **⋯ → Move to…** on a card, which also reaches hidden columns, or the status in the editor.
- **List** groups compact rows under collapsible status headings with counts, in the same order as
  the columns. The list starts at the left and uses up to 1060 px. Rows show the ID, title, owner,
  estimate, time spent, progress, comment count and pending dependencies. Below 700 px the details
  wrap under the title.
- **Decisions** opens from the navigation tab, or from the icon beside **Show done** in the side panel's Tickets view,
  which follows the same highlight. It has no **Board | List** switch: the **Board** tab returns to the one used last.
  Its header shows **Decisions**, what waits (**2 questions need you** or **Nothing needs you**), **Show all** and
  **+ Decision**. **Needs you** lists open questions first, including on closed tickets.
  From 1100 px, **Needs you** and **Decided by your lead** sit side by side, up to 1360 px together and centered.
  Below that, or with only one of them, the page is one centered column of up to 820 px.
  A card starts with its linked tickets (ID, title and status) and a quiet decision ID. Text wraps inside each card,
  including linked tickets, costs and long paths. Show categories, the required integration level and
  any quoted user limit below the question. **Make decision** opens the options with their trade-offs.
  The answer and **+ Decision** dialogs grow with their content up to 820 px wide and the available
  pane height. Reduce padding in small panes. Keep the title, close button and actions outside the
  scrolling body. When those controls would leave too little reading space, scroll the entire form.
  **Send decision** confirms the selection and optional note, or a **Text only** answer.
  **Open ticket** opens the first linked ticket in the drawer.
  Under **Decided by your lead**, each compact row shows the question, chosen option and reason.
  **Details** adds the linked tickets, categories and read-only options with costs.
  **OK** acknowledges in one click. With several, **OK to all** acknowledges them one by one and names any that
  changed meanwhile. **Revert** offers **Confirm revert** and **Cancel**.
  Confirmation creates a linked Dev ticket in `todo` and notifies the lead. **Show all** includes
  acknowledged choices that can still be reverted and reverted choices with their follow-up IDs. Deferred,
  answered and dropped questions appear under **Postponed or closed**.
- **Chat** (`chat.js`) opens from its navigation tab: a 340 px list on the left, the conversation on the right with its people in the
  header. Under 900 px it shows one part at a time, with an arrow to go back. Text is at most 720 px wide.
  - The list has **Waiting for you** (paused, or someone asks you), **New**, **Open** and **Closed**, which starts folded. It is a `rowList` with rows of 56 px. The open
    conversation keeps its place although it is read by now. A color always comes with a word: **Paused**, **Asks you**, **3 new**.
  - Messages of one person within 5 minutes share one name and time. The user's own sit on the right on a filled surface. A line marks
    each day and the first new message. Code between fences keeps its lines, scrolls sideways and has **Copy**.
  - Beside the list, the conversation follows the arrows. On a narrow page they only move, and Enter opens. `Esc` leaves the form or the
    conversation, and `mod Enter` sends, starts or closes. Coral is for **Send** and the focus only: the other buttons are quiet.
  - **Invite** and the names after an `@` are menus. The second one opens `beside` the composer, which keeps the keyboard.
  - The page has its own focus and router. It writes `directorTyped` on the Board's view while a field or a menu has the keyboard, so that
    the keys of the application stay out of what is typed.
  - Text from agents is drawn as text. Only fences, `` `code` `` and known mentions change its look. No link, no Markdown, and no
    control or direction character.
  - Under the messages: the composer, or the same place asks for a summary or says who closed it. A paused
    conversation shows why and **Let them go on**, which sends a message that wakes the devs who were stopped.
  - While the page shows, it compares the text of `index.json` every 2 s and runs `director-chat` only after a change, for the list and
    the messages it does not have. Hidden, it does nothing. New messages follow a reader who is at the end. Else the page stays
    where it is and shows **3 new messages ↓**.
- **Team** opens from its navigation tab, with the same margins and header as Decisions, up to 1360 px wide.
  Without a teammate it offers three ready teams and **Start from scratch**. With one, **Who takes the tickets** comes
  first (**Team only**, **Team and lead**, **Lead decides**), then the lead's card, then the teammates in as many
  280 px columns as fit. **Team only** warns when no teammate can take a ticket.
  A card shows the picture, name, role, what to give them, their agents and what they are doing now, with a **Reusable**
  badge when they take several tickets at once. With several live devs, each has its own line (**Dev 02 · Working on T-12**). **⋯** edits, pauses,
  moves, duplicates or removes. A problem with their agents names it and offers **Open Settings**.
  Editing opens a drawer of up to 480 px on the right, or the whole page below 760 px. **Runs on** lists up to six agents,
  best first, with arrows to reorder and one model and effort open at a time. **Tickets at once** is **Unique** or **Reusable**. A change made elsewhere meanwhile
  is named and needs a second **Save**. **Esc** works as in the ticket editor.
- **Workflows** opens from its navigation tab and reads everything through `director-workflow`.
  Without n8n it offers **Start n8n on this computer** and **Use an n8n I already have**, then shows the setup step by step.
  The list has one line per workflow: the state of its last run, its name, its trigger in words, when it last ran, its switch and **▷** to run it.
  **↑ ↓** move, **Enter** opens, **⌘Enter** runs, **O** turns it on or off, **N** opens it in n8n, and a right click shows the same as a menu.
  New ones come from **Upload** (**U**, or drop the file), **From an example** (**E**) or **Ask the lead** (**A**), which opens a ticket for the lead.
  **Options** shows the workflows of other projects and lets workflows run commands in this one.
  A workflow opens as a drawing on n8n's own grid. Drag a step to move it, or drag from an output to a step to connect them.
  Drag the background or scroll to pan, and pinch or ⌘ scroll to zoom. A click opens the step's panel, 320 px on the right (the whole page below 760 px): its last output or error,
  name, settings and links. The name of an output stands beside its port and the line starts after it. Changes stay on the page, with undo and redo, until one **Save**.
  When n8n has a newer version, nothing is sent: **Changed in n8n** offers **Reload**, which keeps the edits on top and names
  what both sides changed.
  The keyboard does the same: arrows pick a step, **⇧** or **⌥** with arrows move it, **Enter** opens it, **C** connects, **D** turns it off,
  **Delete** removes it, **+ − 0 1** zoom, **⌘Z**, **⇧⌘Z**, **⌘S**, **⌘Enter** runs and **H** shows the past runs.
  One button is coral at a time: the next thing to do. A selected step has a neutral border, and its icon says who does it.
  A run lights up each step with its state and duration. The strip above the drawing says who has the next move and leads to the
  ticket or the question. **Runs** lists the past ones.
  Workflows that run commands ask for **Allow commands** once per project.

A lead comment starting with `Flagged:` adds a **Flagged** pill in `ansi3` on both Board cards and
List rows. Hover to read the flags. During **I'm away**, new flags on selected tickets appear under
**Flagged for review** in the return summary.

Empty sections start collapsed. **Filters · N** expands the status, owner, **Only NOW**, **Hide paused**
and **Hide waiting** choices. The count tracks changes from the default filters. Filtering hides empty
groups. Both modes share filters and the editor drawer. Switching modes keeps any open draft.

Both ticket views use attention for `blocked`, review for `review` and doing for `doing`.
The assignee remains the owner. Board, List, side rows and the editor's **Assign to** row show
who is working alongside the owner. Hover for the owner, current activity, last dev, slug and task.

- A working dev has a numbered tile and a pulsing dot. Director checks the local terminal's project and full slug,
  plus the launch instance when known. The live number takes precedence over the saved number.
  Until a live terminal reports its state, the dot is dim, the card has no engine tint and the
  state reads **unknown**. A closed ticket or a ticket without a matching live dev shows its saved
  number in dim text as **Last Dev #N**. Hover for `last: Dev #N · <slug>`. A later launch can reuse the number.
- Otherwise, **Lead · preparing**, **reviewing**, **integrating** or **fixing** appears in the lead
  color for 30 minutes. Then it dims and gains a question mark. Hover to see how many minutes
  ago the lead set the activity.
- **Dev working on a Lead ticket** or **Dev working on a You ticket** flags a different owner.
  **still working** warns when the dev is active despite a pause, block, dependency or decision wait.

Hover over a **CI** badge to see the short commit SHA and how long ago Director checked it.
Before the first check the tooltip gives the target and its registration age. In review it also
explains whether the ticket awaits checks, failure verification, a manual check or final confirmation.

A canceled dependency appears in red with
instructions on hover. **Show done** includes done and canceled tickets with struck-through titles.
Board filters also let you select these two statuses separately. The side panel and Director Board remember their
settings independently for each project.

**Settings** opens a dialog covering 90% of the window width up to 1100px and 86% of its height. The
header shows the installed version and highlights the active tab in the accent color. **Changelog** lists
releases newest first. Expand **Older releases** for versions before the installed one.

**Project tag** is saved with the project. Its Work or Personal badge follows the project name in
Overview and Board. Compact bars show the initial and the narrowest move the label into the title tooltip.
**Accent color** applies immediately across projects. Invalid hex keeps the last valid swatch.

**Auto issue** sits above both panels and defaults off for each project. Hover for the project
scope, public destination, posting identity and report contents. **Save** applies the checkbox
to this project and its worktrees. Turning it off clears only this project's pending reports.
A paused status keeps its checkmark and explains the remedy. Temporary network failures retry
automatically. Opening Settings for an enabled project refreshes shared GitHub access in the background.

At 1040px wide or more, **Tech lead** and **Dev team** sit side by side. In narrower dialogs Dev team comes first.
The lead can use Claude Code or Codex (not Antigravity). Opening Settings refreshes `agents.json` from Herdr's local
`knownAgents()`. Both roles offer **Auto-approve** and **Ask first**. Hover for the engine's own terms.

In **Tech lead**, **Integration** sits below Account. Its levels, in order of autonomy, all merge reviewed
work locally when checks pass. **Local** reports what remains unpushed and never prompts for a push. An
explicit push request still applies. **Ask** (default) asks before pushing. **Auto push** (waiting color)
also pushes the branch after merging. Hover for each description. Show the selected description
below the choices. The hint and **I'm away** point to **Decisions** for delegated actions.
Below the levels, the **Branches** and **Open PR/MR** checkboxes deliver reviewed work on feature branches
instead of merging it. **Open PR/MR** is disabled until **Branches** is ticked. The bar's Integration menu
has the same two checkboxes, and its button adds **+ Branches** or **+ PR**.
**Save** records `merge`, `ask` or `push` in `state.json` under `projects[<root>].lead.integration`.
See [settings compatibility](CONTRACT.md#lead-decisions-per-project) for old values. The lead reads the choice before
each integration without restarting. **⇄ Swap** keeps it with the lead.

In **Dev team**, click an agent's name for its project settings. The list scrolls independently on the left
and moves above the detail below 680px. Expand **Not installed** to see unavailable agents. Each row has
an icon and an **Allowed** checkbox. **Use by default** also allows the agent. The **Default** pill marks
the current choice. Choose another default before disallowing it. The first save records the explicit list
of allowed agents and copies the original default's settings to its entry in `dev.agents`.

- **Full support** includes Model, Effort/Reasoning, Permissions/Approvals and Account. Model and Account
  use the same dropdown, at most 360px wide. Opening Settings or switching engines or accounts
  refreshes models in the background. The note below Model identifies the catalog or fallback.
  Configured IDs come after Default and before the remaining models. Saved IDs stay selectable.
  Effort follows the selected model, with the engine’s choices as a fallback. The slider starts at
  **Default** and fills through the named level. Click a step, drag, or use the arrow keys, Home and End.
  A single level appears beside **Default**. An empty list reads **Not adjustable**. Model and effort
  show the selected account's defaults, for example
  **Default (Opus 5.5)** and **Default (high)**. They read **Default** while loading or when unknown.
  On the lead’s engine, Account reads **Same as lead · <label>** and is read-only while multiple accounts
  are off. The label, model and effort defaults, Dev Team tooltip and Plan usage follow the lead’s effective
  folder. With multiple accounts on, **Same as lead** and the engine default are separate choices.
  On other engines, a note names a restricted saved account and explains the fallback.
  Expand **Multiple account devs** below Account to read the warning. Tick **I have read and understood**
  before enabling the switch.
- **Antigravity** (`agy`, devs only) is a full agent too. Its Model choices are the labels of `agy models`
  (from **Loading agy models…** to **Models from agy models.**). Matching ID and label variants share
  one entry. The slider shows their levels in `agy --help` order and selects the exact model ID.
  Hovering **Auto-approve** / **Ask first** shows **Skip permissions** / **Agent mode**. Account is
  a read-only line, the signed-in account and **· one account**, plus a **Sign-in** line (e.g. **Signed in with
  Google**) when Director can verify it. No Multiple account devs section. It cannot lead.
- **Basic support** offers Mode and an optional Command. An empty field uses the configured or catalog
  command. The hint shows which flags **Auto-approve** (`yolo`) adds or when to supply your own. **Ask first**
  (`safe`) adds no flags. A basic default disables **⇄ Swap**.
- **Add agent** replaces the form with the list of ACP agents, whose edits wait behind it. Search filters by name,
  description and publisher. What can be added comes first, then **Already built in**, then **Cannot run on this machine**
  with the reason. ↑, ↓ and Enter work from the search field and **Esc** goes back. The next page shows the publisher,
  license, checksum and exact command before **Add**. **Use a custom command…** asks for a name and a command.
  An added agent shows its state above the usual settings (ready, not checked, sign-in needed, update to review, update
  failed, cannot run) with the button that helps. **In every project** holds its version, **Update automatically**, the
  command and **Remove…**, which apply at once, without **Save**.
- **Gemini CLI** is not listed: Antigravity replaces it. A saved Gemini default or allowed entry is ignored (the
  default falls back to `roles.dev`, else Codex) unless `config.json`'s `engines` has a `gemini` entry.

The lead settings, project tag and accent are usable while the agent list loads. If the list fails, only the
**Dev team** panel shows the error, with **Retry**, and Save leaves the dev settings alone. One exception: when the
lead's engine changes and no allowed list is saved yet, Save records the agents devs could already use, so this
permission does not change unseen. If a reload of the saved settings fails while the dialog is open, the form
and its edits stay, the footer shows the reason and Director retries.

The footer explains restart behavior beside **Cancel**, **Save** and **Save and restart lead** (`ansi3`).
While a save runs, **Save** reads **Saving…** and the three buttons are disabled. If only Auto issue fails, the
footer says that the other settings were saved. The next save then compares with those saved values, so going
back to an earlier choice is written too.
The **editor** is a 1100×760 window: the file, a
status bar with `Find  Ctrl+F`, `Line  Ctrl+G`, `Wrap`, the language name, and **Save  Ctrl+S** when edited.

## How it behaves

- **Agent states**, for the lead dot, dev cards and ticket rows: working = a mint dot pulsing opacity 0.4 → 1 every 1.2 s; blocked = an `ansi3` dot
  with **Needs lead** on dev cards; idle and done = dim dot, `idle`. Headers refresh every 4 s from `director-status`.
- **Model and effort** in the lead header and live dev cards preview the role's settings until the terminal
  reports its own values. The tag’s tooltip names the source of each value even when the visible
  tag shrinks to the model alone. The **Start lead** tooltip also previews the selected model. Director looks up
  defaults in the background with `director-status defaults` and reuses them for three minutes per engine and account.
  Settings requests fresh defaults when opened and when the effective engine or account changes.
- **Opening**: palette → **Director**, or New tab → **Director**. One Director tab per space: opening it again
  selects the existing tab. In a remote space it shows "Director needs a local space. Remote spaces are not
  supported." The first open builds the layout (one pane action per 150 ms step) and focuses the lead.
- **The lead pane** runs a shell that stays when the agent quits; the agent starts in the space's folder with
  its role and the full playbook in its system prompt (Claude) or the role and playbook path in its first
  message (Codex) and `mods/director/bin` first on its PATH. Claude reads that prompt from a private file, so
  the playbook is in no command line. If Claude Code cannot use the file, the lead starts with a short prompt that tells it to
  read the playbook.
  **Start lead** types the lead command back into that shell.
- **Dev cards**: click a live one to show its terminal in the bottom-right pane; **← Devs**, picking another, or the
  dev exiting brings the list back. A dev already open in a pane of its own is not clickable.
- **⋯ → ⇄ Swap** changes to `Click again: swap` (`ansi3`) for 4 s. Closing the menu cancels confirmation.
  A second click exchanges the lead and dev roles (engine, account, model, effort, mode) and restarts the lead.
- **⋯ → Exit** opens a confirmation even with no agents running. It lists the lead and live devs
  (number, slug, state) and marks uncommitted and unmerged worktrees under **Worktrees kept**.
  **Cancel** leaves everything running. **Exit Director** (`ansi3`) stops this project's devs and lead,
  ends polling and closes its panes. A warning toast lists failures. After reopening the same space
  and folder, **Start lead** tries the saved session with the same engine and account.
- **Settings**: **Save** keeps the lead running; **Save and restart lead** restarts it once it has been idle for
  1.5 s, resuming its conversation (`claude --resume` / `codex resume`) when the engine and account folder are
  unchanged, else starting a new one. Devs take new settings at their next start.
- **Director icon in tabs** in Settings starts off. Choose **Turn on**, check the active layout’s name and
  **Confirm switch** to use a copy across the window. It keeps your options and clicks and adds the D
  to Director and Board tabs, including overflow, and Director pane strips. **Tabs only** keeps a
  customised pane header. An incompatible tab renderer blocks the switch. This change is independent
  of **Save** and **⋯ → Layout**. Use **Refresh** and confirm to pick up later edits to the original.
  **Turn off** switches back. If the original is gone, **Turn off to main** returns to Herdr’s default.
  Director keeps edited copies and stops automatic replacement.
- **Side panel** toggles the right column (remembered per project). Closing its pane by hand also hides it.
  **⋯ → Layout** recreates missing panes and resets the sizes. A large change in window width or height resets
  the sizes automatically once the window settles. Dragging pane borders leaves your adjustments in place.
- **Board** opens the Kanban in its own Herdr tab in the same space. Click again to select that tab.
  It follows the same project as the side panel, waiting for you to save or cancel any open edit before switching.
  Closing Board leaves the Director icon layout intact.
- **Side panel → Files**: click a worktree chip to show that worktree. Files remembers the selection per folder
  and checks it against the next successful Git worktree listing. Click a file to open it in the editor.
  **All** shows the tree immediately. As Git reports ignored files and folders, their names and folder
  arrows dim. Hover for **Ignored by git**. Everything inside an ignored folder also dims. Tracked files
  keep their usual colors even if they match an ignore rule. The tree refreshes these results per folder.
  Click **+** beside **All** and type a relative path, with or without an extension. In **All** the field
  starts in the selected folder. Otherwise it starts at the worktree root. The tooltip names the worktree,
  and both the tooltip and the field warn when a dev is working there. Enter creates missing folders and
  an empty file, selects it in **All** and opens it in the editor. Esc or leaving the field cancels.
  Absolute paths, `..`, `.git`, empty names and trailing slashes are refused. Creation skips symbolic links
  and never overwrites an existing file. **Already exists** offers **Open** for a regular file.
  Git is polled every 10 s and on folder changes, the ticket files every 2 s. While files keep changing, scans
  leave at least 2 s between them, and one more always follows the last change.
- **Editor**: Ctrl+S saves, Ctrl+F finds (Enter / Shift+Enter, F3 / Shift+F3, `Aa` = match case), Ctrl+G goes
  to `42` or `42:7`, Esc closes the bar. Tab inserts a tab character in Makefiles, Go files and files already
  indented only with tabs, and spaces elsewhere. A file changed on disk reloads silently, or shows **Reload (discard my
  changes)** / **Overwrite with my version** when you have edits. If the file is deleted on disk, a line says so
  and **Save** creates it again. Saving an unmodified file writes nothing.
  Save writes through a symbolic link and keeps the file's mode, extended attributes and CRLF line endings. It
  warns before replacing a read-only file or separating hard links. Text that is not UTF-8 is refused. Files over 1 MB and binary files are refused.
- **Tickets**. Click a row or card to edit it, or **+ New** to create a ticket. In the side panel, the editor
  replaces the list. In Board, it opens in a drawer about 420 px wide to the right of the cards.
  Save or cancel before opening another ticket. **Esc** closes an untouched form or decision dialog at once.
  After a change it shows **Discard changes?** and only a second **Esc** discards. Both forms have a title, detail, estimate in minutes,
  dependencies, a status menu and **Lead / Dev / You** assignment. Each known dependency shows its title
  and status below the field. **+ New** defaults to **Dev** and `backlog` (no lead notification); **▶** on a backlog card moves it to `todo`. Creating a `blocked` or `canceled`
  ticket uses the required detail as its reason. Existing tickets show a counted, scrollable comment
  thread with a **First comment** link when it overflows. **History** loads earlier changes on demand. **Comment** posts just the comment. **Save**
  includes it with the other edits. Moving to `blocked` or `canceled` requires a fresh comment.
  - Select `done` or `canceled` to close, or an open status to reopen. Closing a ticket with a live dev
    requires **Confirm** after **Save** or Enter in the title. **Cancel** at the prompt restores the status.
  - While editing, untouched fields follow changes on disk. A simultaneous edit to the same field
    keeps your draft and shows **Changed by Lead meanwhile: status**, for example. The author reads
    **someone else** if history cannot identify them. Review the warning and click **Save** a second
    time to overwrite. A further change to that field requires confirmation again. If another
    update lands during **Save**, the editor keeps the draft open and refreshes the other fields.
    Review them before saving again.
  - **Pause** rechecks the dev's address and identity after saving before attempting an interrupt.
    **Resume** asks the lead to continue. **Force now** asks the lead to do the ticket first and is
    hidden on `NOW` tickets.
  - Queued actions reach the lead as one terminal line once it has been idle for 1.5 s. **queued**
    marks a request waiting for the lead. On an unpaused Dev ticket in `doing`, **dev starting**
    blinks for up to two minutes after assigning the slug, until the terminal appears. Comments
    leave the deadline unchanged. **dev stopped** appears at expiry or as soon as a previously
    seen terminal disappears, even with a request still queued. Requests imported with the project files are never
    delivered. Only Lead and Dev tickets show `not sent` for these requests.

## Built from

For the guided upgrade and manual recovery steps, see [Update](README.md#update).
Director checks project availability before building the layout, opening Files or delivering events.
Only `Director: ` messages are sent. Preserved historical instructions can contain outdated commands.

### Mod and tools


The mod folder is `mods/director/` and is self-contained for the mod itself: its tools in `mods/director/bin/` are
Python scripts called by absolute path (`python3 <appHome>/mods/director/bin/<tool>`), the lead gets that `bin/`
first on its PATH, and `mods/director/lead/` holds `LEAD.md`, `ISSUES.md`, `claude-lead-prompt.md` and
`codex-lead-prompt.md`. A full install also needs `./install.sh` from the repository (see Watch out).

- **Tab structure**: the mod builds its own tab with `pane.split` / `pane.swap` / `pane.resize` / `pane.rename`
  from the bar pane, and recognises its panes by name (`Tech lead`, `Dev team`, `Inspector`, including legacy titles)
  or, for the two terminals, by a unique marker passed as `bash -c`'s `$0`.
- **Mod copies**, told apart by `props`: `{}` launcher (palette / New tab, opens or selects the real tab then
  closes itself); `{space, folder}` main (the bar, the layout, the 4 s status poll, ticket delivery);
  `{…, part: "head", slot: "lead" | "feed"}` the two headers; `{…, part: "settings"}` the dialog;
  `{…, part: "files"}` the side panel (`files.js`, `tickets.js`, Git parsers in `gitstat.js`);
  `{…, part: "board"}` the Board tab (`tickets.js`), its Decisions page (`decisions.js`), its Chat page (`chat.js`) and its Team page (`team.js`);
  `agents.js` draws the Add agent pages inside Settings;
  `connections.js` draws Settings' Connections page: the list, the forms (built only from `director-connect providers`)
  and the servers found on this computer. It never stores or shows a secret;
  `{…, part: "editor", file, root}` the editor window (`editor.js`). `terms.js` holds each engine's words and the plan usage wording.
- **One file per screen**: `main.js` keeps the start, the project, the panes and layout, the lead's launch, events, and
  reading and saving settings. `shell.js` draws the bar and its menus, `overview.js` the headers and the dev cards,
  `settings.js` Settings and the Changelog, `dialogs.js` the I'm away and Exit dialogs. `common.js` holds what they
  share. For tickets, `tickets.js` draws the Board and List, `ticket-page.js` the open ticket, and `ticket-model.js`
  reads, sorts and saves. A screen's functions take the view first (`renderBar(view, t, cx)`) and never import
  `main.js`. The class keeps a one-line method only when a test or another part calls it. A page of the Board tab needs
  its name in `boardPages` (`director.js`), a line in `appPages` (`commands.js`) and its content in `renderBoard()`
  (`main.js`). A section of Settings goes in `renderSettings()` (`settings.js`).
- **`mod.json`**: `place: "none"`, one palette entry → `tab.new {mod: "director", name: "Director"}`.
- **herdr functions**: `exec`, `hc`, `run`, `panes`, `spaces`, `terminals`, `focused`, `props`, `theme`,
  `readTextFile`, `writeTextFile` (expected-text guarded), `watchFolder`, `shared` / `setShared`,
  `openOverlay` / `closeOverlay`, `nextCommand`, `localStorage`.
- **Commands**: `tab.new`, `tab.select`, `tab.close`, `pane.split`, `pane.swap`, `pane.resize`, `pane.rename`,
  `pane.focus`, `pane.zoom`, `pane.close`, `terminal.show`.
- **Programs it runs**: `python3` (its tools: `director-status` for the headers, `director-accounts` for the
  Account lists, `director-issue` for opt-in public reports, `director-statusline` as Claude Code's
  status line, `director-ticket` for the Tickets view, `director-team` for the Team page, `director-chat` for the Chat page, `director-agents` for the
  agents to add),
  `git` (read-only), `sh`, `grep`, `test`, `mkdir`, `mktemp`, `bash`, `hc send` / `hc keys` / `hc interrupt` /
  `hc get`, and `claude` or `codex` in the lead pane. The lead itself runs `director-dev` (starts devs as
  herdr-core terminals without a pane, labelled `director.role=dev`, `director.task`, `director.engine`,
  `director.lead`, `director.project`), `director-ticket`, `director-restart-lead` and, for GitHub issues,
  `director-github`.
- **Files it reads and writes**: `<appHome>/data/director/` (`config.json`, `state.json`, `install.json`,
  `auto-issue.json`, `issue-queue.json`, `leads.json`, `restart.json`, `restart-<terminal>.json`, `ticket-queue.json`, `agents.json`, `chat/`, `team/`
  with the pictures, `acp/` with the added agents and their downloads), the project's
  `.director/` (`tickets.json`, `learned.md`, `github.json`, `runs/`,
  `worktrees/`), project files through the editor, and `~/.claude*` / `~/.codex*` (session status, usage,
  account email; tokens are never read out), `~/.gemini/antigravity-cli/` (read only: `settings.json`'s model and
  its logs' sign-in line), and caches `agy models` / `agy usage` in `~/.cache/director/`.
- **Art**: `brand/Director.svg` (bar, loader, Settings), `brand/Director-icon.svg` (New tab), `gear.svg` (the spinning skill gear).
- **Keys**: the section `"mod:director": {"ctrl-s": "director.save", "ctrl-f": "director.find", "ctrl-g":
  "director.goto", "f3": "director.find-next", "shift-f3": "director.find-prev"}`.

## Watch out

- **Tell the person before adding it**: it runs programs (`exec`, `hc`: Python tools, Git, the agents, typing
  into terminals), reads and writes files outside its folder (the project, `~/.claude*`, `~/.codex*`,
  `data/director/`; it only reads `~/.gemini/antigravity-cli/`), and starts agents with no approvals and no sandbox
  by default (Settings can switch each role to the engine's default approvals). It checks for updates.
  Antigravity’s `agy models` and `agy usage` contact Google. Opening the list of agents to add reads the public ACP
  registry. Adding one downloads and runs its publisher's code, now and at each update.
  Follow GitHub CI uses `gh` to read checks. When asked to handle GitHub issues, the lead uses
  `gh` to post AI-labelled replies from the user's account. Auto issue uses `gh` to publish public reports from the
  user’s GitHub account only for projects they enable.
- **Copying `mods/director/` is not enough.** The gallery-installing agent must ALSO run `./install.sh` from a
  clone of the repository: it installs the `director` and `director-issues` skills under `~/.claude/skills/`,
  the **New tab > Director** entry in `programs.json`, the `mod:director` keys in `keys.json`, and optional copies
  of the tools in `~/.local/bin` (`--no-bin` skips them). Auto-update Git hooks are opt-in (`--hooks`). Everything it writes is
  listed in `data/director/install.json` and removed by `./install.sh --uninstall` if unchanged. A Claude lead
  receives the playbook even without the skill.
- **Requirements**: `git`, `python3` ≥ 3.9, Claude Code and/or the Codex CLI (both roles may use the same engine),
  and `hc` (installed with Herdr). `install.sh` checks Herdr, `hc`, `git` and Python before it changes anything;
  the bar names a missing Director tool or a `python3` that cannot run.
- **First Claude lead launch.** When Claude Code asks whether you trust the project folder, Herdr shows
  **Needs you** in the lead terminal’s header. Choose **Yes, I trust this folder** only if you trust the project.
  The default **No, exit** quits the lead. Click **Start lead** to try again.
- **Platforms**: macOS and Linux (`director-status` falls back to `ps` on macOS where Linux reads `/proc`).
  Windows only through WSL, untested. **Local spaces only**: remote spaces are refused.
- **Keep the folder name `mods/director/`.** Tool paths and the icon in `programs.json` depend on it.
- **Layout rules learnt the hard way**. One pane action per timer turn. `pane.resize` moves the *nearest* border,
  so sizing moves the bar's bottom edge, the lead and feed terminals' top edges, the side panel's left edge
  and the lead's right edge. Setup splits missing panes off a neighbour and swaps them into place as needed.
  It waits for the active tab and a visible window (`window()?.visible` must not be `false`). Automatic sizing
  also waits for a complete, unzoomed layout and any build to finish. It checks GPUI's window viewport against
  the size the panes were last set for, kept in `localStorage` as `director.sized`, so a tab reopened at another
  zoom or window size is sized again. In the same window, or without a saved size, dragged panes stay. A change
  of at least 120 px on either axis or a change to the host zoom triggers another pass after 600 ms without a
  change.
  The layout stamp in `localStorage` is `director-8`.
  Changing the stamp in the mod reapplies the layout.
- **After a core restart** (reboot, `hc server stop`, crash), Herdr relaunches the lead and feed terminals as
  plain shells and their argv loses Director's split marker. Director finds them again through the
  `director.marker` core label it writes on its own terminals, and starts the lead once in the restarted lead
  shell. Panes made by a version without the label still show "Panes not verified" after a restart. Close them
  or use **⋯ → Layout** to create new ones.
- **Codex needs `--no-daemon` and the inline TUI** (`-c tui.alternate_screen="never"`) inside Herdr: Director adds
  both to every Codex it starts.
- **Usage limits**: a Claude session not started by Director shows `limits: n/a` until restarted from Director.
- **Multiple account devs** are off by default and carry a terms-of-service warning in Settings.

## Done when

- `herdr-app check mods/director` passes and `./install.sh` finishes with `data/director/install.json` written.
- In a temporary clone with default Git hooks, `./install.sh --link` adds a `commit-msg` check across worktrees.
  Changes under `mods/director/` or `skill/`, or to `install.sh`, require a staged `README.md` change or a
  `Docs: <reason>` trailer. Check that `--uninstall` restores any previous hook and a copy install adds none.
- Palette → **Director** opens one tab per space; opening it again selects the same tab.
- The bar, both headers, the lead terminal, the Devs list and the side panel appear; the lead pane starts the
  chosen engine and its header fills (model, access, context) within a few seconds.
- `director-dev run demo --cwd <worktree> --file brief.md --task Demo` from the lead shows a Demo card with a
  working signal; clicking it shows the dev's terminal; **← Devs** returns to the list.
- **Integration** changes the level in the bar, Settings and **I'm away** without restarting the lead.
- **Decisions** saves individual choices and all three presets for this project and updates the bar without restarting the lead.
- **Team** creates a ready team in one click. Saving a teammate, moving one and dropping a picture on theirs all show
  at once. Empty choices read **Same as Settings** with today's value, and agents not allowed in Settings cannot be chosen.
  Without a team, dev cards, headers and tickets look as before.
- **Workflows**: `scripts/ui-sandbox open workflows` shows every state against a stand-in (`--n8n STATE`, `--flow ID`, `--run`,
  `--clash`), and `--real` the page in Director with the project's own `director-workflow`. `--flow wBig --drag` measures a drag on 60 steps.
  The drawing is its own view (`canvas.js`): a drag redraws only it. It never calls the page directly, because a notify only wakes
  the view whose handler runs. It gives the page a job with `part.act()`, and the page redraws both with `part.redraw()`.
- **⋯ → ⇄ Swap** clicked twice within 4 s swaps the roles in the headers and restarts the lead.
- Files lists a changed file with `+`/`−` counts; clicking it opens the editor; Ctrl+S saves it.
- **+ New** in Tickets delivers `Director: the user added T-n: "…"` to the idle lead.
- `python3 -m pytest -q -n auto tests` and `node --test tests/*.mjs` pass in the repository (run them concurrently).
