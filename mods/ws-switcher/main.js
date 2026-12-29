// Workspaces: named groups of spaces, each a folder of repos. A workspace is
// ~/.herdr/workspaces/<id>/workspace.jsonc (name, color, root, folders) plus the
// AGENTS.md its agents are told (bin/herdr-ws-agent adds it on launch).
// This block sits above the spaces list and shows the chosen workspace; a click on
// its name opens the switcher (workspaces only, a filter box over them: filterfacts.js), the gear beside it the workspace
// menu (the shown workspace's files, folders and actions; on the narrow rail, a
// right-click on its mark). `ws-spaces` and `ws-agents` show only that workspace's
// spaces and agents. While the shown workspace has no spaces, it shows the layout's
// empty block (another copy of this mod, props.empty) in place of the work column,
// which would otherwise show some other workspace's space (coverWork()).
// The workspace menu's Workspace settings… (and a workspace's right-click's) opens ws-spaces' dialog for that
// workspace; Scratch and All spaces keep their Edit … settings / workspaces folder row.
//
// Files it writes: ~/.herdr/workspaces/.index (the workspaces' folders, for
// bin/herdr-ws-agent) and, from "New workspace…", a new workspace's
// two files. It runs your editor (or the system's opener) from "Edit".
//
// Shared state, read by ws-spaces and ws-agents too:
//   workspaces.defs      the parsed configs
//   workspaces.active    the chosen workspace's id, null for every space
//   workspaces.assigned  space id -> workspace id (false: kept out of all of them)
//   workspaces.last      workspace id -> the space last shown in it
//   workspaces.windows   { at, held: { [workspace id]: { key, pending } } }: the workspaces other Herdr windows show
//                        (windows.js, written by this sidebar copy every 5 s): choose() brings that window forward
//                        instead of switching, and the switcher's rows draw a window glyph after their names
//   workspaces.window.ask  [{ id, action: "open" | "raise", ws, go?, at }]: the switcher's popup asks this sidebar copy to open
//                        a workspace in a window of its own (Open in New Window) or bring its window forward, each id once;
//                        go (Needs you, the status bar, the spaces and agents lists): a destination that window opens once
//   workspaces.window.main  (in a workspace window) the first window's app home, whose settings.json it follows
//   workspaces.create    a time: the menu asks this block to make a workspace
//   workspaces.scratch   { at, name? }: the New scratch space dialog asks this block for a scratch space (scratch.js)
//   workspaces.scratch.folders  the Scratch workspace's folders, newest first, for the menu and ws-spaces
//   workspaces.scratch.state    folder -> { kept } | { trashAt } | { empty } | { used }: what each waits for, so its row
//                        in the menu says "kept" or "5 days left" (scratch.js scratchWhen())
//   workspaces.scratch.keep     { <folder name>: { keep, at } }: a scratch folder row's Keep or Don't keep, asked of
//                        this block by the menu popup (works with the sidebar hidden after start, where a mod
//                        command is refused); each name's newest ask is done once (requests())
//   workspaces.switcher.menu    { overlay, at, which } or { overlay: null, closedAt, which }: the switcher (which:
//                        "switcher", the name's popup) or the workspace menu ("gear", the gear's) is open, so that
//                        button's click closes it, the other's closes it and opens its own, and no tooltip is drawn
//                        over it (no which: the switcher, from an older build)
//   workspaces.switcher.alive   { at }: this sidebar copy is running (refreshed every 5 s). A screen that asks it to do
//                        something treats it as away when the key is missing or older than 15 s, and says so
//   workspaces.board, workspaces.worktrees, workspaces.notes  { id, at }: ask this block to show that workspace's
//                        Board, Worktrees or Notes full size (nothing in the package sets them now; kept for scripts)
//   workspaces.history   { id, at }: the same for History; with no id, History for All spaces
// Not this block's: ws-history's own, between its copies (its right-click menu and Wipe dialog are copies of their own).
//   workspaces.history.act    { from, key, action, terminal, at }: the menu asks the History it was opened from to resume or go to a row
//   workspaces.history.wiped  { keys, at }: what History's Wipe took; every History reads again
//   workspaces.agents.restores  { [backup folder name]: { state: running | done | failed, why, again, title, at } }: a wipe's
//                        Put it back, as ws-agents ran it (`ws-agents.restore/…`), kept by its trash folder's key for the toast and the bell
//   workspaces.agents.alive  { at }: ws-agents' list copies are there to take a Put it back press (refreshed every 5 s)
//   workspaces.agents.undrawn  [address]: the shown workspace's agents ws-agents has no place for now (past a long list's drawn rows; not one folded away), so the tab bar keeps their tabs with Hide agent tabs (written when it changes)
//   workspaces.agents.titles  { [address]: title }: this computer's Antigravity agents' conversation titles (ws-agents' stats.js: Antigravity's own title, else the first thing asked), for their rows and tabs while nobody named the tab (written when they change)
//   workspaces.agents.stats  { [address]: { app, name, effort, used, size, pct, compactions, detail } }: this computer's agents' model and context numbers (ws-agents, from its stats.js reads), for each agent pane's header (ws-pane); {} while Agent numbers is off (written when they change)
//   workspaces.folder.open  { path, at }: the workspace menu's (gear's) "Edit … settings" asks this sidebar copy to open a workspace's folder
//   workspaces.wsfile.open  { ws, which: "instructions" | "brief", at }: the workspace menu's (gear's) Instructions and Brief rows ask
//                        this sidebar copy to open that workspace's AGENTS.md or BRIEF.md floating, in a window over
//                        the layout (made first when missing: rulesfacts.js, openWsFile(), floatfile.js)
//   workspaces.board.start  { owner, file, worktree, over, at }: ws-board's Start with… dialog asks the board
//                        copy that opened it (owner) to start a card with another agent, folder or first message
//   workspaces.board.added  { ws, id, at }: ws-board's task dialog added that card; the board empties a search that would hide it
//   workspaces.board.closed <ms>: ws-board's task dialog just saved or deleted, or ws-changes' Merge dialog closed; the board ignores a click under it for 500 ms
//   workspaces.board.build  { ws, file, spec: { id, title, file }, at, taken? }: Specs' Build N slices… asks that
//                        workspace's board to open its start dialog on the spec's one card (file); the board copy
//                        that takes it marks it taken (ws-board buildAsked(), within 15 s)
//   workspaces.worktrees.changed <ms>: Worktrees just removed worktrees; every Worktrees copy reads again
//   workspaces.board.mark   { [url]: { state: "ask"|"marking"|"ready"|"failed", at, owner?, number?, seen? } }: ws-board's Mark ready
//                        marks (markfacts.js): the task dialog asks its board copy (owner) to run gh pr ready; "ready" says
//                        "Ready" on the pull request's chip until the switcher's next read of it, 3 minutes at most
//   Views (ws-tabs' view tabs, always in the bar, and its Views menu): Changes and Files belong to a space,
//   Board, Notes, Worktrees, History and Specs to a workspace. Each opens full size (the layout's block
//   `screen-<view>`, in place of the terminals) or beside the shown tab's terminals as a pane.
//   workspaces.screens, workspaces.screens.space: gone (the views opened full size before, the tab bar's
//                        pins); this block clears what an older build left there once when it starts
//   workspaces.panel, workspaces.beside: gone (the old Expand's state and an older beside ask); ws-tabs clears
//                        what an older build left there (undoPanel())
//   workspaces.screen    { ws, space?, folder?, unpin?, asking?, screen, at } or null: the view shown in place of the tabs (space: a space's
//                        view's space). Anyone sets it (ws-tabs' pills; null from ws-spaces and ws-agents when a
//                        space or agent is clicked); this block shows it (coverWork()). folder: Files or Changes pinned
//                        to a project's folder (ws-spaces' Projects); with space null it's a workspace with no space
//                        of its own (covered), kept while it has none (screen()). The full-size Files and Changes keep
//                        folder true to what they show: ↩ (or Back and Forward at the checkout) takes it away, a
//                        Cancel over unsaved edits puts back what is still shown, and a copy that comes into view
//                        pinned writes the folder it shows. unpin: ws-tabs' Back or Forward at a
//                        space's own checkout; the copy pinned to a folder goes back to it, once per `at`.
//                        asking: Files' Save, Discard or Cancel is up over a move to another folder, which the
//                        screen already names: ws-tabs takes it for no place until it's answered
//   workspaces.covered   true while the shown space isn't the shown workspace's (it has none)
//   workspaces.view      [{ id, key, beside, toggle, move, at }]: the tab bar (its view tabs and their right-click,
//                        its Views menu, keys, a view tab's right-click) asks this block to open a view in the shown space and workspace (openView();
//                        a short list, each id done once: beside.js drainAsks, ws-tabs' views.js pushAsk):
//                        full size (toggle: back to the terminals when it's the one shown) or beside (move: the one
//                        shown full size goes back to the terminals once it's a pane; so does any shown one). A drop or a pane header's split picker also
//                        says where: targetPane with edge ("left" | "right" | "top" | "bottom") or direction, targetTab,
//                        closePane (a view pane dragged there closes once the new one is open); popout: full size, and
//                        closePane closes (a view pane's Pop out)
//   workspaces.follow    tab id -> pane id: the terminal Changes and Files opened as panes in that tab follow
//                        (ws-changes and ws-files write it)
//   workspaces.files.open    [{ id, path, isDir, line?, col?, on?, space?, tab?, placement, root?, move?, ws?, at }]: a file or folder to
//                        open in Files (ws-files' link.js on a Cmd-click in a terminal, Changes' Open in Files,
//                        Settings' Herdr guide, Open file (ws-open, Cmd+O), a floating editor's Open in Files; a list like workspaces.view, each id done
//                        once: openFiles()). root: the folder to show it in when it isn't under the one Files follows.
//                        pin (a Projects row): pinned to that folder; with no space, full size all the same.
//                        placement "window": Files as a window floating over the terminals (floatfile.js openBrowser,
//                        one window: opened again in its place), with or without a space; "beside": beside the
//                        terminal in its tab (that tab's Files pane if it has one), full size on another machine's
//                        space, in a dialog when there's no space to open it in; "full": full size. move: a Files
//                        copy moving itself to that placement (its buttons, Float as window): the id of what it hands
//                        over (its folder, file, cursor and draft), passed on in the target or the window's props
//                        ws (ws-tabs' Back and Forward): only while that workspace is shown, else dropped
//   workspaces.files.target  { id, scope: "screen" | "tab" | "pane", space?, tab?, pane?, path, isDir, line, col, on, root, move?, pin?, at }:
//                        which Files copy opens it (ws-files takes it, marking it taken); one at a time. pin (a
//                        Projects row's folder): Files pins to that folder, with ↩ back, even inside the one it follows
//   workspaces.projects  { ws, rows: [{ path, label, common }] }: the shown workspace's Projects list (ws-spaces writes it
//                        when it changes; common: the project's git common dir), for ws-agents' project names and Grouped by project
//   workspaces.projects.ask  [{ id, action: "add" | "choose" | "remove" | "pull" | "refresh", ws, path?, at }]: the Projects
//                        popups (the +'s menu, a project's right-click menu) ask ws-spaces' list copy, which does each id once
//   workspaces.changes.open    [{ id, path, placement: "full" | "beside", ws?, at }]: a folder to pin Changes to (a Projects row
//                        while Changes is shown full size, ws-spaces; ws-tabs' Back and Forward); a list like
//                        workspaces.files.open (openChanges()). ws: only while that workspace is shown (Back and Forward)
//   workspaces.changes.target  { id, scope: "screen" | "tab" | "pane", space?, tab?, pane?, path, on, at }: which Changes
//                        copy pins to it (ws-changes takes it, marking it taken), with ↩ back to the followed checkout
//   workspaces.files.place   { id, space, to: "window", at }: Float as window (a view tab's right-click) while Files is
//                        shown full size in that space: that copy floats itself, handing over what it shows (openView())
//   workspaces.files.floating  { [overlay id]: { key, path, at } }: the files open floating in a window (Files' one-file
//                        editor, ws-files props.single), renewed every 5 s by each window's copy (floatfacts.js); an
//                        opener brings the window showing a file forward instead of opening a second (floatfile.js)
//   workspaces.files.stamps  { [owner + file]: { owner, path, event: "save" | "close", saved, to, at } }: each save and
//                        close in Files' one-file editor (floatfacts.js withStamp, kept 30 s); the dialog that asked
//                        (owner) takes the keyboard back and reads again, a view showing the file reads again
//                        (ws-settings, ws-specs, ws-changes' PR dialog)
//   workspaces.files.recent  [{ path, on, root, at }], newest first: the files Files opened lately (20 per folder it
//                        showed, 200 in all; filesfacts.js rememberRecent), which Open file lists while its box is empty
//   workspaces.files.prefs   { byExt, last }: Files' Open with… memory (~/.herdr/files-prefs.json), so every copy follows a pick
//   workspaces.files.changed  { id, kind: "rename" | "trash", from, to?, on, at, by }: a Files copy renamed, moved or
//                        trashed a file; every other copy's open file follows it (followChange(); a trashed one closes)
//   workspaces.beside.panes  pane id -> { ws, screen }: the views this block opened as panes (nothing else tells them
//                        from a pane split in by hand; beside.js). Closed when the view's add-on is turned off;
//                        an entry goes once its pane has been gone a while (followBeside())
//   Drag and drop (ws-tabs' dragfacts.js; a copy in ws-pane and ws-agents):
//   workspaces.drag      { id, kind: "tab" | "pill" | "pane" | "agent", label, icon, tint, tabId?, paneId?, terminal?,
//                        key?, spaceId?, pos, at } or null (pos: the pointer when it started, layout px): a drag under way, set once by the mod it started in (the tab bar,
//                        a pane's header, the Agents list); ws-tabs' drag overlay draws it and clears it on release
//   workspaces.pane.bounds  pane id -> { tab, x, y, w, h }: where each pane's header is (layout px), written by ws-pane
//                        only when one moved by more than half a pixel; the overlay rebuilds the panes' boxes from it
//   workspaces.pane.menu    { overlay, which: "<pane>:<right|down>", at } or { overlay: null, which, closedAt }: a pane
//                        header's split picker is open, so its button's click closes it and its tooltip stays off
//   workspaces.move      [{ id, terminal, place: "beside" | "tab", pane?, edge?, index?, space?, name?, at }]: live
//                        terminals to move (the overlay's drops, a pane's Pop out, the picker's Move tab here); ws-tabs'
//                        main copy does each once, in order (terminal.park, then terminal.keep)
//   workspaces.terminal.ask    [{ id, action: "toggle" | "open" | "hide" | "focus" | "start" | "close" | "rename" | "move" |
//                        "expand", terminal?, folder?, pick?, name?, argv?, labels?, at }]: the status bar's Terminal,
//                        "ws-tabs.terminal", the bottom panel's header (ws-terminal), an agent's row in ws-agents and a run
//                        button's tab ask ws-tabs' main copy to open, hide, start, close, rename, move or expand the bottom
//                        terminal panel or show one of its tabs (its drawer.js does each once, in order)
//   workspaces.terminal.state  { open, expanded, bucket, active, count, running, failed, dots }: the bottom terminal panel as
//                        ws-tabs' main copy last saw it (written when it changes; running and failed: a run button's tab
//                        in this workspace's panel, dots: { terminal: "running" | "failed" } of them), for the status bar's
//                        Terminal and the panel's header
//   workspaces.launch    { workspace, name, task, split?: { pane, direction }, folder?, at }: ws-presets' Start asks this block to
//                        start a preset (split: beside that pane, from a pane header's split picker; folder: in that
//                        folder, from a Projects row's or the empty workspace's Start agent…). Or
//                        { workspace, name: "reviewer", run: { id, word? }, at }: Investigate on a failed automation run (the
//                        bell, History) asks for a reviewer told about that run: this block writes its first message
//                        from its own run record (runfacts.js investigateTask; word: what History showed, used only
//                        where the record has no outcome) and starts it in the run's workspace (investigate(); one
//                        start per run within 5 s)
//   workspaces.presets   { global: [...], workspaces: { id: [...] } }: the agent presets this block (or the background
//                        runner) read from the templates folder and each workspace's agents/ folder (loadPresets()),
//                        for ws-presets, ws-agents, ws-new-menu and the board's Start dialogs
//   workspaces.launcher  true when herdr-ws-agent is on PATH (loadPresets()): presets and Hand off start through it
//   workspaces.order     { order, folded, scratchFolded, hidden, hiddenFolded, recent, left }: the menu's order, folded groups,
//                        hidden workspaces, the ones visited last and when each was left (arrange.js, hiddenwsfacts.js,
//                        activefacts.js, ~/.herdr/workspaces/.order.json); this block puts the shown workspace first in
//                        recent and notes when the one before it was left (recordVisit())
//   workspaces.arrange   { order?, folded?, scratchFolded?, hidden?, hiddenFolded?, groups?: { id: group or null }, moved?, from?, at }: the
//                        menu asks this block to save a drag, a fold, a Hide or Unhide or a workspace's group (applyArrange(); moved: the
//                        row a drag dropped and where, ordermerge.js movedBy(); from: the workspaces.order it was made from);
//                        ws-spaces' Workspace settings asks it after saving a group (projfacts.js groupAsk())
//   workspaces.quick     [{ key: "prev" | "next-active", id, at }]: ws-tabs' Previous workspace and Next active workspace ask
//                        this block to switch (a short list, newest last, each id done once: quickSwitch())
//   workspaces.switcher.cycle  { dir: 1 | -1, at, id }: ws-tabs' Ctrl+Tab step while the switcher is open; the open
//                        menu (cycling, opened with props.cycle) lights the next or previous Active row, each id once
//
//   workspaces.prs       task file -> its pull request's one status (prs.js), drawn by ws-board; a spec card's other
//                        pull requests (its rows' other repos and branches) under "<task file>#<repo>|<branch>", with repo
//   workspaces.prs.hands { [<key>@<number>]: { key, number, ws, taskId, state, agent, terminal, tab, why, at, … } }: Hand to
//                        agent on the bell's and Needs you's pull request rows, one per card and pull request (key: its
//                        key in workspaces.prs); state "starting" | "handed" | "sent" | "waiting" | "failed". This block
//                        writes it (prhands.js, from the bell's "hand" asks), both views draw the row's line from it
//                        (notif.js handNote) and have no button while one is on
//   workspaces.pr.opened { at, root, on, branch, url }: ws-changes' Open a pull request dialog just opened one (or found
//                        it open); Changes and Worktrees read again, so Push & PR… and Open PR… go
//   workspaces.pr.merge  { [<host>/<owner>/<repo>#<number>]: { key, id, url, number, title, branch, base, head, method, state:
//                        "ask" | "merging" | "done", result?, line?, auto?, at } }: the pull requests Merge… merges, one entry
//                        each. ws-changes' Merge dialog writes the "ask"; this block takes it within 5 s, runs gh pr merge
//                        and ends it (mergerun.js) once GitHub says what became of it: result "merged" | "already" |
//                        "closed" | "queued" | "moved" | "refused" | "unconfirmed" (mergefacts.js). The dialog and the
//                        Worktrees rows and the board's cards follow it
//   workspaces.pr.merge.open  { [dialog id]: { key, at } }: the Merge dialogs open now (each renews its own every 5 s), so
//                        this block says a refusal as a toast only when none is there to say it
//   workspaces.github    task file -> its GitHub board item's status (ghboard.js), drawn by ws-board
//
// Specs (ws-specs, herdr-ws-spec; only in a workspace with a `decisions` block, and the "specs" experiment on in Settings > Experimental):
//   workspaces.specs.alert    { [workspace]: { against, ids, items: [{ id, pr, branch, said, by, at }] }, at }: each
//                        workspace's review answers that Go against a decision and are still the latest for their
//                        decision and pull request (notiflog.js from decisions/reviews.jsonl; tellfacts.js alertOf);
//                        the tab bar's Specs pill and the view's Decisions tab draw the red dot from it
//   workspaces.specs.changed  { workspace, at, sent? }: the Specs view answered something (Accept, Decline, Ask for changes,
//                        Reopen, on a decision or a spec), so the tell tick (specstell.js) reads decisions/told.jsonl
//                        at once, and the quote watch (notiflog.js) reads that workspace's specs again; sent, after
//                        It doesn't: { card, moved, told, spec, criterion }, for the view's "Sent to" line
//   workspaces.specs.open     { workspace, id, at }: show Specs on that decision (the bell's Goes against entry sets it
//                        before ws-switcher.show/specs/<workspace>; the view selects it and takes it); or { workspace,
//                        spec, at }: on that spec, on the Specs tab (the bell's differs and quote gone entries; ws-switcher.show/specs/<ws>/<spec>,
//                        the toast of a round's answers an ended agent wasn't told)
//   workspaces.specs.quotes   { [workspace]: { gone, at } }: how many quotes are gone in each workspace's proposed and
//                        accepted specs, by the quote watch (notiflog.js; tellfacts.js quotesShared); a workspace with
//                        none isn't in it. Informational: the Docs and Specs tabs may draw a dot from it
//   workspaces.specs.record   { [workspace]: repo name }: the Where chip last used in Record a decision (ws-specs
//                        dialogs.js), lit first the next time in a workspace that keeps decisions in its repos
//
// The tab bar's bell (ws-notifications' list; notiflog.js keeps its log in ~/.herdr/notifications.json):
//   workspaces.notifications.store  { read, dismissed, events, live }: the log as this block keeps it, and
//                        when each live item was first listed (notif.js has the rules; the list reads it)
//   workspaces.notifications.badge  { count, tone, needs, unread, height }: the bell's count (ws-tabs) and its
//                        list's height
//   workspaces.notifications.act    [{ id, action, item?, items?, target?, group?, at }]: the list asks this block
//                        to open an item's thing (openNotification()), dismiss, mark all read or clear read; and
//                        from a row opened in place: allow { workspace, name, part: "check" | "script", text } (the
//                        text the row showed: allowed only when the file on disk still says exactly that, bellAllow())
//                        or hand { key, number } (a card's pull request handed to an agent: prhands.js press, answered at
//                        once, the hand itself in workspaces.prs.hands)
//                        or reply { address, text, screen } (typed into a waiting agent with hc send, only while its
//                        whole screen is still the one the row showed and isn't a menu, bellReply()). Any mod can post
//                        a reply ask, and it types with --force: no new privilege (mods are trusted and can run hc
//                        themselves), but the checks in bellReply() are what stand between a press and the agent
//   workspaces.notifications.answers  { [ask id]: { kind: "allow" | "reply" | "hand", state: "done" | "failed", why, screen?, at } }:
//                        how this block's allow or reply went, for the row that asked (notif.js askState); a reply
//                        refused because the screen changed carries the new lines
//   workspaces.notifications.push   [{ id, title, body, level, action, at }]: every toast ws-toast showed, for the
//                        log (notif.js classifyToast keeps the few worth it)
//   workspaces.notifications.open   { overlay, at } or { overlay: null, closedAt }: the list is open (ws-notifications
//                        says so), so the bell and its key close it
//   workspaces.history.open  { ws, runId, at, taken? }: a notification asks History to show that run (ws-history);
//                            { ws, conversation: { app, id }, at, taken? } that conversation ("history-at/…");
//                            { ws, conversations, name, at, taken? } those alone (ws-always's Open History)
//   workspaces.board.open    { ws, taskId, at, taken?, mode? }: a notification asks the board to open that card (ws-board);
//                        mode "reveal" (Specs' Open on board and its toast) shows it instead, with no dialog: the search
//                        emptied when it hides the card, the card scrolled into view and its border lit (revealfacts.js)
//
//   workspaces.always    { at, ws: { [ws id]: { agents: [projection], corrupt? } } }: always-on agents (always.js reads
//                        ~/.herdr/always-on and publishes alwaysfacts.js projectAgent's bounded projection, no source text),
//                        for their Agents rows (ws-agents), their screen (ws-always), Needs you (ws-inbox) and the bell
//   workspaces.always.ask     [{ id, at, action, ws, agent?, … }]: what their screen asks this copy's store (always.js)
//   workspaces.always.answer  { [ask id]: { ok, error?, agent?, at } }: its answers
//   workspaces.always.open    { ws, agent | "new", finding?, at }: which agent their screen shows ("show/agent/…")
//   workspaces.assistant.row   true while this window has the assistant's row under the workspace's name (fitBlock(), written
//                             here; assistrow.js): ws-agents then leaves the assistant out of Agents. Never set without one
//   workspaces.assistant.back  { ws, screen, open }: what the assistant's page was opened over (openAssistant() writes and
//                             reads it: its key again goes back there)
//   workspaces.always.intent  { ws, agent, tab, add?, approve?, at }: "show/agent/<ws>/<agent>/setup/…" asks ws-always for its
//                             Setup with a kind's source form (add) or a source's approval (approve) open
//   workspaces.usage     { <plan>: { rows, at, from, tried } }: each plan's usage, read by ws-status's bar for its panel
//   workspaces.usage.ask { at }: ws-status's panel asks the bar to read the usage again
//
// It also runs each workspace's automations (automations.js) and follows board cards'
// pull requests (prs.js) and GitHub board items (ghboard.js): the one runner of each lives in this sidebar
// copy and ticks on its timer. Unless the background runner is on
// (bin/herdr-ws-runner, ~/.herdr/runner/switch): then a process herdr-core holds
// runs both, Herdr open or closed, and this copy only passes things between it and
// the window (background()): it starts it when it isn't running, copies what it
// publishes (~/.herdr/runner/state.json) into shared state, shows its notes as
// toasts, names the tabs and spaces of the runs it started, and hands it the
// screen's Run now (with its text), allowed checks and scripts, a queued run's Cancel and a pull request Merge… just saw
// end as files in the inbox.
//   workspaces.runner      { on, running, via, pid, login, plist }: the background runner, for the
//                        screens: via "launchd" or "systemd" (started at login) or "hc" (a terminal herdr-core
//                        holds), login: it starts at login (its LaunchAgent or systemd unit file, plist, is there)
//   workspaces.runner.set  { on?, login?, at }: a screen asks to turn it, or Start at login, on or off
//   workspaces.automations  { [workspace]: [automation] }: each workspace's automations as the runner reads them, with
//                        whether their check and script are allowed and any warning (automations.js, its header has
//                        the fields; the background runner's state.json copied in), for the Automations screen,
//                        Settings and the bell
//   workspaces.automations.global  [automation]: the global automations, the same way
//   workspaces.automation.runs  [run]: the runner's runs, newest first (automations.js), for the Automations screen,
//                        History and the bell
//   workspaces.automation.run     { workspace, name, text?, at }: Run now (the Automations screen, History) asks the
//                        runner to run that automation (text: the {{text}} Run now's box filled in)
//   workspaces.automation.allow   { workspace ("*": global), name, check?, script?, at }: the Automations screen asks
//                        the runner to allow that exact check or script text
//   workspaces.automation.cancel  { workspace, name, id, at }: the Automations screen's Cancel on a queued run
// Not this block's: the package's own settings, ~/.herdr/settings.jsonc, as ws-agents
// reads it (and our Settings window, ws-settings, sets it when you change one; settingsfacts.js).
//   workspaces.settings    { experimental: { <key>: true|false }, features: { <key>: true|false } }
//                        Settings > Features: an add-on that's off is hidden here and does nothing.
//                        Board, Notes, Worktrees, History off: no button, no menu row, and nothing
//                        opens it (the commands, the asks above, a Board tab taken in); shown now,
//                        the tabs come back; on again, its view tab is back.
//                        Board off also stops prs.js and ghboard.js; Automations off, the runs
//                        (automations.js), and the toasts' ways into the Automations screen. The
//                        runners here read the file first (featuregate.js) and follow this for flips.
//   workspaces.settings.section  { id, at } or null: the section our Settings window (ws-settings) opens on,
//                        for a moment after "ws-switcher.settings/<section>" asks (mod.open passes no props); the
//                        window clears it as it opens
//   workspaces.appicon     { sidebar, pick, at }: Settings > App icon just changed the icon (herdr-ws-icon);
//                        the sidebar's logo (ws-chrome) draws `sidebar` (data/ws-chrome/app-icon-<n>.png,
//                        null: Herdr's own) at once, before its next read of ~/.herdr/app-icon/state
// This block writes ws-settings' main.js: Herdr's Settings window with Features, Agents and Experimental
// sections (settingsbuild.js), rebuilt when Herdr's own file changes (settingsCopy()).
// It also looks for a newer Workspaces release (updateCheck(), updatefacts.js): shortly after it starts and
// every 4 hours while "updates": { "check" } in ~/.herdr/settings.jsonc isn't false, and when Settings asks.
//   workspaces.updates     { installed, latest, ready, checking, checked, error, tried, read, repo }: installed is
//                        mods/ws-switcher/VERSION (null: none, or not x.y.z; read: it was looked at), latest
//                        GitHub's latest release, ready the newer one to offer (null: up to date, unknown or
//                        failed), checked when a look last worked and tried when one last ended (ms), error in words
//   workspaces.updates.check  { at }: Settings > Updates' Check now (or its switch turned back on) asks for a look now
//
// A space joins a workspace once and stays: when its first terminal is under the
// workspace's root or one of its folders (a herdr worktree goes by its repo's
// name), or when it's made while that workspace is shown.

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, ScrollHandle, TextareaState, Textarea } from "gpui-base";
import { spaces, agents, terminals, panes, machines, run, theme, shared, setShared, props, openOverlay, closeOverlay, home, appHome, layout, watchFolder, readTextFile, writeTextFile, pickFolder, notify, window, nextCommand, focused, updates, checking, hc } from "herdr";
import { exec } from "./posix.js";
import * as fs from "fs/promises";
import { Runner, runnerDir, globalDir, parseAutomation, exists } from "./automations.js";
import { investigateTask, claudeTranscript, providerOf } from "./runfacts.js";
import { PrWatcher } from "./prs.js";
import { PrHands, spaceFor } from "./prhands.js";
import { MergeRunner } from "./mergerun.js";
import { GhWatcher } from "./ghboard.js";
import { Scratch, isScratch, scratchDef, scratchLabel, scratchWhen, scratchDeleteButton, scratchRoot, keepPending, commandFailTitle } from "./scratch.js";
import { dir, expand, tilde, under, base, subdirs, parseJsonc, loadDefs, loadOrder, orderFile, templatesDir, loadPresetDir, presetsFor, presetLaunch, withTask, notesOnly } from "./defs.js";
import { arrange, flatten, move as moveRow, groupOf, groupName, renamed, withGroup, orderText, workspaceTip, spacesCount } from "./arrange.js";
import { movedBy, orderSaver } from "./ordermerge.js";
import { buildSettings, loadFallback, isLoadFallback, checkVerdict, CHECK_SH, COPY_SH, hash, SOURCE as SETTINGS_SOURCE, TARGET as SETTINGS_TARGET } from "./settingsbuild.js";
import { SETTINGS_FILE, parseSettings, automationSetting, fileSetting, activeRecentSetting } from "./settingsfacts.js";
import { folderOpeners } from "./openwith.js";
import { filterRows, queryOf, litKey } from "./filterfacts.js";
import { moreLine, earlierLine, pressMore, pressEarlier } from "./longlistfacts.js";
import { switcherDraw } from "./switchlistfacts.js";
import { cleanHidden, withHidden, hiddenShut, splitHidden, surfaces } from "./hiddenwsfacts.js";
import { activeRows, activeKey, scratchKey, withVisit, withLeft, cleanRecent, quietRow, previousOf, nextActiveOf, shownFirst, homeKey, helperStatus, withHelpers, busySpaces, markParts, cycleStep, cycleBackKey } from "./activefacts.js";
import { openIn, splitAt, besideTarget, follow as followLedger, wantsClose, trusted, drainAsks } from "./beside.js";
import { splitArgv } from "./splitfacts.js";
import { holderTabIds, realTabs, holderOnly } from "./holderfacts.js";
import { startOf } from "./phonestartfacts.js";
import { asked, phoneNamed, renames } from "./phone/namefacts.js";
import { spaceNames, SPACE_IN } from "./phone/spacefacts.js";
import { Features, flips, FOLLOWED } from "./featuregate.js";
import { NotifLog } from "./notiflog.js";
import { LOG_FILE, LIST_AT, readState, write, forgetLines, hasWorkspace } from "./putawayfacts.js";
import { Windows, heldElsewhere, askWindow, sendElsewhere, windowsOn, forgetWindow } from "./windows.js";
import { mayClaim, goWorkspace } from "./windowfacts.js";
import { OPEN_KEY as SPECS_OPEN_KEY } from "./tellfacts.js";
import { SpecsTell } from "./specstell.js";
import { ANSWERS_KEY, allowVerdict, sameScreen, putAnswer, PLAIN_NAME, SCREEN_MAX, TEXT_MAX } from "./notif.js";
import { rulePath, wsFilePath, appendRule, ruleText, instructionsStarter, briefStarter, fileRows, ruleTargets, ruleWhere, ruleToast, fileCommand } from "./rulesfacts.js";
import { openFloating, openBrowser, guideStarter } from "./floatfile.js";
// Always-on agents (always.js, alwaysfacts.js): this sidebar copy reads and writes ~/.herdr/always-on.
import { AlwaysStore } from "./always.js";
import { ConnectorStore } from "./connectors.js";
import { AlwaysRunner } from "./alwaysrun.js";
import { AssistWork } from "./assistwork.js";
import { sendReply } from "./askfacts.js";
import { OPEN_KEY as ALWAYS_OPEN, STORE_KEY as ALWAYS_KEY } from "./alwaysfacts.js";
import { BLOCK as SWITCHER_BLOCK, ROW, ROW_KEY, BACK_KEY, NONE, DAMAGED, blockPx, blockWant, rowOf, opens, opensIt, backOf, backTo } from "./assistrow.js";
import { menuOf, leaveWords } from "./assistfacts.js";
import { Assistant } from "./assistant.js";
import { AssistFiles } from "./assistfiles.js";
import { STATE_KEY as UPDATES_KEY, ASK_KEY as UPDATES_ASK, ASK_WAIT, LOOKUP_SH, parseVersion, parseLookup, readyOf, readyWhileLooking, autoOn, lookDue, lookedLately } from "./updatefacts.js";
// The system's trash by its name: the Recycle Bin on Windows, the Trash elsewhere.
const trashName = () => (window()?.platform === "windows" ? "Recycle Bin" : "Trash");

const SETTLE = 1500; // ms a new space's first terminal takes to report its folder
// The views: a workspace's (Board, Worktrees, History, Notes, Specs) and a space's (Changes, Files: space).
// The layout holds each once, as the block `screen-<key>` in the `screens` column of `center`.
// (ws-tabs' views.js has the same seven for the tab bar and its menu.) Needs you (inbox, ws-inbox) is a
// screen too, with no view tab: the bell's Open full list and the palette's Show Needs you open it, for
// the shown workspace or none (its own This workspace | Everywhere chips), and it goes with Notifications
// in Settings > Features.
const SCREENS = {
  board: { mod: "ws-board", name: "Board" }, worktrees: { mod: "ws-worktrees", name: "Worktrees" },
  history: { mod: "ws-history", name: "History" }, notes: { mod: "ws-notes", name: "Notes" },
  specs: { mod: "ws-specs", name: "Specs" }, // also off per workspace: it then opens on the screen that turns it on
  inbox: { mod: "ws-inbox", name: "Needs you" },
  // An always-on agent (ws-always): no view tab; its Agents row, Needs you and its notices open it ("show/agent/<ws>/<agent>").
  agent: { mod: "ws-always", name: "Agent" },
  changes: { mod: "ws-changes", name: "Changes", space: true }, files: { mod: "ws-files", name: "Files", space: true },
};
// A view by its key, or null: only SCREENS' own keys ("constructor" in a command's text isn't one).
const screenOf = (key) => (typeof key === "string" && Object.hasOwn(SCREENS, key) ? SCREENS[key] : null);
// Whether a view has its tab in the bar for workspace `ws` (null: All spaces), as ws-tabs' views.js
// barViews() says (change both): no Worktrees in Scratch, a space's view only where Herdr's
// "workspace.panels" has it, only History with no workspace. Specs off for the workspace still fits:
// shown, it's the screen that turns it on. So does Changes or Files while it's the one shown full size
// (shown): Open file, a Cmd-click, a remote or tab-less space show Files full size whatever the
// panels say, and it keeps its tab while it's up. A view shown full size that doesn't fit goes back.
function viewFits(key, ws, shown = false) {
  const v = screenOf(key);
  if (!v) return false;
  if (v.space) { const panels = shared("workspace.panels"); return shown || (Array.isArray(panels) ? panels : ["files", "changes"]).includes(key); }
  if (key === "inbox") return true;
  // The assistant's page fits everywhere; another always-on agent's only in its own workspace.
  if (key === "agent") { const o = shared(ALWAYS_OPEN); return opens(shared(ALWAYS_KEY)?.assistant, o?.ws, o?.agent) || (Boolean(ws) && (!o || o.ws === ws)); }
  if (!ws) return key === "history";
  return !(key === "worktrees" && (shared("workspaces.defs") ?? []).find((d) => d.id === ws)?.scratch);
}
const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
// The spaces list's avatar colors, so a workspace mark matches.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const URGENT = { blocked: 3, done: 2, working: 1 };
// A row's status mark: a filled dot for what wants a look (blocked, done), a hollow ring in the
// working color for an agent that's busy (nothing to do yet), nothing when all are idle. Done while one of the row's
// spaces (list) still works (busy: statusFacts()'s): the ring, then the dot (activefacts.js markParts()).
const statusMark = (status, t, list = [], busy = undefined) => {
  const parts = markParts(status, list, busy).map((p) => p === "ring"
    ? div().size(7).flex_none().rounded_full().border_1().border_color(t.working)
    : div().size(6).flex_none().rounded_full().bg(t[p]));
  return parts.length > 1 ? h_flex().flex_none().gap(3).items_center().children(parts) : parts[0] ?? div();
};
const SWITCHER_MENU = "workspaces.switcher.menu";
// A menu's lit row before its first draw: the first row the arrows walk (the workspace menu's).
const FIRST_ROW = Symbol("first row");
// The switcher's lit row before its first draw (and again when its filter is emptied): the Active row after
// yours, else yours, else All spaces (activefacts.js homeKey(), resolved in menu()).
const HOME_ROW = Symbol("home row");
// The lit row as Ctrl+Shift+Tab opens the switcher: the last Active row that isn't yours (cycleBackKey(), menu()).
const CYCLE_BACK_ROW = Symbol("cycle back row");
// Ctrl+Tab's steps while the switcher is open (ws-tabs writes it: { dir, at, id }); the open menu follows each id once.
const SWITCHER_CYCLE = "workspaces.switcher.cycle";
// The drop target under the list (the line above the footer): a dropped workspace or group goes to the end of the
// list, with no group (dropAt()). Not a row's key.
const END_DROP = "end:";
// What an Active row is, after the workspace's own tooltip (Active has no header to say it).
const ACTIVE_TIP = "Active, above the line: where you are, agents that need you, are done or working, and the workspaces you left lately (10 minutes; Settings > Features). Back in its group when it leaves.";
// Where a press was, in window points (the menu's props.pointer), or null.
const pressAt = (e) => {
  const x = e?.position?.x, y = e?.position?.y;
  return typeof x === "number" && typeof y === "number" && isFinite(x) && isFinite(y) ? { x: Math.max(0, x), y: Math.max(0, y) } : null;
};
// A pointer position as a key ("x,y"), or undefined when there is none.
const pointKey = (p) => (p && Number.isFinite(p.x) && Number.isFinite(p.y) ? `${p.x},${p.y}` : undefined);
// Settings > Features, for what's drawn and opened (the runners go by this.features).
// Specs answers to its experiment (Settings > Experimental, off unless true); nothing known yet is on.
// Needs you (inbox) goes with Notifications.
const featureOn = (key) => { const s = shared("workspaces.settings"); return key === "specs" ? !s || s.experimental?.specs === true : s?.features?.[key === "inbox" ? "notifications" : key] !== false; };
// The views opened as panes (beside.js).
const LEDGER = "workspaces.beside.panes";


function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}
// The sidebar's rail goes by its width, as in the other sidebar mods.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;


// A folder of the workspace and, when a symlink leads there, where it really is.
function realOf(def, path) {
  if (def.real?.[path]) return def.real[path];
  const root = def.real?.[def.root];
  return root && path.startsWith(def.root + "/") ? root + path.slice(def.root.length) : null;
}
const inFolder = (def, at, folder) => under(at, folder) || under(at, realOf(def, folder));

// What bin/herdr-ws-agent reads (a shell script can't read JSONC): one line per
// fact, tab-separated. ws: id, root, instructions file. dir: id, a root or folder (a root's line
// ends in "root": on a tie with another workspace's listed folder, the root wins).
// repo: id, a repo name a herdr worktree can be named after.
function indexText(defs) {
  const ok = (s) => !/[\t\n]/.test(s);
  const lines = ["# Written by the ws-switcher mod for herdr-ws-agent. Don't edit: it's rewritten."];
  for (const d of defs) {
    if (d.error || !d.root || !ok(d.root) || !ok(d.instructions)) continue;
    lines.push(["ws", d.id, d.root, d.instructions].join("\t"));
    for (const f of [d.root, ...d.folders]) if (ok(f)) lines.push(["dir", d.id, f, ...(f === d.root ? ["root"] : [])].join("\t"));
    for (const r of new Set([...d.children, ...d.folders.map(base)])) if (ok(r)) lines.push(["repo", d.id, r].join("\t"));
  }
  return lines.join("\n") + "\n";
}


// The person's shell here ($SHELL), read once when this block starts: a preset started into a split
// runs in it (splitfacts.js), as Herdr's tab.new runs an agent.
let userShell = null;

// Starts a preset as a tab named after it in the shown space (its focused
// terminal's folder), else as a new space in the workspace's root. `prompt`:
// the task for its first message, if any. split ({ pane, direction }, from a pane header's split
// picker): beside that pane instead, in a pane named after the preset (pane.split runs argv as it is,
// so it goes through the person's shell: splitfacts.js splitArgv). A pane that's gone: a tab as usual.
// at ({ space, folder }, Investigate's): that space (shown by the tab it makes) and folder instead of the
// shown space; no space, a new one in that folder; at.name, the tab's name there (else the preset's).
function startPreset(preset, active, prompt = "", split = null, cx = null, at = null) {
  const shown = spaces().find((s) => s.active);
  const launch = presetLaunch(preset, prompt);
  const { argv, task } = withTask(launch.argv, launch.task);
  const target = split && cx ? panes().find((p) => p.pane === split.pane) : null;
  if (target) {
    const space = spaces().find((s) => (s.tabs ?? []).some((c) => c.id === target.tab));
    const words = splitArgv(argv, task, { platform: window()?.platform ?? "macos", machine: space?.machine ?? null, shell: userShell });
    cx.spawn(async () => {
      try {
        const r = await exec("herdr-app", ["do", "pane.split", JSON.stringify({ direction: split.direction === "down" ? "down" : "right", pane: target.pane, argv: words })]);
        const pane = JSON.parse(r.stdout || "{}").pane;
        if (!pane) throw new Error(String(r.stderr ?? "").trim() || "Herdr made no pane");
        run("pane.rename", { pane, name: preset.name });
      } catch (e) {
        notify({ title: `Couldn't start ${preset.name}`, body: String(e?.message ?? e), level: "error" });
      }
    });
    return;
  }
  if (at) {
    const name = at.name || preset.name;
    if (at.space) run("tab.new", { space: at.space, name, argv, ...(at.folder ? { folder: at.folder } : {}), ...(task ? { task } : {}) });
    else run("space.new", { ...(at.folder || active?.root ? { folder: at.folder || active.root } : {}), tab: name, argv, ...(task ? { task } : {}) });
    return;
  }
  if (shown) run("tab.new", { space: shown.id, name: preset.name, argv, ...(task ? { task } : {}) });
  else run("space.new", { ...(active?.root ? { folder: active.root } : {}), tab: preset.name, argv, ...(task ? { task } : {}) });
}

// A workspace's folder in a tooltip: where it is and what it holds (the row's words stay short).
const folderTip = (path) => `${tilde(path)}: its settings (workspace.jsonc) and instructions (AGENTS.md)`;

// The menu's "Edit … settings" row: the sidebar copy opens the folder (the menu closes as the row runs, and
// a popup's tasks end with it, so the steps below couldn't wait there).
const askOpenFolder = (path) => setShared("workspaces.folder.open", { path, at: Date.now() });
// Workspace settings… (the gear's, a workspace's right-click): ws-spaces' dialog for that workspace, on Projects. It
// opens over whatever is shown (no workspace, space or tab is switched) and writes only that workspace's file.
const askWsSettings = (id) => openOverlay({ mod: "ws-spaces", kind: "dialog", modal: true, width: 640, height: 600, props: { settings: { ws: id, tab: "projects" } } });
const settingsTip = (d) => `${d.name}'s Projects list and details, saved together (${tilde(d.dir)}/workspace.jsonc)`;

// Add rule…: its dialog (a copy of this mod), for that workspace (null: only All workspaces). It writes
// the file itself, so it needs no sidebar copy. ws-tabs opens the same dialog for the palette's
// Add workspace rule…, at the same size.
const askRule = (id) => openOverlay({ mod: "ws-switcher", kind: "dialog", modal: true, width: 460, height: 420, props: { dialog: "rule", id: id ?? null } });

// A box of several lines takes ⌘/Ctrl+Enter itself: it puts a line break at the cursor, then says
// "submit" with `secondary`. This takes that break back out (as ws-board's task dialog does).
function dropEnterBreak(state) {
  const at = state.selected_range()?.start ?? -1, text = state.value();
  if (at > 0 && text[at - 1] === "\n") {
    state.set_value(text.slice(0, at - 1) + text.slice(at));
    state.set_selected_range({ start: at - 1, end: at - 1 });
  }
}

// Opens a folder with Settings > Files' Default external app, else the first installed editor of
// EDITORS, else the system's opener (openwith.js). The setting is read from the file at each open:
// the menu's popup copy doesn't keep it.
async function openFolder(path) {
  const text = await readTextFile(`${home()}/${SETTINGS_FILE}`).catch(() => null);
  const steps = folderOpeners(fileSetting(parseSettings(text), "default-app"), window()?.platform ?? "macos", path);
  for (const [i, s] of steps.entries()) {
    const r = await exec(s.cmd, s.args).catch(() => null);
    if (r?.code === 0 || i === steps.length - 1) return;
  }
}

// workspace.jsonc with its top-level "name" set, comments and all kept as written.
function withName(text, name) {
  const value = JSON.stringify(name);
  let depth = 0, key = null, colon = false, open = -1;
  for (let i = 0; i < text.length;) {
    if (text.startsWith("//", i)) { const e = text.indexOf("\n", i); i = e < 0 ? text.length : e; continue; }
    if (text.startsWith("/*", i)) { const e = text.indexOf("*/", i + 2); i = e < 0 ? text.length : e + 2; continue; }
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      if (depth === 1 && colon && key === "name") return text.slice(0, i) + value + text.slice(j + 1);
      if (depth === 1 && !colon) key = JSON.parse(text.slice(i, j + 1));
      i = j + 1;
      continue;
    }
    if (c === "{" || c === "[") { if (depth === 0 && open < 0) open = i; depth++; }
    else if (c === "}" || c === "]") depth--;
    else if (c === ":" && depth === 1) colon = true;
    else if (c === "," && depth === 1) { colon = false; key = null; }
    i++;
  }
  if (open < 0) throw new Error("workspace.jsonc has no { }");
  return `${text.slice(0, open + 1)}\n  "name": ${value},${text.slice(open + 1)}`;
}

// Moves a folder to the Trash ($1), or to $2/$3 where there's no Trash command.
// Prints where it went.
const TRASH = `
if command -v trash >/dev/null 2>&1; then trash "$1" && echo Trash && exit 0; fi
if command -v gio >/dev/null 2>&1; then gio trash "$1" && echo Trash && exit 0; fi
mkdir -p "$2" && mv "$1" "$2/$3" && echo "$2/$3"`;

// The delete dialog's words for the Scratch workspace: its folders and spaces go too.
function scratchDeleteText(d) {
  const folders = (shared("workspaces.scratch.folders") ?? []).length;
  const open = spaces().filter((s) => (shared("workspaces.assigned") ?? {})[s.id] === d.id).length;
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  return `Moves ${tilde(d.dir)} and ${tilde(d.root)} (${n(folders, "scratch folder", "scratch folders")}, kept ones too) to the ${trashName()}`
    + (open ? `, and closes its ${n(open, "space", "spaces")}, ending what runs there.` : ".")
    + " Scratch comes back, empty, the next time you make a scratch space.";
}

// What deleting a workspace takes along when the assistant is kept in it, or "" (and the room those words take in the dialog).
const assistantLeaves = (id) => { const a = shared(ALWAYS_KEY)?.assistant; return a?.agent && a.ws === id ? leaveWords(a, true) : ""; };
const deleteHeight = (d) => (d.scratch ? 256 : 226) + (assistantLeaves(d.id) ? 72 : 0);

// This Mac's sessions that a phone started, by their labels: { ws, name, space, tab }.
const phoneStarts = (list = terminals()) => list.flatMap((x) => { const p = x.address?.includes("/") ? null : startOf(x.labels); return p ? [{ ...p, space: x.labels["herdr.space"], tab: x.labels["herdr.tab"] }] : []; });

// Where a space is now: its first terminal's live folder, else where it was made.
function placeOf(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || "";
}

// The workspace a folder belongs to: the most specific root or folder holding it.
function match(path, defs) {
  // The longest root or folder holding it; on a tie a workspace's root wins over another's listed folder
  // (a workspace made inside a folder an older one lists keeps what is under its own root).
  let best = null, length = -1, rooted = false;
  for (const d of defs) for (const f of [d.root, ...d.folders]) {
    if (!inFolder(d, path, f)) continue;
    const root = f === d.root;
    if (f.length > length || (f.length === length && root && !rooted)) { best = d; length = f.length; rooted = root; }
  }
  if (best) return best.id;
  const trees = `${home()}/.herdr/worktrees/`;
  if (!path.startsWith(trees)) return null;
  const repo = path.slice(trees.length).split("/")[0];
  return defs.find((d) => d.children.includes(repo) || d.folders.some((f) => base(f) === repo))?.id ?? null;
}

// The spaces as the switcher ranks and marks them: each one's status with its helper agents' folded in (hc
// children without a pane count for their agent's space; activefacts.js helperStatus()), and the ones with work
// going on (busySpaces()). Herdr's lists are read once here: call it once a render, never per row.
const statusFacts = () => {
  const list = agents(), extra = helperStatus(list, terminals());
  return { sp: withHelpers(spaces(), extra), busy: busySpaces(list, extra) };
};
const statusSpaces = () => statusFacts().sp;

function urgent(list) {
  let best = null;
  for (const s of list) if ((URGENT[s.status] ?? 0) > (URGENT[best] ?? 0)) best = s.status;
  return best;
}

// The switcher's sidebar copy isn't running (its alive key missing or older than 15 s): an ask would wait unseen.
const switcherAway = () => { const a = shared("workspaces.switcher.alive"); return !a || !(Date.now() - Number(a.at) <= 15000); };

// New scratch space, wherever it's asked for (the menu, the Spaces +, the empty work
// area, the command): the New space dialog in its Scratch form, which asks for the name.
// ws-spaces and ws-tabs open the same one; keep the sizes alike. Each dialog here is opened with room
// for its error line (or the Esc note), and keeps its buttons at the bottom.
const askScratch = () => openOverlay({ mod: "ws-switcher", kind: "dialog", modal: true, width: 460, height: 260,
  props: { dialog: "new-space", id: scratchDef(shared("workspaces.defs"))?.id ?? null, scratch: true } });

function mark(def, defs, t, size) {
  if (!def) {
    return h_flex().size(size).flex_none().rounded(5).border_1().border_color(t.input).items_center().justify_center()
      .text_color(t.muted).child(svg("mods/workspace-chrome/layers.svg").size(Math.round(size * 0.6)));
  }
  const c = def.color ?? PALETTE[Math.max(0, defs.findIndex((d) => d.id === def.id)) % PALETTE.length];
  const fill = c.startsWith("#") ? c : (MARK[c] ?? t[c] ?? t.accent);
  return h_flex().size(size).flex_none().rounded(5).bg(fill).items_center().justify_center()
    .text_size(Math.round(size * 0.55)).font_bold().text_color("#ffffff").child([...def.name][0]?.toUpperCase() ?? "?");
}

// Show a workspace, and the space last shown in it (else its first). One another window shows
// (windows.js) isn't shown here too: that window comes forward, and this one stays as it was.
function choose(id) {
  if (id && heldElsewhere(id)) { askWindow("raise", id); return; }
  showHere(id);
}

// Show a workspace here, whatever other windows show (choose() has asked).
function showHere(id) {
  setShared("workspaces.active", id);
  if (!id) return;
  const assigned = shared("workspaces.assigned") ?? {};
  const mine = spaces().filter((s) => assigned[s.id] === id);
  if (!mine.length || mine.some((s) => s.active)) return;
  const last = (shared("workspaces.last") ?? {})[id];
  run("space.select", { id: (mine.find((s) => s.id === last) ?? mine[0]).id });
}

// A workspace deleted, or made anew: nothing put away in Needs you under its id is hidden any more
// (putawayfacts.js). Best effort: it never stops the delete or the create.
async function forgetPutAway(id) {
  try {
    const file = `${home()}/${LOG_FILE}`;
    const state = await readState({ readTextFile, exec, file });
    if (state.broken || !hasWorkspace(state, id)) return;
    const r = await write({ exec, setShared, file }, forgetLines(id));
    if (!r.ok) console.log(`ws-switcher: ${r.why}`);
  } catch (e) { console.log(`ws-switcher: couldn't forget what was put away in ${id}: ${e?.message ?? e}`); }
}

function configText(name, color, root, folders) {
  return `// A Herdr workspace. The switcher above the spaces list reads this file;
// edits apply at once. Comments and trailing commas are fine.
{
  // Shown in the switcher.
  "name": ${JSON.stringify(name)},
  // Its mark: ansi1..ansi6 (theme colors) or "#rrggbb".
  "color": ${JSON.stringify(color)},
  // The folder the work lives in. A space whose terminal is under it joins
  // this workspace, and so does a space made while this workspace is shown.
  "root": ${JSON.stringify(root)},
  // The repos and folders used here: relative to root, or absolute (~ works)
  // for one that lives elsewhere. The switcher lists them to open as spaces.
  // Empty: the root itself when it's a project (a git repo, or files of its own
  // and no repo inside), else the folders in root, read as the menu opens.
  "folders": [
${folders.map((f) => `    ${JSON.stringify(f)},`).join("\n")}
  ],
  // What every agent started here is told (Claude, Codex, Antigravity, Pi), on top of each
  // repo's own CLAUDE.md / AGENTS.md. Default: AGENTS.md next to this file.
  // "instructions": "AGENTS.md",
  // The task board (ws-board). All optional; these are the defaults.
  // "board": { "columns": ["backlog", "todo", "doing", "review", "done"],
  //            "agent": "claude", "start": "doing", "finish": "review" },
}
`;
}

// Our Settings window (ws-settings: Herdr's, with Features, Agents and Experimental), as a dialog 880 wide
// (its mod.json), which mod.open toggles. Asking for a section opens it there: mod.open passes
// no props, so the section goes through shared state and the window clears it as it opens.
// Still there a moment later: the window was open and mod.open closed it, so open it again.
function openSettings(section, cx) {
  if (section) {
    const at = Date.now();
    setShared("workspaces.settings.section", { id: section, at });
    cx.timer.after(400, () => { if (shared("workspaces.settings.section")?.at === at) run("mod.open", { name: "ws-settings" }); });
  }
  run("mod.open", { name: "ws-settings" });
}

// A new workspace's AGENTS.md: the comment rulesfacts.js keeps (the menu's Instructions writes it too).
const instructionsText = instructionsStarter;

export default class Workspaces extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    // The layout's empty block (beside the work column in the `center` stack): it only draws.
    if (props()?.empty) return;
    if (props()?.popup) {
      this.handle.focus();
      // gear: the workspace menu (the gear beside the name, the rail's right-click, "ws-tabs.workspace-menu"),
      // else the switcher.
      this.gear = Boolean(props()?.gear);
      if (!checking()) setShared(SWITCHER_MENU, { overlay: props()?.overlay ?? null, at: Date.now(), which: this.gear ? "gear" : "switcher" });
      // The keys' lit row (arrows, Enter): as the switcher opens, the Active row after yours (HOME_ROW, menu()
      // works it out), the workspace menu's first row; the pointer takes it only when it moves (pointerRow()),
      // from where the press that opened the menu was (props.pointer).
      this.sel = this.gear ? FIRST_ROW : HOME_ROW;
      // Opened by Ctrl+Tab (props.cycle 1) or Ctrl+Shift+Tab (-1): ⌘-Tab over Active. Each further press steps the
      // lit row round Active's rows (shared SWITCHER_CYCLE, menu()), and letting go of Ctrl goes to the lit row
      // (endCycle()). It stops cycling once you type, click or use the arrows: then Ctrl is just Ctrl again.
      this.cycling = !this.gear && (props()?.cycle === 1 || props()?.cycle === -1);
      if (this.cycling && props().cycle < 0) this.sel = CYCLE_BACK_ROW;
      this.cycleSeen = shared(SWITCHER_CYCLE)?.id ?? null;
      this.pointerLast = pointKey(props()?.pointer);
      this.homeSel = this.sel; // the lit row again when the filter is emptied
      this.keyRows = [];
      this.menuScroll = ScrollHandle.new();
      // The switcher's filter box, pinned above its list: it has the keyboard from the start (the arrows and
      // Enter still walk and run the list, key()/keyUp(); Esc empties it first, menu()). What it holds stays
      // through a right-click submenu and back.
      this.query = "";
      if (!this.gear) {
        this.filterIn = InputState.new({ value: "", placeholder: "Filter workspaces" });
        this.filterIn.on("change", (_e, cx) => this.filterTyped(this.filterIn.value(), cx));
        // Enter in the box: the lit row runs on Enter's key up, as a menu row does (keyUp()), so a held
        // Enter's repeats never reach what it opens. Should the key up not come, it runs 600 ms later.
        this.filterIn.on("submit", (_e, cx) => this.enterPressed(cx));
        this.filterIn.focus();
        cx.timer.after(600, () => { if (!this.inSubmenu()) this.filterIn.focus(); });
      }
      // A workspace without a "folders" list shows the folders in its root as they are now.
      const shownDef = (shared("workspaces.defs") ?? []).find((d) => d.id === shared("workspaces.active") && !d.error && !d.scratch);
      this.rootKids = null;
      if (shownDef?.root && !shownDef.folders.length) cx.spawn(async (cx) => { this.rootKids = { id: shownDef.id, list: await subdirs(shownDef.root) }; cx.notify(); });
      // The group submenus' boxes: a new group's name, and a group's new name.
      this.newGroupIn = InputState.new({ value: "", placeholder: "New group…" });
      this.renameIn = InputState.new({ value: "" });
      this.newGroupIn.on("submit", (_e, cx) => this.groupTyped(this.newGroupIn.value(), cx));
      this.renameIn.on("submit", (_e, cx) => this.groupTyped(this.renameIn.value(), cx));
      // Which workspaces have a BRIEF.md, for the Brief rows' words (unknown until looked: named as there).
      this.briefs = {};
      cx.spawn(async (cx) => {
        const defs = (shared("workspaces.defs") ?? []).filter((d) => !d.error && d.dir);
        const there = await Promise.all(defs.map((d) => fs.exists(`${d.dir}/BRIEF.md`).catch(() => null)));
        defs.forEach((d, i) => { this.briefs[d.id] = there[i]; });
        cx.notify();
      });
      return;
    }
    if (props()?.dialog) {
      this.handle.focus();
      // In a dialog that deletes, a press this soon after it opened doesn't count (a second Enter from the menu): fresh().
      this.openedAt = Date.now();
      if (props().dialog === "new-space") this.initNewSpace(cx);
      if (props().dialog === "rule") this.initRule(cx);
      if (props().dialog === "rename") {
        this.text = (shared("workspaces.defs") ?? []).find((d) => d.id === props().id)?.name ?? "";
        this.typedFrom = this.text; // what Esc compares with: a changed name asks once before it goes
        this.input = InputState.new({ value: this.text });
        this.input.set_selected_range({ start: 0, end: this.text.length });
        this.input.on("change", (_e, cx) => { this.text = this.input.value(); this.error = null; this.escAsked = false; cx.notify(); });
        this.input.on("submit", (_e, cx) => this.rename(cx));
        this.input.focus();
        cx.timer.after(600, () => this.input.focus());
      }
      return;
    }
    this.startedAt = Date.now(); // an open mark older than this copy is from before a restart
    this.known = new Set(spaces().map((s) => s.id)); // decided: no "made while shown" fallback
    this.born = {};
    this.naming = new Map(); // names a phone gave, being put on: "<address> <at>", of a space "space <address> <act>" -> { tries, at }
    this.shown = spaces().find((s) => s.active)?.id ?? null;
    this.loaded = false;
    this.asked = shared("workspaces.create") ?? null;
    this.launchAsked = shared("workspaces.launch")?.at;
    this.boardAsked = shared("workspaces.board")?.at;
    this.treesAsked = shared("workspaces.worktrees")?.at;
    this.historyAsked = shared("workspaces.history")?.at;
    this.notesAsked = shared("workspaces.notes")?.at;
    // The tab bar's asks already there at start were for an earlier run: none is done again.
    this.viewSeen = drainAsks(shared("workspaces.view"), [], Date.now()).seen;
    { const q = shared("workspaces.view"); this.viewLast = Array.isArray(q) && q.length ? q[q.length - 1]?.id : null; }
    // The same for the files asked for (workspaces.files.open).
    this.filesSeen = drainAsks(shared("workspaces.files.open"), [], Date.now()).seen;
    { const q = shared("workspaces.files.open"); this.filesLast = Array.isArray(q) && q.length ? q[q.length - 1]?.id : null; }
    // And for the folders asked for in Changes (workspaces.changes.open: a Projects row while Changes is shown).
    this.changesSeen = drainAsks(shared("workspaces.changes.open"), [], Date.now()).seen;
    { const q = shared("workspaces.changes.open"); this.changesLast = Array.isArray(q) && q.length ? q[q.length - 1]?.id : null; }
    // The same for Previous workspace and Next active workspace (workspaces.quick): a reload never switches again.
    this.quickSeen = drainAsks(shared("workspaces.quick"), [], Date.now()).seen;
    { const q = shared("workspaces.quick"); this.quickLast = Array.isArray(q) && q.length ? q[q.length - 1]?.id : null; }
    this.runAsked = shared("workspaces.automation.run")?.at;
    this.scratchAsked = shared("workspaces.scratch")?.at;
    // The rows' Keep asks already there at start were for an earlier run: none is done again.
    this.keepSeen = Object.fromEntries(Object.entries(shared("workspaces.scratch.keep") ?? {}).map(([k, v]) => [k, v?.at]));
    this.allowAsked = shared("workspaces.automation.allow")?.at;
    this.cancelAsked = shared("workspaces.automation.cancel")?.at;
    this.folderAsked = shared("workspaces.folder.open")?.at;
    this.wsFileAsked = shared("workspaces.wsfile.open")?.at;
    this.setAsked = shared("workspaces.runner.set")?.at;
    this.arrangeAsked = shared("workspaces.arrange")?.at;
    // A space the runner makes for its runs joins that workspace at once.
    // Settings > Features for the runners here: the file's answer before their first tick,
    // then shared state's flips (followFeatures()).
    this.features = new Features();
    this.hooks = {
      presetsFor, presetLaunch, withTask,
      featureOn: (key) => this.features.on(key),
      // Settings > Automations: ws-agents' copy of the file in shared state, else this copy's own read.
      automationSetting: (key) => automationSetting(shared("workspaces.settings")?.automations ? shared("workspaces.settings") : this.settings, key),
      claim: (space, ws) => {
        this.known.add(space);
        setShared("workspaces.assigned", { ...(shared("workspaces.assigned") ?? {}), [space]: ws });
      },
      // The spaces left with nothing but their holder (holderfacts.js), once this computer's layout is read.
      idleSpaces: () => (machines().find((m) => m.name == null)?.layout === "ready" ? holderOnly(spaces(), panes()) : []),
    };
    this.runner = new Runner(this.hooks);
    this.prs = new PrWatcher();
    // Hand to agent on the bell's and Needs you's pull request rows (prhands.js): here even with the background runner on.
    this.hands = new PrHands();
    // The merges the Merge dialog asks for (mergerun.js): here too even with the background runner on.
    // What one ended goes to whoever watches the cards' pull requests: this copy, or the background runner (as a file).
    this.merges = new MergeRunner((key, cx) => {
      if (this.mine()) this.prs.soon(key);
      else if (this.bg.owner) this.pass(cx, "pr", JSON.stringify({ key }));
      else return false; // who runs them isn't known yet
    });
    if (!checking()) { this.merges.start(cx); cx.timer.every(500, (cx) => this.merges.tick(cx)); }
    this.gh = new GhWatcher();
    this.tell = new SpecsTell(); // Specs' answers to a waiting agent (specstell.js), ticked like prs.js
    this.scratch = new Scratch({
      home, exec, spaces, panes, terminals, run, notify, shared, setShared, readTextFile, writeTextFile, wsDir: dir, platform: () => window()?.platform,
      trash: async (path) => (await exec("sh", ["-c", TRASH, "sh", path, `${home()}/.herdr/scratch/.trash`, `${base(path)}-${Date.now()}`])).stdout.trim(),
    });
    // Commands for this copy: "ws-switcher.scratch-new" (bind it to a key) asks for a scratch
    // space's name, and "ws-switcher.scratch-new/<name>" makes one at once (a script; a blank
    // name is "Scratch <time>"); the scratch toast's Keep is "ws-switcher.scratch-keep/<folder>" (a scratch folder
    // row's Keep and Don't keep come as shared "workspaces.scratch.keep", or "ws-switcher.scratch-row/keep|unkeep/<folder>");
    // a toast about one automation is "ws-switcher.automation/<workspace>/<name>" (automations.js: openAt);
    // "ws-switcher.board", "ws-switcher.worktrees", "ws-switcher.history" and "ws-switcher.notes" show the
    // shown workspace's view full size, and go back to the tabs when it's the one shown (the tab bar's
    // "ws-tabs.view/<view>" does the same for all six, and is the one to bind: it works with the sidebar hidden);
    // "ws-switcher.show/<screen>/<workspace>" only shows it (a toast's action: Notes' Move to the board);
    // "ws-switcher.settings" opens or closes our Settings window (ws-settings) and
    // "ws-switcher.settings/<section>" opens it on that section (features, agents, phone, experimental, look, machines, …; extras is an alias for agents).
    // "ws-switcher.show/board/<workspace>/<card>" also opens that card (a pull request's toast), and
    // "ws-switcher.show/board/<workspace>/<card>/reveal" shows it lit, with no dialog (Specs' Open on board).
    // "ws-switcher.history-at/<app>/<id>[/<workspace>]" opens History at a conversation (a put-back wipe).
    // "ws-switcher.instructions/<workspace>", "ws-switcher.brief/<workspace>" and "ws-switcher.guide" open that
    // file floating in a window, made first when missing (Add rule's toast: openWsFile()).
    // "ws-switcher.window/open/<workspace>" opens it in a Herdr window of its own, and
    // "ws-switcher.window/raise/<workspace>" brings that window forward (windows.js, macOS), and
    // "ws-switcher.window/next" brings the next open window forward (bind it to ⌘` in keys.json).
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        await this.command(c, cx);
      }
    });
    // known: the switch has been read once (nothing runs here before that).
    // owner: the background runner runs them, not this copy.
    this.bg = { known: false, owner: false, rev: null, tries: 0, tried: 0, failed: false };
    // Workspace windows (windows.js): what the other windows show, the assignments they share, and
    // which window runs what only one may (the automations, the watches, the bell's reads, the rings).
    // A destination another window sent (a bell row's, a board card, an agent) opens here once this
    // window shows its own workspace (goHere()).
    this.win = new Windows({ show: (id) => showHere(id), go: (dest, cx) => this.goHere(dest, cx), ready: () => !this.win?.isWindow || Boolean(this.winShown),
      heldAtStart: (id) => this.heldAtStart(id) });
    this.win.start(cx);
    // Always-on agents' store (always.js): read and published in every window, written for this window's asks.
    this.always = new AlwaysStore({ home, exec, readTextFile, writeTextFile, watchFolder, shared, setShared, notify,
      openFile: (path, line) => openFloating(path, { line }), runner: () => this.alwaysRun ?? null, appHome, work: () => this.assistWork ?? null,
      // Build with an agent: the workspace's implementer preset (else its first, else Claude) as a tab in its shown
      // space, else a new space in its root; with neither, the task goes on the clipboard.
      openBuildTab: async ({ ws, prompt, name }) => {
        const def = (shared("workspaces.defs") ?? []).find((d) => d.id === ws) ?? null;
        const all = presetsFor(ws);
        const preset = all.find((p) => p.name === "implementer") ?? all[0] ?? { name: "claude", command: "claude" };
        const assigned = shared("workspaces.assigned") ?? {};
        const mine = spaces().filter((s) => assigned[s.id] === ws && !s.machine);
        const space = mine.find((s) => s.active) ?? mine.find((s) => s.id === (shared("workspaces.last") ?? {})[ws]) ?? mine[0] ?? null;
        if (space || def?.root) { startPreset(preset, def, prompt, null, null, { space: space?.id ?? null, folder: space ? null : def.root, name }); return { opened: true, preset: preset.name }; }
        const r = await exec("sh", ["-c", 'printf %s "$1" | pbcopy', "sh", prompt]).catch(() => ({ code: 1 }));
        if (r.code !== 0) throw new Error("No space to open it in, and the task couldn't be copied");
        return { copied: true };
      } });
    if (!checking()) this.always.start(cx);
    // Workspace connectors (connectors.js): what Workspace settings > Connectors shows, and its sign-ins.
    this.connectors = new ConnectorStore({ home, exec, readTextFile, watchFolder, shared, setShared, appHome, notify,
      // A request's terminal, named as its tab is (a tab nobody named: none, the agent's name is shown).
      who: (t) => {
        const a = agents().find((x) => x.address === t);
        if (a) return a.tab_name || null;
        const p = panes().find((x) => x.terminal === t);
        const tab = p ? spaces().flatMap((sp) => sp.tabs).find((x) => x.id === p.tab) : null;
        return tab?.named ? tab.name : null;
      },
      // The workspace a request's terminal is in: its pane's space, as assigned (the folder the agent runs a command from
      // says nothing about it). null: no space holds it, or the space is kept out of every workspace (the request is refused);
      // undefined: Herdr has no panes yet, so it can't tell.
      where: (t) => {
        if (!panes().length) return undefined;
        const p = panes().find((x) => x.terminal === t);
        const sp = p ? spaces().find((s) => (s.tabs ?? []).some((c) => c.id === p.tab)) : null;
        const w = sp ? (shared("workspaces.assigned") ?? {})[sp.id] : null;
        return typeof w === "string" && w ? w : null;
      } });
    if (!checking()) this.connectors.start(cx);
    // Their checks (alwaysrun.js): here only while this copy runs the automations (mine()); else the background runner.
    this.alwaysRun = new AlwaysRunner({ home, exec, readTextFile, writeTextFile, defs: () => shared("workspaces.defs") ?? [], presetsFor,
      featureOn: (k) => this.features.on(k), log: (m) => console.log(m), secretCli: () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-secret`,
      // One notice per agent and change: a toast here, which ws-toast puts on the desktop while Herdr isn't in front.
      post: (n) => notify({ title: n.title, body: n.body, level: "info", action: n.action }) });
    // The agents of the assistant's tasks (assistwork.js): started here by this window's presses, whoever runs the checks;
    // followed here only while this copy does.
    this.replying = new Set(); // the agents an answer is on its way to, from here
    this.assistWork = new AssistWork({ home, sending: this.replying, exec, files: this.always.files, agents, terminals, defs: () => shared("workspaces.defs") ?? [], presetsFor, spaceFor, log: (m) => console.log(m), appHome, always: () => this.alwaysRun,
      launcher: () => shared("workspaces.launcher") === true, boardOn: () => this.features.on("board"),
      accountLook: (p, id) => this.alwaysRun.accountLook(p, id), conversation: (t, app) => this.runner.conversation(t, app), shell: () => userShell, platform: () => window()?.platform ?? "macos" });
    // The bell's log (notiflog.js): read once, then kept from the timers below. With other windows open,
    // only the leading one reads what's new into it; the others take what it wrote.
    this.notif = new NotifLog((target, cx) => this.openNotification(target, cx), (ask, cx) => this.bellAct(ask, cx),
      () => ({ lead: this.win.leads() !== false, multi: this.win.loaded && this.win.multi() }));
    if (!checking()) cx.spawn(async (cx) => { await this.notif.load(); this.notif.tick(); cx.notify(); });
    // The person's shell, for a preset started into a split (startPreset()).
    if (!checking() && window()?.platform !== "windows") cx.spawn(async () => {
      try { const r = await exec("sh", ["-c", 'printf %s "$SHELL"']); if (r.code === 0 && r.stdout.trim().startsWith("/")) userShell = r.stdout.trim(); } catch { /* Herdr's default */ }
    });
    try { this.adopted = new Set(JSON.parse(localStorage.getItem("adopted") ?? "[]")); } catch { this.adopted = new Set(); }
    this.reload(cx);
    cx.spawn(async (cx) => {
      const text = await readTextFile(`${home()}/${SETTINGS_FILE}`).catch(() => null);
      this.settings = parseSettings(text);
      this.features.fromFile(this.settings, shared("workspaces.settings"));
      this.followFeatures();
      if (this.mine()) this.reload(cx); // the runners load once the answer is known
    });
    this.background(cx);
    cx.timer.every(2000, (cx) => this.background(cx));
    // Herdr rewrites its Settings window at every start: our copy follows (and every few minutes).
    this.settingsCopy(cx);
    cx.timer.every(180000, (cx) => this.settingsCopy(cx));
    // Settings > App icon: a Herdr update replaces Herdr.app, and with it the custom icon, then
    // restarts; mods start fresh, so the pick is put back once, a few seconds in.
    if (!checking()) cx.timer.after(5000, (cx) => this.appIconAgain(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        let paths;
        try { paths = await watchFolder(dir()); }
        catch { cx.timer.every(5000, (cx) => { this.reload(cx); if (this.mine()) this.runner.changed([dir()], cx); }); return; }
        if (notesOnly(paths, dir())) continue; // a note being typed: nothing here reads notes
        this.reload(cx);
        if (this.mine()) this.runner.changed(paths ?? [], cx);
      }
    });
    // The automations for every workspace (~/.herdr/automations), made if it isn't there.
    cx.spawn(async (cx) => {
      await exec("mkdir", ["-p", globalDir()]).catch(() => {});
      for (;;) {
        try { await watchFolder(globalDir()); }
        catch { cx.timer.every(10000, (cx) => { if (this.mine()) this.reload(cx); }); return; }
        if (this.mine()) this.reload(cx);
      }
    });
    // herdr-core's templates: the global presets. The folder may not exist yet.
    cx.spawn(async (cx) => {
      for (;;) {
        try { await watchFolder(templatesDir()); }
        catch { cx.timer.every(10000, (cx) => this.reloadPresets(cx)); return; }
        this.reloadPresets(cx);
      }
    });
    // Placing and following also run here: Herdr doesn't draw while its window is
    // in the background, and a new space waits SETTLE for its folder.
    // Board off: no pull request follow-through or GitHub board item status (no gh, no messages).
    cx.timer.every(100, (cx) => this.drainViews(cx));
    // Says this sidebar copy is running, for the screens that ask it to do things (History, Settings,
    // Files' Cmd-click): they treat it as away when this is missing or older than 15 s.
    if (!checking()) {
      // The tab bar's pins of an older build (its view tabs are always there now): nothing reads them.
      if (shared("workspaces.screens") != null) setShared("workspaces.screens", null);
      if (shared("workspaces.screens.space") != null) setShared("workspaces.screens.space", null);
      setShared("workspaces.switcher.alive", { at: Date.now() });
      cx.timer.every(5000, () => setShared("workspaces.switcher.alive", { at: Date.now() }));
      this.updateInit(cx);
    }
    cx.timer.every(500, (cx) => { this.win.tick(cx); this.sync(); this.readBlock(cx); this.fitBlock(); this.requests(cx); this.notif.tick(); this.followFeatures(); this.followBeside(cx); if (this.mine()) { this.runner.tick(cx); if (!checking()) { this.alwaysRun.tick(cx); this.assistWork.tick(cx); } if (this.features.on("board")) { this.prs.tick(cx); this.gh.tick(cx); } if (this.features.on("specs")) this.tell.tick(cx); } if (this.features.on("board")) this.hands.tick(cx); this.scratch.tick(cx); if (!checking()) { this.always.tick(cx); this.connectors.tick(cx); } if (spaces().some((s) => !this.known.has(s.id))) cx.notify(); });
  }

  async close() {
    if (this.win) await this.win.close();
    if (!props()?.popup) return;
    const o = shared(SWITCHER_MENU);
    if (!o || o.overlay === (props()?.overlay ?? null)) setShared(SWITCHER_MENU, { overlay: null, closedAt: Date.now(), which: this.gear ? "gear" : "switcher" });
  }

  // A command for this copy (see init): "scratch-new", "scratch-keep/…", "automation/…", "show/…", "history-at/…",
  // "settings…", a view's key. The bell's items with such an action come here too (openNotification()).
  async command(c, cx) {
    try {
      // "instructions/<id>", "brief/<id>", "guide": read once (only a known workspace's id counts).
      const file = fileCommand(c, (shared("workspaces.defs") ?? []).map((d) => d.id));
      if (c === "scratch-new") askScratch();
      else if (c.startsWith("scratch-new/")) await this.scratch.create(c.slice("scratch-new/".length));
      // "window/open/<workspace>" opens it in a window of its own (or brings that one forward),
      // "window/raise/<workspace>" brings its window forward (windows.js; a failed try's toast).
      else if (c.startsWith("window/open/")) { const ws = c.slice("window/open/".length); if ((shared("workspaces.defs") ?? []).some((d) => d.id === ws)) await this.win.open(ws, cx); }
      // "window/next" brings the next open window forward (a key bound to ws-switcher.window/next).
      else if (c === "window/next") await this.win.next(cx);
      else if (c.startsWith("window/raise/")) { const ws = c.slice("window/raise/".length); if ((shared("workspaces.defs") ?? []).some((d) => d.id === ws)) await this.win.raise(ws, cx); }
      else if (screenOf(c) && !screenOf(c).space) this.toggleScreen(c, cx);
      else if (c.startsWith("scratch-keep/")) await this.scratch.keep(c);
      else if (c.startsWith("scratch-row/")) await this.scratch.setKept(c);
      else if (c.startsWith("automation/")) this.openAutomation(c);
      else if (c.startsWith("show/")) this.showScreen(c, cx);
      else if (c.startsWith("history-at/")) this.historyAt(c, cx);
      // Always-on agents' actions (always.js command()): create, rename, ask.
      else if (c.startsWith("always/")) await this.always.command(c, (ws) => presetsFor(ws)[0]?.name ?? "claude");
      else if (c === "settings" || c.startsWith("settings/")) openSettings(c.slice("settings/".length), cx);
      else if (file) this.openWsFile(file.which, file.id, cx);
    } catch (e) { notify({ title: commandFailTitle(c, (k) => screenOf(k)?.name ?? null), body: String(e?.message ?? e), level: "error" }); }
  }

  // A notification's row was clicked (notif.js buildItems' target): its agent, its run's tab, the run
  // in History, the card on its board, the automation, or the command it carries. What's shown full
  // size gives way to the terminals for an agent or a tab.
  openNotification(target, cx) {
    if (!target || typeof target !== "object") return;
    // In a workspace another window shows (windows.js): that window opens it and comes forward.
    if (this.elsewhere(target)) return;
    const back = () => { if (shared("workspaces.screen")) setShared("workspaces.screen", null); };
    const id = (v) => (/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(String(v ?? "")) ? String(v) : null);
    switch (target.kind) {
      case "agent":
        if (!target.terminal) return;
        back();
        run("agent.focus", { terminal: String(target.terminal) });
        return;
      case "tab":
        if (!target.tab) return;
        back();
        run("tab.select", { id: String(target.tab) });
        return;
      case "history": {
        if (!featureOn("history")) return;
        const ws = id(target.ws) && (shared("workspaces.defs") ?? []).some((d) => d.id === target.ws) ? target.ws : null;
        this.openHistory(ws, cx);
        setShared("workspaces.history.open", { ws, runId: String(target.runId ?? ""), at: Date.now() });
        return;
      }
      case "board": {
        const ws = id(target.ws);
        if (!ws || !featureOn("board")) return;
        this.openScreen(ws, "board", cx);
        if (id(target.taskId)) setShared("workspaces.board.open", { ws, taskId: target.taskId, at: Date.now() });
        return;
      }
      case "automation": {
        const ws = target.ws === "*" ? "-" : id(target.ws), name = id(target.name);
        if (ws && name) this.openAutomation(`automation/${ws}/${name}`);
        return;
      }
      case "vault": {
        // A Vault usage note: the Vault dialog, on the workspace the use was in.
        if (!featureOn("vault")) return;
        const ws = id(target.ws) && (shared("workspaces.defs") ?? []).some((d) => d.id === target.ws) ? target.ws : shared("workspaces.active") ?? null;
        openOverlay({ mod: "ws-vault", kind: "dialog", modal: true, width: 940, height: 680, props: { workspace: ws } });
        return;
      }
      case "action": {
        const name = String(target.name ?? "");
        if (name.startsWith("ws-switcher.")) { this.command(name.slice("ws-switcher.".length), cx); return; }
        if (name) run(name, target.args ?? {});
        return;
      }
    }
  }

  // A destination's workspace, when another window shows it: sent there (true); else false, opened here.
  elsewhere(dest) {
    if (!this.win?.loaded) return false;
    if (dest?.kind === "action" && opensIt(shared(ALWAYS_KEY)?.assistant, dest.name)) return false; // the assistant's page opens here
    return this.away(goWorkspace(dest, { agents: agents(), spaces: spaces(), assigned: shared("workspaces.assigned") ?? {} }), dest);
  }

  // sendElsewhere(), but never for what another window sent here: that opens here, so two windows whose
  // records are a moment old can't pass it back and forth.
  away(ws, go) { return !this.goingHere && sendElsewhere(ws, go); }

  // Herdr reopened on workspace `id` while another window still shows it (windows.js): this window shows the
  // one visited last that no window shows (else the first such), or All spaces on a space no other window's
  // workspace has, and says so.
  heldAtStart(id) {
    const defs = (shared("workspaces.defs") ?? []).map((d) => d.id);
    const free = (x) => x !== id && defs.includes(x) && !this.win.holds(x);
    const next = (shared("workspaces.order")?.recent ?? []).find(free) ?? defs.find(free) ?? null;
    showHere(next);
    if (!next) {
      const assigned = shared("workspaces.assigned") ?? {};
      const other = (s) => assigned[s.id] === id || this.win.holds(assigned[s.id]);
      const sp = spaces(), shown = sp.find((s) => s.active);
      const to = shown && other(shown) ? sp.find((s) => !other(s)) : null;
      if (to) { this.shown = to.id; run("space.select", { id: to.id }); }
    }
    const name = (x) => (shared("workspaces.defs") ?? []).find((d) => d.id === x)?.name ?? x;
    notify({ title: `${name(id)} is open in its own window`, body: `This window shows ${next ? name(next) : "All spaces"}. Click to bring ${name(id)}'s window forward.`,
      level: "info", action: { name: `ws-switcher.window/raise/${id}`, args: {} } });
  }

  // A destination another window sent (windows.js takeGo(), cleanGo()): opened here as its own click opens it.
  goHere(dest, cx) {
    this.goingHere = true;
    try { this.goHereNow(dest, cx); } finally { this.goingHere = false; }
  }

  goHereNow(dest, cx) {
    if (dest.kind === "investigate") return this.investigate(dest.runId, cx, dest.word ?? null);
    if (dest.kind === "space") {
      if (!spaces().some((s) => s.id === dest.space)) return;
      if (shared("workspaces.screen")) setShared("workspaces.screen", null);
      run("space.select", { id: dest.space });
      if (dest.tab) run("tab.select", { id: dest.tab });
      if (dest.pane && panes().some((p) => p.pane === dest.pane)) run("pane.focus", { pane: dest.pane });
      return;
    }
    const sp = dest.specs;
    if (sp?.spec) setShared(SPECS_OPEN_KEY, { workspace: sp.workspace, spec: sp.spec, at: Date.now() });
    else if (sp?.id) setShared(SPECS_OPEN_KEY, { workspace: sp.workspace, id: sp.id, at: Date.now() });
    this.openNotification(dest, cx);
  }

  // An Allow or a Reply from a row of the bell's list opened in place, or of Needs you's (ws-inbox), which asks the
  // same way (notiflog.js passes them on). Each is answered by its ask's id in ANSWERS_KEY; a refusal also says so
  // as a toast unless the place it was asked from is up to show it: Needs you's asks (from: "inbox") by Needs you
  // being the screen shown, the bell's by its list being open (Needs you shows only answers to its own asks).
  bellAct(ask, cx) {
    const id = String(ask?.id ?? "");
    if (!id) return;
    const answer = (entry) => {
      setShared(ANSWERS_KEY, putAnswer(shared(ANSWERS_KEY), id, entry, Date.now()));
      const shown = ask.from === "inbox" ? shared("workspaces.screen")?.screen === "inbox" : Boolean(shared("workspaces.notifications.open")?.overlay);
      if (entry.state === "failed" && !shown) {
        notify({ title: entry.kind === "allow" ? `Didn't allow ${String(ask.name ?? "it")}'s ${ask.part === "script" ? "script" : "check"}` : entry.kind === "hand" ? "Didn't hand it to an agent" : "Didn't send your reply", body: entry.why, level: "warning" });
      }
    };
    cx.spawn(async () => {
      try {
        if (ask.action === "allow") answer({ kind: "allow", ...(await this.bellAllow(ask)) });
        else if (ask.action === "reply") answer({ kind: "reply", ...(await this.bellReply(ask)) });
        // Hand to agent on a pull request row: taken or refused at once (prhands.js press), the work goes on after.
        else if (ask.action === "hand") answer({ kind: "hand", ...(this.features.on("board") ? this.hands.press(ask, cx) : { state: "failed", why: "The board is off in Settings > Features." }) });
      } catch (e) { answer({ kind: ask.action, state: "failed", why: String(e?.message ?? e) }); }
    });
  }

  // Allow from the bell: the automation's file is read again here, and only when its check (or script) is
  // still exactly the text the row showed does it go to the runner, the way the Automations screen's Allow
  // does (shared workspaces.automation.allow, which requests() and the runner take from there).
  async bellAllow(ask) {
    const plain = (v) => PLAIN_NAME.test(String(v ?? ""));
    const global = ask.workspace === "*";
    if ((!global && !plain(ask.workspace)) || !plain(ask.name) || typeof ask.text !== "string" || ask.text.length > TEXT_MAX) return { state: "failed", why: "That can't be allowed from here." };
    const def = global ? null : (shared("workspaces.defs") ?? []).find((d) => d.id === ask.workspace && !d.error);
    if (!global && !def?.dir) return { state: "failed", why: "Its workspace isn't there any more." };
    const file = global ? `${globalDir()}/${ask.name}.md` : `${def.dir}/automations/${ask.name}.md`;
    const text = await readTextFile(file).catch(() => null);
    const disk = text == null ? null : parseAutomation(ask.name, file, text, global ? "global" : "workspace");
    const v = allowVerdict({ part: ask.part, text: ask.text }, disk);
    if (!v.ok) return { state: "failed", why: v.why };
    setShared("workspaces.automation.allow", { workspace: global ? "*" : def.id, name: ask.name, [ask.part]: ask.text, at: Date.now() });
    return { state: "done", why: null };
  }

  // Reply from the bell: typed in while its screen is still the one the row showed (askfacts.js sendReply, which refuses a
  // menu and a second one at a time; the assistant's tasks answer their agents through it too).
  async bellReply(ask) {
    if (!Array.isArray(ask.screen) || ask.screen.length > SCREEN_MAX) return { state: "failed", why: "That can't be sent from here." };
    return sendReply({ hc, sending: this.replying, address: ask.address, text: ask.text, same: (screen) => sameScreen(screen, ask.screen) });
  }

  reload(cx) {
    cx.spawn(async (cx) => {
      const gen = this.arrangeGen;
      const saved = await loadOrder();
      const noFile = [];
      const defs = await loadDefs(saved, noFile);
      this.loaded = true;
      // A workspace.jsonc that read before and doesn't now (a save with a mistake): said once, not only in
      // the menu row's tooltip. Not at start: a file broken then is the row's dim name and tooltip.
      const readBefore = this.readOk ?? null;
      this.readOk = new Map(defs.filter((d) => !d.error).map((d) => [d.id, d.name]));
      // Read again a moment later first: an editor that empties the file before it writes it is no mistake.
      if (readBefore) for (const d of defs) if (d.error && readBefore.has(d.id)) cx.timer.after(1500, (cx) => cx.spawn(async () => {
        const text = await readTextFile(`${d.dir}/workspace.jsonc`).catch(() => null);
        let error = null;
        try { parseJsonc(text ?? ""); } catch (e) { error = String(e?.message ?? e); }
        if (text !== null && error) notify({ title: `${readBefore.get(d.id)}'s workspace.jsonc doesn't read`, body: `Edit its settings from the switcher menu (right-click “${d.id}”): ${error}`, level: "error" });
      }));
      // What's shown already has a drag or group change being written: only a read
      // that began after it was written may replace it.
      if (!this.arranging && gen === this.arrangeGen) {
        this.noFile = new Set(noFile); // together with defs: sync() looks at both
        if (JSON.stringify(defs) !== JSON.stringify(shared("workspaces.defs") ?? [])) setShared("workspaces.defs", defs);
        if (JSON.stringify(saved) !== JSON.stringify(shared("workspaces.order") ?? null)) setShared("workspaces.order", saved);
        this.orders?.forget(); // the memory is the file now: nothing waits to be saved
      }
      // The Scratch workspace is there from the first run (scratch.js); the folder watch reloads.
      if (this.scratch && !this.scratchChecked) {
        this.scratchChecked = true;
        try { await this.scratch.firstRun(); }
        catch (e) { notify({ title: "Couldn't make the Scratch workspace", body: String(e?.message ?? e), level: "error" }); }
      }
      // Only when it changes: writing it wakes watchFolder (and this) again.
      const index = `${dir()}/.index`, text = indexText(defs);
      try {
        const old = await readTextFile(index);
        if (old !== text) await writeTextFile(index, text, old);
      } catch {} // a stale snapshot: the next change writes it
      await this.loadPresets(defs);
      if (this.mine()) {
        await this.runner?.load(cx);
        await this.prs?.load();
        await this.gh?.load();
      }
      cx.notify();
    });
  }

  // herdr-ws-icon reapply: the icon picked in Settings > App icon back on the Herdr.app this
  // Herdr runs from (Herdr's exec starts it directly, so it finds the app by its parent) and
  // the sidebar's copy back under the app home. Nothing picked, or still on: it changes nothing.
  // The sidebar's logo (ws-chrome) reads the state file itself.
  appIconAgain(cx) {
    cx.spawn(async () => {
      const bin = `${appHome()}/mods/ws-switcher/bin/herdr-ws-icon`, args = ["reapply", "--app-home", appHome()];
      const r = await (window()?.platform === "windows" ? exec(bin, args, { timeout: 60000 }) : exec("env", [`HOME=${home()}`, bin, ...args], { timeout: 60000 }))
        .catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
      if (r.code !== 0) console.log(`ws-switcher: herdr-ws-icon reapply: ${String(r.stdout || r.stderr).trim().slice(0, 300)}`);
    });
  }

  // ws-settings' main.js: Herdr's Settings window (frame/settings/main.js) with Features,
  // Agents and Experimental, built by settingsbuild.js. Rebuilt only when Herdr's file changed since the last
  // look and written only when the text differs, so writing it (which reloads ws-settings)
  // never loops. Not before ws-settings is installed (its extras.js is there), and never
  // during a check (appHome() is then the person's own Herdr home). Each patched copy built (at start,
  // and when Herdr's file changed) is loaded by `herdr-app check` first (settingsLoads()): one that doesn't load (a name only Herdr's own Settings
  // can import, say) is written as the fallback, its header saying why; a check that can't say (no
  // herdr-app, too slow) keeps the patched copy, with a line in Herdr's log, or the fallback already
  // written for this Herdr file (isLoadFallback()), which is left alone.
  settingsCopy(cx) {
    if (checking() || this.settingsBusy) return;
    this.settingsBusy = true;
    cx.spawn(async () => {
      try {
        const source = await readTextFile(`${appHome()}/${SETTINGS_SOURCE}`).catch(() => null);
        const seen = source == null ? "none" : hash(source);
        if (seen !== this.settingsSeen && (await readTextFile(`${appHome()}/mods/ws-settings/extras.js`).catch(() => null)) != null) {
          const meta = { version: updates()?.app?.version };
          let r = buildSettings(source, meta);
          const target = `${appHome()}/${SETTINGS_TARGET}`;
          const old = await readTextFile(target).catch(() => null);
          // Checked even when it's the copy in place: one kept earlier, unchecked, may not load.
          let keep = false;
          if (r.ok) {
            const v = await this.settingsLoads(r.text);
            if (v.ok === false) r = loadFallback(source, meta, v.why);
            else if (v.ok === null) {
              // The check can't say, so the patched copy is kept as built, unless the fallback this check wrote
              // for this very source is in place: the patched copy is known not to load, so nothing is written
              // (and no second toast later, when the check works again and writes that same fallback).
              keep = isLoadFallback(old, source);
              console.log(`ws-switcher: couldn't check the new ws-settings (${v.why}); keeping ${keep ? "the fallback in place" : "it as built"}`);
            }
          }
          if (r.note) console.log(`ws-switcher: ${r.note}`);
          if (!keep && old !== r.text) {
            await writeTextFile(target, r.text, old ?? undefined);
            if (!r.ok) notify({ title: "Settings shows only the package's sections for now", level: "warning",
              body: "Herdr's Settings changed in a way the package's copy can't follow yet: until the package is updated, the footer's Settings has only the package's own sections, Updates among them, and a button to Herdr's own." });
          }
          this.settingsSeen = seen;
        }
      } catch (e) { console.log(`ws-switcher: couldn't write ws-settings: ${e?.message ?? e}`); }
      this.settingsBusy = false;
    });
  }

  // Workspaces' update check (updatefacts.js). At start: the installed VERSION published, a look left
  // "checking" by a reload ended, and the first look FIRST from now unless one ended in the last AGAIN
  // (a mod reload). Then updateTick() on the 500 ms tick.
  updateInit(cx) {
    const now = Date.now(), u = shared(UPDATES_KEY);
    this.updStarted = now;
    this.updTried = lookedLately(u?.tried, now) ? Number(u.tried) : 0;
    this.updAsked = shared(UPDATES_ASK)?.at ?? null; // an ask from before this start isn't taken
    this.updBusy = false;
    cx.spawn(async () => {
      const installed = await this.installedVersion();
      const was = shared(UPDATES_KEY) ?? {};
      setShared(UPDATES_KEY, { latest: null, checked: null, error: null, tried: null, repo: null, ...was,
        installed, read: true, checking: false, ready: was.error ? null : readyOf(installed, was.latest) });
    });
    cx.timer.every(500, (cx) => this.updateTick(cx));
  }
  async installedVersion() {
    return parseVersion(await readTextFile(`${appHome()}/mods/ws-switcher/VERSION`).catch(() => null));
  }
  // A look when Settings asks (Check now: whatever the switch says), or when one is due (the switch on).
  updateTick(cx) {
    if (checking()) return;
    const now = Date.now(), ask = shared(UPDATES_ASK);
    const at = typeof ask?.at === "number" ? ask.at : null;
    if (at !== this.updAsked) {
      this.updAsked = at;
      if (at && now - at >= 0 && now - at < ASK_WAIT) return this.updateCheck(cx);
    }
    const auto = autoOn(shared("workspaces.settings") ?? this.settings);
    if (lookDue({ now, tried: this.updTried, auto, installed: shared(UPDATES_KEY)?.installed, startedAt: this.updStarted })) this.updateCheck(cx);
  }
  // One look: VERSION read again, then GitHub's releases/latest redirect (LOOKUP_SH: a HEAD, no token),
  // published as UPDATES_KEY. One at a time: a press or a tick during a look joins it. A failure is its
  // words in `error`, with no version offered; no VERSION, no request.
  updateCheck(cx) {
    if (this.updBusy || checking()) return;
    this.updBusy = true;
    this.updTried = Date.now(); // a tick meanwhile doesn't count it due again
    cx.spawn(async () => {
      const was = shared(UPDATES_KEY) ?? {};
      const keep = { latest: was.latest ?? null, checked: was.checked ?? null, repo: was.repo ?? null };
      let installed = null;
      try {
        installed = await this.installedVersion();
        if (!installed) {
          setShared(UPDATES_KEY, { ...keep, installed: null, read: true, ready: null, checking: false, error: null, tried: Date.now() });
          return;
        }
        // A release found before stays offered while this look runs (its dots and row stay); the look's end settles it.
        setShared(UPDATES_KEY, { ...keep, installed, read: true, ready: readyWhileLooking(installed, was), checking: true, error: null, tried: was.tried ?? null });
        const r = await exec("sh", ["-c", LOOKUP_SH]).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
        const l = parseLookup(r), now = Date.now();
        if (l.error) console.log(`ws-switcher: couldn't look for a Workspaces update: ${l.error}`);
        setShared(UPDATES_KEY, l.error
          ? { ...keep, repo: l.repo, installed, read: true, ready: null, checking: false, error: l.error, tried: now }
          : { latest: l.latest, checked: now, repo: l.repo, installed, read: true, ready: readyOf(installed, l.latest), checking: false, error: null, tried: now });
      } catch (e) {
        setShared(UPDATES_KEY, { ...keep, installed, read: true, ready: null, checking: false, error: String(e?.message ?? e), tried: Date.now() });
      } finally {
        this.updTried = Date.now();
        this.updBusy = false;
      }
    });
  }

  // Whether a ws-settings main.js loads: a copy of the ws-settings folder with it, in the app home's
  // data/ws-switcher/settings-check/, given to `herdr-app check` (CHECK_SH, at most 60 s), then removed.
  // checkVerdict()'s { ok, why }: ok null when the check itself couldn't say.
  async settingsLoads(text) {
    const dir = `${appHome()}/data/ws-switcher/settings-check/ws-settings`;
    try {
      const c = await exec("sh", ["-c", COPY_SH, "sh", `${appHome()}/mods/ws-settings`, dir]);
      if (c.code !== 0) return { ok: null, why: `couldn't copy ws-settings to check it: ${String(c.stderr || c.stdout).trim()}` };
      await writeTextFile(`${dir}/main.js`, text);
      return checkVerdict(await exec("sh", ["-c", CHECK_SH, "sh", dir, "60"]));
    } catch (e) {
      return { ok: null, why: String(e?.message ?? e) };
    } finally {
      await exec("rm", ["-rf", dir]).catch(() => {});
    }
  }

  // This copy runs the automations and follows the pull requests itself (once it knows
  // what Settings > Features says).
  mine() { return this.bg.known && !this.bg.owner && this.features.known; }

  // Settings > Features' flips, from shared state; one line in Herdr's log for each.
  followFeatures() {
    if (!this.features.known) return;
    const before = this.featuresSaid ?? null;
    this.features.follow(shared("workspaces.settings"));
    const now = Object.fromEntries(Object.keys(FOLLOWED).map((k) => [k, this.features.on(k)]));
    for (const f of flips(before, now)) console.log(`ws-switcher: ${FOLLOWED[f.key][f.on ? "on" : "off"]}`);
    this.featuresSaid = now;
  }

  // Every 2s: who runs them, and, when it's the background runner, what it has for the window.
  background(cx) {
    if (this.bgBusy) return;
    this.bgBusy = true;
    cx.spawn(async (cx) => {
      try {
        const at = runnerDir(), b = this.bg, now = Date.now();
        const on = ((await readTextFile(`${at}/switch`)) ?? "").trim() === "on";
        let alive = null;
        try { alive = JSON.parse((await readTextFile(`${at}/alive`)) ?? "null"); } catch {}
        const running = Boolean(alive && now - alive.at < 30000);
        // With other windows open (windows.js), one leads: only it starts the background runner, runs them
        // when that's off, and shows its notes. Not known yet (the windows' records are being read): wait.
        const lead = this.win.leads();
        if (lead === null) return;
        if (!on || running) { b.tries = 0; b.failed = false; }
        // Herdr on your phone (herdr-ws-phone, macOS): its own program runs from login on; if it's turned on and isn't
        // there when Herdr opens, it's started, once. Settings > Phone says so when that didn't help.
        if (lead && !b.phone && window()?.platform === "macos") {
          b.phone = true;
          if (((await readTextFile(`${home()}/.herdr/phone/switch`).catch(() => null)) ?? "").trim() === "on") {
            exec("env", [`HOME=${home()}`, `${appHome()}/mods/ws-switcher/bin/herdr-ws-phone`, "--start"], { timeout: 60000 })
              .then((r) => { if (r.code) console.log(`ws-switcher: herdr-ws-phone --start: ${String(r.stderr).trim()}`); }, () => {});
          }
        }
        // Pictures from a phone stay 30 days, also while its program is off: once a day, for as long as there are any.
        if (lead && Math.abs(now - (b.pictures ?? 0)) >= 86400000 && window()?.platform === "macos") {
          b.pictures = now;
          if (await exists(`${home()}/.herdr/phone/pictures`)) {
            exec("env", [`HOME=${home()}`, `${appHome()}/mods/ws-switcher/bin/herdr-ws-phone`, "--tidy"], { timeout: 60000 })
              .then((r) => { if (r.code) console.log(`ws-switcher: herdr-ws-phone --tidy: ${String(r.stderr).trim()}`); }, () => {});
          }
        }
        // A phone draws a session in this theme's colors: they're written down for that program whenever they change.
        if (lead && shared("workspaces.settings")?.experimental?.phone === true && window()?.platform === "macos") {
          const c = theme(), ansi = Array.from({ length: 16 }, (_, i) => c[`ansi${i}`]);
          const text = `${JSON.stringify({ fg: c.foreground, bg: c.background, cursor: c.foreground, ansi })}\n`, at = `${home()}/.herdr/phone`;
          if (text !== b.colors && ((await readTextFile(`${at}/switch`).catch(() => null)) ?? "").trim() === "on") {
            const was = await readTextFile(`${at}/colors.json`).catch(() => null);
            if (was !== text) await writeTextFile(`${at}/colors.json`, text, was);
            b.colors = text;
          }
        }
        // On but not running (the computer restarted, or it stopped): start it. After
        // three tries, this copy runs them while Herdr is open, and says so once.
        if (lead && on && !running && !b.failed && now - b.tried > 20000) {
          if (b.tries >= 3) {
            b.failed = true;
            notify({
              title: "The background runner didn't start", level: "warning",
              body: `${b.why || "It gave no reason."} Herdr runs your automations itself while it's open. herdr-ws-runner --status says more.`,
            });
          } else {
            b.tries++;
            b.tried = now;
            const r = await exec(`${appHome()}/mods/ws-switcher/bin/herdr-ws-runner`, ["--start"], { timeout: 60000 }).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
            b.why = r.code === 0 ? null : String(r.stderr ?? "").trim().split("\n").pop();
          }
        }
        // Who runs them: the background runner (on, and for a window that doesn't lead, running), else
        // the leading window. owner: not this copy.
        const bgRuns = on && !b.failed && (lead || running);
        const owner = bgRuns || !lead;
        if (!b.known || owner !== b.owner) {
          b.known = true;
          b.owner = owner;
          b.rev = null;
          this.win.stateText = undefined;
          // Ours again (or for the first time): from what the file remembers.
          if (!owner) { this.runner = new Runner(this.hooks); this.prs = new PrWatcher(); this.gh = new GhWatcher(); this.reload(cx); }
        }
        if (!bgRuns && !lead) await this.win.takeState();
        else if (!bgRuns && this.win.others().length) this.win.publishState();
        if (bgRuns && running && alive.rev !== b.rev) {
          let state = null;
          try { state = JSON.parse((await readTextFile(`${at}/state.json`)) ?? "null"); } catch {}
          if (state) {
            b.rev = alive.rev;
            for (const [key, value] of [["workspaces.automations", state.automations ?? {}], ["workspaces.automations.global", state.global ?? []], ["workspaces.automation.runs", state.runs ?? []], ["workspaces.prs", state.prs ?? {}], ["workspaces.github", state.github ?? {}], [LIST_AT.allow, state.automationsAt ?? null], [LIST_AT.prs, state.prsAt ?? null]]) {
              if (JSON.stringify(value) !== JSON.stringify(shared(key) ?? null)) setShared(key, value);
            }
          }
        }
        if (lead) {
          await this.notes();
          this.adopt();
        }
        // Start at login: its LaunchAgent file on macOS, its systemd user unit on Linux
        // (herdr-ws-runner --login on writes either). "plist" names whichever file it is.
        // Windows: its scheduled task, as Task Scheduler says (asked at most every 30 seconds,
        // and again after a switch).
        const platform = window()?.platform;
        const plist = platform === "macos" ? `${home()}/Library/LaunchAgents/dev.herdr.ws-runner.plist`
          : platform === "windows" ? "Task Scheduler: \\Herdr\\herdr-ws-runner"
          : `${home()}/.config/systemd/user/herdr-ws-runner.service`;
        let login = false;
        if (platform === "windows") {
          if (!this.loginTask || Date.now() - this.loginTask.at > 30000) {
            const r = await exec("schtasks", ["/query", "/tn", "\\Herdr\\herdr-ws-runner"], { timeout: 15000 }).catch(() => null);
            this.loginTask = { at: Date.now(), on: r?.code === 0 };
          }
          login = this.loginTask.on;
        } else login = (platform === "macos" || platform === "linux") && (await readTextFile(plist).catch(() => null)) !== null;
        const say = { on, running, via: running ? alive.via ?? "hc" : null, pid: running ? alive.pid ?? null : null, login, plist };
        if (JSON.stringify(say) !== JSON.stringify(shared("workspaces.runner") ?? null)) setShared("workspaces.runner", say);
      } finally {
        this.bgBusy = false;
      }
      cx.notify();
    });
  }

  // The background runner's toasts: files it left, shown once. Many at once (Herdr
  // was closed) become one.
  async notes() {
    const at = `${runnerDir()}/notes`;
    let names = [];
    try { names = (await fs.readdir(at)).filter((n) => n.endsWith(".json")).sort(); } catch { return; }
    if (!names.length) return;
    const list = [];
    for (const n of names) {
      try {
        const note = JSON.parse((await readTextFile(`${at}/${n}`)) ?? "null");
        if (note?.title) {
          // The bell keeps each one worth it, with its own time, before many become one toast.
          this.notif?.record(note);
          delete note.at;
          list.push(note);
        }
      } catch {}
    }
    await exec("rm", ["-f", ...names.map((n) => `${at}/${n}`)]).catch(() => {});
    if (list.length <= 3) { for (const n of list) notify(n); return; }
    notify({
      title: `${list.length} updates from your automations`,
      body: `${list.slice(-6).map((n) => n.title).join("; ")}${list.length > 6 ? "; and earlier ones" : ""}.`,
      level: list.some((n) => n.level === "error" || n.level === "warning") ? "warning" : "info",
      ...(featureOn("automations") ? { action: { name: "mod.open", args: { name: "ws-automations" } } } : {}),
    });
  }

  // "automation/<workspace>/<name>": a toast about one automation was clicked. Opens the
  // Automations screen for that workspace with the automation picked ("-": one for every
  // workspace, in the workspace on screen). The words come from a command's text, so they're
  // only looked up among what's loaded. One that's gone since: the screen for its workspace,
  // or as the footer opens it.
  openAutomation(c) {
    if (!featureOn("automations")) return; // off in Settings > Features: its screen isn't there
    const [, ws, name] = c.split("/");
    const defs = (shared("workspaces.defs") ?? []).filter((d) => !d.error);
    const active = shared("workspaces.active") ?? null;
    const workspace = ws === "-" ? active ?? defs[0]?.id ?? null : defs.some((d) => d.id === ws) ? ws : null;
    const a = workspace ? ((shared("workspaces.automations") ?? {})[workspace] ?? []).find((x) => x.name === name && (ws !== "-" || x.scope === "global")) : null;
    openOverlay({
      mod: "ws-automations", kind: "dialog", modal: true, width: 940, height: 680,
      props: a ? { workspace, pick: { scope: a.scope ?? "workspace", name: a.name } } : { workspace: workspace ?? active },
    });
  }

  // Runs the background runner started arrive as bare terminals with Herdr's labels:
  // their space joins the workspace and is called Automations, their tab is called
  // after the automation. Once each, so a name you change stays.
  adopt() {
    const runs = (shared("workspaces.automation.runs") ?? []).filter((r) => r.adopt && r.space && r.tab);
    const tasks = shared("workspaces.always")?.assistant?.adopt ?? [];
    const list = terminals(), phones = phoneStarts(list);
    if (!runs.length && !tasks.length && !phones.length) return;
    // A tab whose session a phone named keeps that name: names() puts it on, and spaces() here may not show it yet.
    const byPhone = new Set(list.filter((x) => phoneNamed(x.labels)).map((x) => x.labels["herdr.tab"]));
    const sp = spaces();
    let changed = false;
    // A space that's gone is forgotten: the runner makes it again under the same id
    // for a later run, and it's then claimed and named as the first time.
    if (sp.length) for (const k of [...this.adopted]) if (k.startsWith("s:") && !sp.some((x) => x.id === k.slice(2))) { this.adopted.delete(k); changed = true; }
    for (const r of runs) {
      const s = sp.find((x) => x.id === r.space);
      if (!s) continue;
      if (!this.adopted.has(`s:${s.id}`)) {
        this.adopted.add(`s:${s.id}`);
        changed = true;
        this.hooks.claim(s.id, r.ws);
        if (!s.named) run("space.rename", { id: s.id, name: "Automations" });
      }
      if (this.adopted.has(r.id)) continue;
      const tab = (s.tabs ?? []).find((t) => t.id === r.tab);
      if (!tab) continue;
      this.adopted.add(r.id);
      changed = true;
      if (tab.name !== r.name && !byPhone.has(tab.id)) run("tab.rename", { id: tab.id, name: r.name });
    }
    // The tabs of the assistant's agents, named after their tasks. A space made for one joins the task's workspace, and is
    // named by its folder as any new one; one that was there stays as it is.
    const holders = tasks.length ? holderTabIds(panes()) : null;
    for (const r of tasks) {
      const s = sp.find((x) => x.id === r.space), tab = (s?.tabs ?? []).find((t) => t.id === r.tab), key = `a:${r.tab}`;
      if (!tab || this.adopted.has(key)) continue;
      this.adopted.add(key);
      changed = true;
      if (realTabs(s, holders).every((t) => t.id === r.tab) && (shared("workspaces.assigned") ?? {})[s.id] !== r.ws) this.hooks.claim(s.id, r.ws);
      if (tab.name !== r.name && !byPhone.has(tab.id)) run("tab.rename", { id: tab.id, name: r.name });
    }
    // The tab of a session that a phone started is called after its agent or preset, unless it has a name (sync() gives its space to
    // the workspace, and that keeps Herdr's own name).
    for (const { space, tab: id, name } of phones) {
      const tab = (sp.find((x) => x.id === space)?.tabs ?? []).find((t) => t.id === id), key = `p:${id}`;
      if (!tab || this.adopted.has(key)) continue;
      this.adopted.add(key);
      changed = true;
      if (!tab.named && !byPhone.has(id)) run("tab.rename", { id, name });
    }
    if (changed) { try { localStorage.setItem("adopted", JSON.stringify([...this.adopted].slice(-300))); } catch {} }
  }

  // The names a phone gave sessions of this Mac, put on their tabs and panes (namefacts.js): the rename at the first look
  // that has the session's pane, and at a later one, when the window has written its layout, the word that it's there
  // (ws.name.in), at most three times. Until then the phones read the name from the labels. The same for the name a phone
  // gave a new space (spacefacts.js): put on a space that has none of its own, and the word (ws.phone.space.in) either way.
  names(list, now) {
    // Not "isn't false": until a window has read what other windows there are, it can't tell whether it leads.
    if (this.win?.leads() !== true || machines().find((m) => m.name == null)?.layout !== "ready") return;
    // Whether this one is being put on: then only the word is left to say.
    const putting = (key, terminal, word) => {
      const put = this.naming.get(key);
      if (put && put.tries < 3 && now - put.at >= 400) { put.tries++; put.at = now; exec("hc", ["label", terminal, word]).catch(() => {}); }
      return Boolean(put);
    };
    let ps = null, tabs = null;
    for (const t of list) {
      const a = t.address?.includes("/") ? null : asked(t.labels);
      if (!a) continue;
      const key = `${t.address} ${a.at}`;
      if (putting(key, t.address, `ws.name.in=${a.at}`)) continue;
      ps ??= panes();
      tabs ??= new Map(spaces().flatMap((s) => (s.machine ? [] : s.tabs ?? [])).map((c) => [c.id, c]));
      const pane = ps.find((p) => p.terminal === t.address), tab = tabs.get(pane?.tab);
      if (!tab) continue; // no pane: it stays asked, and counts on the phones all the same
      this.naming.set(key, { tries: 0, at: now });
      for (const [command, args] of renames(a.name, pane, Number(tab.panes ?? 1), a.off)) run(command, args);
    }
    for (const s of spaceNames(list, spaces())) {
      const key = `space ${s.terminal} ${s.act}`;
      if (putting(key, s.terminal, `${SPACE_IN}=${s.act}`)) continue;
      this.naming.set(key, { tries: 0, at: now });
      if (s.name) run("space.rename", { id: s.id, name: s.name });
    }
  }

  reloadPresets(cx) {
    cx.spawn(async (cx) => { await this.loadPresets(shared("workspaces.defs") ?? []); cx.notify(); });
  }

  // Publishes { global, workspaces: { id: [...] } } and whether the launcher is installed.
  async loadPresets(defs) {
    const presets = { global: await loadPresetDir(templatesDir(), "global"), workspaces: {} };
    for (const d of defs) presets.workspaces[d.id] = await loadPresetDir(`${d.dir}/agents`, "workspace");
    if (JSON.stringify(presets) !== JSON.stringify(shared("workspaces.presets") ?? null)) setShared("workspaces.presets", presets);
    let launcher = false;
    try { launcher = (await exec("sh", ["-c", "command -v herdr-ws-agent"])).code === 0; } catch {}
    if (launcher !== shared("workspaces.launcher")) setShared("workspaces.launcher", launcher);
  }

  // Places new spaces, follows the shown space into its workspace, remembers it.
  sync() {
    const defs = shared("workspaces.defs") ?? [];
    let active = shared("workspaces.active") ?? null;
    // A workspace window (windows.js) opens on its workspace's space, once its spaces are known.
    if (this.win?.isWindow && !this.winShown && this.loaded && machines().every((m) => m.layout === "ready")) {
      this.winShown = true;
      this.shown = spaces().find((s) => s.active)?.id ?? null; // what Herdr picked isn't followed
      if (active && defs.some((d) => d.id === active)) showHere(active);
    }
    if (this.loaded && active && !defs.some((d) => d.id === active)) {
      active = null;
      setShared("workspaces.active", null);
    }
    const sp = spaces(), ps = panes(), now = Date.now();
    const assigned = { ...(shared("workspaces.assigned") ?? {}) };
    let changed = false;
    // A workspace that's gone (deleted here or by hand): its spaces are decided again. Not one whose folder is
    // still there without its workspace.jsonc (moved away for a moment): its spaces stay its own, or they'd be
    // another's for good.
    if (this.loaded) {
      for (const [id, ws] of Object.entries(assigned)) {
        if (ws !== false && !defs.some((d) => d.id === ws) && !this.noFile?.has(ws)) { delete assigned[id]; this.known.add(id); changed = true; }
      }
    }
    // The space that a phone's start made is its workspace's, whoever else has that folder: before anything goes by folder.
    const list = terminals();
    this.names(list, now);
    if (sp.some((s) => !s.machine && !(s.id in assigned))) {
      for (const { space, ws } of phoneStarts(list)) if (!(space in assigned) && sp.some((s) => s.id === space && !s.machine) && defs.some((d) => d.id === ws)) { assigned[space] = ws; changed = true; }
    }
    for (const s of sp) {
      if (s.id in assigned) { this.known.add(s.id); continue; }
      // A scratch space joins Scratch at once; it waits while that workspace is being made.
      if (!s.machine && isScratch(s.folder || placeOf(s, ps), home())) {
        const sd = scratchDef(defs);
        if (sd) { assigned[s.id] = sd.id; changed = true; this.known.add(s.id); }
        continue;
      }
      const fresh = !this.known.has(s.id);
      if (fresh && now - (this.born[s.id] ??= now) < SETTLE) continue;
      const hit = s.machine ? null : match(placeOf(s, ps), defs);
      if (hit) { assigned[s.id] = hit; changed = true; }
      else if (fresh && active) {
        // With other windows open (windows.js), a space made while this workspace is shown is the one this
        // window shows; one shown in another window is that window's to place (its pick comes through the
        // shared assignments), and one nobody shows the leading window places a little later.
        const age = now - this.born[s.id], multi = this.win?.loaded && this.win.multi();
        if (!mayClaim({ multi, shownHere: s.active, lead: this.win?.leads() === true, age })) {
          if (age < 15000) continue;
        } else { assigned[s.id] = active; changed = true; }
      }
      this.known.add(s.id);
    }
    // Spaces that are gone, once every machine's spaces are known.
    if (machines().every((m) => m.layout === "ready")) {
      const live = new Set(sp.map((s) => s.id));
      for (const id of Object.keys(assigned)) if (!live.has(id)) { delete assigned[id]; changed = true; }
    }
    if (changed) setShared("workspaces.assigned", assigned);

    // A key, a toast or space.next showed a space elsewhere: go with it. Not while
    // an automation's tab is being made: that shows it for a moment.
    const order = this.order ?? [];
    this.order = sp.map((s) => s.id);
    if (this.runner?.holding()) return;
    const shown = sp.find((s) => s.active)?.id ?? null;
    // The shown space was closed and Herdr showed its next one, from another
    // workspace: stay, on the closed one's neighbour here (none left: the
    // workspace's empty list, with whatever Herdr shows beside it).
    const closed = this.shown && !sp.some((s) => s.id === this.shown) ? this.shown : null;
    if (closed && active && shown && assigned[shown] !== active) {
      this.shown = shown;
      const live = new Set(sp.filter((s) => assigned[s.id] === active).map((s) => s.id));
      const at = order.indexOf(closed);
      const next = [...order.slice(at + 1), ...order.slice(0, Math.max(at, 0)).reverse()].find((id) => live.has(id))
        ?? [...live][0];
      if (next) { run("space.select", { id: next }); return; }
    }
    const ownerOf = (id) => (defs.some((d) => d.id === assigned[id]) ? assigned[id] : null);
    // A tab made and shown in the covered space (Cmd-T while the empty block shows): go with it.
    const tabNow = sp.find((s) => s.id === shown)?.tabs?.find((c) => c.active)?.id ?? null;
    const madeTab = Boolean(this.cover?.tabs) && shown === this.shown && tabNow && !this.cover.tabs.has(tabNow);
    // A workspace window follows only once it has shown its own workspace (its first shown space is
    // whatever Herdr picked).
    const settled = !this.win?.isWindow || this.winShown;
    // The space just handed to another window is still shown for a moment: it isn't chosen again.
    const handed = this.handed && this.handed.space === shown && Date.now() - this.handed.at < 1500;
    if (settled && shown && (shown !== this.shown || madeTab) && this.known.has(shown) && !handed) {
      const owner = ownerOf(shown), before = this.shown;
      this.shown = shown;
      // Nor for the first terminal there is, when it's an agent the assistant started: Herdr shows it since it shows
      // nothing else, and Start leaves you where you are (screen() keeps what's drawn over it).
      const byTask = !sp.some((s) => s.id === before) && now - (this.born[shown] ?? 0) < 15000 && terminals().some((x) => x.labels?.["ws.task"] && x.labels["herdr.tab"] === tabNow);
      // A space of a workspace another window shows (windows.js): that window comes forward on it, and this
      // one goes back to the space it showed, still what it was (none left: its workspace's empty block
      // covers this one).
      if (owner && owner !== active && heldElsewhere(owner)) {
        const fp = focused();
        askWindow("raise", owner, { kind: "space", space: shown, ...(tabNow ? { tab: tabNow } : {}), ...(fp?.pane ? { pane: fp.pane } : {}) });
        this.handed = { space: shown, at: Date.now() };
        if (before && sp.some((s) => s.id === before)) { this.shown = before; run("space.select", { id: before }); return; }
      } else if (owner !== active && !byTask) { active = owner; setShared("workspaces.active", active); }
    }
    if (active && shown && assigned[shown] === active) {
      const last = shared("workspaces.last") ?? {};
      if (last[active] !== shown) setShared("workspaces.last", { ...last, [active]: shown });
    }
    // Herdr always shows a space. While the shown workspace has none of its own here
    // (its last one closed, or it was chosen empty), the empty block covers the other one's.
    const covered = this.loaded && Boolean(active) && (!shown || (this.known.has(shown) && ownerOf(shown) !== active));
    // A layout terminal block (the bottom terminal panel) has the keyboard: no pane is focused, and the work
    // area hasn't changed, so the pane focused last still counts (a view shown full size stays).
    const f = focused();
    if (f?.pane) this.paneSeen = f.pane;
    const paneNow = f?.pane ?? (f?.terminal ? this.paneSeen ?? "" : "");
    this.coverWork(covered, sp.find((s) => s.id === shown), this.screen(active, `${shown}/${tabNow}/${paneNow}`, now, covered));
  }

  // The screen to show in place of the tabs, or null. It goes back to the tabs when
  // its workspace isn't the shown one, when it's closed there, and when the shown
  // space or tab changes (a click, a key, a new tab): whoever asked wants to see that.
  // A space's view pinned to a project's folder with no space (folder, space null: a workspace with none of
  // its own, covered) stays while the workspace has none; once it has one, the tabs again.
  screen(active, view, now, covered = false) {
    const scr = shared("workspaces.screen") ?? null;
    if (!scr) { this.screenKey = null; return null; }
    if (!this.loaded) return screenOf(scr.screen) && featureOn(scr.screen) ? scr.screen : null;
    // A space's view belongs to its space, a workspace's to the workspace.
    const space = screenOf(scr.screen)?.space;
    const key = `${scr.ws}/${scr.space}/${scr.screen}/${scr.at}`;
    // Just shown (or Herdr just started): where the view is now is where it stays.
    if (this.screenKey !== key || now - (scr.at ?? 0) < 800) { this.screenKey = key; this.screenView = view; }
    // Not someone asking for the tabs: the space's last terminal ending under the screen hands Herdr's
    // selection to the space's holder (holderfacts.js), and a holder shown beside other tabs gives way to
    // one of them (ws-tabs). A new tab (Cmd+T on an empty space) still shows the tabs.
    const [s0, t0, p0] = String(this.screenView ?? "").split("/"), [s1, t1, p1] = String(view).split("/");
    if (view !== this.screenView && s0 === s1 && t0 !== t1) {
      const holders = holderTabIds(panes());
      if (holders.has(t1) || (holders.has(t0) && this.screenTabs?.has(t1))) this.screenView = view;
    }
    // Nor is the tab or pane under it closing (an agent that ended, a tab closed from its menu): the view stays,
    // so Back from it still goes to what was before (ws-tabs' nav.js).
    if (view !== this.screenView && s0 === s1) {
      const tabGone = t0 !== t1 && Boolean(t0) && !(spaces().find((x) => x.id === s1)?.tabs ?? []).some((c) => c.id === t0);
      const paneGone = t0 === t1 && Boolean(p0) && p0 !== p1 && !panes().some((x) => x.pane === p0);
      if (tabGone || paneGone) this.screenView = view;
    }
    // Nor is an agent the assistant started where the workspace had no terminal yet: Herdr shows its new space by itself,
    // then puts the keyboard in it, and Start leaves you where you are.
    if (view !== this.screenView && (s0 === s1 ? t0 === t1 && !p0 : !spaces().some((x) => x.id === s0 && (shared("workspaces.assigned") ?? {})[s0] === active))
      && terminals().some((x) => x.labels?.["ws.task"] && x.labels["herdr.tab"] === t1)) this.screenView = view;
    this.screenTabs = new Set((spaces().find((x) => x.id === s1)?.tabs ?? []).map((c) => c.id));
    // Its feature turned off (Settings > Features), or it has no view tab here (viewFits()): the tabs again.
    if (!screenOf(scr.screen) || !featureOn(scr.screen) || (scr.ws ?? null) !== active || !viewFits(scr.screen, active, true) || view !== this.screenView
      || (space && (scr.space ? !view.startsWith(`${scr.space}/`) : !(scr.folder && covered)))) {
      setShared("workspaces.screen", null);
      this.screenKey = null;
      return null;
    }
    return scr.screen;
  }

  // Shows the layout's empty block in place of the work column (tabs, terminals, status),
  // or the work column again; `screen`, one of the workspace's screens, goes over either.
  // An older copy of the layout, with no `center` stack, is left alone.
  coverWork(on, space, screen = null) {
    const center = find(layout(), "center");
    if (!center?.children?.some((c) => c.id === "empty")) return;
    if (on && !this.cover) this.cover = { tabs: new Set((space?.tabs ?? []).map((c) => c.id)) };
    if (!on) this.cover = null;
    if (Boolean(shared("workspaces.covered")) !== on) setShared("workspaces.covered", on);
    const body = screen ? find(center, "screens-body") : null;
    if (screen && !body?.children?.some((c) => c.id === `screen-${screen}`)) screen = null;
    if (screen && body.active !== `screen-${screen}`) run("layout.select", { stack: "screens-body", child: `screen-${screen}` });
    const want = screen ? "screens" : on ? "empty" : "work";
    if (center.active === want) return;
    run("layout.select", { stack: "center", child: want });
    // Back from a view shown full size, which had taken the keyboard: to the pane that had it before.
    const pane = center.active === "screens" && want === "work" ? focused()?.pane : null;
    if (pane) run("pane.focus", { pane });
  }

  // The empty block: the shown workspace has no spaces. What still opens (the workspace's views,
  // from their tabs in the tab bar), and what starts work: in Scratch a "New scratch space…" button
  // (names one first, as the Spaces + does); elsewhere "New terminal" (a space in the root) and
  // "Start agent…" (ws-new-menu's agents, started in a space made in the root: props.folder), in both layouts.
  empty(t) {
    const ws = (shared("workspaces.defs") ?? []).find((d) => d.id === shared("workspaces.active")) ?? null;
    const make = () => {
      if (ws?.scratch) askScratch();
      else run("space.new", ws?.root ? { folder: ws.root } : {});
    };
    const agent = () => openOverlay({ mod: "ws-new-menu", kind: "popup", width: 250, height: 0.85, props: { agentsOnly: true, folder: ws?.root || null, workspace: ws?.id ?? null } });
    const button = (id, label, action) => div().id(id).px(10).py(5).rounded(7).cursor_pointer().text_color(t.muted)
      .border(1).border_color(t.border).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click(action).child(label);
    const bar = !find(layout(), "screens-tabs"); // one tab bar over everything, with the view tabs and +
    // Specs only where the workspace has turned it on (its decisions block).
    const views = ["board", "notes", "worktrees", "history", "specs"].filter((k) => featureOn(k) && !(k === "worktrees" && ws?.scratch) && !(k === "specs" && ws?.specs !== true)).map((k) => SCREENS[k].name);
    const list = views.length <= 1 ? views[0] ?? "" : `${views.slice(0, -1).join(", ")} and ${views[views.length - 1]}`;
    return v_flex().size_full().items_center().justify_center().gap(4).px(24).text_size(12.8).text_color(t.muted)
      .when(Boolean(ws), (el) => el.child(div().font_medium().text_size(14).text_color(t.foreground).child(ws.scratch ? `${ws.name} has no spaces yet` : `Nothing open in ${ws.name} yet`))
        .when(Boolean(list) && bar, (el) => el.child(div().text_center().child(`${list} still ${views.length === 1 ? "opens" : "open"} from the tab bar.`)))
        .when(Boolean(ws.scratch), (el) => el.child(div().text_center().child("Start a scratch space to work beside an agent."))
          .child(button("empty-new", "New scratch space…", make).mt(8)))
        .when(!ws.scratch, (el) => el.child(div().text_center().child("Open a project from the sidebar, or start a terminal or an agent."))
          .child(h_flex().mt(8).gap(8).child(button("empty-new", "New terminal", make)).child(button("empty-agent", "Start agent…", agent)))));
  }

  async create() {
    const root = await pickFolder({ prompt: "Use as workspace" });
    if (!root) return;
    const defs = shared("workspaces.defs") ?? [];
    // A folder a workspace already has as its root: that workspace, not a second one with its name.
    const had = defs.find((d) => !d.error && !d.scratch && d.root && d.root === expand(root));
    if (had) { notify({ title: `${had.name} already uses that folder`, body: `${tilde(had.root)} is ${had.name}'s: it's shown now.`, level: "info" }); choose(had.id); return; }
    const slug = base(root).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "workspace";
    let id = slug;
    for (let n = 2; defs.some((d) => d.id === id) || (await fs.exists(`${dir()}/${id}`)); n++) id = `${slug}-${n}`;
    const used = new Set(defs.map((d) => d.color));
    const color = PALETTE.find((c) => !used.has(c)) ?? PALETTE[defs.length % PALETTE.length];
    await forgetPutAway(id);
    await writeTextFile(`${dir()}/${id}/workspace.jsonc`, configText(base(root), color, tilde(root), []), null);
    await writeTextFile(`${dir()}/${id}/AGENTS.md`, instructionsText(base(root)), null);
    setShared("workspaces.defs", await loadDefs());
    choose(id);
  }

  // The New space dialog (holding or right-clicking the Spaces +): a name and a folder.
  // Its Scratch form (props.scratch, or Scratch's id) has only the name, and is what
  // every New scratch space opens (askScratch()).
  initNewSpace(cx) {
    const ws = (shared("workspaces.defs") ?? []).find((d) => d.id === props().id) ?? null;
    const scratch = Boolean(props().scratch || ws?.scratch);
    const shown = spaces().find((s) => s.active);
    const start = ws?.root || (shown ? placeOf(shown, panes()) : "") || home();
    const now = new Date(), hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    this.nameIn = InputState.new({ value: "", placeholder: scratch ? `Scratch ${hhmm}` : "Called after its folder" });
    this.folderIn = InputState.new({ value: scratch ? "" : tilde(start) });
    this.typedFrom = this.folderIn.value(); // what Esc compares with: a name typed or the folder changed asks once
    for (const input of [this.nameIn, this.folderIn]) {
      input.on("change", (_e, cx) => { this.error = null; this.escAsked = false; cx.notify(); });
      input.on("submit", (_e, cx) => this.newSpace(cx));
    }
    this.nameIn.focus();
    cx.timer.after(600, () => this.nameIn.focus());
    // No "folders" list: the folders in its root as they are now, read as the menu reads them.
    this.rootKids = null;
    if (ws?.root && !scratch && !ws.folders.length) cx.spawn(async (cx) => { this.rootKids = { id: ws.id, list: await subdirs(ws.root) }; cx.notify(); });
  }

  // Its Create: a space with that name in that folder (Scratch: a new scratch folder).
  newSpace(cx) {
    const p = props();
    const ws = (shared("workspaces.defs") ?? []).find((d) => d.id === p.id) ?? null;
    const name = this.nameIn.value().trim();
    if (this.busy) return;
    if (p.scratch || ws?.scratch) {
      setShared("workspaces.scratch", { at: Date.now(), ...(name ? { name } : {}) });
      closeOverlay(p.overlay);
      return;
    }
    const folder = expand(this.folderIn.value().trim()).replace(/\/+$/, "") || "/";
    if (!folder.startsWith("/")) { this.error = "Give a full path, or one starting with ~/."; cx.notify(); return; }
    this.busy = true;
    cx.spawn(async (cx) => {
      const r = await exec("test", ["-d", folder]).catch(() => ({ code: 1 }));
      this.busy = false;
      if (r.code !== 0) { this.error = `There's no folder at ${tilde(folder)}.`; cx.notify(); return; }
      run("space.new", { folder, ...(name ? { name } : {}) });
      closeOverlay(p.overlay);
    });
  }

  // The rename dialog's Save: writes the new name into workspace.jsonc, then closes.
  rename(cx) {
    const d = (shared("workspaces.defs") ?? []).find((x) => x.id === props().id);
    const name = this.text.trim();
    if (!d || this.busy) return;
    if (!name) { this.error = "A workspace needs a name."; cx.notify(); return; }
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const file = `${d.dir}/workspace.jsonc`;
        const old = await readTextFile(file);
        if (old === null) throw new Error("its workspace.jsonc is gone");
        await writeTextFile(file, withName(old, name), old);
        // Shown at once; the folder watch confirms it.
        setShared("workspaces.defs", (shared("workspaces.defs") ?? []).map((x) => (x.id === d.id ? { ...x, name } : x)));
        closeOverlay(props().overlay);
      } catch (e) {
        this.error = `Couldn't rename it: ${e?.message ?? e}`;
        this.busy = false;
        cx.notify();
      }
    });
  }

  // The delete dialog's confirm: the folder to the Trash, its spaces decided again.
  // Scratch takes its scratch folders along (they're throwaway) and closes its spaces first.
  remove(cx) {
    const d = (shared("workspaces.defs") ?? []).find((x) => x.id === props().id);
    if (!d || this.busy) return;
    this.busy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        if (d.scratch) {
          const assignedNow = shared("workspaces.assigned") ?? {};
          for (const s of spaces()) if (assignedNow[s.id] === d.id) run("space.close", { id: s.id, confirmed: true });
          const root = d.root;
          if (root && root.endsWith("/.herdr/scratch") && (await fs.exists(root))) {
            const t = await exec("sh", ["-c", TRASH, "sh", root, `${dir()}/.trash`, `scratch-folders-${stamp}`]);
            if (t.code !== 0) throw new Error(t.stderr.trim() || `exit ${t.code}`);
          }
        }
        const r = await exec("sh", ["-c", TRASH, "sh", d.dir, `${dir()}/.trash`, `${d.id}-${stamp}`]);
        if (r.code !== 0) throw new Error(r.stderr.trim() || `exit ${r.code}`);
        const where = r.stdout.trim();
        await forgetPutAway(d.id);
        // Gone from the list now, so its spaces join where their folder is, not it again.
        setShared("workspaces.defs", (shared("workspaces.defs") ?? []).filter((x) => x.id !== d.id));
        const assigned = { ...(shared("workspaces.assigned") ?? {}) };
        for (const [id, ws] of Object.entries(assigned)) if (ws === d.id) delete assigned[id];
        setShared("workspaces.assigned", assigned);
        const last = { ...(shared("workspaces.last") ?? {}) };
        delete last[d.id];
        setShared("workspaces.last", last);
        if (shared("workspaces.active") === d.id) setShared("workspaces.active", null);
        // Kept there, the assistant goes with it, in every window; what it started goes on, and its tasks stay on this Mac.
        await new Assistant({ home, shared }, new AssistFiles({ home, exec, readTextFile, writeTextFile })).leave(d.id).catch((e) => console.log(`assistant: ${String(e?.message ?? e)}`));
        // Its window's home (windows.js), unless a window still runs there: a workspace made later with its id starts afresh.
        forgetWindow(d.id);
        notify({ title: `Deleted ${d.name}`, body: d.scratch
          ? (where === "Trash" ? `It and its scratch folders are in the ${trashName()}. It comes back, empty, with the next scratch space.` : `It and its scratch folders are in ${tilde(`${dir()}/.trash`)}.`)
          : where === "Trash" ? `Its folder is in the ${trashName()}.` : `Its folder is in ${tilde(where)}.`, level: "success" });
        closeOverlay(props().overlay);
      } catch (e) {
        this.error = `Couldn't delete it: ${e?.message ?? e}`;
        this.busy = false;
        cx.notify();
      }
    });
  }

  // The scratch-trash dialog's confirm: the folder to the Trash, only one directly in ~/.herdr/scratch that
  // nothing is in (no space, no terminal), then gone from the menu at once (the tidy forgets it).
  trashFolder(cx) {
    if (this.busy) return;
    const folder = String(props().folder ?? "");
    const root = scratchRoot(home());
    const inside = folder.startsWith(root + "/") && /^[^/.][^/]*$/.test(folder.slice(root.length + 1));
    const ps = panes();
    const busyThere = spaces().some((s) => !s.machine && (s.folder === folder || s.folder?.startsWith(folder + "/")))
      || ps.some((p) => p.cwd === folder || p.cwd?.startsWith(folder + "/"));
    if (!inside) { this.error = "That isn't a scratch folder."; cx.notify(); return; }
    if (busyThere) { this.error = "A space or a terminal is in it now: close it first."; cx.notify(); return; }
    this.busy = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", TRASH, "sh", folder, `${root}/.trash`, `${base(folder)}-${Date.now()}`]);
        if (r.code !== 0) throw new Error(r.stderr.trim() || `exit ${r.code}`);
        const where = r.stdout.trim();
        setShared("workspaces.scratch.folders", (shared("workspaces.scratch.folders") ?? []).filter((f) => f !== folder));
        const state = { ...(shared("workspaces.scratch.state") ?? {}) };
        delete state[folder];
        setShared("workspaces.scratch.state", state);
        const label = scratchLabel(folder) ?? base(folder);
        notify({ title: `Scratch folder moved to the ${trashName()}`, body: where === "Trash" ? `${label} is in the ${trashName()}.` : `${label} is in ${tilde(where)}.`, level: "success" });
        closeOverlay(props().overlay);
      } catch (e) {
        this.error = `Couldn't move it: ${e?.message ?? e}`;
        this.busy = false;
        cx.notify();
      }
    });
  }

  newSpaceDialog(t, ws, { frame, title, button, error, close }) {
    const defs = shared("workspaces.defs") ?? [];
    const field = (label, input) => [div().pt(14).pb(7).text_size(11.5).text_color(t.dim).child(label),
      Input.new(input).h(36).px(10).rounded(9).border_1().border_color(t.input).bg(t.background).text_size(12.8).text_color(t.foreground)];
    const scratch = Boolean(props().scratch || ws?.scratch);
    const el = frame("ws-new-space", (cx) => this.newSpace(cx)).child(title(scratch ? "New scratch space" : ws ? `New space in ${ws.name}` : "New space"));
    el.children(field("Name", this.nameIn));
    if (scratch) {
      return el.child(div().pt(10).text_size(11.5).text_color(t.dim).child("Its new folder in ~/.herdr/scratch carries the name, and is tidied away when you're done unless you keep it. Blank name: Scratch and the time."))
        .when(Boolean(this.error || this.escAsked), (e) => e.child(error()))
        .child(div().flex_1().min_h(0)).child(h_flex().pt(18).gap(8).justify_end()
          .child(button("ws-new-cancel", "Cancel", false, close))
          .child(button("ws-new-create", "Create", true, (_e, cx) => this.newSpace(cx))));
    }
    const folder = expand(this.folderIn.value().trim()).replace(/\/+$/, "");
    const hit = folder.startsWith("/") ? (isScratch(folder, home()) ? scratchDef(defs)?.id : match(folder, defs)) : null;
    const owner = defs.find((d) => d.id === hit) ?? null;
    const joins = owner && owner.id !== ws?.id ? `Joins ${owner.name}: its folder is there.` : ws ? `Joins ${ws.name}.` : owner ? `Joins ${owner.name}.` : "Shows under All spaces.";
    // No "folders" list: the folders in its root as they are now (read when the dialog opened), as the menu lists them.
    const kids = ws && this.rootKids?.id === ws.id ? this.rootKids.list : ws?.children ?? [];
    const picks = ws ? [...new Set([ws.root, ...(ws.folders.length ? ws.folders : kids.map((c) => `${ws.root}/${c}`))])].filter(Boolean).slice(0, 6) : [];
    const chip = (id, label, tip, action) => div().id(id).h(24).px(8).flex().items_center().rounded(6).border_1().border_color(t.input)
      .text_size(11.5).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_click(action).child(label);
    const setFolder = (path, cx) => { this.folderIn.set_value(tilde(path)); this.error = null; this.escAsked = false; cx.notify(); };
    return el.children(field("Folder", this.folderIn))
      .child(h_flex().pt(8).gap(6).flex_wrap()
        .children(picks.map((f, i) => chip(`ws-new-pick-${i}`, f === ws.root ? `${base(f)} (root)` : base(f), tilde(f), (_e, cx) => setFolder(f, cx))))
        .child(chip("ws-new-choose", "Choose…", "Pick a folder", (_e, cx) => cx.spawn(async (cx) => {
          const picked = await pickFolder({ prompt: "Use for the space" });
          if (picked) setFolder(picked, cx);
        }))))
      .child(div().pt(10).text_size(11.5).text_color(t.dim).child(`${joins} Blank name: called after its folder.`))
      .when(Boolean(this.error || this.escAsked), (e) => e.child(error()))
      .child(div().flex_1().min_h(0)).child(h_flex().pt(18).gap(8).justify_end()
        .child(button("ws-new-cancel", "Cancel", false, close))
        .child(button("ws-new-create", "Create", true, (_e, cx) => this.newSpace(cx))));
  }

  // Add rule…: one box for the rule (⌘/Ctrl+Enter saves; a plain Enter is a line break), and where it goes:
  // the workspace's instructions (the default when the dialog is for one) or the Herdr guide.
  initRule(cx) {
    const def = (shared("workspaces.defs") ?? []).find((d) => d.id === props().id) ?? null;
    this.ruleTarget = ruleTargets(def)[0].key;
    this.ruleIn = TextareaState.new({ value: "", rows: 4, placeholder: "e.g. Keep dialogs aligned with Herdr's × close button" });
    this.ruleIn.on("change", (_e, cx) => { this.error = null; this.escAsked = false; cx.notify(); });
    this.ruleIn.on("submit", (e, cx) => { if (!e?.secondary) return; dropEnterBreak(this.ruleIn); this.saveRule(cx); });
    this.ruleIn.focus();
    cx.timer.after(600, () => this.ruleIn.focus());
  }

  ruleDialog(t, ws, { frame, title, button, error, close }) {
    const mac = window()?.platform === "macos";
    const targets = ruleTargets(ws);
    // Its workspace went while it was open: only All workspaces is left.
    const target = targets.some((x) => x.key === this.ruleTarget) ? this.ruleTarget : "global";
    const blank = !ruleText(this.ruleIn?.value());
    const section = (text) => div().flex_none().pt(10).pb(5).text_size(11.5).text_color(t.dim).child(text);
    // The package's chips (as the board's task dialog has them): 26 tall, 13 corners, 12px text.
    const chip = (x) => div().id(`ws-rule-to-${x.key}`).h(26).px(10).flex().flex_none().items_center().rounded(13).border_1()
      .border_color(target === x.key ? t.accent : t.input).bg(target === x.key ? t.selected : t.background).text_size(12)
      .text_color(target === x.key ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { if (this.busy) return; this.ruleTarget = x.key; this.escAsked = false; this.ruleIn.focus(); cx.notify(); }).child(x.label);
    // Enter on the dialog itself (the box doesn't have the keys): only ⌘/Ctrl+Enter saves.
    return frame("ws-rule", (cx, e) => { if (e?.modifiers?.platform || e?.modifiers?.control) this.saveRule(cx); })
      .child(title("Add rule"))
      .child(section("Rule"))
      .child(div().flex_none().h(96).child(Textarea.new(this.ruleIn).size_full().p(8).rounded(9).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground)))
      .child(section("Add to"))
      .child(h_flex().flex_none().gap(6).flex_wrap().children(targets.map(chip)))
      .child(div().flex_none().pt(6).text_size(11.5).text_color(t.dim).child(ruleWhere(target, ws, home(), tilde)))
      .when(Boolean(this.error || this.escAsked), (el) => el.child(error()))
      .child(div().flex_1().min_h(0))
      .child(h_flex().pt(18).gap(8).items_center()
        .child(div().flex_none().text_size(11).text_color(t.dim).child(`${mac ? "⌘" : "Ctrl+"}Enter saves`))
        .child(div().flex_1())
        .child(button("ws-rule-cancel", "Cancel", false, close))
        .child(button("ws-rule-save", this.busy ? "Saving…" : "Save", true, (_e, cx) => this.saveRule(cx), false, blank && !this.busy)));
  }

  // Save: the rule goes into the chosen file as a list item (rulesfacts.js appendRule: under a "Rules"
  // heading when there is one, else at the end), written only over the text just read (writeTextFile's
  // expected), so an edit saved meanwhile (Files, an agent) is read again once instead of lost. A file
  // that isn't there is made: the instructions with the comment a new workspace gets, the guide from
  // the starter, as Settings > Agents' Edit makes it (agents then keep what the starter tells them).
  saveRule(cx) {
    if (this.busy) return;
    const rule = ruleText(this.ruleIn?.value());
    if (!rule) return;
    const p = props();
    const def = (shared("workspaces.defs") ?? []).find((d) => d.id === p.id && !d.error) ?? null;
    const target = this.ruleTarget === "workspace" && rulePath("workspace", def, home()) ? "workspace" : "global";
    const path = rulePath(target, def, home());
    this.busy = true; this.error = null; this.escAsked = false;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        for (let tries = 0; ; tries++) {
          const old = await readTextFile(path).catch(() => null);
          const start = typeof old === "string" ? old : target === "global"
            ? (await readTextFile(`${appHome()}/mods/ws-switcher/guide.md`).catch(() => null)) ?? ""
            : instructionsStarter(def.name);
          try { await writeTextFile(path, appendRule(start, rule), typeof old === "string" ? old : null); break; }
          catch (e) { if (tries >= 1) throw e; }
        }
        // With the sidebar's copy away, Herdr refuses the command that would open it: the toast has no click then.
        const toast = ruleToast(target, def, path, tilde, switcherAway());
        notify({ title: toast.title, body: toast.body, level: toast.level, ...(toast.command ? { action: { name: toast.command, args: {} } } : {}) });
        this.busy = false;
        closeOverlay(p.overlay);
      } catch (e) {
        this.busy = false;
        this.error = `Couldn't write ${tilde(path)}: ${String(e?.message ?? e)}`;
        cx.notify();
      }
    });
  }

  // What the dialog holds that Esc would drop: Rename's changed name, New space's typed name or changed
  // folder. Delete holds nothing.
  typed() {
    const p = props();
    if (p.dialog === "rename") return (this.text ?? "").trim() !== (this.typedFrom ?? "").trim();
    if (p.dialog === "new-space") return Boolean(this.nameIn?.value().trim()) || (this.folderIn?.value() ?? "") !== (this.typedFrom ?? "");
    if (p.dialog === "rule") return Boolean(this.ruleIn?.value().trim());
    return false;
  }

  dialog(t) {
    const p = props();
    const d = (shared("workspaces.defs") ?? []).find((x) => x.id === p.id);
    // These dialogs are modal (a click beside them doesn't close them). While one is deleting, creating
    // or saving, nothing closes it: its task ends with it. Esc with something typed asks once first.
    const close = () => { if (!this.busy) closeOverlay(p.overlay); };
    // how: "esc" or the Close × ("x"), for the line that asks.
    const escape = (cx, how = "esc") => {
      if (this.busy) return;
      // Only where the frame draws the ask line: in "This workspace is gone." nothing is left to lose.
      if (this.typed() && !this.escAsked && (d || p.dialog === "new-space" || p.dialog === "rule")) { this.escAsked = how; cx.notify(); return; }
      close();
    };
    // danger: a delete's button, in the danger fill (`blocked`), as Files' Move to Trash has it.
    // off: a button with nothing to do yet (Add rule's Save while the box is blank): dimmed, no hover.
    const button = (id, label, primary, action, danger = false, off = false) => h_flex().id(id).h(32).px(danger ? 13 : 14).items_center().rounded(8)
      .border_1().border_color(danger ? t.blocked : primary ? t.solid : t.input).bg(danger ? t.blocked : primary ? t.solid : t.raised)
      .text_color(danger || primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .when(this.busy || off, (el) => el.opacity(0.45)).when(!off, (el) => el.hover((s) => s.opacity(0.88))).on_click(action).child(label);
    const title = (text) => h_flex().items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().text_color(t.foreground).child(text))
      // The Close ×, where it said "Esc". Its press doesn't reach the frame's reset of a first ask.
      .child(div().id("ws-dialog-close").size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); escape(cx, "x"); })
        .child(svg("mods/workspace-chrome/x.svg").size(14)));
    // The error line, which also says what a first Esc did (in `working`, as Secrets says it).
    const error = () => this.escAsked
      ? div().pt(8).text_size(11.5).text_color(t.working).child(this.escAsked === "x" ? "Click × again to close and drop what you typed." : "Press Esc again to close and drop what you typed.")
      : div().pt(8).text_size(11.5).text_color(t.blocked).child(this.error ?? "");
    // Esc, and Cmd/Ctrl+W, reach a dialog as Herdr's actions (overlay.close, tab.close, pane.close), never
    // as keys: claimed here, so the first asks when something typed would be lost and a busy dialog stays.
    // A handler that returns without closing keeps the dialog. (These dialogs are only ever overlays.)
    const onClose = (_e, cx) => { cx.stop_propagation(); escape(cx); };
    const frame = (id, enter, guarded = false) => v_flex().id(id).track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13)
      // A click anywhere in it takes back the first Esc.
      .on_mouse_down("left", (_e, cx) => { if (this.escAsked) { this.escAsked = false; cx.notify(); } })
      .on_action("overlay.close", onClose)
      .on_action("tab.close", onClose)
      .on_action("pane.close", onClose)
      // Enter only: Herdr's Esc comes as overlay.close (above), never as a key here.
      .on_key_down((e, cx) => {
        // A held Enter's repeats never answer it; in a dialog that deletes (guarded), nor one within 500 ms of its opening.
        if (e.key === "enter" && enter) { if (!e.is_held && (!guarded || this.fresh())) enter(cx, e); }
        else return;
        cx.stop_propagation();
      });
    if (p.dialog === "new-space") return this.newSpaceDialog(t, d ?? null, { frame, title, button, error, close });
    if (p.dialog === "rule") return this.ruleDialog(t, d && !d.error ? d : null, { frame, title, button, error, close });
    // A scratch folder's Move to Trash… (its right-click in the menu): it asks first, as a delete does.
    if (p.dialog === "scratch-trash") {
      const folder = String(p.folder ?? "");
      const name = scratchLabel(folder) ?? base(folder);
      return frame("ws-scratch-trash", (cx) => this.trashFolder(cx), true)
        .child(title(`Move ${name} to the ${trashName()}?`))
        .child(div().pt(12).text_color(t.muted).child(`Moves ${tilde(folder)} and the files in it to the ${trashName()}.`))
        .when(Boolean(this.error), (el) => el.child(error()))
        .child(div().flex_1().min_h(0)).child(h_flex().pt(18).gap(8).justify_end()
          .child(button("ws-scratch-trash-cancel", "Cancel", false, close))
          .child(button("ws-scratch-trash-yes", this.busy ? "Moving…" : `Move to ${trashName()}`, false, (_e, cx) => this.trashFolder(cx), true)));
    }
    // Its workspace went while the dialog was open (its folder moved or removed): only a way out.
    if (!d) return frame("ws-gone", null).child(title("Workspace")).child(div().pt(12).text_color(t.muted).child("This workspace is gone."))
      .child(div().flex_1().min_h(0)).child(h_flex().pt(18).gap(8).justify_end().child(button("ws-gone-cancel", "Cancel", false, close)));

    if (p.dialog === "rename") {
      return frame("ws-rename", null)
        .child(title("Rename workspace"))
        .child(div().pt(16).pb(7).text_size(11.5).text_color(t.dim).child("Name"))
        .child(Input.new(this.input).h(36).px(10).rounded(9).border_1().border_color(t.input).bg(t.background).text_size(12.8).text_color(t.foreground))
        .child(div().pt(6).text_size(11.5).text_color(t.dim).child(`Changes "name" in ${tilde(d.dir)}/workspace.jsonc.`))
        .when(Boolean(this.error || this.escAsked), (el) => el.child(error()))
        .child(div().flex_1().min_h(0)).child(h_flex().pt(18).gap(8).justify_end()
          .child(button("ws-rename-cancel", "Cancel", false, close))
          .child(button("ws-rename-save", "Save", true, (_e, cx) => this.rename(cx))));
    }

    // Enter confirms a delete, but not Scratch's: it closes its spaces, ending what runs there, which
    // the Trash can't bring back.
    const leaves = assistantLeaves(d.id);
    return frame("ws-delete", d.scratch ? null : (cx) => this.remove(cx), true)
      .child(title(`Delete “${d.name}”?`))
      .child(div().pt(12).text_color(t.muted).child(
        d.scratch ? scratchDeleteText(d) :
        `Moves ${tilde(d.dir)} (its workspace.jsonc and AGENTS.md) to the ${trashName()}. Your repos and folders aren't touched, and its spaces stay open: they join the workspace their folder is in, else show under All spaces.`))
      .when(Boolean(leaves), (el) => el.child(div().id("ws-delete-assistant").pt(8).text_color(t.foreground).child(leaves)))
      .when(Boolean(this.error), (el) => el.child(error()))
      .child(div().flex_1().min_h(0)).child(h_flex().pt(18).gap(8).justify_end()
        .child(button("ws-delete-cancel", "Cancel", false, close))
        // Scratch's says it closes its spaces too; every delete is in the danger fill.
        .child(button("ws-delete-yes", this.busy ? "Deleting…" : d.scratch ? scratchDeleteButton(spaces().filter((s) => (shared("workspaces.assigned") ?? {})[s.id] === d.id).length, trashName()) : `Move to ${trashName()}`,
          false, (_e, cx) => this.remove(cx), true)));
  }

  render(cx) {
    const t = theme();
    if (props()?.empty) return this.empty(t);
    if (props()?.popup) return this.menu(t);
    if (props()?.dialog) return this.dialog(t);
    // Only placing here; the asks wait for the timer (requests()): a task started from render runs to
    // its first await and never goes on.
    this.sync();
    const defs = shared("workspaces.defs") ?? [];
    const active = defs.find((d) => d.id === shared("workspaces.active")) ?? null;
    // No count of spaces and no dot for another workspace's agents here: the spaces list shows the
    // spaces, and the tab bar's bell (ws-notifications) says what needs you and where.
    // Open already: the click closes it (a press outside a popup may close it first: then it stays closed).
    // Two popups of this mod open from here: the switcher (the name) and the workspace menu (the gear).
    // Their tooltips stay off while either is up.
    const m = shared(SWITCHER_MENU), up = Boolean(m?.overlay) && (m.at ?? 0) >= this.startedAt;
    // A click event has no position: the press's is kept from its mouse-down, for the menu's pointer rule.
    const press = (e) => { this.menuPress = pressAt(e); };
    const name = active?.name ?? "All spaces";
    // The assistant's row under it, once the block has its height (fitBlock()); without one, the block is the name's alone.
    const tall = find(layout(), SWITCHER_BLOCK)?.size?.px ?? 0, asst = (this.blockPx === undefined ? shared(ROW_KEY) : this.blockPx && tall >= this.blockPx + ROW) ? rowOf(shared(ALWAYS_KEY)?.assistant) : null;
    const block = (el) => (!asst ? el : v_flex().size_full().bg(t.chrome).child(div().w_full().h(tall - ROW).flex_none().child(el)).child(this.assistantRow(t, asst)));
    if (narrow()) {
      // The rail's one cell: a click switches, a right-click opens the workspace menu.
      return block(h_flex().size_full().bg(t.chrome).items_center().justify_center()
        .child(h_flex().id("ws-rail").relative().size(32).rounded(6).items_center().justify_center().cursor_pointer()
          .hover((s) => s.bg(t.hover)).when(!up, (el) => el.tooltip(`${name} · right-click for the workspace menu`))
          .on_mouse_down("left", press).on_click(() => this.toggleMenu("switcher"))
          .on_mouse_down("right", (e) => { this.menuPress = pressAt(e); this.toggleMenu("gear"); })
          .child(mark(active, defs, t, 20))));
    }
    return block(h_flex().size_full().bg(t.chrome).px(8).gap(2).items_center().text_size(13)
      .child(h_flex().id("ws-current").flex_1().min_w(0).h(34).px(8).gap(9).rounded(8).items_center().cursor_pointer()
        .hover((s) => s.bg(t.hover)).on_mouse_down("left", press).on_click(() => this.toggleMenu("switcher"))
        .child(mark(active, defs, t, 20))
        .child(div().id("ws-current-name").flex_1().min_w(0).truncate().font_medium().text_color(t.foreground).when(!up, (el) => el.tooltip(name)).child(name))
        .child(svg("mods/workspace-chrome/chevron-down.svg").size(11).flex_none().text_color(t.dim)))
      // The gear: the shown workspace's own menu (its files, folders and actions; All spaces' two).
      .child(div().id("ws-gear").size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .when(!up, (el) => el.tooltip(active ? `Workspace menu: ${active.name}'s files, folders and settings` : "Workspace menu"))
        .on_mouse_down("left", press).on_click(() => this.toggleMenu("gear"))
        .child(svg("mods/workspace-chrome/settings.svg").size(14))));
  }
  // The assistant's row: its name and how many tasks need you, or "!" while something it reads can't be read. A click opens
  // its page over what's shown, a right-click its menu (the one its row in Agents had). In the rail, its icon with the count.
  assistantRow(t, r) {
    const lit = this.assistantShown(), rail = narrow(), color = r.alarm ? t.blocked : t.working;
    const el = h_flex().id("ws-assistant").flex_none().h(28).rounded(8).items_center().cursor_pointer().when(lit, (x) => x.bg(t.selected)).hover((x) => x.bg(t.hover))
      .on_click((_e, cx) => { this.openAssistant({}, cx); cx.notify(); })
      .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); this.assistantMenu(pressAt(e)); })
      .child(svg("mods/ws-agents/always-on.svg").size(14).flex_none().text_color(lit ? t.foreground : t.muted));
    const count = () => div().id("ws-assistant-mark").flex_none().font_medium().text_color(color).child(r.mark);
    if (rail) return h_flex().w_full().h(ROW).flex_none().justify_center().child(el.relative().w(32).justify_center().tooltip(r.tip).when(Boolean(r.mark), (x) => x.child(count().absolute().top(1).right(2).text_size(10))));
    return div().w_full().h(ROW).px(8).flex_none().child(el.px(8).gap(9).text_size(13)
      .child(div().id("ws-assistant-name").flex_1().min_w(0).truncate().text_color(t.foreground).tooltip(r.tip).child(r.name))
      .when(Boolean(r.mark), (x) => x.child(count().text_size(12))));
  }
  assistantMenu(pointer) {
    const s = shared(ALWAYS_KEY), a = s?.ws?.[s.assistant?.ws]?.agents?.find((x) => x.id === s.assistant.agent);
    if (a) openOverlay({ mod: "ws-agents", kind: "popup", width: 220, height: 5 * 31 + 40, props: { alwaysMenu: menuOf(s.assistant.ws, a, s.assistant), pointer } });
  }

  // The name's or the gear's click: its popup opens, or closes when it's the one up. The other one up
  // closes first (one at a time). A press outside a popup closes it before the click comes: the same
  // button's click within 300 ms of that is the same press, and doesn't open it again.
  toggleMenu(which) {
    const m = shared(SWITCHER_MENU), up = Boolean(m?.overlay) && (m.at ?? 0) >= this.startedAt;
    const was = m?.which ?? "switcher"; // the one up, or the one that closed last
    if (up && was === which) { closeOverlay(m.overlay); setShared(SWITCHER_MENU, { overlay: null, closedAt: Date.now(), which }); return; }
    if (up) closeOverlay(m.overlay);
    else if (was === which && Date.now() - (m?.closedAt ?? 0) < 300) return;
    openOverlay({ mod: "ws-switcher", kind: "popup", width: 288, height: 600,
      props: { popup: true, ...(which === "gear" ? { gear: true } : {}), pointer: this.menuPress ?? null } });
  }

  // What the menu and dialogs ask this sidebar copy to do (their own tasks end when
  // they close). From the 500ms timer only, never from render: several of them start tasks
  // (cx.spawn), and one started from render stops at its first await. A start asked for more
  // than 15s ago is dropped, never run late.
  // Investigate on a failed automation run (shared "workspaces.launch" with a run): the reviewer preset,
  // in the run's workspace, told which automation it is, how it ended and where its log or conversation is
  // (runfacts.js investigateTask, from this block's own run record). It starts as a tab in that workspace's
  // shown space, else the space last shown in it, else its first (making the tab shows that space, and
  // sync() follows it into the workspace), in the folder the run ran in. With no space there, that workspace
  // is shown first and a new space made, in the run's folder when it's that workspace's or nobody's (a new
  // space joins the shown workspace then), else at its root, so the space can't join another workspace.
  // No reviewer preset there: a toast, nothing started. One start per run within 5 s. word: what History
  // showed for the run (investigateTask uses it only where the record has no outcome).
  investigate(id, cx, word = null) {
    const now = Date.now();
    this.investigated ??= new Map();
    const last = this.investigated.get(id);
    if (last != null && now - last >= 0 && now - last < 5000) return;
    const r = (shared("workspaces.automation.runs") ?? []).find((x) => x && x.id === id) ?? null;
    if (!r) { notify({ title: "That run isn't there any more", body: "Only an automation's last runs are kept, so there's nothing to investigate.", level: "warning" }); return; }
    const def = (shared("workspaces.defs") ?? []).find((d) => d.id === r.ws && !d.error) ?? null;
    if (!def) { notify({ title: `Couldn't investigate ${r.name}`, body: "Its workspace isn't there any more.", level: "warning" }); return; }
    // Another window shows its workspace: the reviewer starts there, in front.
    if (this.away(r.ws, { kind: "investigate", runId: id, word: typeof word === "string" ? word : null })) return;
    const preset = presetsFor(r.ws).find((x) => x.name === "reviewer");
    if (!preset) {
      notify({ title: `No reviewer preset in ${def.name}`, body: "Investigate starts the reviewer preset: add one in Agent presets, then press it again.", level: "warning" });
      return;
    }
    this.investigated.set(id, now);
    for (const [k, at] of this.investigated) if (now - at > 60e3) this.investigated.delete(k);
    const a = ((shared("workspaces.automations") ?? {})[r.ws] ?? []).find((x) => x && x.name === r.name) ?? null;
    cx.spawn(async () => {
      try {
        const file = a?.file && (await exists(a.file)) ? a.file : null;
        const guess = providerOf(r.app ?? r.conv?.provider) === "claude" && r.conv?.id ? claudeTranscript(home(), r.folder, r.conv.id) : null;
        const transcript = guess && (await exists(guess)) ? guess : null;
        const folder = r.folder && !r.machine && (await exists(r.folder)) ? r.folder : def.root ?? null;
        const assigned = shared("workspaces.assigned") ?? {};
        const mine = spaces().filter((s) => assigned[s.id] === r.ws && !s.machine);
        const lastShown = (shared("workspaces.last") ?? {})[r.ws];
        const space = mine.find((s) => s.active) ?? mine.find((s) => s.id === lastShown) ?? mine[0] ?? null;
        let where = folder;
        if (!space) {
          const owner = folder ? match(folder, shared("workspaces.defs") ?? []) : null;
          if (owner && owner !== r.ws) where = def.root ?? null;
          setShared("workspaces.active", r.ws);
        }
        startPreset(preset, def, investigateTask({ r, a, file, transcript, wsName: def.name, word: typeof word === "string" ? word : null }), null, cx, { space: space?.id ?? null, folder: where });
      } catch (e) {
        notify({ title: `Couldn't investigate ${r.name}`, body: String(e?.message ?? e), level: "error" });
      }
    });
  }

  requests(cx) {
    const ask = shared("workspaces.create") ?? null;
    if (ask !== this.asked) {
      this.asked = ask;
      if (ask) cx.spawn(async (cx) => {
        try { await this.create(); }
        catch (e) { notify({ title: "Couldn't make the workspace", body: String(e?.message ?? e), level: "error" }); }
        cx.notify();
      });
    }
    // A scratch folder row's Keep or Don't keep (the menu popup's setKeep()): each name's newest ask, once.
    const keepAsks = shared("workspaces.scratch.keep") ?? {};
    for (const [name, ask] of Object.entries(keepAsks)) {
      if (!ask || ask.at === this.keepSeen[name]) continue;
      this.keepSeen[name] = ask.at;
      if (Date.now() - ask.at < 15000) cx.spawn(async () => { await this.scratch.setKept(`scratch-row/${ask.keep ? "keep" : "unkeep"}/${name}`); });
    }
    const scratchAsk = shared("workspaces.scratch") ?? null;
    if (scratchAsk?.at !== this.scratchAsked) {
      this.scratchAsked = scratchAsk?.at;
      if (scratchAsk && Date.now() - scratchAsk.at < 15000) {
        cx.spawn(async () => {
          try { await this.scratch.create(scratchAsk.name ?? ""); }
          catch (e) { notify({ title: "Couldn't make a scratch space", body: String(e?.message ?? e), level: "error" }); }
        });
      }
    }
    const launchAsk = shared("workspaces.launch") ?? null;
    if (launchAsk?.at !== this.launchAsked) {
      this.launchAsked = launchAsk?.at;
      // Investigate on a failed run: its own steps (the message is written here, from the run's record).
      const recent = launchAsk && Date.now() - launchAsk.at < 15000;
      if (recent && launchAsk.run) this.investigate(launchAsk.run.id, cx, launchAsk.run.word ?? null);
      else {
        const preset = recent && presetsFor(launchAsk.workspace).find((x) => x.name === launchAsk.name);
        // A folder (a Projects row's Start agent…): a tab in the shown space when it's the workspace's own on this
        // computer, else a new space in that folder.
        const local = !shared("workspaces.covered") ? spaces().find((s) => s.active && !s.machine) : null;
        const at = typeof launchAsk?.folder === "string" && launchAsk.folder ? { space: local?.id ?? null, folder: launchAsk.folder } : null;
        if (preset) startPreset(preset, (shared("workspaces.defs") ?? []).find((d) => d.id === launchAsk.workspace), launchAsk.task ?? "", at ? null : launchAsk.split ?? null, cx, at);
      }
    }
    const runAsk = shared("workspaces.automation.run") ?? null;
    if (runAsk?.at !== this.runAsked) {
      this.runAsked = runAsk?.at;
      const recent = runAsk && Date.now() - runAsk.at < 15000;
      const a = recent && this.mine() && this.runner?.find(runAsk.workspace, runAsk.name);
      // What Run now's box says: {{text}} (a link automation's input).
      const body = String(runAsk?.text ?? "").trim();
      if (a) this.runner.fire(cx, runAsk.workspace, a, "Started by hand", body ? { text: body, event: body } : {}, { manual: true });
      else if (recent && this.bg.owner) this.pass(cx, "run", `${runAsk.workspace}\n${runAsk.name}\n${Date.now()} hand\n${body}`);
    }
    // An allowed check: this copy's runner reads the request itself; the background one gets a file.
    const allowAsk = shared("workspaces.automation.allow") ?? null;
    if (allowAsk?.at !== this.allowAsked) {
      this.allowAsked = allowAsk?.at;
      if (allowAsk && Date.now() - allowAsk.at < 15000 && this.bg.owner) this.pass(cx, "allow", JSON.stringify({ workspace: allowAsk.workspace, name: allowAsk.name, check: allowAsk.check, script: allowAsk.script }));
    }
    // The menu's "Edit … settings": the folder, opened here (openFolder() waits on the setting and each step).
    const folderAsk = shared("workspaces.folder.open") ?? null;
    if (folderAsk?.at !== this.folderAsked) {
      this.folderAsked = folderAsk?.at;
      const d = Date.now() - (folderAsk?.at ?? 0);
      if (typeof folderAsk?.path === "string" && folderAsk.path && d >= 0 && d < 15000) cx.spawn(async () => { await openFolder(folderAsk.path); });
    }
    // The menu's Instructions and Brief: that workspace's file floating in a window, made first when missing.
    const wsFileAsk = shared("workspaces.wsfile.open") ?? null;
    if (wsFileAsk?.at !== this.wsFileAsked) {
      this.wsFileAsked = wsFileAsk?.at;
      const d = Date.now() - (wsFileAsk?.at ?? 0);
      if ((wsFileAsk?.which === "instructions" || wsFileAsk?.which === "brief") && d >= 0 && d < 15000) this.openWsFile(wsFileAsk.which, String(wsFileAsk.ws ?? ""), cx);
    }
    // A queued run's Cancel (the Automations screen): this copy's runner takes it out of its queue,
    // or the background one gets a file.
    const cancelAsk = shared("workspaces.automation.cancel") ?? null;
    if (cancelAsk?.at !== this.cancelAsked) {
      this.cancelAsked = cancelAsk?.at;
      if (cancelAsk?.id && Date.now() - cancelAsk.at < 15000) {
        if (this.mine() && this.runner) this.runner.cancel(cancelAsk.id);
        else if (this.bg.owner) this.pass(cx, "cancel", JSON.stringify({ workspace: cancelAsk.workspace, name: cancelAsk.name, id: cancelAsk.id }));
      }
    }
    const setAsk = shared("workspaces.runner.set") ?? null;
    if (setAsk?.at !== this.setAsked) {
      this.setAsked = setAsk?.at;
      // { on }: Keep running; { login }: Start at login (which turns it on too). Both: login first.
      if (setAsk && Date.now() - setAsk.at < 15000) cx.spawn(async (cx) => {
        const bin = `${appHome()}/mods/ws-switcher/bin/herdr-ws-runner`;
        const steps = [];
        if (typeof setAsk.login === "boolean") steps.push({ args: ["--login", setAsk.login ? "on" : "off"], what: `Start at login ${setAsk.login ? "on" : "off"}` });
        if (typeof setAsk.on === "boolean" && !(setAsk.on && setAsk.login === true)) steps.push({ args: [setAsk.on ? "--on" : "--off"], what: `the background runner ${setAsk.on ? "on" : "off"}` });
        for (const st of steps) {
          const r = await exec(bin, st.args, { timeout: 60000 }).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
          if (r.code !== 0) { notify({ title: `Couldn't turn ${st.what}`, body: String(r.stderr ?? "").trim().split("\n").pop() || "herdr-ws-runner gave no reason.", level: "error" }); break; }
        }
        this.bg.tries = 0; this.bg.tried = 0; this.bg.failed = false;
        this.loginTask = null;
        this.background(cx);
      });
    }
    const boardAsk = shared("workspaces.board") ?? null;
    if (boardAsk?.at !== this.boardAsked) {
      this.boardAsked = boardAsk?.at;
      if (boardAsk && Date.now() - boardAsk.at < 15000) this.openScreen(boardAsk.id, "board", cx);
    }
    const treesAsk = shared("workspaces.worktrees") ?? null;
    if (treesAsk?.at !== this.treesAsked) {
      this.treesAsked = treesAsk?.at;
      if (treesAsk && Date.now() - treesAsk.at < 15000) this.openScreen(treesAsk.id, "worktrees", cx);
    }
    const historyAsk = shared("workspaces.history") ?? null;
    if (historyAsk?.at !== this.historyAsked) {
      this.historyAsked = historyAsk?.at;
      if (historyAsk && Date.now() - historyAsk.at < 15000) this.openHistory(historyAsk.id ?? null, cx);
    }
    const notesAsk = shared("workspaces.notes") ?? null;
    if (notesAsk?.at !== this.notesAsked) {
      this.notesAsked = notesAsk?.at;
      if (notesAsk?.id && Date.now() - notesAsk.at < 15000) this.openScreen(notesAsk.id, "notes", cx);
    }
    // The tab bar's asks (workspaces.view) have a faster timer of their own: drainViews().
    this.takeTabs();
  }

  // The tab bar's asks: a list, each done once, in order (beside.js drainAsks). On a 100 ms timer of its
  // own (a click on Views or a key shouldn't wait for the 500 ms one); with nothing new it only compares
  // the list's newest id with the one seen last. Never from render (a task started there stops at its
  // first await). Also the beside asks waiting for their tab's split (nextBeside()).
  drainViews(cx) {
    // The menu's fold, drop and group asks (workspaces.arrange): here, so a click never waits half a second.
    const arrangeAsk = shared("workspaces.arrange") ?? null;
    if (arrangeAsk?.at !== this.arrangeAsked) {
      this.arrangeAsked = arrangeAsk?.at;
      if (arrangeAsk && Date.now() - arrangeAsk.at < 15000) this.applyArrange(arrangeAsk, cx);
    }
    this.recordVisit(cx);
    // Previous workspace and Next active workspace (ws-tabs' commands): each ask once, in order.
    const quick = shared("workspaces.quick");
    const lastQuick = Array.isArray(quick) && quick.length ? quick[quick.length - 1]?.id : null;
    if (lastQuick !== this.quickLast) {
      this.quickLast = lastQuick;
      const asks = drainAsks(quick, this.quickSeen, Date.now(), (k) => k === "prev" || k === "next-active");
      this.quickSeen = asks.seen;
      for (const a of asks.run) this.quickSwitch(a.key, cx);
    }
    // The bell's list's asks and the toasts shown since (notiflog.js).
    this.notif?.drain(cx);
    const queue = shared("workspaces.view");
    const last = Array.isArray(queue) && queue.length ? queue[queue.length - 1]?.id : null;
    if (last !== this.viewLast) {
      this.viewLast = last;
      const views = drainAsks(queue, this.viewSeen, Date.now(), (k) => k === "assistant" || Boolean(screenOf(k)));
      this.viewSeen = views.seen;
      for (const a of views.run) this.openView(a, cx);
      // Shown now, not on the next draw or 500 ms tick (sync() only places and shows; it starts no task).
      if (views.run.length) this.sync();
    }
    const files = shared("workspaces.files.open");
    const lastFile = Array.isArray(files) && files.length ? files[files.length - 1]?.id : null;
    if (lastFile !== this.filesLast) {
      this.filesLast = lastFile;
      const asks = drainAsks(files, this.filesSeen, Date.now());
      this.filesSeen = asks.seen;
      this.filesWaiting = [...(this.filesWaiting ?? []), ...asks.run.filter((a) => typeof a.path === "string" && a.path)];
    }
    // One at a time: the next once Files took the last target (or it's had 1.5s), so two asks close
    // together both open (there's one target slot). None older than 15s.
    if (this.filesWaiting?.length) {
      const now = Date.now(), cur = shared("workspaces.files.target");
      if (!cur || cur.taken || now - (cur.at ?? 0) > 1500) {
        let a = this.filesWaiting.shift();
        while (a && now - (a.at ?? 0) >= 15000) a = this.filesWaiting.shift();
        if (a) { this.openFiles(a, cx); this.sync(); }
      }
    }
    // A folder asked for in Changes (a Projects row, ws-spaces): pinned there, full size or beside.
    const chg = shared("workspaces.changes.open");
    const lastChg = Array.isArray(chg) && chg.length ? chg[chg.length - 1]?.id : null;
    if (lastChg !== this.changesLast) {
      this.changesLast = lastChg;
      const asks = drainAsks(chg, this.changesSeen ?? [], Date.now());
      this.changesSeen = asks.seen;
      for (const a of asks.run) if (typeof a.path === "string" && a.path) { this.openChanges(a, cx); this.sync(); }
    }
    if (this.besideWaiting?.length) this.nextBeside(cx);
  }

  // A workspace's instructions or brief, or the Herdr guide (which: "instructions" | "brief" | "guide"),
  // floating in a window over the layout (floatfile.js: Files' one-file editor), so the shown space, tab
  // and view stay as they are. One that isn't there yet is made first (create-only), so it opens ready
  // to edit: the instructions and the brief with a comment saying what they're for, the guide from the
  // starter (as Settings > Agents' Edit does); the cursor goes under the comment. From the menu's rows
  // (shared "workspaces.wsfile.open") and the commands "ws-switcher.instructions/<id>", "brief/<id>"
  // and "guide" (Add rule's toast).
  openWsFile(which, id, cx) {
    const def = which === "guide" ? null : (shared("workspaces.defs") ?? []).find((d) => d.id === id) ?? null;
    const path = wsFilePath(which, def, home());
    if (!path) return;
    const starter = which === "guide" ? guideStarter : which === "brief" ? () => briefStarter(def.name) : () => instructionsStarter(def.name);
    cx.spawn(async () => { await openFloating(path, { starter }); });
  }

  // A file or folder asked for in Files (shared "workspaces.files.open"), published for the copy that
  // opens it (shared "workspaces.files.target"). In the asker's space and tab while they're there, else
  // the shown ones. Floating (placement "window", the Cmd-click default): Files as a window over the
  // terminals, opened again in its place when it's open (floatfile.js openBrowser). Beside the terminal: that tab's Files pane when it has one (focused), else a new
  // one split beside it. Full size on another machine's space (a mod pane can't join a tab there), when
  // asked, or in a space with no tab. With no space at all (an empty workspace), in a dialog. A Files
  // copy moving itself (ask.move) gets the id of what it hands over passed on (target or props).
  openFiles(ask, cx) {
    // An ask that names its workspace (ws-tabs' Back and Forward) is for that workspace only: another one shown
    // since (a switch taken before it), it's dropped.
    if ("ws" in ask && (ask.ws ?? null) !== (shared("workspaces.active") ?? null)) return;
    const all = spaces(), covered = Boolean(shared("workspaces.covered"));
    const space = (ask.space ? all.find((s) => s.id === ask.space) : null) ?? (covered ? null : all.find((s) => s.active) ?? null);
    const at = Date.now(), asked = { id: ask.id, path: ask.path, isDir: Boolean(ask.isDir), line: ask.line ?? null, col: ask.col ?? null, root: typeof ask.root === "string" ? ask.root : null,
      ...(typeof ask.move === "string" ? { move: ask.move } : {}), at };
    const active = shared("workspaces.active") ?? null;
    // Floating: Files as a window over the terminals, which stay as they are (no space needed: it then shows
    // the path's folder). Files moving here from full size leaves the terminals in sight behind it: that copy
    // puts itself away once the window has taken the move (ws-files leaveAfterMove), not before; a Cancel at the
    // window's Save / Discard ask leaves it shown.
    if (ask.placement === "window") {
      openBrowser({ space: space?.id ?? null, ws: active, target: { ...asked, on: "on" in ask ? ask.on ?? null : space?.machine ?? null } });
      return;
    }
    // A project's folder (ws-spaces' Projects, pin) with no space of the workspace's shown: Files full size
    // pinned to it all the same (shared "workspaces.screen" with folder and no space; the switcher keeps it
    // while the workspace has none, screen()).
    if (!space && ask.pin && ask.isDir) {
      setShared("workspaces.files.target", { ...asked, pin: true, scope: "screen", space: null, on: null });
      setShared("workspaces.screen", { ws: active, space: null, folder: ask.path, screen: "files", at });
      return;
    }
    if (!space) {
      if (ask.isDir) { notify({ title: "Files belongs to a space", body: "Start a space with + first.", level: "info" }); return; }
      openOverlay({ mod: "ws-files", kind: "dialog", modal: true, width: 960, height: 680, props: { file: ask.path, line: ask.line ?? null } });
      return;
    }
    // Never into the space's holder (holderfacts.js): a space showing its empty screen gets Files full size.
    const real = realTabs(space, panes());
    const tab = (ask.tab ? real.find((c) => c.id === ask.tab) : null) ?? real.find((c) => c.active) ?? real[0] ?? null;
    if (ask.placement === "full" || space.machine || !tab) {
      if (!space.active) run("space.select", { id: space.id });
      // An ask that says where (on: null is this computer, as Settings' guide is) keeps it; else the space's machine.
      setShared("workspaces.files.target", { ...asked, ...(ask.pin ? { pin: true } : {}), scope: "screen", space: space.id, on: "on" in ask ? ask.on ?? null : space.machine ?? null });
      setShared("workspaces.screen", { ws: active, space: space.id, ...(ask.pin ? { folder: ask.path } : {}), screen: "files", at });
      return;
    }
    const ps = panes(), open = openIn(shared(LEDGER) ?? {}, ps, tab.id, undefined, "files");
    if (!space.active) run("space.select", { id: space.id });
    if (!tab.active) run("tab.select", { id: tab.id });
    // The tab is shown now, so openBeside() puts the pane there (it goes by the shown tab). The target is
    // published only when a pane is focused or on its way: else no Files pane would take it, and one
    // opened later in that tab would jump to it.
    const placed = this.openBeside({ key: "files", ws: active, space: { ...space, tabs: (space.tabs ?? []).map((c) => ({ ...c, active: c.id === tab.id })) }, move: false }, cx);
    if (placed) setShared("workspaces.files.target", { ...asked, ...(ask.pin ? { pin: true } : {}), scope: open ? "pane" : "tab", pane: open?.pane ?? null, tab: tab.id, on: null });
  }

  // A folder asked for in Changes (shared "workspaces.changes.open": a Projects row while Changes is shown full
  // size), published for the copy that pins to it (shared "workspaces.changes.target", which ws-changes takes):
  // full size in the shown space, or with no space of the workspace's shown, full size all the same
  // (shared "workspaces.screen" with folder and no space); beside: that tab's Changes pane, else one split
  // beside its terminals (full size where a pane can't open, as openFiles() does).
  openChanges(ask, cx) {
    if ("ws" in ask && (ask.ws ?? null) !== (shared("workspaces.active") ?? null)) return; // as openFiles()
    const all = spaces(), covered = Boolean(shared("workspaces.covered")), at = Date.now();
    const space = covered ? null : all.find((s) => s.active) ?? null;
    const active = shared("workspaces.active") ?? null;
    const target = { id: ask.id, path: ask.path, at };
    const real = space ? realTabs(space, panes()) : [];
    const tab = real.find((c) => c.active) ?? real[0] ?? null;
    if (ask.placement !== "beside" || !space || space.machine || !tab) {
      setShared("workspaces.changes.target", { ...target, scope: "screen", space: space?.id ?? null, on: null });
      setShared("workspaces.screen", { ws: active, space: space?.id ?? null, folder: ask.path, screen: "changes", at });
      return;
    }
    const open = openIn(shared(LEDGER) ?? {}, panes(), tab.id, undefined, "changes");
    if (!tab.active) run("tab.select", { id: tab.id });
    const placed = this.openBeside({ key: "changes", ws: active, space: { ...space, tabs: (space.tabs ?? []).map((c) => ({ ...c, active: c.id === tab.id })) }, move: false }, cx);
    if (placed) setShared("workspaces.changes.target", { ...target, scope: open ? "pane" : "tab", pane: open?.pane ?? null, tab: tab.id, on: null });
  }

  // A view asked for from the tab bar (shared "workspaces.view"): in the shown space and workspace.
  // Full size: shown in place of the tabs (toggle: back to the tabs when it's the one shown). Beside:
  // as a pane in the shown tab; when it's the one shown full size, that's a move (back to the tabs once
  // it's a pane), as it is when asked to (move: a view tab's right-click, a drag). A workspace's view needs a
  // workspace (History doesn't: All spaces); a space's view, a space; Worktrees isn't Scratch's.
  openView(ask, cx) {
    if (ask.key === "assistant") return this.openAssistant({ toggle: Boolean(ask.toggle) }, cx);
    const key = ask.key, v = screenOf(key);
    if (!v || !featureOn(key)) return;
    const active = shared("workspaces.active") ?? null, scr = shared("workspaces.screen") ?? null;
    const space = shared("workspaces.covered") ? null : spaces().find((p) => p.active) ?? null;
    // Its tab while it's shown pinned to a project's folder in a workspace with no space (openFiles(), openChanges()):
    // back to the workspace's empty screen.
    if (v.space && !space && scr?.screen === key && !scr.space && scr.folder) {
      if (ask.toggle || !ask.beside) setShared("workspaces.screen", null);
      return;
    }
    if (v.space && !space) {
      notify({ title: `${v.name} belongs to a space`, body: "Start a space with + first.", level: "info" });
      return;
    }
    if (!v.space && !active && key !== "history" && key !== "inbox") {
      notify({ title: `${v.name} belongs to a workspace`, body: "Choose a workspace in the switcher first.", level: "info" });
      return;
    }
    const shown = Boolean(scr) && scr.screen === key && (v.space ? scr.space === space.id : (scr.ws ?? null) === active);
    // Needs you: full size only, with the shown workspace or none.
    if (key === "inbox") { if (ask.toggle && shown) setShared("workspaces.screen", null); else this.openInbox(); return; }
    // One that has no tab in the bar here (viewFits()) isn't opened: the switcher would close it at once.
    // Changes or Files shown full size has its tab, and a pane's Pop out shows it full size, where it then fits.
    if (!viewFits(key, active, shown || Boolean(ask.popout))) {
      notify(v.space ? { title: `${v.name} is off`, body: "It's off in Herdr's welcome, where its panel is picked.", level: "info" }
        : { title: `Scratch has no ${v.name}`, body: "Its spaces aren't in a repository's worktrees.", level: "info" });
      return;
    }
    // A drop or the split picker says where: that pane, that edge or direction, that tab; a view pane
    // dragged there closes once its new pane is open (closePane).
    const place = { targetPane: ask.targetPane ?? null, edge: ask.edge ?? null, direction: ask.direction ?? null, targetTab: ask.targetTab ?? null, closePane: ask.closePane ?? null };
    if (ask.beside) return this.openBeside({ key, ws: active, space, move: Boolean(ask.move) || shown, ...place }, cx);
    // Float as window (Files' tab's right-click): Files shown full size here floats itself, with what it shows
    // (shared "workspaces.files.place"); else Files opens as a window on the shown tab's folder.
    if (ask.float && key === "files") {
      if (shown) setShared("workspaces.files.place", { id: ask.id, space: space.id, to: "window", at: Date.now() });
      else openBrowser({ space: space.id, ws: active });
      return;
    }
    // A view pane's Pop out (or a drop on the tab bar): full size, and its pane closes.
    if (ask.popout) {
      // An older layout has no block for a space's view: it stays a pane.
      if (v.space && !find(layout(), "screens-body")?.children?.some((c) => c.id === `screen-${key}`)) return;
      if (ask.closePane) this.closeViewPane(ask.closePane, space);
      if (!v.space) return key === "history" ? this.openHistory(active, cx) : this.openScreen(active, key, cx);
      setShared("workspaces.screen", { ws: active, space: space.id, screen: key, at: Date.now() });
      return;
    }
    if (ask.toggle && shown) { setShared("workspaces.screen", null); return; }
    if (!v.space) return key === "history" ? this.openHistory(active, cx) : this.openScreen(active, key, cx);
    // A space's view: an older layout has no block for it, so it opens beside.
    if (!find(layout(), "screens-body")?.children?.some((c) => c.id === `screen-${key}`)) return this.openBeside({ key, ws: active, space }, cx);
    setShared("workspaces.screen", { ws: active, space: space.id, screen: key, at: Date.now() });
  }

  // A view as a pane in the shown tab, beside its terminals (beside.js says where). One already a pane
  // in this tab is shown instead of a second (another tab's doesn't count, and the tab doesn't change).
  // A view shown full size gives way, so the pane is seen (move: a view tab's right-click, a drag: the same). Only in a space of this computer's (a mod pane can't join a tab on another machine) that has
  // a tab. One split per tab at a time: an ask while one is under way waits for it (nextBeside()), so
  // the second view stacks under the first. Returns true when a pane is focused, split or waiting.
  // A drop or the split picker says where (beside.js besideTarget): targetPane split right or down by
  // edge ("left" and "top" then swap the new pane to that side) or direction; targetTab is selected first
  // (a pill dropped on a tab); closePane, a view pane dragged here, closes once the new pane is open.
  openBeside({ key, ws, space, move = false, targetPane = null, edge = null, direction = null, targetTab = null, closePane = null }, cx) {
    const s = screenOf(key);
    // A key can still ask on another machine's space (the menu has no split icons there): say why not.
    if (s && space?.machine) notify({ title: `${s.name} can't open beside a terminal on another machine`, body: "Click its tab in the tab bar to open it full size instead.", level: "info" });
    // Its holder (holderfacts.js) isn't a tab to open beside: a space showing its empty screen has none.
    const real = space ? realTabs(space, panes()) : [];
    if (!s || !space || space.machine || !real.length || shared("workspaces.covered")) return;
    const asked = targetTab ? real.find((c) => c.id === targetTab) : null;
    const tab = asked ?? real.find((c) => c.active) ?? real[0];
    if (asked && !asked.active) run("tab.select", { id: asked.id });
    this.besideBusy ??= new Set();
    this.besideWaiting ??= [];
    if (this.besideBusy.has(tab.id)) { this.besideWaiting.push({ key, ws, space: space.id, tab: tab.id, move, targetPane, edge, direction, closePane, at: Date.now() }); return true; }
    const ledger = shared(LEDGER) ?? {}, ps = panes();
    const found = openIn(ledger, ps, tab.id, s.space ? undefined : ws ?? null, key);
    // The pane being dragged doesn't count as the one already open: it's the one that moves.
    const open = found && found.pane !== closePane ? found : null;
    if (open) {
      if (shared("workspaces.screen")) setShared("workspaces.screen", null);
      const zoomed = ps.find((p) => p.tab === tab.id && p.zoomed && p.pane !== open.pane);
      if (zoomed) run("pane.zoom", { pane: zoomed.pane }); // on the zoomed pane, it unzooms
      run("pane.focus", { pane: open.pane });
      return true;
    }
    const at = besideTarget(ledger, ps, tab.id, { targetPane, edge, direction });
    if (!at) return;
    if (shared("workspaces.screen")) setShared("workspaces.screen", null);
    this.besideBusy.add(tab.id);
    // A zoomed tab shows only its zoomed pane: unzoomed, the new one is seen beside it.
    if (at.zoomed) run("pane.zoom", { pane: at.zoomed });
    cx.spawn(async () => {
      try {
        // run() answers nothing in a mod, so the split goes through herdr-app, which prints the new pane.
        // Keys in alphabetical order: Herdr hands a pane its props back sorted after a restart, and a
        // copy's localStorage goes by its props as given.
        const paneProps = { beside: true, tab: tab.id, view: key, workspace: ws ?? null };
        const r = await exec("herdr-app", ["do", "pane.split", JSON.stringify({ direction: at.direction, pane: at.pane, mod: s.mod, props: paneProps })]);
        const pane = JSON.parse(r.stdout || "{}").pane;
        if (!pane) throw new Error(String(r.stderr ?? "").trim() || "Herdr made no pane");
        setShared(LEDGER, { ...(shared(LEDGER) ?? {}), [pane]: { ws: ws ?? null, screen: key } });
        run("pane.rename", { pane, name: s.name });
        if (at.swap) run("pane.swap", { pane, target: at.pane });
        // A view pane dragged here: its old pane closes now the new one is open.
        if (closePane) this.closeViewPane(closePane, space);
      } catch (e) {
        notify({ title: `Couldn't open ${s.name} beside the terminals`, body: String(e?.message ?? e), level: "error" });
      }
      this.besideBusy.delete(tab.id);
    });
    return true;
  }

  // The beside asks that waited for their tab's split: each runs once its tab is free, while that tab is
  // still the shown one (else it's dropped: the person has moved on), at most 15s late.
  nextBeside(cx) {
    if (!this.besideWaiting?.length) return;
    const now = Date.now(), waiting = this.besideWaiting;
    this.besideWaiting = [];
    for (const w of waiting) {
      if (now - w.at > 15000) continue;
      if (this.besideBusy?.has(w.tab)) { this.besideWaiting.push(w); continue; }
      const space = shared("workspaces.covered") ? null : spaces().find((p) => p.active && p.id === w.space);
      if (!space || (space.tabs ?? []).find((c) => c.active)?.id !== w.tab) continue;
      this.openBeside({ key: w.key, ws: w.ws, space, move: w.move, targetPane: w.targetPane, edge: w.edge, direction: w.direction, closePane: w.closePane }, cx);
    }
  }

  // A view's pane closed after it moved (a drag, a Pop out): out of the ledger at once. Never a space's
  // last pane (pane.close refuses it anyway; a drop never asks for that).
  closeViewPane(pane, space) {
    const ledger = shared(LEDGER) ?? {};
    if (ledger[pane]) { const next = { ...ledger }; delete next[pane]; setShared(LEDGER, next); }
    const p = panes().find((x) => x.pane === pane);
    if (!p) return;
    const sp = spaces().find((x) => (x.tabs ?? []).some((c) => c.id === p.tab)) ?? space;
    // Its space's holder (holderfacts.js) doesn't count: the last real tab's last pane stays.
    if (sp && realTabs(sp, panes()).length === 1 && panes().filter((x) => x.tab === p.tab).length === 1) return;
    run("pane.close", { pane });
  }

  // The views opened as panes: closed in every space when the view's add-on is turned off
  // (Settings > Features, or the file); turning it on again reopens nothing. Only on a sure "off": before closing, the file is read here, and a missing,
  // unreadable or broken one closes nothing (shared state says "off" for those too). A pane that's
  // its space's last stays open and leaves the list: this never closes a space. An entry goes
  // when its pane is gone, once this computer's layout is read and it has stayed missing a while
  // (beside.js), never because the panes aren't known yet.
  followBeside(cx) {
    const ledger = shared(LEDGER) ?? {};
    if (!Object.keys(ledger).length) return;
    const ps = panes();
    const here = machines().find((m) => m.name == null);
    const ready = ps.length > 0 && (!here || here.layout === "ready");
    let sure = null;
    if (wantsClose(ledger, ps, shared("workspaces.settings"))) {
      const read = this.besideRead;
      if (read && Date.now() - read.at < 3000) sure = read.settings;
      else if (!this.besideReading) {
        this.besideReading = true;
        cx.spawn(async () => {
          const text = await readTextFile(`${home()}/${SETTINGS_FILE}`).catch(() => null);
          this.besideRead = { settings: trusted(text, text == null ? null : parseSettings(text)), at: Date.now() };
          this.besideReading = false;
        });
      }
    }
    const r = followLedger({
      ledger, panes: ps, spaces: spaces(), sure, ready, now: Date.now(),
      missing: this.besideMissing ?? {}, closing: this.besideClosing ?? {},
    });
    this.besideMissing = r.missing;
    this.besideClosing = r.closing;
    if (r.ledger) setShared(LEDGER, r.ledger);
    for (const pane of r.close) run("pane.close", { pane });
  }

  // The shown workspace changed to a workspace (not All spaces): it goes first in .order.json's "recent"
  // (activefacts.js), saved as a fold is. The one shown before (a workspace) gets its leave time in "left", so
  // Active keeps it for 10 minutes only, whether you went to a workspace or to All spaces. Only once the order
  // file has been read, so a save never writes over it with nothing; a workspace that's already first writes nothing. Watched by this (sidebar) copy only:
  // switches made while it isn't running aren't recorded, only the one shown when it's back.
  recordVisit(cx) {
    const id = shared("workspaces.active") ?? null;
    if (id === this.visited || !this.loaded || !shared("workspaces.order")) return;
    const prev = this.visited;
    this.visited = id;
    const ids = (shared("workspaces.defs") ?? []).map((d) => d.id);
    const order = shared("workspaces.order");
    const ask = {};
    let recent = order.recent ?? [];
    if (id && ids.includes(id) && recent[0] !== id) ask.recent = recent = withVisit(recent, id);
    if (typeof prev === "string" && prev && prev !== id && ids.includes(prev)) ask.left = withLeft(order.left, prev, Date.now(), recent);
    if (Object.keys(ask).length) this.applyArrange(ask, cx);
  }

  // Previous workspace ("prev") or Next active workspace ("next-active"), asked by ws-tabs' commands (shared
  // "workspaces.quick"): the workspace activefacts.js picks is shown as a click on its row would show it, and goes
  // first in recent at once, so a second ask right after sees it. None: the view stays and an info toast says why.
  // Here, in the sidebar copy, because it's what knows the visits; it runs with the sidebar collapsed or hidden.
  quickSwitch(key, cx) {
    try {
      const defs = shared("workspaces.defs") ?? [], order = shared("workspaces.order") ?? {};
      const active = shared("workspaces.active") ?? null;
      let id;
      if (key === "prev") id = previousOf({ ids: defs.map((d) => d.id), active, recent: order.recent });
      else {
        const assigned = shared("workspaces.assigned") ?? {}, sp = statusSpaces();
        id = nextActiveOf({ tree: arrange(defs, order), hidden: cleanHidden(order.hidden), active,
          status: (w) => urgent(sp.filter((s) => assigned[s.id] === w)) });
      }
      if (!id) {
        notify(key === "prev"
          ? { title: "No workspace to go back to", body: "Previous workspace goes to the one you visited before this one.", level: "info" }
          : { title: "No agent at work", body: "No workspace in Active has an agent that needs you, is done or is working.", level: "info" });
        return;
      }
      if (id === active) {
        notify({ title: "No other agent at work", body: `Only ${defs.find((d) => d.id === id)?.name ?? id} has an agent at work.`, level: "info" });
        return;
      }
      choose(id);
      this.recordVisit(cx);
    } catch (e) {
      notify({ title: key === "prev" ? "Couldn't go to the previous workspace" : "Couldn't go to the next active workspace", body: String(e?.message ?? e), level: "error" });
    }
  }

  // The menu's drag, fold or group change: shown at once, then written to .order.json
  // and each changed workspace.jsonc. The folder watch reads them back afterwards. What someone else wrote into
  // .order.json since this window read it stays in it (ordermerge.js).
  applyArrange(ask, cx) {
    const orders = this.orders ??= orderSaver({
      read: () => readTextFile(orderFile()), write: (text, expected) => writeTextFile(orderFile(), text, expected),
      get: () => shared("workspaces.order"), set: (order) => setShared("workspaces.order", order),
      defs: () => shared("workspaces.defs") ?? [],
    });
    // The menu made its ask a moment ago, from the order as it was then (from): a read of the file may have come between.
    const from = ask.from ?? shared("workspaces.order");
    orders.begin(ask.moved);
    let saved = { order: [], folded: [], ...(from ?? {}) };
    if (ask.folded) saved.folded = ask.folded;
    if ("scratchFolded" in ask) saved.scratchFolded = ask.scratchFolded !== false;
    saved.scratchFolded = saved.scratchFolded !== false; // folded unless false (arrange.js)
    if (Array.isArray(ask.hidden)) saved.hidden = ask.hidden;
    if ("hiddenFolded" in ask) saved.hiddenFolded = ask.hiddenFolded !== false;
    if (Array.isArray(ask.recent)) saved.recent = ask.recent;
    if (ask.left && typeof ask.left === "object") saved.left = ask.left;
    const groups = ask.groups ?? {};
    const visitOnly = Object.keys(ask).every((k) => k === "recent" || k === "left" || k === "at");
    const was = shared("workspaces.defs") ?? [];
    const defs = was.map((d) => (d.id in groups ? { ...d, group: groups[d.id] } : d));
    // Workspace settings' ask doesn't say what it was made from, and moves nothing: its order is worked out again here.
    if (ask.order) saved.order = ask.groups && !ask.from ? flatten(arrange(defs, from ?? {})) : ask.order;
    saved = orders.onto(from, saved, defs, ask.moved);
    // A hidden id no workspace has any more (deleted, renamed) goes with this save; Scratch is never hidden.
    saved.hidden = cleanHidden(saved.hidden, was.length ? was.map((d) => d.id) : null, was.find((d) => d.scratch)?.id ?? null);
    saved.hiddenFolded = saved.hiddenFolded !== false;
    // So does a visited one (activefacts.js).
    saved.recent = cleanRecent(saved.recent, was.length ? was.map((d) => d.id) : null);
    saved.left = withLeft(saved.left, null, null, saved.recent);
    setShared("workspaces.order", saved);
    setShared("workspaces.defs", arrange(defs, saved).flatMap((it) => (it.group ? it.members : [it.ws])));
    this.arranging = (this.arranging ?? 0) + 1;
    this.arrangeGen = (this.arrangeGen ?? 0) + 1;
    cx.spawn(async (cx) => {
      try {
        for (const [id, group] of Object.entries(groups)) {
          const d = was.find((x) => x.id === id);
          if (!d || d.error) continue;
          const file = `${d.dir}/workspace.jsonc`;
          // Refused when someone else wrote it in between: read again, 3 tries.
          for (let tries = 1; ; tries++) {
            const old = await readTextFile(file);
            const text = old === null ? null : withGroup(old, group);
            if (text === old) break;
            try { await writeTextFile(file, text, old); break; } catch (e) { if (tries >= 3) throw e; }
          }
        }
        // What's shown now, not this ask's copy: an ask applied while this one was writing (a fold, a visit)
        // is in it, so whichever write lands last holds both.
        await orders.save();
      } catch (e) {
        notify({ title: "Couldn't save the workspaces' order", body: String(e?.message ?? e), level: "error" });
      }
      this.arranging--;
      this.arrangeGen++;
      // A visit alone changes nothing the reload would read anew: the folder watch's reload, woken by the
      // write, is enough.
      if (!visitOnly) this.reload(cx);
    });
  }

  // A Board or Worktrees tab from before they were the workspace's own (or made by
  // hand): it becomes the workspace's screen and the tab closes. Only a tab that
  // holds nothing else, in a space that has other tabs.
  takeTabs() {
    if (!this.loaded || !find(layout(), "screens-body")) return;
    const assigned = shared("workspaces.assigned") ?? {}, defs = shared("workspaces.defs") ?? [];
    const ps = panes();
    this.taken ??= new Set();
    // Views opened as panes stay where they are, even left alone in their tab.
    const beside = shared(LEDGER) ?? {};
    for (const p of ps) {
      const key = Object.keys(SCREENS).find((k) => SCREENS[k].mod === p.mod && !SCREENS[k].space);
      if (!key || !featureOn(key) || p.terminal || this.taken.has(p.pane) || beside[p.pane]) continue;
      const space = spaces().find((s) => (s.tabs ?? []).some((c) => c.id === p.tab));
      const ws = space && !space.machine ? assigned[space.id] : null;
      if (!ws || !defs.some((d) => d.id === ws) || realTabs(space, ps).length < 2 || ps.filter((x) => x.tab === p.tab).length !== 1) continue;
      this.taken.add(p.pane);
      const front = space.active && space.tabs.find((c) => c.id === p.tab)?.active && shared("workspaces.active") === ws;
      run("tab.close", { id: p.tab, confirmed: true });
      if (front) setShared("workspaces.screen", { ws, screen: key, at: Date.now() });
    }
  }

  // The key's way in ("ws-switcher.board" and the like): the shown workspace's view, and back to the
  // tabs from it. Off in Settings > Features: nothing (no toast), here and in openScreen() and openHistory().
  toggleScreen(key, cx) {
    this.openView({ key, toggle: true }, cx);
  }

  // History is the one workspace view that also works with no workspace chosen (All spaces): full
  // size, every conversation. An older layout with no block for it: a dialog.
  openHistory(id, cx) {
    if (!featureOn("history")) return;
    // A workspace's (one not known, or not known yet: nothing, as openScreen does; never All spaces).
    if (id) return this.openScreen(id, "history", cx);
    if (!find(layout(), "screens-body")?.children?.some((c) => c.id === "screen-history")) {
      openOverlay({ mod: "ws-history", kind: "dialog", width: 980, height: 700, props: { dialog: true } });
      return;
    }
    if (shared("workspaces.active")) choose(null);
    setShared("workspaces.screen", { ws: null, screen: "history", at: Date.now() });
  }

  // Needs you, full size, for the shown workspace (or none: All spaces); never back to the tabs. An older
  // layout with no block for it: nothing.
  openInbox() {
    if (!featureOn("inbox") || !find(layout(), "screens-body")?.children?.some((c) => c.id === "screen-inbox")) return;
    setShared("workspaces.screen", { ws: shared("workspaces.active") ?? null, screen: "inbox", at: Date.now() });
  }

  // The assistant's page, over whatever this window shows, which stays as it is under it: from its row, its key and the
  // palette (toggle: again goes back to what was open), and from its notices, Needs you and a card (task: that one open).
  // again: opened afresh also when it's the page shown.
  openAssistant({ task = null, toggle = false, again = false } = {}, cx) {
    const who = shared(ALWAYS_KEY)?.assistant ?? null, now = Date.now();
    if (!who?.agent) { notify({ ...(who?.corrupt ? DAMAGED : NONE), level: "info" }); return; }
    const open = { ws: who.ws, agent: who.agent, ...(task ? { finding: task } : {}), at: now };
    // An older layout has no place for it: a tab in its own workspace, as any always-on agent there.
    if (!find(layout(), "screens-body")?.children?.some((c) => c.id === "screen-agent")) { setShared(ALWAYS_OPEN, open); return this.openScreen(who.ws, "agent", cx); }
    const ws = shared("workspaces.active") ?? null, scr = shared("workspaces.screen") ?? null;
    if (this.assistantShown()) {
      if (toggle) {
        const to = backTo(shared(BACK_KEY), ws, now);
        setShared(BACK_KEY, null);
        if (to.open) setShared(ALWAYS_OPEN, to.open);
        setShared("workspaces.screen", to.screen);
      } else if (again) setShared(ALWAYS_OPEN, open);
      return;
    }
    setShared(BACK_KEY, backOf(ws, scr, shared(ALWAYS_OPEN)));
    setShared(ALWAYS_OPEN, open);
    setShared("workspaces.screen", { ws, screen: "agent", at: now });
  }
  // Whether the assistant's page is what this window shows.
  assistantShown() {
    const scr = shared("workspaces.screen"), o = shared(ALWAYS_OPEN);
    return scr?.screen === "agent" && (scr.ws ?? null) === (shared("workspaces.active") ?? null) && opens(shared(ALWAYS_KEY)?.assistant, o?.ws, o?.agent);
  }
  // The switcher block's px as the shown layout's file has it, read at start, when the layout changes and every 30 s, as the
  // sidebar's foot reads its own (ws-chrome footer.js).
  readBlock(cx) {
    const name = shared("layout") ?? null;
    if (this.blockBusy || (name === this.blockFor && Date.now() - this.blockAt < 30000)) return;
    Object.assign(this, { blockBusy: true, blockFor: name, blockAt: Date.now() });
    cx.spawn(async (cx) => {
      try {
        const px = name && /^[\w.-]+$/.test(name) ? blockPx(await readTextFile(`${appHome()}/layouts/${name}.json`).catch(() => null)) : null;
        if (px !== this.blockPx) { this.blockPx = px; this.fitBlock(); cx.notify(); }
      } finally { this.blockBusy = false; }
    });
  }
  // The block as tall as what it holds: the row's px more while there's an assistant, the file's again once there's none. The
  // layout file is only read. Nothing is asked for in a window that never had the row.
  fitBlock() {
    if (checking() || this.blockPx === undefined) return; // not read yet
    const on = Boolean(this.blockPx && shared(ALWAYS_KEY)?.assistant?.agent), now = find(layout(), SWITCHER_BLOCK)?.size?.px ?? null, ours = localStorage.getItem("assistant.row") === "1";
    if (Boolean(shared(ROW_KEY)) !== on) setShared(ROW_KEY, on);
    if (!this.blockPx) return;
    if (on && !ours) localStorage.setItem("assistant.row", "1");
    const want = blockWant({ filePx: this.blockPx, now, on, ours });
    if (!on && ours && !want) localStorage.removeItem("assistant.row");
    if (!want || (this.blockAsk?.px === want && Date.now() < this.blockAsk.until)) return;
    this.blockAsk = { px: want, until: Date.now() + 1000 };
    run("layout.resize", { id: SWITCHER_BLOCK, px: want });
  }

  // "show/inbox": Needs you (openInbox).
  // "show/<screen>/<workspace>": that workspace's screen, never back to the tabs.
  // "show/board/<workspace>/<card>": its board, with that card open (ws-board takes "workspaces.board.open").
  // "show/board/<workspace>/<card>/reveal": its board with that card shown and lit, no dialog (Specs' Open on board).
  showScreen(c, cx) {
    const [, key, ws, card, how] = c.split("/");
    const plain = (v) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(String(v ?? ""));
    // "show/inbox": Needs you, over whatever workspace is shown (the bell's Open full list).
    if (key === "inbox") return this.openInbox();
    // "show/connector/<workspace>/<request id>": an agent's one-time lookup waiting for the person (its toast's click),
    // in the window that shows that workspace. The prompt (ws-spaces connrequest.js) is the only place it's answered.
    if (key === "connector") {
      if (!plain(ws) || !/^rq-[a-z0-9]{8,20}$/.test(String(card ?? "")) || !(shared("workspaces.defs") ?? []).some((d) => d.id === ws)) return;
      if (this.away(ws, { kind: "action", name: `ws-switcher.${c}` })) return;
      openOverlay({ mod: "ws-spaces", kind: "dialog", modal: true, width: 560, height: 640, props: { connectorRequest: { ws, id: card } } });
      return;
    }
    if (!screenOf(key) || screenOf(key).space || !plain(ws)) return;
    // "show/agent/<workspace>/<agent id | new>": that always-on agent's screen (ws-always), or its setup.
    if (key === "agent") {
      if (!plain(card) || !(shared("workspaces.defs") ?? []).some((d) => d.id === ws)) return;
      // The assistant's page opens over the workspace this window shows.
      const mine = opens(shared(ALWAYS_KEY)?.assistant, ws, card);
      if (!mine && this.away(ws, { kind: "action", name: `ws-switcher.${c}` })) return;
      // …/setup/<slack | github | googlecalendar | gmail>: its Setup with that kind's source form open; …/setup/approve-<source>:
      // that source's approval (what it runs), open. Nothing is added or approved by the address itself.
      const what = c.split("/")[5];
      if (how === "setup" && card !== "new") {
        const add = ["slack", "github", "googlecalendar", "gmail"].includes(what) ? what : null;
        const approve = /^approve-[A-Za-z0-9][A-Za-z0-9._-]*$/.test(String(what ?? "")) ? what.slice(8) : null;
        setShared("workspaces.always.intent", { ws, agent: card, tab: "setup", ...(add ? { add } : {}), ...(approve ? { approve } : {}), at: Date.now() });
        if (mine) return this.openAssistant({ again: true }, cx);
        setShared(ALWAYS_OPEN, { ws, agent: card, at: Date.now() });
        return this.openScreen(ws, "agent", cx);
      }
      // …/<finding>: Discuss on that finding (Needs you's Discuss, a notice): the same conversation, about it. The
      // assistant's: that task, open.
      if (mine) return this.openAssistant({ task: plain(how) ? how : null, again: true }, cx);
      setShared(ALWAYS_OPEN, { ws, agent: card, ...(plain(how) ? { finding: how } : {}), at: Date.now() });
      return this.openScreen(ws, "agent", cx);
    }
    if (!(shared("workspaces.defs") ?? []).some((d) => d.id === ws)) return;
    if (this.away(ws, { kind: "action", name: `ws-switcher.${c}` })) return;
    this.openScreen(ws, key, cx);
    if (key === "board" && plain(card) && featureOn("board")) setShared("workspaces.board.open", { ws, taskId: card, at: Date.now(), ...(how === "reveal" ? { mode: "reveal" } : {}) });
    // show/specs/<workspace>/<home>/<slug>: Specs on that spec (the toast of answers an ended agent wasn't told).
    const spec = c.split("/").slice(3).join("/");
    if (key === "specs" && /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(spec)) setShared("workspaces.specs.open", { workspace: ws, spec, at: Date.now() });
  }

  // "history-at/<app>/<conversation id>[/<workspace>]": History (that workspace's, else All spaces or the
  // dialog, as the bell's run rows open it) at that conversation: ws-history takes
  // "workspaces.history.open" { ws, conversation: { app, id } } and selects it. A put-back wipe's toast
  // and bell row run it.
  historyAt(c, cx) {
    const [, app, cid, w] = c.split("/");
    const plain = (v) => /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(String(v ?? ""));
    if (!plain(app) || !plain(cid) || !featureOn("history")) return;
    const ws = plain(w) && (shared("workspaces.defs") ?? []).some((d) => d.id === w) ? w : null;
    if (this.away(ws, { kind: "action", name: `ws-switcher.${c}` })) return;
    this.openHistory(ws, cx);
    setShared("workspaces.history.open", { ws, conversation: { app, id: cid }, at: Date.now() });
  }

  // Shows one of a workspace's screens (its board, its worktrees) in place of the
  // tabs (its view tab in the bar is lit). With an older copy of the layout, which
  // has no place for screens, it's a tab in one space.
  openScreen(id, key, cx) {
    if (!featureOn(key)) return;
    if (!screenOf(key)) return;
    if (!find(layout(), "screens-body")?.children?.some((c) => c.id === `screen-${key}`)) return this.openBoard(id, cx, screenOf(key));
    if (!(shared("workspaces.defs") ?? []).some((d) => d.id === id)) return;
    // Another window shows it: that window shows the screen.
    if (this.away(id, { kind: "action", name: `ws-switcher.show/${key}/${id}` })) return;
    if (shared("workspaces.active") !== id) choose(id);
    setShared("workspaces.screen", { ws: id, screen: key, at: Date.now() });
  }

  // A request for the background runner: a file in the inbox it reads.
  pass(cx, kind, text) {
    cx.spawn(async () => {
      try { await writeTextFile(`${dir()}/.inbox/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${kind}`, text, null); }
      catch (e) { notify({ title: "Couldn't reach the background runner", body: String(e?.message ?? e), level: "error" }); }
    });
  }

  // The older way, for a layout without the `screens` column: the workspace's board
  // tab, the one already open in one of its spaces, else a new one in the shown space
  // (if it's in the workspace), its first space, or a new space in its root.
  // `screen`: another tab of the workspace's, the same way.
  openBoard(id, cx, screen = { mod: "ws-board", name: "Board" }) {
    const def = (shared("workspaces.defs") ?? []).find((d) => d.id === id);
    if (!def) return;
    const assigned = shared("workspaces.assigned") ?? {};
    const sp = spaces();
    const spaceOfTab = (tab) => sp.find((s) => (s.tabs ?? []).some((c) => c.id === tab));
    const open = panes().find((p) => p.mod === screen.mod && assigned[spaceOfTab(p.tab)?.id] === id);
    if (open) {
      run("space.select", { id: spaceOfTab(open.tab).id });
      run("tab.select", { id: open.tab });
      return;
    }
    cx.spawn(async (cx) => {
      try {
        const mine = sp.filter((s) => assigned[s.id] === id);
        let space = (mine.find((s) => s.active) ?? mine[0])?.id;
        if (!space) {
          const r = await exec("herdr-app", ["do", "space.new", JSON.stringify({ folder: def.root })]);
          space = JSON.parse(r.stdout).space;
          if (!space) throw new Error(r.stderr.trim() || "couldn't make a space");
        }
        run("space.select", { id: space });
        run("tab.new", { space, name: screen.name, mod: screen.mod, props: { workspace: id } });
      } catch (e) {
        notify({ title: `Couldn't open the ${def.name} ${screen.name.toLowerCase()}`, body: String(e?.message ?? e), level: "error" });
      }
      cx.notify();
    });
  }

  menu(t) {
    const defs = shared("workspaces.defs") ?? [];
    const active = defs.find((d) => d.id === shared("workspaces.active")) ?? null;
    const assigned = shared("workspaces.assigned") ?? {};
    const { sp, busy } = statusFacts(), ps = panes();
    // While the workspace has no space, Herdr's active one is another workspace's, under the empty block: not offered.
    const shown = shared("workspaces.covered") ? null : sp.find((s) => s.active) ?? null;
    let height = 10; // the menu's padding; each part adds its own
    const icon = (name) => svg(`mods/workspace-chrome/${name}.svg`).size(14).flex_none().text_color(t.muted);
    const hint = (...kids) => h_flex().flex_none().gap(8).items_center().text_size(11).text_color(t.dim).children(kids);
    const check = (on) => (on ? svg("mods/workspace-chrome/check.svg").size(13).text_color(t.accent) : div().w(13));
    const head = (text) => { height += 26; return div().h(26).px(8).pt(9).flex_none().text_size(11).text_color(t.dim).child(text); };
    const line = () => { height += 9; return div().h(1).mx(4).my(4).flex_none().bg(t.border); };
    // The rows the arrows walk and Enter runs, in drawn order: { id, act }. The lit one (this.sel) is
    // the only fill: a row has no hover fill of its own, the pointer moves the lit row (pointerRow()).
    const keyRows = [];
    // menu: what its right-click opens (the filter's rows: the row's own menu, as in the grouped list).
    // The switcher's own list (not the workspace menu, not a submenu) is denser: rows 26 px, headers 22.
    const tight = () => !this.gear && !this.inSubmenu();
    const row = (id, lead, label, tail, action, { dim = false, tip = null, keep = false, danger = false, menu = null } = {}) => {
      const rh = tight() ? 26 : 30;
      height += rh;
      const act = (cx) => { if (!keep) closeOverlay(props().overlay); action(cx); };
      if (this.sel === FIRST_ROW && !keyRows.length) this.sel = id;
      const entry = { id, act, el: null };
      keyRows.push(entry);
      return entry.el = h_flex().id(id).h(rh).px(8).gap(9).rounded(7).items_center().flex_none().cursor_pointer()
        .text_color(danger ? t.blocked : dim ? t.dim : t.foreground).when(this.sel === id, (s) => s.bg(t.selected))
        .on_mouse_move((e, cx) => this.pointerRow(id, e, cx))
        // Under a group's name box no row is lit (the box has the keys): the pointer's own fill then.
        .when(Boolean(this.grouping || this.renaming), (el) => el.hover((s) => s.bg(t.selected)))
        .when(Boolean(tip), (el) => el.tooltip(tip))
        .on_click((_e, cx) => act(cx))
        .when(Boolean(menu), (el) => el.on_mouse_down("right", (_e, cx) => menu(cx)))
        .child(lead).child(div().flex_1().min_w(0).truncate().child(label)).child(tail);
    };
    // The arrows moved the lit row: it's brought into view (the menu scrolls past 600 px).
    // top: what's pinned above the list (the switcher's filter box); foot: rows pinned under it, outside what
    // scrolls (the switcher's footer: New workspace… and the links).
    const frame = (items, foot = [], top = []) => {
      this.keyRows = keyRows;
      if (this.reveal) {
        const lit = keyRows.find((r) => r.id === this.sel);
        const at = lit ? items.indexOf(lit.el) : -1;
        if (at >= 0) this.menuScroll.scroll_to_item(at);
        // A section opened from the footer comes a draw later (the sidebar copy saves the fold): its header,
        // lit, is waited for a moment (openSection()).
        if (lit || !(Date.now() < (this.revealUntil ?? 0))) this.reveal = false;
      }
      return frame2(items, foot, top);
    };
    // filtering: the box holds a query (a flat list); boxed: it holds anything, spaces too (Esc empties it first).
    const filtering = !this.gear && Boolean(queryOf(this.query));
    const boxed = !this.gear && (this.query ?? "") !== "";
    const frame2 = (items, foot, top) => v_flex().id("ws-menu").track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx)).on_key_up((e, cx) => this.keyUp(e, cx))
      // Ctrl+Tab's cycle: letting go of Ctrl goes to the lit row (endCycle()).
      .when(Boolean(this.cycling), (el) => el.on_modifiers_changed((e, cx) => { if (!e.modifiers?.control) this.endCycle(cx); }))
      // In a submenu (Move to, a workspace's own menu and its group, a group's own, a scratch folder's),
      // Herdr's Esc (overlay.close) goes back a level, as ‹ Back does; at the menu's top level Herdr closes it.
      .when(this.inSubmenu(), (el) => el.on_action("overlay.close", (_e, cx) => { cx.stop_propagation(); this.goBack(cx); }))
      // In the switcher with something in its filter box, Esc empties the box (the grouped list comes back);
      // with the box empty Herdr closes the switcher.
      .when(!this.inSubmenu() && boxed, (el) => el.on_action("overlay.close", (_e, cx) => { cx.stop_propagation(); this.filterTyped("", cx, true); }))
      .w_full().h(Math.min(600, height)).p(5).bg(t.popover).text_size(12.8)
      // A press in the popup that no row or box takes moves the keyboard to the menu (GPUI focuses what tracks
      // focus under it): a click that keeps the switcher open (a group's or Scratch's fold, Keep, the padding)
      // gives the filter box the keyboard back, so typing still filters.
      .on_mouse_up("left", (_e, cx) => {
        this.cycling = false;
        if (this.dragFrom) { this.dragFrom = this.dragOver = null; cx.notify(); }
        if (this.filterIn && !this.inSubmenu()) this.filterIn.focus();
      })
      .children(top)
      .child(v_flex().id("ws-menu-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.menuScroll).children(items))
      .children(foot);

    // A submenu whose space, workspace, group or folder went away is gone: its flag goes too, so Esc and the
    // filter box work on the main menu at once.
    if (this.moving && !shown) this.moving = false;
    if (this.wsMenu && !defs.some((d) => d.id === this.wsMenu)) { this.wsMenu = null; this.wsMenuKey = null; }
    if (this.grouping && !defs.some((d) => d.id === this.grouping && !d.scratch && !d.error)) this.grouping = null;
    if (this.folderMenu && !(shared("workspaces.scratch.folders") ?? []).includes(this.folderMenu)) this.folderMenu = null;
    if (this.renaming && !arrange(defs, shared("workspaces.order") ?? {}).some((it) => it.group === this.renaming)) this.renaming = null;
    // Every submenu starts with ‹ Back: one level up, as Esc.
    const back = () => [row("ws-back", svg("mods/workspace-chrome/chevron-left.svg").size(14).flex_none().text_color(t.muted),
      div().text_color(t.muted).child("Back"), div(), (cx) => this.goBack(cx), { keep: true }), line()];
    // "Edit … settings": the sidebar copy opens the folder; while it isn't running, the row says so (dim).
    const editRow = (id, label, path, tip) => switcherAway()
      ? row(id, icon("file-text"), label, hint("Show the sidebar to do this"), () => {}, { dim: true, keep: true, tip: `${label}\n${tip}` })
      : row(id, icon("file-text"), label, div(), () => askOpenFolder(path), { tip });
    // A workspace's Instructions and Brief open in Files: the sidebar copy makes a missing one first, so while it
    // isn't running they say so (dim), as Edit does. Add rule… opens its dialog, which writes the file itself.
    const fileRowsOf = (d, pre) => {
      const f = fileRows(d, this.briefs?.[d.id] ?? null, tilde);
      if (!f) return [];
      const open = (which, r) => switcherAway()
        ? row(`${pre}-${which}`, icon("file-text"), r.label, hint("Show the sidebar to do this"), () => {}, { dim: true, keep: true, tip: r.tip })
        : row(`${pre}-${which}`, icon("file-text"), r.label, hint(r.hint), () => setShared("workspaces.wsfile.open", { ws: d.id, which, at: Date.now() }), { tip: r.tip });
      return [open("instructions", f.instructions), open("brief", f.brief),
        row(`${pre}-rule`, icon("plus"), f.rule.label, div(), () => askRule(d.id), { tip: f.rule.tip })];
    };
    const askFor = (dialog, height, id) => openOverlay({ mod: "ws-switcher", kind: "dialog", modal: true, width: 420, height, props: { dialog, id } });
    const trashIcon = () => svg("mods/workspace-chrome/archive.svg").size(14).flex_none().text_color(t.blocked);
    // A workspace's name in the switcher's rows: with a window glyph after it while another window shows it
    // (windows.js), and the shown one's check while any other window is open, so the two read together.
    const othersOpen = Object.keys(shared("workspaces.windows")?.held ?? {}).some((id) => heldElsewhere(id));
    const named = (d) => {
      const there = heldElsewhere(d.id), here = othersOpen && active?.id === d.id;
      if (!there && !here) return div().flex_1().min_w(0).truncate().child(d.name);
      return h_flex().flex_1().min_w(0).gap(5).items_center()
        .child(div().flex_shrink(1).min_w(0).truncate().child(d.name))
        .child(there ? div().id(`ws-win-${d.id}`).flex_none().tooltip("Open in another window").child(svg("mods/ws-switcher/window.svg").size(13).text_color(t.muted))
          : svg("mods/workspace-chrome/check.svg").size(13).flex_none().text_color(t.accent));
    };
    // Open in New Window, or Bring Window to Front while another window shows it (not the shown one, not
    // Scratch, not one whose file doesn't read): the sidebar copy does it (windows.js).
    const windowRows = (d) => {
      if (!windowsOn() || d.scratch || d.error || active?.id === d.id) return [];
      const there = heldElsewhere(d.id);
      const label = there ? "Bring Window to Front" : "Open in New Window";
      const glyph = svg("mods/ws-switcher/window.svg").size(14).flex_none().text_color(t.muted);
      return [switcherAway()
        ? row("ws-m-window", glyph, label, hint("Show the sidebar to do this"), () => {}, { dim: true, keep: true })
        : row("ws-m-window", glyph, label, div(), () => askWindow(there ? "raise" : "open", d.id),
          { tip: there ? `${d.name} is open in another window: it comes forward, and this one stays as it is.`
            : `${d.name} in a Herdr window of its own, with its spaces and agents. This window stays as it is.` }), line()];
    };
    // Hide or Unhide a workspace (never Scratch): out of the switcher's list into Hidden, or back.
    const hideRow = (id, d) => {
      const on = cleanHidden(shared("workspaces.order")?.hidden).includes(d.id);
      return row(id, svg(`mods/ws-switcher/${on ? "eye" : "eye-off"}.svg`).size(14).flex_none().text_color(t.muted), `${on ? "Unhide" : "Hide"} ${d.name}`, div(),
        () => this.setHidden(d.id, !on), { tip: on ? "Back in its place in the switcher's list"
          : "Out of the switcher's list, under Hidden, at the foot of the switcher, even with spaces open. It shows in Active while it's the shown workspace or an agent in it is blocked or done. The filter still finds it; nothing else changes." });
    };

    // "Move to…": where the shown space goes. Its new workspace is then shown.
    if (this.moving && shown) {
      const owner = assigned[shown.id];
      const move = (to) => {
        setShared("workspaces.assigned", { ...(shared("workspaces.assigned") ?? {}), [shown.id]: to });
        // Into a workspace another window shows (windows.js): it goes there, and this window stays.
        if (!(to && heldElsewhere(to))) setShared("workspaces.active", to || null);
      };
      return frame([...back(), head(`Move “${shown.name}” to`),
        ...defs.map((d) => row(`ws-to-def-${d.id}`, mark(d, defs, t, 18), d.name, hint(check(owner === d.id)), () => move(d.id))),
        line(),
        row("ws-to-none", mark(null, defs, t, 18), "No workspace", hint(check(!owner)), () => move(false),
          { tip: "Shows only under All spaces, and doesn't join a workspace by its folder" })]);
    }

    // A workspace's group (its right-click, or "Put … in a group…"): the groups there
    // are, none, or a new one typed in the box. A group's header, right-clicked: its
    // new name in the box, or Ungroup.
    const tree = arrange(defs, shared("workspaces.order") ?? {});
    const groupNames = tree.filter((it) => it.group).map((it) => it.group);
    const box = (input, note) => {
      height += note ? 62 : 44;
      return v_flex().px(4).pt(6).pb(4).gap(5).flex_none()
        .child(Input.new(input).h(32).px(9).rounded(7).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))
        .when(Boolean(note), (el) => el.child(div().px(4).text_size(11).text_color(t.dim).child(note)));
    };
    const picking = this.grouping ? defs.find((d) => d.id === this.grouping && !d.scratch && !d.error) : null;
    if (picking) {
      const now = groupOf(picking);
      return frame([...back(), head(`Group for “${picking.name}”`),
        ...groupNames.map((n) => row(`ws-grp-${n}`, icon("layers"), n, hint(check(now === n)), () => this.setGroup(picking.id, n))),
        row("ws-grp-none", div().w(14).flex_none(), "No group", hint(check(!now)), () => this.setGroup(picking.id, null)),
        line(),
        box(this.newGroupIn, null)]);
    }
    const editing = this.renaming ? tree.find((it) => it.group === this.renaming) : null;
    if (editing) {
      const n = editing.members.length;
      return frame([...back(), head(`The “${editing.group}” group`),
        box(this.renameIn, "Enter renames it."),
        line(),
        row("ws-grp-ungroup", icon("layers"), "Ungroup", hint(`${n} ${n === 1 ? "workspace" : "workspaces"}`), () => this.ungroup(editing),
          { tip: "Its workspaces stay where they are in the list, without a group" })]);
    }

    // A workspace's own menu: its row right-clicked, or Scratch's header. What the workspace menu (the
    // gear, gearItems()) does for the shown one, for this one; no group for Scratch or a workspace whose
    // file doesn't parse.
    const owner = this.wsMenu ? defs.find((d) => d.id === this.wsMenu) : null;
    if (owner) {
      const now = groupOf(owner);
      return frame([...back(), head(owner.name),
        ...windowRows(owner),
        row("ws-m-rename", icon("square-pen"), `Rename ${owner.name}…`, div(), () => askFor("rename", 236, owner.id)),
        owner.scratch ? editRow("ws-m-files", `Edit ${owner.name}'s settings`, owner.dir, folderTip(owner.dir))
          : row("ws-m-settings", icon("settings"), "Workspace settings\u2026", div(), () => askWsSettings(owner.id), { tip: settingsTip(owner) }),
        ...fileRowsOf(owner, "ws-m"),
        ...(owner.scratch || owner.error ? [] : [row("ws-m-group", icon("layers"), now ? `Change ${owner.name}'s group…` : `Put ${owner.name} in a group…`, hint(now ?? "", "›"),
          (cx) => { this.grouping = owner.id; this.newGroupIn.set_value(""); this.newGroupIn.focus(); cx.notify(); },
          { keep: true, tip: "Workspaces in the same group sit together in this list, under a header that folds" })]),
        ...(owner.scratch ? [] : [hideRow("ws-m-hide", owner)]),
        line(),
        row("ws-m-delete", trashIcon(), `Delete ${owner.name}…`, div(), () => askFor("delete", deleteHeight(owner), owner.id), { danger: true })]);
    }
    // A scratch folder's menu (its row right-clicked): Open, Keep or Don't keep, Move to Trash….
    const fm = this.folderMenu;
    if (fm) {
      const st = (shared("workspaces.scratch.state") ?? {})[fm];
      const name = scratchLabel(fm);
      return frame([...back(), head(name ?? base(fm)),
        row("ws-f-open", icon("folder"), "Open", div(), () => run("space.new", { folder: fm, ...(name ? { name } : {}) }), { tip: tilde(fm) }),
        ...(st?.kept || isFinite(Number(st?.trashAt)) ? [switcherAway()
          ? row("ws-f-keep", div().w(14).flex_none(), st.kept ? "Don't keep" : "Keep", hint("Show the sidebar to do this"), () => {}, { dim: true, keep: true })
          : row("ws-f-keep", div().w(14).flex_none(), st.kept ? "Don't keep" : "Keep", div(), () => this.setKeep(fm, !st.kept),
            { tip: st.kept ? `Takes its .keep out: it goes to the ${trashName()} after 7 days unused` : "Writes a .keep file in it: it stays until you delete it" })] : []),
        line(),
        row("ws-f-trash", trashIcon(), `Move to ${trashName()}…`, div(),
          () => openOverlay({ mod: "ws-switcher", kind: "dialog", modal: true, width: 420, height: 200, props: { dialog: "scratch-trash", folder: fm } }), { danger: true })]);
    }

    if (this.gear) return frame(this.gearItems(t, { defs, active, shown, sp, ps, row, line, head, hint, icon, editRow, fileRowsOf, askFor, trashIcon, hideRow }));

    // The switcher: only the workspaces, to switch. A workspace and a scratch space are made from the row pinned
    // under the list.
    // Its filter box, pinned above the list (the look of ws-open's search box, the size of a group box here).
    height += 41;
    const filterBox = [h_flex().h(32).mx(3).mt(1).mb(5).px(9).gap(7).flex_none().items_center().rounded(7).border_1().border_color(t.input).bg(t.background)
      .child(svg("mods/workspace-chrome/search.svg").size(13).flex_none().text_color(t.dim))
      .child(Input.new(this.filterIn).flex_1().h_full().text_size(12.5).text_color(t.foreground))];
    // Pinned under the list, so it's there however long the list is, one row: New workspace… (from a folder)
    // and, on the right, small dim links: Scratch with a + (a new scratch space) and Hidden <n> (only while
    // something's hidden). Scratch and Hidden open their section at the end of the list or fold it again
    // (openSection()); folded, the default, nothing of it is in the list. Each is a stop for the arrows, after
    // the list's rows. While filtering only New workspace… (the filter finds hidden ones and Scratch's itself).
    // parts: rowsOf()'s { buried, scratch }, or null. The shown workspace's actions and folders are in the
    // workspace menu (the gear), not here.
    const footer = (parts = null) => {
      height += 26;
      const stop = (id, el, act, tip = null) => {
        const entry = { id, act, el: null };
        keyRows.push(entry);
        return entry.el = el.id(id).rounded(6).items_center().cursor_pointer()
          .when(this.sel === id, (s) => s.bg(t.selected))
          .on_mouse_move((e, cx) => this.pointerRow(id, e, cx))
          .when(Boolean(tip), (el) => el.tooltip(tip))
          .on_click((_e, cx) => act(cx));
      };
      const link = (id, words, open, act, tip, extra = []) => stop(id,
        h_flex().h(22).px(4).gap(3).flex_none().text_size(11).text_color(open ? t.muted : t.dim).child(words).children(extra), act, tip);
      const kids = [stop("ws-new", h_flex().flex_1().min_w(0).h_full().px(6).gap(8).text_color(t.foreground)
        .child(icon("folder-plus")).child(div().flex_1().min_w(0).truncate().child("New workspace…")),
        () => { closeOverlay(props().overlay); setShared("workspaces.create", Date.now()); }, "A new workspace from a folder you pick")];
      if (parts) {
        const sc = parts.scratch;
        // Folded, Scratch's own spaces' most urgent status beside it, as its folded header showed. The mark has a
        // slot of its own, empty when there's none, always after the word: the link keeps its width whether a
        // status comes or goes or Scratch opens under the pointer. It holds one mark, so done shows without the ring here.
        const scStatus = sc.shut ? urgent(sc.open) : null;
        kids.push(link("ws-foot-scratch", "Scratch", !sc.shut, (cx) => this.openSection("scratch", cx),
          sc.shut ? "Show Scratch's spaces and kept folders at the end of this list" : "Fold Scratch's spaces and folders",
          [div().w(7).h(7).flex_none().flex().items_center().justify_center().child(statusMark(scStatus, t))]));
        kids.push(stop("ws-scratch-new", div().w(16).h(22).flex_none().flex().justify_center().text_color(t.dim)
          .child(svg("mods/workspace-chrome/plus.svg").size(12)),
          () => { closeOverlay(props().overlay); askScratch(); },
          "New scratch space: name an idea that belongs to no project, and it gets a space in a new empty folder. Deleted when you close it empty; with files, kept 7 days unless you keep it."));
        if (parts.buried) {
          const shut = hiddenShut(shared("workspaces.order"));
          kids.push(link("ws-foot-hidden", `Hidden ${parts.buried}`, !shut, (cx) => this.openSection("hidden", cx),
            `${shut ? "Show them at the end of this list" : "Fold them"}. Hidden from this list until you unhide them (right-click one); the filter still finds them.`));
        }
      }
      // The line above the footer is also where a workspace or group dragged here goes to the end of the list (with
      // Scratch folded there's no row of its to drop on), marked as a row's drop edge is. Only on the list, not
      // while filtering (parts: null).
      height += 9;
      const end = div().id("ws-end").h(9).flex_none().relative().child(div().h(1).mx(4).mt(4).bg(t.border));
      return [parts ? end
        .when(drop?.key === END_DROP, (el) => el.child(div().absolute().left(6).right(6).top(3).h(2).rounded_full().bg(t.accent)))
        .on_mouse_move((_e, cx) => { if (this.dragFrom && this.dragOver !== END_DROP) { this.dragOver = END_DROP; cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => {
          if (this.dragFrom && drop?.key === END_DROP) this.dropped(rows, drop);
          this.dragFrom = this.dragOver = null;
          cx.notify();
        }) : end,
        h_flex().h(26).pr(2).items_center().flex_none().children(kids)];
    };
    // Something typed: one flat list of what matches (filterfacts.js), the first match lit; no group headers,
    // no folding, no dragging. A right-click still opens a row's own menu.
    if (filtering) return frame(this.filtered(t, { defs, active, assigned, sp, busy, ps, tree, row, hint, icon, named, grow: (n) => { height += n; } }), (() => {
      if (this.sel === FIRST_ROW) this.sel = null; // nothing matched: Enter does nothing (the arrows still reach New workspace)
      return footer();
    })(), filterBox);
    // No ✓ and no bold anywhere in the switcher (Herdr's UI font shows no heavier weight): where you are is the
    // first row of Active, the one under All spaces.
    const items = [row("ws-all", mark(null, defs, t, 18), "All spaces", div(), () => choose(null))];
    // A workspace's most urgent status, as its row's dot or ring shows it.
    const statusOf = (id) => urgent(sp.filter((s) => assigned[s.id] === id));
    // The workspaces as arrange.js has them: each group under a header that folds (a
    // folded one still shows the workspace you're in), then Scratch as a group of its
    // scratch spaces and kept folders, with a + for a new one. A row can be dragged:
    // a workspace dropped on a workspace goes above or below it, in its group; on a
    // header's lower part it goes into that group; a header moves its whole group.
    // Right-click a workspace (or Scratch's header) for its own menu, a group's header to rename or ungroup
    // it, a scratch folder for Open, Keep and Move to Trash.
    // Active (below) comes first: a workspace in it isn't drawn again in its group (rowsOf()).
    // A visited workspace stays in Active for 10 minutes after you left it (activefacts.js ACTIVE_FOR), or as
    // long as Settings > Features "Recent in Active" says (0: not at all).
    const onTop = activeRows({ tree, hidden: cleanHidden(shared("workspaces.order")?.hidden), status: statusOf, active: active?.id ?? null,
      recent: shared("workspaces.order")?.recent, left: shared("workspaces.order")?.left ?? {},
      within: activeRecentSetting(shared("workspaces.settings")) * 60000 });
    // In Scratch (never in Active) the shown scratch space is drawn first instead, where your workspace would be;
    // under an open Scratch it isn't drawn again (rowsOf()).
    const hereScratch = active?.scratch && !active.error && shown && assigned[shown.id] === active.id ? shown : null;
    const parts = this.rowsOf(tree, active, statusOf, new Set(onTop.map((a) => a.def.id)), hereScratch?.id ?? null);
    // At most SWITCHER_CEILING rows under Active (switchlistfacts.js), the lit one always; "N more · Show 20 more" under
    // them, "Show 20 earlier" once the window slides.
    const [cut] = switcherDraw(parts.rows, { paged: this.paged ?? null, pin: this.sel });
    const rows = cut.rows;
    // Drawn with yours first (draw order only: activefacts.js shownFirst()); the switcher opens on the row after it.
    const drawn = shownFirst(onTop, active?.id ?? null);
    // Ctrl+Tab's ring: Active's rows as drawn (the shown scratch space's first, when it's drawn there).
    const ring = [...(hereScratch ? [scratchKey(hereScratch.id)] : []), ...drawn.map((a) => activeKey(a.def.id))];
    if (this.sel === CYCLE_BACK_ROW) this.sel = cycleBackKey(ring, hereScratch ? scratchKey(hereScratch.id) : active ? activeKey(active.id) : null) ?? HOME_ROW;
    if (this.sel === HOME_ROW) this.sel = homeKey(drawn, active?.id ?? null, hereScratch?.id ?? null) ?? "ws-all";
    // A Ctrl+Tab press while open (ws-tabs' step): the lit row moves round the ring, each step once.
    const step = shared(SWITCHER_CYCLE);
    if (step?.id && step.id !== this.cycleSeen) {
      this.cycleSeen = step.id;
      const to = this.cycling && Date.now() - (step.at ?? 0) < 2000 ? cycleStep(ring, this.sel, step.dir) : null;
      if (to) { this.sel = to; this.reveal = true; }
    }
    const drop = this.dropAt(rows);
    // Pressed, then let go on the same row: a click. On another: a drop there.
    const moving = (r) => this.dragOver && this.dragOver !== this.dragFrom && !r.kind.startsWith("scratch") && r.kind !== "active" && !r.under
      && (this.dragFrom === r.key || (r.group && this.dragFrom === `g:${r.group}`));
    const drag = (el, r, click, menu) => { const entry = { id: r.key, act: click, el: null }; keyRows.push(entry); return entry.el = el.relative()
      .when(this.sel === r.key, (el) => el.bg(t.selected))
      .when(moving(r), (el) => el.opacity(0.5))
      .when(drop?.key === r.key, (el) => el.child(drop.edge === "into"
        ? div().absolute().top(0).bottom(0).left(0).right(0).rounded(7).border_1().border_color(t.accent)
        : div().absolute().left(6).right(6).h(2).rounded_full().bg(t.accent).when(drop.edge === "top", (l) => l.top(-1)).when(drop.edge === "bottom", (l) => l.bottom(-1))))
      .on_mouse_down("left", () => { this.dragFrom = r.key; this.dragOver = r.key; this.dragY = 0.5; })
      .on_mouse_move((e, cx) => {
        this.pointerRow(r.key, e, cx);
        if (!this.dragFrom) return;
        const y = e.bounds?.height ? e.local_position.y / e.bounds.height : 0.5;
        if (this.dragOver !== r.key || Math.abs(y - this.dragY) > 0.05) { this.dragOver = r.key; this.dragY = y; cx.notify(); }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.dragFrom;
        if (from === r.key) { this.dragFrom = this.dragOver = null; click(cx); return; }
        if (from && drop) this.dropped(rows, drop);
        this.dragFrom = this.dragOver = null;
        cx.notify();
      })
      .on_mouse_down("right", (_e, cx) => { this.dragFrom = this.dragOver = null; menu(cx); }); };
    // Active (activefacts.js): the workspaces with a live agent, the shown one and the ones left in the last 10 minutes, straight
    // under All spaces with no header; the line after them marks where Active ends (each row's tooltip says what
    // it is). Yours is first (position alone marks it: no bold). Each row is a workspace's row (its group's name and
    // "Hidden" dim beside it); while it's here it isn't in its group below, and goes back to its place there once it
    // leaves. It doesn't drag (dropAt() knows only the rows below), a click switches, a right-click opens its menu.
    // Nothing in it: no line.
    // In Scratch, the shown scratch space comes first, as a scratch space's row (its mark, "Scratch" dim beside it);
    // a click or Enter goes to it, as its row under an open Scratch does (that one is left out there).
    if (hereScratch) {
      const s = hereScratch, c = (shared("space.colors") ?? {})[s.id] ?? "ansi6";
      const fill = c.startsWith("#") ? c : (MARK[c] ?? t[c] ?? t.accent);
      height += 26;
      items.push(drag(h_flex().id(`ws-act-scratch-${s.id}`).h(26).px(8).gap(9).rounded(7).items_center().flex_none().cursor_pointer()
        .text_color(t.foreground).tooltip(`${tilde(placeOf(s, ps))}\n${ACTIVE_TIP}`)
        .child(h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10).font_bold().text_color("#ffffff").child([...s.name][0]?.toUpperCase() ?? "?"))
        .child(div().flex_1().min_w(0).truncate().child(s.name))
        .child(div().flex_shrink(1).min_w(0).max_w(80).truncate().text_size(11).text_color(t.dim).child(active.name))
        .child(hint(statusMark(urgent([s]), t, [s], busy))),
        { key: scratchKey(s.id), kind: "active" },
        () => { closeOverlay(props().overlay); if (shared("workspaces.screen")) setShared("workspaces.screen", null); run("space.select", { id: s.id }); },
        () => {}));
    }
    for (const a of drawn) {
      const d = a.def, key = activeKey(d.id);
      const mine = sp.filter((s) => assigned[s.id] === d.id);
      const status = urgent(mine);
      // Its group's name and "Hidden": dim, and cut short before the name is (80 px at most), so a long group
      // name never pushes the workspace's own name out of the popup's 288 px.
      const tagText = [a.group, a.hidden && "Hidden"].filter(Boolean).join(" · ");
      const tag = tagText ? [div().flex_shrink(1).min_w(0).max_w(80).truncate().text_size(11).text_color(t.dim).child(tagText)] : [];
      height += 26;
      items.push(drag(h_flex().id(`ws-act-${d.id}`).h(26).px(8).gap(9).rounded(7).items_center().flex_none().cursor_pointer()
        .text_color(d.error ? t.dim : t.foreground)
        .tooltip(`${d.error ? `workspace.jsonc: ${d.error} · right-click for more` : workspaceTip(tilde(d.root), mine.length, status, false)}\n${ACTIVE_TIP}`)
        .child(mark(d, defs, t, 18)).child(named(d))
        .children(tag)
        .child(d.error ? hint(div().text_color(t.blocked).child("config error")) : hint(statusMark(status, t, mine, busy))),
        { key, kind: "active" }, () => { closeOverlay(props().overlay); choose(d.id); },
        (cx) => { this.wsMenu = d.id; this.wsMenuKey = key; this.handle.focus(); cx.notify(); }));
    }
    if (drawn.length || hereScratch) items.push(line());
    const page = (p, cx) => { this.paged = p; this.reveal = false; cx.notify(); };
    const earlier = earlierLine(cut.w), more = moreLine(cut.w);
    if (earlier) {
      height += 24;
      items.push(h_flex().h(24).px(8).flex_none().items_center().text_size(12)
        .child(div().id("ws-earlier").cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8)).on_click((_e, cx) => page(pressEarlier(cut.w), cx)).child(earlier)));
    }
    for (const r of rows) {
      if (r.kind === "scratch") {
        // Open from the footer's Scratch (only then is it here): a click folds it again and lights that link;
        // a new scratch space is the footer's +. It doesn't drag.
        height += 22;
        items.push(drag(h_flex().id("ws-scratch-head").h(22).px(8).gap(6).rounded(7).items_center().flex_none().cursor_pointer()
          .tooltip(`Click to fold${r.def ? "; right-click for more" : ""}`)
          .child(svg("mods/workspace-chrome/chevron-down.svg").size(10).flex_none().text_color(t.dim))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_medium().text_color(t.muted).child(r.def?.name ?? "Scratch")),
          r, () => { this.sel = "ws-foot-scratch"; this.foldScratch(); }, (cx) => { if (r.def) { this.wsMenu = r.def.id; this.wsMenuKey = null; this.handle.focus(); cx.notify(); } }));
        continue;
      }
      if (r.kind === "scratch-space") {
        // An open scratch space: shown like the Spaces list's row; a click goes there.
        height += 26;
        const s = r.space;
        const c = (shared("space.colors") ?? {})[s.id] ?? "ansi6";
        const fill = c.startsWith("#") ? c : (MARK[c] ?? t[c] ?? t.accent);
        const status = urgent([s]);
        items.push(drag(h_flex().id(`ws-scratch-${s.id}`).h(26).pl(24).pr(8).gap(9).rounded(7).items_center().flex_none().cursor_pointer()
          .text_color(t.foreground).tooltip(tilde(placeOf(s, ps)))
          .child(h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10).font_bold().text_color("#ffffff").child([...s.name][0]?.toUpperCase() ?? "?"))
          .child(div().flex_1().min_w(0).truncate().child(s.name))
          .child(hint(statusMark(status, t, [s], busy))),
          r, () => { closeOverlay(props().overlay); if (shared("workspaces.screen")) setShared("workspaces.screen", null); run("space.select", { id: s.id }); }, () => {}));
        continue;
      }
      if (r.kind === "scratch-folder") {
        // A folder whose space was closed with files in it: it says whether it's kept or how long it
        // has before the Trash (the tooltip: on which day). A click opens it again.
        height += 26;
        const name = scratchLabel(r.folder);
        const st = (shared("workspaces.scratch.state") ?? {})[r.folder];
        const when = scratchWhen(st, Date.now(), trashName());
        // On hover, after the words, a small Keep (on its way to the Trash) or Don't keep (kept). Pressed,
        // it stays at 0.45 until the shared state says the folder changed (10 s at most).
        const pending = this.keeping?.[r.folder];
        if (pending && !keepPending(pending, Boolean(st?.kept), Date.now())) delete this.keeping[r.folder];
        const canKeep = Boolean(st?.kept) || isFinite(Number(st?.trashAt));
        // Nobody would do it (the switcher isn't running): on hover the away line takes the tail words' place,
        // with no button, so the name keeps its room (COMMON's "The switcher says it's there").
        const awayHere = canKeep && switcherAway() && this.overFolder === r.folder;
        const keepBtn = !awayHere && canKeep && (this.overFolder === r.folder || this.keeping?.[r.folder])
          ? h_flex().id(`ws-scratch-keep-${r.folder}`).h(22).px(9).flex_none().items_center().rounded(6).border_1().border_color(t.input).bg(t.background)
            .text_size(11.5).text_color(st?.kept ? t.muted : t.foreground).cursor_pointer().hover((x) => x.bg(t.hover))
            .when(Boolean(this.keeping?.[r.folder]), (el) => el.opacity(0.45))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => { if (!this.keeping?.[r.folder]) this.setKeep(r.folder, !st?.kept, cx); })
            .child(st?.kept ? "Don't keep" : "Keep")
          : null;
        items.push(drag(h_flex().id(`ws-scratch-f-${r.folder}`).h(26).pl(24).pr(keepBtn ? 3 : 8).gap(9).rounded(7).items_center().flex_none().cursor_pointer()
          .text_color(t.muted).tooltip(`${tilde(r.folder)}: ${when.tip}`)
          .on_hover((on, cx) => { if (on) this.overFolder = r.folder; else if (this.overFolder === r.folder) this.overFolder = null; cx.notify(); })
          .child(div().w(18).flex_none().flex().justify_center().child(icon("folder")))
          .child(div().flex_1().min_w(0).truncate().child(name ?? base(r.folder)))
          .child(awayHere ? div().flex_none().text_size(11.5).text_color(t.muted).child("Show the sidebar to do this") : hint(when.tail || "Open"))
          .when(Boolean(keepBtn), (el) => el.child(keepBtn)),
          r, () => { closeOverlay(props().overlay); run("space.new", { folder: r.folder, ...(name ? { name } : {}) }); },
          (cx) => { this.folderMenu = r.folder; this.handle.focus(); cx.notify(); }));
        continue;
      }
      if (r.kind === "scratch-none") {
        height += 26;
        items.push(div().h(26).pl(51).flex().items_center().flex_none().text_size(12).text_color(t.dim).child("No scratch spaces yet"));
        continue;
      }
      if (r.kind === "hidden") {
        // Hidden, open from the footer's Hidden <n> (only then is it here; the link has the count): a group header's fold row (no drag, no
        // right-click menu); a click folds it again and lights that link. Its rows can have spaces open and a
        // working agent; one that's shown or blocked or done is in Active instead.
        height += 22;
        items.push(drag(h_flex().id("ws-hidden-head").h(22).px(8).gap(6).rounded(7).items_center().flex_none().cursor_pointer()
          .tooltip("Click to fold. Hidden from this list until you unhide them (right-click one); the filter still finds them.")
          .child(svg("mods/workspace-chrome/chevron-down.svg").size(10).flex_none().text_color(t.dim))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_medium().text_color(t.muted).child("Hidden")),
          r, () => { this.sel = "ws-foot-hidden"; this.foldHidden(); }, () => {}));
        continue;
      }
      if (r.kind === "group") {
        height += 22;
        const members = new Set(r.shown.map((d) => d.id));
        const mine = sp.filter((s) => members.has(assigned[s.id]));
        const status = r.shut ? urgent(mine) : null;
        items.push(drag(h_flex().id(`ws-group-${r.name}`).h(22).px(8).gap(6).rounded(7).items_center().flex_none().cursor_pointer()
          .tooltip(`${r.shut ? `Click to open (${spacesCount(mine.length)})` : "Click to fold"}. Drag to move the group; right-click to rename or ungroup it.`)
          .child(svg(`mods/workspace-chrome/chevron-${r.shut ? "right" : "down"}.svg`).size(10).flex_none().text_color(t.dim))
          .child(div().flex_1().min_w(0).truncate().text_size(11.5).font_medium().text_color(t.muted).child(r.name))
          .child(hint(statusMark(status, t, mine, busy))),
          r, () => this.fold(r.name),
          (cx) => { this.renaming = r.name; this.renameIn.set_value(r.name); this.renameIn.set_selected_range({ start: 0, end: r.name.length }); this.renameIn.focus(); cx.notify(); }));
        continue;
      }
      const d = r.def;
      const mine = sp.filter((s) => assigned[s.id] === d.id);
      const status = urgent(mine);
      height += 26;
      // Under Hidden: indented as a group's rows, its group's name dim beside it, then its ring as anywhere else.
      const tag = r.under && r.group ? r.group : null;
      // No space open (and not the shown one, its file reads): quiet, its name muted and its mark faded as a
      // moved row's is, so the ones with spaces stand out (activefacts.js quietRow()). Folds don't change. While
      // it's being moved the whole row is at 0.5 already: the mark doesn't fade twice.
      const quiet = quietRow({ count: mine.length, error: d.error, shown: active?.id === d.id });
      items.push(drag(h_flex().id(`ws-def-${d.id}`).h(26).px(8).when(Boolean(r.group) || Boolean(r.under), (el) => el.pl(24)).gap(9).rounded(7).items_center().flex_none().cursor_pointer()
        .text_color(d.error ? t.dim : quiet ? t.muted : t.foreground)
        .tooltip(d.error ? `workspace.jsonc: ${d.error} · right-click for more` : workspaceTip(tilde(d.root), mine.length, status))
        .child(mark(d, defs, t, 18).when(quiet && !moving(r), (el) => el.opacity(0.5))).child(named(d))
        // A workspace.jsonc that doesn't read: "config error" in red where its ring is (the tooltip says why).
        .child(d.error ? hint(...(tag ? [tag] : []), div().text_color(t.blocked).child("config error"))
          : hint(...(tag ? [tag] : []), statusMark(status, t, mine, busy))),
        r, () => { closeOverlay(props().overlay); choose(d.id); },
        (cx) => { this.wsMenu = d.id; this.wsMenuKey = null; this.handle.focus(); cx.notify(); }));
    }
    if (more) {
      height += 24;
      items.push(h_flex().h(24).px(8).gap(4).flex_none().items_center().text_size(12).text_color(t.dim).child(`${more.count} ·`)
        .child(div().id("ws-more").cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8)).on_click((_e, cx) => page(pressMore(cut.w), cx)).child(more.action)));
    }

    return frame(items, footer(parts), filterBox);
  }

  // The switcher's rows for a typed query (menu()): All spaces, the workspaces (a folded group's too, its
  // name beside each), Scratch, its open spaces and kept folders, as filterfacts.js keeps them, drawn
  // as menu rows (the lit row, no drag). "No workspaces match …" when none does.
  filtered(t, { defs, active, assigned, sp, busy, ps, tree, row, hint, icon, named, grow }) {
    const scratch = this.scratchParts(tree);
    const found = filterRows(this.query, { tree, scratch: { def: scratch.def, open: scratch.open,
      kept: scratch.kept.map((f) => ({ folder: f, name: scratchLabel(f) ?? base(f) })) },
      hidden: splitHidden(tree, shared("workspaces.order")?.hidden).hidden,
      // Ranked busiest first (filterfacts.js): live agents, the shown and visited ones, the rest, the buried hidden.
      status: (id) => urgent(sp.filter((s) => assigned[s.id] === id)), active: active?.id ?? null, recent: shared("workspaces.order")?.recent });
    // The first match is lit, unless it's the workspace you're in and another one matched (filterfacts.js litKey()).
    if (this.sel === FIRST_ROW && found.length) this.sel = litKey(found, active?.id ?? null);
    const items = [];
    // At most SWITCHER_CEILING matches (switchlistfacts.js), the lit one always; then "N more · narrow the search".
    const [cut] = switcherDraw(found, { searching: true, pin: this.sel });
    for (const r of cut.rows) {
      if (r.kind === "all") { items.push(row("ws-all", mark(null, defs, t, 18), "All spaces", div(), () => choose(null))); continue; }
      if (r.kind === "scratch-space") {
        const s = r.space;
        const c = (shared("space.colors") ?? {})[s.id] ?? "ansi6";
        const fill = c.startsWith("#") ? c : (MARK[c] ?? t[c] ?? t.accent);
        items.push(row(r.key, h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10).font_bold().text_color("#ffffff").child([...s.name][0]?.toUpperCase() ?? "?"),
          s.name, hint(scratch.def?.name ?? "Scratch", statusMark(urgent([s]), t, [s], busy)),
          () => { if (shared("workspaces.screen")) setShared("workspaces.screen", null); run("space.select", { id: s.id }); }, { tip: tilde(placeOf(s, ps)) }));
        continue;
      }
      if (r.kind === "scratch-folder") {
        const when = scratchWhen((shared("workspaces.scratch.state") ?? {})[r.folder], Date.now(), trashName());
        const name = scratchLabel(r.folder);
        items.push(row(r.key, div().w(18).flex_none().flex().justify_center().child(icon("folder")), div().text_color(t.muted).child(r.name), hint(when.tail || "Open"),
          () => run("space.new", { folder: r.folder, ...(name ? { name } : {}) }),
          { tip: `${tilde(r.folder)}: ${when.tip}`, menu: (cx) => { this.folderMenu = r.folder; this.handle.focus(); cx.notify(); } }));
        continue;
      }
      // A workspace, or Scratch itself.
      const d = r.def;
      const mine = sp.filter((s) => assigned[s.id] === d.id);
      const status = urgent(mine);
      // A hidden one is found too (Hidden folded or not), "Hidden" dim beside it; choosing it doesn't unhide it.
      const tags = [[r.group, r.hidden && "Hidden"].filter(Boolean).join(" · ")].filter(Boolean);
      items.push(row(r.key, mark(d, defs, t, 18), named(d),
        d.error ? hint(...tags, div().text_color(t.blocked).child("config error"))
          : hint(...tags, statusMark(status, t, mine, busy)),
        () => choose(d.id),
        { dim: Boolean(d.error), tip: d.error ? `workspace.jsonc: ${d.error} · right-click for more` : workspaceTip(tilde(d.root), mine.length, status),
          menu: (cx) => { this.wsMenu = d.id; this.wsMenuKey = null; this.handle.focus(); cx.notify(); } }));
    }
    const more = moreLine(cut.w, true);
    if (more) {
      grow(24);
      items.push(h_flex().h(24).px(8).gap(4).flex_none().items_center().text_size(12).text_color(t.dim).child(`${more.count} ·`).child(div().child(more.note)));
    }
    if (!found.length) grow(26);
    if (!found.length) items.push(div().h(26).px(8).flex().items_center().flex_none().text_size(12).text_color(t.dim)
      .child(div().min_w(0).truncate().child(`No workspaces match “${this.query.trim()}”`)));
    return items;
  }

  // A key in the filter box changed what it holds (text: what it holds now; cleared: Esc emptied it).
  // The first match is lit; emptied, the row lit as the switcher opened is again.
  filterTyped(text, cx, cleared = false) {
    this.cycling = false; // typing ends Ctrl+Tab's cycle
    if (cleared) this.filterIn.set_value("");
    const was = queryOf(this.query);
    this.query = cleared ? "" : text;
    const now = queryOf(this.query);
    if (now !== was) { this.sel = now ? FIRST_ROW : this.homeSel; this.reveal = true; }
    this.filterIn.focus();
    cx.notify();
  }

  // Enter in the filter box (its submit) or on the menu: the lit row runs when Enter is let go (keyUp()).
  enterPressed(cx) {
    if (this.grouping || this.renaming || !(this.keyRows ?? []).some((x) => x.id === this.sel)) return;
    const on = this.sel, at = Date.now();
    this.enterOn = on; this.enterAt = at;
    cx?.timer?.after(600, (cx) => { if (this.enterOn === on && this.enterAt === at) this.keyUp({ key: "enter" }, cx); });
  }

  // Scratch's parts for the switcher: its def (null when it's gone), its open spaces (Herdr's order) and
  // the folders kept with files but no space.
  scratchParts(tree) {
    const scratch = tree.find((it) => it.pinned)?.ws ?? null;
    const assigned = shared("workspaces.assigned") ?? {}, ps = panes();
    const open = scratch && !scratch.error ? statusSpaces().filter((s) => assigned[s.id] === scratch.id) : [];
    const folders = scratch && !scratch.error ? (shared("workspaces.scratch.folders") ?? scratch.children.map((c) => `${scratch.root}/${c}`)) : [];
    const kept = folders.filter((f) => !open.some((s) => !s.machine && inFolder(scratch, placeOf(s, ps), f)));
    return { def: scratch, open, kept };
  }

  // The workspace menu (the gear's popup): the shown workspace's files, the shown space's Move to…, its
  // settings and actions, then its folders last (a workspace can have many). In All spaces: Move to… and
  // the workspaces folder. Its submenus (Move to, the group) are menu()'s, with ‹ Back and Esc.
  // A workspace that goes away while it's open (deleted, its folder gone): the menu is All spaces' from
  // the next draw, and a group submenu for it closes (menu()'s checks).
  gearItems(t, { defs, active, shown, sp, ps, row, line, head, hint, icon, editRow, fileRowsOf, askFor, trashIcon, hideRow }) {
    const items = [];
    if (active) items.push(...fileRowsOf(active, "ws"));
    // The workspace's views (Board, Notes, Worktrees, History) open from their tabs in the tab bar.
    if (shown && defs.length) {
      if (items.length) items.push(line());
      items.push(row("ws-move", icon("layers"), `Move “${shown.name}” to…`, hint("›"),
        (cx) => { this.moving = true; cx.notify(); }, { keep: true }));
    }
    if (items.length) items.push(line());
    const target = active?.dir ?? dir();
    // A named workspace: Workspace settings… (its dialog has the file and the folder too). Scratch and All spaces: the folder.
    items.push(active && !active.scratch
      ? row("ws-settings", icon("settings"), "Workspace settings\u2026", div(), () => askWsSettings(active.id), { tip: settingsTip(active) })
      : editRow("ws-edit", active ? `Edit ${active.name}'s settings` : "Open the workspaces folder", target, active ? folderTip(target) : tilde(target)));
    if (!active) return items;
    // Specs on in Settings > Experimental and off here (no "decisions" block): the way to turn it on, the
    // Specs view's own screen for that, shown full size (the sidebar copy shows it; while it isn't
    // running the row says so, dim). Not Scratch's, nor a workspace whose file doesn't parse.
    if (shared("workspaces.settings")?.experimental?.specs === true && active.specs !== true && !active.scratch && !active.error
      && find(layout(), "screens-body")?.children?.some((c) => c.id === "screen-specs")) {
      const label = `Turn Specs on for ${active.name}…`, tip = `Specs is off for ${active.name}: decisions and specs for its agents`;
      items.push(switcherAway()
        ? row("ws-specs-on", svg("mods/ws-specs/specs.svg").size(14).flex_none().text_color(t.muted), label, hint("Show the sidebar to do this"), () => {}, { dim: true, keep: true, tip })
        : row("ws-specs-on", svg("mods/ws-specs/specs.svg").size(14).flex_none().text_color(t.muted), label, div(),
          () => setShared("workspaces.screen", { ws: active.id, screen: "specs", at: Date.now() }), { tip }));
    }
    const ask = (dialog, height) => askFor(dialog, height, active.id);
    items.push(row("ws-rename", icon("square-pen"), `Rename ${active.name}…`, div(), () => ask("rename", 236)));
    if (!active.scratch && !active.error) {
      const now = groupOf(active);
      items.push(row("ws-group", icon("layers"), now ? `Change ${active.name}'s group…` : `Put ${active.name} in a group…`, hint(now ?? "", "›"),
        (cx) => { this.grouping = active.id; this.newGroupIn.set_value(""); this.newGroupIn.focus(); cx.notify(); },
        { keep: true, tip: "Workspaces in the same group sit together in the switcher, under a header that folds" }));
    }
    if (!active.scratch) items.push(hideRow("ws-hide", active));
    items.push(line(), row("ws-delete", trashIcon(), `Delete ${active.name}…`, div(),
      () => ask("delete", deleteHeight(active)), { danger: true }));

    // Scratch's folders are in its group in the switcher.
    if (!active.error && !active.scratch) {
      const kids = this.rootKids?.id === active.id ? this.rootKids.list : active.children;
      const folders = active.folders.length ? active.folders : kids.map((c) => `${active.root}/${c}`);
      if (folders.length) items.push(line(), head(`${active.name} folders`));
      for (const f of folders) {
        const there = sp.find((s) => !s.machine && inFolder(active, placeOf(s, ps), f));
        items.push(row(`ws-folder-${f}`, icon("folder"), base(f), hint(there ? "Go" : "Open"),
          () => run(there ? "space.select" : "space.new", there ? { id: there.id } : { folder: f }), { tip: tilde(f) }));
      }
    }
    return items;
  }

  // The menu's workspace rows, top to bottom: { key, kind, top: its item's index in the
  // tree, … }. "ws" (def, group: the one it's in) and "group" (name, item, shut), then
  // Scratch's: "scratch" (its header: def, null when it's gone; shut; open), its open
  // spaces ("scratch-space", in Herdr's order), the folders kept with files but no space
  // ("scratch-folder", newest first) or "scratch-none".
  // Hidden and Scratch are links in the switcher's footer: their header and rows are here, at the end, only
  // while open (folded, the default, nothing of them is: no header, and the footer's + is the way to a new scratch
  // space).
  // A hidden workspace (hiddenwsfacts.js) is never in its place: one that's the active one or has an agent
  // blocked or done is in Active (activeRows()), the others go under one "hidden" header (n of them) after the last
  // workspace, before Scratch: rows "ws" with `under`. A group left with none loses its header
  // (`shown`: the members it still has, whose status its folded header shows). A workspace in Active (onTop: their
  // ids) isn't in its place either: it's back there once it leaves Active; a group with all its members there loses
  // its header the same way.
  // statusOf(id): the workspace's most urgent status (menu()). Returns { rows, buried: how many are hidden
  // under Hidden, open or folded (the footer's Hidden <n>), scratch: Scratch's header row, open or folded }.
  // here: the scratch space drawn first, in Active, while you're in Scratch (menu()): not repeated under Scratch.
  rowsOf(tree, active, statusOf, onTop = new Set(), here = null) {
    const saved = shared("workspaces.order") ?? {};
    const folded = new Set(saved.folded ?? []);
    const { buried, hidden } = splitHidden(tree, saved.hidden, (d) => surfaces(d.id, active?.id ?? null, statusOf(d.id)));
    const rows = [];
    tree.forEach((it, top) => {
      if (it.pinned) return;
      if (!it.group) { if (!hidden.has(it.ws.id) && !onTop.has(it.ws.id)) rows.push({ key: `w:${it.ws.id}`, kind: "ws", def: it.ws, top }); return; }
      const shown = it.members.filter((d) => !hidden.has(d.id) && !onTop.has(d.id));
      if (!shown.length) return;
      const shut = folded.has(it.group);
      rows.push({ key: `g:${it.group}`, kind: "group", name: it.group, item: it, shown, top, shut });
      for (const d of shown) if (!shut || d.id === active?.id) rows.push({ key: `w:${d.id}`, kind: "ws", def: d, group: it.group, top });
    });
    if (buried.length && !hiddenShut(saved)) {
      rows.push({ key: "h:", kind: "hidden", n: buried.length, top: tree.length, shut: false });
      for (const b of buried) rows.push({ key: `w:${b.def.id}`, kind: "ws", def: b.def, group: b.group, top: tree.length, under: true });
    }
    const top = tree.length, shut = saved.scratchFolded !== false;
    const { def: scratch, open, kept } = this.scratchParts(tree);
    const head = { key: "s:", kind: "scratch", def: scratch, top, shut, open };
    if (!shut) {
      rows.push(head);
      for (const s of open) if (s.id !== here) rows.push({ key: scratchKey(s.id), kind: "scratch-space", space: s, top });
      for (const f of kept) rows.push({ key: `f:${f}`, kind: "scratch-folder", folder: f, top });
      if (!open.length && !kept.length) rows.push({ key: "s:none", kind: "scratch-none", top });
    }
    return { rows, buried: buried.length, scratch: head };
  }

  // Half a second since this dialog opened: a press before that was meant for what opened it.
  fresh() { const d = Date.now() - (this.openedAt ?? 0); return !(d >= 0 && d < 500); }

  // Whether the menu shows a submenu (Esc and ‹ Back go up a level).
  inSubmenu() { return Boolean(this.moving || this.grouping || this.renaming || this.wsMenu || this.folderMenu); }

  // ‹ Back, or Esc in a submenu: a workspace's group opened from its own menu goes back to that menu;
  // anything else to the main menu.
  goBack(cx) {
    // The row that opened the submenu is lit again.
    const def = this.wsMenu ? (shared("workspaces.defs") ?? []).find((d) => d.id === this.wsMenu) : null;
    this.sel = this.grouping && this.wsMenu ? "ws-m-group" : this.moving ? "ws-move" : this.grouping ? "ws-group"
      : this.renaming ? `g:${this.renaming}` : this.wsMenu ? (this.wsMenuKey ?? (def?.scratch ? "s:" : `w:${this.wsMenu}`)) : this.folderMenu ? `f:${this.folderMenu}` : this.sel;
    this.reveal = true;
    if (this.grouping && this.wsMenu) this.grouping = null;
    else { this.moving = false; this.grouping = null; this.renaming = null; this.wsMenu = null; this.wsMenuKey = null; this.folderMenu = null; }
    // Back on the switcher's list: its filter box has the keyboard again (what it held is still there).
    if (this.filterIn && !this.inSubmenu()) this.filterIn.focus(); else this.handle.focus();
    cx.notify();
  }

  // A scratch folder kept or let go from its row (the sidebar copy writes or takes out .keep).
  // Asked through shared state, not a mod command: Herdr refuses one while the sidebar is hidden, even
  // with the sidebar copy still running. Its look stays pressed at least 500 ms, so the second click
  // of a double-click can't land on the opposite button.
  setKeep(folder, keep, cx) {
    const at = Date.now();
    this.keeping = { ...(this.keeping ?? {}), [folder]: { keep, at } };
    const name = base(folder);
    const asks = Object.fromEntries(Object.entries(shared("workspaces.scratch.keep") ?? {}).filter(([, v]) => at - Number(v?.at) < 60000));
    setShared("workspaces.scratch.keep", { ...asks, [name]: { keep, at } });
    cx?.timer?.after(600, (cx) => cx.notify());
    cx?.notify();
  }

  // Scratch or Hidden in the switcher's footer: its section opened at the end of the list, its header lit and
  // brought into view once it's drawn (frame()'s reveal waits 1.5 s for it), or folded again (the link lit).
  // which: "scratch" or "hidden".
  openSection(which, cx) {
    const saved = shared("workspaces.order") ?? {};
    const shut = which === "hidden" ? hiddenShut(saved) : saved.scratchFolded !== false;
    if (which === "hidden") this.foldHidden(); else this.foldScratch();
    if (shut) { this.sel = which === "hidden" ? "h:" : "s:"; this.reveal = true; this.revealUntil = Date.now() + 1500; }
    else this.sel = which === "hidden" ? "ws-foot-hidden" : "ws-foot-scratch";
    cx?.notify();
  }

  // Hidden's header (or the footer's Hidden) clicked: folded, or open again.
  foldHidden() {
    setShared("workspaces.arrange", { hiddenFolded: !hiddenShut(shared("workspaces.order")), from: shared("workspaces.order"), at: Date.now() });
  }

  // Hide or Unhide (a workspace's right-click, the gear): its id put in or taken out of "hidden" (.order.json),
  // nothing else. Never Scratch.
  setHidden(id, on) {
    const def = (shared("workspaces.defs") ?? []).find((d) => d.id === id);
    if (!def || def.scratch) return;
    setShared("workspaces.arrange", { hidden: withHidden(shared("workspaces.order")?.hidden, id, on), from: shared("workspaces.order"), at: Date.now() });
  }

  // Scratch in the switcher's footer, or its header: its group folded (the default), or open again.
  foldScratch() {
    setShared("workspaces.arrange", { scratchFolded: shared("workspaces.order")?.scratchFolded === false, from: shared("workspaces.order"), at: Date.now() });
  }

  // Where the row being dragged would land: the row and edge to mark, and the move for
  // arrange.js. On a workspace: above it in its upper half, below in its lower; on a
  // header, a workspace goes above the group in its top third, else into it; a group
  // goes above or below a whole item. The end of the list, with no group, is the line under the list (END_DROP),
  // and the open Scratch's header (it comes before the end).
  dropAt(rows) {
    const from = rows.find((r) => r.key === this.dragFrom), over = rows.find((r) => r.key === this.dragOver);
    if (!from || from.kind.startsWith("scratch")) return null;
    // Hidden and the rows under it aren't in the order you see: nothing drags from or onto them.
    if (from.kind === "hidden" || from.under) return null;
    const src = from.kind === "group" ? { kind: "group", name: from.name } : { kind: "ws", id: from.def.id };
    if (this.dragOver === END_DROP) return { key: END_DROP, edge: "bottom", src, to: { kind: "end" } };
    if (!over || from === over || over.kind === "hidden" || over.under) return null;
    const upper = (this.dragY ?? 0.5) < 0.5;
    if (over.kind.startsWith("scratch")) return { key: "s:", edge: "top", src, to: { kind: "end" } };
    if (from.kind === "ws") {
      if (over.kind === "group") {
        if ((this.dragY ?? 0.5) >= 0.34) return { key: over.key, edge: "into", src, to: { kind: "group", name: over.name } };
        return { key: over.key, edge: "top", src, to: { kind: "before", name: over.name } };
      }
      return { key: over.key, edge: upper ? "top" : "bottom", src, to: { kind: "ws", id: over.def.id }, after: !upper };
    }
    if (over.top === from.top) return null;
    const span = rows.filter((r) => r.top === over.top);
    const first = span[0] === over, last = span[span.length - 1] === over;
    const down = rows.indexOf(from) < rows.indexOf(over);
    const after = first && last ? !upper : first ? (upper ? false : down) : last ? (upper ? down : true) : down;
    const to = over.kind === "group" ? { kind: "group", name: over.name } : over.group ? { kind: "group", name: over.group } : { kind: "ws", id: over.def.id };
    return { key: (after ? span[span.length - 1] : span[0]).key, edge: after ? "bottom" : "top", src, to, after };
  }

  // A drop: the new order (and the workspace's new group) to the sidebar copy, with what was dropped where, so
  // the save can put it there in an order someone else changed meanwhile.
  dropped(rows, drop) {
    const tree = arrange(shared("workspaces.defs") ?? [], shared("workspaces.order") ?? {});
    const r = moveRow(tree, drop.src, drop.to, drop.after);
    if (!r) return;
    setShared("workspaces.arrange", { order: r.order, ...(r.group !== undefined ? { groups: { [drop.src.id]: r.group } } : {}), moved: movedBy(drop.src, drop.to, drop.after), from: shared("workspaces.order"), at: Date.now() });
  }

  // A group's header clicked: folded, or open again.
  fold(name) {
    const folded = new Set(shared("workspaces.order")?.folded ?? []);
    if (folded.has(name)) folded.delete(name); else folded.add(name);
    setShared("workspaces.arrange", { folded: [...folded], from: shared("workspaces.order"), at: Date.now() });
  }

  // A workspace's group set from its submenu (null: none). Its place in the list stays.
  setGroup(id, group) {
    const defs = (shared("workspaces.defs") ?? []).map((d) => (d.id === id ? { ...d, group } : d));
    const saved = shared("workspaces.order") ?? {};
    const order = arrange(defs, saved).filter((it) => !it.pinned)
      .flatMap((it) => (it.group ? [{ group: it.group }, ...it.members.map((d) => d.id)] : [it.ws.id]));
    setShared("workspaces.arrange", { order, groups: { [id]: group }, from: shared("workspaces.order"), at: Date.now() });
  }

  // Enter in a submenu's box: the new group for the workspace, or the group's new name.
  groupTyped(text, cx) {
    const defs = shared("workspaces.defs") ?? [];
    const names = [...new Set(defs.map(groupOf).filter(Boolean))];
    if (this.grouping) {
      const name = groupName(text, names);
      if (!name) return;
      closeOverlay(props().overlay);
      this.setGroup(this.grouping, name);
    } else if (this.renaming) {
      const from = this.renaming, to = groupName(text, names.filter((n) => n !== from));
      closeOverlay(props().overlay);
      if (!to || to === from) return;
      const saved = renamed(shared("workspaces.order") ?? {}, from, to);
      const groups = Object.fromEntries(defs.filter((d) => groupOf(d) === from).map((d) => [d.id, to]));
      setShared("workspaces.arrange", { ...saved, groups, from: shared("workspaces.order"), at: Date.now() });
    }
  }

  // Ungroup: its workspaces lose the group and stay where they are.
  ungroup(g) {
    const saved = shared("workspaces.order") ?? {};
    setShared("workspaces.arrange", {
      order: (saved.order ?? []).filter((e) => typeof e === "string" || e.group !== g.group),
      folded: (saved.folded ?? []).filter((n) => n !== g.group),
      groups: Object.fromEntries(g.members.map((d) => [d.id, null])),
      from: shared("workspaces.order"), at: Date.now(),
    });
  }

  // The menu's keys: up and down move the lit row, Enter runs it when let go. A digit is no shortcut:
  // in the switcher it's typed into the filter box like any letter. In a group's box the box keeps Enter
  // and the arrows; in the filter box they walk the list. (Herdr's Esc comes as overlay.close, never as a
  // key here: menu() claims it in a submenu and while the filter holds something.)
  key(e, cx) {
    if (e.modifiers?.control || e.modifiers?.platform || e.modifiers?.alt) return;
    this.cycling = false; // a key of its own (an arrow, a letter, Enter): Ctrl's release no longer goes anywhere
    const boxed = Boolean(this.grouping || this.renaming);
    if ((e.key === "down" || e.key === "up") && !boxed) {
      const rows = this.keyRows ?? [];
      if (!rows.length) return;
      const at = rows.findIndex((r) => r.id === this.sel), dir = e.key === "down" ? 1 : -1;
      this.sel = rows[at < 0 ? (dir > 0 ? 0 : rows.length - 1) : (at + dir + rows.length) % rows.length].id;
      this.reveal = true;
      cx.stop_propagation(); cx.notify();
      return;
    }
    if (e.key === "enter" && !boxed) {
      // Pressed here (not held, not a repeat): the row runs when Enter is let go (keyUp()), so a dialog or the
      // folder picker it opens never gets this key's repeats.
      if (!e.is_held && (this.keyRows ?? []).some((x) => x.id === this.sel)) { this.enterPressed(cx); cx.stop_propagation(); }
    }
  }

  // Ctrl let go while cycling (Ctrl+Tab): the lit row runs, as a click on it would (an Active row shows its
  // workspace and closes the menu; yours just closes it). Once only.
  endCycle(cx) {
    if (!this.cycling) return;
    this.cycling = false;
    const r = (this.keyRows ?? []).find((x) => x.id === this.sel);
    if (r) { cx?.stop_propagation?.(); r.act(cx); }
  }

  // Enter let go on the row it was pressed on: that row runs.
  keyUp(e, cx) {
    if (e.key !== "enter" || !this.enterOn) return;
    const on = this.enterOn;
    this.enterOn = null; this.enterAt = null;
    if (on !== this.sel || this.grouping || this.renaming) return;
    const r = (this.keyRows ?? []).find((x) => x.id === on);
    if (r) { cx?.stop_propagation?.(); r.act(cx); }
  }

  // A row under a pointer that moves becomes the keys' row. pointerLast starts at the press that
  // opened the menu (props.pointer) and follows every move; a move at the same place as the last
  // one is no move (a resting pointer, or one re-sent with no movement), so it never takes the row.
  pointerRow(i, e, cx) {
    const here = pointKey(e?.position);
    if (here === undefined || here === this.pointerLast) return;
    // In a group's name box the box has Enter and the arrows: no row lights there.
    if (this.grouping || this.renaming) { this.pointerLast = here; return; }
    const first = this.pointerLast === undefined;
    this.pointerLast = here;
    if (first) return; // no press known: the first move is only where it rests
    if (this.sel !== i) { this.sel = i; cx.notify(); }
  }
}
