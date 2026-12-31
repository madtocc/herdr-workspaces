# Workspaces for Herdr

A Herdr layout for multi-repo work: workspaces with their own agent
instructions, a task board that starts agents and follows their pull requests,
your GitHub project board beside it, a worktrees tab, agent presets, automations,
and agents that come back after a restart.

![Workspaces](preview.png)

The pictures here are drawings with demo names, not screenshots. `RECIPE.md`
describes everything in full: it's the brief an agent builds it from.

## What you get

### Workspaces

A workspace is a folder of repos with its own agent instructions; it groups
Herdr's spaces. The switcher at the top of the sidebar picks one (type to filter
the list), and the spaces and agents lists show only what's in it. The gear beside
it opens the workspace menu: its instructions, brief, settings and folders. What
needs you elsewhere is in the tab bar's bell (below), not on the switcher.

- **Projects**: the sidebar lists the workspace's folders (its `folders`, else
  the root's folders), each with its branch, `↑`/`↓` against its upstream and a
  quiet ✓ once a fetch confirms it. A click opens Files full size on that folder
  (Changes, when that's what's shown) without switching spaces, even with no
  space open; ⌥-click opens it beside the terminal. The folder button in the
  header opens the workspace's root the same way, and the chevron at its end
  folds the list to that header, so Agents gets the room. Hover a project for
  its `+`, which starts an agent in that folder; the Agents header's `+` starts
  one in the workspace's root.
  Hide from Projects (right-click) only hides the row, and the
  workspace menu, Agents and Specs keep the folder. Remove from workspace…
  (right-click) asks, then takes a folder out. They edit `workspace.jsonc` with
  its comments kept; nothing on disk is deleted.
- **Workspace settings** (the gear, or a workspace's right-click in the
  switcher): one workspace's dialog. Projects has a switch per folder for its
  row in the sidebar, a search, Repos only and Show all, and Choose folder… to
  add one; Workspace details renames it, puts it in a group, picks its
  mark color, moves its root (Review root change shows every folder's old and
  new path before anything is written) and opens its `workspace.jsonc`; edits wait for Save changes, which writes that
  workspace's file once and refuses to write over changes made elsewhere. The right-click menu also
  starts an agent or a terminal there and makes a worktree. Every 5 minutes,
  while the window is visible, each repository is fetched in the background
  (Refresh fetches now); a project behind shows **Pull** on hover, which only
  fast-forwards and never pushes, and offers Open in Changes or Hand to agent when
  it can't. The Agents list names each agent's project and can group by project.
  Scratch and All spaces keep the spaces list.
- **New space**: in Scratch and All spaces, a click on the Spaces + makes one in
  the workspace's root. Hold it (or right-click) to name the space and choose its folder.
- **Active**, at the top of the switcher, lists the one you're in first, then the
  workspaces where an agent is blocked, done or working and up to three you left
  in the last 10 minutes (Settings > Features > Recent in Active), and they aren't drawn again in their groups below (in Scratch, the
  scratch space you're in is the first row instead). The switcher opens
  on the row after yours, so Enter goes where you're needed; the rest of the
  list stays as you arranged it, the ones with no space open quieter. Typing in the filter puts the busiest matches first.
  Previous workspace and Next active workspace in the command palette switch
  without opening it (back and forth, or round the ones with an agent at work).
  Bind Ctrl+Tab to `ws-tabs.workspace-cycle` to go round Active like ⌘-Tab:
  hold Ctrl, press Tab to step, let go to switch.
- **Scratch**, a link at the foot of the switcher (its + makes one), holds throwaway spaces for ideas that
  belong to no project. You name each one as you make it, and it gets a fresh
  folder carrying that name, tidied away when you're done unless you keep it.
- **Hide** a workspace you don't use now (its right-click, or the gear): it moves
  under Hidden, a link at the foot of the switcher, even with spaces open,
  and shows in Active only while it's shown or an agent in it is blocked or done.
  The filter still finds it.
- **Instructions**: a workspace's `AGENTS.md` goes to the agents you start
  there (Claude Code, Codex, Antigravity and Pi). A `BRIEF.md` beside it, where the work stands today, goes with it, and
  `~/.herdr/AGENTS.md` is a guide for the agents of every workspace. The workspace
  menu (the gear) opens a workspace's `AGENTS.md` and `BRIEF.md` in a window floating over your tabs, and its Add rule…
  writes one rule into either `AGENTS.md` without opening anything.
- **Agent numbers**: a Claude Code, Pi or Antigravity agent's row in the Agents
  list also shows its model, how full its context is and how many times it was
  compacted (hover for the effort, tokens, last compaction and cost), and the
  status bar shows how much of your Claude and Antigravity plans you've used, as
  each one's own `/usage` gives it, with every limit and when it resets a click away.
  An Antigravity row, and its tab, is named after its conversation (the title Antigravity
  gives it, else the first thing you asked), as a Claude Code one is by its live title.
- **Agent menu**: right-click an agent in the Agents list (or click the ⋯ on a
  hovered row) to peek at it, send it a message without going there, interrupt
  or compact it, open a pull request for its branch (**Open PR…**, there when the branch has
  commits and no open pull request; in the command palette too, for the agent you're in), fork
  its conversation into a new tab, rename its tab or pin it, copy its terminal or conversation
  id, close it, or wipe it (close it and move its conversation to the Trash).

![The Agents list's right-click menu](previews/agent-menu.png)

![Workspace settings for Acme, on Projects: a switch per folder for its sidebar row](previews/workspace-settings.png)

### Views

![Every view's tab in the tab bar, the Views menu open, with Changes beside an agent](previews/views.png)

Every view has its own tab before your tabs, always: the workspace's Board,
Notes, Worktrees, History and Specs, then the space's Changes and Files. A click
shows it full size in place of the terminals, and a click on the one shown goes
back; ⌥-click (or its right-click's Open beside) opens it beside them as a pane.
The tabs keep their names while they fit and fold to icons only when they don't.
Views… in the command palette still opens the menu of them with their keys.
Changes and Files follow the terminal you were using. Files edits text, code,
Markdown and SVG in place (Save, never on its own), previews Markdown, SVG and
images (Source | Preview | Split), searches the folder, and opens a file in the
app you pick (Open in … ▾, remembered per extension). Cmd-click a path in a
terminal or an agent's output and it opens in Files as a window over the
terminals (a folder opens as that folder, with breadcrumbs back up); one click
docks it beside the terminal or shows it full size, and Pop out file floats just
the file.

Open file (Cmd+O once you bind it, or "Open file…" in the command palette) finds
a file by a few of its letters in every repo of the space, like Zed's and VS
Code's: `wsfmain` finds `mods/ws-files/main.js`, `routes.ts:120` opens at line
120, and with the box empty it lists the files you opened lately. Enter opens it
in Files, full size, with the tree open down to it. Go to… keeps Cmd+P; the
RECIPE's Open file section has the line for `keys.json`.

### Tabs and panes

A pane's Split right and Split down open a small picker under the button: a
plain Terminal (Enter), a view, an agent or preset, or another tab of the space
moved in as a pane (⌥-click still splits a shell at once). Drag a tab along the
tab bar to reorder it; drag a tab, a view tab, a pane's header or an
agent from the sidebar onto a pane to put it on that side (a pane onto another of
its tab's middle swaps them), or a pane onto the tab bar to give it a tab of its
own. A running terminal keeps running through the move. Pop out, beside Zoom on a
split pane, does the same for one click.

The tab bar leaves out agents' tabs, since the sidebar's Agents list already has
a row for each: it keeps shells, servers and agents that haven't reported a status
yet, and while an agent's tab is shown its row is lit instead of a tab. With the
sidebar hidden every tab comes back. Settings > Agents > Tab bar turns it off
(Every tab).

Back and Forward, the two arrows at the left of the tab bar, retrace where you
were in the workspace, like a browser's: each agent or terminal you worked in and
each view you opened, however you got there. Back from History lands on the agent
you came from, ready to type; after clicking two projects in Projects, Back shows
Files (or Changes) at the first one. Each workspace keeps its own list while the window
is open; what you pick inside a view doesn't count, and an agent that ended is
skipped. Bind `ws-tabs.back` and `ws-tabs.forward` in `keys.json` for keys.

### Bottom terminal

A terminal panel docked under the work area, above the status bar, that stays
while you switch agents, tabs or views: it pushes the work area up, so it never
covers an agent's prompt. Terminal in the status bar (beside the agent count)
opens and hides it, and so does Toggle bottom terminal in the command palette
(`ws-tabs.terminal`). The tab bar has no + for a new terminal tab: this panel is
where terminals open. It starts
hidden, and starts no shell until you open it.

- Each workspace has its own tabs in it (Scratch and All spaces too). Switching
  workspaces shows that workspace's tabs, or hides the panel when it has none;
  coming back shows yours again, still running. Hiding it never stops anything.
- **+** opens a shell where you're looking: the folder Files or Changes shows, else
  the terminal you were in, else the workspace's folder. Right-click (or hold) +
  for the workspace's folders, its root, or Choose….
- A tab's right-click has Rename…, Move to tab (it becomes a normal tab of the
  shown space, still running) and Close. Closing or `exit` in the last tab hides
  the panel; the next open starts a fresh shell.
- The arrow at the right makes the panel as tall as the work area lets it (the
  work area keeps a strip); a click on a pane, an agent or a view tab gives it its
  height back. Drag the line above it to resize; the height is kept.
- Its terminals outlive a restart of Herdr, as tabs' do.
- A key for it isn't set for you (writing `keys.json` would stop Herdr's own
  key updates). To add one, put `"cmd-j": "ws-tabs.terminal"` (macOS) or
  `"ctrl-shift-j": "ws-tabs.terminal"` (Linux, Windows) under `"global"` in
  `~/.config/herdr-app/keys.json`. To have ⌘T open it instead of a new terminal
  tab, change `"cmd-t": "tab.new"` there to `"cmd-t": "ws-tabs.terminal"`.

### Run buttons

A workspace's everyday commands (the iOS app, the Android app, the backend, a
seed script) as buttons in the tab bar, before the bell. A click runs the command
in a new tab of the bottom terminal, named after the button, in the folder you
picked: the shown space's folder (with an optional subfolder, one run per space)
or a fixed folder of the workspace (one run for the workspace; it runs with no
space open too). The view you're looking at stays. The tab stays at a prompt
after the command ends, so its output can be read. In a space on another machine
a run opens as a normal tab there.

- While it runs the button has a green dot and a click shows its tab (opening
  the bottom terminal); Stop, Restart, Run another and Edit… are in its
  right-click and its Run menu row. Moved to a tab with Move to tab, a run is
  still the button's.
- A command that ends with an error turns the dot red until you look at its tab.
  Ending fine, Ctrl+C and Stop leave it idle. While the bottom terminal is hidden,
  its Terminal in the status bar has the same dot: red when a run there failed,
  else green while one runs.
- The ▶ opens the Run menu: every button with its state, New button…, Edit
  commands.json (Files' floating editor), and in a row's ⋯ Move up / Move down
  (⌥↑ / ⌥↓). That order is the bar's, left to right.
- When the bar is full, the view tabs go icon-only, then the last buttons fold
  into the ▶, which gets a red or green dot while one of the buttons it holds
  failed or runs.
- The command palette has Run… and Add run button…. Scratch has no buttons.
- macOS and Linux only for now: on Windows the tab bar has no ▶, and Run… says
  so.

The buttons are kept in `~/.herdr/workspaces/<id>/commands.json`, which the New /
Edit dialog writes and you or an agent can edit:

```json
{
  "commands": [
    { "id": "ios", "name": "iOS", "command": "npx expo run:ios",
      "folderMode": "space", "subfolder": "apps/mobile", "pinned": true },
    { "id": "backend", "name": "Backend", "command": "pnpm dev",
      "folderMode": "fixed", "folder": "services/api", "pinned": true },
    { "id": "seed-db", "name": "Seed DB", "command": "pnpm db:seed",
      "folderMode": "fixed", "folder": "services/api", "pinned": false }
  ]
}
```

`folderMode` `"space"` runs in the shown space's folder joined with `subfolder`;
`"fixed"` runs in `folder`, relative to the workspace's root (or absolute, or under
`~`). `pinned: false` keeps a button in the Run menu only. The command runs in your
shell, with your login `PATH`.

A command saved from the dialog is also written, exactly, to
`~/.herdr/workspaces/.run-commands.json` (`{ "<workspace>/<id>": "<command>" }`).
A button whose command isn't there (added or changed in `commands.json` by hand or
by an agent) doesn't run on a click: **Run Backend?** shows the exact command, the
folder and the command allowed before, and runs it only after Allow & Run.

### A file floating over what you're doing

![A workspace's AGENTS.md floating over a terminal tab](previews/floating.png)

A workspace's instructions and brief, the Herdr guide, a decision or spec from
Specs, Settings' files and your PR rules open in Files' own editor showing just
that file, on top of what you're doing: from a menu or a screen as a window over
the tabs (drag it by its title bar; click a terminal and type there while it stays
put), from a dialog as a dialog stacked on it, which stays as you left it.

- It edits as Files does: Source | Preview | Split, Save (⌘S), Discard, find, and
  Keep mine / Take theirs when the file changed on disk.
- One window per file: asking for it again brings it forward with what you typed.
- × and Esc ask before dropping unsaved edits, and edits a closing layout took
  away are offered back the next time. **Open in Files** puts the file in Files
  beside the terminal, at the cursor's line.

### Notifications

![The bell's list open under it](previews/notifications.png)

A bell at the right end of the tab bar lists what needs you and what finished,
in every workspace, with where each one is. Its count is red while anything
needs you and blue for unread updates only.

- **Needs you** stays at the top until it's resolved: an agent or a helper
  waiting on you, an automation run stuck at a question, a check you haven't
  allowed or that fails, a card's pull request failing, with changes asked for
  or conflicting while no agent works on it, or a helper that has gone quiet
  and nobody is left to tell. (A helper that has done nothing for 20 minutes is
  first told of to the agent that started it, then to whoever started that one:
  Settings > Agents, Quiet helpers. `herdr-ws-quiet expected <terminal> --for 1h`
  answers that the wait is expected.)
- **Updates**: an agent or an automation run that finished (not one with
  nothing to do), an automation that didn't start or was missed while Herdr was
  closed, a card's pull request ready to merge, merged or closed, and what only
  the system says (a machine needs a login, the background runner didn't
  start). Every error a toast showed is kept there too, with its whole text.
  A run that failed, ended without its outcome line, didn't start or was
  missed is red.
- **Allow or reply without leaving it**: a check or a script nobody allowed opens
  in place with the exact text it would run and the folder it runs in, and Allow
  allows that text (only if the file still says exactly that). A waiting agent's
  Reply shows its screen and a box: Enter types your answer in, as if you were
  there. The answers you give most are chips over the box ("Sounds good", "Follow
  your recommendations", "Go ahead"): a click sends one, ⌥-click (Alt+click) puts it
  in the box to add to. A permission question or other menu is answered in the agent itself.
- **One click goes there**: the agent, the run's tab or the run in History, the
  card on its board, the automation. An update is read once clicked; Mark all
  read and Clear read tidy the rest, and updates go after 7 days. A row's ×
  (or Backspace) closes it; what still waits on you comes back the next time.
- **It remembers** across restarts, the background runner's news from while
  Herdr was closed included.

### Needs you

![Needs you, everything waiting on you in six sections](previews/inbox.png)

**Open full list** at the top of the bell's list (or **Show Needs you** in the
command palette) shows everything waiting on you, full size, in six sections
with their counts: blocked agents and failed runs (a run that failed, ended
without an outcome or didn't start stays until you've read it in the bell),
what your always-on agents found, checks and scripts to allow, specs and decisions waiting for you, cards in Review with their unchecked
To try steps, and pull requests needing attention. **This workspace |
Everywhere** picks the scope.

- **One click goes there**: the agent's terminal, the automation, Specs on the
  spec or decision, the card lit on its board, the pull request's page.
- **Put away what you don't want to handle**: **Put away** on the row under the
  pointer (or a right-click) has **Not now**, until something about it changes,
  and **Archive**, until you bring it back, for that row or its whole
  workspace. What's put away is under **Hidden** at the end of the list, each
  with **Bring back**. Your cards, specs and decisions stay as they are.
- **A phone that was added** (Settings > Phone) stands above the six, under
  This Mac, until you dismiss it. A click opens Settings on it.
- **Answer in place**, with the bell's own checks: Show & Allow, Reply,
  Investigate. Accept and Decline stay in Specs.
- **Tick To try steps**: a card's checklist is right there, and a click ticks
  the step in the card's file, never over a change made meanwhile.
- **From a terminal or an agent**: `herdr-ws-inbox` prints the same sections
  (`--all` for every workspace, `--json` for scripts), so an agent can answer
  "what is waiting for me?". What you've put away it leaves out, counts on its
  last line and lists with `--hidden`; it can't put anything away.

The bell keeps its own two groups and its count as they were.

### Always-on agents

![An always-on agent: the conversation on the left, and on the right its setup with a change waiting for Save](previews/always.png)

A named agent that watches what you choose all day and tells you only what needs you. **New always-on agent** in
the Agents list opens a chat. Say it the way you would to a person ("Watch my DM with Avery and #launch, and reviews
waiting for me in acme/store. Tell me right away when Avery needs something, keep the rest for a 17:30 recap"), and
the setup fills in beside it: what it does, its instructions, what it reads. Everything there can be edited by hand too.

- **It asks what it can't know.** Two people called Sam, two channels that match, or two Slack accounts, come back as a
  question with the names to press; it never picks for you. With no account to read a service through, it says why and
  offers the fix.
- **One press approves and starts it.** Approve and start trial approves exactly what the page shows: which
  conversations, repositories, calendars, labels or files, through whose account, and (under Details) the command that
  runs, pinned to its contents. Nothing is read before it. It only reads, and the chat can't approve, start or save anything.
- **Slack, GitHub, Google Calendar and Gmail** are read through the workspace's connected accounts (Workspace settings >
  Connectors); Slack also with a token of your own from Secrets. On Slack you pick any mix of your DMs, group DMs and
  channels, a group DM by pasting a link to a message in it. A markdown file's tasks, a read-only command of your
  own (`examples/always-on/` has two with fictional data) or a script an agent writes for you are under **Add something
  to read**.
- **Your instructions decide what interrupts you**, in short lines under Watch for, Tell me right away, Save for the
  recap and Ignore. What you keep for the recap doesn't alert, also when it has a due time.
- **In a trial** it checks on its hours (weekdays 09:00 to 18:00, every 30 minutes, in this Mac's time, all yours to
  change), reviews only what's new in one tool-free turn, at most 20 a day, and says what it would have sent without
  alerting you. **Go live** sends what needs you to Needs you, the bell and one desktop notice per change (its preview
  hides message text unless you turn that on), inside its hours. After sleep it catches up once.
- **Once it runs, it opens on its report**, with the same chat beside it: what needs you, with the reason, the next step
  and a link to where it came from; what can wait; what's done; what changed while you were away. **Draft reply** and
  **Discuss** go on in the chat, and **Snooze** and **Handled** take an item out of the count. Nothing is sent anywhere:
  a draft stays editable until you copy it. Ask "What did Avery say today?" and the answer links the evidence it rests
  on and says what couldn't be read.
- **Change it by saying so.** "Stop pinging me about deploys, and every hour is enough" marks the changed lines in Setup,
  and it goes on as it was until you press **Save**, or **Discard** (with an Undo). A change to what it reads says **Approve and save**;
  what you had approved goes on meanwhile. A message it reads can't change its setup.
- **Its row stays in Agents** while nothing runs, with what it's doing: checking, waiting for its next check, paused,
  "1 needs you", or a source that needs a look. Renaming it or hiding its project keeps it; another workspace can
  have one of the same name.
- A source that fails shows one warning with its last good check and what to do, the others go on, and nothing
  claims a period it couldn't read was clear.

Everything an agent keeps is in `~/.herdr/always-on/` (yours alone): its setup, its report, its conversation, what
it cost and its sources' positions, never a source's raw pages.

### Your assistant

![The assistant's Tasks: a reply that is ready, a suggested task open on its Start card, and what its agents are working on, beside the chat](previews/assistant.png)

Make one always-on agent your assistant (**Make it your assistant…** in its menu) and what it reads becomes a list of
tasks, for all your workspaces: **Needs you**, **Suggested**, **Working on it**, **Done**.

- **Start puts one of your own agents on a task**, in the workspace it belongs to. The card first shows where it runs,
  which agent, what it can use and everything it's told, and you can change each. You stay where you are, and its answer, or its
  question, comes back on the task.
- **Code becomes a card** on that workspace's board, with its branch and worktree, ending in a draft pull request. The
  task follows the card.
- **Replies are written before you look**, the way you write, with a marked gap for what only you know. **Copy and open
  Slack** copies the text and opens the message. Herdr sends nothing.
- **It looks things up by itself**, on the web or in one project's files, never both, five times a day at first. Each
  claim links to its page. A question that holds a name, an address, a link, a key or a password waits for your Start.
- **Ask it in the chat**: "add a task to write the launch notes in Globex", "make that reply shorter", "what needs me?".
  A morning message says what needs you and what it did.
- **Not for me** puts a task away and offers a line for its instructions, so the next one like it doesn't come. It's
  added only when you save it.
- **You pick what its agents can use**: a switch for each connector of your Claude account, and on the Start card for the
  project's own servers too. Every Slack, Gmail and Google Calendar begins off, a second one too, and only reads when it's
  on. When the connectors can't be read, or Claude doesn't trust the folder yet, an agent starts without any.
- **One press away everywhere**: its row is under the workspace's name, with how many tasks need you. For a key, add
  `"cmd-shift-a": "ws-tabs.assistant"` under `"global"` in `~/.config/herdr-app/keys.json` (Linux and Windows:
  `"ctrl-alt-a"`); pressed again it goes back to what was open.

Whatever a message says, it never sends, merges, approves or changes its own setup. Good to know before you switch it on:

- Claude Code tells every run the email of its account, so a web search could carry it. Herdr ends a run whose search holds an
  email address, but that search may already have gone out. **Do research** in Setup turns it off.
- The connector switches hold for agents started from a task. One started again from the board has all its account's
  and its project's connectors.
- With Slack on, an agent can read conversations but not search messages.

### A task board

![The task board](previews/board.png)

Each workspace has a board, as columns or as a list. A task is one markdown
file, so agents can read and write them too. The board belongs to the workspace,
not to one space: its tab is before the tabs of every space of the workspace,
and it opens even when the workspace has no spaces, full size or beside your
terminals.

- **Start** on a card starts an agent on its task, in the repo or in a fresh git
  worktree, with the preset you pick. The card then shows that agent's live
  status, and Go to takes you to it.
- **Start with…** beside it picks, for that one start, another preset or agent,
  another folder and the first message (Start's own, to edit), and starts the
  card the same way.
- **A card follows its pull request.** It shows whether checks fail, changes are
  requested, it conflicts or it's ready to merge, tells the card's agent when a
  check fails or a review arrives, and moves to the last column when it merges.
  A card still in Todo when its pull request opens moves to Review. A spec card
  follows each repo's pull request its slice rows name, one status per repo.
- **Merge… from the card.** A pull request that's open, ready and without conflicts
  has it on the card, its list row and in the task dialog: a small dialog with its
  checks and review, what you haven't pushed yet and the repo's merge methods.
  Merge there merges it on GitHub, and the card moves to the last column.
- **Build cards together.** A spec is one card, its slices rows inside it that
  unfold on the card, and its **Build N slices…** starts one agent for all of them. ⌘-click
  (Ctrl-click) selects any cards, and **Build together…** in the bar at the
  board's foot puts them under a new group card and starts one agent for them,
  each card on its own branch. A group card has no ticket number (a GROUP badge
  where the id goes), and its cards are rows inside it, not cards in their columns.

### Your GitHub project board

![The board's GitHub view](previews/github.png)

Tasks | GitHub in the board's header shows the workspace's GitHub project board
with its own status columns, or as a list with a section per status.

- **Filters**: Everyone, Mine or Unassigned, one repo, a search, and Newest or
  Oldest in place of the board's own order.
- **Take** on any item, yours or not, makes a card on your board with the
  issue's title, text, folder and priority. The card then shows the item's
  status on GitHub, follows a changed title, moves to your last column when the
  issue closes, and picks up a pull request of yours that closes it.
- **It only reads.** Nothing changes on GitHub, so assign yourself there when
  your team expects it. It needs `gh` with the `read:project` scope
  (`gh auth refresh -s read:project`).
- **A read is kept for 10 minutes**, so going back to the view shows the board
  at once. Refresh reads it now.

### Worktrees

![The Worktrees tab](previews/worktrees.png)

Worktrees in the tab bar lists every git worktree of the
workspace's repos, wherever it was made. Like the board it belongs to the
workspace: a tab in the tab bar of each of its spaces.

- **Where each one stands**: merged, a pull request open, commits with no pull
  request, uncommitted changes, and whether a card, a space or a terminal is in it.
- **How much disk each one takes**, with the total in the header, so the heavy
  one is easy to find (not on Windows yet).
- **Remove N finished…** clears the merged, clean, unused ones and says how
  much that frees; the branches stay. Checkboxes pick any others to remove together.
- **Scripts per repo**: a line to run in a new worktree (install, copy `.env`)
  and one to run before a worktree is removed. Only a line you saved or allowed
  runs.
- **Open PR…** on a row with commits and no pull request (and **Push & PR…**
  beside Commit in Changes) pushes the branch and opens its pull request with
  `gh`, the title and description taken from its commits (or written by an
  agent with **Generate**, whose ▾ picks the agent, model and effort, following
  your `PR.md` rules and the repo's pull request template; previewed as
  Markdown), with a nudge toward Conventional Commits where the repo uses them.
- **Push and Pull in Changes**: beside the branch, `↑2 ↓1` says how far the
  checkout is ahead of and behind its upstream. **Push** sends your commits where
  there's no pull request to open (on the default branch it asks first, in the
  button), and **Pull** only fast-forwards. When git refuses a pull, the reason
  is there with **Hand to agent**, and nothing in the checkout has changed.

- **Merge…** on a row whose pull request is open, ready and without conflicts
  opens the same dialog as a board card's, and the row says Merged once GitHub
  does. It never goes around the repo's own rules.

### History

![The History screen](previews/history.png)

**History** in the tab bar
lists the conversations your agents saved, newest first, whichever agent it
was: Claude Code, Codex, Pi, Grok, OpenCode and Antigravity. Like the board it belongs to
the workspace: a tab in the tab bar of each of its spaces.

- **Resume** continues a conversation in a new tab, in the folder it ran in.
  One started from a preset comes back as that preset.
- **Open ones say so** and offer Go to instead, so a conversation isn't opened
  twice. Where History can only guess, the row says "open?" and keeps Resume.
- **This workspace or everywhere**, a chip per agent, and search across titles,
  prompts, folders and models.
- **Compactions**: a Claude Code, Pi or Antigravity conversation shows how many
  times it was compacted; opened, when each one was, how, how big the context
  was before and after, and what was in it at the end.
- **What a run cost**, for benchmarks: each row shows its cost (a row with
  helpers, its whole tree's), and opened, a table of its tokens (in, cache
  write, cache read, out), model calls, cost and working time, a line per
  conversation in its tree, which Copy numbers copies as Markdown; **Compare
  with…** in a row's menu sets two runs side by side with the `%` between
  them, and Copy Markdown. `node
  mods/ws-history/scan.js --tree <agent>/<id> --json` gives the same. Claude
  Code, Codex, Pi and Antigravity; the cost is what Claude Code or Pi reported,
  else an estimate (`~`) from a small price table in the mod.
- **Automations**, the header's other side: each automation run with what its
  agent said at the end and how it went (running, needs you, done, failed,
  nothing to do), the whole report a click away, Go to while its tab is open
  and Resume once it's closed. A path the report names opens in Files on a
  click, and so does the run's folder. A shell script's run shows its exit code, how
  long it took and its output, with Run again and Open log in Files.
- It only reads what the agents already keep; nothing is copied or changed.
  It needs Node 20.6 or newer.

### Notes

![The Notes screen](previews/notes.png)

**Notes** in the tab bar keeps a
workspace's rough ideas, the ones you don't want to start yet. A note is just
writing: its first line is its title, and it's saved as you type, one markdown
file each in the workspace's `notes/` folder. Like the board it's a tab in the
tab bar of each of the workspace's spaces.

- **Move to the board** when it's ready to be work: it becomes a card in the
  first column and leaves Notes (the note goes to the Trash), so work waits in
  one place and starts from the card.
- **Search**, newest edited first, and Delete moves a note to the Trash.
- An agent can add one too ("note this for later"), and a note an agent or an
  editor changes shows as it is now, unless you're typing in it.

### Specs

![The Specs screen](previews/specs.png)

**Specs** in the tab bar keeps a workspace's architectural decisions
(one database, a generated client: choices that rule out an alternative someone
would reasonably pick later) where its agents are pointed at them.

**Specs is experimental and off to start with.** Turn it on in Settings >
Experimental (or set `"experimental": { "specs": true }` in
`~/.herdr/settings.jsonc`). It has been tried on one feature in one workspace with
one agent; keeping decisions in a repo through a pull request and reviewing a pull
request against a spec haven't run against GitHub yet; only an agent's own rules
stop it accepting or checking in your name; and Maps hasn't drawn a real
workspace's map with an agent yet. While it's off,
nothing of Specs shows or runs, and agents are told nothing about it.

**Listen to a spec** (macOS, also experimental, its own switch in Settings >
Experimental): a proposed or accepted spec's page has **Listen**, which makes an
episode of a few minutes in two voices, one explaining the spec and one asking
what a doubtful reviewer would. One agent writes the script, a second checks it
against the spec, and the line says which step it's at. **Play** plays it right
there, with pause, 15 seconds back and forward, a bar to jump with and a speed, and
it goes on while you look at something else: the bottom bar has its pause button and
its name, which takes you back. **Read script** shows the words. Nothing is made and
nothing is sent until you press it; beside the button stands where the script
goes. **Stop** ends one that's being made. When the spec has changed since, the
line says so before you play it and offers **Make a new one**; the old one can
still be heard. Turning the switch off deletes nothing, and deleting a spec takes
its episode with it. The voices are made today in Brave, on Google AI Studio with your own
account, by an agent that needs Claude in Chrome.

Once it's on, it's still off until you turn it on for a workspace: the workspace
menu (the gear) has **Turn Specs on for Acme…** (and Views lists it as "Off for Acme"), which
offers **Turn on for Acme**, which adds a `decisions` block to the
workspace's `workspace.jsonc` and, ticked by default, an automation that reviews
each new pull request against the decisions.

- **Decision files are read as they are**: `docs/adr/*.md` in each repo (another
  folder per repo if you say so), and the workspace's own folder, with or
  without front matter, ids kept as written (`api/ADR-0003` carries its repo).
  A file that can't be read is listed with why; the rest still work.
- **Agents are shown them.** Every agent started in the workspace gets the
  decisions in force, one line each, and is told to run `herdr-ws-spec check
  <files>` before planning; a card's `adrs:` reach its first message.
- **Skills for every agent**: the `decision` and `spec` skills (installed with
  the package into `~/.agents/skills`, linked for Claude), so an agent mid-work
  checks and proposes decisions, and one starting a new feature shapes it into a
  spec first. Agents are pointed at them only in a workspace with Specs on.
- **Reviews answer per decision**: the `reviewer` preset (and the automation)
  records Follows or Goes against with a sentence. A Goes against puts a red dot
  on the Specs tab and an entry in the bell, and **Send back to codex** hands
  the change back to the agent that made it.
- **Proposals wait for you**: Accept, Decline or Ask for changes, and the agent
  that proposed it is told in its prompt (or on its card if it has ended).
  Where agents may accept, what they accepted stays on top until you press Keep it.
- **Record a decision…** or **Replace…**: describe it, and the `decision`
  preset writes it as Proposed on a branch of its own (`decision/<slug>`), or in
  the workspace's own folder for a workspace that keeps decisions out of its
  repos. Accepted on its branch, **Open a pull request…** brings it to main.
- **First open**: with no decisions yet, **Find the decisions already made**
  starts an agent that proposes the ones the code already follows; with
  decisions that say nothing about files, **Work out what each covers**
  proposes paths for each, which you accept one by one or all at once.
- Beside a terminal it lists the decisions covering what that agent is changing.
- **Specs, the tab**: a feature shaped before it's built. **+ New** (Start a
  spec) starts the `spec` preset, which asks you the real choices in its own
  terminal, each with a recommendation, and writes one spec: problem, outcome,
  scope, numbered acceptance criteria resting on quotes from your documents, and
  slices. Specs shows what it's asking (Go to claude), then the spec waiting for
  you (Accept spec, Decline, Ask for changes; the agent is told). Accepted,
  **Add to board** puts it on the board as one card with a row per slice;
  **Build N slices…** checks the slices to build (all, some or one) and starts
  one agent for them, one slice at a time or each repo's together on
  one branch, reviewed once (the build style, set in Specs' gear for every workspace or only that one, and
  changeable for one build), and
  the spec shows each slice's status, branch, pull request and the review's answer
  per criterion and per failure case; the last slice's done waits until every
  failure case has an answer. A quoted line that's no longer in its document is a bell Update and
  **Recheck with an agent**.
- **Withdraw… and Delete…**: an accepted spec you no longer want is taken off the
  table: agents can't build it, its card stays with a note (or goes to the Trash),
  the agent building it is closed, and a decision only it uses goes with it.
  Where code may already follow that decision, an agent reads the code first and
  you answer. Code, branches and pull requests stay, and **Put it back** undoes
  it. A declined spec has **Delete…**, which moves it to the Trash.
- **Docs, the tab**: the documents specs quote (**+ Add** copies files into the
  workspace's documents folder), which spec quotes what, and whether each quote
  is still there.
- **Maps, the tab**: the workspace's architecture as [Archify](https://github.com/tt-a1i/archify)
  maps (Apache-2.0, unmodified). **Install Archify** downloads it once from GitHub
  into `~/.herdr/maps` for every workspace (no npm). **Make a map…** starts an agent
  that maps the code (in each repo's `docs/maps` on a branch of its own, or in the
  workspace's folder); each part lists the decisions that cover it, their reviews'
  Goes against and the specs that change it, and **Open in browser** opens the map
  with those decisions stamped on. **Update map** when the code has moved on (a map
  says how many commits it's behind).
- **Visual changes**: a spec can carry Archify diagrams of what it changes (parts,
  flows, states, schemas marked added, modified or removed) beside its spec.md,
  drawn while it's shaped or later with **Visualize changes…**; Specs lists them
  and opens each in the browser.

### Automations

![The Automations screen](previews/automations.png)

An automation starts an agent by itself, or runs a shell script with no agent
at all. You make one by saying what it should do and when, in your own words:
an agent's CLI (Claude, Codex, Antigravity or Pi, as Settings > Automations
says) drafts the trigger, the agent, its model and the prompt, or a script when
no agent is needed, and you read the draft before it's saved.

- **What sets one off**: a schedule (once or repeating), a task entering a board
  column, an agent finishing or needing you, files changing, GitHub (a PR or
  issue opened or labeled, a PR merged or waiting for your review, CI failing;
  asked every 2 minutes through `gh`), another automation finishing or failing,
  Herdr starting or the Mac waking, or another app calling `herdr-ws-run`.
- **Shell scripts** (`run: shell`): fetching repos, running tests, a backup. A
  script runs in the background by default (or in a tab), with what set it off
  as `$HERDR_…` variables; History keeps its exit code and output, and the bell
  pins a failure. Try it runs it on the spot; Preview shows what a run would
  get without starting anything.
- **Guardrails**: a timeout per automation (scripts 2 minutes by default), at
  most two agent runs at once (the rest queue), notification levels (problems
  only, results, everything, silent), quiet hours for the desktop sound, and
  what to do with a missed schedule.
- **Ten ready-made ones** to start from (issue to pull request, PR review, a
  broken default branch, a morning review, a what's-left list kept in step with
  the board, a draft of the next release kept on it and more): open one, read
  it, and Create adds it. One merges your ready pull requests, one after the
  other, each on top of the last; it starts off until you switch it on.
- **One workspace's own or for every workspace**
  (`~/.herdr/workspaces/<id>/automations/` or `~/.herdr/automations/`). A global
  one runs in each workspace as that workspace's own, a workspace's own of the
  same name replaces it there, and its switch turns it off for one workspace
  alone. `github * issue opened` watches every repo of the workspace it runs in.
- **Pause them for a while**: Pause in the header stops everything a workspace's
  automations start by themselves, for an hour, until the morning or until you
  resume. Each switch stays as it was, and nothing runs late afterwards.
- **A check first**: a command that runs before the agent, so no agent starts
  when there's nothing to do. It runs only once you've allowed it.
- **Keep running**, in Settings > Automations: a background process herdr-core
  keeps going while Herdr is closed (it needs Node 20.6 or newer). **Start at
  login** runs it after a reboot without opening Herdr, from a LaunchAgent on
  macOS or a systemd user unit on Linux; scripts then run without starting herdr-core. Without it
  they run while Herdr is open. A schedule missed while nothing was running
  runs when Herdr opens if it was due in the last 12 hours; older ones are
  reported as missed, with a toast, for Run now.
- **Each run is a tab** in the workspace's Automations space, which closes a few
  seconds after its agent finishes (not while it waits on you, while its helpers
  work, or while you're looking at it); History lists the run with Resume.
  `keep: true` keeps an automation's runs open, for one that asks you questions.
- **Agents can add one** themselves with `herdr-ws-run --add`, so you can tell
  one "tomorrow at 6, check X and if so do Y".

### Agent presets

A preset is an agent you start by name: a command (the program, its model and
effort) plus instructions. They're herdr-core templates, global or per
workspace, managed in the Agent presets screen (open it from the sidebar
footer), and they start from a project's + menu, a card's Start or an
automation.

`examples/presets/` has fourteen to start from (the `spec` and `decision`
presets are under Specs). Six are the usual roles: an
implementer, a reviewer, a fixer that applies a review's numbered findings on
Sonnet, a watcher that can't push or write to GitHub (for automations that only
look), an orchestrator that splits a task across helper agents with
herdr-core's `hc`, and a foreman for when Claude's safety check keeps cutting
its helpers' replies. A helper shows under its orchestrator or
foreman in the Agents list, and a click on one opens it as a tab.

A **foreman** runs on Pi with a non-Claude model (an uncensored one by default),
cuts the work into steps of one or two tool calls, and gives each to a fresh
**hand** worker. It reads every stop, resumes the smallest missing step, halves
it if it is stopped again, and does it itself after a third. It also takes
Claude's "switch to Opus" offer for you. A **hand** works in Sonnet at low
effort and keeps its answer to a line or two (escalating with
`--model opus --effort high --preset hand` when Sonnet gets a step wrong).

The other three are for what an agent would otherwise hand to a subagent of its
own, where you can't watch it or type to it:

- a **scout** finds where something is and how it works in the code, and
  answers with files and lines;
- a **researcher** answers what the repo can't, from docs, source and the web,
  with a source for each finding;
- a **planner** reads the code and writes a plan an implementer can follow.

None of them changes code. With the starter guide (see Install), Claude and
Codex start one of these where they'd use their own subagent.

A **qa** tries a built feature through its real interface (the headless
browser or Playwright, HTTP, a CLI, a simulator) without editing, answers each acceptance line
with what it saw, and writes a report with PASS, CONDITIONAL or FAIL and a
To try list of what only a person can check. The orchestrator starts it for a
QA step.

The last, **second-opinion**, reads another agent's work without editing
(Claude with the reviewer's guard) and sends it a short opinion with `hc send`.
Hand off… in an agent's right-click menu starts it, or any agent you pick with
its model and effort (another kind than the one you're on comes first, for a
second model's view), as **Second opinion (report back)**: a helper under that
agent, in its folder, that only reads and reports back to it. With a preset
picked, its **Provider** row runs the preset's instructions on another installed
agent (Antigravity, Pi, Codex) with that agent's own model and effort.

### Secrets

![Secrets open on a Protected secret](previews/vault.png)

Tokens, cookies and keys that agents use by name and never see. Open Secrets from
the sidebar footer, add a secret (write-only: after Save it shows only as
`••••` · Saved), and an agent calls
`herdr-ws-secret http <url> -H 'Authorization: Bearer {{secret:name}}'` or
`herdr-ws-secret run --env VAR=name -- <command>`: the value is filled in for the
call and replaced by `[secret:name]` in whatever comes back (its plain, URL-encoded,
base64, hex and JSON forms; not a value inside something larger, or one the command
changed). No command prints a value, and none takes one as an argument. The starter
guide tells agents to use it instead of asking you to paste a token into the chat.
When you need a Standard value yourself, **Copy value** beside it (or
`herdr-ws-secret copy <name>`) puts it on the clipboard, hidden from clipboard
managers, and empties it after 30 seconds unless you copied something else. Only a
secret not held to its hosts or commands can be copied: one any program could
already get through `run`, so this gives agents nothing new, and `copy` refuses to
run under an agent. Protected values never leave the broker.

- **Standard** needs no setup: the value is encrypted under `~/.herdr/vault`, its
  key in your login Keychain (on Linux, your desktop's keyring through `secret-tool`,
  else a `vault.key` file beside it; `HERDR_VAULT_KEY=file` picks the file). It keeps the value out of chats and of what agents
  print, but any program running as you can still use it through
  `herdr-ws-secret`, or read it.
- **Protected** (macOS): Settings > Secrets builds and signs a small broker on your
  Mac (`/usr/bin/swiftc`, Xcode's command line tools). Each Protected secret is a
  Keychain item only that exact build can read; it goes only to the hosts you
  allow, or to commands pinned to their full paths, and anything that would widen
  that asks you in a macOS dialog first. A command you allow gets the value with
  whatever arguments the agent gives it, so allow only tools that talk to fixed
  hosts. After an update macOS asks once per Protected secret: allow that only
  right after you pressed Install or Update yourself, and Deny a prompt that comes
  on its own.
- Each secret is for one workspace or every workspace (that's for naming and lists:
  the workspace is what the agent says it's in, not a wall between projects), has an
  expiry (4h to never; an expired one is refused), and says when and by whom it was
  last used. Uses can show as quiet entries in the bell, and an automation can hand
  secrets to its check or shell script with `secret_env:` (never to an agent's own
  process: an agent uses them by name).
- Agents started in a workspace are told which secrets they can use: each one's
  name, note, hosts, commands and expiry (never the value), so write the note for
  them. The screen shows the line they get as you edit it, and says under the value
  box what to store: just the token for `Cookie: session={{secret:name}}`, the whole
  value for `Cookie: {{secret:name}}`.

### Browser

A headless browser for agents, apart from yours: `herdr-ws-browser open <url>`
starts one ([Lightpanda](https://github.com/lightpanda-io/browser): JavaScript and
the DOM, no rendering), and `snapshot` hands back the page as a few lines, each
control with a ref the agent clicks or fills:

```
Sign in · http://localhost:3000/login
# Sign in
[form "Login"]
  @e1 [textbox email] "Email" value="" (required)
  @e2 [textbox password] "Password" value=""
  @e3 [button] "Sign in"
```

Then `click @e3`, `fill @e1 'me@example.com'`, `type`, `press Enter`, `text`
(plain, markdown or HTML), `eval`, `wait`, `console` (its messages, errors and
failed requests), `cookies` and `close`. Each session starts empty (no cookies,
no storage, nothing of your own browser) and keeps nothing; `--profile workspace`
keeps its cookies and localStorage for that workspace only, in
`~/.herdr/workspaces/<id>/browser/`, one session at a time. `-H` headers go only
to the site you open, not to the others its page loads from. Each Herdr terminal
has its own session, so an agent needs no name, and a session ends on `close`,
after 15 minutes unused, or when its agent is gone. Don't hand it real passwords
(`fill` and `-H` show in `ps`): use a test account or a profile. For a page
behind a sign-in, save the site's cookies (`name=value; name2=value2`) as a
Standard secret in Secrets, and the agent opens it with
`-H 'Cookie: {{secret:acme-admin-cookie}}'`: the session fills it in as the
requests go, only to that site, and every answer shows `[secret:acme-admin-cookie]`
where the value would be. Settings > Browser's **Add cookies…** does it
without an agent: paste the site's cookies, and they're saved in Secrets and
linked to that workspace's profile. `cookies set --secret NAME --url <url>` links it to
the session for that host instead, and a workspace profile keeps the link (the
secret's name and the host, never its value) for its later sessions. Run `herdr-ws-browser engine install` once to download
Lightpanda (macOS and Linux; on Windows, inside WSL2), or press Install in
Settings > Browser. From then on the launcher (`herdr-ws-agent`) tells each new
agent about it, after your guide, while Browser is on in Settings > Features;
Settings > Browser also lists the running sessions and every workspace's saved
profile, with Close and Reset.

### Settings: Features, Agents, App icon, Skills, Accounts, Automations, Files, Secrets, Browser and Experimental

![Settings on its Agents section](previews/settings.png)

The sidebar's Settings opens Herdr's own Settings window with ten sections of
ours at the end, after Privacy:

- **Features**: a switch for each of the package's add-ons (Board, Notes,
  Worktrees, History, Automations, Secrets, the status bar's plan usage, the agent
  rows' numbers, the tab bar's notifications bell and telling agents about the
  headless browser), all on to start with and one setting for every workspace. Off
  hides it everywhere and stops its background work (no automation runs, no
  pull request is followed, no usage is asked); nothing is deleted, so on brings
  it back as it was. Each row says what it adds, and while off what's gone and
  what stays.
- **Agents**: every switch the package has for agents, in one place: **Tab bar**
  (Every tab, or Hide agent tabs, the default: the bar leaves out tabs whose agent
  has a row in the Agents list), **Starting
  agents** (the Herdr guide for every agent, with Edit / Write one, and bringing
  Claude and Antigravity agents back after a restart), **Quick replies** (the up to
  four answers a Reply shows as chips), **In the + menu** (which
  installed agents the + menu lists; the menu's "Choose agents…" opens
  this page).
- **App icon**: how Herdr looks in the sidebar's top row and on the app itself
  (Finder and the Dock on macOS, launchers on Linux): Herdr's own, one of six
  colours made on your computer from the installed Herdr's icon (Night, Blue,
  Orange, Green, Violet, Red), or a picture of yours, fitted into the same rounded
  tile so it sits with your other apps. A click changes it; **Put back the
  original** undoes it. The Dock shows it from the next time Herdr starts, and
  after a Herdr update it's put back when Herdr starts. On Windows only the
  sidebar changes. No copy of Herdr's logo comes with the package.
- **Skills**: which agents can use each skill, and sharing one with all of them
  (see the changelog's 0.38.0).
- **Accounts**: more than one sign-in for Claude, Codex and Antigravity (a work
  and a personal account, say). Each agent's accounts in one list with their plan,
  how much of the most-used limit is gone and when it resets; Add account signs a
  new one in from the page (the browser opens; Copy link takes the sign-in's link
  to another browser, and Antigravity's sign-in gets a field for the code its page
  shows); the ⋯ menu makes one the default, renames, signs out or removes it. New
  agents start on the default, `herdr-ws-agent --account <id>` picks one, and the
  Agents list's right-click menu has **Switch account ▸**, which restarts an agent
  on another account and continues its conversation.
- **Automations**: **While Herdr is closed** (Keep running for automations and
  board cards' pull requests, and Start at login), how many agent runs go at
  once, quiet hours for the desktop sound, and which CLI drafts automations.
- **Files**: the Files view's defaults: what Markdown and SVG open in, the app
  Open in starts with, whether ignored files show, where a Cmd-clicked path
  opens (a floating window, full size, beside the terminal, or off to leave it
  to macOS) and
  whether Files takes every file or only text, images and folders. A change
  applies at once, to every open Files.
- **Secrets**: the Protected broker (Install & enable, Restart, Update, Uninstall,
  with what it's doing now), the tier and expiry a new secret starts with, and
  Show secret use in the bell: whether uses, and tries that were refused, leave
  an entry there (off, Protected only, always).
- **Browser**: Lightpanda, the headless browser's engine (Install, or Uninstall
  after asking in its row; one on your `PATH` is yours and only shown), whether new
  agents are told about it, the running sessions (Close; Close all, after asking) and every
  workspace's saved profile with its cookie count (Reset, after asking; not while
  a session uses it). Nothing here is in `~/.herdr/settings.jsonc`.
- **Phone** (macOS, experimental, off until you turn it on): Herdr on your phone,
  the Mac's part. The app isn't public yet, so without it the page does nothing for
  you. With it, a phone shows what waits for you and your workspaces' briefs, specs,
  decisions, files and changes, finds every agent's conversations and what they cost, reads
  one of Claude Code, Codex, Antigravity or Pi back as a chat with its steps and changes and
  follows it while its agent works, answers that agent or writes to it from the chat,
  opens a session live, types into it, starts an agent or a preset, and accepts, declines
  or asks for changes to a spec or decision, also with Herdr's window closed.
  It shows a workspace's board and notes, where you tick what you tried, send back what
  doesn't work, write cards and notes, and put an agent on a card.
  It can also merge, commit, push and open pull requests, handle worktrees and run
  buttons, hand a failed check or a conflict to an agent, and make small edits to Markdown
  and text files. For GitHub it needs `gh` on the Mac, signed in.
  It also shows a workspace's settings, and changes its name, color, group, place in the
  list, whether it's hidden and which projects show in the sidebar. With Face ID it also
  changes what agents are told (instructions, brief, PR rules, a rule for one workspace or
  for all), which folders are its projects, and its choices under Specs. What you change on
  the Mac at the same moment stays. Your automations, your assistant's tasks and what
  your always-on agents found are there too.
  - **Alerts** (also experimental): an Android phone rings when something waits for you,
    with the app closed, once you've set up a free Google project of your own. The page
    Alerts walks you through it. It also rings when your assistant or an
    always-on agent needs you.
  - **Add a phone** shows a code after Touch ID or your password. It works once and
    ends after 5 minutes. Your phones are listed, to rename or remove; a removed one
    is cut off at once.
  - **You pick what it sees**: Workspaces on the phone has a switch for each. Of one
    that's off a phone gets nothing, not even its name, and no conversation that ever
    worked in its folders or was started from one that did. Conversations in folders of
    no workspace stay on the Mac until you switch them on there.
  - **Files**: the root folder, the projects and their worktrees, a search in
    Open file's order, texts of any size, pictures and PDFs, with Herdr's window closed
    too. Nothing outside those folders opens, whichever link leads there. A file whose
    name says that it holds secrets (`.env`, a key) comes only after Show, here and in
    Changes, and can't be shared. Reading changes nothing in a repo. A Markdown or text file
    of up to 60 KB can be changed too; one that agents follow takes Face ID.
  - **Changes, to look at**: which projects and worktrees differ from their main branch, and
    their files, with everything since the branch left it or only what isn't committed. A
    file opens with its changed lines in color, a changed picture as it is and as it was.
  - **Keys stay hidden**: in a chat, what looks like a key is dots, and what an agent
    did with a file like `.env` is locked, until you tap Show on the phone. That goes by
    the file's name and the key's form: a password in a plain sentence isn't known as one.
  - **An answer from a chat counts only for what the phone showed**: if the agent asks
    something else by then, or its session went on in another conversation, nothing goes
    in. A question that can't be shown whole is answered in the terminal.
  - **Automations**: their runs and reports, Run now, on and off, stop and cancel. A check or a
    script is allowed with Face ID every time, for exactly the text shown; so is an agent's
    one-time read.
  - **Assistant and always-on agents**: tasks, with starting, answering and stopping their agents,
    what the other agents found, and a chat with each. Nothing runs or is allowed from a phone
    while the background runner is off and Herdr is closed: a chat message waits.
  - **Plans**: how much of each account's limits is used, and when they reset.
  - **Starting an agent**: those of the + menu and your presets, in the workspace's folder, a
    project or a worktree, with a task and, if you like, another model or effort. It gets the
    same instructions and account as one you start here, and stands in Agents under its
    workspace. It starts once or not at all, whatever happens to the line. The phone says
    whether an agent asks before it acts. One that doesn't, or where the Mac can't be sure,
    takes Face ID (a fingerprint on Android) each time, whatever that phone's switch says.
  - **Going on with an old conversation**: one of Claude Code, Codex, Antigravity or Pi, in its
    old folder, as Resume in History does. One that's open already isn't opened a second time:
    the phone gets the way to that session. It comes back in the mode its conversation had,
    which the Mac mostly can't tell beforehand, so it nearly always takes Face ID.
  - **A spec from an idea**, with Specs on: as Start a spec does here, in a repo in a worktree of
    its own.
  - **Handing a session on**: Hand off starts a fresh agent on its work, Fork (Claude Code and Pi,
    also from History) copies its conversation, and Second opinion (Claude Code, Codex and Pi)
    reports back and can't edit your work: macOS's sandbox, which isn't a wall against `hc` or
    programs already running.
  - **A terminal** in a space that's there, or **a new space** in one of the workspace's folders
    or in Scratch, with a plain shell, an agent or a preset in it.
  - **A new workspace**, of a folder beside that of one the phone sees, or of a new one there,
    with Face ID every time. Never of a folder of a workspace that's off.
  - **How each session is doing**: its branch, for Claude Code, Codex, Pi and Antigravity also
    model, effort, context and cost, and a mark on one started to never ask (no mark doesn't
    mean that it asks).
  - **Compact**: a resting Claude Code, Codex or Pi. Nothing is typed while it works, asks or
    has unsent text in its line.
  - **Closing and renaming a session**: Close says first what ends with it, and closes only
    what it showed. A name you give there stands on its tab or pane here too, and the last
    name given counts.
  - **The board**: add, change, move and delete cards, write notes and make a card of one. New
    ones written while the Mac can't be reached wait on the phone. Tick a card's To try steps,
    or mark one as not working, and send those to the card's agent.
  - **Starting on a card**: in a new worktree, carrying on in the card's own or in its folder, and
    for a spec's card the slices you pick. One agent for each card, whoever presses first.
    A criterion of a spec that waits for you to try it you answer with Face ID, as in Specs.
  - **A spec's episode** (macOS, experimental): the Mac's side of Listen to a spec on a phone
    is there: how far it is, making one (Face ID each time) or stopping it, and its sound, with
    Herdr's window closed. The app can't show it yet.
  - **Pictures from the phone**: up to four with a message or a new agent's task, for Claude
    Code, Codex, Antigravity and Pi. They go in with the text or not at all, and the chat
    shows them under what you wrote. This Mac keeps them for 30 days after they were last
    sent, never in a project.
  - **You see what it did**: an answer to a spec or decision is signed on the phone
    and counts only for the text it showed, and Specs says which phone it came from.
    What phones did lists the last 100 things and, for 30 days, every agent a phone started,
    every setting it changed, every file with a lock it opened and everything it shared; What
    phones looked at says from when to when it looked at files, changes or conversations. Of
    what was read or written only a card's or a task's title, a note's first line or what a
    one-time read asked for is in it; a workspace stands there by its name.
  - **Changing what agents are told takes Face ID**, and counts only while the text the
    phone showed still stands there. What stood there before is kept for 30 days, so the
    phone can put it back. Each phone has a switch to stop asking for Face ID, in the
    app, where turning it off takes Face ID, and on this Mac under the phone's name in
    Settings > Phone. With it off, whoever holds that phone unlocked, or a program
    running as you on this Mac, can make those changes in the phone's name.
  - **At home without Tailscale too**, if you switch on Also on my home network: the phones
    you've added get in from that one network, only while this Mac is in it. Adding one still
    needs Tailscale, and a lost phone then has to be removed on this Mac.
  - The page says when Tailscale or Remote Login, which a phone comes in through, is
    off, and can keep this Mac awake while it's plugged in and its lid is open.

  ![Settings, Phone: the switch for your home network, a code to scan, and what keeps the Mac awake](previews/phone.png)
- **Experimental**: features that are new, or lean on things other programs don't
  promise to keep the same, each off until you turn it on and saying why it's
  experimental: wiping Antigravity conversations from the Agents list's menu,
  Specs, Phone (macOS) and Listen to a spec (macOS).
  They're kept in `~/.herdr/settings.jsonc`, each with what it does in a comment
  above it.

Herdr's sections are Herdr's: the package rebuilds its copy from Herdr's own
file whenever Herdr updates it. The macOS menu's Settings… still opens Herdr's
plain window; to have Cmd+, open this one (the installer asks once, or binds it
with `--settings-key`), set `"cmd-,"` in the `global`
section of your `~/.config/herdr-app/keys.json` to `"mod.open:ws-settings"`
(or to `ws-switcher.settings/features`, `ws-switcher.settings/agents`, `ws-switcher.settings/appicon`, `ws-switcher.settings/accounts`,
`ws-switcher.settings/automations`, `ws-switcher.settings/files`, `ws-switcher.settings/vault`, `ws-switcher.settings/browser` or `ws-switcher.settings/experimental` to open it on a section; `ws-switcher.settings/extras` opens Agents). Herdr then
leaves that file to you: new default shortcuts in its updates are added by hand.

### And when you're away

- **After a reboot or a logout**, the Claude and Antigravity agents you hadn't closed come back
  in their tabs, resumed with their conversations, helpers included.
- **Desktop notifications**: while you're in another app, Herdr's notifications
  (an agent needs you or finished, an automation's news) also show on your
  desktop, and a click takes you to the agent. With Keep running on they come
  while Herdr is closed too.

## Platforms

- **macOS**: supported. It's built and used there every day.
- **Linux**: experimental. Tried in a VM on Ubuntu 26.04 (ARM64, GNOME on Wayland):
  every screen, the background runner, automations, Files and Standard secrets
  work; Protected secrets need macOS. Not yet tried on other desktops (KDE,
  Sway), other distributions, a real GPU, or with signed-in agents and GitHub.
  Please open an issue for what breaks.
- **Windows**: experimental. Tried in a VM on Windows 11 (ARM64, running
  Herdr's x64 build under emulation): every screen, the background runner and
  Start at login, automations, Files, desktop notifications and Standard
  secrets work; Protected secrets need macOS; run buttons are off. It needs Git for Windows (its
  `sh` runs the scripts) and Node 20.6 or newer. Not yet tried on an x64 PC or
  with signed-in agents and GitHub. See "On Windows" under Install.

What Linux and Windows use in macOS's place:

| | macOS | Linux | Windows |
|---|---|---|---|
| The scripts | `sh` | `sh` | Git for Windows' `sh`, through a `.cmd` beside each command |
| Start at login | a LaunchAgent | a systemd user unit (`systemctl --user`) | a scheduled task (Task Scheduler) |
| Standard secrets' key | the login Keychain | the desktop keyring (`secret-tool`, package `libsecret-tools`), else a file | sealed for your Windows user (DPAPI) |
| Desktop notifications | `terminal-notifier`, else `osascript` | `notify-send` (`libnotify-bin`) | a Windows toast (a click does nothing) |
| Open in ▸ | the apps macOS offers | your editors and the `.desktop` apps for the file's type (`xdg-mime`, `gio`) | your editors, the apps Windows' Open with lists, and Notepad |
| Copy | `pbcopy` | `wl-copy` (`wl-clipboard`) or `xclip` | PowerShell's `Set-Clipboard` |
| Move to trash | `trash` | `gio trash`, else `~/.herdr/trash` | the Recycle Bin |
| Clicking a path in a terminal | Cmd-click | Ctrl-click | Ctrl-click |
| Agents' headless browser | Lightpanda | Lightpanda | Lightpanda inside WSL2 (no Windows build) |
| App icon outside the app | a custom icon on `Herdr.app` (Finder, the Dock) | the `Icon=` line of `herdr-app.desktop` (launchers); colours need ImageMagick | none: the sidebar only |

## Install

One line, whether you have Herdr yet or not. On macOS and Linux:

```sh
curl -fsSL https://madtocc.github.io/herdr-workspaces/install.sh | sh
```

On Windows, in PowerShell:

```powershell
irm https://madtocc.github.io/herdr-workspaces/install.ps1 | iex
```

- **Herdr missing:** it's installed first, with Herdr's own installer, which
  adds herdr-core too. (Herdr's installer has no build for Windows on ARM or
  Intel Macs: install Herdr there yourself, then run the line.)
- **Then the steps below, done for you:** the layout and mods copied, the
  commands on your `PATH`, the agents you have added to `programs.json`, and
  Herdr opening on the layout. It asks before four things: the line that brings
  agents back after a restart, the example presets, the agent skills (copied
  to `~/.agents/skills`, linked for Claude from `~/.claude/skills`) and, once, whether Herdr's
  Settings key (Cmd+, on macOS, Ctrl+, elsewhere) opens the package's Settings,
  which makes `keys.json` yours (Herdr's updates no longer add their new default
  keys to it). Herdr writes that file when it first starts, so when the script
  installs Herdr too, the next run asks. On Windows it also offers Git for
  Windows and Node through winget.
- **It installs a release, never work in progress.** The script at that
  address is published from the newest release, and installs that same
  version. For another one, add `--version` (`… | sh -s -- --version 0.35.0`;
  PowerShell: `-Version`).
- **Run it again to update.** A file you changed is kept in
  `~/.herdr/install/backup/` before the new one takes its place. Your
  workspaces, tasks, presets and automations are never touched.
- **Options:** `--dry-run` says what would change and changes nothing,
  `--uninstall` takes it out again, `--yes` asks nothing
  (`… | sh -s -- --yes`). The top of each script lists the rest, and
  PowerShell's way to pass them.

The two scripts download and run code. Read [install.sh](install.sh) or
[install.ps1](install.ps1) first if you prefer. From a clone, `./install.sh`
(Windows: `powershell -ExecutionPolicy Bypass -File install.ps1`) installs
that copy.

Or ask your agent to add this layout (Herdr's own guide, `~/.config/herdr-app/AGENTS.md`,
says how), or by hand:

1. Copy `layouts/workspaces.json` to `~/.config/herdr-app/layouts/` and the twenty-six
   folders in `mods/` to `~/.config/herdr-app/mods/` (rename them if a name is taken).
2. For agent instructions from the + menu, put the launcher on your `PATH` and
   point Herdr's `~/.config/herdr-app/programs.json` at it. `herdr-ws-run` starts automations from other
   apps and lets agents add them, and `herdr-ws-notify --off` / `--on` (or
   Settings > Features > Desktop notifications) is the switch for the desktop notifications (on macOS, `brew install terminal-notifier`
   makes a click on one go to Herdr). `herdr-ws-secret` is how agents use your
   secrets, `herdr-ws-account` keeps each agent's accounts (Settings > Accounts),
   `herdr-ws-skills` shares skills between agents (Settings > Skills),
   `herdr-ws-icon` changes Herdr's icon (Settings > App icon),
   `herdr-ws-spec` lists, checks and records a workspace's decisions (Specs),
   `herdr-ws-inbox` lists what's waiting for you (`--all` for every workspace),
   `herdr-ws-quiet` tells an agent when a helper it started has gone quiet (Settings > Agents),
   `herdr-ws-phone` is the Mac's part of Herdr on your phone (Settings > Phone runs it) and
   `herdr-ws-browser` is their headless browser (all but `herdr-ws-icon` need Node 20 or newer;
   the browser also `herdr-ws-browser engine install` once):
   ```sh
   ln -s ~/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-agent ~/.local/bin/
   ln -s ~/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-run ~/.local/bin/
   ln -s ~/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-runner ~/.local/bin/
   ln -s ~/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-notify ~/.local/bin/
   ln -s ~/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-secret ~/.local/bin/
   ln -s ~/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-account ~/.local/bin/
   ln -s ~/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-skills ~/.local/bin/
   ln -s ~/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-icon ~/.local/bin/
   ln -s ~/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-browser ~/.local/bin/
   ln -s ~/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-spec ~/.local/bin/
   ln -s ~/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-inbox ~/.local/bin/
   ln -s ~/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-quiet ~/.local/bin/
   ln -s ~/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-connector ~/.local/bin/
   ln -s ~/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-phone ~/.local/bin/
   ```
   ```json
   { "programs": { "claude": { "run": ["herdr-ws-agent", "claude"] },
                   "codex":  { "run": ["herdr-ws-agent", "codex", "--no-daemon"] } } }
   ```
   If you use Antigravity, add `"antigravity": { "run": ["herdr-ws-agent", "agy"] }`
   too, and for Pi, `"pi": { "run": ["herdr-ws-agent", "pi"] }`. Add only the agents you have: Herdr looks for the first word of the line,
   here the launcher, so a missing agent would still show as installed.
3. To bring Claude and Antigravity agents back after a restart, add this line to
   `~/.config/herdr-core/config.toml`. herdr-core then starts terminals through
   `herdr-ws-resume`, which resumes a terminal's agent, else runs your usual shell.
   The switch in Settings > Agents turns it off and on again
   (or `herdr-ws-resume --off` / `--on`). The `ln` line puts `herdr-ws-resume`
   (`--status`, `--list`, `--forget`) on your `PATH`:
   ```toml
   shell = ["/bin/sh", "-c", "r=\"$HOME/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-resume\"; [ -x \"$r\" ] && exec \"$r\"; exec \"${SHELL:-/bin/sh}\" -l"]
   ```
   ```sh
   ln -s ~/.config/herdr-app/mods/ws-switcher/bin/herdr-ws-resume ~/.local/bin/
   ```
4. Switch to it: `herdr-app do layout.switch '{"name":"workspaces"}'`
   (`ctrl-shift-l` cycles back).
5. Open the switcher and pick **New workspace…** at its foot. The Board tab, at
   the left of the tab bar, opens the workspace's board.
6. To start from the examples, copy them where Herdr reads them:
   - presets for every workspace: `examples/presets/*.md` to
     `~/.config/herdr-core/templates/` (where `hc run <name>` finds them too);
   - presets for one workspace: to `~/.herdr/workspaces/<id>/agents/`;
   - the scout, the researcher and the planner run Claude in auto mode
     (`--permission-mode auto` in their commands), so a helper never waits for
     someone to answer a prompt. If you can't use auto mode, change that word
     in Agent presets;
   - the foreman's command runs `pi` on the uncensored model
     `deepseek-v4.1-flash-uncensored`. Have `pi` set up with it, or change its
     `--model` in Agent presets to another non-Claude model you have;
   - automations need no copying: the Automations screen lists the ready-made
     ones (`mods/ws-automations/starters/`), and Create adds the one you open.
     They're written for the `implementer` and `reviewer` presets;
   - a guide for every agent the launcher starts (how to use automations, hc
     helpers and the board): open Settings > Agents and pick **Write one**
     beside "Herdr guide for every agent", which writes the starter to
     `~/.herdr/AGENTS.md` and opens it. The switch beside it turns it off.
   - the agent skills (Specs' `decision` and `spec`): copy each folder in
     `examples/skills/` to `~/.agents/skills/`, where Codex, Pi, Antigravity,
     OpenCode and Grok read them, then give Claude a link to each with
     `herdr-ws-skills share decision spec` (or `ln -s` each into `~/.claude/skills/`). Settings > Skills
     then lists it for every agent. They only apply in a workspace where Specs is on.
   - Specs is experimental: turn it on in Settings > Experimental (or add
     `"experimental": { "specs": true }` to `~/.herdr/settings.jsonc`), then
     per workspace from the Specs view.

### On Windows

Herdr's folder is `%USERPROFILE%\.config\herdr-app` on Windows too, so step 1,
and 4 to 6, are the same (with `~` as `%USERPROFILE%`). herdr-core's own folder
is `%APPDATA%\herdr-core`: presets for every workspace go in its `templates`.
In place of steps 2 and 3:

1. Install Git for Windows and Node 20.6 or newer, for instance
   `winget install Git.Git OpenJS.NodeJS.LTS`.
2. Add `%USERPROFILE%\.config\herdr-app\mods\ws-switcher\bin` to your user
   `Path` (Start, "Edit environment variables for your account", Path, New).
   Each command has a `.cmd` file there that runs it with Git's `sh`, so
   `herdr-ws-run`, `herdr-ws-secret` and the others work from PowerShell, and
   `programs.json` is the same as in step 2. `herdr-ws-browser` is the
   exception: Lightpanda has no Windows build, so it works inside WSL2. Quit and open Herdr again, so
   herdr-core gets the new `Path`.
3. To bring agents back after a restart, this line in
   `%APPDATA%\herdr-core\config.toml` makes herdr-core start terminals through
   `herdr-ws-resume.ps1`, which is PowerShell, as herdr-core's own shell, with
   the terminal's agent first when it has one (`pwsh.exe` in place of
   `powershell.exe` for PowerShell 7):
   ```toml
   shell = ["powershell.exe", "-NoExit", "-ExecutionPolicy", "Bypass", "-Command", ". \"$env:USERPROFILE\\.config\\herdr-app\\mods\\ws-switcher\\bin\\herdr-ws-resume.ps1\""]
   ```
4. Keys: the recipe's Linux set doesn't suit Windows (Ctrl+Alt is AltGr there);
   it gives a Windows set.

Outside those folders it registers an app id, "Herdr", for its toasts
(`HKCU\Software\Classes\AppUserModelId\Herdr.Workspaces`), keeps two small
compiled helpers (Open in's and the Recycle Bin's) in `%LOCALAPPDATA%\herdr-ws`, and Start at login adds a
task under Task Scheduler's `\Herdr\`, which turning it off removes.

An agent's own `hc run … herdr-ws-agent …` needs its task on one line there
(cmd can't take a line break in an argument); the screens handle that for you.

**What the installer touches:** Herdr's folder (the layout, the `ws-*` mods,
`programs.json`, and `shared.json` only when Herdr has never run), links in
`~/.local/bin` (Windows: your user `Path`), herdr-core's `config.toml` and
`templates` when you say yes, the agent skills when you say yes (each
`examples/skills/<name>` copied to `~/.agents/skills/<name>` and linked from
`~/.claude/skills/<name>`, with `herdr-ws-skills share`, where Claude is set up;
an update replaces only a copy it left untouched, an edited one stays, and each
new version of it is offered once as `.ws-new` files beside it; the uninstall takes out the untouched ones and
their links), Herdr's `keys.json` when you say yes to the
Settings key (a copy goes to the backup first; the uninstall gives the key
back), and `~/.herdr/install/` (the list of files it put in place, the ones it
replaced or took out, `skills.sha256` for the skills it copied, and
`settings-key-asked` once it has asked). It reaches github.com for
the package and, when Herdr is missing, releases.herdr.dev.

**What it touches:** it reads `~/.herdr/workspaces` and the folders of
each workspace's root. The `foreman` preset writes its plan under
`~/.herdr/scratch/` and starts `hand` terminals with `hc run`; those helpers
edit the folders they are given, by their own tasks. Hand off's Second opinion
starts the agent or preset you pick with `hc run` as a helper of the agent you
right-clicked, in its folder; it's told to only read, and it types its opinion
into that agent with `hc send`. Investigate on a failed automation run starts
your `reviewer` preset in that run's workspace, told the paths of the
automation's file and the run's log or conversation; to name a Claude run's
transcript it looks whether `~/.claude/projects/<folder>/<id>.jsonl` is there. Two of the ready-made
automations (`issue-to-pr`, `main-is-red`) tell their agent to make git worktrees under
`~/.herdr/worktrees/` and to push branches and open pull requests with your
`gh` login. A third, `merge-ready-prs`, off until you switch it on, updates and merges your own ready
pull requests on GitHub with that login, runs the repo's tests for one that has no checks there in a worktree of
its own under `~/.herdr/worktrees/`, which it removes, and writes a card for each one it leaves; its check
runs `gh` in each repo. Two others have a check that runs `git log` and `gh` in the workspace's
folders, and `morning-review`'s also runs `git fetch` in each repo. The Projects
list reads each project's git refs, runs `git fetch` (no prompts, a minute at most)
in each repository every 5 minutes while the window is visible and on Refresh, and
on Pull `git merge --ff-only` with the upstream; Hand to agent there types into the
agent in that folder with `hc send` or starts the workspace's default agent. For a Claude that another agent starts as its
helper, it answers "Trust this repository?" beforehand in the folders of your workspaces, by setting `hasTrustDialogAccepted`
for that folder in Claude's own `~/.claude.json` (or your other account's): that project's hooks and tools then run without a
question, for your own Claude too, and taking the mods out doesn't undo it. It writes `~/.herdr/workspaces/.index`, a new
workspace's files when you make one, its `workspace.jsonc` when you rename it,
change its group or add or remove a project (`folders` only, comments kept), show or hide a
project in Projects (`hiddenProjects` only, from a row's menu or Workspace settings), its `AGENTS.md` or `BRIEF.md` when you open one that isn't
there yet from the workspace menu (a starter comment), its `AGENTS.md` or
`~/.herdr/AGENTS.md` when you add a rule (one list item; the guide is first made from
its starter when there is none), `~/.herdr/workspaces/.order.json` when you drag, fold, hide or unhide in
the switcher and each time you switch workspace (`recent`: the ones visited last), `~/.herdr/agent-menu.json` (the agents you hide from the +
menu) when you hide one or bring it back,
`~/.herdr/windows/` when you open a workspace in a window of its own (macOS: that window's
own Herdr folder, made from a copy of your Herdr folder's mods, themes, keys and programs; each
window's record of the workspace it shows; the space assignments the windows share; the leading
window's automation state for the others; for a moment, where another window should go: an agent,
a card or a space you picked for it; a deleted workspace's window folder is removed unless its window
is open), and to open one or bring it forward it runs `open`,
`lsof`, `nc`, `lockf`, `rsync` and `osascript` (a one-line script that asks macOS to activate that window, or whether a window's Herdr was hidden by its red button, which then quits it),
task files in `~/.herdr/workspaces/<id>/tasks/` and automation files in
`~/.herdr/workspaces/<id>/automations/` and `~/.herdr/automations/` (the
ones for every workspace; from the Automations screen, a ready-made one
included, from
`herdr-ws-run --add`, `--off` and `--on`, and `enabled: false`, or a workspace's name in
`off:`, when a one-time one or one that turns itself off after its first run
runs). Following a card's pull request writes `pr:` into its task (a spec card's
link into its slice rows' PR cells too) and, when
it opens on a card still before the start column or merges, its `status:`, and types a message into the card's agent with
`hc send` when a check fails, a review arrives or it conflicts. Hand to agent on
a pull request row in the bell or Needs you starts your board agent in the card's
worktree, else the worktree that has the branch checked out, else one it makes under
Herdr's worktrees folder (`git fetch origin <branch>`, `git worktree add`, `git merge
--ff-only`, `git worktree prune` for one whose folder is gone, and the repo's setup script),
writing the card's `worktree:`, `terminal:` and `tab:`, or types the same message into the card's open agent with `hc send`; the agent is
told to push to the pull request's branch without asking. Who has it in hand, from there, from
Changes, Worktrees or a phone, is kept in `~/.herdr/hands/`. With Keep running
on, that work is done by a Node process herdr-core holds as the terminal
`herdr-ws-runner`: it writes `~/.herdr/runner/` (a shell automation's output goes to
`~/.herdr/runner/logs/`, deleted with its run), lists the workspace, automation, card and preset files
under `~/.herdr` once a minute (their size and time) and reads an automation's file again before
it starts a run, starts runs with `hc run`, ends
old and finished run terminals with `hc kill`, and reads herdr-core's terminal list, the app's
layout document, `shared.json`, `programs.json` and `view.json` (which tab is shown),
and connects to the app's socket to see whether Herdr is open. Start at login writes
`~/Library/LaunchAgents/dev.herdr.ws-runner.plist` and loads it with `launchctl` (on Linux,
`~/.config/systemd/user/herdr-ws-runner.service`, enabled with `systemctl --user`); the runner
it starts looks for herdr-core's socket before calling `hc`, so it doesn't start herdr-core
until an agent automation fires. A shell automation runs its script (`bash`, `zsh` or `sh`)
as you, in its folder, once you've allowed it. Either runner closes an
automation run's tab once its agent has finished (unless the automation says `keep: true`),
and reads the launcher's note of which conversation that terminal held
(`~/.herdr/resume/<core>/<terminal>.session`), for History's Resume, and, for an agent
asked to end with an outcome line, its screen with `hc read` (the line and the one before it
go into the run's record, for the bell). The bell keeps its log, what you read or dismissed
and the news only a notification said, in `~/.herdr/notifications.json`. What you put away in
Needs you is kept in `~/.herdr/needs-you.jsonl`, which is only ever added to; a press writes one
line there (with `sh`), never the card, the spec or the decision. Its Allow reads the
automation's file again before it allows; its Reply reads the agent's screen with `hc read`
while it's open and types your answer in with `hc send --force` (after reading the screen
again: nothing is typed if it changed or shows a menu). Needs you does the same through the
same checks, and while it's shown reads each workspace's `tasks/` folder (one `sh` listing the cards
with their text) every 20 seconds and runs `herdr-ws-spec list` and `spec list` where Specs is on
every minute; a click on a To try step writes that one line of the card's file, only while the
file is the text it read. `herdr-ws-inbox` only reads: `hc ls`, `~/.herdr/runner/` (`state.json`,
`automations.json`, `prs.json`), Herdr's `shared.json`, `~/.herdr/notifications.json`, `~/.herdr/needs-you.jsonl`, the
workspaces' task files, `~/.herdr/phone/phones.json` and `herdr-ws-spec`. Deleting a workspace, a task or an
automation (after a confirmation) moves it to the Trash, and so does wiping an
agent from the Agents list's right-click menu: that Claude Code or Pi
conversation's transcript and the folders Claude keeps for it under
`~/.claude/`. That menu also types into an agent with `hc send` (Send a message,
Compact), presses Esc there with `hc keys` (Interrupt) and puts a terminal or
conversation id on the clipboard (`pbcopy`, `wl-copy` or `xclip`). Settings > Features,
Settings > Agents (its Tab bar and Quick replies), Settings > Automations, Settings > Files and Settings > Experimental write `~/.herdr/settings.jsonc` (the Files
section asks the system which apps open a text file, with `command -v` and `osascript` (on Linux,
`xdg-mime` and the `.desktop` files that list its type), about
a sample file it writes once under `~/.config/herdr-app/data/ws-settings/`); the switcher, the background
runner (every 2 seconds), the status bar and `herdr-ws-run` (with `node` when it's
there) read it to know which add-ons are off, and the sidebar footer reads the shown
layout's file (`layouts/<name>.json`, at start, on a layout switch and every 30
seconds) and sizes its own block with `layout.resize` (Herdr keeps that in
`layouts/.state/`). The switcher reads Herdr's own Settings
window (`frame/settings/main.js` in Herdr's folder) to write its copy,
`mods/ws-settings/main.js`, which it first loads with `herdr-app check` from a
moment's copy of `mods/ws-settings` in `data/ws-switcher/settings-check/` (a copy
that doesn't load is replaced by the package's own Settings window). Settings > Agents' Copy the shell line puts herdr-core's
shell line on the clipboard (`pbcopy`, `wl-copy` or `xclip`; PowerShell on Windows). With its experiment turned on, wiping an Antigravity
agent also edits Antigravity's own index files and prompt history in
`~/.gemini/antigravity-cli` (a copy of each, and what it removed, goes to
`~/.herdr/trash/` first, and the conversation's files go there too, until you
move that folder to the Trash), and runs `ps` and `lsof` to see whether
Antigravity runs or has it open; the Agents list runs `ps` once per Antigravity
agent's process to tell which conversation it holds. The board's Worktree runs
`git worktree add` on a new `task/…` branch; otherwise your repos aren't
touched. It runs `sh` (editor, Trash, symlinked folders, and once to read your
`$SHELL`, which an agent started from a pane's split picker runs in), `herdr-app do` (the
board's and automations' new tabs, `pane.split` for a view or preset opened beside
the terminals, and `terminal.park` and `terminal.keep` to move a running terminal
dragged to another pane or tab) and, through the launcher, Start and
automations, your agents. Changes (`ws-changes`, a copy of Herdr's own) runs `git` reads (status, diff,
branch, `worktree list`) in the repo of the terminal it follows (or nested repos found up to three
levels under a non-git space folder with `sh`, or PowerShell on Windows), counts new files' lines
with `find` and `grep -c`, looks staged new files up with `git ls-files -s` and, when you press Commit,
`git add -A` and `git commit` in the selected checkout, as Herdr's Changes does. A changed file's
right-click menu copies its path to the clipboard, and its Discard changes… (after it asks, naming
the file) runs `git checkout HEAD --` on that one file, or for a new file `git rm --cached` and the
Trash (`trash`, `gio trash`, else `~/.herdr/trash`); `sh` checks first that nothing but that file
would change. Files (`ws-files`)
lists folders and reads files there, as Herdr's Files does, and also writes the
file you save (on this computer only), searches with `rg` (else `grep`), runs
`git` reads (branch, status, ignored files), `wc -c`, `head -c` and `sips` (an
image's size), links images it previews under `~/.config/herdr-app/data/ws-files/`
(`ln -sf`, `unlink`), asks macOS which apps open a file (`osascript`; on Linux,
`xdg-mime` and the `.desktop` files), looks for known editors with `command -v`,
starts the app you pick (`open`; on Linux the editor's command, `gio launch` or
`xdg-open`), or reveals it (`open -R`, `xdg-open` on its folder), and remembers the pick in `~/.herdr/files-prefs.json`.
The same editor floats in a window for the workspace menu's Instructions, Brief and Herdr guide, and as a dialog over
Settings for the guide, a broken `settings.jsonc` and a skill's `SKILL.md`; each window notes which file it shows in
Herdr's shared state (`workspaces.files.floating`, in `~/.config/herdr-app/shared.json`), so asking for that file
again brings it forward, and each save and close in the editor is noted there too (`workspaces.files.stamps`), so the dialog that asked takes the keyboard back and Settings or Specs read the saved file again.
While a file has unsaved edits, Files keeps a copy of that unsaved text, in plain text, in
`~/.config/herdr-app/data/ws-files/drafts/` (one file per edited file), so closing the pane
doesn't lose it. Only you can read the copies (the folder `chmod 700`, each copy `600`; on
Windows your profile folder is yours alone), and each is written whole (beside it, then moved
over it with `mv`) or not at all (on Windows without Git's `sh`, in place). When you open the file again, its editor stays read-only
until you press Restore or Discard on the strip that offers the copy. The copy is deleted when
you save, discard or reload the file, or press that Discard, and one nobody comes back for
after 30 days (with `find`, in Git's `sh` on Windows). While its filter box has text it lists
the names under the folder with `git ls-files` (else `find`). Its right-click menu makes,
renames (a name with a folder in it moves the entry there, the folder made with `mkdir -p`) and
duplicates files and folders with `mkdir`, `mv` and `cp` (never over an existing name), moves them to the Trash with `trash` or `gio trash` (else into `~/.herdr/trash`), counts a
folder's files with `find`, copies paths to the clipboard and opens a terminal tab there. It and its Cmd-click handler
read their defaults from `~/.herdr/settings.jsonc`. A Cmd-click
on a path in a terminal is checked with `sh` (on that terminal's machine) before
Files takes it. Open file (`ws-open`) runs `sh` with `git rev-parse` in each of the
space's terminal folders (on the space's machine), lists the names there as Files'
filter does (`git ls-files`, else `find`), reads `git status` through Files' shared
run, and reads the list of files Files opened lately, which Files keeps in Herdr's
shared state (`workspaces.files.recent`, `~/.config/herdr-app/shared.json`: up to
200 paths). The Worktrees tab reads git in the workspace's repos and
their worktrees (`worktree list`, `for-each-ref`, `status`) and each repo's pull
requests with `gh pr list`, when it opens, on Refresh, and every 5 minutes while
it's shown full size in a window you can see. It also runs `git fetch` for each repo's base
branch, which reaches the repo's remote: on Refresh, when a tab or pane of it opens, and at most
every 5 minutes per repo while it's shown full size. Update on a row fetches the base and runs
`git merge --no-edit` in that worktree (`git merge --abort` when it conflicts); it never pushes.
It measures each worktree's folder with `du -sk`, one at a time, when it opens or is shown again,
on Refresh and after a removal (not on Windows).
Hand to agent types a message into the agent in that worktree with `hc send`, or starts your
board's agent there. On a row whose open pull request is behind its base or conflicts with it,
that agent is told to merge the base in and push to the pull request's branch without asking
(never forced). Mark ready on a row whose pull request is a draft (or Mark N ready on
the ticked ones) runs `gh pr ready <number>` in its repo with your login, which changes that
pull request on GitHub; only on that click. Merge… on a row or a board card opens a dialog that reads
the pull request and its repo (`gh pr view`, `gh repo view`) and the branch's worktree here (`git
remote`, `worktree list`, `cat-file`, `rev-list`, `status`); only Merge in it runs `gh pr merge <number>` (`--squash`, `--merge` or
`--rebase`, with `--match-head-commit`; never `--admin` or `--delete-branch`) with your login, which merges that
pull request on GitHub and can't be undone from Herdr. Removing a worktree there (after a confirmation)
deletes its folder with `git worktree remove`; the branch stays. On a branch with commits its
base lacks, Changes reads `origin`'s default branch and the count (`git remote`, `symbolic-ref`,
`rev-list`) and asks `gh pr list --head` with your login whether it has a pull request: when the
branch or its last commit changes, on Refresh, after one is opened and at most every 10 minutes,
never while Herdr's window is behind. It runs `git fetch origin` for the checkout shown when it's first
shown, about every 5 minutes while it's in sight and on Refresh, never asking for a password; Push runs `git
ls-remote origin` and `git push --set-upstream origin <branch>`, Pull `git pull --ff-only`, and Hand to agent on a refused Pull messages the agent
in that checkout or starts the workspace's default one there.
An agent's right-click menu and the palette's Open PR… read the
same when you press them, and ask GitHub only for a branch with commits its base lacks, at most every
5 minutes per branch and last commit. Push & PR… and every Open PR… read the branch's commits
and the base's last 20 subjects (`git log`) and the workspace's `workspace.jsonc`; Create PR runs
`git push --set-upstream origin <branch>` and `gh pr create`, then adds a `pr:` line to the
workspace's card for that checkout (its `branch:` and `worktree:`), if it names none. Its Generate runs
`git diff --stat` and `git diff` there and sends the commits and diff (up to 24,000 characters), your
`~/.herdr/PR.md` and the workspace's `PR.md` and the repo's pull request template (`.github/PULL_REQUEST_TEMPLATE.md`
and GitHub's other places) to the agent picked beside it, else Settings > Automations' Drafter (claude, codex, agy
or pi, with its own login and the model and effort picked), writing codex's answer shape to a temp file it deletes
after. A pick there is written as `"pr"` into `~/.herdr/settings.jsonc`; showing Codex, Pi or Antigravity there
asks it for its models (`codex debug models`, `pi --list-models`, `agy models`, kept a day in `~/.herdr/cache/`);
Edit or Create PR rules opens `PR.md` in the floating editor over the dialog (a new one is made from a comment first). History reads the
conversations your agents keep on this computer (`~/.claude/projects`, `~/.codex/state_*.sqlite`,
`~/.pi/agent/sessions`, `~/.grok/sessions`, `~/.local/share/opencode/opencode.db`,
`~/.gemini/antigravity-cli`): titles, the
first and last thing asked, folder, branch, model and the newest reply's token counts, and in Claude's,
Pi's and Antigravity's transcripts, and Codex's rollout files, the lines that record a compaction
and each model call's token counts and time (the whole file once, then only what it gained), and
the cost Claude Code last handed its status line (`~/.herdr/agents/<core>/*.json`); it changes nothing there.
It runs `node` (and `sqlite3` when Node is older than 22.13) to read them, keeps what it read in
`~/.herdr/cache/history/index.json`, and starts your agent with its resume command when you click
Resume. When you open an automation run it runs `sh` once to see which of the paths its report names
are there (a test for each, nothing read), and a click on one asks Files to show it (with Cmd or
Ctrl held it runs `open`, `explorer` or `xdg-open` on it instead). With restart resume on, the launcher's hook also notes each Claude session's start command
in `~/.herdr/resume/started`. For which conversation started which, it reads Claude's sub-agent
files (`<session>/subagents/*.meta.json`) and finds the `hc run` calls in Claude transcripts in
that same reading; and the launcher, starting an agent in an hc terminal, asks `hc ls` in the
background which terminal started it and runs `ps` to see whether you or another agent did (and for up to 30 seconds which session the agent opened, from
`~/.claude/sessions/<pid>.json` or Pi's stats note) and appends a line to `~/.herdr/resume/parents` (with
`~/.herdr/resume/<core>/<terminal>.parent` while it runs; the hook adds one when Claude or
Antigravity opens a session). Who began each conversation (you, another agent, an automation), in
which terminal and folder, stays in `~/.herdr/resume/origins`, a few lines each and never a word of
what was said (for the terminal's space it asks `hc get` once). Nothing cuts that file; delete it to
forget. Its right-click Wipe moves a Claude Code or Pi conversation's files
to the Trash as the Agents list's does, and takes it out of what the Mac's part for phones kept of it in `~/.herdr/phone/history` (after `terminal.kill` on the terminal it's open in; to tell
which, it asks `hc get` for each agent terminal's program and reads Claude's `~/.claude/sessions/`,
the launcher's notes and `ps`, and `stat` to see whether its transcript was just written; for an
Antigravity one also `lsof` on its presence lock, to find the terminal that has it open), puts a conversation id, a resume command or a run's report on the
clipboard for its Copy buttons, and hands an Antigravity one to the Agents list's Wipe. Nothing it reads leaves the computer. The Agents list's numbers
come from the same places, read by `node` every few seconds while an agent works: what Claude
Code hands its status line, which `herdr-ws-statusline` keeps in `~/.herdr/agents/<core>/`
(the launcher sets it as the status line, in that session's `--settings`, where you have none),
Claude's `~/.claude/sessions/<pid>.json` (which session a running Claude is) and its transcript,
the file the launcher's Pi extension writes there, and Antigravity's transcript; the launcher's
restart note says which. It reads only the newest reply's model and token counts, the
compactions and the cost, keeps where it stopped in each transcript in
`~/.herdr/cache/agentstats.json`, asks `hc get` which program each agent's terminal runs, and
removes its files of terminals gone two days. For an Antigravity agent it also reads the title
Antigravity gave the conversation (`~/.gemini/antigravity-cli/annotations/<id>.pbtxt`, or the
account's folder under `~/.herdr/accounts/agy/` when it keeps its own) and the first thing asked in
its transcript, to name its row and tab, and keeps that first prompt (up to 120 characters) with
where it stopped in `~/.herdr/cache/agentstats.json`; that one still runs with Agent numbers off,
for the Antigravity agents alone. For the plan usage in the status bar it runs
`claude -p /usage` (no session kept, hooks and MCP servers off), `agy -p /usage` (no
conversation kept, its log to `/dev/null`, and a do-nothing `open` first on its PATH so a signed-out
Antigravity can't open a sign-in page) and `codex app-server` (stdin JSON-RPC `initialize` and
`account/rateLimits/read`, quitting as soon as it answers, with the same do-nothing `open`) every
10 minutes: each agent's own usage report, which it asks Anthropic, Google or OpenAI for with your
sign-in; the package never reads a sign-in itself. Until those answer, the status bar reads the
limits from Claude's status line files in `~/.herdr/agents/` and the end of the newest Codex
session log in `~/.codex/sessions/` (or `$CODEX_HOME`). Each plan is asked on its agent's default
account: it reads `~/.herdr/accounts.json` every second and `~/.herdr/cache/accounts.json`, and for an
account other than your own sign-in runs `herdr-ws-account env` first and the ask under the variables it
prints. Clicking Customize in the usage panel
writes your `"usage"` switches into `~/.herdr/settings.jsonc`. Notes writes each note to `~/.herdr/workspaces/<id>/notes/` as you
type (a new note's file is renamed while its first line is being written) and a task file from
Move to the board; that and Delete move the note to the Trash. On its first run it makes
the Scratch workspace (`~/.herdr/workspaces/scratch/`); New scratch space makes folders in
`~/.herdr/scratch/`, and there it deletes empty ones nobody is in (`rmdir`) and moves ones
with files to the Trash after 7 days unused, unless they have a `.keep` file. Keep on a
folder's row in the switcher writes that `.keep` (Don't keep takes it out), and its
Move to Trash… moves the folder to the Trash when you confirm. It looks at nothing else there. Deleting Scratch closes its spaces and moves `~/.herdr/scratch`, kept
folders included, to the Trash with it. A repo's two
worktree scripts (`~/.herdr/workspaces/<id>/worktrees.json`) are shell lines Herdr
runs as you: setup in a new worktree the board makes, archive before a removal.
Like a check, only a line you saved or allowed in the screen runs
(`~/.herdr/workspaces/.worktree-scripts.json`). A workspace's run buttons (the tab bar's ▶) are `~/.herdr/workspaces/<id>/commands.json`, which the New / Edit button dialog writes, with the command it allowed in `~/.herdr/workspaces/.run-commands.json`; a button's click starts its command in the bottom terminal as an `hc run --keep` terminal's own program (labelled `ws.run`, and `ws.run.space` with the space it ran from), through `mods/ws-tabs/runbutton.sh`, with a login shell left in its place when it ends (in a space on another machine, a terminal tab runs it), which notes how it ended in `~/.herdr/cache/run-buttons/` (the tab bar reads those files, and marks a failed run's file "seen" once you've looked at its tab), and labels that terminal with `hc label`. A command added or changed in `commands.json` outside the dialog runs only after Allow & Run, which writes it to `.run-commands.json`; Edit commands.json opens the file in Files' floating editor and creates it (`{ "commands": [] }`) when it's missing. Stop presses Ctrl+C there with `hc keys` and, if it still runs 8 s later, sends SIGTERM to its process group (`kill`), then SIGKILL 3 s after that; deleting a button takes its label off its tabs (`hc label`); Restart types the command into the same tab with `hc send`. The bottom terminal's shells are `hc run --keep` terminals labelled `ws.drawer` (the workspace), `ws.drawer.name` and `ws.drawer.order`, shown by `layout.set` in the layout's `drawer-term` block; its Rename… and Move to tab change those labels with `hc label`. Move up / Move down rewrite `commands.json`'s order (after reading both files, never over a broken one). The launcher reads `~/.herdr/AGENTS.md`, your global guide, and `~/.herdr/guide/switch`, which Settings > Agents' guide switch writes; Write one there creates the guide from the starter and opens it in your editor. The launcher lets Claude, Codex and Antigravity read and edit
the workspace's root, its folders elsewhere and its `tasks` and `notes` folders; Claude gets Herdr's own folders in that one session's `--settings`, and no settings file is written. For Antigravity it writes the instructions as a rules file under `~/.herdr/agy/`, gives Antigravity that folder, and removes the folders there that no launch has used for 90 days. Pi takes no folders, so the launcher names them in Pi's instructions, and passes your `~/.pi/agent/APPEND_SYSTEM.md`, when you have one, along with them. Started with `--model` or `--effort` (`herdr-ws-agent --model sonnet --preset implementer "<task>"`), the launcher runs `node` on the switcher's `knobs.js` to put them in place of the command's own. Automations watch the folders a files automation
names, read calls `herdr-ws-run` leaves in `~/.herdr/workspaces/.inbox` (and
delete them), and close an automation's older run tabs once their agent is done.
An automation's `check:` is a shell command Herdr runs by itself, as you, in the
automation's folder before each run, to see whether there's anything to do. It runs only a line you've allowed: one you saved in the Automations screen (Save, Create or Overwrite; its On / Off and the 10-minute fixes write the file without allowing anything, and Allow allows only the part it names, as the screen shows it), or one you allowed there after an agent or a file brought it. The screen's Copy puts its `herdr-ws-run` line on the clipboard.
For restarts, the launcher keeps notes of the Claude agents it starts in
`~/.herdr/resume/` (their command and session), runs `hc ls` to drop the notes
of closed tabs, and gives Claude two hooks (`--settings`) that note its session
and drop the note when you leave it. Antigravity's hook is a `.agents/hooks.json` in its
rules folder that notes its conversation. To offer each agent's models, the Presets and
Automations screens run, through your login shell and at most once a day each,
`codex debug models`, `pi --list-models`, `agy models` (it asks Antigravity's server),
`opencode models` and `grok models`, for those that are installed, and keep each answer
(or that the program isn't there) in `~/.herdr/cache/models-<program>.json`; they still
read an older `~/.herdr/cache/agy-models.json`. With the `shell` line in herdr-core's
config, every new terminal starts through `herdr-ws-resume`.
Every notification Herdr shows is also handed to `herdr-ws-notify`, and so is the
background runner's news while no window is open. It asks macOS which app is in
front (`lsappinfo`), then runs `terminal-notifier`, else `osascript`, or
`notify-send` on Linux, with the notification's title and text, and nothing when
none is installed. A click on a terminal-notifier one runs `herdr-app do` with
the toast's own action. Its switch is `~/.herdr/notify/switch`, which Settings >
Features' Desktop notifications sets through it. The launcher
reads a workspace's `BRIEF.md`, when there is one, and puts it in the
instructions of the agents started there.
Secrets keeps `~/.herdr/vault/` (`0700`): `meta.json` (each secret's name, scope,
rules and last use, never a value), `standard.enc` (Standard values, encrypted),
`usage.jsonl` (one line per use, never a value), a `.lock`, the broker's socket,
log and binary (`bin/herdr-ws-vaultd`), `vault.key` only where there's no Keychain,
for a moment the screen's `.inbox-*` handoff files, which `herdr-ws-secret ingest`
deletes, and `screen-unfinished.json` after the screen closed in the middle of a save
(which secret, its tier, what wasn't saved and when; never a value). In your login Keychain it keeps one item `herdr-ws-vault-standard` (Standard's
key) and one `dev.herdr.ws-vault.protected` item per Protected secret. Installing the
Protected broker runs `/usr/bin/swiftc` and `codesign`, writes
`~/Library/LaunchAgents/dev.herdr.ws-vaultd.plist` and loads it with `launchctl`;
Uninstall unloads it and removes the plist. `herdr-ws-secret run` makes a `0700`
folder under `$TMPDIR` for `--file` secrets and removes it when the command ends.
**Herdr on your phone** (Settings > Phone; macOS, off until you turn it on, and nothing
below happens before) keeps `~/.herdr/phone/` (`0700`): the switch, `phones.json` (your phones'
names and public keys, the removed ones too), `options.json` (Keep this Mac awake, and which workspaces are off for phones), `switched.json` (that a switch was written, what was off, and the folders each of those had), `spaces.json` (which workspace each space was in last), `state.json`, `worker.log`, a
note of keys it had to leave in the file below, that may be missing from it, or that another program's change to it was lost (`keys-kept.json`, with the times, until the page has said it), a copy
of the program that answers phones (`app/`, `line`, `serve`), its sockets (`run/`), where that copy
is updated from (`source`), the Node it last ran with (`node`), the sizes it has to give back to sessions (`fitted.json`),
Herdr's colors (`colors.json`), the version of Herdr's core it last tried out (`engine.json`), the last 100
things phones did (`did.json`: which phone, when, where and what kind, with a session's name or a spec's title,
never what was typed or written), which files with a lock phones opened, what they shared, which settings they
changed and to what (a choice, a new name, a project's name), and from when to when they looked at files, changes or conversations (`looked.json`: names and times, never what was read; 30 days), this Mac's public SSH key (`hostkey`), your `PATH` for the commit hooks of an
accepted spec and for Check again (`path`), what it read of your conversations (`history/`:
of every agent's on this Mac the title,
the first and the last question, the start of the last answer, the folders, tokens and costs, readable by
your account only; a conversation you wipe goes from there at once: only its id stays, in `wiped.ndjson`, and, while a conversation
it started, or may have started, is still there, when it was and in which folders, never a word of it), which settings phones changed, for 30 days (`sets.jsonl`: so that a press counts
once when the line drops; of the values, before and after, only fingerprints, so nothing you typed, but for a change made with
Face ID, or without it while that phone's switch is off: of that the whole signed message, in which a rule's sentence stands,
and never a text), each start of an agent from a phone in the same file for as long (which one, in which folder, and a fingerprint of the task),
that task itself until the agent has it, a minute at most (`tasks/`), the pictures phones sent to agents (`pictures/`, a folder for each phone, readable by
your account only: 30 days from when one was last sent, one that never came whole a day, a removed phone's go at once), the same message of a choice under Specs for good (`changed.jsonl`), what stood in a text before a phone
changed it, for 30 days (`before/`), whether a phone stopped asking for Face ID (in `phones.json`), a group that only
workspaces use which are off for phones, as it was typed (`spelled.json`), the checks of connected accounts that phones asked for (`checks.json`, and
`check-….out` while one runs), and its
locks (`lock`, `one`, `order.lock`, `texts.lock`, `changed.lock`, `workspaces.lock`). What Git says while it makes a
spec's worktree stands in `specruns/` until it's read, and `numbers.json` holds file paths and sums for the sessions'
model, context and cost, no text of a conversation. Turning it
on writes `~/Library/LaunchAgents/dev.herdr.ws-phone.plist` and loads it with `launchctl`, so that
program (Node) runs from then on **also with Herdr closed**, and at each login; it turns on Keep
running too. **Ports**: Herdr opens none. A phone comes in through macOS's Remote Login (SSH, port
22), which you switch on yourself in System Settings, over Tailscale (and from your home network, if
you switch that on); Herdr changes neither's settings. **`~/.ssh/authorized_keys`**: adding a phone adds a line, ending in `herdr-phone:` and an
id, that lets that phone's key start `~/.herdr/phone/line` and nothing else, from Tailscale's
addresses only (and, while a code shows, one for the code, for at most 5 minutes). If you switch on
your home network (Settings > Phone, or `herdr-ws-phone home on`; off until you do), the lines of phones you've added also
get that network's address range, only while this Mac is in it, so they get in there without Tailscale.
To know it again, Herdr keeps your router's address and hardware address in `~/.herdr/phone/home.json`.
What that costs: a lost phone you remove on Tailscale's admin page still gets in from your home network
until you remove it on this Mac. The switch leaves a line you changed by hand as it is. Emptying or
deleting that file cuts the phones off after about 10 seconds. A removed phone's
line stays and only says so. Your other lines are never touched, and a line you take out isn't put
back. When Herdr changes that file, the one from before keeps a second name in `~/.herdr/phone/keys-old/` for 10 minutes
(longer while Herdr's part for phones is off, until `herdr-ws-phone` runs again). A key that a program with that one still open
adds to it goes into the new file while Herdr has watched it all the time. After a crash or a sleep, or when another program
saved a file of its own there in the same microseconds, Settings > Phone says that a key may be missing, or that that change was lost. While on, every 3 seconds (every 30 while your home network is switched off) it asks `scutil` which networks this Mac is in, and once a minute
(every 10 seconds while a phone is connected or being added, Settings > Phone is shown, or something just went off; `pmset` also while it keeps this Mac awake)
it runs `tailscale status`, `netstat`, `dseditgroup` (whether Remote Login lets your account in) and `pmset -g batt`, and it reads `~/.herdr/settings.jsonc`;
while a phone is connected it reads the workspaces that are on for phones (their `BRIEF.md`, task
cards, specs and decisions, also in their repos, with `herdr-ws-spec` and `git`; `workspace.jsonc`, `PR.md`, the
instructions and the names in the root folder; the connected accounts' names and states in `~/.herdr/connectors`),
for a new workspace the folder names beside theirs (making one writes its `workspace.jsonc`, `AGENTS.md` and `.index`
lines), for those numbers and the mark the agents' status and settings files, a company's too,
Herdr's own files about sessions, automations and what waits, and Herdr's core over its socket, which it never starts.
While a phone looks at files, a second program (Node) lists the folders and reads the files it opens, with `git` and
`find` in macOS's `sandbox-exec`, only in the folders of workspaces that are on, their projects and those repos'
worktrees; it writes nothing there, keeps the names in memory alone and ends 10 minutes after the last look. For the
files opened last it reads your windows' own lists (`~/.config/herdr-app`, `~/.herdr/windows`).
It also reads every agent's conversations on this Mac, as History does: once right after you turn it on, also
with no phone, and then while one is connected, in a program of its own that ends
(older Codex conversations are unpacked for it, at the lowest priority, over some minutes the first time).
A conversation you open on a phone is read from its agent's own files each time (`~/.claude/projects`, `~/.codex`,
`~/.gemini/antigravity-cli/brain`, `~/.pi/agent/sessions`), in another program of its own that changes nothing, may hold up to
700 MB of memory (270 to 360 with ten conversations of over 200 MB) and ends a minute after the last question. Nothing of it, and no word you look for in it, is written down on
this Mac; `worker.log` has only its size and how long the reading took.
Once a minute, also with no phone, it asks Herdr's core which session holds which conversation (with `ps`, and
`lsof` for Codex) and notes in `~/.herdr/resume/origins` when that begins and ends, and in which workspace.
A session you open on a phone is shown there live, what you type or paste into it goes in as if typed
here, and Fit changes its size until the phone leaves. Nothing you type into a session is written down, and of Fit only
the sizes; what you ask an agent stands in its own conversation, as when you type it here, and so it can be the
last question kept in `history/`. A picture you send with it is read by the agent from `~/.herdr/phone/pictures`; its conversation may
keep a copy of its own, as of any picture it reads, and that one doesn't go after 30 days. Once a day, also with the phone part
off, Herdr takes the ones that are too old out of that folder (`herdr-ws-phone --tidy`), as long as there are any. An agent you start from a phone runs here as one from the + menu does, on its account and its
plan; its task is on its command line, where other accounts on this Mac can read it while it runs, as with any start here.
A second opinion asked from a phone runs in macOS's `sandbox-exec`, launcher and all. A setting changed on a phone changes that one value in the workspace's `workspace.jsonc`, or in
`~/.herdr/workspaces/.order.json`. With Face ID a phone also writes a workspace's instructions, `BRIEF.md` and `PR.md`,
a rule into those instructions or into the guide every agent gets (`~/.herdr/AGENTS.md`), the projects and the choices under
Specs in `workspace.jsonc`, and the build style for every workspace in `~/.herdr/settings.jsonc`. No phone is ever sent the
guide's text. Check again on a phone runs the same check as on the Mac, with `claude` on that
account (it uses a little of its plan) or `gh`, and never by itself. An answer to a spec or decision from a phone writes what the same press in Specs writes, and is kept with
its signature, a sentence or note in it included, in `~/.herdr/workspaces/<id>/decisions/signed.jsonl`. A merge, commit, push,
pull, pull request or worktree from a phone runs git and `gh` in your repo as the same press here
would, hooks included, and keeps what it did in `~/.herdr/phone/longs/` for 30 days. Before a key goes in it runs `ps` on that terminal, to see which program
is in front, and while an agent's session is open on a phone, and for 8 seconds after a phone asked about one, it
reads that session's screen, to see what's asked; none of that is kept either. After a crash it runs `stty`, to read the size a session really has. After
an update of Herdr's core the first one you open also starts `/bin/cat` in it for a moment, to see whether typing
still changes no size. A Fit that began because nobody was at the Mac runs `ioreg` every 2 seconds (whether
the screen is locked, and since when nobody touched the Mac). When a phone's connection froze, it ends
what that connection left running here: its own script and that SSH session, by their numbers.
Adding a phone runs `osascript` for the Touch ID window and reads this Mac's public SSH key (or
asks it with `ssh-keyscan` on 127.0.0.1); Keep this Mac awake runs `caffeinate`. With alerts on
(`herdr-ws-phone alerts on`; off until you do) each alert goes to Google's push service (`oauth2.googleapis.com` and
`fcm.googleapis.com`), which brings it to your phone: its text is sealed for that phone, so Google gets the phone's address for
alerts and when one comes, and nothing of what it says. Apart from that nothing is sent
anywhere but to your phones, and nothing at all of a workspace you switched off,
but for this: a workspace's root folder is shown whole, as its own settings write it, so a root that lies inside a switched-off
workspace's folder names that folder. Turning it off unloads the job and removes the plist; `herdr-ws-phone
--uninstall`, which `install.sh --uninstall` runs, also takes all its lines out of
`authorized_keys` and deletes what it read of your conversations (`~/.herdr/phone/history`), your phones' pictures
(`~/.herdr/phone/pictures`) and your phones' keys for alerts (`alerts.json`). What's left is
the rest of `~/.herdr/phone`, also what stood in your texts before a phone changed them (`before/`) and the signed
messages (`sets.jsonl`, `changed.jsonl`): move it to the Trash yourself. **Before you take the mods out by hand, run
`herdr-ws-phone --uninstall`**: without it that program and the lines stay, and your phones go on
getting in with no page to see or remove them. **Before you go back to an older version, run
`herdr-ws-phone home off`**: an older one doesn't know your home network's range in those lines and leaves it open.
With Phone on, run `herdr-ws-phone --off` before it too: Phone's part may else go on running the newer files it copied,
without saying so. Turn it on again from the older version, if that one has Phone.

Listen to a spec, once you press it (macOS, off until you turn it on), starts
Claude three times without a window: one writes the script, one compares it with
the spec, one drives your Brave through Claude in Chrome. That last one opens
aistudio.google.com in a tab of its own, sends the script there on your Google
account, has the page save the sound in `~/Downloads` as `Generated Audio <date> -
<time>.wav` and closes the tab; the sound is made small and kept in
`~/.herdr/listen/` with the script, and that file goes from Downloads to the Trash.
Stop (or turning the switch off) ends the two agents at once, gives the browser one
30 s to close its tab, and keeps what was there before.

The launcher reads `meta.json` and `~/.herdr/settings.jsonc` when it starts an agent
in a workspace, to list that workspace's secrets by name, note and rules in its
instructions (never a value, and no key or Keychain item).
Settings > Secrets writes the `vault` block of `~/.herdr/settings.jsonc`.
`herdr-ws-secret http` sends a request to the URL an agent (or you) gives it, with a
secret only to the hosts that secret allows; nothing else in Secrets uses the network.
Accounts keeps `~/.herdr/accounts.json`, each extra account's folder in
`~/.herdr/accounts/<agent>/<id>/` (links to your `~/.claude`, `~/.codex` or home
with its own sign-in files; for Antigravity a home of its own with its own
keychain, made and unlocked with macOS's `security`, and `gh` and git-over-https
shims that use your real home), `~/.herdr/accounts/on/` (which account each
terminal's agent runs on) and `~/.herdr/cache/accounts.json` (who each account is
and its top limit; never a token); while a sign-in waits, its folder holds
`.signin`, `.signin-url` (the link) and `.signin-ask`. It runs `claude auth
status|login|logout`, `codex app-server`, `codex login|logout`, `agy -p /usage`
(with a do-nothing browser shim) and agy in a herdr-core terminal of its own for
Antigravity's sign-in or to read its start banner; the code you paste goes only to
that terminal. Answering agy's trust question for an account's folder adds that
folder to agy's trusted folders. Remove moves an account's folder to
`~/.herdr/trash/`. These CLIs reach their own providers with that account's login.
Before an automation starts Claude, Codex or Antigravity, the runner reads
`~/.herdr/accounts.json`, the account folders and `~/.herdr/cache/accounts.json`, and
when the cache says that account is signed out it runs `herdr-ws-account list <agent>`
(the status commands above, no browser) once before holding the run (not for Codex, and
not again for the same hold within 30 minutes; for Codex it looks whether its home has
`auth.json` and its `config.toml`'s login store, never reading the login itself). The
Automations and Presets screens run `herdr-ws-account list --cached` when they open (it
reads those files only and asks no CLI), when `~/.herdr/accounts.json` is there.
App icon (Settings > App icon, `herdr-ws-icon`) reads the installed Herdr's own icon
(`Herdr.icns` in the app, or `herdr-app.svg` on Linux) to make its colours, keeps
your pick in `~/.herdr/app-icon/` and its pictures under `~/.config/herdr-app/data/`
(`ws-chrome/app-icon-*.png`, `ws-settings/app-icon-tiles/`). On macOS it gives the
`Herdr.app` it runs from a custom icon (Finder's `Icon\r` file and Finder info, as
Get Info's paste does; `codesign --verify` still passes, only `--deep --strict`
objects), and puts it back after an update; on Linux it rewrites the `Icon=` line of
`~/.local/share/applications/herdr-app.desktop`. Put back the original undoes both.
Skills (Settings > Skills, `herdr-ws-skills`) reads the agents' skill folders
(`~/.claude/skills`, `~/.agents/skills`, `~/.codex/skills`, `~/.pi/agent/skills`,
`~/.gemini/config/skills`, `~/.grok/skills`, `~/.config/opencode/skills`), their
plugins' and built-in skills, the `npx skills` lock file (`~/.agents/.skill-lock.json`),
`~/.herdr/agent-menu.json`, the settings each agent turns a skill off in (Claude's
`~/.claude/settings.json`, Codex's `~/.codex/config.toml`, Pi's
`~/.pi/agent/settings.json`, Antigravity's `~/.gemini/config/skills.json`, Grok's
`~/.grok/config.toml`, OpenCode's `~/.config/opencode/opencode.json`) and, for its
repo view, the shown workspace's repos' `.claude/skills`, `.agents/skills`,
`.pi/skills` and `.codex/skills`. It runs no agent: whether one is installed is
whether its program is on the PATH. When you share, fix or add a skill it makes
links in `~/.agents/skills` and `~/.claude/skills` (or in the repo), moves a skill
folder out of `~/.codex/skills` into `~/.agents/skills` (and rewrites the
`[[skills.config]] path` lines that named it in Codex's config), moves a skill's
`backups/` to `~/.herdr/skill-backups/`, and moves a duplicate copy to
`~/.herdr/trash` (on to the Trash with your next change; it never deletes a
folder, only links). Removing a skill does the same with its own folder,
leaves a folder in a skills repo alone, and takes the skill's entry out of the
`npx skills` lock file. It keeps `~/.herdr/skills.json`
(skills marked Claude only), `~/.herdr/skills-undo.json` (what Undo puts back) and
`~/.herdr/skills.lock` while it writes.

Empty spaces: so a space never closes with its last terminal, the tab bar adds one
hidden tab (`ws-empty-space`) to each space of this computer. It's saved with the
space in Herdr's layout like any tab, so in another layout (Herdr's `main`, or a
second window on another one) each space shows one more blank "Empty space" tab.
The runner closes the Automations space it made for a workspace's runs once that
holds nothing but this tab, and never a space you made. `install.sh --uninstall`
closes these tabs, with Herdr running, in every space that has other tabs (the
Windows uninstall, `install.ps1 -Uninstall`, doesn't yet); a space
left with nothing but its hidden tab keeps it until you close the space. Taking the
mods out by hand leaves them all.

Specs, only in a workspace whose `workspace.jsonc` has a `decisions` block (and
while Specs is on in Settings > Experimental): `herdr-ws-spec` reads the decision files
in each repo's decisions folder (`docs/adr` unless `decisions.folders` says) and in
the workspace's own folder, and runs git (`rev-parse`, `worktree list`, `diff`,
`status`, `log`, and `add`/`commit` only in a checkout on a `decision/…` or
`decisions/…` branch), `gh pr diff` for `check --pr` and `gh pr view` for `review
--pr` (the pull request's branch). It writes a decision file
for `herdr-ws-spec new` (an agent's proposal), and otherwise only for Accept, Decline
and Reopen (the status, and who and when; accepting a replacement also marks the one
it retires as replaced) and for a spec's Withdraw…, Put it back, Keep it and Take out (the
status of the decisions it brought, and of the one that comes back in force), `.herdr.json`
beside the decisions (paths and who accepted), `workspace.jsonc` for Turn on (only
the `decisions` block added) and for the gear's Keep new decisions, Who accepts and Build style in
Specs (`herdr-ws-spec set`, `"buildStyle"` for the last: only that key of the block, comments kept; Same as every workspace takes it out),
`"specs": { "buildStyle" }` in `~/.herdr/settings.jsonc` for Build style for every workspace (`set style … --every`, comments and other keys kept), a workspace's own agent picks
(`"agents"` in the block, `herdr-ws-spec set agent`), `"on": false` in
the block for Turn Specs off (`herdr-ws-spec off`), `automations/decisions-review.md` when its box is
ticked or the gear's review switch adds it, and that file's `enabled:` line when the switch turns it off or on,
a lock beside `workspace.jsonc` (`.workspace.jsonc.lock`) while one of these writes (and
`.workspace.jsonc.lock.takeover` for a moment while a lock left by a killed write is taken back), and while `new` takes the next number a lock file beside the decisions
(`.ADR-0008.lock`, gone once the file is written); its own state is
`~/.herdr/workspaces/<id>/decisions/` (`reviews.jsonl`, `.seen.json`, and
`told.jsonl`, the answers it appends for a waiting agent). It reaches the network only through `gh`. The Specs
screen counts the decision files in each repo's default folder once while Specs is
off there (the off screen), runs `herdr-ws-spec` for everything else (`check
--terminal` for the pane beside a terminal) and `gh pr list --head` for a decision's
own branch. Only the full-size screen reads by itself, while it's the one shown and
its window visible: the list every 30 seconds and a scan of the repos' worktrees once
a minute. A Specs tab, pane or beside pane reads when it opens, after your presses,
when the workspace's `decisions/` folder changes, and on Refresh. `herdr-ws-agent` runs `herdr-ws-spec agent-block` at each
start (it reads `~/.agents/skills/decision/SKILL.md` or
`~/.claude/skills/decision/SKILL.md` to know whether to name the skill), and the board `herdr-ws-spec titles` for cards that name `adrs:`. Record a
decision and the starting steps make git worktrees (`decision/<slug>`,
`decisions/found`, `decisions/covers`) where Herdr's worktree menu puts them and
start the `decision` preset there; the Agent picker writes `"decision"` in
`~/.herdr/settings.jsonc`. The switcher reads `reviews.jsonl` and `told.jsonl`
(which only `herdr-ws-spec` writes), appends what became of each answer to
`told-done.jsonl` beside it, types an answer into the waiting agent with `hc send` (or
adds a dated line under `## Notes` on its card when it has ended), and puts a
review's Goes against in the bell.

For specs (the same switches): `herdr-ws-spec` reads `docs/specs/*/spec.md` in each
repo's checkouts and the workspace's specs and documents folders (`specs` and `docs`
beside its decisions folder unless the block says), and writes spec files (`spec new`,
`propose`, your accept and decline, and your answers to a round, `spec answer`: one
`Answer (in Specs, …)` line under each question, nothing else, never committed), the spec's one card in the
workspace's `tasks/` (`spec cards`: its `spec:` line and its `## Slices` table), `decisions/.specs.json`, `told.jsonl` and
`reviews.jsonl` in the workspace's folder, with `add`/`commit` only on a `spec/…`
branch; it reads `~/.herdr/runner/prs.json` for the slices' pull requests.
Your Withdraw… (`spec withdraw`, `put-back`, `settle`) writes the spec's status and day, its
decisions' statuses and a dated line on its card; it asks `hc` who builds the spec and closes the
agents you saw, with their helpers (`hc kill`); with the box ticked it moves the card to the Trash.
To read the code for a decision, Specs starts the `decision` preset in a tab. Your Delete…
(`spec delete`) moves the spec's folder to the Trash with `trash` or `gio trash` (else into
`~/.herdr/trash`), adds a closing line to `reviews.jsonl` and `told.jsonl`, takes the spec out of
`.specs.json` and `.seen.json`, removes its diagrams' rendered pages, turns its card's `spec:` into
`deleted_spec:` and closes an agent still reading for it. None of them changes code, a branch or a pull request.
`agent-block` also reads `~/.agents/skills/spec/SKILL.md` or
`~/.claude/skills/spec/SKILL.md`, the `specify` key in `workspace.jsonc`, and the
vault's `meta.json` (names only, never a value) to know whether the Specify secret is
there. The Specs screen runs `herdr-ws-spec spec …` and `docs`; Start a spec, Recheck
and Carry on make a git worktree (`spec/<slug>`, `spec/<slug>-recheck`) or a tab at the
root and start the `spec` preset (the Agent picker writes `"spec"` in
`~/.herdr/settings.jsonc`); Add documents… opens the system file picker and copies
the picked files into the documents folder with `mkdir -p` and `cp -n` (PowerShell's
`New-Item` and `Copy-Item` on Windows). `herdr-ws-spec spec new` in a repo checkout
that isn't on a `spec/` branch makes `spec/<slug>` in a new worktree (where the
worktree menu puts them) and writes the spec there. The switcher runs `herdr-ws-spec spec list`
and `spec show` when a quoted document changes, at least every 10 minutes, in each
workspace with Specs on, and remembers gone quotes in `~/.herdr/notifications.json`.
The board reads `herdr-ws-spec status` and `spec show` for a card's Specs lines, and
for Build N slices… on a parent card. Its Start starts the picked agent in the
workspace's root through the board's own Start, as the parent card's agent, and once
that agent has started the board writes who was picked as `"build"` in
`~/.herdr/settings.jsonc` (your comments kept). Build together… for cards
selected on the board makes a new group card in the workspace's `tasks/`
(`group-<slug>.md` with `kind: group`, named after the group, never over a file that
exists, and no ticket id used) and writes `parent: <its id>` into each selected card's
file, each over the text it just read (over a `parent:` naming a card that isn't on
the board too); then it starts the picked
agent the same way, as that new card's agent. A builder that didn't start adds a
line under the new card's `## Notes`. When no card could be put under it, the new
card goes to the Trash the way Delete moves a card. A new card's id (New task,
Take, Build together…, Notes' Move to the board, an automation's card and
`herdr-ws-spec spec cards`) reads each card's `parent:` line, so it never reuses
the id of a deleted card that others still name. `herdr-ws-spec spec cards` writes
a spec's slices as rows of one card's `## Slices` table (a card it finds, or a new one
in `tasks/`), never a card per slice. `herdr-ws-spec spec start` and `spec done`
(run by the agent building a slice) write the slice's row (Status, Branch, Terminal,
Started) and the spec card's `status:` and `branch:` lines, in one write over the
text just read, under the same lock in `tasks/`, also for several slices at once
(`spec start <id> S1 S2`, `spec done <id> --all`), where one refused slice writes
nothing; `spec review <id> --batch <file>` appends a review's answers to
`reviews.jsonl` in one write (a failure case's, `spec review <id> F<n>`, goes there too); `spec start` runs `hc get` on the
row's terminal to know whether its agent is still there, reads the folder's branch
with `git`, and runs `spec cards`' own steps when the spec has no card or the slice
no row yet. `herdr-ws-spec spec sync` (run by an agent or by you) reaches GitHub
through `gh` (`gh pr list --head <branch> --state all` and `gh pr view`, in each
row's repo folder, with your gh login), runs `git rev-list` there for commits after
a merged head, and with `--apply` writes the card's rows and `status:` the same way,
in one write under that lock; when GitHub can't be read it writes nothing. The board and its task dialog, moving a spec card to the last column,
set its rows' Status there in the same write; the pull request watch, on a merge,
reads the branch's pull requests with `gh pr list` and runs `git rev-list` in the
row's repo, then sets the merged pull request's rows by `spec sync`'s rule (rows
still in Doing too, unless held back), and the card once every slice of the spec has a row there (it
reads the spec's file, `spec.md` in the workspace's specs folder or the repo's `docs/specs`, for its slice ids;
with Specs off, which it reads from `workspace.jsonc` and `~/.herdr/settings.jsonc`, or no `spec:` line, once every row is there). A row's click on
the board opens Specs on that spec (shared `workspaces.specs.open`). Specs reads the board's card files to count
Build N slices… on the spec's card, runs `herdr-ws-spec spec cards --me` for Add to board, and
asks the board (shared state) to open its start dialog on that card. With the Specs experiment on, the board's
start dialog also runs `herdr-ws-spec status` (when it opens and at Start) to read
a workspace's own pick of who builds, and saves one made there with
`herdr-ws-spec set agent build`, which writes `"agents": { "build": … }` in that
workspace's `workspace.jsonc`. The dialog's Run on (another agent, model or effort for the build) offers each
agent's models as the Presets screen does: it reads the lists kept in `~/.herdr/cache/` and `~/.codex/config.toml`,
and, when it's opened and a list is a day old, runs that agent's own command that prints its models.

For maps (Specs > Maps, the same switches): `herdr-ws-spec map engine install`
(Install Archify) reads `api.github.com` for the latest release of
[Archify](https://github.com/tt-a1i/archify) and downloads its `archify.zip` from
GitHub's releases (checked against GitHub's sha256, unpacked by Node in a staging
folder, moved into place); it writes `~/.herdr/maps/` (`archify/`, `archify.json`,
a short-lived `.install.lock`), runs no npm and writes no skills folder, and
`engine uninstall` removes `~/.herdr/maps/archify` alone. `map list` and `show` read
the Archify architecture files in the workspace's maps folder and each repo's
`docs/maps`, and the JSON beside each spec.md, and run `git` reads (`rev-list
--count`, `cat-file`, `ls-files`, `remote get-url origin`). `map render` and `open`
(Open in browser, also for a spec's diagram with `--spec`) run `node` on Archify, with
its update check off (no network), and write only
`~/.herdr/workspaces/<id>/maps/.rendered/`, never a map, a spec or a repo; `open`
hands the page to your browser (`open`, `xdg-open`, `cmd /c start`). Make a map,
Update map and Visualize changes make git worktrees on `maps/…` or
`spec/<slug>-visual` branches (main's checkout untouched) and start the `spec`
preset's agent, which writes the maps or diagrams there.

`herdr-ws-browser` keeps `~/.herdr/browser/` (`0700`): `bin/lightpanda`, which
`engine install` downloads from Lightpanda's GitHub releases (checked against
GitHub's sha256; `engine uninstall` removes it), and `sessions/`, each live
session's `<name>.json` (its page, profile, pids and the names of any `-H`
headers, never a value), its two `0600` sockets and a log, all removed when it
ends (the log stays an hour after a crash). A profile in use has a `<name>.lock`
beside it. Each session runs `node` and its own `lightpanda serve` (telemetry off,
on a Unix socket only you can open), stopped by its pid. A workspace profile is
`~/.herdr/workspaces/<id>/browser/<name>.json` (`0600`): the cookies and
localStorage it kept, until `herdr-ws-browser profile reset <name>`. A session
goes to the URLs an agent opens and whatever those pages load, as any browser
does, with nothing of yours unless it has a profile. Settings > Browser runs
`herdr-ws-browser` (`engine status`, `list --all` and `profile list --all`, which
reads every workspace's `browser/` folder, every 10 seconds while it's shown;
`engine install|uninstall`, `close` and `profile reset` when you press them). An
`open` with `{{secret:NAME}}` in `-H` reads Secrets as `herdr-ws-secret http` does
(`~/.herdr/vault/meta.json`, and in the session's process the Standard value and
the vault's key), and notes the use there (`meta.json`'s last use, a line in
`usage.jsonl`); the value stays in that process's memory. Settings > Browser's
Add cookies… (the Secrets mod's dialog) hands a paste to Secrets through the
same `.inbox-*` file and `herdr-ws-secret ingest` as the Secrets screen, then
runs `herdr-ws-browser profile link` (and `profile unlink` for Remove);
Paste from clipboard runs `pbpaste` (`wl-paste`, `xclip` or PowerShell
elsewhere) and keeps what it reads in the dialog only. So does a secret linked
with `cookies set --secret` or `profile link`, which a workspace profile's file
names with its host (`"secrets"`), and `profile list` reads `meta.json` for each
link's state. The
launcher looks for Lightpanda (`HERDR_BROWSER_BIN`, `~/.herdr/browser/bin/`,
`PATH`) and, when `~/.herdr/settings.jsonc` names `"browser"`, reads it with `node`.
Besides that, these use the network: GitHub automations (`gh api` with your login, every
2 minutes per watched repo), cards with a `pr:` or `branch:` line (`gh pr view`
with your login, every minute per open pull request; Mark ready on a card or in its task dialog, on a click,
runs `gh pr ready <its link>`, which takes it out of draft on GitHub), Merge… on a Worktrees row or a card (`gh pr view`
and `gh repo view` as its dialog opens, and `gh pr merge` only when you press Merge there), the board's GitHub view
(`gh api graphql` and `gh project list` with your login: the linked project board
when its last read is over 10 minutes old and the view is open, and the items you
took every 5 minutes; it only reads, writes the board's link into `workspace.jsonc`
and keeps the board as last read in `~/.herdr/cache/github-boards/`), and the Automations screen's Draft it and Change it,
which run `claude -p` with your Claude login and no tools (or, as Settings >
Automations' Drafter says, `codex exec` read-only and ephemeral, `agy -p` with a
do-nothing browser shim, or `pi -p` with no tools or session, each with its own
login). That sends that CLI's provider your words, the workspace's name, root,
folder names, GitHub repos, presets and automation names, and, for a change, the
automation as it stands. And the update check: the switcher makes one
read-only request to `https://github.com/madtocc/herdr-workspaces/releases/latest`
with `curl` (a HEAD, no login, not following the redirect: its address names the
latest release), shortly after Herdr starts and every 4 hours, and when you press
Check now in Settings > Updates; it reads `mods/ws-switcher/VERSION` to compare.
Turn the automatic look off with Settings > Updates' "Check for Workspaces
updates automatically", which writes `"updates": { "check": false }` into
`~/.herdr/settings.jsonc`. Copy update command there runs the clipboard command
(`pbcopy`, `wl-copy`, `xclip` or PowerShell).

Built for Herdr 0.1.14; `ws-spaces`, `ws-agents`, `ws-tabs`, `ws-new-menu` and
`ws-chrome` are copies of that version's `spaces`, `agents`, `tabs`, `new-menu`
and `workspace-chrome`. `ws-toast` and `ws-status` are copies of 0.1.16's `toast`
and `workspace-status`, and `ws-pane` of 0.1.18's `pane`. The Settings window's
pages are drawn as Herdr 0.1.19 draws its own; on an older Herdr they still work,
in a newer look than Herdr's own pages beside them.

## Updating

`CHANGELOG.md` lists what changed in each version, and your copy says which
one you have in `~/.config/herdr-app/mods/ws-switcher/VERSION` (none: older
than 0.1.0's notes, so read them all). Workspaces looks for a newer release by
itself, shortly after Herdr starts and every 4 hours: when there is one, the
sidebar's Settings gets a blue dot, and Settings > Updates shows it under
Herdr's own, with What's new, Check now and Copy update command (the
installer's one line, to run in a terminal). To hear about new versions by
mail too, watch the repo on GitHub for releases (Watch → Custom → Releases).

- **You used the installer:** run the same line again (see Install). It
  replaces what changed and adds what's new.
- **You copied the files as they are:** copy `layouts/workspaces.json` and the
  twenty-six folders in `mods/` again, and do what the new versions' notes say
  (a new script to link, say). Your workspaces, tasks, presets and automations
  live elsewhere and aren't touched.
- **You or your agent changed them:** tell your agent "apply what's in this
  repo's `CHANGELOG.md` after version <yours>, keeping my changes", with
  `RECIPE.md` for the details of each one.

## License

Apache License 2.0. `ws-spaces`, `ws-agents`, `ws-tabs`, `ws-new-menu`,
`ws-chrome`, `ws-toast`, `ws-status` and `ws-pane` are modified copies of Herdr's own mods, also Apache 2.0; see `NOTICE`.

## Working on it

`AGENTS.md` is the short checklist for a change (for you or your agent), and
`sh scripts/check.sh` checks copied files (`scripts/copies.txt`), shared keys,
syntax, pure modules, examples and drawings offline, draws every
mod and presses each control it opens with (`scripts/check-screens.mjs`), and
runs the tests in `tests/`.

`node scripts/drive.mjs ws-worktrees` draws a screen's own code with no window
and no Herdr, and lists what can be pressed on it; `press <id>`, `type <id>
<text>` and `key <name>` run its handlers and list what they ask for (a
program, a file, a dialog) without doing it. It shows two demo workspaces, or
what a `--state` file says. The tests are written with the same thing, and the
`verify` skill (`.claude/skills`, `.agents/skills`) has Claude Code and Codex
press what they changed here.

Edit the live files in `~/.config/herdr-app`, then copy them here with
`scripts/sync-from-home.sh`.

Every change people would notice gets a line under `## [Unreleased]` in
`CHANGELOG.md`, in the same commit. `scripts/release.sh <version>` turns that
into a version (the middle number for anything new, the last for fixes only),
writes `VERSION`, commits and tags it; `--publish` also pushes and makes the
GitHub release from those notes.

The pictures are drawn, not screenshots: `preview.png` from
`mods/ws-switcher/preview.svg` (also the picture in Herdr's layout settings), and
the ones in `previews/` from the `preview*.svg` beside each mod. Edit the live
drawing, sync, and run `scripts/render-preview.sh`.

To try a change without touching your own window, `scripts/sandbox.sh up`
opens a second Herdr with its own core, home and two demo workspaces under
`/tmp/herdr-ws-sandbox` (an agent gets one named for itself, and is refused in
another agent's), running copies of the live mods. `sandbox.sh drive
<mod> press <id> --shot <file.png>` takes `scripts/drive.mjs`'s steps on its
real window, with this checkout's mods, and saves a picture; `drive --compare`
lists what the two show differently. `sandbox.sh app …`
and `sandbox.sh hc …` talk to it, `sync` copies the live mods in again, and
`down` ends and deletes it. Agents and `gh` aren't signed in there: Claude
stops at its first-run question, which is enough to see a run start.
