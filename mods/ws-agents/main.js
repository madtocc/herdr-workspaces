// Agents in grouped or priority views; parents take their most urgent sub-agent's place.
// A viewed done agent stays in Done until left.
//
// ws-agents: Herdr's `agents` (0.1.14) showing only the agents in the workspace
// chosen in `ws-switcher` (an agent is in its space's workspace, shared
// "workspaces.assigned"). agent.next / agent.prev follow the same list. The
// changes are inWorkspace(), the filter in render(), the empty text,
// open(): a click on a sub-agent keeps it as a tab instead of peeking at it, and
// a click on an agent goes back to the tabs from one of the workspace's screens (showTabs()).
// A + at the header's right end opens ws-new-menu with only the agents and presets
// (props.agentsOnly). Where Projects shows it starts them in the workspace's root (props.folder), also with
// no space open; in Scratch and All spaces in the shown space, and it's hidden while there's none.
// Also: a second line on an agent's row with its model, how full its context is and
// how often it was compacted, the rest on hover (readStats(), statLine(): stats.js
// reads them from the agent's own records). The plans' usage is in the status bar
// (ws-status). While Agent numbers is off in Settings > Features (settingsfacts.js, shared
// "workspaces.settings": numbersOn()) a row has its name and status only, at its one-line
// height, and nothing reads the records on a timer; the right-click menu still needs its
// conversation (Fork, Copy conversation id, Wipe), so a right-click reads that one agent's
// records first (menuAt()). Turned on again, the numbers come at the next read.
// A sub-agent's row in the tree gets the same second line (subRow(); statAgents() adds the
// live sub-agents without a pane, which agents() leaves out), and its tree lines run the
// whole row so they join at either height (treeLine()). A sub-agent with its own sub-agents
// folds them like a top row (its chevron or its icon: fold(), toggleFold(), tree()'s `up`),
// each line runs down from the middle of the icon above it, and a stat line too narrow for
// the meter drops it, so the model shows and the % says how full (measured(), statWidth()).
// Also: History's own right-click Wipe hands an Antigravity conversation that's open in no
// terminal to the Wipe dialog here (props wipe with no address: nothing to close first).
// Also: a right-click on an agent's row (a sub-agent's too, and on the rail) opens its
// menu: Peek, Send a message, Interrupt, Compact, Fork conversation, Hand off, Rename, Pin, Copy
// terminal id, Copy conversation id, Close session, Wipe conversation (menufacts.js says which a
// row gets), with the Send a message, Hand off and Wipe dialogs (agentMenu(), act(),
// sendDialog(), handoffDialog(), wipeDialog()). Antigravity's Wipe is experimental, offered while "antigravity-wipe" is
// on in ~/.herdr/settings.jsonc (settingsfacts.js, read by readSettings() into shared
// "workspaces.settings"), and only for a row whose conversation note is provably its running
// process's (stats.js: fresh); agywipe.js checks it before the agent is closed, then
// wipes the conversation's tree (out of Antigravity's lists, checked, then its files to
// the Trash), and agyPending() finishes a wipe left for when no Antigravity runs.
// Also (Hide agent tabs, 2026-12-01): while the tab bar leaves out the shown tab (an agent's, tabfacts.js)
// and no agent has the keyboard (a shell beside it has), that tab's agents' rows light (render(): this.lit),
// and a sub-agent's row in the tree lights while its pane has the keyboard; folded away, the row
// or heading it's under lights instead. The agents past a long list's cut go to shared "workspaces.agents.undrawn" (a 250 ms timer, when it changes),
// so the bar keeps their tabs.
// Also (UX fixes, 2026-11-26): Close session and Wipe on an agent with live helpers ask
// first and say how many end with it (menuFacts() helpers, menufacts.js helpersLine());
// Send a message, Hand off and Wipe open modal (a click beside them doesn't close them),
// and Esc on Send a message or Hand off with something typed or picked asks once
// (escClose()); while Wipe says "Wiping…", Esc and Cancel do nothing; Send a message takes
// several lines (⌘Enter sends); Hand off's part above Task scrolls once Task would go under 140 px; a Pre-fill
// that didn't paste puts the task on the clipboard and says so (prefillFailed()); hover
// shows a cut name (rows, helper rows, the rail); and from Herdr 0.1.17's agents, a kept
// sub-agent shows its own status, done included, without a helper's done pulling its
// parent out of Working (kidStatus(), kidRank).
// Also: a hovered row, a helper's too, shows a ⋯ after its pin (more()), which
// opens the same menu as a right-click, under the button (moreAt()).
// Also (small round, 2026-11-27): from Herdr's agents, clean() (0.1.17: a title keeps a leading
// bracket, quote or emoji), title()'s path test on the raw title (0.1.15), the guarded saved
// values (0.1.16) and the rail's mark on the agent you're on (0.1.17); the Sort popup takes
// ↑ ↓ Enter; one highlight in both popups follows the keys and the pointer; a quick menu item
// says what it's doing while it runs (BUSY_WORDS); a right-click's menu that waits for a read
// opens where the press was (pressAt()); the ⋯, Sort and + drop their tooltip once clicked
// (quietTip()); Hand off's Agent row says why it has none (menufacts.js agentsCheckLine()).
// Also (drag and drop, 2026-11-27): in the expanded list a row (an agent's or a helper's) pressed and
// moved 6 px is dragged onto a pane or the tab bar (pressRow(), dragMove(), dragUp(); shared
// "workspaces.drag", ws-tabs' drag overlay drops it: dragfacts.js); its pin, ⋯ and folds stop the press,
// its click is skipped for that press, and it dims while dragged.
// Also (options round, 2026-11-27): folds are kept across restarts (listfacts.js keptFolds(),
// pruneFolds()); a folded tree whose helper waits shows the "!" after its count (fold()); with
// no Node a dim line under the header says what needs it (noNode); Wipe for Claude and Pi shows
// the conversation's name, model and context in a box (statfacts.js wipeLine()); an Antigravity
// wipe's toasts end with the command that puts it back (listfacts.js restoreCommand()); Sort, +,
// the pin and the fold arrow sit in 22 px boxes.
// Also (after the options round): the Wipe dialog's Antigravity lookup and Hand off's agents check are
// started from the dialog's own timer, not in init (a dialog opened by a menu that closes as it opens
// it ran its init inside the menu's call, and Herdr dropped the work's answer once the menu had gone),
// and asked again by a press once they've run 5 s with no answer (listfacts.js lookStuck(); agyLookUp(),
// hoLookUp(), hoLookAgain()).
// Also (Put it back, for 0.34.0): an Antigravity wipe's toasts are titled "Wiped “<title>”" (", to finish later"),
// "Couldn't wipe “<title>”", and carry `undo` (listfacts.js wipeUndo()) with a 10-minute timeout; ws-toast and the
// bell draw it as Put it back, which runs ws-agents.restore/<backup folder name>: restore() runs agywipe.js
// restore and keeps the outcome in shared workspaces.agents.restores (restoreOutcome()); the list copies publish
// workspaces.agents.alive every 5 s so the button knows the command can run.
// Esc, and Cmd/Ctrl+W, reach these dialogs as Herdr's actions (overlay.close, tab.close,
// pane.close), never as keys: dialogFrame() and handoffDialog() claim them on the root.
// Also (second opinion, 2026-12-02): Hand off's chips at its top pick New tab (as it was) or Second
// opinion (report back): the picked agent or preset starts as a read-only helper under this agent
// (hc run --parent <its address>, nested under its row), reviews its recent work and sends its opinion
// back with hc send (menufacts.js secondOpinionLaunch(); doSecondOpinion()). Pre-fill only goes away there.
// Also (provider override, 2026-12-02): with a preset picked, in either mode, a Provider row runs it on
// another installed agent (this.hoProvider: that agent choice's id; null is Default, the preset's own
// command). Model and Effort follow that agent; the preset's instructions go along (menufacts.js
// providerChoices(), presetWords()).
// Also (accounts, 2026-11-27): Switch account ▸ on the menu of a Claude, Codex or Antigravity row
// whose agent has more than one account (herdr-ws-account list --cached and the launcher's
// ~/.herdr/accounts/on notes, read by accounts.js every 30 s while an accounts file exists:
// lookAccounts()). Its submenu (accountMenu()) lists the accounts, the current one checked, and
// Manage accounts…, which opens Settings > Accounts. A pick starts the agent again on that account
// in a new tab where it was, continuing its conversation (acctfacts.js switchArgv()), and closes the
// old one; one that works or waits asks first, as Close does. The list copy does it (doSwitch(),
// through ws-agents.switch/<id>, as restore), so the menu closing can't cut it off halfway. A row on
// an account that isn't its agent's default says which in a small dim word (accountMark()).
//
// Also (Antigravity titles, 2026-12-02): an Antigravity row whose tab nobody named shows its
// conversation's title, as Claude's and Codex's live titles show, since Antigravity sets no terminal
// title (stats.js reads it: Antigravity's own title, else the first thing asked). title() takes it
// (tabfacts.js withConversation(): a name the person gave the tab wins, then a live title that says
// something); the row's tooltip has it whole. The titles are published for the tab bar (shared
// "workspaces.agents.titles", written only when they change: publishTitles()). With Agent numbers
// off, stats.js still reads the Antigravity agents alone, for their titles (pollAgents()).
//
// Also (pane headers, 2026-12-04): each agent's numbers are published for ws-pane, which draws them
// in the agent's pane header (shared "workspaces.agents.stats": { address: { app, name, effort, used,
// size, pct, compactions, detail } }, `detail` the rows' tooltip, statDetail()), written only when they
// change and emptied while Agent numbers is off: publishStats(), after a read and on the 5 s tick.
//
// Also (branch on rows, 2026-12-09): when the shown workspace's agents on one repo (one git common dir,
// so a worktree counts with its main checkout; any space, helpers too) sit on different branches, each
// of their rows starts its second line with its branch ("ios-testflight · Opus 5.5 ▬ 42%"), with Agent
// numbers on or off (off: a second line with the branch alone). Each agent folder's repo and branch are
// read with git (readGit(), queued from render by queueGit()); branchfacts.js says which rows show it.
// A repo with two of those agents or more has its git folder watched (watchPath(), watchFolder as
// ws-spaces does; on Linux also each linked worktree's own git folder), so a `git switch` shows at once
// with no timer, and only a changed HEAD reads the folders again (headMoved()); a repo none is on any
// more stops being watched (syncWatches()). A folder git said is no repo isn't asked again on a clock:
// only when its agent's folder or pane branch changes, or it stops working (recheckFolders()). A narrow
// row's second line drops the branch before the meter (lineFit(), fit()); hovering the branch shows it
// whole and the agent's folder.
//
// Also (long lists, 2026-12-21): the list draws at most AGENTS_CEILING rows, helpers included, shared between its
// groups by the rule the board uses (agentlistfacts.js, longlistfacts.js copied from ws-board): the agent shown always;
// past a group's drawn rows "N more · Show 20 more", and "Show 20 earlier" once its window slides. The narrow rail
// (collapsed) is one list under the same ceiling, its lines "+180" and "↑20" with the words on hover. An agent past the
// drawn rows counts as undrawn (this.undrawn), so its tab stays in the bar. Hand off's model box draws at most
// MODELS_CEILING rows (modellistfacts.js), the highlighted one always, then "N more · narrow the search".
//
// Also (helpers by priority, 2026-12-11): sorted by Priority, the helpers under a parent come blocked,
// done, working, idle, newest change first within each, at every depth (tree()'s `order`, kidfacts.js
// kidOrder()); track() stamps helpers without a pane too, so their changes have a time.
//
// Also (newest first, 2026-12-22): grouped (by space or project), the agents of each group, the pinned ones and the
// helpers under each parent come newest first (listfacts.js newestFirst(), by when their terminal was started),
// where Herdr lists them by their tab's place and a new tab opens beside the one shown. The groups keep their
// order, and the rail's numbers and agent.next/agent.prev follow the rows as drawn.
//
// Also (pane names, 2026-12-17): an agent whose pane someone named (pane.rename) shows that name on its
// row, before a tab's name or a live title, as the pane's header does (menufacts.js paneOwnName()). In a
// tab with other panes, or whose pane has a name, the menu's Rename pane… names that pane (paneRenames()); else
// Rename tab…. A pane's name made of digits shows too (number(): only a tab's automatic number is skipped).

//
// Also (Open PR… on the menu, 2026-12-21): an agent whose folder is on a branch with commits ahead of origin's
// default branch and no open pull request has Open PR… first in the menu's middle group, the branch as its hint;
// it opens Changes' Open a pull request dialog, as Worktrees' does. The press asks (menuAt() → agentpr.js
// lookForPr()): git each time, GitHub only with commits ahead, its answer kept five minutes per branch and HEAD, and
// the menu opens without the row once 2 s have passed. The command palette's Open PR… is ws-tabs', by the same file.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea, Popup, ScrollHandle } from "gpui-base";
import { agents, terminals, panes, focused, spaces, knownAgents, run, theme, shared, setShared, setAgentOrder, openOverlay, closeOverlay, props, window, layout, hc, appHome, home, notify, checking, readTextFile, writeTextFile, nextCommand, settings, watchFolder } from "herdr";
import { exec } from "./posix.js";
import { tokens, wipeLine, mergeTitles, sameTitles } from "./statfacts.js";
import { keptFolds, newestFirst, restoreCommand, lookStuck, wipeUndo, restoreKey, restoreOutcome, historyAt } from "./listfacts.js";
import { kindOf as menuKind, menuItems, paneOwnName, paneRenames, menuHeight, closeAsks, helpersLine, forkArgv, wipeTargets, agyDir, handoffChoices, handoffLaunch, commandProgram, choiceArgv, providerChoices, choiceLabel, moreAt, agentsCheckLine, HANDOFF_MODES, handoffMode, modePick, secondOpinionLaunch, startedAddress } from "./menufacts.js";
import { ACCOUNT_KINDS, currentAccount, switchOffered, switchKnown, accountRows, accountsHeight, switchArgv, accountMark, switchAsk, sideAt } from "./acctfacts.js";
import { KNOBS, knobsIn, configModels, listable, keptModels, listModels, SHORT_LIST, typeahead, markSegments } from "./knobs.js";
import { SETTINGS_FILE, parseSettings, experimentOn, featureOn } from "./settingsfacts.js";
import { DRAG, farEnough, toPoint } from "./dragfacts.js";
import { tabsMode, agentsListShown, hiddenTabs, litAgents, isAgyAgent, isGenericAgyTitle, withConversation } from "./tabfacts.js";
import { withAlpha } from "./alphafacts.js";
import { replyStart, REPLY_MAX } from "./replyfacts.js";
import { kidOrder } from "./kidfacts.js";
import { agentFolder, lookForPr, prOverlay, workspaceFor } from "./agentpr.js";
import { headWord, gitFolders, shownBranches, watchedFolders, headMoved, recheckFolders, lineFit, branchWidth, projectOf, lineParts, projectGroups, withRoot } from "./branchfacts.js";
// Workspace windows (ws-switcher's windows.js): windowask.js is a copy of ws-switcher's (scripts/copies.txt).
import { sendElsewhere } from "./windowask.js";
import { givenOf, phoneNamed } from "./phone/namefacts.js";
// Always-on agents (ws-switcher's always.js publishes them; alwaysfacts.js is a copy of its): a row each, kept while idle.
import { STORE_KEY as ALWAYS_KEY, OPEN_KEY as ALWAYS_OPEN, ASK_KEY as ALWAYS_ASK, pushAsk } from "./alwaysfacts.js";
import { isAssistant, menuOf } from "./assistfacts.js";
import { moreLine, earlierLine, pressMore, pressEarlier } from "./longlistfacts.js";
import { agentsDraw, lostIn, litIn } from "./agentlistfacts.js";
import { modelsDraw } from "./modellistfacts.js";
// What another screen asks the agent's screen to open on (ws-always reads it as it comes up): Remove… opens Setup with
// its removal's confirmation, never deleting anything itself.
const ALWAYS_INTENT = "workspaces.always.intent";
// An ask of the always-on store (the switcher's always.js), as the agent's screen makes one.
const alwaysAsk = (fields) => { const now = Date.now(); setShared(ALWAYS_ASK, pushAsk(shared(ALWAYS_ASK), fields, now, `${now}-ag-${Math.random().toString(36).slice(2, 8)}`)); };
// The system's trash by its name: the Recycle Bin on Windows, the Trash elsewhere.
const trashName = () => (window()?.platform === "windows" ? "Recycle Bin" : "Trash");

// The workspace ws-switcher shows, null for every space.
const workspace = () => (shared("workspaces.defs") ?? []).find((d) => d.id === shared("workspaces.active")) ?? null;
// Shared request from the Hand off dialog to the sidebar copy to pre-fill a newly started
// agent's prompt once it reports idle (an overlay's own tasks end when it closes).
const PREFILL_KEY = "workspaces.agents.prefill";
// The presets a workspace offers: its own, then the global ones it doesn't override.
function presetsFor(id) {
  const p = shared("workspaces.presets") ?? {};
  const own = (id && p.workspaces?.[id]) || [];
  return [...own, ...(p.global ?? []).filter((g) => !own.some((o) => o.name === g.name))].filter((x) => !x.error);
}
// An agent is in it when its space is (or its space is the shown one, still being placed), or when its
// terminal is one of the workspace's bottom terminal panel (no space: labelled ws.drawer=<its id>, "scratch"
// for Scratch). Gives the test for one agent: the lists are read once here, never per agent, because every
// host read copies the whole list into JS (37 agents over 112 terminals took render past Herdr's 50 ms).
function inWorkspace(ws, all) {
  if (!ws) return () => true;
  const bucket = ws.scratch ? "scratch" : ws.id;
  const drawer = new Set(all.filter((t) => t.labels?.["ws.drawer"] === bucket).map((t) => t.address));
  const assigned = shared("workspaces.assigned") ?? {};
  const active = new Set(spaces().filter((s) => s.active).map((s) => s.id));
  return (a) => drawer.has(a.address) || assigned[a.space] === ws.id || (!(a.space in assigned) && active.has(a.space));
}

// A click here means "show me this": one of the workspace's screens (its board, its
// worktrees: ws-switcher's shared "workspaces.screen") gives way to the tabs.
const showTabs = () => { if (shared("workspaces.screen")) setShared("workspaces.screen", null); };

// An agent started in a bottom terminal panel terminal has no pane (the terminal is labelled ws.drawer): its
// row asks the panel's controller (ws-tabs drawer.js, shared "workspaces.terminal.ask", as askQueue() in
// drawerfacts.js keeps it: 10 s old at most, the last 16) to open the panel on its tab, and the view shown
// above stays. Returns true when it asked.
function focusInPanel(address) {
  if (!terminals().some((t) => t.address === address && t.labels?.["ws.drawer"])) return false;
  const now = Date.now(), q = shared("workspaces.terminal.ask");
  const list = (Array.isArray(q) ? q : []).filter((a) => a && typeof a === "object" && now - (a.at ?? 0) < 10000);
  setShared("workspaces.terminal.ask", [...list, { action: "focus", terminal: address, id: `${now}-agent-${Math.random().toString(36).slice(2, 7)}`, at: now }].slice(-16));
  return true;
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// Herdr 0.1.17's: drops a status glyph or spinner and its separator, and Codex's "[ ! ] ", but
// stops at an opening bracket or quote ("[web] login") and at an emoji ("🔴 deploy").
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    // First agent, else first focused terminal, else first terminal in the tab.
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

// `conv`: an Antigravity agent's conversation title (shared "workspaces.agents.titles"), shown
// where the tab's name is Herdr's and Antigravity's own title says nothing (withConversation()).
function title(tab, l, given = null) {
  const prog = l?.program?.name;
  // Only while it's Antigravity that runs there (another agent may have followed it in the terminal).
  const conv = given && isAgyAgent(l) ? given : null;
  const live = clean(l?.title);
  // Herdr 0.1.15's: clean() would strip a path's leading ~ or /, so the title is tested with only
  // its status glyph gone; a title that is the terminal's own id doesn't count either.
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== (l?.terminal ?? l?.address) && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key
    && !(conv && isGenericAgyTitle(live));
  return withConversation((tab.name === prog || !tab.named) && telling ? live : tab.name, { named: tab.named, name: tab.name, prog, telling, conv });
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
// A sub-agent without a pane isn't in agents(): its raw word, error counting as
// blocked. It's never done: it reports to its parent, and the parent's done is the news.
// A kept sub-agent (one with a pane) is in agents() too: it keeps its own status, done included.
const kidStatus = (k, listed) => {
  if (listed.has(k.address)) return listed.get(k.address);
  const s = k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};
const SORTS = [
  { id: "priority", label: "Priority", icon: "clock" },
  { id: "grouped", label: "Grouped by space", icon: "layers" },
];
const sortOf = () => SORTS.find((s) => s.id === shared("agents.sort")) ?? SORTS[0];
// A normal workspace (not Scratch, not All spaces) lists Projects in the sidebar, and Grouped by space groups by project.
const projectsHere = () => { const w = (shared("workspaces.defs") ?? []).find((d) => d.id === shared("workspaces.active")); return Boolean(w) && !w.scratch; };
const sortLabel = (s) => (s.id === "grouped" && projectsHere() ? "Grouped by project" : s.label);
const SECTION = { 4: "Needs you", 3: "Done", 2: "Working", 1: "Idle" };
const SECTION_STATUS = { 4: "blocked", 3: "done", 2: "working" };

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

// The agent's icon from the app's program table: a one-color glyph or a picture.
function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// --- Each agent's numbers (stats.js) ---
// The agents whose records stats.js reads: by what they report (OSC 7501 app; a
// terminals() entry's `agent`), else by their program (programs.json's key).
const KINDS = { "claude-code": "claude", claude: "claude", pi: "pi", agy: "agy", antigravity: "agy" };
const kindOf = (a) => KINDS[a.app] ?? KINDS[a.agent] ?? KINDS[a.program?.key] ?? null;
// Read again this often while one of them works, and this often anyway.
const STATS_WORKING = 5000;
const STATS_IDLE = 60000;
// Whether Agent numbers is on in Settings > Features (nothing known yet counts as on).
const numbersOn = () => featureOn(shared("workspaces.settings"), "numbers");

// Node, as History finds it: the app's PATH, else where the person's shell finds it
// (found with `node --version`, so a script itself never runs twice to find it).
let nodeBin = null;
// The person's shell ($SHELL), looked up once: a second opinion's helper starts in it, as a tab's agent does.
let userShell = null, shellAsked = false;
async function findNode() {
  if (nodeBin) return nodeBin;
  const works = async (bin) => (await exec(bin, ["--version"], { timeout: 15000 }).catch(() => null))?.code === 0;
  if (await works("node")) return (nodeBin = "node");
  // Only the path is taken from the shell's output, so whatever else an interactive
  // shell prints can't get into what's read.
  for (const flags of ["-lc", "-lic"]) {
    const found = await exec("sh", ["-c", 'exec "${SHELL:-/bin/sh}" "$1" "command -v node"', "sh", flags], { timeout: 15000 }).catch(() => null);
    const bin = String(found?.stdout ?? "").split("\n").map((l) => l.trim()).filter((l) => l.startsWith("/")).pop();
    if (bin && await works(bin)) return (nodeBin = bin);
  }
  return null;
}
// Runs a Node script. One that couldn't start (or got 127) is tried once more with Node
// looked for again, unless `once`: a run that changes things is never started a second
// time, and one that timed out or was stopped says so (code -1).
async function node(args, { timeout = 30000, once = false } = {}) {
  for (let i = 0; ; i++) {
    const bin = await findNode();
    if (!bin) return { code: 127, stdout: "", stderr: "node not found" };
    const r = await exec(bin, args, { timeout }).catch((e) => ({ code: -1, stdout: "", stderr: `didn't finish: ${e?.message ?? e}` }));
    if ((r.code !== -1 && r.code !== 127) || once || i > 0) return r;
    nodeBin = null;
  }
}

// agywipe.js with its JSON reply as `out` (null when it printed none).
async function agywipe(args, timeout) {
  const r = await node([`${appHome()}/mods/ws-agents/agywipe.js`, ...args], { timeout, once: args[0] !== "check" });
  let out = null;
  try { out = JSON.parse(r.stdout); } catch { out = null; }
  return { ...r, out };
}

// A time as "21 Nov, 09:15" (this year) or "21 Nov 2025".
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function dayTime(ms) {
  const d = new Date(ms);
  const day = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  if (d.getFullYear() !== new Date().getFullYear()) return `${day} ${d.getFullYear()}`;
  return `${day}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// The context meter's color: plain, then a warning past 70%, then the blocked color past 85%.
const fullness = (t, pct) => (pct >= 85 ? t.blocked : pct >= 70 ? t.ansi3 : t.muted);

// A small bar, filled to pct.
// A stat line's width at its 11 px text, roughly (6.3 px a character): when its column is
// narrower, the meter goes, so the model keeps its room (measured(), statLine()).
const statWidth = (s) => (s.name ? s.name.length * 6.3 + 5 : 0)
  + (s.pct != null ? 31 + String(s.pct).length * 7 + 9 : 0)
  + (s.compactions > 0 ? 17 + String(s.compactions).length * 7 : 0);
const meter = (t, pct, w) => div().w(w).h(4).flex_none().rounded(2).bg(t.border)
  .child(div().h(4).rounded(2).bg(fullness(t, pct)).w(Math.max(2, Math.round((w * Math.min(pct, 100)) / 100))));

// What the hover says about an agent's numbers, a fact a line.
function statDetail(s) {
  const out = [];
  const via = s.provider ? ` via ${s.provider}` : "";
  if (s.name || s.model) out.push(`${s.name ?? s.model}${s.effort ? `, ${s.effort} ${s.app === "pi" ? "thinking" : "effort"}` : ""}${s.model && s.name && s.name !== s.model ? ` (${s.model}${via})` : via}`);
  if (s.used != null) out.push(`Context: ${tokens(s.used)}${s.size ? ` of ${tokens(s.size)} tokens (${s.pct}%)` : " tokens"}`);
  if (s.compactions > 0) {
    const c = s.compacted;
    const how = c?.trigger === "manual" ? "by /compact" : c?.trigger === "auto" ? "automatically" : "";
    const size = c?.pre ? (c.post ? `${tokens(c.pre)} → ${tokens(c.post)}` : `from ${tokens(c.pre)}`) : "";
    const what = [how, size].filter(Boolean).join(", ");
    out.push(`Compacted ${s.compactions === 1 ? "once" : `${s.compactions} times`}${what ? `, last ${what}` : ""}`);
  } else if (s.used != null) out.push("Not compacted yet");
  const spent = [];
  if (s.cost != null) spent.push(`$${s.cost < 10 ? s.cost.toFixed(2) : Math.round(s.cost)}`);
  if (s.lines && (s.lines.added || s.lines.removed)) spent.push(`+${s.lines.added} −${s.lines.removed} lines`);
  if (spent.length) out.push(`This session: ${spent.join(", ")}`);
  return out.join("\n");
}

// --- The right-click menu (menufacts.js) ---
// A pointer position as a key ("x,y"), or undefined when there is none.
const pointKey = (p) => (p && Number.isFinite(p.x) && Number.isFinite(p.y) ? `${p.x},${p.y}` : undefined);
// Where a press was, in window points (a popup's `at`), or null.
const pressAt = (e) => {
  const x = e?.position?.x, y = e?.position?.y;
  return typeof x === "number" && typeof y === "number" && isFinite(x) && isFinite(y) ? { x: Math.max(0, x), y: Math.max(0, y) } : null;
};
// A quick item's words while it runs (quick()): the popup stays until it's done.
const BUSY_WORDS = { interrupt: "Interrupting…", compact: "Compacting…", address: "Copying…", copy: "Copying…" };
const tilde = (p) => {
  const h = home();
  return p && h && (p === h || p.startsWith(`${h}/`)) ? `~${p.slice(h.length)}` : p ?? "";
};

// Moves each path given after $1 that's there to the Trash, or into $1 where there's
// no Trash command (as ws-switcher moves a scratch folder). Prints where each went.
const TRASH = `
dest=$1; shift
for p in "$@"; do
  [ -e "$p" ] || continue
  if command -v trash >/dev/null 2>&1 && trash "$p"; then echo Trash; continue; fi
  if command -v gio >/dev/null 2>&1 && gio trash "$p"; then echo Trash; continue; fi
  mkdir -p "$dest" && mv "$p" "$dest/$(basename "$p")-$(date +%s)" && echo "$dest" || exit 1
done`;

// Puts $1 on the clipboard.
// wl-copy and xclip stay behind to serve the clipboard: their output goes to /dev/null, or they'd
// hold exec's pipe open and it would return only once another program takes the clipboard.
const COPY = `
if command -v pbcopy >/dev/null 2>&1; then printf %s "$1" | pbcopy
elif command -v wl-copy >/dev/null 2>&1; then printf %s "$1" | wl-copy >/dev/null 2>&1
elif command -v xclip >/dev/null 2>&1; then printf %s "$1" | xclip -selection clipboard >/dev/null 2>&1
elif command -v powershell >/dev/null 2>&1; then HERDR_CLIP=$1 powershell -NoProfile -NonInteractive -Command 'for ($i = 0; $i -lt 5; $i++) { try { Set-Clipboard -Value $env:HERDR_CLIP -ErrorAction Stop; exit 0 } catch { Start-Sleep -Milliseconds 150 } }; exit 1'
else echo "no clipboard command (pbcopy, wl-copy, xclip, PowerShell)" >&2; exit 1; fi`;

// The kit's Textarea takes Cmd/Ctrl+Enter itself: it puts a line break at the cursor, then
// emits submit with `secondary`. That break isn't part of the text: take it out again
// (offsets are UTF-16, as a JS string counts them).
function dropEnterBreak(box) {
  const at = box.selected_range()?.end ?? 0;
  if (at > 0 && box.value()[at - 1] === "\n") { box.set_selected_range({ start: at - 1, end: at }); box.replace(""); }
}

// What hc (or a shell step) said went wrong, in its words.
function failure(r) {
  const out = String(r?.stdout ?? "").trim();
  const err = String(r?.stderr ?? "").trim();
  try {
    const j = JSON.parse(out || err);
    return String(j?.error?.message ?? j?.error ?? out);
  } catch {
    return err || out || "it didn't say why";
  }
}

// Put it back: a wipe's toast carries `undo` (listfacts.js wipeUndo()), which ws-toast and the bell draw as
// a button running `ws-agents.restore/<backup folder name>` (restore(), below); the command itself is the
// bell's fallback. Such a toast stays 10 minutes, or until it's closed or pressed.
const UNDO_TIMEOUT = 600000;
const RESTORES = "workspaces.agents.restores"; // { [backup folder name]: { state: running | done | failed, why, again, title, at } }
const UNDRAWN = "workspaces.agents.undrawn"; // [address], the shown workspace's agents the list has no place for (past its drawn rows; not one folded away): their tabs stay in the bar
const TITLES = "workspaces.agents.titles"; // { [address]: title }, this computer's Antigravity agents' conversation titles (stats.js), for the rows and the tab bar
const STATS = "workspaces.agents.stats"; // { [address]: { app, name, effort, used, size, pct, compactions, detail } }, this computer's agents' numbers while Agent numbers is on (empty while off), for the pane headers (ws-pane)
const ALIVE = "workspaces.agents.alive"; // { at }, every 5 s from the list copies: whether ws-agents.restore/… can run
// Switch account's asks, for the list copy that runs them (doSwitch()): { [id]: { f, to, label, state: asked | running, at } }.
const SWITCHES = "workspaces.agents.switches";
// History at that conversation, once it's put back (a click on the "Put back" toast and its bell row), while History is on.
const opensAt = (id, ws) => (featureOn(shared("workspaces.settings"), "history") ? historyAt(id, ws) : null);
const undoFor = (backup, ws, id) => (backup ? wipeUndo(backup, restoreCommand(`${appHome()}/mods/ws-agents/agywipe.js`, home(), backup, window()?.platform === "windows"), ws, opensAt(id, ws)) : null);
// Each undo's workspace, so the "Put back" toast opens that workspace's History (the command carries only the
// folder's name). Module state, shared by this code's copies; after a reload, All spaces.
const UNDO_WS = new Map();
const withUndo = (n, backup, ws = null, id = null) => {
  const undo = undoFor(backup, ws, id);
  if (undo && ws) UNDO_WS.set(undo.key, ws);
  return undo ? { ...n, undo, timeout: UNDO_TIMEOUT } : n;
};
// A space's workspace (the bell's row names it), or null.
const wsOfSpace = (space) => { const w = space ? (shared("workspaces.assigned") ?? {})[space] : null; return w && (shared("workspaces.defs") ?? []).some((d) => d.id === w) ? w : null; };
// What changed in Antigravity's lists, in words, from agywipe.js' `changed`.
const changedWords = (changed) => (changed?.length ? `Antigravity's lists were partly changed (${changed.join(", ")})` : "Antigravity's lists weren't changed");

// Toasts for what an `agywipe.js pending` run did.
function pendingToasts(out) {
  for (const c of out.cleaned ?? []) {
    notify(withUndo({ title: `Wiped “${c.title || "the conversation"}”`, level: "success", body: "Gone from Antigravity and History." }, c.backup, null, c.id));
  }
  for (const g of out.gaveUp ?? []) {
    // Put it back only when it had partly changed the lists: else there's nothing to put back.
    const n = { title: `Couldn't wipe “${g.title || "the conversation"}”`, level: "error", body: `${g.error}. ${changedWords(g.changed)}; its files weren't moved.` };
    notify(g.changed?.length ? withUndo(n, g.backup, null, g.id) : n);
  }
}

export default class Agents extends View {
  init(_props, cx) {
    const p = props();
    if (p?.sortMenu) {
      // ↑ ↓ Enter, as the agent menu beside it; the highlight starts on the current sort.
      this.handle = cx.focus_handle();
      this.handle.focus();
      this.at = Math.max(0, SORTS.findIndex((s) => s.id === sortOf().id));
      this.pointerLast = pointKey(p.pointer);
      return;
    }
    if (p?.alwaysMenu) {
      this.handle = cx.focus_handle();
      this.handle.focus();
      this.at = 0;
      this.pointerLast = pointKey(p.pointer);
      return;
    }
    if (p?.agentMenu || p?.accountMenu || p?.send || p?.wipe || p?.handoff) return this.initOverlay(p, cx);
    // Folds, kept across restarts as pins are (listfacts.js keptFolds()).
    try { this.foldSeen = keptFolds(JSON.parse(localStorage.getItem("folds") ?? "{}"), null, Date.now()); } catch { this.foldSeen = {}; }
    this.folded = new Set(Object.keys(this.foldSeen));
    this.foldsSaved = JSON.stringify(this.foldSeen);
    this.widths = new Map();
    // Each agent folder's git, read once (readGit()): folder -> { repo, dir, branch }, null for no repo.
    this.gitOf = new Map();
    this.agentSeen = new Map(); // address -> { folder, branch, working } at the last render (recheckFolders())
    this.gitPending = new Set(); // folders to read, queued from render (queueGit())
    this.gitQueued = false;
    // Each agent's folder at the last render, and the folders the shown workspace's agents are in.
    this.folderOf = new Map();
    this.gitWanted = new Set();
    // Git folders watched (watchPath()): path -> the pending watch; the ones the rows want (a repo with
    // two agents or more, and on Linux its worktrees' own), and the ones whose watch Herdr refused (its
    // 64 folders are taken).
    this.watching = new Map();
    this.watchWant = new Set();
    this.watchFailed = new Set();
    this.watchKey = "";
    // Each agent's last state and when it changed (ms), kept across restarts.
    // Herdr 0.1.16's guards: a damaged saved value is dropped instead of taking the list away.
    try { this.changed = JSON.parse(localStorage.getItem("changed") ?? "{}"); } catch { this.changed = {}; }
    if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) this.changed = {};
    try { this.pendingPins = JSON.parse(localStorage.getItem("pins") ?? "[]"); } catch { this.pendingPins = []; }
    if (!Array.isArray(this.pendingPins)) this.pendingPins = [];
    if (!this.pendingPins.length) localStorage.removeItem("pins");
    this.migratingPins = new Set();
    cx.timer.every(30000, (cx) => cx.notify());
    // Each agent's numbers, by address, and the terminals' programs (pid) they're read for.
    this.stats = {};
    this.statsRaw = "";
    this.statsAt = 0;
    this.statsFor = "";
    this.pids = new Map();
    this.prefillSeen = shared(PREFILL_KEY)?.id ?? 0;
    if (checking()) return;
    // Put it back: whether the command can run (ws-toast and the bell read it first), and the command.
    setShared(ALIVE, { at: Date.now() });
    cx.timer.every(5000, () => setShared(ALIVE, { at: Date.now() }));
    // Hide agent tabs: the agents with no place in the list now (render(): this.undrawn), for the tab bar, only
    // when it changed (never written from render()).
    cx.timer.every(250, () => {
      const now = JSON.stringify(this.undrawn ?? []);
      if (now !== JSON.stringify(shared(UNDRAWN) ?? [])) setShared(UNDRAWN, this.undrawn ?? []);
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = String((await nextCommand().catch(() => null)) ?? "");
        if (c.startsWith("restore/")) this.restore(c.slice("restore/".length));
        else if (c.startsWith("switch/")) this.doSwitch(c.slice("switch/".length), cx);
      }
    });
    // Watch for Hand off "Pre-fill only" requests published by the dialog.
    cx.timer.every(250, (cx) => {
      const ask = shared(PREFILL_KEY);
      if (ask && ask.id !== this.prefillSeen && Date.now() - ask.at < 15000) {
        this.prefillSeen = ask.id;
        cx.spawn(async () => this.runPrefill(ask));
      }
    });
    // The package's settings (an edit in the file shows within a minute; Settings sets them
    // at once), and an Antigravity wipe left to finish. The numbers wait for the settings:
    // while they're off, nothing is read for them.
    cx.spawn(async (cx) => {
      await this.readSettings();
      if (numbersOn() || this.pollAgents().length) await this.readStats(cx);
      // With the numbers off nothing reads until a right-click, so Node is looked for once here:
      // the line under the header shows from the start while it's missing.
      else if (!(await findNode())) { this.noNode = true; cx.notify(); }
    });
    cx.timer.every(60000, (cx) => {
      cx.spawn(async () => this.readSettings());
      cx.spawn(async () => this.agyPending());
    });
    // The accounts and which one each agent is on (Switch account, the row's mark).
    this.accounts = null;
    this.accountsOn = {};
    cx.spawn(async (cx) => this.lookAccounts(cx));
    cx.timer.every(30000, (cx) => cx.spawn(async (cx) => this.lookAccounts(cx)));
    cx.timer.every(STATS_WORKING, (cx) => {
      if (this.statsBusy) return;
      const list = this.pollAgents();
      // Numbers off and no Antigravity here: nothing to read, and no title stays behind.
      // The last output is forgotten too, so the next read publishes its titles even when it's the same.
      this.publishStats();
      if (!numbersOn() && !list.length) { this.publishTitles({}); this.statsFor = ""; this.statsRaw = ""; return; }
      const key = list.map((a) => a.address).join(" ");
      const wait = list.some((a) => a.status === "working") ? STATS_WORKING : STATS_IDLE;
      if (key !== this.statsFor || Date.now() - this.statsAt >= wait - 500) cx.spawn(async (cx) => this.readStats(cx));
    });
  }

  // The accounts (herdr-ws-account list --cached, no agent CLI runs) and which one each Claude, Codex
  // and Antigravity here was started on (accounts.js look). Nothing runs while there's no accounts
  // file: every agent is then on its own sign-in, and Switch account isn't offered.
  async lookAccounts(cx) {
    if (this.accountsBusy || checking()) return;
    if ((await readTextFile(`${home()}/.herdr/accounts.json`).catch(() => null)) == null) {
      if (this.accounts) { this.accounts = null; this.accountsOn = {}; this.accountsRaw = ""; cx.notify(); }
      return;
    }
    this.accountsBusy = true;
    try {
      const args = [`${appHome()}/mods/ws-agents/accounts.js`, "look", `${appHome()}/mods/ws-switcher/accounts/cli.js`];
      const seen = new Set();
      for (const a of [...agents(), ...terminals().filter((k) => k.state === "live")]) {
        if (a.address.includes("/") || seen.has(a.address) || !ACCOUNT_KINDS.has(menuKind(a.app ?? a.agent, a.program?.key))) continue;
        seen.add(a.address);
        args.push("--t", a.address);
      }
      const r = await node(args, { timeout: 20000 });
      if (r.code !== 0 || r.stdout === this.accountsRaw) return;
      let data = null;
      try { data = JSON.parse(r.stdout); } catch { return; }
      this.accountsRaw = r.stdout;
      this.accounts = data?.list ?? null;
      this.accountsOn = data?.on ?? {};
      cx.notify();
    } finally { this.accountsBusy = false; }
  }

  // Switch account's pick (ws-agents.switch/<id>, from the submenu or its confirm). Every list copy
  // gets it: the first marks it running, so the others leave it. The restart note (Antigravity's,
  // Codex's) and the conversation a running Codex has open are looked up here (accounts.js restart),
  // then the agent starts again on the account in a new tab where it was (same space, folder and tab
  // name) and the old one closes: Claude and Codex once the new tab is there, Antigravity first (it
  // holds its conversation's presence lock while it runs).
  async doSwitch(id, cx) {
    const all = shared(SWITCHES) ?? {};
    const ask = all[id];
    if (!ask || ask.state !== "asked" || Date.now() - (ask.at ?? 0) > 600000) return;
    setShared(SWITCHES, { ...all, [id]: { ...ask, state: "running" } });
    const { f, to, label } = ask;
    const failed = (why) => notify({ title: `Couldn't switch ${f.name} to ${label}`, body: why, level: "error" });
    try {
      let pid = null;
      if (f.kind === "codex") {
        const r = await hc(["get", f.address, "--json"]).catch(() => null);
        try { pid = JSON.parse(r?.stdout ?? "")?.foreground?.pid ?? null; } catch { pid = null; }
      }
      const r = await node([`${appHome()}/mods/ws-agents/accounts.js`, "restart", f.address, f.kind, ...(pid ? [String(pid)] : [])], { timeout: 20000 });
      let look = {};
      try { look = JSON.parse(r.stdout) ?? {}; } catch { look = {}; }
      // Claude's note is the one stats.js checked is this Claude's; Antigravity's only with a note of
      // its conversation that's provably the running one's (agyFresh); Codex's launcher writes none.
      const a = {
        ...f,
        cmd: f.kind === "claude" ? f.cmd : f.kind === "agy" ? (f.agyFresh ? look.cmd : null) : look.cmd,
        session: f.kind === "codex" ? look.session ?? null : f.session,
      };
      const argv = switchArgv(a, to);
      if (!argv) return failed(r.code === 127 ? "It needs Node, which wasn't found." : "It has no conversation to continue.");
      const open = { ...(f.space ? { space: f.space } : {}), ...(f.tabName ? { name: f.tabName } : {}), ...(f.cwd ? { folder: f.cwd } : {}), argv };
      const close = f.pane ? ["pane.close", { pane: f.pane }] : ["terminal.kill", { terminal: f.address }];
      showTabs();
      if (f.kind === "agy") {
        run(...close);
        await exec("sleep", ["1.5"]).catch(() => {});
        run("tab.new", open);
      } else {
        run("tab.new", open);
        run(...close);
      }
      if (f.kind === "codex" && !a.session) notify({ title: `${f.name} continues its latest conversation`, level: "info", timeout: 8000,
        body: `Codex didn't say which one it had open, so it picks up its latest in that folder, on ${label}.` });
    } catch (e) {
      failed(String(e?.message ?? e));
    } finally {
      const now = Date.now();
      setShared(SWITCHES, Object.fromEntries(Object.entries(shared(SWITCHES) ?? {}).filter(([k, x]) => k !== id && now - (x?.at ?? 0) < 600000)));
      // The new one's note: its row's mark.
      cx.timer.after(4000, (cx) => cx.spawn(async (cx) => this.lookAccounts(cx)));
    }
  }

  // ~/.herdr/settings.jsonc into shared "workspaces.settings", when it differs from what's there.
  async readSettings() {
    const text = await readTextFile(`${home()}/${SETTINGS_FILE}`).catch(() => null);
    const next = parseSettings(text);
    if (JSON.stringify(next) !== JSON.stringify(shared("workspaces.settings") ?? null)) setShared("workspaces.settings", next);
  }

  // An Antigravity wipe left for when none runs (or one that failed, retried): agywipe.js
  // does it once none runs and looks once more a minute later. A toast says when one
  // finished, and when it gave up (after a few failed tries, or a week); a failure of the
  // run itself shows once, not every minute.
  async agyPending() {
    if (this.agyBusy) return;
    const pending = await readTextFile(`${home()}/.herdr/cache/agy-wiped.json`).catch(() => null);
    if (!pending || !pending.includes('"ids"')) return;
    this.agyBusy = true;
    try {
      const r = await agywipe(["pending", home()], 120000);
      if (r.code !== 0 || !r.out) {
        const why = String(r.stderr ?? "").trim().split("\n").pop() || `agywipe.js ended with ${r.code}`;
        if (why !== this.agyError) notify({ title: "An Antigravity wipe couldn't go on", body: `${why}. It tries again each minute.`, level: "error" });
        this.agyError = why;
        return;
      }
      this.agyError = null;
      pendingToasts(r.out);
    } finally { this.agyBusy = false; }
  }

  // This computer's agents stats.js can read (another machine's records are there):
  // agents(), then the sub-agents without a pane, which only the tree shows (subRow).
  statAgents() {
    const local = (a) => !a.address.includes("/") && kindOf(a);
    const own = agents().filter(local);
    const seen = new Set(own.map((a) => a.address));
    const subs = terminals().filter((k) => k.state === "live" && k.parent && !seen.has(k.address) && local(k));
    return [...own, ...subs];
  }

  // What the timed read reads: every agent stats.js can, with the numbers on; with them off only
  // the Antigravity agents, for their conversation titles (the rows and tabs show them anyway).
  pollAgents() {
    const all = this.statAgents();
    return numbersOn() ? all : all.filter((a) => kindOf(a) === "agy");
  }

  // The conversation titles for the tab bar (shared TITLES), after a read of every agent
  // (`addresses` null) or of these. Written only when they change: a write redraws every mod.
  publishTitles(titles, addresses = null) {
    const now = shared(TITLES);
    const next = mergeTitles(now, titles, addresses);
    if (!sameTitles(now, next)) setShared(TITLES, next);
  }

  // The numbers for the pane headers (shared STATS): what they draw and the rows' tooltip, for every
  // agent read, while Agent numbers is on; empty while it's off. Written only when they change.
  publishStats() {
    const next = {};
    if (numbersOn()) for (const [address, s] of Object.entries(this.stats ?? {})) {
      if (!s || typeof s !== "object") continue;
      next[address] = { app: s.app ?? null, name: s.name ?? null, effort: s.effort ?? null, used: s.used ?? null, size: s.size ?? null,
        pct: s.pct ?? null, compactions: s.compactions ?? 0, detail: statDetail(s) };
    }
    if (JSON.stringify(next) !== JSON.stringify(shared(STATS) ?? {})) setShared(STATS, next);
  }

  // Reads every agent's numbers (stats.js), or only `only`'s (a list of agents: the
  // right-click's read, which waits for a read already going instead of being skipped).
  // Redraws only when something changed.
  async readStats(cx, only = null) {
    if (this.statsBusy) {
      if (!only) return;
      await this.statsDone;
      return this.readStats(cx, only);
    }
    this.statsBusy = true;
    let done;
    this.statsDone = new Promise((resolve) => { done = resolve; });
    try {
      const list = only ?? this.pollAgents();
      this.statsFor = list.map((a) => a.address).join(" ");
      const args = [`${appHome()}/mods/ws-agents/stats.js`];
      for (const a of list) {
        const kind = kindOf(a);
        // Which program runs there (to tell this Claude or Pi from one before it, and
        // whether an Antigravity's note is its own): asked again every minute.
        let p = this.pids.get(a.address);
        if (!p || Date.now() - p.at > 60000) {
          const r = await hc(["get", a.address, "--json"]).catch(() => null);
          let pid = null;
          try { pid = JSON.parse(r?.stdout ?? "")?.foreground?.pid ?? null; } catch { pid = null; }
          p = { pid, at: Date.now() };
          this.pids.set(a.address, p);
        }
        args.push("--t", `${a.address}=${kind}${p?.pid ? `:${p.pid}` : ""}`);
      }
      // Agents gone are forgotten (not on a one-agent read: the others are still there).
      if (!only) for (const k of this.pids.keys()) if (!list.some((a) => a.address === k)) this.pids.delete(k);
      const r = await node(args);
      // No Node: the list says so under its header, until a read finds one.
      if ((r.code === 127) !== Boolean(this.noNode)) { this.noNode = r.code === 127; cx.notify(); }
      if (r.code !== 0 || r.stdout === this.statsRaw) return;
      let data = null;
      try { data = JSON.parse(r.stdout); } catch { return; }
      this.statsRaw = r.stdout;
      this.stats = data.agents ?? {};
      this.publishTitles(data.titles ?? {}, only ? list.map((a) => a.address) : null);
      if (!only) this.publishStats();
      cx.notify();
    } finally {
      this.statsBusy = false;
      this.statsAt = Date.now();
      done();
    }
  }

  // An agent row's second line: its model, a meter of its context and how often it
  // was compacted; the rest (effort, tokens, cost) on hover. Short: no meter, the % says it.
  // `branch` (branchesFor()) goes first, then " · " and the numbers; with no numbers (`s` null,
  // Agent numbers off) the line is the branch alone.
  // `room`: the branch's most px (fit()), a limit only when it's cut (otherwise the box is as wide as
  // the text); hovering it shows it whole and the agent's folder.
  statLine(t, a, s, id = `stat-${a.address}`, short = false, branch = null, room = 0, project = null, projectRoom = 0) {
    s ??= {};
    const folder = this.folderOf.get(a.address);
    const quiet = this.tipOff === `ag-${a.address}` || this.tipOff === `sub-${a.address}`;
    const pct = s.pct;
    const nums = Boolean(s.name) || pct != null || s.used != null || s.compactions > 0;
    return h_flex()
      .id(id)
      .min_w(0)
      .gap(5)
      .items_center()
      .text_size(11)
      .text_color(t.dim)
      // Off while its row's right-click menu is up, as the row's other tooltips (quietTip()).
      .when(nums && this.tipOff !== `ag-${a.address}` && this.tipOff !== `sub-${a.address}`, (el) => el.tooltip(statDetail(s)))
      // Its project first (in a workspace of two projects or more): the full name, the branch and the folder on hover.
      .when(Boolean(project), (el) => el.child(div().id(`${id}-pr`).min_w(0).when(projectRoom > 0 && projectRoom < branchWidth(project), (el) => el.max_w(projectRoom)).flex_shrink(50).truncate().text_color(t.muted).child(project)
        .when(!quiet, (el) => el.tooltip([project, branch, folder ? tilde(folder) : null].filter(Boolean).join("\n"))))
        .when(Boolean(branch) || nums, (el) => el.child(div().flex_none().child("\u00b7"))))
      .when(Boolean(branch), (el) => el.child(div().id(`${id}-br`).min_w(0).when(room > 0 && room < branchWidth(branch), (el) => el.max_w(room)).flex_shrink(100).truncate().child(branch)
        .when(this.tipOff !== `ag-${a.address}` && this.tipOff !== `sub-${a.address}`, (el) => el.tooltip(folder ? `${branch}\n${tilde(folder)}` : branch)))
        .when(nums, (el) => el.child(div().flex_none().child("·"))))
      .when(Boolean(s.name), (el) => el.child(div().min_w(0).truncate().child(s.name)))
      .when(pct != null, (el) => el
        .when(!short, (el) => el.child(meter(t, pct, 26)))
        .child(div().flex_none().text_color(pct >= 70 ? fullness(t, pct) : t.dim).child(`${pct}%`)))
      .when(pct == null && s.used != null, (el) => el.child(div().flex_none().child(tokens(s.used))))
      .when(s.compactions > 0, (el) => el.child(h_flex().flex_none().gap(2).items_center()
        .child(svg("mods/ws-agents/compacted.svg").size(10))
        .child(String(s.compactions))));
  }

  // Stamps agents whose state changed. Done and idle count as one: looking at a
  // finished agent turns done into idle, and looking isn't the agent doing anything.
  track(list, now) {
    let dirty = false;
    for (const a of list) {
      const s = a.status === "done" ? "idle" : a.status;
      if (this.changed[a.address]?.s === s) continue;
      this.changed[a.address] = a.kid ? { s, at: now, k: 1 } : { s, at: now };
      dirty = true;
    }
    if (!dirty) return;
    // Gone and old: the list alone is empty right after a start. A helper without a pane (`k`)
    // goes a day after its last change, since dozens come and go in a day of orchestrating.
    const listed = new Set(list.map((a) => a.address));
    for (const [k, c] of Object.entries(this.changed)) if (!listed.has(k) && now - c.at > (c.k ? 1 : 30) * 86400000) delete this.changed[k];
    localStorage.setItem("changed", JSON.stringify(this.changed));
  }

  // Keep offline pins until their terminal returns, and keep each pending until
  // core echoes the label so a failed write doesn't erase the old pin.
  migratePins(all) {
    const listed = new Map(all.filter((t) => t.state === "live").map((t) => [t.address, t]));
    const pending = this.pendingPins.filter((address) => {
      const terminal = listed.get(address);
      if (!terminal) return true;
      if (terminal.labels?.["herdr.pinned"]) return false;
      if (!this.migratingPins.has(address)) {
        this.migratingPins.add(address);
        run("terminal.pin", { terminal: address, pinned: true });
      }
      return true;
    });
    if (pending.length === this.pendingPins.length) return;
    this.pendingPins = pending;
    if (pending.length) localStorage.setItem("pins", JSON.stringify(pending));
    else localStorage.removeItem("pins");
  }

  since(a) {
    return this.changed[a.address]?.at ?? 0;
  }

  // Looking at a done agent makes it idle; it stays with Done until you leave
  // it rather than drop away under you. Any other change moves it at once.
  hold(list) {
    const cur = list.find((a) => a.focused);
    const same = cur && cur.address === this.held?.address;
    // Arriving, or any change but done turning idle, sets what it was.
    if (!same || cur.status !== "idle") this.held = cur ? { address: cur.address, rank: RANK[cur.status] ?? 0 } : null;
  }

  rank(a) {
    const sawDone = a.address === this.held?.address && this.held.rank === RANK.done && a.status === "idle";
    return sawDone ? RANK.done : RANK[a.status] ?? 0;
  }

  // The menu and its dialogs take the keyboard; Send a message starts in its box.
  initOverlay(p, cx) {
    this.at = 0;
    this.pointerLast = pointKey(p.pointer);
    this.busy = false;
    this.error = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    // Antigravity's Wipe: which conversation it is and what stands in the way, before anything.
    // Started from this dialog's own timer, not in init: a dialog opened by a menu that closes as it
    // opens it (the agent menu, History's) runs its init inside that menu's call, and work begun there
    // can belong to the menu: once the menu has gone, Herdr drops its answer for good.
    if (p.wipe?.kind === "agy") { this.agyLooking = true; this.agyAskedAt = Date.now(); cx.timer.after(1, (cx) => this.agyLookUp(p.wipe, cx)); }
    if (p.handoff) {
      // Installed agents: the + menu's last list at once, then refreshed in the background.
      this.hoAgents = shared("new-menu.agents")?.[""] ?? [];
      this.hoChosen = false;
      this.hoProvider = null;
      this.hoFocusedIn = null;
      this.hoModel = null;
      this.hoEffort = null;
      this.hoKnobEdited = false;
      this.codexModels = [];
      this.listed = {};
      this.hoModelIn = InputState.new({ value: "", placeholder: "another model, then Enter" });
      this.hoModelIn.on("submit", (_e, cx) => {
        const m = this.hoModelIn.value().trim();
        if (m) { this.hoModel = m; this.hoKnobEdited = true; }
        this.hoModelIn.set_value("");
        cx.notify();
      });
      this.hoFindIn = InputState.new({ value: "", placeholder: "Type part of a model's name" });
      this.hoFindHi = 0;
      this.hoFindScroll = ScrollHandle.new();
      this.hoFindIn.on("change", (_e, cx) => { this.hoFindHi = 0; this.hoFindScroll.scroll_to_item(0); cx.notify(); });
      this.hoFindIn.on("submit", (_e, cx) => { this.hoFindSubmit(p.handoff); cx.notify(); });
      for (const input of [this.hoModelIn, this.hoFindIn]) {
        input.on("change", (_e, cx) => cx.notify());
        input.on("focus", (_e, cx) => { this.hoFocusedIn = input; cx.notify(); });
        input.on("blur", (_e, cx) => {
          if (this.hoFocusedIn === input) this.hoFocusedIn = null;
          if (input === this.hoFindIn) this.hoFindSet("");
          cx.notify();
        });
      }
      // New tab or Second opinion (report back): the chips at the dialog's top.
      this.hoMode = handoffMode(null);
      this.hoPick = modePick(this.hoMode, this.hoChoices(p.handoff), p.handoff.kind);
      this.syncHoKnobs(p.handoff);
      // From this dialog's own timer, as the Wipe dialog's lookup (the agent menu closes as it opens it).
      this.hoLooking = true;
      this.hoAskedAt = Date.now();
      cx.timer.after(1, (cx) => {
        this.hoLookUp(p.handoff, cx);
        cx.spawn(async (cx) => {
          this.codexModels = configModels(await readTextFile(`${home()}/.codex/config.toml`).catch(() => null));
          cx.notify();
        });
        const io = { exec, readTextFile, writeTextFile, home };
        for (const program of listable()) {
          cx.spawn(async (cx) => {
            this.listed[program] = (await keptModels(io, program).catch(() => null))?.models ?? [];
            cx.notify();
            this.listed[program] = await listModels(io, program).catch(() => this.listed[program]);
            cx.notify();
          });
        }
      });
      // A box for each mode, since a box's placeholder is set when it's made; switching modes
      // carries what was typed over (setHoMode()). this.hoText is the shown one.
      const taskBox = (placeholder) => {
        const box = TextareaState.new({ value: "", rows: 5, placeholder });
        box.on("change", (_e, cx) => { this.error = null; this.escAsked = false; cx.notify(); });
        // ⌘Enter (Ctrl+Enter) in the box starts it: the box keeps that key, so it's read here.
        // ⇧⌘Enter isn't the box's, so it still reaches the dialog's on_key_down.
        box.on("submit", (e, cx) => { if (!e?.secondary) return; dropEnterBreak(box); this.doHandoff(cx, Boolean(e.shift)); });
        return box;
      };
      this.hoTexts = {
        "new-tab": taskBox("What should it do? Leave empty to inspect and wait."),
        "second-opinion": taskBox("What should it double-check? Leave empty for a review of its recent work."),
      };
      this.hoText = this.hoTexts[this.hoMode];
      this.hoText.focus();
      cx.timer.after(350, () => this.hoText.focus());
      return;
    }
    if (!p.send) return;
    // Several lines, as Hand off's task box: hc send pastes it, then presses Enter.
    this.sendIn = TextareaState.new({ value: "", rows: 4, placeholder: `What to tell ${p.send.name}` });
    this.sendIn.on("change", (_e, cx) => { this.error = null; this.escAsked = false; cx.notify(); });
    // ⌘Enter (Ctrl+Enter) in the box sends: the box keeps that key, so it's read here.
    this.sendIn.on("submit", (e, cx) => { if (!e?.secondary) return; dropEnterBreak(this.sendIn); this.doSend(cx); });
    this.sendIn.focus();
    cx.timer.after(600, () => this.sendIn.focus());
  }

  // What the menu needs to know about a row's agent (menufacts.js). The popup is a copy
  // of its own without the list's numbers, so they go with it.
  // a: an agents() entry, else a sub-agent's terminal; status: as the row shows it;
  // top: a row of its own (it can be pinned).
  menuFacts(a, name, status, top) {
    const s = this.stats?.[a.address] ?? {};
    const pane = a.pane ? panes().find((p) => p.pane === a.pane) : null;
    const tab = a.tab ? spaces().flatMap((sp) => sp.tabs).find((x) => x.id === a.tab) : null;
    // Its live helpers, at any depth, that end with it (menufacts.js: helpers, wipeHelpers).
    // Closing its pane leaves one started to outlive it running, with what's under that
    // one; terminal.kill (Wipe, Close on a sub-agent without a pane) ends them all.
    const kids = this.tree(terminals(), a.address);
    const byAddr = new Map(kids.map((k) => [k.t.address, k.t]));
    const stays = (k) => [k.t, ...k.up.map((x) => byAddr.get(x))].some((t) => t?.die_with_parent === false);
    const tally = (list) => {
      const sts = list.map((k) => kidStatus(k.t, this.listed ?? new Map()));
      return { count: sts.length, working: sts.filter((x) => x === "working").length, blocked: sts.filter((x) => x === "blocked").length };
    };
    const wipeHelpers = tally(kids);
    const helpers = pane ? tally(kids.filter((k) => !stays(k))) : wipeHelpers;
    const kind = menuKind(a.app ?? a.agent, a.program?.key);
    // Switch account: the kind's accounts (lookAccounts()) and the one it's on.
    const accounts = ACCOUNT_KINDS.has(kind) && this.accounts?.agents?.[kind] ? { agents: { [kind]: this.accounts.agents[kind] } } : null;
    const f = {
      address: a.address, name: name || a.address, pane: pane ? a.pane : null, tab: tab ? a.tab : null, space: a.space ?? null,
      tabName: tab?.named ? tab.name : null, tabPanes: tab ? Number(tab.panes ?? 1) : 0, paneName: paneOwnName(pane), program: a.program?.name ?? null,
      status, kind, pinned: Boolean(a.pinned), top, focused: Boolean(a.focused),
      remote: a.address.includes("/"),
      session: s.session ?? null, file: s.file ?? null, cwd: s.cwd ?? pane?.cwd ?? a.cwd ?? null, cmd: s.cmd ?? null,
      agyWipe: experimentOn(shared("workspaces.settings"), "antigravity-wipe"), agyFresh: s.fresh === true, pid: this.pids?.get(a.address)?.pid ?? null,
      helpers, wipeHelpers, facts: wipeLine(s),
      accounts, account: currentAccount(kind, this.accountsOn?.[a.address]),
    };
    f.switch = switchOffered(f, accounts) ? { known: switchKnown(f) } : null;
    return f;
  }

  // A right-click's menu. While the numbers are off nothing keeps this.stats current,
  // so that agent's records are read first (its conversation, for Fork, Copy conversation id, Wipe).
  // Whether its folder can take a pull request is asked now too (Open PR…, agentpr.js): git in a few
  // milliseconds, GitHub only for commits ahead of the base, and the menu waits 2 s at most for it. An
  // agent with no folder here opens at once. A press elsewhere in the list (another menu, a row) while
  // it waits drops it (menuAsk is the newest press's), and so does going to another pane or view, or
  // opening something over the layout (stayed()): it would come up over that and take the keyboard.
  // `at`: where the popup goes (the ⋯'s place, moreAt()); without one, at the pointer.
  // `press`: where the opening press was (window points): the popup's pointerRow() starts there,
  // and a menu that opens only after that read goes there, as the pointer may have moved on.
  menuAt(cx, a, name, status, top, at, press) {
    const one = numbersOn() ? [] : this.statAgents().filter((x) => x.address === a.address);
    const folder = agentFolder(a, panes(), terminals());
    const mine = this.menuAsk = (this.menuAsk ?? 0) + 1;
    if (!one.length && !folder) return this.openMenu(this.menuFacts(a, name, status, top), at, press);
    cx.spawn(async (cx) => {
      const look = folder ? lookForPr(folder, { exec, shared, setShared, focused, now: Date.now, pause: (ms) => new Promise((done) => cx.timer.after(ms, () => done())) }) : null;
      const [pr] = await Promise.all([look?.first.catch(() => null), one.length ? this.readStats(cx, one) : null]);
      if (this.menuAsk === mine && (!look || await look.stayed())) this.openMenu({ ...this.menuFacts(a, name, status, top), openPr: pr?.ok ? pr : null }, at ?? press, press);
      await look?.rest.catch(() => null); // GitHub's late answer is kept for the next press
    });
  }

  // press: where the press that opened it was (pointerRow()'s first place).
  openMenu(f, at, press = null) {
    openOverlay({ mod: "ws-agents", kind: "popup", width: 220, height: menuHeight(menuItems(f)), ...(at ? { at } : {}), props: { agentMenu: f, pointer: press } });
  }

  // The row's account mark: the account's label, small and dim like a machine's name, cut short.
  accountWord(t, address, label, quiet) {
    return div().id(`acct-${address}`).flex_none().max_w(76).truncate().text_size(10).text_color(t.dim)
      .when(!quiet, (el) => el.tooltip(`On the account ${label}`)).child(label);
  }

  // The hovered row's ⋯ (drawn like its pin): the same menu as a right-click, opened under
  // the button. Its press keeps the button's place (window points, as a popup's `at` wants);
  // Herdr keeps the popup inside the window. No place yet (not painted): at the pointer.
  // Drawn only while the row is hovered, like the pin: a click that comes in the same frame as
  // the pointer, before the ⋯ is drawn, lands on the row (known and accepted).
  more(t, id, open, row = null) {
    return this.quietTip(div()
      .id(id)
      .flex_none()
      .p(2)
      .rounded(4)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.moreBounds = e.bounds ?? null; this.morePress = pressAt(e); })
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.tipOff = id;
        open(cx, moreAt(this.moreBounds), this.morePress);
        this.moreBounds = null;
        cx.notify();
      }), id, "More", row)
      .child(svg("mods/ws-agents/dots.svg").size(13));
  }

  // A button that opens a popup beside itself (⋯, Sort, +), or a row's name under its right-click
  // menu: its tooltip goes once it's clicked (the click sets tipOff), so it doesn't sit over the
  // popup, and comes back once the pointer has left it.
  // `row`: the row it's in, whose right-click menu quiets it too.
  quietTip(el, id, text, row = null) {
    return el
      .when(this.tipOff !== id && (!row || this.tipOff !== row), (e) => e.tooltip(text))
      .on_hover((over, cx) => { if (!over && this.tipOff === id) { this.tipOff = null; cx.notify(); } });
  }

  // A row under a pointer that moves becomes the keys' row. pointerLast starts at the press that
  // opened the menu (props.pointer) and follows every move; a move at the same place as the last
  // one is no move (a resting pointer, or one re-sent with no movement), so it never takes the row.
  pointerRow(i, e, cx) {
    const here = pointKey(e?.position);
    if (here === undefined || here === this.pointerLast) return;
    const first = this.pointerLast === undefined;
    this.pointerLast = here;
    if (first) return; // no press known: the first move is only where it rests
    if (this.at !== i) { this.at = i; cx.notify(); }
  }

  // A menu item. Quick ones run here and the popup closes after (its tasks end when it
  // does); Send a message and Wipe open their own dialogs, Close asks first while it works.
  act(it, cx) {
    const p = props();
    const f = p.agentMenu;
    const done = () => closeOverlay(p.overlay);
    if (!it || this.busy || it.disabled) return;
    this.acting = it.id;
    switch (it.id) {
      case "peek":
        done();
        return run("terminal.peek", { terminal: f.address });
      case "send":
        done();
        return openOverlay({ mod: "ws-agents", kind: "dialog", modal: true, width: 460, height: 300, props: { send: f } });
      case "interrupt":
        return this.quick(cx, () => hc(["keys", f.address, "esc"]), "Couldn't interrupt it");
      case "compact":
        return this.quick(cx, () => hc(["send", f.address, "/compact"]), "Couldn't compact it");
      case "open-pr":
        done();
        // Changes' dialog, for the agent's own workspace (its card gets the pr: line).
        return openOverlay(prOverlay(f.openPr, workspaceFor(f.space, shared)));
      case "fork": {
        done();
        const argv = forkArgv(f);
        if (!argv) return;
        showTabs();
        return run("tab.new", { ...(f.space ? { space: f.space } : {}), name: `${f.tabName || f.program || "Agent"} fork`, ...(f.cwd ? { folder: f.cwd } : {}), argv });
      }
      case "handoff":
        done();
        return openOverlay({ mod: "ws-agents", kind: "dialog", modal: true, width: 580, height: 660, props: { handoff: f } });
      case "accounts": {
        // Its submenu, beside the item (the press's place), else where the menu was opened.
        const rows = accountRows(f, f.accounts);
        const at = sideAt(this.itemBounds) ?? p.pointer ?? null;
        return openOverlay({ mod: "ws-agents", kind: "popup", width: 230, height: accountsHeight(rows), ...(at ? { at } : {}), props: { accountMenu: f, parent: p.overlay } });
      }
      case "rename":
        done();
        // Herdr's own name prompt, for its pane where the tab holds others or the pane has a name (menufacts.js paneRenames()).
        return paneRenames(f) ? run("pane.rename", { pane: f.pane }) : run("tab.rename", { id: f.tab });
      case "pin":
        done();
        return run("terminal.pin", { terminal: f.address, pinned: !f.pinned });
      case "address":
        return this.quick(cx, () => exec("sh", ["-c", COPY, "sh", f.address]), "Couldn't copy the terminal id",
          () => notify({ title: "Terminal id copied", body: `${f.address}: hc read ${f.address}, hc send ${f.address} "…"`, level: "success", timeout: 2500 }));
      case "copy":
        return this.quick(cx, () => exec("sh", ["-c", COPY, "sh", f.session]), "Couldn't copy the conversation id",
          () => notify({ title: "Conversation id copied", body: f.session, level: "success", timeout: 2500 }));
      case "reply": {
        // Its last reply, whole, from its transcript (reply.js), as written: no terminal wraps, no prompt box.
        // Herdr's own clipboard (as Files' and Notes' Copy text), not COPY: a long reply is too big for one argument on Linux and Windows.
        let said = null, cut = false, gaveUp = false;
        return this.quick(cx, async (cx) => {
          const r = await node([`${appHome()}/mods/ws-agents/reply.js`, f.kind, f.file], { timeout: 15000 });
          if (r.code !== 0) return r;
          try { ({ text: said, cut, gaveUp } = JSON.parse(r.stdout)); } catch { return { code: 1, stderr: "its conversation couldn't be read" }; }
          if (said) cx.write_to_clipboard(said);
          return { code: 0 };
        }, "Couldn't copy the last reply", () => notify(said
          ? { title: cut ? "Last reply copied, cut short" : "Last reply copied", body: cut ? `Only its first ${String(REPLY_MAX).replace(/\B(?=(\d{3})+$)/g, ",")} characters: ${replyStart(said)}` : replyStart(said), level: "success", timeout: 2500 }
          : gaveUp ? { title: "No reply found", body: `Nothing ${f.name} said in the last 8 MB of its conversation: only tool calls since.`, level: "info", timeout: 3500 }
          : { title: "Nothing to copy yet", body: `${f.name} hasn't replied with any words yet.`, level: "info", timeout: 3000 }));
      }
      case "close": {
        done();
        const command = f.pane ? { name: "pane.close", args: { pane: f.pane } } : { name: "terminal.kill", args: { terminal: f.address } };
        if (!closeAsks(f)) return run(command.name, command.args);
        const own = f.status === "working" ? "It's working: closing it stops what it's doing."
          : f.status === "blocked" ? "It's waiting on you. Closing it ends it there." : "";
        const kids = helpersLine(f.helpers);
        return openOverlay({ mod: "confirm", kind: "dialog", width: 420, height: kids ? 196 : 176, props: {
          title: `Close ${f.name}?`,
          detail: [own, kids, "Its conversation stays in History."].filter(Boolean).join(" "),
          command } });
      }
      case "wipe":
        done();
        return openOverlay({ mod: "ws-agents", kind: "dialog", modal: true, width: 480, height: (f.kind === "agy" ? 410 : f.facts ? 288 : 268) + (helpersLine(f.wipeHelpers) ? 20 : 0), props: { wipe: f } });
    }
  }

  // Runs one quick step (hc, a shell line), then closes the popup; a toast says when it failed.
  quick(cx, step, failed, after) {
    const overlay = props().overlay;
    // The clicked row says so while it runs (hc send waits while a draft sits in the prompt).
    this.busy = this.acting ?? true;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await step(cx).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
      if (r?.code !== 0) notify({ title: failed, body: failure(r), level: "error" });
      else after?.();
      closeOverlay(overlay);
    });
  }

  agentMenu(t) {
    const f = props().agentMenu;
    const items = menuItems(f);
    return v_flex()
      .id("agent-menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % items.length;
        else if (e.key === "up") this.at = (this.at + items.length - 1) % items.length;
        else if (e.key === "enter" || (e.key === "right" && items[this.at]?.sub)) return this.act(items[this.at], cx);
        // Esc never comes here: Herdr's Esc closes a popup as its action overlay.close.
        else return;
        cx.notify();
      })
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(f.name))
      .children(items.map((it, i) => v_flex()
        .when(Boolean(it.sep), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
        .child(h_flex()
          .id(`am-${it.id}`)
          .h(31)
          .px(8)
          .gap(9)
          .rounded(7)
          .items_center()
          .text_color(it.danger ? t.blocked : it.disabled ? t.dim : t.foreground)
          .when(i === this.at, (el) => el.bg(t.selected))
          // The pointer moves the keys' row too, so one row is lit and Enter runs it (pointerRow());
          // no hover fill of its own, or a menu under a resting pointer would show two.
          .on_mouse_move((e, cx) => this.pointerRow(i, e, cx))
          // Where it was pressed: a submenu opens beside it (sideAt()).
          .on_mouse_down("left", (e) => { this.itemBounds = e.bounds ?? null; })
          .on_click((_e, cx) => this.act(it, cx))
          .when(Boolean(it.tip), (el) => el.tooltip(it.tip))
          .child(svg(it.icon).size(14).flex_none().text_color(it.danger ? t.blocked : it.disabled ? t.dim : t.muted))
          .child(div().flex_1().min_w(0).truncate().child(this.busy === it.id ? (BUSY_WORDS[it.id] ?? it.label) : it.label))
          .when(Boolean(it.hint), (el) => el.child(div().flex_none().when(Boolean(it.tip), (h) => h.max_w(100).truncate()).text_size(11).text_color(t.dim).child(it.hint)))
          .when(Boolean(it.sub), (el) => el.child(svg("mods/workspace-chrome/chevron-right.svg").size(12).flex_none().text_color(t.dim))))));
  }

  // Switch account's submenu: the agent's accounts, the current one checked, Manage accounts… last.
  // ← closes it (back to the menu, when Herdr keeps that open), Esc both.
  accountMenu(t) {
    const p = props();
    const f = p.accountMenu;
    const rows = accountRows(f, f.accounts);
    const title = { claude: "Claude", codex: "Codex", agy: "Antigravity" }[f.kind] ?? "Agent";
    return v_flex()
      .id("account-menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % rows.length;
        else if (e.key === "up") this.at = (this.at + rows.length - 1) % rows.length;
        else if (e.key === "enter") return this.actAccount(rows[this.at], cx);
        else if (e.key === "left") return closeOverlay(p.overlay);
        else return;
        cx.notify();
      })
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(`${title} accounts`))
      .children(rows.map((r, i) => v_flex()
        .when(Boolean(r.sep), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
        .child(h_flex()
          .id(`acm-${r.id}`)
          .h(31)
          .px(8)
          .gap(9)
          .rounded(7)
          .items_center()
          .text_color(r.disabled ? t.dim : t.foreground)
          .when(i === this.at, (el) => el.bg(t.selected))
          .on_mouse_move((e, cx) => this.pointerRow(i, e, cx))
          .on_click((_e, cx) => this.actAccount(r, cx))
          .child(div().size(14).flex_none().when(Boolean(r.current) || r.id === "manage", (el) => el.child(r.id === "manage"
            ? svg("mods/workspace-chrome/settings.svg").size(14).text_color(t.muted)
            : svg("mods/workspace-chrome/check.svg").size(14).text_color(t.foreground))))
          .child(div().flex_1().min_w(0).truncate().child(r.label))
          .when(Boolean(r.hint), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(r.hint))))));
  }

  // A pick in that submenu. The switch itself is the list copy's (doSwitch()): this one closes now.
  actAccount(r, cx) {
    const p = props();
    const f = p.accountMenu;
    if (!r || r.disabled) return;
    const closeAll = () => { closeOverlay(p.overlay); if (p.parent) closeOverlay(p.parent); };
    if (r.id === "manage") { closeAll(); return run("ws-switcher.settings/accounts", {}); }
    if (r.current) return closeAll();
    const now = Date.now();
    const id = `${f.address}-${now}`;
    const kept = Object.entries(shared(SWITCHES) ?? {}).filter(([, x]) => now - (x?.at ?? 0) < 600000);
    setShared(SWITCHES, { ...Object.fromEntries(kept), [id]: { f, to: r.account, label: r.label, state: "asked", at: now } });
    closeAll();
    const command = { name: `ws-agents.switch/${id}`, args: {} };
    if (!closeAsks(f)) return run(command.name, command.args);
    const kids = helpersLine(f.helpers);
    return openOverlay({ mod: "confirm", kind: "dialog", width: 420, height: kids ? 196 : 176, props: {
      title: `Switch ${f.name} to ${r.label}?`,
      detail: [switchAsk(f, r.label), kids].filter(Boolean).join(" "),
      command } });
  }

  // Esc on a dialog with something typed or changed (`unsaved`): the first press says
  // so (escLine()), the second closes; typing or clicking anything else resets it.
  // While a wipe runs (`locked`) it does nothing: closing then would leave it half done.
  // how: "esc" or "x" (the Close ×), for the line that asks.
  escClose(cx, unsaved, locked = false, how = "esc") {
    if (locked) return;
    if (unsaved && !this.escAsked) { this.escAsked = how; cx.notify(); return; }
    closeOverlay(props().overlay);
  }

  escLine(t) {
    return div().pt(8).text_size(11.5).text_color(t.working).child(this.escAsked === "x" ? "Click × again to close and drop what you typed." : "Press Esc again to close and drop what you typed.");
  }

  // The dialogs' Close ×, where their header said "Esc" (as the board's and presets' dialogs).
  // Its press doesn't reach the root's reset of a first ask, so a second click closes.
  closeX(t, id, action) {
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .child(svg("mods/workspace-chrome/x.svg").size(14));
  }

  // The dialogs' frame, title, buttons and error line, as the switcher's dialogs look.
  // enter: what Enter does (with ⌘ or Ctrl when `o.modEnter`); o.unsaved, o.locked: escClose().
  dialogFrame(t, id, title, enter, o = {}) {
    // Esc, and Cmd/Ctrl+W, reach a dialog as Herdr's actions, never as keys: claim them here.
    // A handler that returns without closing keeps the dialog open.
    const onClose = (_e, cx) => { cx.stop_propagation(); this.escClose(cx, o.unsaved?.(), o.locked?.()); };
    return v_flex().id(id).track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13)
      .on_action("overlay.close", onClose)
      .on_action("tab.close", onClose)
      .on_action("pane.close", onClose)
      .on_mouse_down("left", (_e, cx) => { if (this.escAsked) { this.escAsked = false; cx.notify(); } })
      .on_key_down((e, cx) => {
        // Herdr's Esc comes as overlay.close (above), never here.
        if (e.key === "enter" && enter && (!o.modEnter || e.modifiers?.platform || e.modifiers?.control)) enter(cx);
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().text_color(t.foreground).child(title))
        .child(this.closeX(t, `${id}-close`, (cx) => this.escClose(cx, o.unsaved?.(), o.locked?.(), "x"))));
  }

  // dead: drawn dimmed and does nothing (Cancel while a wipe runs).
  button(t, id, label, kind, action, dead = false) {
    const bg = kind === "danger" ? t.blocked : kind === "primary" ? t.solid : t.raised;
    const fg = kind === "danger" ? "#ffffff" : kind === "primary" ? t.solid_foreground : t.foreground;
    return h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(kind ? bg : t.input).bg(bg)
      .text_color(fg).text_size(12.5).font_medium()
      .when(!dead, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action))
      .when((this.busy && Boolean(kind)) || dead, (el) => el.opacity(0.5)).child(label);
  }

  // Send a message: typed into the agent's prompt and sent, without going to it.
  sendDialog(t) {
    const f = props().send;
    const modKey = window()?.platform === "macos" ? "⌘" : "Ctrl+";
    return this.dialogFrame(t, "agent-send", `Message ${f.name}`, (cx) => this.doSend(cx),
      { modEnter: true, unsaved: () => this.sendIn.value().trim() !== "" })
      .child(div().mt(14).flex_1().min_h(76).child(Textarea.new(this.sendIn).size_full().p(10).rounded(8).border_1().border_color(t.accent)
        .bg(t.background).text_size(12.5).text_color(t.foreground)))
      .child(div().pt(10).text_size(11.5).text_color(t.dim).child(this.busy
        ? "Sending… (if you left a draft in its prompt, it waits until that's sent or cleared)"
        : "Typed into its prompt and sent, as if you'd typed it there."))
      .when(Boolean(this.error), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).child(this.error)))
      .when(Boolean(this.escAsked), (el) => el.child(this.escLine(t)))
      .child(h_flex().pt(14).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(`${modKey}Enter sends`))
        .child(this.button(t, "agent-send-cancel", "Cancel", null, () => closeOverlay(props().overlay)))
        .child(this.button(t, "agent-send-go", this.busy ? "Sending…" : "Send", "primary", (_e, cx) => this.doSend(cx))));
  }

  doSend(cx) {
    const p = props();
    const text = this.sendIn.value().trim();
    if (this.busy) return;
    if (!text) { this.error = "Type what to tell it first."; cx.notify(); return; }
    this.busy = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await hc(["send", p.send.address, text]).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
      if (r.code === 0) return closeOverlay(p.overlay);
      this.busy = false;
      this.error = `Couldn't send it: ${failure(r)}`;
      cx.notify();
    });
  }

  // Hand off: starts a new agent or preset in the same space and folder with a reference
  // to this session (terminal id for hc read, transcript path when known, working folder).
  hoWorkspace(f) {
    const assigned = shared("workspaces.assigned") ?? {};
    return (f?.space && assigned[f.space]) || shared("workspaces.active") || null;
  }

  hoChoices(f) {
    return handoffChoices(presetsFor(this.hoWorkspace(f)), this.hoAgents ?? [], shared("new-menu.hidden") ?? []);
  }

  // The Provider chip picked for a preset (an agent choice), or null: Default, or no preset picked.
  hoProviderOf(choices, pick) {
    if (!this.hoProvider || pick?.kind !== "preset") return null;
    return providerChoices(choices, pick).find((c) => c.id === this.hoProvider) ?? null;
  }

  // Resets Model/Effort to whatever the newly picked agent or preset's own command sets (or the
  // agent a preset runs on instead: hoProvider).
  syncHoKnobs(f) {
    const choices = this.hoChoices(f);
    const pick = choices.find((c) => c.id === this.hoPick) ?? null;
    const k = knobsIn(choiceArgv(pick, this.hoProviderOf(choices, pick)));
    this.hoModel = k.model ?? null;
    this.hoEffort = k.effort ?? null;
    this.hoKnobEdited = false;
    this.hoModelIn?.set_value("");
    this.hoFindSet("");
  }

  // The mode chips: what was typed moves to the mode's own box, and an agent the person
  // didn't pick by hand follows the mode's first pick (modePick(): another model for a second opinion),
  // unless they set Model or Effort for the one picked: re-picking would drop that.
  setHoMode(f, mode) {
    const next = handoffMode(mode);
    if (next === this.hoMode) return;
    const typed = this.hoText.value();
    this.hoMode = next;
    this.hoText = this.hoTexts[next];
    this.hoText.set_value(typed);
    this.hoText.set_selected_range({ start: typed.length, end: typed.length });
    this.hoText.focus();
    if (!this.hoChosen && !this.hoKnobEdited) {
      const pick = modePick(next, this.hoChoices(f), f.kind);
      if (pick !== this.hoPick) { this.hoPick = pick; this.hoProvider = null; this.syncHoKnobs(f); }
    }
    this.error = null;
    this.escAsked = false;
  }

  hoModelState(f) {
    const choices = this.hoChoices(f);
    const pick = choices.find((c) => c.id === this.hoPick) ?? null;
    const provider = this.hoProviderOf(choices, pick);
    const program = pick ? commandProgram(choiceArgv(pick, provider)) : "";
    const knobs = KNOBS[program] ?? null;
    const models = knobs
      ? [...new Set([...knobs.models, ...(program === "codex" ? this.codexModels : []), ...(this.listed[program] ?? []), ...(this.hoModel ? [this.hoModel] : [])])]
      : [];
    return { pick, provider, program, knobs, models };
  }

  hoFindSet(text) {
    if (!this.hoFindIn) return;
    this.hoFindIn.set_value(text);
    this.hoFindIn.set_selected_range({ start: text.length, end: text.length });
    this.hoFindHi = 0;
    this.hoFindScroll?.scroll_to_item(0);
  }

  hoFindPick(r) {
    if (r.kind === "provider") return this.hoFindSet(`${r.provider}/`);
    this.hoModel = r.kind === "model" ? r.id : r.text;
    this.hoKnobEdited = true;
    this.hoFindSet("");
    this.hoFindIn.blur();
  }

  hoFindSubmit(f) {
    const { rows } = typeahead(this.hoModelState(f).models, this.hoFindIn.value());
    const r = rows[Math.min(this.hoFindHi, rows.length - 1)];
    if (r) this.hoFindPick(r);
  }

  hoFindKey(f, e, cx) {
    if (this.hoFocusedIn !== this.hoFindIn) return;
    const { rows } = typeahead(this.hoModelState(f).models, this.hoFindIn.value());
    const r = rows[Math.min(this.hoFindHi, rows.length - 1)];
    if (e.key === "down" || e.key === "up") {
      this.hoFindHi = Math.max(0, Math.min(rows.length - 1, Math.min(this.hoFindHi, rows.length - 1) + (e.key === "down" ? 1 : -1)));
      this.hoFindScroll.scroll_to_item(modelsDraw(rows, this.hoFindHi).at);
    } else if (e.key === "tab" && r && r.kind !== "typed") {
      this.hoFindSet(r.kind === "provider" ? `${r.provider}/` : r.id);
    } else return; // Esc comes as overlay.close: the dialog's handler closes the list first.
    cx.stop_propagation();
    cx.notify();
  }

  // Typeahead model box for providers with long lists (> SHORT_LIST, e.g. Pi and OpenCode).
  hoModelFind(t, f, models, model, who) {
    const open = this.hoFocusedIn === this.hoFindIn;
    const typed = this.hoFindIn.value();
    const { rows, words: marks, matches } = typeahead(models, typed);
    // At most MODELS_CEILING rows (modellistfacts.js), the highlighted one always; ↑ ↓ walk every one.
    const d = modelsDraw(rows, this.hoFindHi, typed), hi = d.hi;
    const W = 360;
    const box = h_flex().id("ho-find").w(W).h(26).relative()
      .on_key_down((e, cx) => this.hoFindKey(f, e, cx))
      .child(Input.new(this.hoFindIn).w_full().h(26).px(10).rounded(13).border_1().border_color(open ? t.accent : t.input).bg(t.background)
        .text_size(12).text_color(t.foreground))
      .when(!open && Boolean(model), (el) => el.child(div().id("ho-find-set").absolute().inset_0().rounded(13).bg(t.background).cursor_text()
        .on_click((_e, cx) => { this.hoFindIn.focus(); cx.notify(); })
        .child(h_flex().size_full().px(10).gap(6).items_center().rounded(13).border_1().border_color(t.accent).bg(t.selected)
          .text_size(12).text_color(t.foreground)
          .child(div().flex_1().min_w(0).truncate().child(model))
          .child(div().id("ho-find-clear").size(18).flex_none().flex().items_center().justify_center().rounded(9).text_color(t.dim).cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Back to Default")
            .on_click((_e, cx) => { cx.stop_propagation(); this.hoModel = null; this.hoKnobEdited = true; cx.notify(); }).child("×")))));
    const row = (r, i) => h_flex().id(`ho-find-${i}`).h(28).flex_none().px(8).gap(10).items_center().rounded(6).cursor_pointer()
      .when(i === hi, (el) => el.bg(t.hover))
      .text_size(12).text_color(i === hi || r.kind !== "model" ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.hoFindPick(r); cx.notify(); })
      .when(r.kind === "provider", (el) => el
        .child(div().flex_1().min_w(0).truncate().child(`${r.provider}/`))
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(`${r.count} models`)))
      .when(r.kind === "typed", (el) => el
        .child(div().flex_1().min_w(0).truncate().child(`Use “${r.text}” as typed`))
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(`not in ${who}'s list`)))
      .when(r.kind === "model", (el) => el
        .child(div().w(12).flex_none().text_size(11).text_color(t.accent).child(r.id === model ? "✓" : ""))
        .child(h_flex().flex_1().min_w(0).overflow_hidden()
          .children(markSegments(r.name, marks).map((g) => div().flex_none().when(g.on, (d) => d.text_color(t.foreground).font_semibold()).child(g.text))))
        .when(Boolean(r.provider), (d) => d.child(div().flex_none().text_size(11.5).text_color(t.dim).child(r.provider))));
    const providers = rows.filter((r) => r.kind === "provider").length;
    const count = !typed.trim() ? (providers ? `${models.length} models from ${providers} providers` : `${models.length} models`)
      : matches ? `${matches} match${matches === 1 ? "" : "es"}` : "No match";
    const list = v_flex().id("ho-find-list").w(W).mt(6).rounded(8).shadow_md().border_1().border_color(t.input).bg(t.popover).text_color(t.foreground)
      .on_scroll_wheel((_e, cx) => cx.stop_propagation())
      .child(v_flex().id("ho-find-rows").max_h(8 * 28 + 8).overflow_y_scrollbar().track_scroll(this.hoFindScroll).p(4)
        .children(d.rows.map(({ r, i }) => row(r, i)))
        .when(Boolean(d.more), (el) => el.child(h_flex().h(28).flex_none().px(8).items_center().text_size(12).text_color(t.dim).child(d.more))))
      .child(h_flex().h(24).flex_none().px(10).gap(12).items_center().border_t(1).border_color(t.border).text_size(11).text_color(t.dim)
        .child(div().flex_1().child(count))
        .child(div().flex_none().child("↑↓ move   ↵ pick   esc close")));
    return Popup.new("ho-find-popup", box).when(open, (el) => el.content(list));
  }

  handoffDialog(t) {
    const p = props();
    const f = p.handoff;
    const close = () => closeOverlay(p.overlay);
    const choices = this.hoChoices(f);
    const agentChoices = choices.filter((c) => c.kind === "agent");
    const presetChoices = choices.filter((c) => c.kind === "preset");
    const { pick, provider, program, knobs, models } = this.hoModelState(f);
    // A preset's Provider row: Default (its own command's agent), then the other installed agents.
    const providers = pick?.kind === "preset" ? providerChoices(choices, pick) : [];
    const ownProgram = pick?.kind === "preset" ? commandProgram(pick.command) : "";
    const allAgents = this.hoAgents ?? [];
    const activeSpace = spaces().find((s) => s.active);
    const spaceObj = spaces().find((s) => s.id === (f.space || activeSpace?.id));
    const folder = f.cwd || spaceObj?.folder || null;
    const modKey = window()?.platform === "macos" ? "⌘" : "Ctrl+";
    const section = (text) => div().flex_none().pt(10).pb(5).text_size(11.5).text_color(t.dim).child(text);
    const glyph = (a) => (a?.icon ? (a.tint ? svg(a.icon).text_color(t.foreground) : image(a.icon)).size(13).flex_none()
      : svg("mods/workspace-chrome/terminal.svg").size(13).flex_none().text_color(t.muted));
    const iconFor = (c) => glyph(c.kind === "agent"
      ? allAgents.find((a) => a.key === c.key)
      : allAgents.find((a) => a.key === commandProgram(c.command)));
    const chip = (c) => {
      const on = this.hoPick === c.id;
      return h_flex().id(`ho-${c.id}`).h(26).px(10).gap(6).flex_none().items_center().rounded(13).border_1()
        .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(12)
        .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .when(Boolean(c.tip), (el) => el.tooltip(c.tip))
        .on_click((_e, cx) => {
          if (this.hoPick !== c.id) {
            this.hoPick = c.id;
            this.hoChosen = true;
            this.hoProvider = null;
            this.syncHoKnobs(f);
          }
          this.error = null;
          cx.notify();
        })
        .child(iconFor(c)).child(c.name);
    };
    const knobChip = (id, label, on, action) => div().id(id).h(26).px(10).flex().items_center().rounded(13).border_1()
      .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(12)
      .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { action(); this.hoKnobEdited = true; cx.notify(); }).child(label);
    // The Provider chips (the Agent chips' look): picking one also counts as a pick by hand, so a mode
    // switch keeps it, and Model and Effort start again from that agent's own.
    const providerChip = (id, label, on, icon, value, tip) => h_flex().id(id).h(26).px(10).gap(6).flex_none().items_center().rounded(13).border_1()
      .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(12)
      .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => {
        if (this.busy) return;
        if (this.hoProvider !== value) {
          this.hoProvider = value;
          this.hoChosen = true;
          this.syncHoKnobs(f);
        }
        this.error = null;
        cx.notify();
      })
      .child(icon).child(label);
    const ownName = allAgents.find((a) => a.key === ownProgram)?.name ?? ownProgram;
    const providerName = allAgents.find((a) => a.key === program)?.name ?? program;
    const refMeta = [f.program || f.kind, `terminal ${f.address}`].filter(Boolean).join(" · ");
    // Anything typed or picked is lost on close: Esc asks once (escClose()). With the model
    // box's list open, Esc closes the list first (empty) and the dialog stays.
    const unsaved = () => this.hoText.value().trim() !== "" || this.hoChosen || this.hoProvider !== null || this.hoKnobEdited || this.hoMode !== "new-tab" || this.hoModelIn.value().trim() !== "";
    const second = this.hoMode === "second-opinion";
    // The mode chips (Hand off's Agent chips' look): New tab, or Second opinion (report back).
    const modeChip = (m) => {
      const on = this.hoMode === m.id;
      return div().id(`ho-mode-${m.id}`).h(26).px(10).flex().flex_none().items_center().rounded(13).border_1()
        .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(12)
        .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { if (!this.busy) this.setHoMode(f, m.id); cx.notify(); })
        .child(m.label);
    };
    // Esc, and Cmd/Ctrl+W, reach a dialog as Herdr's actions, never as keys: claim them here.
    const onClose = (_e, cx) => {
      cx.stop_propagation();
      if (this.hoFocusedIn === this.hoFindIn) { this.hoFocusedIn = null; this.hoFindSet(""); this.hoFindIn.blur(); this.handle.focus(); cx.notify(); return; }
      this.escClose(cx, unsaved(), this.busy);
    };
    return v_flex().id("agent-handoff").track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_action("overlay.close", onClose)
      .on_action("tab.close", onClose)
      .on_action("pane.close", onClose)
      .on_mouse_down("left", (_e, cx) => { if (this.escAsked) { this.escAsked = false; cx.notify(); } })
      .on_key_down((e, cx) => {
        // Herdr's Esc comes as overlay.close (above), never here.
        if (e.key === "enter" && (e.modifiers?.platform || e.modifiers?.control)) this.doHandoff(cx, Boolean(e.modifiers?.shift));
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().gap(10).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().child(`Hand off ${f.name}`))
        .child(this.closeX(t, "agent-handoff-close", (cx) => this.escClose(cx, unsaved(), this.busy, "x"))))
      .child(h_flex().flex_none().mt(10).gap(6).flex_wrap().children(HANDOFF_MODES.map(modeChip)))
      // Everything above Task keeps its height while it fits and scrolls once the Task box
      // would go under 140, so many agents or presets never squeeze it or push the buttons out.
      .child(v_flex().id("ho-top").flex_shrink_1().min_h(0).overflow_y_scrollbar()
      .child(v_flex().flex_none().mt(10).p(10).gap(3).rounded(8).bg(t.background).border_1().border_color(t.border).text_size(11.5)
        .child(h_flex().gap(8).items_center()
          .child(div().text_color(t.foreground).truncate().child(`Reference: ${refMeta}`))
          .child(div().flex_1())
          .child(div().flex_none().text_color(t.dim).font_family("JetBrains Mono").child(`hc read ${f.address}`)))
        .when(Boolean(f.file), (el) => el.child(div().text_color(t.muted).truncate().child(`Transcript: ${tilde(f.file)}`)))
        .when(Boolean(folder), (el) => el.child(div().text_color(t.dim).truncate().child(`Folder: ${tilde(folder)}`)))
        // What the mode does, in a line: where the helper runs and how its opinion comes back.
        .when(second, (el) => el.child(div().text_color(t.muted).child(`Starts read-only under ${f.name}, reviews its work and sends its opinion back to it (hc send ${f.address}).`))))
      .child(section("Agent"))
      .when(agentChoices.length > 0, (el) => el.child(h_flex().flex_none().gap(6).flex_wrap().children(agentChoices.map(chip))))
      .when(agentChoices.length === 0, (el) => el.child(div().id("handoff-agents-again").text_size(12).text_color(t.dim).cursor_pointer()
        .hover((s) => s.text_color(t.foreground)).tooltip("Click to look again")
        .on_click((_e, cx) => this.hoLookAgain(f, cx)).child(agentsCheckLine(this.hoCheck))))
      .when(presetChoices.length > 0, (el) => el
        .child(section("Presets"))
        .child(h_flex().flex_none().gap(6).flex_wrap().children(presetChoices.map(chip))))
      .when(providers.length > 0, (el) => el
        .child(section("Provider"))
        .child(h_flex().flex_none().gap(6).flex_wrap()
          .child(providerChip("ho-provider-default", ownName ? `Default (${ownName})` : "Default", !provider,
            glyph(allAgents.find((a) => a.key === ownProgram)), null, pick?.command ?? ""))
          .children(providers.map((c) => providerChip(`ho-provider-${c.key}`, c.name, provider?.id === c.id, iconFor(c), c.id,
            `Run ${pick.name}'s instructions on ${c.name} (${c.tip})`)))))
      .when(Boolean(knobs), (el) => el
        .child(section("Model"))
        .when(models.length > SHORT_LIST, (el) => el.child(h_flex().flex_none().gap(6).items_center()
          .child(knobChip("ho-model-default", "Default", !this.hoModel, () => { this.hoModel = null; }))
          .child(this.hoModelFind(t, f, models, this.hoModel, providerName))))
        .when(models.length <= SHORT_LIST, (el) => el.child(h_flex().flex_none().gap(6).flex_wrap().items_center()
          .child(knobChip("ho-model-default", program === "codex" && this.codexModels[0] ? `Default (${this.codexModels[0]})` : "Default", !this.hoModel, () => { this.hoModel = null; this.hoModelIn.set_value(""); }))
          .children(models.map((m) => knobChip(`ho-model-${m}`, m, this.hoModel === m, () => { this.hoModel = m; this.hoModelIn.set_value(""); })))
          .child(div().w(175).child(Input.new(this.hoModelIn).h(26).px(8).rounded(13).border_1().border_color(this.hoFocusedIn === this.hoModelIn ? t.accent : t.input).bg(t.background).text_size(11.5).text_color(t.foreground)))))
        .when(Boolean(knobs.effort), (el) => el
          .child(section("Effort"))
          .child(h_flex().flex_none().gap(6).flex_wrap()
            .child(knobChip("ho-effort-default", "Default", !this.hoEffort, () => { this.hoEffort = null; }))
            .children((knobs.effort?.levels ?? []).map((l) => knobChip(`ho-effort-${l}`, l, this.hoEffort === l, () => { this.hoEffort = l; })))))))
      .child(section(second
        ? (pick?.kind === "preset" ? "Focus (optional; sent with the reference, read-only rules and preset instructions)" : "Focus (optional; sent with the reference and read-only rules)")
        : pick?.kind === "preset"
          ? "Task (sent with reference; preset instructions included)"
          : "Task (sent with reference)"))
      .child(div().flex_1().min_h(140).child(Textarea.new(this.hoText).size_full().p(10).rounded(8).border_1().border_color(t.accent)
        .bg(t.background).text_size(12.5).text_color(t.foreground)))
      .when(Boolean(this.error), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).child(this.error)))
      .when(Boolean(this.escAsked), (el) => el.child(this.escLine(t)))
      .child(h_flex().pt(12).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(second ? `${modKey}Enter starts` : `${modKey}Enter sends · ⇧${modKey}Enter pre-fills`))
        .child(this.button(t, "agent-handoff-cancel", "Cancel", null, close, this.busy))
        // A helper that reports back has no prompt of yours to fill: no Pre-fill only there.
        .when(!second, (el) => el.child(this.button(t, "agent-handoff-prefill", "Pre-fill only", null, (_e, cx) => this.doHandoff(cx, true))
          .tooltip(`Start the agent and paste this into its prompt without sending (⇧${modKey}Enter)`)))
        .when(!second, (el) => el.child(this.button(t, "agent-handoff-go", "Start", "primary", (_e, cx) => this.doHandoff(cx, false))
          .tooltip(`Start the agent and send right away (${modKey}Enter)`)))
        // Its label changes while it starts: it keeps the wider one's width, so Cancel stays put.
        .when(second, (el) => el.child(this.button(t, "agent-handoff-go", v_flex().items_center()
          .child(div().child(this.busy ? "Starting…" : "Start second opinion"))
          .child(div().h(0).overflow_hidden().invisible().child(this.busy ? "Start second opinion" : "Starting…")), "primary", (_e, cx) => this.doHandoff(cx, false))
          .tooltip(`Start it under ${f.name}; it reports back there (${modKey}Enter)`))));
  }

  doHandoff(cx, prefill = false) {
    const p = props();
    const f = p.handoff;
    if (this.busy) return;
    if (this.hoMode === "second-opinion") return this.doSecondOpinion(cx);
    const choices = this.hoChoices(f);
    const choice = choices.find((c) => c.id === this.hoPick) ?? null;
    if (!choice) {
      if (!choices.length) this.hoLookAgain(f, cx);
      this.error = choices.length ? "Pick an agent or preset first." : agentsCheckLine(this.hoCheck, true);
      cx.notify();
      return;
    }
    const activeSpace = spaces().find((s) => s.active);
    const targetSpace = f.space || activeSpace?.id || null;
    const folder = f.cwd || spaces().find((s) => s.id === targetSpace)?.folder || null;
    const provider = this.hoProviderOf(choices, choice);
    const program = commandProgram(choiceArgv(choice, provider));
    const knobs = KNOBS[program] ?? null;
    const typedModel = this.hoModelIn?.value().trim() || "";
    const override = knobs && (this.hoKnobEdited || Boolean(typedModel))
      ? { knobs, model: typedModel || this.hoModel || "", effort: this.hoEffort || "" }
      : {};
    const launch = handoffLaunch(choice, f, this.hoText.value(), shared("workspaces.launcher") === true, { space: targetSpace, folder, prefill, platform: window()?.platform, ...override, ...(provider ? { provider } : {}) });
    if (!launch) {
      this.error = `Couldn't build a launch command for ${choiceLabel(choice, provider)}.`;
      cx.notify();
      return;
    }
    const { prefill: prefillText, ...tabArgs } = launch;
    const before = prefill ? terminals().map((t) => t.address) : null;
    showTabs();
    run("tab.new", tabArgs);
    if (prefill && prefillText) {
      setShared(PREFILL_KEY, { id: Date.now() + Math.random(), space: targetSpace, name: tabArgs.name, before, text: prefillText, at: Date.now() });
    }
    closeOverlay(p.overlay);
  }

  // Second opinion: the picked agent or preset as a helper under this agent (menufacts.js
  // secondOpinionLaunch(): hc run --bg --keep --parent <address>), in its folder and the person's
  // shell. The dialog stays, saying Starting…, until hc answers: closed with a toast when it started,
  // its error line when it didn't. Esc, × and Cancel wait meanwhile, for 20 seconds at most: then
  // the dialog lets go and says so, and a late start still gets its toast.
  doSecondOpinion(cx) {
    const p = props();
    const f = p.handoff;
    const choices = this.hoChoices(f);
    const choice = choices.find((c) => c.id === this.hoPick) ?? null;
    if (!choice) {
      if (!choices.length) this.hoLookAgain(f, cx);
      this.error = choices.length ? "Pick an agent or preset first." : agentsCheckLine(this.hoCheck, true);
      cx.notify();
      return;
    }
    const activeSpace = spaces().find((s) => s.active);
    const folder = f.cwd || spaces().find((s) => s.id === (f.space || activeSpace?.id))?.folder || null;
    const provider = this.hoProviderOf(choices, choice);
    const program = commandProgram(choiceArgv(choice, provider));
    const knobs = KNOBS[program] ?? null;
    const typedModel = this.hoModelIn?.value().trim() || "";
    const override = knobs && (this.hoKnobEdited || Boolean(typedModel))
      ? { knobs, model: typedModel || this.hoModel || "", effort: this.hoEffort || "" }
      : {};
    this.busy = true;
    this.error = null;
    this.escAsked = false;
    // Each press numbers its ask; the 20-second timer ends a wait still going, and an answer after it
    // (a late ask) only toasts.
    const ask = (this.soAsk = (this.soAsk ?? 0) + 1);
    cx.timer.after(20000, (cx) => {
      if (ask !== this.soAsk || !this.busy) return;
      this.soAsk++;
      this.busy = false;
      this.error = `hc didn't answer in 20 seconds. It may still start: look under ${f.name} in the Agents list before you try again.`;
      cx.notify();
    });
    cx.notify();
    cx.spawn(async (cx) => {
      if (!shellAsked && window()?.platform !== "windows") {
        shellAsked = true;
        try { const r = await exec("sh", ["-c", 'printf %s "$SHELL"']); if (r.code === 0 && r.stdout.trim().startsWith("/")) userShell = r.stdout.trim(); } catch { /* the default */ }
      }
      const taken = terminals().filter((x) => x.state === "live").map((x) => x.name).filter(Boolean);
      const launch = secondOpinionLaunch(choice, f, this.hoText.value(), shared("workspaces.launcher") === true,
        { folder, platform: window()?.platform, shell: userShell, taken, ...override, ...(provider ? { provider } : {}) });
      if (ask !== this.soAsk) return;
      if (!launch) {
        this.busy = false;
        this.error = `Couldn't build a launch command for ${choiceLabel(choice, provider)}.`;
        cx.notify();
        return;
      }
      const r = await hc(launch.args).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
      const late = ask !== this.soAsk;
      if (late && r?.code !== 0) return;
      if (r?.code !== 0) {
        this.busy = false;
        this.error = `Couldn't start it: ${failure(r)}`;
        cx.notify();
        return;
      }
      const addr = startedAddress(r.stdout);
      notify({ title: `Second opinion started under ${f.name}`, level: "success",
        body: `${choiceLabel(choice, provider)} reviews its work and sends its opinion back to it.`,
        ...(addr ? { action: { name: "terminal.peek", args: { terminal: addr } } } : {}) });
      if (!late) closeOverlay(p.overlay);
    });
  }

  // A Pre-fill that didn't paste: the task goes to the clipboard, so it's never lost, and a
  // toast says why and where it is.
  async prefillFailed(req, who, why) {
    const r = await exec("sh", ["-c", COPY, "sh", req.text]).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
    notify({ title: `Couldn't pre-fill ${who}`, level: "error",
      body: r?.code === 0 ? `${why} Your task is on the clipboard.` : `${why} Copying your task failed too: ${failure(r)}` });
  }

  // Finds the terminal just opened by a Pre-fill handoff, waits until the agent reports
  // idle, and pastes the reference + task into its prompt via bracketed paste without Enter.
  async runPrefill(req) {
    const sleep = (ms) => exec("sleep", [String(ms / 1000)]).catch(() => {});
    const before = new Set(req.before ?? []);
    let addr = null;
    const findEnd = Date.now() + 6000;
    while (!addr && Date.now() < findEnd) {
      const added = terminals().filter((t) => t.state === "live" && !before.has(t.address));
      const inSpace = req.space ? added.filter((t) => t.labels?.["herdr.space"] === req.space) : added;
      const pool = inSpace.length ? inSpace : added;
      const exact = pool.find((t) => req.name && String(t.labels?.where ?? "").endsWith(`/ ${req.name}`));
      addr = (exact ?? pool[0])?.address ?? null;
      if (!addr) await sleep(200);
    }
    if (!addr) return this.prefillFailed(req, req.name || "agent", "The new terminal wasn't found.");
    const readyEnd = Date.now() + 45000;
    let ready = false;
    while (Date.now() < readyEnd) {
      const live = terminals().find((t) => t.address === addr && t.state === "live");
      if (!live) return this.prefillFailed(req, req.name || addr, "Its terminal ended before it was ready.");
      const ag = agents().find((a) => a.address === addr);
      if (ag?.status === "idle") { ready = true; break; }
      await sleep(250);
    }
    if (!ready) return this.prefillFailed(req, req.name || addr, "It didn't report ready in time.");
    await sleep(350);
    const agNow = agents().find((a) => a.address === addr);
    if (!agNow || agNow.status !== "idle") return this.prefillFailed(req, req.name || addr, "It got busy before the task could be pasted.");
    const r = await exec("python3", [`${appHome()}/mods/ws-agents/prefill.py`, addr, req.text], { timeout: 15000 })
      .catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
    if (r.code !== 0) return this.prefillFailed(req, req.name || addr, `${failure(r).replace(/\.$/, "")}.`);
  }

  // Wipe: closes the agent and moves its conversation to the Trash (menufacts.js:
  // wipeTargets()), so History and its agent's own resume no longer find it. Antigravity's
  // shows which conversation it is (agywipe.js check), asks twice when the wipe takes more
  // than the note's own conversation, and goes through agywipe.js.
  wipeDialog(t) {
    const f = props().wipe;
    const targets = wipeTargets(f);
    const working = f.status === "working" ? "; it's working, so this also stops what it's doing" : "";
    const helpers = helpersLine(f.wipeHelpers) ? ` ${helpersLine(f.wipeHelpers)}` : "";
    if (f.kind !== "agy") {
      return this.dialogFrame(t, "agent-wipe", `Wipe ${f.name}?`, (cx) => this.doWipe(cx), { locked: () => this.busy })
        .child(div().pt(12).text_color(t.muted).child(`Closes it and moves its conversation to the ${trashName()}. History won't list it and it can't be resumed${working}.${helpers}`))
        // Which conversation it is, as Antigravity's box shows it: the row's name, its model and
        // context (statfacts.js wipeLine()), the file (whole on hover).
        .child(v_flex().id("agent-wipe-file").mt(12).p(10).gap(3).rounded(8).bg(t.background).border_1().border_color(t.border).text_size(11.5).tooltip(tilde(targets[0]))
          .child(div().text_size(12.5).text_color(t.foreground).truncate().child(`“${f.name}”`))
          .when(Boolean(f.facts), (el) => el.child(div().text_color(t.muted).truncate().child(f.facts)))
          .child(div().text_color(t.dim).truncate().child(tilde(targets[0]))))
        .when(Boolean(this.error), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).child(this.error)))
        .child(div().flex_1())
        .child(h_flex().pt(14).gap(8).justify_end()
          .child(this.button(t, "agent-wipe-cancel", "Cancel", null, () => closeOverlay(props().overlay), this.busy))
          .child(this.button(t, "agent-wipe-go", this.busy ? "Wiping…" : "Wipe", "danger", (_e, cx) => this.doWipe(cx))));
    }
    const c = this.agyCheck;
    const kids = c ? c.tree.length - 1 : 0;
    const facts = c
      ? v_flex().mt(12).p(10).gap(3).rounded(8).bg(t.background).border_1().border_color(t.border).text_size(11.5)
        .child(div().text_size(12.5).text_color(t.foreground).truncate().child(c.title || c.preview ? `“${c.title || c.preview}”` : "Untitled conversation"))
        .child(div().text_color(t.muted).truncate().child([c.last ? `Last active ${dayTime(c.last)}` : "", kids ? `${kids} sub-agent conversation${kids === 1 ? "" : "s"} with it` : ""].filter(Boolean).join(" · ") || "Never used"))
        .child(div().text_color(t.dim).truncate().child(c.root))
      : div().mt(12).text_size(11.5).text_color(t.dim).child(this.agyLooking ? "Looking up the conversation…" : "");
    const others = c?.running ? "Another Antigravity is running: nothing changes until every Antigravity has closed, then it finishes on its own (History hides it meanwhile)."
      : c && c.running == null ? "It can't tell whether another Antigravity runs (ps didn't answer): nothing changes until it can, then it finishes on its own." : "";
    const ask = this.agyConfirm && c ? [
      c.confirm.includes("note") ? `This tab's note names one of its sub-agents (${c.id.slice(0, 8)}…), so the wipe takes the whole conversation it belongs to.` : "",
      `It takes ${c.tree.length} conversations: this one and ${kids === 1 ? "its sub-agent" : `its ${kids} sub-agents`}${c.subs?.length ? ` (${c.subs.map((x) => x.title ? `“${x.title}”` : x.id.slice(0, 8)).join(", ")}${kids > c.subs.length ? ", …" : ""})` : ""}. Press Wipe all ${c.tree.length} to go on.`,
    ].filter(Boolean).join(" ") : "";
    const go = this.busy ? "Wiping…" : this.agyClosed ? "Try again" : this.agyConfirm && c ? `Wipe all ${c.tree.length}` : "Wipe";
    return this.dialogFrame(t, "agent-wipe", `Wipe ${f.name}?`, (cx) => this.doWipe(cx), { locked: () => this.busy })
      .child(div().pt(12).text_color(t.muted).child(`${f.address ? "Closes it, takes" : "Takes"} this conversation out of Antigravity's own lists and moves its files into ~/.herdr/trash, so History and /resume won't show it${working}.${helpers} Experimental: what it removes is kept there too, and Put it back on the toast after it undoes it.`))
      .child(facts)
      .when(Boolean(ask) && !this.error, (el) => el.child(div().pt(8).text_size(11.5).text_color(t.ansi3).child(ask)))
      .when(Boolean(others) && !this.error && !ask, (el) => el.child(div().pt(8).text_size(11.5).text_color(t.muted).child(others)))
      .when(Boolean(this.hint) && !this.error, (el) => el.child(div().pt(8).text_size(11.5).text_color(t.muted).child(this.hint)))
      .when(Boolean(this.error), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).child(this.error)))
      .child(div().flex_1())
      .child(h_flex().pt(14).gap(8).justify_end()
        .child(this.button(t, "agent-wipe-cancel", this.agyClosed ? "Close" : "Cancel", null, () => closeOverlay(props().overlay), this.busy))
        .child(this.button(t, "agent-wipe-go", go, "danger", (_e, cx) => this.doWipe(cx))));
  }

  // agywipe.js check for the dialog: the conversation's root, title, last use and sub-agents,
  // or why it can't be wiped (then Wipe does nothing).
  // Put it back (ws-agents.restore/<backup folder name>, from a wipe's toast or its bell row): agywipe.js
  // restore, with the outcome in shared RESTORES for the toast and the bell (listfacts.js restoreOutcome()),
  // and a "Put back" toast when it's done. Every list copy gets the command: the first marks it running,
  // so the others leave it.
  async restore(tail) {
    const key = restoreKey(tail);
    if (!key) return;
    const cur = (shared(RESTORES) ?? {})[key];
    const d = Date.now() - (cur?.at ?? 0);
    if (cur?.state === "running" && d >= 0 && d < 120000) return;
    const put = (v) => {
      const now = Date.now();
      const kept = Object.entries(shared(RESTORES) ?? {}).filter(([, x]) => now - (x?.at ?? 0) < 86400000);
      setShared(RESTORES, { ...Object.fromEntries(kept), [key]: { ...v, at: now } });
    };
    put({ state: "running", why: null, again: false, title: cur?.title ?? null });
    const backup = `${home()}/.herdr/trash/${key}`;
    let m = null;
    try { m = JSON.parse(await readTextFile(`${backup}/manifest.json`)); } catch { m = null; }
    const title = m?.title || cur?.title || "the conversation";
    const r = await node([`${appHome()}/mods/ws-agents/agywipe.js`, "restore", home(), backup], { timeout: 60000, once: true });
    const o = restoreOutcome(r, Boolean(m?.restored));
    put({ ...o, title });
    // A click on it opens History at that conversation (the switcher's history-at), while History is on.
    const opens = o.state === "done" && !o.why ? opensAt(m?.root, UNDO_WS.get(key) ?? null) : null;
    if (o.state === "done" && !o.why) notify({ title: `Put back “${title}”`, level: "success", body: "In Antigravity and History again.", ...(opens ? { action: { name: opens } } : {}) });
  }

  // Hand off's installed agents, refreshed in the background. A press on the empty Agent row or on
  // Start asks again once it has looked for 5 s (lookStuck()); an older ask's late answer is ignored.
  hoLookUp(f, cx) {
    const ask = (this.hoAsk = (this.hoAsk ?? 0) + 1);
    this.hoAskedAt = Date.now();
    this.hoLooking = true;
    cx.spawn(async (cx) => {
      const known = await knownAgents().catch(() => null);
      if (ask !== this.hoAsk) return;
      this.hoLooking = false;
      // What the Agent row says while it has none to offer (agentsCheckLine()).
      this.hoCheck = known ? { checked: true } : { failed: true };
      if (known) {
        this.hoAgents = known;
        if (!this.hoChosen) {
          this.hoPick = modePick(this.hoMode, this.hoChoices(f), f.kind);
          this.hoProvider = null;
          this.syncHoKnobs(f);
        }
      }
      cx.notify();
    });
  }

  // With no agent to offer: a press asks again, unless an ask under 5 s old is still going.
  hoLookAgain(f, cx) {
    if (this.hoLooking && !lookStuck(this.hoAskedAt)) return false;
    this.hoCheck = {};
    this.hoLookUp(f, cx);
    cx.notify();
    return true;
  }

  // A press on Wipe starts it again once it has looked for 5 s (lookStuck()); an older look's
  // late answer is ignored.
  agyLookUp(f, cx) {
    const ask = (this.agyAsk = (this.agyAsk ?? 0) + 1);
    this.agyAskedAt = Date.now();
    this.agyCheck = null;
    this.agyLooking = true;
    cx.spawn(async (cx) => {
      const r = await agywipe(["check", home(), agyDir(f) ?? "", f.session ?? "", ...(f.pid ? [String(f.pid)] : [])], 30000);
      if (ask !== this.agyAsk) return;
      this.agyLooking = false;
      this.hint = null;
      if (r.code !== 0 || !r.out) this.error = `Can't wipe it: ${String(r.stderr ?? "").trim().split("\n").pop() || "agywipe.js failed"}.`;
      else if (r.out.problems?.length) this.error = `Can't wipe it: ${r.out.problems.join("; ")}.`;
      else this.agyCheck = r.out;
      cx.notify();
    });
  }

  doWipe(cx) {
    const p = props();
    const f = p.wipe;
    const targets = wipeTargets(f);
    if (this.busy || !targets.length) return;
    if (f.kind === "agy") {
      if (!this.agyCheck) {
        if (this.agyLooking) {
          const stuck = lookStuck(this.agyAskedAt);
          if (stuck) this.agyLookUp(f, cx);
          this.hint = stuck ? "Looking it up again…" : "Still looking up the conversation: Wipe works once it's shown.";
          cx.notify();
        }
        return;
      }
      // More than the note's own conversation: the first press asks.
      if (!this.agyClosed && this.agyCheck.confirm?.length && !this.agyConfirm) { this.agyConfirm = true; cx.notify(); return; }
    }
    this.busy = true;
    this.error = null;
    cx.notify();
    const running = () => terminals().some((x) => x.address === f.address && x.state === "live");
    cx.spawn(async (cx) => {
      try {
        if (f.kind === "agy") return await this.doWipeAgy(p, f, running, cx);
        // Ended first, so it can't write to its transcript again.
        if (running()) run("terminal.kill", { terminal: f.address });
        for (let i = 0; i < 40 && running(); i++) await exec("sleep", ["0.15"]);
        if (running()) throw new Error("it's still running");
        if (f.pane && panes().some((x) => x.pane === f.pane)) run("pane.close", { pane: f.pane });
        const r = await exec("sh", ["-c", TRASH, "sh", `${home()}/.herdr/trash`, ...targets]);
        // What the Mac's part for phones kept of it goes too, whether Phone is on or off.
        const kept = await node([`${appHome()}/mods/ws-history/forget.js`, `${home()}/.herdr/phone/history`, `${f.kind}/${f.session}`]);
        if (r.code !== 0) throw new Error(String(r.stderr ?? "").trim() || `moving it to the ${trashName()} failed`);
        if (kept.code !== 0) throw new Error(`it's in the ${trashName()}, but what your phone's part kept of it in ~/.herdr/phone/history couldn't be deleted (${String(kept.stderr ?? "").trim() || `code ${kept.code}`})`);
        const elsewhere = String(r.stdout ?? "").split("\n").map((l) => l.trim()).find((l) => l && l !== "Trash");
        notify({ title: `Wiped ${f.name}`, body: elsewhere ? `Its conversation is in ${tilde(elsewhere)}.` : `Its conversation is in the ${trashName()}.`, level: "success" });
        closeOverlay(p.overlay);
      } catch (e) {
        this.busy = false;
        this.error = `Couldn't wipe it: ${e?.message ?? e}`;
        cx.notify();
      }
    });
  }

  // Antigravity: checked again before it's closed (nothing is closed when that fails),
  // then closed, then agywipe.js wipes once its processes (the family the check found)
  // have ended. What each outcome says is what happened: a failure after the close keeps
  // the dialog open with it, and Try again runs what the minute retry runs (`pending`),
  // or the wipe again when nothing was recorded.
  async doWipeAgy(p, f, running, cx) {
    const stop = (msg, last) => { this.busy = false; this.error = msg; this.agyLast = last; cx.notify(); };
    // Turned off in Settings > Experimental since the menu opened: nothing happens.
    if (!this.agyClosed && !experimentOn(shared("workspaces.settings"), "antigravity-wipe")) return stop("Nothing was changed: \"Wipe Antigravity conversations\" was turned off in Settings > Experimental.");
    const dir = agyDir(f);
    const title = this.agyCheck.title || this.agyCheck.preview || "the conversation";
    if (this.agyClosed && this.agyLast !== "refused") {
      const r = await agywipe(["pending", home()], 120000);
      const o = r.out;
      if (r.code !== 0 || !o) return stop(`It didn't run: ${String(r.stderr ?? "").trim().split("\n").pop() || `agywipe.js ended with ${r.code}`}. It tries again each minute.`, "failed");
      if (o.busy) return stop("Another wipe is running right now; try again in a moment.", "failed");
      pendingToasts(o);
      const root = this.agyCheck.root;
      const e = o.entries?.[root];
      if (o.cleaned?.some((x) => x.id === root) || e?.done) return closeOverlay(p.overlay);
      if (o.gaveUp?.some((x) => x.id === root)) return closeOverlay(p.overlay);
      if (o.left?.includes(root) && !e?.error) {
        notify({ title: `Wiped “${title}”, to finish later`, level: "success", body: `Nothing has changed yet: it finishes once every Antigravity has closed, and History hides “${title}” meanwhile.` });
        return closeOverlay(p.overlay);
      }
      if (!e) { notify({ title: `${f.name}: nothing left to do`, level: "success", body: `“${title}” isn't waiting to be wiped any more.` }); return closeOverlay(p.overlay); }
      return stop(`It still didn't finish: ${e.error ?? "it's waiting"}. It tries again each minute while no Antigravity runs, and says if it gives up.`, "failed");
    }
    // Its program now (it may have changed since the menu opened).
    // 3 s at most (as History's Wipe asks it): the dialog can't be closed while it waits.
    const got = f.address ? await exec("hc", ["get", f.address, "--json"], { timeout: 3000 }).catch(() => null) : null;
    let pid = f.pid;
    try { pid = JSON.parse(got?.stdout ?? "")?.foreground?.pid ?? pid; } catch { /* the menu's */ }
    let family = this.agyFamily ?? [];
    if (!this.agyClosed) {
      const c = await agywipe(["check", home(), dir, f.session, ...(pid ? [String(pid)] : [])], 30000);
      if (c.code !== 0 || !c.out) return stop(`Nothing was changed: ${String(c.stderr ?? "").trim().split("\n").pop() || "agywipe.js failed"}.`);
      if (c.out.problems?.length) return stop(`Nothing was changed: ${c.out.problems.join("; ")}.`);
      if (c.out.root !== this.agyCheck.root || c.out.tree.length !== this.agyCheck.tree.length) return stop("Nothing was changed: its conversation changed since this opened. Open Wipe again.");
      family = this.agyFamily = c.out.family ?? [];
      if (running()) run("terminal.kill", { terminal: f.address });
      for (let i = 0; i < 40 && running(); i++) await exec("sleep", ["0.15"]);
      if (running()) return stop("Nothing was changed: it's still running.");
      if (f.pane && panes().some((x) => x.pane === f.pane)) run("pane.close", { pane: f.pane });
      this.agyClosed = true;
    }
    const r = await agywipe(["wipe", home(), dir, f.session, String(pid ?? "-"), family.join(",")], 90000);
    const o = r.out;
    if (o?.state === "done") {
      const kids = o.tree.length - 1;
      notify(withUndo({ title: `Wiped “${title}”`, level: "success",
        body: `Gone from Antigravity and History${kids ? `, with its ${kids === 1 ? "sub-agent conversation" : `${kids} sub-agent conversations`}` : ""}.` }, o.backup, wsOfSpace(f.space), o.root ?? this.agyCheck?.root));
      return closeOverlay(p.overlay);
    }
    if (o?.state === "pending") {
      const why = o.why === "closing" ? "Its Antigravity is still closing" : o.why === "unknown" ? "It can't tell whether another Antigravity runs (ps didn't answer)" : "Another Antigravity is running";
      notify({ title: `Wiped “${title}”, to finish later`, level: "success",
        body: `${why}, so nothing has changed yet: History hides “${title}” now, and it leaves Antigravity's lists once that's over.` });
      return closeOverlay(p.overlay);
    }
    if (o?.state === "refused") return stop(`It was closed, but nothing was wiped: ${o.error}.`, "refused");
    if (o?.stage === "record") return stop(`It was closed, but nothing was wiped: the wipe couldn't be recorded (${o.error}). Antigravity's lists weren't changed.`, "refused");
    if (o?.stage === "move") return stop(`It's out of Antigravity's lists, but some of its files weren't moved: ${o.error}. What it removed from the lists is in ${tilde(o.backup)}.`, "failed");
    const parts = o ? changedWords(o.changed) : "Antigravity's lists may be partly changed";
    const why = o?.error ?? (String(r.stderr ?? "").trim().split("\n").pop() || `agywipe.js ended with ${r.code}`);
    const backup = o?.backup ? ` A copy of them and what it removed are in ${tilde(o.backup)}.` : " Any copy is in ~/.herdr/trash.";
    const retry = o?.backup ? " It tries again each minute while no Antigravity runs, and says if it gives up." : "";
    return stop(`It was closed, but the wipe didn't finish: ${why}. ${parts}, and its files weren't moved.${backup}${retry}`, o ? "failed" : "unknown");
  }

  sortMenu(t) {
    const on = sortOf().id;
    const pick = (s) => { setShared("agents.sort", s.id); closeOverlay(props().overlay); };
    return v_flex()
      .id("sort-menu")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "down" || e.key === "up") this.at = (this.at + (e.key === "down" ? 1 : SORTS.length - 1)) % SORTS.length;
        else if (e.key === "enter") return pick(SORTS[this.at]);
        else return;
        cx.notify();
      })
      .w_full()
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).child("Sort agents"))
      .children(SORTS.map((s) => h_flex()
        .id(`sort-${s.id}`)
        .h(31)
        .px(8)
        .gap(9)
        .rounded(7)
        .items_center()
        .text_color(t.foreground)
        .when(SORTS[this.at] === s, (el) => el.bg(t.selected))
        .on_mouse_move((e, cx) => this.pointerRow(SORTS.indexOf(s), e, cx))
        .on_click(() => pick(s))
        .child(svg(`mods/workspace-chrome/${s.icon}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().child(sortLabel(s)))
        .when(s.id === on, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(14).flex_none().text_color(t.foreground)))));
  }

  peek(addr) {
    run("terminal.peek", { terminal: addr });
  }

  // Drag an agent (expanded list only): a left press on its row, then 6 px with the button held, starts
  // a drag (shared "workspaces.drag", kind "agent") and ws-tabs' drag overlay, which drops it beside a
  // pane or as a tab (dragfacts.js; a helper with no pane gets one, one with a pane moves). The row's
  // click doesn't run for that press, and the row dims while it's dragged.
  pressRow(e, what) {
    this.menuAsk = (this.menuAsk ?? 0) + 1; // a menu still waiting on GitHub doesn't open over this
    if (narrow()) return;
    this.suppressClickUntil = 0;
    this.dragPress = { x: e.position.x, y: e.position.y, what };
  }
  dragMove(e) {
    const press = this.dragPress;
    if (!press) return;
    // No button held: the release was outside the window. Nothing is suppressed, and a drag that
    // started is over (cleared here when the overlay missed it).
    if (e.pressed_button !== "left") {
      this.dragPress = null;
      this.suppressClickUntil = 0;
      if (press.dragging && shared(DRAG)?.id === press.dragging) setShared(DRAG, null);
      return;
    }
    if (press.dragging || !farEnough(press, e.position, settings().zoom || 1, "agent")) return;
    const pane = panes().find((p) => p.terminal === press.what.terminal);
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    press.dragging = id;
    setShared(DRAG, { id, kind: "agent", terminal: press.what.terminal, paneId: pane?.pane ?? null, tabId: pane?.tab ?? null,
      machine: press.what.terminal.includes("/") ? press.what.terminal.split("/")[0] : null,
      label: press.what.label, icon: press.what.icon, tint: press.what.tint, pos: toPoint(e.position, settings().zoom || 1), at: Date.now() });
    openOverlay({ mod: "ws-tabs", kind: "window", frame: "none", width: 1, height: 1, at: { x: 0, y: 0 }, props: { dragOverlay: id } });
  }
  dragUp(cx) {
    const press = this.dragPress;
    this.dragPress = null;
    if (!press?.dragging) return;
    // The release after a drag isn't a click on the row; the overlay cleared the drag (if it missed the
    // release, it's cleared here a moment later).
    this.suppressClickUntil = Date.now() + 250;
    cx.timer.after(150, () => { if (shared(DRAG)?.id === press.dragging) setShared(DRAG, null); });
  }
  // While a drag is under way, and for 250 ms after its release, a click on a row is that drag's.
  clickSuppressed() { return Boolean(this.dragPress?.dragging) || Date.now() < (this.suppressClickUntil ?? 0); }
  dragging(addr) { return shared(DRAG)?.kind === "agent" && shared(DRAG)?.terminal === addr; }

  // A click on a sub-agent: to its pane, or without one it gets a tab in its
  // parent's space (no peek first). Cmd-click (Ctrl elsewhere) peeks instead.
  open(k, root, e) {
    showTabs();
    if (this.listed.has(k.address)) return run("pane.focus", { terminal: k.address });
    if (e?.modifiers?.platform || e?.modifiers?.control) return this.peek(k.address);
    // A second click while the tab is being made would only toast "in progress".
    const now = Date.now();
    if (now - (this.keeping?.get(k.address) ?? 0) < 1500) return;
    (this.keeping ??= new Map()).set(k.address, now);
    // A pane stays on its terminal's machine (terminal.keep refuses another one's space, Herdr 0.1.17).
    const machine = k.address?.includes("/") ? k.address.split("/")[0] : null;
    const allSpaces = spaces();
    const rootSpace = root ? allSpaces.find((s) => s.id === root.space) : null;
    const target = (rootSpace && (rootSpace.machine ?? null) === machine) ? rootSpace
      : allSpaces.find((s) => s.active && (s.machine ?? null) === machine)
      ?? allSpaces.find((s) => (s.machine ?? null) === machine);
    if (!target) return this.peek(k.address);
    if (!target.active) {
      if (rootSpace === target && root) run("pane.focus", { terminal: root.address });
      else run("space.select", { id: target.id });
    }
    run("terminal.keep", { terminal: k.address });
  }

  // Live sub-agents of `addr`, depth first, each with the tree lines in front of it
  // and the sub-agents above it (`up`, nearest last), so folding one hides its own.
  // `order` (render()'s: Priority's, else newest first) sorts each parent's own helpers, at every depth;
  // without it they come as terminals() lists them.
  tree(all, addr, lead = [], up = [], order = null) {
    const live = all.filter((k) => k.parent === addr && k.state === "live");
    const kids = order ? order(live) : live;
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [
        { t: k, lines: [...lead, last ? "└" : "├"], up },
        ...this.tree(all, k.address, [...lead, last ? "" : "│"], [...up, k.address], order),
      ];
    });
  }

  // The fold chevron of a row with sub-agents (`subs`, every one under it); folded,
  // the count too, colored by the most urgent one, and a "!" when one waits on you.
  fold(t, addr, subs) {
    const sts = subs.map((s) => kidStatus(s.t, this.listed));
    const top = sts.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);
    const open = !this.folded.has(addr);
    return div()
      .id(`fold-${addr}`)
      .h(22)
      .min_w(22)
      .px(4)
      .gap(3)
      .flex()
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(5)
      .text_size(11)
      .text_color(open ? t.dim : (t[top] ?? t.dim))
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()) // never the start of a row's drag
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.toggleFold(addr, cx);
      })
      .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none())
      .when(!open, (el) => el.child(String(subs.length)))
      // A helper waiting on you says so by more than the number's colour: the "!" a folded heading has.
      .when(!open && top === "blocked", (el) => el.child(this.status(t, { status: "blocked" }, true)));
  }

  toggleFold(addr, cx) {
    if (this.folded.has(addr)) { this.folded.delete(addr); delete this.foldSeen[addr]; }
    else { this.folded.add(addr); this.foldSeen[addr] = Date.now(); }
    this.saveFolds(this.foldSeen);
    cx.notify();
  }

  // Drops the folds of terminals and spaces gone for a day (listfacts.js), once the list has
  // something in it.
  pruneFolds(all, list, now) {
    if (!list.length || !this.folded.size) return;
    const listed = new Set([...all.filter((k) => k.state === "live").map((k) => k.address), ...list.map((a) => `sp-${a.space}`)]);
    this.saveFolds(keptFolds(this.foldSeen, listed, now));
  }

  saveFolds(kept) {
    const s = JSON.stringify(kept);
    if (s === this.foldsSaved) return;
    this.foldSeen = kept;
    this.folded = new Set(Object.keys(kept));
    this.foldsSaved = s;
    if (Object.keys(kept).length) localStorage.setItem("folds", s);
    else localStorage.removeItem("folds");
  }

  // A stat line's column reports its width; too narrow for the whole line (statWidth),
  // the line drops the meter and keeps the model and the % (statLine's `short`).
  // In the layout's px, as statWidth() counts: on_size_change gives window px, so it's divided by the zoom.
  measured(el, id) {
    return el.on_size_change((size, cx) => {
      const w = Math.round(size.width / (Number(settings()?.zoom) || 1));
      if (this.widths.get(id) === w) return;
      this.widths.set(id, w);
      cx.notify();
    });
  }

  // What a row's second line holds at its width (branchfacts.js lineFit()): the branch's most px (0: it
  // went) and whether the meter stays. The branch gives way first, then the meter.
  fit(id, s, branch, project = null, keep = false) {
    return lineParts(this.widths.get(id) ?? null, s ? statWidth(s) : 0, project, branch, keep);
  }

  // The project an agent's row names (branchfacts.js projectOf(): its folder's, or its worktree's repo's), from
  // ws-spaces' list (shared "workspaces.projects"), only in a workspace of two projects or more; null otherwise.
  projectFor(address) {
    const list = this.projectsNow;
    if (!list) return null;
    const folder = this.folderOf?.get(address) ?? null;
    return projectOf(folder, folder ? this.gitOf.get(folder)?.repo ?? null : null, list);
  }

  // The branch each of the shown workspace's agents shows (branchfacts.js shownBranches()): its
  // top-level agents `inWs` and every helper in their trees, each in its pane's live folder (`ps`,
  // panes()), else its terminal's cwd. Another machine's agents are left out. A folder not read yet
  // is queued (queueGit()); its agents count once it's read. A folder read as no repo is read again
  // only when something says it may have changed (recheckFolders()), never on a clock.
  branchesFor(inWs, all, ps, cx) {
    const paneAt = new Map(ps.map((p) => [p.pane, p]));
    const cwdOf = new Map(all.map((k) => [k.address, k.cwd]));
    const folders = new Map();
    const seen = new Map();
    for (const a of inWs) {
      for (const x of [a, ...this.tree(all, a.address).map((s) => s.t)]) {
        if (folders.has(x.address) || x.address.includes("/")) continue;
        const pane = x.pane ? paneAt.get(x.pane) : null;
        const folder = pane?.cwd || cwdOf.get(x.address) || null;
        folders.set(x.address, folder);
        seen.set(x.address, { folder, branch: pane?.branch ?? null, working: kidStatus(x, this.listed) === "working" });
      }
    }
    this.folderOf = folders;
    this.gitWanted = new Set([...folders.values()].filter(Boolean));
    const again = recheckFolders(this.agentSeen, seen);
    this.agentSeen = seen;
    const missing = [...this.gitWanted].filter((f) => !this.gitOf.has(f) || (this.gitOf.get(f) === null && again.has(f)));
    const list = [...folders].map(([address, f]) => ({ address, ...(f ? this.gitOf.get(f) ?? {} : {}) }));
    this.watchWant = watchedFolders(list, window()?.platform === "linux");
    const key = [...this.watchWant].sort().join("\n");
    if (missing.length || key !== this.watchKey) this.queueGit(missing, cx);
    return shownBranches(list);
  }

  // From render: these folders' git is read from a timer, outside render (render may not start work).
  // However many renders ask, one read is queued; folders no agent is in any more are forgotten then.
  // Then the watches follow the repos the rows want (syncWatches()). `wait`: a watch's burst of
  // changes (a checkout writes several files) is read once.
  queueGit(folders, cx, wait = 0) {
    for (const f of folders) this.gitPending.add(f);
    if (this.gitQueued || !cx?.timer || checking()) return;
    this.gitQueued = true;
    cx.timer.after(wait, (cx) => cx.spawn(async (cx) => {
      let changed = false;
      while (this.gitPending.size) {
        const list = [...this.gitPending];
        this.gitPending.clear();
        const got = await Promise.all(list.map((f) => this.readGit(f)));
        list.forEach((f, i) => {
          if (JSON.stringify(this.gitOf.get(f)) !== JSON.stringify(got[i])) changed = true;
          this.gitOf.set(f, got[i]);
        });
      }
      for (const f of [...this.gitOf.keys()]) if (!this.gitWanted.has(f)) this.gitOf.delete(f);
      this.gitQueued = false;
      this.syncWatches(cx);
      if (changed) cx.notify();
    }));
  }

  // Starts a watch for each git folder the rows want and cancels the ones no row wants any more. A
  // refused folder isn't tried again until it has left the wanted ones and come back.
  syncWatches(cx) {
    this.watchKey = [...this.watchWant].sort().join("\n");
    for (const [path, w] of [...this.watching]) {
      if (this.watchWant.has(path)) continue;
      this.watching.delete(path);
      w?.cancel?.();
    }
    for (const path of [...this.watchFailed]) if (!this.watchWant.has(path)) this.watchFailed.delete(path);
    for (const path of this.watchWant) if (!this.watching.has(path) && !this.watchFailed.has(path)) this.watchPath(path, cx);
  }

  // Watches a git folder (a repo's common dir: the main checkout's HEAD and each worktree's are under it
  // on macOS and Windows; on Linux Herdr's watcher skips a git folder's subfolders, so a linked worktree's
  // own git folder is watched as its own path) and reads its agents' folders again when a HEAD there moves
  // (headMoved(): not for the index, a commit or a fetch). Armed again before the reads, so a change during
  // them isn't missed. A watch can start late (or replace one Herdr reclaimed), so its folders are read
  // again at the start too. Refused (Herdr's 64 watched folders are taken) or the folder gone: what was
  // read stays, no toast, and its folders are read once more (a repo deleted drops its rows' branches).
  watchPath(path, cx) {
    let current;
    try { current = watchFolder(path); } catch { this.watchFailed.add(path); return; }
    this.watching.set(path, current);
    this.rereadPath(path, cx);
    cx.spawn(async (cx) => {
      try {
        for (;;) {
          const changed = await current;
          if (this.watching.get(path) !== current) return; // cancelled: no row wants it now
          current = watchFolder(path);
          this.watching.set(path, current);
          const repo = [...this.gitOf.values()].find((g) => g?.dir === path || g?.repo === path)?.repo ?? null;
          if (headMoved(changed, path, repo)) this.rereadPath(path, cx, 150);
        }
      } catch {
        if (this.watching.get(path) !== current) return;
        this.watching.delete(path);
        this.watchFailed.add(path);
        this.rereadPath(path, cx);
      }
    });
  }

  // The folders read as in this repo (or with this git folder as their own), read again.
  rereadPath(path, cx, wait = 0) {
    const folders = [...this.gitOf].filter(([, g]) => g?.repo === path || g?.dir === path).map(([f]) => f);
    if (folders.length) this.queueGit(folders, cx, wait);
  }

  // One folder's repo (its git common dir), its own git dir and branch ("detached" off any), or null:
  // no repo, or the folder is gone. Ref-only reads, so the worktree isn't scanned.
  async readGit(folder) {
    try {
      const [c, h] = await Promise.all([
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir", "--git-dir"], { cwd: folder, timeout: 10000 }),
        exec("git", ["symbolic-ref", "-q", "--short", "HEAD"], { cwd: folder, timeout: 10000 }),
      ]);
      const where = gitFolders(c.code, c.stdout);
      const branch = where ? headWord(h.code, h.stdout) : null;
      return where && branch ? { ...where, branch } : null;
    } catch {
      return null;
    }
  }

  // The name a phone gave this terminal (namefacts.js), or null: by its pane's and its tab's name where it has a pane.
  // ps, tabs (by id): as panes() and spaces() have them, where they were read already.
  givenName(k, ps = null, tabs = null) {
    if (!phoneNamed(k?.labels)) return null;
    const pane = (ps ?? panes()).find((p) => p.terminal === k.address), tab = !pane ? null : tabs ? tabs.get(pane.tab) : spaces().flatMap((sp) => sp.tabs).find((x) => x.id === pane.tab);
    return givenOf(k.labels, { pane: paneOwnName(pane), tab: tab?.named ? tab.name : null, panes: tab ? Number(tab.panes ?? 1) : 0 });
  }

  subRow(t, s, shown, compact, root, kids = [], branches = new Map()) {
    const k = s.t;
    const st = kidStatus(k, this.listed);
    const pic = icon(k.program, 14, t.foreground);
    const on = k.address === shown || Boolean(this.lit?.has(k.address));
    // Its numbers (as a top row's, statLine) and its branch on a second line, when there are any.
    const stat = numbersOn() ? this.stats[k.address] : null;
    const branch = branches.get(k.address) ?? null;
    // Its project only where it isn't its direct parent's (a helper's helper is compared with that helper).
    const own = this.projectFor(k.address), up = this.projectFor(k.parent ?? root?.address ?? null);
    const project = own && own.path !== up?.path ? own.label : null;
    const two = Boolean(stat || branch || project);
    const fit = this.fit(k.address, stat, branch, project);
    const subName = this.givenName(k) ?? (k.name || k.template || k.program?.name || k.address);
    const mark = k.address.includes("/") ? null : accountMark(menuKind(k.app ?? k.agent, k.program?.key), this.accountsOn?.[k.address], this.accounts);
    const nameEl = div().id(`sub-name-${k.address}`).flex_1().min_w(0).truncate().text_color(on ? t.foreground : t.muted)
      .when(this.tipOff !== `sub-${k.address}`, (el) => el.tooltip(subName)).child(subName); // not under its own menu
    return h_flex()
      .id(`sub-${k.address}`)
      .pl(9)
      .pr(8)
      .rounded(8)
      .h(two ? 38 : 26)
      .flex_none()
      .gap(0)
      .items_center()
      .text_size(12.5)
      .when(on, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_hover((over, cx) => {
        if (over) this.hovered = k.address;
        else if (this.hovered === k.address) { this.hovered = null; this.tipOff = null; } // its ⋯ goes, and its tooltip's back next time
        cx.notify();
      })
      .when(this.dragging(k.address), (el) => el.opacity(0.45))
      .on_mouse_down("left", (e) => this.pressRow(e, { terminal: k.address, label: subName, icon: k.program?.icon ?? null, tint: k.program?.tint ?? true }))
      .on_click((e) => { if (!this.clickSuppressed()) this.open(k, root, e); })
      .on_mouse_down("right", (e, cx) => {
        cx.stop_propagation();
        this.tipOff = `sub-${k.address}`; // the row's tooltips go while its menu is up, back once the pointer leaves the row
        cx.notify();
        this.menuAt(cx, this.agentsBy?.get(k.address) ?? k, subName, st, false, null, pressAt(e));
      })
      .children(s.lines.map((l) => this.treeLine(t, l, two ? 38 : 26, two ? 23 : 17)))
      .when(Boolean(pic), el => el.child(div().id(`sub-fold-${k.address}`).mr(6)
        .when(kids.length > 0, (el) => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); this.toggleFold(k.address, cx); }))
        .child(pic)))
      .child(two
        ? this.measured(v_flex().id(`sub-col-${k.address}`).flex_1().min_w(0).mr(6).gap(1), k.address)
          .child(nameEl).child(this.statLine(t, k, stat, `sub-stat-${k.address}`, !fit.meter, fit.branch ? branch : null, fit.branch, fit.project ? project : null, fit.project))
        : nameEl)
      .when(Boolean(mark), (el) => el.child(div().mr(6).child(this.accountWord(t, k.address, mark, this.tipOff === `sub-${k.address}`))))
      .when(kids.length > 0, (el) => el.child(div().mr(4).child(this.fold(t, k.address, kids))))
      .when(this.hovered === k.address, (el) => el.child(div().mr(6).child(this.more(t, `sub-more-${k.address}`,
        (cx, at, press) => this.menuAt(cx, this.agentsBy?.get(k.address) ?? k, subName, st, false, at, press), `sub-${k.address}`))))
      .child(this.status(t, { status: st }, compact));
  }

  // One step of a sub-row's tree lines, in a row h tall: "│" runs the whole row, "└" bends
  // to the icon (its middle `elbow` down, past the 4 px it starts above the row), "├" both.
  // A step is as wide as an icon's middle (7) plus the bend (6) and a gap (2), so each line
  // runs down from the middle of the icon above it.
  treeLine(t, l, h, elbow) {
    const seg = () => div().self_start().mt(-4).ml(7).w(6).mr(2).flex_none();
    const bend = (el) => el.h(elbow).border_l(1.5).border_b(1.5).border_color(t.input).rounded_bl(5);
    if (l === "└") return bend(seg());
    if (l === "│") return seg().h(h + 4).border_l(1.5).border_color(t.input);
    if (l === "├") return seg().h(h + 4).flex().flex_col()
      .child(bend(div().w(6).flex_none()))
      .child(div().flex_1().border_l(1.5).border_color(t.input));
    return seg();
  }

  // compact: a ! for blocked where a header already says "Needs you".
  status(t, a, compact = false) {
    const color = t[a.status] ?? t.dim;
    if (a.status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (a.status === "blocked" && compact) return div().size(14).flex_none().rounded(4).bg(withAlpha(t.blocked, "26")).text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (a.status === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(withAlpha(t.blocked, "26")).text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    // Idle: a ring; done: a dot.
    if (a.status === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    return div().size(7).mx(3).flex_none().rounded(4).bg(a.status === "done" ? color : withAlpha(t.dim, "00"));
  }

  // The shown workspace's always-on agents (ws-switcher's store), a row each whether or not anything runs, under a
  // folding "Always-on" heading like the groups below it: its icon tinted by what it's doing, its name, what it's doing
  // (alwaysfacts rowLabel: Setup, Trial, N needs you, Paused, …), then on hover ⋯ (the right-click menu's),
  // and its state at the far right. A click opens its screen (ws-always) through the switcher; the row it shows is lit.
  // With none (and its file readable) nothing at all is drawn here: New always-on agent is the header's icon.
  alwaysRows(t, ws) {
    const entry = shared(ALWAYS_KEY)?.ws?.[ws.id];
    // The assistant has its own row, under the workspace's name (ws-switcher; an older layout has no room for it there).
    const store = shared(ALWAYS_KEY), list = (entry?.agents ?? []).filter((a) => !(shared("workspaces.assistant.row") && isAssistant(store?.assistant, { ...a, ws: ws.id })));
    if (!list.length && !entry?.corrupt) return null;
    const open = shared(ALWAYS_OPEN);
    const lit = (id) => shared("workspaces.screen")?.screen === "agent" && open?.ws === ws.id && open?.agent === id;
    const go = (id) => run(`ws-switcher.show/agent/${ws.id}/${id}`, {});
    const fold = "always-on";
    const folded = this.folded.has(fold);
    // A source waiting for approval is Setup's next step, not trouble: only a started agent's look is urgent.
    const looks = (r) => Boolean(r?.look) && (r.mode === "trial" || r.mode === "live");
    const urgent = list.some((a) => (a.row?.count ?? 0) > 0 || looks(a.row));
    const header = h_flex().id("ag-always-head").px(8).pt(8).h(30).flex_none().gap(6).items_center().text_size(11).font_medium().cursor_pointer()
      .hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => this.toggleFold(fold, cx))
      .child(div().truncate().text_color(t.dim).child("Always-on"))
      .child(div().text_color(t.dim).child(String(list.length)))
      .child(div().flex_1())
      .when(folded, (el) => el
        .when(urgent, (el) => el.child(this.status(t, { status: "blocked" }, true)))
        .child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
    const rows = folded ? [] : list.map((a) => {
      const r = a.row ?? { count: 0, status: "waiting" };
      const id = `ag-always-${a.id}`;
      const words = r.label ?? (r.status === "paused" ? "Paused" : r.status === "checking" ? "Checking…" : r.count ? `${r.count} needs you` : "Waiting");
      const off = r.status === "paused" || r.watch === "paused" || r.watch === "stopped" || r.watch === "expired";
      const hot = r.count > 0 || looks(r);
      const tint = hot ? t.blocked : r.status === "checking" ? t.working : off ? t.dim : t.muted;
      const quiet = this.tipOff === id;
      const menu = (cx, at, press) => { this.tipOff = id; cx.notify(); this.alwaysMenuAt(ws, a, at, press); };
      return h_flex().id(id).h(40).px(8).flex_none().rounded(8).items_center().gap(9).cursor_pointer()
        .when(lit(a.id), (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => {
          if (on) this.hovered = id;
          else if (this.hovered === id) { this.hovered = null; this.tipOff = null; }
          cx.notify();
        })
        .on_click(() => go(a.id))
        .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); menu(cx, null, pressAt(e)); })
        .child(svg("mods/ws-agents/always-on.svg").size(14).flex_none().text_color(tint))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().id(`${id}-name`).min_w(0).truncate().text_size(12.5).text_color(off ? t.muted : t.foreground).when(!quiet, (el) => el.tooltip(`${a.name}: always-on agent`)).child(a.name))
          .child(div().min_w(0).truncate().text_size(11).text_color(hot ? t.foreground : t.dim).child(words)))
        .when(this.hovered === id, (el) => el.child(this.more(t, `more-${id}`, (cx, at, press) => menu(cx, at, press), id)))
        .child(this.alwaysState(t, { ...r, look: looks(r) }));
    });
    // At most four rows tall; more scroll inside, so the agents below keep their room.
    return v_flex().id("ag-always").flex_none().px(8).pb(4)
      .child(header)
      .when(rows.length > 0, (el) => el.child(v_flex().id("ag-always-list").flex_none().max_h(184).overflow_y_scrollbar().children(rows)))
      .when(Boolean(entry?.corrupt) && !folded, (el) => el.child(div().id("ag-always-damaged").px(8).py(2).text_size(11).text_color(t.blocked).child("The always-on agents file is damaged: left as it is")));
  }
  // An always-on row's state at its far right: checking spins; something for you is its count (or !); else a dot.
  alwaysState(t, r) {
    if (r.status === "checking") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (r.count > 0) return div().h(16).min_w(16).px(4).flex_none().rounded(8).bg(t.blocked).flex().items_center().justify_center().text_size(10).font_medium().text_color(t.solid_foreground ?? t.background).child(String(r.count));
    if (r.look) return div().size(7).mx(3).flex_none().rounded(4).bg(t.blocked);
    const off = r.status === "paused" || r.watch;
    return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(off ? t.dim : t.idle ?? t.dim);
  }
  // Its menu (⋯ or right-click): Open, Check now (when it can), Pause or Resume, Make it your assistant…, Remove… (opens its confirmation).
  alwaysMenuAt(ws, a, at, press) {
    const f = menuOf(ws.id, a, shared("workspaces.always")?.assistant);
    openOverlay({ mod: "ws-agents", kind: "popup", width: 220, height: 5 * 31 + 40, ...(at ? { at } : {}), props: { alwaysMenu: f, pointer: press ?? null } });
  }
  alwaysMenu(t) {
    const f = props().alwaysMenu;
    const items = [
      { id: "open", label: "Open", icon: "mods/ws-agents/always-on.svg" },
      { id: "check", label: "Check now", icon: "mods/ws-agents/refresh.svg", disabled: !f.canCheck },
      { id: "pause", label: f.paused ? "Resume" : "Pause", icon: f.paused ? "mods/ws-agents/play.svg" : "mods/ws-agents/pause.svg" },
      { id: "assistant", label: f.assistant ? "Stop being the assistant…" : "Make it your assistant…", icon: "mods/ws-agents/assistant.svg", disabled: !f.assistant && !f.started, why: "Only an agent you've started" },
      { id: "remove", label: "Remove…", icon: "mods/ws-agents/trash.svg", danger: true, sep: true },
    ];
    const act = (it) => {
      if (!it || it.disabled) return;
      closeOverlay(props().overlay);
      if (it.id === "open") return run(`ws-switcher.show/agent/${f.ws}/${f.agent}`, {});
      if (it.id === "check") return alwaysAsk({ action: "check-now", ws: f.ws, agent: f.agent });
      if (it.id === "pause") return alwaysAsk({ action: "pause", ws: f.ws, agent: f.agent, paused: !f.paused });
      // What changes is said there first (ws-always assistsetup.js).
      if (it.id === "assistant") return openOverlay({ mod: "ws-always", kind: "dialog", modal: true, width: 520, props: { assistant: { ws: f.ws, agent: f.agent, name: f.name, stop: f.assistant } } });
      // Remove…: the agent's screen, on Setup with what it would delete, asking first.
      setShared(ALWAYS_INTENT, { ws: f.ws, agent: f.agent, tab: "setup", remove: true, at: Date.now() });
      run(`ws-switcher.show/agent/${f.ws}/${f.agent}`, {});
    };
    return v_flex()
      .id("always-menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % items.length;
        else if (e.key === "up") this.at = (this.at + items.length - 1) % items.length;
        else if (e.key === "enter") return act(items[this.at]);
        else return;
        cx.notify();
      })
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(f.label ? `${f.name} · ${f.label}` : f.name))
      .children(items.map((it, i) => v_flex()
        .when(Boolean(it.sep), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
        .child(h_flex()
          .id(`alm-${it.id}`)
          .h(31)
          .px(8)
          .gap(9)
          .rounded(7)
          .items_center()
          .text_color(it.danger ? t.blocked : it.disabled ? t.dim : t.foreground)
          .when(i === this.at, (el) => el.bg(t.selected))
          .on_mouse_move((e, cx) => this.pointerRow(i, e, cx))
          .on_click(() => act(it))
          .when(Boolean(it.disabled), (el) => el.tooltip(it.why ?? "Only a started agent that isn't paused, with an approved source and an active watch"))
          .child(svg(it.icon).size(14).flex_none().text_color(it.danger ? t.blocked : it.disabled ? t.dim : t.muted))
          .child(div().flex_1().min_w(0).truncate().child(it.label)))));
  }

  render(cx) {
    const t = theme();
    if (props()?.sortMenu) return this.sortMenu(t);
    if (props()?.agentMenu) return this.agentMenu(t);
    if (props()?.alwaysMenu) return this.alwaysMenu(t);
    if (props()?.accountMenu) return this.accountMenu(t);
    if (props()?.send) return this.sendDialog(t);
    if (props()?.handoff) return this.handoffDialog(t);
    if (props()?.wipe) return this.wipeDialog(t);
    const collapsed = narrow();
    const sort = sortOf();
    let list = agents();
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    this.agentsBy = new Map(list.map((a) => [a.address, a]));
    const all = terminals();
    this.migratePins(all);
    const shown = focused()?.agent;
    const now = Date.now();
    // Helpers without a pane aren't in agents(): their changes are stamped too, for Priority's
    // order under their parent (kidOrder()). A kept one is in the list already.
    this.track([...list, ...all.filter((k) => k.parent && k.state === "live" && !this.listed.has(k.address))
      .map((k) => ({ address: k.address, status: kidStatus(k, this.listed), kid: true }))], now);
    this.pruneFolds(all, list, now);
    this.hold(list);
    const ws = workspace();
    const everywhere = list.length;
    list = list.filter(inWorkspace(ws, all));
    const inWs = list;
    // A kept sub-agent (one with a pane) is in agents() too: where a tree shows
    // it, it gets no row of its own, unless it's pinned.
    const nested = new Set(collapsed ? [] : list.flatMap((a) => this.tree(all, a.address).map((s) => s.t.address)));
    // Each row's branch where the workspace's agents on its repo differ (branchesFor()); the rail has no room.
    const ps = panes();
    const branches = collapsed ? new Map() : this.branchesFor(inWs, all, ps, cx);
    // The agents the assistant started on its tasks (the switcher's always.js publishes their tabs): { [tab]: its name }.
    const asst = collapsed ? null : shared("workspaces.always")?.assistant, startedBy = new Map((asst?.adopt ?? []).map((x) => [x.tab, { name: asst.name, branch: x.branch ?? null }]));
    // The Projects list's (ws-spaces, shared "workspaces.projects") for project names on rows and Grouped by project.
    const projShared = shared("workspaces.projects");
    const projList = projectsHere() && projShared?.ws === (ws?.id ?? null) && Array.isArray(projShared.rows) ? projShared.rows : [];
    this.projectsNow = projList.length >= 2 ? projList : null;
    list = list.filter((a) => a.pinned || !nested.has(a.address));
    const tabCounts = new Map();
    for (const a of list) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);
    const byPriority = sort.id === "priority";
    // A helper's done is its own row's news: it doesn't pull a working parent out of Working.
    const kidRank = (k) => { const s = kidStatus(k, this.listed); return RANK[s === "done" ? "idle" : s] ?? 0; };
    const urgency = new Map(list.map((a) => [a.address, Math.max(this.rank(a), ...this.tree(all, a.address).map((s) => kidRank(s.t)))]));
    const rankOf = (a) => urgency.get(a.address);
    if (byPriority) list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || this.since(y) - this.since(x) || y.seq - x.seq);
    // Priority sorts the helpers under each parent the same way: blocked, done, working, idle,
    // newest change first (kidfacts.js). A kept helper's done counts here: it's its own row's news,
    // and like a top row it stays with done while you look at it (rank(), hold()).
    const kidPlace = (k) => (this.agentsBy.has(k.address) ? this.rank(this.agentsBy.get(k.address)) : RANK[kidStatus(k, this.listed)]);
    // Grouped, they come newest first, as the agents of a group do.
    const kidSort = byPriority ? (ks) => kidOrder(ks, kidPlace, (k) => this.since(k)) : newestFirst;
    const pinned = list.filter((a) => a.pinned);
    const rest = list.filter((a) => !a.pinned);

    // Groups in list order: spaces (grouped) or priority sections. Agents of a
    // space are next to each other in agents(), so neighbours make a group.
    const groups = pinned.length ? [{ id: "pinned", label: "Pinned", status: null, members: pinned }] : [];
    // Grouped by project (a normal workspace): the root under the workspace's name, its projects in the Projects
    // list's order, then other machines, then Other (agents outside the workspace's folders).
    if (!byPriority && projectsHere()) {
      const grouping = withRoot(projList, ws?.root, ws?.name);
      for (const g of projectGroups(rest, grouping, (a) => projectOf(this.folderOf?.get(a.address) ?? null, this.gitOf.get(this.folderOf?.get(a.address))?.repo ?? null, grouping),
        (a) => (a.address.includes("/") ? a.address.split("/")[0] : null))) groups.push({ ...g, status: null });
    } else for (const a of rest) {
      const r = rankOf(a) || RANK.idle;
      const id = byPriority ? `sec-${r}` : `sp-${a.space}`;
      if (groups.at(-1)?.id === id) groups.at(-1).members.push(a);
      else groups.push({ id, label: byPriority ? SECTION[r] : a.space_name || "", status: byPriority ? SECTION_STATUS[r] : null, members: [a] });
    }
    // Priority has its own order; grouped, the newest agent of a group is its first.
    if (!byPriority) for (const g of groups) g.members = newestFirst(g.members);
    // The rows' order top to bottom, which the rail's numbers and agent.next/agent.prev follow.
    list = groups.flatMap((g) => g.members);
    setAgentOrder(list.map((a) => a.address));

    // An agent and its helpers that show, as the list's rows ({ id, a, i, subs, s }: s is set on a helper's), drawn by
    // drawRow once agentsDraw has cut the list to its ceiling.
    const under = new Map(); // an agent folded away: the address of the row, or the id of the heading, it's under
    const withKids = (a, i) => {
      const subs = collapsed ? [] : this.tree(all, a.address, [], [], kidSort);
      for (const s of subs) {
        const f = this.folded.has(a.address) ? a.address : s.up.find((u) => this.folded.has(u));
        if (f) under.set(s.t.address, f);
      }
      if (this.folded.has(a.address)) return [{ id: a.address, a, i, subs }];
      return [{ id: a.address, a, i, subs }, ...subs
        .filter((s) => !s.up.some((u) => this.folded.has(u)))
        .map((s) => ({ id: s.t.address, a, subs, s }))];
    };
    const drawRow = (x) => x.s ? this.subRow(t, x.s, shown, byPriority, x.a, x.subs.filter((y) => y.up.includes(x.s.t.address)), branches) : row(x.a, x.i, x.subs);


    // A row reads "space \u00b7 detail": the detail is a tab someone named or the
    // agent's own title, never an automatic tab number unless two rows would
    // otherwise read the same.
    // Read the pane snapshot once: every host read copies the whole list into JS.
    const leads = leadPanes(ps);
    const tabs = new Map(spaces().flatMap(s => s.tabs).map(tab => [tab.id, tab]));
    // An Antigravity agent's conversation title (publishTitles()), where its tab's name is Herdr's.
    const convs = shared(TITLES) ?? {};
    // A name someone gave the agent's pane comes first, as in its header (menufacts.js paneOwnName()).
    const ownNames = new Map(ps.filter((p) => paneOwnName(p)).map((p) => [p.pane, paneOwnName(p)]));
    // The rows showing such a name: one made of digits ("2") is still a name, not a tab's number.
    const named = new Set();
    const number = (a) => !named.has(a.address) && /^\d+$/.test(label(a));
    const byAddress = new Map(all.map((k) => [k.address, k]));
    const labels = new Map(list.map(a => {
      // One a phone named is called what the phone shows, also beside other agents in its tab.
      const own = this.givenName(byAddress.get(a.address), ps, tabs) ?? (a.pane ? ownNames.get(a.pane) : null);
      if (own) { named.add(a.address); return [a.address, own]; }
      const tab = tabs.get(a.tab);
      const many = tabCounts.get(a.tab) > 1;
      const conv = typeof convs[a.address] === "string" ? convs[a.address] : null;
      return [a.address, tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab), conv) : ((isAgyAgent(a) && conv) || a.title || a.program?.name || "")];
    }));
    const label = (a) => labels.get(a.address);
    const detail = new Map(list.map(a => [a.address, number(a) ? null : label(a)]));
    const seen = {};
    for (const a of list) { const k = `${a.space_name}\u0000${detail.get(a.address) ?? ""}`; seen[k] = (seen[k] ?? 0) + 1; }
    for (const a of list) {
      if (detail.get(a.address) == null && seen[`${a.space_name}\u0000`] > 1) detail.set(a.address, label(a));
    }

    // Lit: the focused agent's row, or one this.lit adds (Hide agent tabs, set below before any row is built).
    const lit = (a) => Boolean(a.focused) || Boolean(this.lit?.has(a.address));
    const row = (a, i, subs = []) => {
      const pic = icon(a.program, 16, t.foreground);
      const more = detail.get(a.address);
      // An agent on another machine (`vps/t7`) says which.
      const machine = a.address.includes("/") ? a.address.split("/")[0] : null;
      // One on an account that isn't its agent's default says which (acctfacts.js accountMark()).
      const mark = machine ? null : accountMark(menuKind(a.app ?? a.agent, a.program?.key), this.accountsOn?.[a.address], this.accounts);
      if (collapsed) {
        return this.quietTip(h_flex()
          .id(`ag-${a.address}`)
          .h(26)
          .mx(6)
          .px(2)
          .rounded(6)
          .flex_none()
          .items_center()
          .gap(4)
          .when(lit(a), (el) => el.bg(t.selected))
          .hover((s) => s.bg(t.hover))
          .on_click(() => { if (focusInPanel(a.address)) return; if (sendElsewhere(wsOfSpace(a.space), { kind: "agent", terminal: a.address })) return; showTabs(); run("pane.focus", { pane: a.pane }); })
          // Its tooltip goes while its own menu is open (quietTip()), until the pointer leaves the row.
          .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); this.tipOff = `ag-${a.address}`; cx.notify(); this.menuAt(cx, a, label(a) || a.space_name, a.status, true, null, pressAt(e)); })
          .child(div().flex_1().min_w(0).whitespace_nowrap().text_right().text_color(lit(a) ? t.foreground : t.muted).child(String(i + 1)))
          .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, a, true))),
          // The rail's number says nothing about which agent it is: hover names it.
          `ag-${a.address}`, more ? `${a.space_name} · ${more}` : a.space_name || label(a) || a.address);
      }
      const when = this.since(a);
      const idle = a.status === "idle" && !lit(a);
      const isPinned = a.pinned;
      // Its tooltips stay off while the row's own right-click menu is up (tipOff: the row's id).
      const quiet = this.tipOff === `ag-${a.address}`;
      const pin = div()
        .id(`pin-${a.address}`)
        .flex_none()
        .size(22)
        .flex()
        .items_center()
        .justify_center()
        .rounded(5)
        .text_color(t.dim)
        .cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .when(!quiet, (el) => el.tooltip(isPinned ? "Unpin" : "Pin to top"))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()) // never the start of a row's drag
        .on_click((_e, cx) => {
          cx.stop_propagation();
          run("terminal.pin", { terminal: a.address, pinned: !isPinned });
          // The row moves away from under the pointer, and no hover-out comes.
          this.hovered = null;
          cx.notify();
        })
        .child(svg(`mods/workspace-chrome/${isPinned ? "pin-off" : "pin"}.svg`).size(13));
      // Under a space header the space goes without saying; an automatic tab number says nothing.
      // Without a space header above (priority, pinned) the row names its space.
      const full = byPriority || isPinned;
      const name = full ? a.space_name || label(a) : more ?? (number(a) ? a.program?.name || label(a) : label(a));
      const stat = numbersOn() ? this.stats[a.address] : null;
      // One the assistant started says so in its project's place, with its card's branch when it has one; its folder is on hover.
      const mine = startedBy.get(a.tab) ?? null, by = mine ? `Started by ${mine.name || "your assistant"}` : null;
      const branch = mine ? mine.branch : branches.get(a.address) ?? null;
      const project = by ?? this.projectFor(a.address)?.label ?? null;
      const two = Boolean(stat || branch || project);
      const fit = this.fit(a.address, stat, branch, project, Boolean(mine));
      const nameLine = h_flex().id(`name-${a.address}`).min_w(0).gap(5).items_center()
        .when(!quiet, (el) => el.tooltip(full && more ? `${name} · ${more}` : String(name || a.address)))
        .child(div().min_w(0).max_w(full && more ? 120 : 200).truncate().text_color(idle ? t.muted : t.foreground).child(name))
        .when(full && Boolean(more), el => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(`· ${more}`)));
      return h_flex()
        .id(`ag-${a.address}`)
        .px(8)
        .h(two ? 42 : 30)
        .flex_none()
        .rounded(8)
        .items_center()
        .gap(9)
        .when(lit(a), (el) => el.bg(t.selected))
        .cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => {
          if (on) this.hovered = a.address;
          else if (this.hovered === a.address) { this.hovered = null; this.tipOff = null; } // its ⋯ goes, and its tooltip's back next time
          cx.notify();
        })
        .when(this.dragging(a.address), (el) => el.opacity(0.45))
        .on_mouse_down("left", (e) => this.pressRow(e, { terminal: a.address, label: full && more ? `${name} · ${more}` : String(name || a.address), icon: a.program?.icon ?? null, tint: a.program?.tint ?? true }))
        .on_click(() => { if (this.clickSuppressed()) return; if (focusInPanel(a.address)) return; if (sendElsewhere(wsOfSpace(a.space), { kind: "agent", terminal: a.address })) return; showTabs(); run("pane.focus", { pane: a.pane }); })
        .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); this.tipOff = `ag-${a.address}`; cx.notify(); this.menuAt(cx, a, full && more ? `${name} · ${more}` : name, a.status, true, null, pressAt(e)); })
        .when(Boolean(pic), el => el.child(div().id(`agent-fold-${a.address}`)
          .when(subs.length > 0, el => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => {
            cx.stop_propagation();
            this.toggleFold(a.address, cx);
          })).child(pic)))
        .child(two
          ? this.measured(v_flex().id(`col-${a.address}`).flex_1().min_w(0).gap(2), a.address)
            .child(nameLine).child(this.statLine(t, a, stat, undefined, !fit.meter, fit.branch ? branch : null, fit.branch, fit.project ? project : null, fit.project))
          : nameLine.flex_1())
        .when(Boolean(machine), el => el.child(div().text_size(10).text_color(t.dim).child(machine)))
        .when(Boolean(mark), el => el.child(this.accountWord(t, a.address, mark, quiet)))
        .when(subs.length > 0, el => el.child(this.fold(t, a.address, subs)))
        .when(this.hovered === a.address, el => el.child(pin)
          .child(this.more(t, `more-${a.address}`, (cx, at, press) => this.menuAt(cx, a, full && more ? `${name} · ${more}` : name, a.status, true, at, press), `ag-${a.address}`)))
        .when(this.hovered !== a.address && Boolean(when), el => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - when))))
        .child(this.status(t, a, byPriority && !isPinned));
    };

    // A group's header; it folds the group. Folded, it says how many and the most urgent state.
    const header = (g) => {
      const open = !this.folded.has(g.id);
      // Its members' and their helpers' most urgent (rankOf()), so a helper waiting under a
      // folded heading shows its "!" too.
      const top = SECTION_STATUS[Math.max(0, ...g.members.map(rankOf))] ?? null;
      return h_flex()
        .id(g.id)
        .px(8)
        .pt(8)
        .h(30)
        .flex_none()
        .gap(6)
        .items_center()
        .text_size(11)
        .font_medium()
        .cursor_pointer()
        .when(!open && Boolean(this.lit?.has(g.id)), (el) => el.mt(8).pt(0).h(22).rounded(6).bg(t.selected)) // the agent shown is folded in it; the space above stays out of the light
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => this.toggleFold(g.id, cx))
        .child(div().truncate().text_color(t[g.status] ?? t.dim).child(g.label))
        .when(byPriority || !open, (el) => el.child(div().text_color(t.dim).child(String(g.members.length))))
        .child(div().flex_1())
        .when(!open, (el) => el
          .when(!byPriority && top && top !== "idle", (el) => el.child(this.status(t, { status: top }, true)))
          .child(svg("mods/workspace-chrome/chevron-right.svg").size(11).flex_none().text_color(t.dim)));
    };
    // At most AGENTS_CEILING rows across the groups (agentlistfacts.js), the agent shown always. Paged for this
    // workspace and sort: another starts at its first agents.
    const pagedFor = `${ws?.id ?? ""} ${sort.id} ${collapsed}`;
    const laid = agentsDraw(collapsed ? [{ id: "all", rows: list.flatMap(withKids) }]
      : groups.map((g) => ({ id: g.id, g, rows: this.folded.has(g.id) ? [] : g.members.flatMap(withKids), shut: this.folded.has(g.id) })), { paged: this.paged?.for === pagedFor ? this.paged : null, pin: shown ?? null });
    if (!collapsed) for (const g of groups) if (this.folded.has(g.id)) for (const a of g.members)
      for (const x of [a.address, ...this.tree(all, a.address).map((s) => s.t.address)]) under.set(x, g.id);
    // Hide agent tabs (tabfacts.js): which of the workspace's agents the list has no place for now (past the drawn rows;
    // one folded away has its parent's row or its group's heading), so the tab bar keeps their tabs (shared "workspaces.agents.undrawn", published by
    // a timer when it changes, never from here). Then, while the shown tab is one the bar leaves out and
    // a shell beside its agent has the keyboard, that tab's agents' rows light (this.lit; a helper's row
    // in the tree too; folded away, the row or heading it's under), so something always says where you are. With every tab in the bar, rows light
    // as they always have.
    this.undrawn = lostIn(laid, inWs.map((a) => a.address), under).sort();
    const space = shared("workspaces.covered") ? null : spaces().find((s) => s.active);
    const hiddenTab = hiddenTabs([...this.agentsBy.values()], { mode: tabsMode(shared("workspaces.settings")), listShown: agentsListShown(layout()), undrawn: this.undrawn });
    this.lit = hiddenTab.size ? litIn(laid, litAgents([...this.agentsBy.values()], (space?.tabs ?? []).find((c) => c.active)?.id ?? null, hiddenTab), under) : new Set();
    const page = (p, cx) => { this.paged = { ...p, for: pagedFor }; cx.notify(); };
    const cut = (d) => {
      const earlier = earlierLine(d.w), more = moreLine(d.w);
      const link = (id, text, p, tip = null) => div().id(id).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8)).when(Boolean(tip), (el) => el.tooltip(tip)).on_click((_e, cx) => page(p, cx)).child(text);
      const line = () => h_flex().flex_none().px(collapsed ? 0 : 8).py(4).gap(4).items_center().when(collapsed, (el) => el.justify_center()).text_size(collapsed ? 11 : 12).text_color(t.dim);
      return [
        ...(earlier ? [line().child(link(`ag-earlier-${d.key}`, collapsed ? `↑${d.w.back}` : earlier, pressEarlier(d.w), collapsed ? earlier : null))] : []),
        ...d.rows.map(drawRow),
        ...(more ? [collapsed ? line().child(link(`ag-more-${d.key}`, `+${d.w.more}`, pressMore(d.w), `${more.count} · ${more.action}`))
          : line().child(`${more.count} ·`).child(link(`ag-more-${d.key}`, more.action, pressMore(d.w)))] : []),
      ];
    };
    const rows = collapsed ? cut(laid[0]) : laid.flatMap((d) => [header(d.g), ...cut(d)]);

    const rooted = projectsHere(); // the header's + starts in the workspace's root
    // Named: ag-list's scroll position is kept under the ids above it, and an element with a handler but no id
    // gets its place in the render as one, which moves when a hovered row draws its ⋯ (the list then jumped to its top).
    return v_flex()
      .id("agents")
      .size_full()
      .min_h(0)
      // Its own height in layout px, for ws-spaces' Projects block to leave Agents at least 90 px of the lists.
      .on_size_change((size) => {
        const px = size.height / (Number(settings()?.zoom) || 1);
        if (Math.abs((shared("sidebar.agents.px") ?? 0) - px) >= 0.5) setShared("sidebar.agents.px", px);
      })
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(13)
      .when(!collapsed, (el) =>
        el.child(
          // Sort and + sit in 22 px boxes; the right padding is 4 less, so the icons stay put.
          h_flex()
            .pl(16)
            .pr(12)
            .h(41)
            .pt(14)
            .pb(5)
            .flex_none()
            .items_center()
            .justify_between()
            .child(div().flex_1().text_size(11.5).font_medium().text_color(t.dim).child("Agents"))
            .child(this.quietTip(
              div()
                .id("ag-sort")
                .size(22)
                .flex()
                .items_center()
                .justify_center()
                .rounded(5)
                .text_size(11)
                .text_color(t.dim)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .on_mouse_down("left", (e) => { this.sortPress = pressAt(e); })
                .on_click((_e, cx) => { this.tipOff = "ag-sort"; openOverlay({ mod: "ws-agents", kind: "popup", width: 200, height: 140, props: { sortMenu: true, pointer: this.sortPress ?? null } }); cx.notify(); })
                .child(svg(`mods/workspace-chrome/${sort.icon}.svg`).size(14)),
              "ag-sort", `Sort agents: ${sortLabel(sort)}`))
            // New always-on agent: its setup screen (ws-always), lit while that's what's shown.
            .when(Boolean(ws), (el) => el.child(this.quietTip(
              div()
                .id("ag-always-new")
                .ml(2)
                .size(22)
                .flex()
                .items_center()
                .justify_center()
                .rounded(5)
                .text_color(t.dim)
                .when(shared("workspaces.screen")?.screen === "agent" && shared(ALWAYS_OPEN)?.ws === ws?.id && shared(ALWAYS_OPEN)?.agent === "new", (el) => el.bg(t.selected).text_color(t.foreground))
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .on_click((_e, cx) => { this.tipOff = "ag-always-new"; run(`ws-switcher.show/agent/${ws.id}/new`, {}); cx.notify(); })
                .child(svg("mods/ws-agents/always-on.svg").size(14)),
              "ag-always-new", "New always-on agent")))
            // + : the + menu with only the agents and presets. With Projects it starts in the workspace's root, and says
            // so (never the shown space's folder, which could be any project's; each project row has its own +), also
            // while no space is open. In Scratch and All spaces it starts in the shown space, so not while there's none.
            .when(rooted ? Boolean(ws?.root) : !shared("workspaces.covered"), (el) => el.child(this.quietTip(
              div()
                .id("ag-new")
                .ml(2)
                .size(22)
                .flex()
                .items_center()
                .justify_center()
                .rounded(5)
                .text_color(t.dim)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .on_click((_e, cx) => { this.tipOff = "ag-new"; openOverlay({ mod: "ws-new-menu", kind: "popup", width: 250, height: 0.85, props: { agentsOnly: true, ...(rooted ? { folder: ws.root, workspace: ws.id } : {}) } }); cx.notify(); })
                .child(svg("mods/workspace-chrome/plus.svg").size(14)),
              "ag-new", rooted ? `Start an agent in ${tilde(ws?.root ?? "")}` : "Start an agent"))),
        ),
      )
      // Nothing at all while the workspace has no always-on agent (alwaysRows gives null then).
      .when(!collapsed && Boolean(ws), (el) => { const always = this.alwaysRows(t, ws); return always ? el.child(always) : el; })
      .when(Boolean(this.noNode) && !collapsed, (el) => el.child(div().id("agents-no-node").px(16).pb(6).text_size(11.5).text_color(t.dim)
        .child("Agent numbers, Fork, Copy conversation id and Wipe need Node (20.6 or newer) on your PATH.")))
      .when(list.length === 0 && !collapsed && !(ws && (shared(ALWAYS_KEY)?.ws?.[ws.id]?.agents ?? []).length), (el) =>
        el.child(div().px(12).text_size(12).text_color(t.dim).child(ws && everywhere
          ? `No agents in ${ws.name}. Agents in other workspaces show in theirs.`
          : "No agent status yet. Agents show up here when they report their status. Older versions and agents inside tmux may not.")),
      )
      .child(v_flex().id("ag-list").flex_1().min_h(0).px(collapsed ? 0 : 8).overflow_y_scrollbar().mode("always").children(rows)
        // A row pressed and moved 6 px: dragged onto a pane or the tab bar (pressRow(), dragMove()).
        .when(!collapsed, (el) => el.on_window_mouse_move((e) => this.dragMove(e)).on_window_mouse_up("left", (_e, cx) => this.dragUp(cx))))
      .when(collapsed, (el) =>
        el.child(
          h_flex()
            .h(28)
            .items_center()
            .justify_center()
            .child(
              div()
                .id("collapse")
                .text_size(13)
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .on_click(toggleSidebar)
                .child("»"),
            ),
        ),
      );
  }
}
