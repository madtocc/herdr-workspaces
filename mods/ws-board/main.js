// Board: one workspace's tasks as a kanban board. It's the workspace's own screen:
// the layout holds one copy (props { screen: true }) that shows the board of the
// workspace shown in the switcher and follows it, and the switcher's board button
// shows it in place of the tabs, from any space. In a tab or pane of its own
// (props { workspace }) it keeps to that workspace. A pane beside the terminals (props
// { beside: true, workspace }) has no title row (Herdr's pane header names it), its
// controls in one slim row, and opens as List while narrow unless Board was picked there.
//
// A task is a markdown file, ~/.herdr/workspaces/<workspace>/tasks/<ID>.md:
// front matter between --- lines (id, title, status, folder, priority, created,
// what Start adds: terminal, tab, worktree, branch, started; and pr, its pull
// request, which the agent or the switcher adds), then notes in
// markdown. People (the task dialog) and agents (editing the file) change the
// same files; the board redraws when they do. Unknown front matter lines are kept.
//
// Columns come from the workspace's `board` in workspace.jsonc:
//   "board": { "columns": ["backlog", "todo", "doing", "review", "done"],
//              "prefix": "ACM", "agent": "claude", "start": "doing", "finish": "review" }
// Every key is optional. A card's Start runs the workspace's agent on the task in
// the task's folder (in that folder's space, else a new one); Worktree first makes
// a branch and worktree for it, as Herdr's worktree menu does, and runs the repo's
// setup script in it if it has one (treescripts.js). Either way the
// card moves to `start`, and the agent is asked to set `finish` when it's done.
//
// The same mod opens its task dialog: props { dialog: "task", workspace, task? , status?, owner }
// (owner: the board copy that opened it, which runs its Mark ready: shared "workspaces.board.mark", markfacts.js).
//
// Start with… beside a card's Start opens its other dialog, props { dialog: "start",
// workspace, task, owner }: who runs it (the workspace's presets and the installed
// agents), in which folder, in a new worktree or not, and the first message (Start's
// own, editable). The dialog's Start hands that to the board copy that opened it
// (shared "workspaces.board.start", `owner` being that copy), which runs its own
// start() with those as overrides (startfacts.js), so the card gets what Start gives it.
//
// Tasks | GitHub in the header switches to the workspace's GitHub project board
// ("board": { "github": "<its link>" }, which the view's own link box writes): its
// columns and items, read with your gh login (`gh api graphql`), nothing written.
// It shows as columns or as a list, in the board's order or by when each item was opened.
// Take makes a card here from any item, with `github:` (its link) and `github_item:`
// (the board item's id); the switcher then keeps that card current (ghboard.js) and
// publishes its status as shared "workspaces.github". ghfacts.js has the rules.
//
// Specs (Build 2, shapefacts.js): a card's `shape: first|skip` and a slice card's `spec:` and
// `slice:` add their lines to the first message where Specs is on for the workspace, and the task
// dialog's Before building row writes `shape:` where the package's spec skill is installed too.
//
// Slice cards (slicefacts.js): a card with `parent: <id>` is a slice of that card. A parent on the
// board shows "4 slices · 1 in review · 1 done" with a fold chevron (folded by default, the fold kept
// for the session in this module's memory), unfolded a slim row per slice that opens that slice's
// card, and has no Start / Worktree / Start with…. A slice card whose parent is on the board says
// "Slice of ACM-7" under its title. parentfacts.js is a byte-for-byte copy of ws-switcher's.
//
// Build slices… (buildfacts.js): a parent card whose slices aren't all built
// has "Build N slices…" in its foot, where Start would be. It opens the start dialog, props { dialog:
// "build", workspace, task, owner }: who builds (the presets and agents Start with… offers, the
// orchestrator preset or the last pick first), the slices in the order they'll be built, the ones
// left out and why, and the builder's first message folded to one sentence until Show and edit. Its
// Start reads the cards again and asks the board copy that opened it (shared "workspaces.board.start",
// as Start with… does) to start the agent through start(), in the workspace's root, as the parent
// card's own agent. Under who builds, Run on (runon.js) picks another agent for the preset, and a model and an
// effort for it or for a raw agent, over their own (Default). Who was picked, with what it runs on, is kept as
// "build" in ~/.herdr/settings.jsonc.
//
// Selecting cards (selectfacts.js): ⌘-click (Ctrl-click on Linux and Windows) on a card, in the Board or
// the List view, selects it and again unselects it. While some are selected a bar floats at the board's
// bottom (nothing on the board moves; the columns scroll further so no card hides under it) with the
// count, a sentence and Build together… and Clear; Esc clears. Loose cards built together open the
// start dialog with the group's name first (mode "loose"); its Start hands the board copy that opened it
// the cards and the name, and that copy makes the GROUP card (tasks/group-<slug>.md with kind: group, its id from
// the name and never a ticket id, the name as title, in the start column), writes `parent:` on each card and starts
// the builder as the group card's agent (makeGroup). Cards under one parent open the dialog for just those (mode
// "picked"). From then a GROUP card holds its cards: a GROUP badge where the id goes, "3 cards · 1 in review",
// Build N cards…, and its cards drawn only as rows of its fold, not in their columns (slicefacts.js boardCards).
//
// Open PR… (openprfacts.js): a card on a branch with no pull request yet (no pr:, none in "workspaces.prs"), in Review
// or in Doing once its agent ended (cardmenufacts.js offersOpenPr), shows Open PR… as its next step, in its foot, its list
// row and its task dialog (beside Mark ready's place), once git says the branch has commits its base lacks. It opens
// ws-changes' shared pull request dialog, as a Worktrees row's Open PR… does; that dialog pushes, opens it, writes the
// card's pr: and sets "workspaces.pr.opened". Uncommitted changes in the branch's checkout grey it, the reason in its
// tooltip. A card with Slices rows gets one per unit with no pull request (slicetable.js prUnits), "Open PR… <repo>"
// when its rows name several repos. The git facts (OPEN_PR, shared by the board and its dialog) are read for those
// cards only: as the cards are read (a card file changed), when a pull request was opened, and every 60 s.
//
// Merge… (mergecardfacts.js, mergefacts.js): a card whose pull request is open, not a draft and not in conflict has it
// beside its chip, on the card, its list row and in its task dialog, one per pull request. It only opens ws-changes'
// Merge pull request dialog, as a Worktrees row's does; the switcher merges (shared "workspaces.pr.merge", read here),
// so the button says "Merging…" and then the chip "Merged" whatever screen it was asked from, dialog open or closed.
//
// Close (viewclose.js): the tab bar's × on the board shown full size asks this copy (on its 400ms timer) to close:
// back to the terminals, and the search, the selected cards and a card Open on board lit are forgotten (closeAsked()).
// Board or List and the folded sections are picks, and stay.

import { View, div, svg, image } from "gpui-kit";
import { closeAskFor, takeClose, leaveView } from "./viewclose.js";
import { h_flex, v_flex, InputState, Input, TextareaState, Textarea, ScrollHandle } from "gpui-base";
import { spaces, panes, agents, terminals, run, theme, settings, shared, setShared, props, openOverlay, closeOverlay, window, home, appHome, watchFolder, readTextFile, writeTextFile, notify, knownAgents, checking } from "herdr";
import { exec } from "./posix.js";
import * as fs from "fs/promises";
import { setUp } from "./treescripts.js";
import { withKnobs } from "./knobs.js";
import { programOf, startChoices, firstPick, overOf, whoStarts, firstMessage, columnWidth, WIDE_COLUMN, agentChips, folderChips, presetsOf } from "./startfacts.js";
import { normShape, SHAPE_CHIPS, shapeNote, specGate, skillOk, readSpecShow, readSpecInfos, oneReadAtATime, specLines, sliceRow, cardEndLine } from "./shapefacts.js";
// boardplan.js: the board's card reading, columns, agents and plan; ws-specs has a byte copy (one rule for its count).
import {
  boardOf, split, field, cardFromText, sortCards, expandPath, folderPath as folderPathOf, folderChoices, realOf, agentOf, rowAgentOf, planOf as planOfRule, specInfoFrom, offersBuild, putBackWords,
} from "./boardplan.js";
// slicefacts.js imports parentfacts.js, a byte-for-byte copy of ws-switcher's (mods can't import across mods).
import { sliceView, slicesFor, sliceOfLine, sliceOfTip, foldTip, offersStart, sliceRows, rowLines, foldKey, isSpecCard, closedRows, bodyToSave, isGroupCard, boardCards } from "./slicefacts.js";
import {
  buildPlan, buildKindOf, buildRowLine, orderNote, buildMessage, buildSays, startCheck, rowTitle, parseBuildPick, withBuildPick, firstBuildPick, buildPickOk, repoOfPlace, mainSpecOf,
  buildSourceFrom, buildChanged, buildNote, buildKeep, buildArgs, buildPickWords, specsExperimentOn, buildOwn, overrideArgv, NO_RUN, hasRun,
  isCardsPlan, addedLine, andList, taskBranch, nextIdFrom, groupCardText, groupName, withNoteLine, swapId, oneLine,
  groupIdFrom, groupTaken, styleOf, styleApplies, styleToShow,
} from "./buildfacts.js";
// Run on: the agent, model and effort a build runs with instead of the pick's own (its launch: presetLaunch, start()).
import { RunOn } from "./runon.js";
import { agentKey } from "./runonfacts.js";
import { checksStart, checksToggle, checksKept, checkedPlan, droppedLine } from "./buildfacts.js";
import { cantBuild } from "./nobuildfacts.js";
import { cardActions, cardMenuHeight, menuAt, phaseOf, offersOpenPr, putBackGate } from "./cardmenufacts.js";
// Open PR… on a card: who gets it, its words and greyed state, and the git facts' rules.
import { openPrUnits, factsKey, checkoutOf, pickBase, BASE_REFS, porcelainCount, openPrButton, withOpened, openedHas, readPlan, changedCards, unitFolder, baseName as prBaseName } from "./openprfacts.js";
import { refusal, barState, keptSelection, selectsOnClick, REFUSAL_MS, FLASH_MS } from "./selectfacts.js";
// Specs' Open on board: the card shown and its border lit for a moment (CARD_OPEN with mode "reveal").
import { askStep, revealLit, revealTarget, cardIndex, listIndex, revealNeeds } from "./revealfacts.js";
// Mark ready on a card's draft pull request: the card, its list row and the task dialog (shared "workspaces.board.mark").
import { MARK_KEY, MARK_TIP, ASK_KEEP, isDraftPr, sigOf, markOf, pruned, pillLabel, markText, markWidths, pressOk, asksFor, askLeft, lastAt } from "./markfacts.js";
// Merge… on a card's open pull request, in the same three places (shared "workspaces.pr.merge", the switcher's).
import { MERGE_KEY, mergeOverlay } from "./mergefacts.js";
import { shownPr, mergeButtons, mergePressOk, mergeBelow, mergeRoot } from "./mergecardfacts.js";
// The system's trash by its name: the Recycle Bin on Windows, the Trash elsewhere.
const trashName = () => (window()?.platform === "windows" ? "Recycle Bin" : "Trash");
import {
  BOARD_QUERY, itemsQuery, parseBoard, repoOfRemote, shape, boardFrom, columnsOf, filterItems, reposOf, doneLike, shortRepo, refOf, whoOf,
  taskOf, takeColumn, taskBody, taskFields, withBoardLink, ago, ghError, ORDERS, sortItems, age, FRESH, keptText, keptBoard, cardPrs,
} from "./ghfacts.js";

const PRIORITY = { high: 3, medium: 2, low: 1 };
// The list's rows' least width in a narrow tab or pane (id, title, priority, folder, agent).
const LIST_MIN = 600;
// Long lists: Herdr cuts a render off after 50 ms and a card or row costs about 1 ms of it, so a long column drawn
// whole left the board stuck on its last frame ("This view could not be re-rendered"). Every view draws at most its
// ceiling (boardlistfacts.js), shared between its columns or sections by longlistfacts.js's rule, with "N more · Show 20
// more" under a cut one; no button draws a whole list.
import { boardDraw, sectionsOf, nextPin } from "./boardlistfacts.js";
import { drawnOf, moreLine, earlierLine, pressMore, pressEarlier } from "./longlistfacts.js";
// A pane beside the terminals narrower than this opens as List (unless Board was picked
// there). Under LIST_MIN its list rows take two lines instead of scrolling sideways.
const PANE_BOARD = 720;
// Columns share the width down to COL_FIT each; narrower than that they take COL_MIN each
// and scroll sideways (a full-size board in a 1280px window at 120% has about 146 each).
const COL_FIT = 140;
const COL_MIN = 200;
const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const STATUS_WORD = { working: "working", blocked: "needs you", done: "finished", idle: "idle" };
// A dialog's first Esc or Close × with something typed or changed: said on its own line, in
// `working` as Secrets says it. A second Esc or × then closes, whichever came first.
const ASK_AGAIN = { esc: "Press Esc again to close and drop what you typed.", x: "Click × again to close and drop what you typed.", go: "Click again to go there and drop what you typed." };
// Which parent cards' slice rows are unfolded: the board's memory for the session, shared by its copies.
const SLICES_OPEN = new Set();
const START_WITH = "workspaces.board.start"; // Start with…'s dialog asks the board copy that opened it
// A card's ⋯ menu (a popup of this mod) asks the board copy that opened it: { owner, file, act, column, at }.
const MENU_ASK = "workspaces.board.menu";
// Specs' Build N slices… asks the board to open its start dialog for a spec: { ws, file, spec: { id, title, file },
// at, taken? }. file: the spec's one card (Specs offers Build only once it's on the board). Taken once by the
// workspace's board, within 15 s.
const BUILD_ASK = "workspaces.board.build";
// Parent cards whose builder is being started (file → when), shared by the board's copies: a second
// press, or a second copy of the board, doesn't start a second one. Module state outlives the copies,
// so an entry older than BUILD_STUCK (a copy closed mid-start, a tab.new that never answered) is ignored.
const BUILDING = new Map();
const BUILD_STUCK = 60000;
const building = (file) => { const d = Date.now() - (BUILDING.get(file) ?? -Infinity); return d >= 0 && d < BUILD_STUCK; };
// Open PR…'s git facts, shared by the board's copies and its task dialog (module state outlives the copies):
// factsKey(file, unit) -> { root, branch, baseRef, ahead, dirty, repo, at }. OPEN_SEEN: the pull requests the shared
// dialog opened lately ("<root>|<branch>" -> when, openprfacts.js withOpened), whose buttons go at once.
const OPEN_PR = new Map();
let OPEN_SEEN = new Map();
const openedNow = () => { const m = withOpened(OPEN_SEEN, framed("workspaces.pr.opened"), Date.now()); if (m) OPEN_SEEN = m; return OPEN_SEEN; };
// Cards being put under a new group card (file → when), shared by the board's copies the same way: two
// Starts for the same cards, from one dialog or two boards, make one group card and one builder.
const GROUPING = new Map();
const grouping = (file) => { const d = Date.now() - (GROUPING.get(file) ?? -Infinity); return d >= 0 && d < BUILD_STUCK; };
// How far the columns and the list scroll past their last card while the selection bar floats over them.
const BAR_ROOM = 64;
// The tab bar's bell asks the board (the switcher shows it first) to open a card: { ws, taskId, at, taken? }.
// The screen of that workspace takes it once its cards are read (a tab or pane of it after 1.5s, if the
// screen hasn't), within 15s.
const CARD_OPEN = "workspaces.board.open";
// Moves a file to the Trash ($1), or into $2 where there's no Trash command, under a name with the time and the
// shell's process id in it (ws-notes' is the same), so one card moved there never replaces another of the same
// name, even within one second. Prints where.
const TRASH = `
if command -v trash >/dev/null 2>&1; then trash "$1" && echo Trash && exit 0; fi
if command -v gio >/dev/null 2>&1; then gio trash "$1" && echo Trash && exit 0; fi
mkdir -p "$2" && mv "$1" "$2/$(date +%Y%m%d-%H%M%S)-$$-\${1##*/}" && echo "$2"`;

const workspacesDir = () => `${home()}/.herdr/workspaces`;
// A folder watch's paths that are all inside workspaces' notes/ folders (as ws-switcher's defs.js tells).
const notesOnly = (paths) => Array.isArray(paths) && paths.length > 0 && paths.every((p) => {
  const rest = String(p).startsWith(workspacesDir() + "/") ? String(p).slice(workspacesDir().length + 1).split("/") : [];
  return rest.length >= 2 && rest[0] !== "" && rest[1] === "notes";
});
const tasksDir = (id) => `${workspacesDir()}/${id}/tasks`;
// The big shared values a frame reads, once per render() (FRAME: key -> value while one is drawn, null otherwise).
// shared() hands over a fresh copy at each call, and every card read "workspaces.prs" (tens of KB) several times:
// with ~100 pull requests (~1 ms a read), a board of ~35 cards ran past the 50 ms Herdr gives a render and was cut off. Nothing in a render writes these
// keys; outside one (a click, a timer) framed() reads afresh.
const FRAMED = new Set(["workspaces.prs", MERGE_KEY, MARK_KEY, "workspaces.github", "workspaces.defs", "workspaces.presets", "workspaces.pr.opened"]);
let FRAME = null, FRAME_AT = 0;
// A render Herdr cuts off never reaches its finally, so FRAME can outlive it: past FRAME_MS (more than a render is
// given) it no longer counts, and a click or a timer after it reads afresh.
const FRAME_MS = 60;
const framed = (key) => {
  if (!FRAME || !FRAMED.has(key) || Date.now() - FRAME_AT > FRAME_MS) return shared(key);
  if (!FRAME.has(key)) FRAME.set(key, shared(key));
  return FRAME.get(key);
};
const defOf = (id) => (framed("workspaces.defs") ?? []).find((d) => d.id === id) ?? null;

const tilde = (p) => (p === home() ? "~" : p.startsWith(home() + "/") ? "~" + p.slice(home().length) : p);
const under = (p, d) => Boolean(p && d) && (p === d || p.startsWith(d + "/"));
const base = (p) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
// Today's date where you are (toISOString would give UTC's).
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const label = (c) => c.charAt(0).toUpperCase() + c.slice(1).replace(/[-_]+/g, " ");
const slug = (s) => s.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
const message = (e) => String(e?.message ?? e);
// Where a GitHub board is kept between reads (ghfacts.js: keptText), one file per board, for every board tab.
const keptFile = (ref) => `${home()}/.herdr/cache/github-boards/${ref.kind}-${ref.owner}-${ref.number}.json`;
// Opens a GitHub page in the browser (nothing else: the links come from files and from GitHub).
// The links the board opens: GitHub's own pages only (a mark on another host isn't drawn as a link).
const opensLink = (url) => /^https:\/\/github\.com\//.test(String(url ?? ""));
const openLink = (url) => {
  if (opensLink(url)) exec("sh", ["-c", 'command -v open >/dev/null 2>&1 && exec open "$1"; command -v explorer.exe >/dev/null 2>&1 && exec explorer.exe "$1"; exec xdg-open "$1"', "sh", url]).catch(() => {});
};

// --- task files: front matter (boardplan.js split, field), written here ---

// Plain where YAML reads it back as the same text, else a double-quoted string.
function quote(v) {
  const s = String(v);
  return /^[A-Za-z0-9_./~@(][^:#"'{}\[\]\n]*$/.test(s) && !/\s$/.test(s) && !/^(true|false|null|yes|no|on|off|-?[0-9.]+)$/i.test(s)
    ? s : JSON.stringify(s);
}

// A card file's parent: as the board reads it (a comment after it cut), or null. ws-notes and the automations
// read it the same way; the tests run each of them on the same texts.
function parentOf(text) {
  return typeof text === "string" ? field(split(text).head, "parent") || null : null;
}

// The text with these front matter fields set (null or "" removes one), the rest kept.
function withFields(text, fields, body) {
  const parts = split(text);
  const lines = [...parts.head];
  for (const [k, v] of Object.entries(fields)) {
    const i = lines.findIndex((l) => l.startsWith(`${k}:`));
    if (v === null || v === undefined || v === "") { if (i >= 0) lines.splice(i, 1); continue; }
    if (i >= 0) lines[i] = `${k}: ${quote(v)}`;
    else lines.push(`${k}: ${quote(v)}`);
  }
  const rest = body === undefined ? parts.body : `\n${body.trim()}\n`;
  return `---\n${lines.join("\n")}\n---\n${rest}`;
}

// The specs a list of cards names, being read (loadTasks): done when each card has its specInfo.
const SPECS_READ = new WeakMap();
const specsRead = (tasks) => SPECS_READ.get(tasks) ?? Promise.resolve();
// readSpecs: how the cards' specs are read (specInfos; a board on screen gives its own, one at a time).
async function loadTasks(id, readSpecs = specInfos) {
  const dir = tasksDir(id);
  let names = [];
  try { names = (await fs.readdir(dir)).filter((n) => n.endsWith(".md") && !n.startsWith(".")); }
  catch { return []; }
  const tasks = [];
  for (const name of names) {
    const file = `${dir}/${name}`;
    const text = await readTextFile(file);
    if (text === null) continue;
    tasks.push(cardFromText(text, name, file));
  }
  // Specs' lines for brief(): whether Specs is on here, and each slice card's spec. Not waited for,
  // as the titles below (start() asks again; specsRead waits for it).
  const read = specsGate(id).then(async (g) => {
    for (const t of tasks) t.specsOn = g.on;
    if (!g.on) { for (const t of tasks) t.specInfo = null; return; }
    const ids = [...new Set(tasks.map((t) => t.spec).filter(Boolean))];
    const infos = ids.length ? await readSpecs(id, ids) : {};
    for (const t of tasks) if (t.spec) t.specInfo = infos[t.spec];
  }, () => {});
  // The decisions cards name (adrs:), with their titles, for brief(). Not waited for: the cards draw
  // at once and the titles land on them when herdr-ws-spec answers (start() asks again anyway).
  const named = [...new Set(tasks.flatMap((t) => t.adrs))];
  if (named.length) adrTitles(id, named).then((titles) => { for (const t of tasks) t.adrTitles = { ...titles, ...t.adrTitles }; }, () => {});
  // A card started with Worktree: whether that worktree is still there (Start runs in it then).
  for (const t of tasks) t.treeThere = Boolean(t.worktree) && await fs.exists(expand(t.worktree)).catch(() => false);
  const sorted = sortCards(tasks);
  SPECS_READ.set(sorted, read);
  return sorted;
}

// Open PR…'s git facts for a card's units (openprfacts.js openPrUnits), into OPEN_PR: each unit's checkout (the repo's
// worktree that has the branch checked out, whatever the card's worktree: says: the dialog reads that checkout's HEAD),
// its base (pickBase, per repo), commits ahead of it and uncommitted changes there. A branch checked out nowhere keeps
// root null (its button greyed, openPrButton). A unit git can't place (no repo folder, no branch, no base, the base
// itself) loses its facts, so it shows no button. Every git value is an argument of its own, each call with a timeout,
// and none takes git's locks (status would rewrite the index while someone commits by hand).
async function readOpenPr(def, task, units) {
  const git = (cwd, args) => exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "-C", cwd, ...args], { timeout: 15000 })
    .then((r) => ({ ok: r.code === 0, out: String(r.stdout ?? "") }), () => ({ ok: false, out: "" }));
  const own = folderPath(def, task.folder), folders = folderChoices(def);
  const bases = new Map(), lists = new Map();
  for (const u of units) {
    const key = factsKey(task.file, u);
    const repo = unitFolder(u, folders, own);
    if (!repo) { OPEN_PR.delete(key); continue; }
    if (!lists.has(repo)) lists.set(repo, await git(repo, ["worktree", "list", "--porcelain"]));
    const root = checkoutOf(lists.get(repo).out, u.branch);
    if (!root && !(await git(repo, ["rev-parse", "--verify", "-q", `refs/heads/${u.branch}^{commit}`])).ok) { OPEN_PR.delete(key); continue; }
    if (!bases.has(repo)) {
      const head = await git(repo, ["symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"]);
      const refs = head.ok ? null : await git(repo, ["for-each-ref", "--format=%(refname)", ...BASE_REFS]);
      bases.set(repo, pickBase(head.ok ? head.out : "", refs?.out ?? ""));
    }
    const baseRef = bases.get(repo);
    if (!baseRef || prBaseName(baseRef) === u.branch) { OPEN_PR.delete(key); continue; }
    const count = await git(root ?? repo, ["rev-list", "--count", `${baseRef}..refs/heads/${u.branch}`]);
    const ahead = count.ok ? Number(count.out.trim()) || 0 : 0;
    const dirty = !root || !ahead ? 0 : porcelainCount((await git(root, ["status", "--porcelain"])).out);
    OPEN_PR.set(key, { root, branch: u.branch, baseRef, ahead, dirty, repo: base(repo), at: Date.now() });
  }
}

// The next free ID (idfacts.js nextIdFrom): one more than the highest PREFIX-n in the folder, stepped over while
// a card names it in parent:, so a new card never takes a deleted parent's id while its cards still name it.
// tasks: the cards as loaded, when the caller has them; else each file's parent: line is read (parentOf).
async function nextId(id, prefix, tasks = null) {
  let names = [];
  try { names = await fs.readdir(tasksDir(id)); } catch {}
  let taken = Array.isArray(tasks) ? tasks.map((t) => t.parent).filter(Boolean) : null;
  if (!taken) {
    taken = [];
    for (const n of names.filter((x) => x.endsWith(".md") && !x.startsWith("."))) {
      const up = parentOf(await readTextFile(`${tasksDir(id)}/${n}`).catch(() => null));
      if (up) taken.push(up);
    }
  }
  return nextIdFrom(names, prefix, taken);
}

// The Tasks side's search: the cards holding every typed word in their id, title, folder,
// agent or notes (any case), as the GitHub side's search matches its items.
function filterTasks(tasks, text) {
  const words = String(text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return tasks;
  return tasks.filter((x) => {
    const hay = `${x.id ?? ""} ${x.title ?? ""} ${x.folder ?? ""} ${x.agent ?? ""} ${x.body ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

// --- folders, spaces and agents ---

// Folder names as the task writes them: relative to root, else ~/... .
const rel = (def, path) => (path === def.root ? "" : path.startsWith(def.root + "/") ? path.slice(def.root.length + 1) : tilde(path));
// boardplan.js has the rules; these give them home().
const expand = (p) => expandPath(p, home());
const folderPath = (def, folder) => folderPathOf(def, folder, home());

function placeOf(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || "";
}


// The workspace's space that best holds a folder: the deepest one inside it.
function spaceFor(def, folder) {
  const assigned = shared("workspaces.assigned") ?? {};
  const ps = panes();
  let best = null, length = -1;
  for (const s of spaces()) {
    if (assigned[s.id] !== def.id || s.machine) continue;
    const at = placeOf(s, ps);
    if ((under(at, folder) || under(at, realOf(def, folder))) && at.length > length) { best = s; length = at.length; }
  }
  return best;
}


// --- presets (loaded by the switcher into shared "workspaces.presets") ---

// A workspace's presets (startfacts.js presetsOf, which Specs' copy reads too): [] while none are published yet.
function presetsFor(id) {
  return presetsOf(framed("workspaces.presets"), id) ?? [];
}

// A shell line as words: quotes and backslashes as sh reads them.
function words(line) {
  const out = [];
  let cur = null, q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q === "'") { if (c === "'") q = null; else cur += c; continue; }
    if (q === '"') {
      if (c === '"') q = null;
      else if (c === "\\" && i + 1 < line.length && '"\\$`'.includes(line[i + 1])) cur += line[++i];
      else cur += c;
      continue;
    }
    if (/\s/.test(c)) { if (cur !== null) { out.push(cur); cur = null; } continue; }
    cur ??= "";
    if (c === "'" || c === '"') q = c;
    else if (c === "\\" && i + 1 < line.length) cur += line[++i];
    else cur += c;
  }
  if (cur !== null) out.push(cur);
  return out;
}

// How Herdr starts a preset: { argv, task }. With the launcher, Claude, Codex,
// Antigravity (agy) and Pi get the instructions as system instructions (--instructions)
// and the task as the first message; other agents get both in the first message,
// as hc does.
// The first message, for the launcher: as --task, not last on the command line where
// Herdr would put it, so a restart brings the agent back without sending it again
// (bin/herdr-ws-resume). Other commands keep Herdr's task.
// Windows: herdr-core starts herdr-ws-agent through its .cmd, and cmd can't take a line break in an
// argument, so the task's line breaks go as U+2028 (LINE SEPARATOR), which herdr-ws-agent turns back.
function withTask(argv, task) {
  let i = argv[0] === "env" ? 1 : 0;
  while (argv[i] && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[i])) i++;
  if (!task || base(argv[i] ?? "") !== "herdr-ws-agent") return { argv, task };
  const t = window()?.platform === "windows" ? String(task).replace(/\r\n?|\n/g, "\u2028") : task;
  return { argv: [...argv.slice(0, i + 1), "--task", t, ...argv.slice(i + 1)], task: "" };
}

// run, words (a build's Run on, buildfacts.js overrideArgv): the agent, model and effort in place of the preset's own,
// and that agent's argv as Herdr starts it.
function presetLaunch(preset, task, run = null, runWords = null) {
  let argv = words(preset.command);
  // `VAR=x cmd` (or `env VAR=x cmd`): the assignments go first, before the launcher.
  if (argv[0] === "env") argv = argv.slice(1);
  const assigns = [];
  while (argv[0] && /^[A-Za-z_][A-Za-z0-9_]*=/.test(argv[0])) assigns.push(argv.shift());
  if (base(argv[0] ?? "") === "herdr-ws-agent") argv = argv.slice(1);
  const on = overrideArgv(argv, run, runWords);
  argv = on.argv;
  const agent = base(argv[on.lead] ?? "");
  const launcher = shared("workspaces.launcher") === true;
  // Without the launcher, the options it would read aren't words the agent takes.
  if (!launcher) argv = argv.slice(on.lead);
  const system = launcher && (agent === "claude" || agent === "codex" || agent === "agy" || agent === "pi") && Boolean(preset.body);
  // The launcher reads a preset's account: from the file --instructions hands it; a preset with no instructions of
  // its own isn't handed one, so its account goes as --account (an automation's own account still replaces it). On
  // another agent than its own (on.same false) the account is another CLI's: it isn't passed, and the launcher leaves
  // the file's account out by the same rule.
  const pin = launcher && !system && on.same && preset.account && (agent === "claude" || agent === "codex" || agent === "agy") ? ["--account", preset.account] : [];
  if (launcher) argv = ["herdr-ws-agent", ...pin, ...(system ? ["--instructions", preset.file] : []), ...argv];
  if (assigns.length) argv = ["env", ...assigns, ...argv];
  const told = preset.body && `You are the "${preset.name}" agent, started from the Herdr agent preset of that name (${preset.file}). Its instructions:\n\n${preset.body}`;
  return { argv, task: system ? task : [told, task].filter(Boolean).join("\n\n") };
}

// Runs an app command and returns what it made ({ space, tab, terminal }).
async function herdr(command, args) {
  const r = await exec("herdr-app", ["do", command, JSON.stringify(args)], { timeout: 60000 });
  let out = null;
  try { out = JSON.parse(r.stdout); } catch {}
  if (!out || out.error) throw new Error(out?.error || r.stderr.trim() || `herdr-app do ${command} failed`);
  return out;
}

// Where Herdr's worktree menu puts new worktrees: `worktrees.directory` in settings.json,
// else ~/.herdr/worktrees (Herdr 0.1.16).
async function worktreeRoot() {
  const userHome = home().replace(/\\/g, "/").replace(/\/$/, "");
  const fallback = `${userHome}/.herdr/worktrees`;
  const raw = await readTextFile(`${appHome()}/settings.json`).catch(() => null);
  let dir = "~/.herdr/worktrees";
  if (raw) { try { dir = JSON.parse(raw)?.worktrees?.directory ?? dir; } catch {} }
  if (typeof dir !== "string" || !dir.trim()) return fallback;
  let p = dir.trim().replace(/\\/g, "/");
  if (p === "~" || p.startsWith("~/")) p = userHome + p.slice(1);
  if (!p.startsWith("/") && !/^[A-Za-z]:\//.test(p)) return fallback;
  return p.replace(/\/+$/, "");
}

// A branch and worktree for the task, where Herdr's worktree menu puts them.
async function makeWorktree(folder, task) {
  const git = (args) => exec("git", ["-C", folder, ...args], { timeout: 600000 });
  const common = await git(["rev-parse", "--path-format=absolute", "--git-common-dir"]).catch(() => null);
  if (!common || common.code !== 0) throw new Error(`${tilde(folder)} isn't a git repository. Pick the task's repo first.`);
  const commonDir = common.stdout.trim().replace(/\/+$/, "");
  const repo = commonDir.endsWith("/.git") ? commonDir.slice(0, -5) : commonDir;
  // A bare repo hidden beside its worktrees (<project>/.bare) is named after its project (Herdr 0.1.17).
  const name = base(repo) === ".bare" ? base(repo.slice(0, -6)) : base(repo);
  const branch = taskBranch(task); // buildfacts.js: the group's first message names the same branch
  const path = `${await worktreeRoot()}/${name}/${slug(branch)}`;
  if (await fs.exists(path)) return { path, branch, repo, name };
  const exists = (await git(["show-ref", "--verify", "--quiet", `refs/heads/${branch}`])).code === 0;
  const r = await git(exists ? ["worktree", "add", path, branch] : ["worktree", "add", "-b", branch, path, "HEAD"]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || "git worktree add failed");
  return { path, branch, repo, name };
}


// Each decision's title, through herdr-ws-spec (Specs: Decisions): { "api/ADR-0005": "Title" }.
// Empty when Specs is off, the command isn't there or it fails; brief() then names the ids alone.
async function adrTitles(workspace, ids) {
  if (!ids?.length) return {};
  const r = await exec(`${appHome()}/mods/ws-switcher/bin/herdr-ws-spec`, ["titles", ...ids, "--workspace", workspace], { timeout: 10000 }).catch(() => null);
  const out = {};
  if (r?.code === 0) for (const l of String(r.stdout).split("\n")) { const [id, title] = l.split("\t"); if (id && title) out[id] = title; }
  return out;
}

// A build style in the dialog's words (the gear's chips, lower-cased).
const STYLE_WORDS = { slices: "one slice at a time", together: "together on one branch" };
const whose = (x) => (/s$/i.test(x) ? `${x}'` : `${x}'s`);

const specBin = () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-spec`;

// Whether Specs is on for a workspace and the package's spec skill is installed (shapefacts.js
// specGate), from herdr-ws-spec status; the skill's files are read when status doesn't name it.
// Kept 20 seconds per workspace; `fresh` asks again.
const gates = {};
async function specsGate(workspace, fresh = false) {
  const kept = gates[workspace];
  const d = Date.now() - (kept?.at ?? 0);
  if (!fresh && kept && d >= 0 && d < 20000) return kept.gate;
  const r = await exec(specBin(), ["status", "--workspace", workspace, "--json"], { timeout: 10000 }).catch(() => null);
  let st = null;
  try { st = r?.code === 0 ? JSON.parse(String(r.stdout)) : null; } catch {}
  let files = false;
  if (st?.on && !(st.skills && typeof st.skills === "object")) {
    for (const f of [`${home()}/.agents/skills/spec/SKILL.md`, `${home()}/.claude/skills/spec/SKILL.md`]) {
      if (skillOk(await readTextFile(f).catch(() => null))) { files = true; break; }
    }
  }
  const gate = specGate(st, files);
  gates[workspace] = { gate, at: Date.now() };
  return gate;
}

// A slice card's spec, read with herdr-ws-spec spec show (shapefacts.js readSpecShow).
// Start again…'s message names a stalled row's branch for its new builder to carry on on (buildfacts.js
// stalledWords), unless the branch is gone from the row's repo (deleted since): then the row is marked branchGone and
// it starts as a slice never started does. Looked at in the repo's folder (by its name among the workspace's
// folders), locally and on origin; a folder or a git that can't say leaves the branch named.
async function markGoneBranches(def, plan) {
  const rows = (plan?.build ?? []).filter((r) => r.stalled && r.branch && r.repo);
  if (!rows.length) return plan;
  const folders = folderChoices(def).flatMap((f) => [f, realOf(def, f)]).filter(Boolean);
  const missing = async (f, ref) => {
    const r = await exec("git", ["--no-optional-locks", "-C", f, "rev-parse", "--verify", "--quiet", ref], { timeout: 5000 }).catch(() => null);
    return r?.code === 1;
  };
  for (const r of rows) {
    const f = folders.find((x) => base(String(x)) === r.repo);
    if (f && await missing(f, `refs/heads/${r.branch}`) && await missing(f, `refs/remotes/origin/${r.branch}`)) r.branchGone = true;
  }
  return plan;
}

async function specInfo(workspace, id) {
  const r = await exec(specBin(), ["spec", "show", id, "--workspace", workspace, "--json"], { timeout: 15000 }).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
  return readSpecShow(r ?? {});
}

// The specs a workspace's cards name, all in one command (herdr-ws-spec spec info): one process each was as many at once
// as there are cards with a spec, past the 256 files Herdr may have open. { <id>: as specInfo gives it }.
async function specInfos(workspace, ids) {
  const plain = ids.filter((s) => !String(s).startsWith("-")); // a card's odd spec: isn't a flag
  if (!plain.length) return readSpecInfos({}, ids);
  const r = await exec(specBin(), ["spec", "info", ...plain, "--workspace", workspace, "--json"], { timeout: 30000 }).catch(() => null);
  return readSpecInfos(r ?? {}, ids);
}

// The agent's first message: the task, then what Specs adds (its slice and criteria, or its
// shape:), then the decisions it builds on, then how to report back.
function brief(task, b) {
  const adrs = task.adrs ?? [];
  return [
    `${task.id}: ${task.title}`,
    task.body,
    ...specLines({ on: task.specsOn === true, spec: task.spec, slice: task.slice, shape: task.shape, info: task.specInfo, home: home(), rows: task.rows, columns: b.columns, finish: b.finish }),
    adrs.length ? [
      `This task builds on these decisions. Read each with \`herdr-ws-spec show <id>\` before you plan, and follow them:`,
      ...adrs.map((id) => `- ${id}${task.adrTitles?.[id] ? ` ${task.adrTitles[id]}` : ""}`),
    ].join("\n") : "",
    "---",
    // A slice card with Specs on: the two commands keep its card (shapefacts.js cardEndLine), else its own status line.
    cardEndLine({ on: task.specsOn === true, spec: task.spec, slice: task.slice, info: task.specInfo, file: tilde(task.file), start: b.start, finish: b.finish, finishLabel: label(b.finish) }),
    `If you open a pull request for it, add a line "pr: <its URL>" between the --- markers. Herdr then follows it and tells you here when a check fails, a review arrives or it conflicts, so end your turn instead of waiting on its checks.`,
  ].filter(Boolean).join("\n\n");
}

// Build slices… (boardplan.js planOf, buildfacts.js): the plan for a parent card, from every card on the board
// and the agents running now. The card's button, the start dialog and Specs all read it.
const planOf = (def, parent, tasks, info, ag = agents(), tm = terminals(), extra = {}) => planOfRule(def, parent, tasks, info, ag, tm, extra, home());
// Build slices…'s tooltip on a spec card with stalled slices (buildfacts.js stalled): whose builder closed, first.
const stalledTip = (plan) => { const ids = (plan?.stalled ?? []).map((x) => x.slice); return ids.length ? `${andList(ids)}'s builder${ids.length > 1 ? "s" : ""} closed. ` : ""; };

// Who builds: "build" in ~/.herdr/settings.jsonc (buildfacts.js parseBuildPick / withBuildPick), read
// and written here only. A write goes only over the text it read (a few tries when the file changed
// meanwhile), as Specs' pickers save theirs. Returns what went wrong in words, or null.
const settingsFile = () => `${home()}/.herdr/settings.jsonc`;
// Who builds in a workspace and from where (buildfacts.js buildSourceFrom, the one rule the Specs gear's Builds
// cards together row asks too): settings.jsonc, and herdr-ws-spec status while the Specs experiment is on (a
// workspace's own pick, "agents": { "build": … } in its decisions block). agents: knownAgents(), when known.
async function buildSource(workspace, agents = null) {
  const settingsText = await readTextFile(settingsFile()).catch(() => null);
  let status = null;
  if (specsExperimentOn(settingsText)) {
    const r = await exec(specBin(), ["status", "--workspace", workspace, "--json"], { timeout: 15000 }).catch(() => null);
    try { status = r?.code === 0 ? JSON.parse(String(r.stdout)) : null; } catch {}
  }
  // presets null while the switcher hasn't published them: a pick of its own isn't said missing then.
  // style: the build style that applies in the workspace (status' buildStyle: its own from Specs' gear, else every
  // workspace's from ~/.herdr/settings.jsonc), "slices" unless the status says "together".
  return { ...buildSourceFrom({ settingsText, status, presets: presetsOf(shared("workspaces.presets"), workspace), agents }), style: styleOf(status?.buildStyle) };
}
// The workspace's own pick of who builds, kept through herdr-ws-spec set agent build (the person's, --me).
// Returns what went wrong in words, or null.
async function saveOwnBuildPick(workspace, pick, run = null) {
  const args = buildArgs(pick, ["--workspace", workspace, "--json"], run);
  if (!args) return "This name can't be kept in workspace.jsonc, so who builds isn't remembered.";
  const r = await exec(specBin(), args, { timeout: 30000 }).catch((e) => ({ code: 1, stdout: "", stderr: message(e) }));
  let j = null;
  try { j = JSON.parse(String(r.stdout ?? "").trim()); } catch {}
  if (r.code === 0 && j?.ok) return null;
  return `Couldn't keep it for this workspace only: ${j?.message ?? j?.error ?? (String(r.stderr ?? "").trim() || "herdr-ws-spec set agent build failed")}`;
}
async function saveBuildPick(pick, run = null) {
  for (let i = 0; ; i++) {
    const old = await readTextFile(settingsFile()).catch(() => null);
    if (!buildPickOk(pick)) return "This name can't be kept in ~/.herdr/settings.jsonc, so who builds isn't remembered.";
    const out = withBuildPick(old, pick, run ?? NO_RUN);
    if (out == null) {
      return parseBuildPick(old).error
        ? "~/.herdr/settings.jsonc isn't valid JSONC, so who builds isn't remembered. Fix the file to keep it."
        : '~/.herdr/settings.jsonc has a "build" this can\'t change safely, so who builds isn\'t remembered. Change it in the file.';
    }
    if (out === old) return null;
    try { await writeTextFile(settingsFile(), out, old); return null; }
    catch (e) { if (i >= 2) return `Couldn't remember who builds: ${message(e)}`; }
  }
}

// A multi-line box takes ⌘/Ctrl+Enter itself: it puts a line break at the cursor, then says
// "submit" with `secondary` (the key never reaches the dialog). This takes that break back out.
function dropEnterBreak(state) {
  const at = state.selected_range()?.start ?? -1, text = state.value();
  if (at > 0 && text[at - 1] === "\n") {
    state.set_value(text.slice(0, at - 1) + text.slice(at));
    state.set_selected_range({ start: at - 1, end: at - 1 });
  }
}

function mark(def, t, size) {
  const defs = framed("workspaces.defs") ?? [];
  const c = def.color ?? PALETTE[Math.max(0, defs.findIndex((d) => d.id === def.id)) % PALETTE.length];
  const fill = c.startsWith("#") ? c : (MARK[c] ?? t[c] ?? t.accent);
  return h_flex().size(size).flex_none().rounded(5).bg(fill).items_center().justify_center()
    .text_size(Math.round(size * 0.55)).font_bold().text_color("#ffffff").child([...def.name][0]?.toUpperCase() ?? "?");
}

export default class Board extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    if (props()?.dialog) return this.initDialog(cx);
    // The layout's screen follows the shown workspace; a tab keeps the one it was made with.
    this.follow = Boolean(props()?.screen);
    // A pane beside the terminals: Herdr's pane header names it, so it has no title row of its own.
    this.beside = !this.follow && Boolean(props()?.beside);
    this.workspace = (this.follow ? null : props()?.workspace) ?? shared("workspaces.active") ?? null;
    this.taskSearch = InputState.new({ value: "", placeholder: "Search tasks…" });
    this.taskSearch.on("change", (_e, cx) => cx.notify());
    this.readSpecs = oneReadAtATime(specInfos); // every change in the folder loads the cards again: their specs once at a time
    this.putGate = putBackGate(); // the cards whose Put back runs now (cardmenufacts.js): once at a time each
    this.reset();
    this.initGithub(cx);
    this.load(cx);
    cx.spawn(async (cx) => {
      for (;;) {
        // The workspace's folder: tasks/ may not exist until the first task. The
        // screen watches every workspace's, so it needn't start over when it changes.
        let paths;
        try { paths = await watchFolder(this.follow ? workspacesDir() : `${workspacesDir()}/${this.workspace}`); }
        catch { cx.timer.every(5000, (cx) => this.load(cx)); return; }
        if (notesOnly(paths)) continue; // a note being typed (ws-notes): no task changed
        this.load(cx);
      }
    });
    // On a timer, not in render: a task started while rendering never gets to run.
    if (this.follow && !checking()) cx.timer.every(400, (cx) => this.retarget(cx));
    // Start with…: its dialog's tasks end when it closes, so this copy starts what it asks for.
    this.copyId = Math.random().toString(36).slice(2, 10);
    this.startAsked = shared(START_WITH)?.at;
    // Open PR…'s git facts: the pull request seen opened so far (a newer one reads again: openPrBeat).
    this.prOpened = shared("workspaces.pr.opened")?.at ?? null;
    if (!checking()) cx.timer.every(400, (cx) => { this.startWithAsked(cx); this.menuAsked(cx); this.cardAsked(cx); this.buildAsked(cx); this.markAsked(cx); this.revealBeat(cx); this.pruneSel(cx); this.openPrBeat(cx); this.closeAsked(cx); this.specsAsked(cx); });
  }

  // A card the bell asked for (CARD_OPEN): its task dialog. Gone since: nothing (the bell said so).
  // A task the dialog just added (shared "workspaces.board.added"): when the search holds
  // words it doesn't match, the box is emptied, so the new card shows, and it's drawn even past its column's drawn
  // cards (this.pin). Looked at when the
  // cards are read and on the board's 2s beat (the file may be read before the stamp lands).
  addedAsked(cx) {
    const added = shared("workspaces.board.added") ?? null;
    if (!added?.at || added.at === this.addedSeen) return;
    this.addedSeen = added.at;
    const d = Date.now() - added.at;
    if (added.ws !== this.workspace || d < 0 || d > 15000) return;
    const x = this.tasks.find((t) => t.id === added.id);
    if (!x) { this.addedSeen = null; return; } // not read yet: the next read or beat looks again
    this.pin = nextPin(this.pin, x.id, "add"); // drawn even past its column's drawn cards
    if (this.taskSearch?.value() && !filterTasks([x], this.taskSearch.value()).length) { this.taskSearch.set_value(""); cx?.notify(); }
  }

  // With mode "reveal" (Specs' Open on board and its toast): no dialog; the card is shown and lit (revealCard). A
  // card Add to board made a moment ago may not be read yet: the ask waits a few seconds for it, untaken.
  cardAsked(cx) {
    const ask = shared(CARD_OPEN) ?? null;
    if (!ask?.at || ask.taken || !this.loaded || ask.ws !== this.workspace) return;
    const age = Date.now() - ask.at;
    if (age > 15000 || (!this.follow && age < 1500)) return;
    const task = this.tasks.find((x) => x.id === ask.taskId);
    const step = askStep(ask, Boolean(task));
    if (step === "wait") return;
    setShared(CARD_OPEN, { ...ask, taken: true });
    if (step === "dialog") this.openTask(task);
    else if (step === "reveal") this.revealCard(task, cx);
  }

  // Shows one card (revealfacts.js): the Tasks side (remembered, as its toggle does), the search emptied when it would
  // hide the card, its folded column or section opened (for now, not remembered), the card scrolled into view and its
  // border lit for REVEAL_MS. A card inside a GROUP card's fold is shown by that group card, by the fold read here from
  // the cards (the last draw's may be missing or old). A fresh pair of scroll handles per reveal: one moved to another
  // area would carry the last area's offset there. They stay on their areas until the next reveal or workspace (taken
  // off, an area would jump back), and the old pair is released then.
  revealCard(task, cx) {
    const def = defOf(this.workspace);
    if (!def || !task) return;
    const b = boardOf(def);
    const columnOf = (x) => (b.columns.includes(x.status) ? x.status : b.columns[0]);
    if (this.source === "github") this.setSource("tasks", cx);
    const q = this.taskSearch?.value();
    const matches = !q || filterTasks([task], q).length > 0;
    if (!matches) this.taskSearch.set_value("");
    const folds = sliceView(this.tasks, b.columns, b.finish);
    const shown = boardCards(filterTasks(this.tasks, this.taskSearch?.value()), this.tasks, folds);
    const target = revealTarget(task, shown, folds?.nested);
    if (!target) { cx?.notify(); return; }
    const col = columnOf(target), last = col === b.columns[b.columns.length - 1];
    const view = this.shownView();
    const need = revealNeeds({ matches: true, view, col, last, lastFolded: this.lastFolded, folded: this.folded });
    if (need.unfoldLast) this.lastFolded = false;
    // Past its column's drawn cards (in either view): drawn as a card that landed there is.
    this.pin = nextPin(this.pin, target.id, "reveal");
    if (need.openSection) { const next = new Set(this.folded ?? [b.columns[b.columns.length - 1]]); next.delete(col); this.folded = next; }
    this.dropReveal();
    this.revealScroll = ScrollHandle.new();
    this.revealCols = ScrollHandle.new();
    this.revealed = { id: target.id, col, view, at: Date.now(), scrolled: false, lit: true };
    cx?.notify();
  }
  // The last reveal's scroll handles, released (a released handle throws if used, so they're forgotten too).
  dropReveal() {
    for (const h of [this.revealScroll, this.revealCols]) if (h) h.release();
    this.revealScroll = null;
    this.revealCols = null;
  }
  // The lit border goes out on the 400 ms beat once REVEAL_MS is over.
  revealBeat(cx) {
    const rv = this.revealed;
    if (rv?.lit && !revealLit(rv, rv.id)) { rv.lit = false; cx?.notify(); }
  }

  // Specs' Build N slices… (BUILD_ASK): this board's start dialog for that spec's one card (ask.file). The screen
  // of that workspace takes it (a tab or pane of it after 1.5 s, if the screen hasn't), once, within 15 s. A card
  // made a moment ago (Add to board) may not have reached this copy yet: the cards are read once more first.
  buildAsked(cx) {
    const ask = shared(BUILD_ASK) ?? null;
    if (!ask?.at || ask.taken || !this.loaded || ask.ws !== this.workspace || !ask.file) return;
    const age = Date.now() - ask.at;
    if (age < 0 || age > 15000 || (!this.follow && age < 1500)) return;
    setShared(BUILD_ASK, { ...ask, taken: true });
    const task = this.tasks.find((x) => x.file === ask.file);
    if (task) return this.openBuild(task);
    const ws = this.workspace;
    cx.spawn(async (cx) => {
      const fresh = ws ? await loadTasks(ws).catch(() => null) : null;
      const found = ws === this.workspace ? fresh?.find((x) => x.file === ask.file) ?? null : null;
      if (!found) { notify({ title: "Couldn't open Build slices…", body: `${ask.spec?.title ?? "The spec"}'s card isn't on the board now.`, level: "error" }); return; }
      this.tasks = fresh;
      cx.notify();
      this.openBuild(found);
    });
  }

  // Specs changed something here (a spec withdrawn, put back or declined): the cards and their specs are read again.
  specsAsked(cx) {
    const at = shared("workspaces.specs.changed") ?? null;
    if ((at?.at ?? null) === this.specsAt) return;
    const first = this.specsAt === undefined;
    this.specsAt = at?.at ?? null;
    if (!first && this.loaded && at?.workspace === this.workspace) this.load(cx);
  }

  // Why no agent may start on this card (nobuildfacts.js: its spec was withdrawn, declined or deleted, or isn't there), or null. Its own spec:,
  // else, for a card with slice cards under it, the spec most of them name.
  noBuild(task) {
    if (task?.deletedSpec) return cantBuild(null, task);
    const id = String(task?.spec ?? "").trim() || (task && !isGroupCard(task) && !offersStart(this.slices, task) ? mainSpecOf(task, this.tasks) : "");
    if (!id) return null;
    return cantBuild(this.tasks.find((x) => String(x.spec ?? "").toLowerCase() === id.toLowerCase() && x.specInfo)?.specInfo ?? null);
  }

  // What a card offers in its column (cardmenufacts.js): its buttons, whether "Agent ended" shows, its menu.
  // stalled: a spec card's stalled slices (stalledOf), asked only for its menu.
  actionsOf(task, b, ag = agents(), tm = terminals(), stalled = []) {
    const a = agentOf(task, ag, tm);
    return cardActions({ column: b.columns.includes(task.status) ? task.status : b.columns[0], live: Boolean(a?.live), ended: Boolean(a && !a.live),
      tree: Boolean(task.treeThere), parent: !offersStart(this.slices, task), openPr: this.openPrList(task).length > 0, stalled, off: this.noBuild(task)?.short ?? null }, b);
  }

  // A spec card's stalled slices (a row in flight whose builder closed: planOf's stalled, the rule Build slices… and
  // Specs read), for its menu's Put back; none with Specs off here (spec unstart is refused then), or for another card.
  stalledOf(task, ag = agents(), tm = terminals()) {
    const def = defOf(this.workspace);
    if (!def || !task?.rows?.length || !String(task.spec ?? "").trim() || task.specsOn === false) return [];
    const main = String(task.spec).trim().toLowerCase();
    const info = this.tasks.find((x) => String(x.spec ?? "").toLowerCase() === main && x.specInfo)?.specInfo ?? null;
    // None while its Put back runs: the card lists the slices until its file is read again, and a second press would
    // only be refused (cardmenufacts.js putBackGate).
    try { return this.putGate.hide(task.file, (planOf(def, task, this.tasks, info, ag, tm).stalled ?? []).map((x) => x.slice)); }
    catch (e) { console.error(`ws-board: stalled slices on ${task.id}: ${message(e)}`); return []; }
  }

  // Put back S1… (a spec card's menu): herdr-ws-spec spec unstart for those slices, as Specs' Put back runs it. What it
  // kept in git is said once (boardplan.js putBackWords); a refusal's words are said (a builder came on since the
  // menu opened: who), and nothing changed. The card's file changing redraws the board. Once at a time for a card: a
  // second pick while it runs is dropped.
  putBack(task, slices) {
    const ws = this.workspace, spec = String(task?.spec ?? "").trim();
    if (!ws || !spec || !slices?.length) return;
    const bin = specBin(), gate = this.putGate;
    if (!gate.begin(task.file)) return;
    exec(bin, ["spec", "unstart", spec, ...slices, "--workspace", ws, "--json"], { timeout: 30000 })
      .catch((e) => ({ code: 1, stdout: "", stderr: message(e) }))
      .then((r) => {
        gate.end(task.file);
        let j = null;
        try { j = JSON.parse(String(r?.stdout ?? "").trim() || "null"); } catch {}
        if (!j?.ok) {
          const why = j?.message ?? (String(r?.stderr ?? "").trim().split("\n").pop() || "herdr-ws-spec refused it.");
          notify({ title: `${task.id}: nothing was put back`, body: why, level: "error" });
          return;
        }
        const w = putBackWords(j);
        if (w) notify({ title: `${task.id}: ${w.title}`, body: w.body, level: "success" });
      });
  }

  // The card's menu, from its ⋯ (at: under it) or its right-click (at the pointer).
  openCardMenu(task, at = null) {
    const def = defOf(this.workspace);
    if (!def) return;
    const ag = agents(), tm = terminals();
    const menu = this.actionsOf(task, boardOf(def), ag, tm, this.stalledOf(task, ag, tm)).menu;
    openOverlay({ mod: "ws-board", kind: "popup", width: menu.some((m) => m.off) ? 300 : 230, height: cardMenuHeight(menu), ...(at ? { at } : {}),
      props: { dialog: "menu", workspace: this.workspace, owner: this.copyId, task: { file: task.file, id: task.id, title: task.title }, menu } });
  }

  // A pick in a card's menu this copy opened: done on the card as it is now (a move, a start, a dialog).
  menuAsked(cx) {
    const ask = shared(MENU_ASK) ?? null;
    if (!ask || ask.at === this.menuSeen) return;
    this.menuSeen = ask.at;
    if (ask.owner !== this.copyId || Date.now() - ask.at > 15000) return;
    const task = this.tasks.find((x) => x.file === ask.file);
    if (!task) { notify({ title: "Couldn't do that", body: "The card isn't on the board now.", level: "error" }); return; }
    if (ask.act === "startwith") {
      const never = this.noBuild(task);
      if (never) { notify({ title: `Couldn't start ${task.id}`, body: never.why, level: "error" }); return; }
      return this.openStartWith(task);
    }
    if (ask.act === "open") return this.openTask(task);
    if (ask.act === "goto") return run("agent.focus", { terminal: task.terminal });
    if (ask.act === "putback") return this.putBack(task, Array.isArray(ask.slices) ? ask.slices : []);
    if (ask.act === "move" && ask.column && ask.column !== task.status) { this.move(task, ask.column, cx); cx.notify(); }
  }

  // A Start with… this copy opened: the card as it is now, started through start().
  startWithAsked(cx) {
    const ask = shared(START_WITH) ?? null;
    if (!ask || ask.at === this.startAsked) return;
    // Specs' Start <card> (ws-specs, owner "screen"): the layout's board of that workspace takes it
    // once its cards are read (Specs shows that board as it asks).
    const screen = ask.owner === "screen";
    if (screen && (!this.follow || !this.loaded || this.workspace !== ask.ws)) return;
    this.startAsked = ask.at;
    if ((screen ? false : ask.owner !== this.copyId) || Date.now() - ask.at > 15000) return;
    // Build together… for loose cards: this copy makes the group card, then starts its builder.
    if (ask.group) return this.makeGroup(ask.group, ask.over ?? {}, cx);
    const go = (task) => {
      if (ask.clearSel) this.clearSel(cx);
      this.start(task, Boolean(ask.worktree), cx, ask.over ?? null);
    };
    const task = this.tasks.find((x) => x.file === ask.file);
    if (task) return go(task);
    // Not among the cards this copy read: a card made a moment ago outside the board (Build slices from Specs,
    // just after its Add to board made the spec's card) may not have reached it yet. Read the tasks once more
    // before saying it's gone.
    const ws = this.workspace;
    cx.spawn(async (cx) => {
      const fresh = ws ? await loadTasks(ws).catch(() => null) : null;
      // The board moved to another workspace meanwhile: its settings aren't this card's, so nothing starts.
      if (ws !== this.workspace) { notify({ title: "Couldn't start that card", body: "The board moved to another workspace before it started.", level: "error" }); return; }
      const found = fresh?.find((x) => x.file === ask.file) ?? null;
      if (!found) { notify({ title: "Couldn't start that card", body: "Its file is gone.", level: "error" }); return; }
      this.tasks = fresh;
      cx.notify();
      go(found);
    });
  }

  // Build N slices… (or Build N cards… on a group card): the start dialog, which asks this copy to start
  // what it picked (startWithAsked). From the selection bar: `mode` "loose" (no card yet: the dialog names
  // the group) or "picked" (cards under `task`), with the selected cards' files.
  // Specs' Build N slices… opens it on the spec's one card, as the card's own button does.
  openBuild(task, mode = "parent", picked = []) {
    openOverlay({
      mod: "ws-board", kind: "dialog", width: 580, height: 640, modal: true,
      props: { dialog: "build", workspace: this.workspace, task: task ? { ...task } : null, owner: this.copyId, mode, picked: [...picked] },
    });
  }

  // --- the selection (selectfacts.js): this copy's own, by card file, in the order picked ---

  // Why a card can't be selected now, or null.
  refusalOf(task, ag = agents(), tm = terminals()) {
    const def = defOf(this.workspace);
    if (!def) return "";
    const a = agentOf(task, ag, tm);
    return refusal(task, { columns: boardOf(def).columns, kids: slicesFor(this.slices, task)?.kids ?? [], agent: a?.live ? a.name : null, group: isGroupCard(task), off: this.noBuild(task)?.why ?? null });
  }

  // ⌘-click (Ctrl-click): selects the card, or unselects it; a card that can't be selected flashes amber
  // and the bar says why. The board takes the keyboard, so Esc reaches it.
  toggleSel(task, cx) {
    this.handle.focus();
    const now = Date.now();
    if (this.sel.has(task.file)) {
      const next = new Set(this.sel);
      next.delete(task.file);
      this.sel = next;
      this.selSay = null;
    } else {
      const why = this.refusalOf(task);
      if (why) { this.selFlash = { file: task.file, at: now }; this.selSay = { text: why, at: now }; }
      else { this.sel = new Set([...this.sel, task.file]); this.selSay = null; }
    }
    cx.notify();
  }

  clearSel(cx) {
    if (!this.sel.size && !this.selSay) return false;
    this.sel = new Set();
    this.selSay = null;
    cx.notify();
    return true;
  }

  // On the board's 400 ms beat: a card that left the board, moved to the last column, got cards under it
  // or an agent leaves the selection; a flash or a refusal whose time is up goes.
  // The tab bar's × (viewclose.js), full size only: the search, the selection and a lit card go, back to the terminals.
  closeAsked(cx) {
    if (!this.follow) return;
    const a = closeAskFor("board", this.closeSeen);
    if (!a) return;
    this.closeSeen = a.id; takeClose(a);
    if (this.taskSearch.value()) this.taskSearch.set_value("");
    if (this.ghSearch?.value()) this.ghSearch.set_value("");
    this.sel = new Set(); this.selSay = null; this.selFlash = null;
    this.dropReveal();
    leaveView("board");
    cx.notify();
  }

  pruneSel(cx) {
    if (props()?.dialog) return;
    let changed = false;
    if (this.sel.size && this.loaded) {
      const ag = agents(), tm = terminals();
      const kept = keptSelection(this.sel, this.tasks, (x) => !this.refusalOf(x, ag, tm));
      if (kept !== this.sel) { this.sel = kept; changed = true; }
    }
    const old = (x, ms) => { const d = Date.now() - (x?.at ?? 0); return !(d >= 0 && d < ms); };
    if (this.selFlash && old(this.selFlash, FLASH_MS)) { this.selFlash = null; changed = true; }
    if (this.selSay && old(this.selSay, REFUSAL_MS)) { this.selSay = null; changed = true; }
    if (changed) cx.notify();
  }

  // What the bar shows (barState), for the cards drawn now (`drawn`: their files).
  selState(drawn) {
    const byFile = new Map(this.tasks.map((x) => [x.file, x]));
    const chosen = [...this.sel].map((f) => byFile.get(f)).filter(Boolean);
    const low = (v) => String(v ?? "").toLowerCase();
    const selected = chosen.map((x) => ({ id: x.id, file: x.file, parent: this.slices?.parentOf?.get(low(x.id)) ?? null }));
    const parents = new Map();
    const ag = agents(), tm = terminals();
    for (const c of selected) {
      if (!c.parent || parents.has(low(c.parent))) continue;
      const entry = this.slices.parents.get(low(c.parent));
      const card = this.tasks.find((x) => low(x.id) === low(c.parent));
      const a = card ? agentOf(card, ag, tm) : null;
      parents.set(low(c.parent), { id: c.parent, group: Boolean(entry?.group), builder: a?.live ? a.name : null, card });
    }
    const say = this.selSay;
    const fresh = say && (() => { const d = Date.now() - say.at; return d >= 0 && d < REFUSAL_MS; })();
    const st = barState({ selected, parents, hidden: chosen.filter((x) => !drawn.has(x.file)).length, flash: fresh ? say.text : null });
    return { ...st, files: chosen.map((x) => x.file), parentCard: st.parent ? parents.get(low(st.parent))?.card ?? null : null };
  }

  // Build together…: the start dialog for the selected cards.
  buildSelected(st) {
    if (!st.can) return;
    if (st.kind === "loose") this.openBuild(null, "loose", st.files);
    else if (st.kind === "picked" && st.parentCard) this.openBuild(st.parentCard, "picked", st.files);
  }

  // The bar floating at the bottom of the columns or the list: the count, a sentence (amber when it's a
  // reason), Build together… and Clear. Narrow (a pane beside the terminals), a reason goes on its own
  // line above the count and the buttons.
  selectionBar(st, t) {
    const stop = (_e, cx) => cx.stop_propagation();
    const narrow = this.width > 0 && this.width < 520;
    const button = (id, text, primary, on, action) => h_flex().id(id).h(26).px(10).flex_none().items_center().rounded(7).text_size(12).font_medium()
      .when(primary, (el) => el.bg(t.solid).text_color(t.solid_foreground))
      .when(!primary, (el) => el.border_1().border_color(t.input).bg(t.raised).text_color(t.foreground))
      .when(!on, (el) => el.opacity(0.45)).when(on, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)))
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); if (on) action(cx); }).child(text);
    const count = st.count ? div().flex_none().font_medium().text_color(t.foreground).child(st.count) : null;
    const quiet = !st.warn && (st.say === "Esc clears" || /^\d+ not shown$/.test(st.say));
    const say = div().min_w(0).text_size(quiet ? 11.5 : 12).text_color(st.warn ? t.working : t.dim).child(st.say);
    const buttons = st.count ? [
      button("sel-build", "Build together…", true, st.can, () => this.buildSelected(st))
        .when(!st.can, (el) => el.tooltip(st.say)),
      button("sel-clear", "Clear", false, true, (cx) => this.clearSel(cx)),
    ] : [];
    const wide = st.warn && st.count;
    const bar = (narrow && wide
      ? v_flex().w_full().gap(6).child(say).child(h_flex().flex_wrap().gap(8).items_center().children([count, div().flex_1(), ...buttons].filter(Boolean)))
      : h_flex().gap(10).items_center().when(wide, (el) => el.w_full())
        .children([count, say.when(wide, (el) => el.flex_1()), ...buttons].filter(Boolean)))
      .id("sel-bar").max_w_full().pl(14).pr(st.count ? 6 : 14).py(6).rounded(11).bg(t.popover).border_1().border_color(t.input).shadow_lg()
      .text_size(12.5).on_mouse_down("left", stop).on_click(stop);
    return h_flex().absolute().left(0).right(0).bottom(14).px(14).justify_center().child(bar);
  }

  openStartWith(task) {
    openOverlay({
      mod: "ws-board", kind: "dialog", width: 600, height: 600, modal: true,
      props: { dialog: "start", workspace: this.workspace, task: { ...task }, owner: this.copyId },
    });
  }

  // Board or List: what was picked here, else List in a narrow pane beside the terminals
  // (its width unknown yet counts as narrow), else Board.
  shownView(github = false) {
    const picked = github ? this.gh.view : this.view;
    return picked ?? (this.beside && !(this.width >= PANE_BOARD) ? "list" : "board");
  }

  // A board's own state, as it opens.
  reset() {
    this.tasks = [];
    if (this.taskSearch?.value()) this.taskSearch.set_value(""); // another workspace's cards: not its search
    this.loaded = false;
    this.busy = {}; // task id -> "start" | "worktree"
    this.drag = null; // { id, from, moved }
    this.over = null;
    this.dropped = 0;
    this.sel = new Set(); // the selected cards' files (⌘-click), this copy's own
    this.selFlash = null; // { file, at }: a card that can't be selected, its border amber for FLASH_MS
    this.selSay = null; // { text, at }: why, in the bar, for REFUSAL_MS
    this.tipGone = null; // the id of a clicked opener whose tooltip is held back (tip())
    this.tipOver = null; // the id of the tip() element under the pointer
    // Remembered: which view, and the list's folded sections
    // (null until changed: the last column, done, starts folded).
    // Board or List as picked here; null until picked (shownView() decides).
    this.view = ["list", "board"].includes(this.pref("view")) ? this.pref("view") : null;
    const folded = this.pref("folded");
    this.folded = folded ? new Set(JSON.parse(folded)) : null;
    // The board view's last column folded to a strip (it starts open).
    this.lastFolded = this.pref("col.folded") === "1";
    // The one card drawn even past its column's drawn cards (longlistfacts.js): the last that came into a column while
    // this board was open (a drop, a move in the dialog, an agent's), was added, or Open on board asked for.
    // { id, why, at } (boardlistfacts.js nextPin): a column change read from the files doesn't take a revealed, added
    // or dropped card's place for a while.
    this.pin = null;
    // The fold whose "Show N more" was pressed last: { key: card id, end } (an unfolded GROUP or spec card's rows).
    this.foldPaged = null;
    // The folds' windows for the cards being drawn (boardlistfacts.js boardDraw), read by sliceFold().
    this.foldWins = new Map();
    // The column or section whose "Show 20 more" or "Show 20 earlier" was pressed last: { key, end } (longlistfacts.js).
    this.paged = null;
    this.addedSeen = shared("workspaces.board.added")?.at ?? null; // the last added task already looked at (addedAsked())
    // The card Open on board showed (revealCard): { id, col, view, at, scrolled, lit }, and the handles of the areas it
    // scrolled (its column's list or the list, and the columns' row when they scroll sideways).
    this.dropReveal();
    this.revealed = null;
    // Open PR…'s reads for this workspace (openPrBeat): the cards changed since the last, and when it was.
    this.prChanged = new Set();
    this.prReadAt = 0;
    // Tasks (this board) or GitHub (the workspace's GitHub project board).
    this.source = this.pref("source") === "github" ? "github" : "tasks";
  }

  // What a board remembers: per tab, and the screen per workspace.
  pref(key) { return localStorage.getItem(this.follow ? `${this.workspace}:${key}` : key); }
  keep(key, value) { localStorage.setItem(this.follow ? `${this.workspace}:${key}` : key, value); }

  // The screen: another workspace is shown, so it's that one's board from here.
  // What was being read for the last one lands in the state left behind.
  retarget(cx) {
    // Shown in place of the terminals, it takes the keyboard from them: keys typed
    // at a board mustn't land in a terminal nobody sees.
    const showing = shared("workspaces.screen")?.screen === "board";
    if (showing && !this.showing) this.handle.focus();
    this.showing = showing;
    const ws = shared("workspaces.active") ?? null;
    if (ws === this.workspace) return;
    this.workspace = ws;
    this.reset();
    this.ghReset();
    this.load(cx);
    this.ghBeat(cx);
    cx.notify();
  }

  load(cx) {
    cx.spawn(async (cx) => {
      const ws = this.workspace;
      const tasks = ws ? await loadTasks(ws, this.readSpecs) : [];
      if (ws !== this.workspace) return;
      if (this.loaded) {
        const was = new Map(this.tasks.map((x) => [x.id, x.status]));
        for (const x of tasks) if (was.has(x.id) && was.get(x.id) !== x.status) this.pin = nextPin(this.pin, x.id, "seen");
      }
      // Open PR…'s git facts: read again on a beat for the cards whose branch, worktree, pull request or column changed.
      for (const f of changedCards(this.tasks, tasks)) this.prChanged.add(f);
      // Each card keeps what was known of its spec until it's read again, so a withdrawn one's Start doesn't blink on.
      const known = new Map(this.tasks.filter((x) => x.specInfo).map((x) => [String(x.spec).toLowerCase(), x.specInfo]));
      for (const x of tasks) if (x.spec && !x.specInfo) x.specInfo = known.get(String(x.spec).toLowerCase()) ?? null;
      this.tasks = tasks;
      this.loaded = true;
      this.cardAsked(cx);
      this.addedAsked();
      cx.notify();
      await specsRead(tasks);
      if (this.tasks === tasks) cx.notify();
    });
  }

  async update(task, fields) {
    for (let i = 0; ; i++) {
      const old = await readTextFile(task.file);
      if (old === null) throw new Error("its file is gone");
      const cols = boardOf(defOf(this.workspace) ?? {}).columns;
      try { return await writeTextFile(task.file, closedRows(withFields(old, fields), fields, cols), old); }
      catch (e) { if (i >= 2) throw e; } // changed under us: read it again
    }
  }

  move(task, column, cx) {
    task.status = column; // shown at once; the folder watch confirms it
    this.pin = nextPin(this.pin, task.id, "move"); // stays in sight if it lands past its column's drawn cards
    cx.spawn(async (cx) => {
      try { await this.update(task, { status: column }); }
      catch (e) { notify({ title: `Couldn't move ${task.id}`, body: message(e), level: "error" }); this.load(cx); }
    });
  }

  // `over` (Start with…, startfacts.js): another agent, folder and first message for
  // this start only; the rest (status, terminal, tab, started, worktree) is the same.
  // `stay`: Shift held on Start or Worktree: the new tab or space is made without being shown
  // (focus: false), so the board stays in view for the next card.
  // A build (Build slices…, `over.build`): one at a time per parent card, in every copy (BUILDING), and
  // none while the card's own agent runs, read from its file as it is now.
  // done(why, started): called once it's over, with null when the agent started and the card recorded it,
  // else what went wrong; started tells whether the agent's tab was made (makeGroup notes it on the group card).
  start(task, worktree, cx, over = null, stay = false, done = null) {
    const def = defOf(this.workspace);
    if (!def || this.busy[task.id]) { done?.("A start of this card was already under way."); return; }
    const build = Boolean(over?.build);
    if (build && building(task.file)) { notify({ title: `${task.id}'s builder is being started`, body: "One start at a time: its agent shows on the card in a moment." }); done?.(null); return; }
    const b = boardOf(def);
    this.busy[task.id] = worktree ? "worktree" : "start";
    const stamp = Date.now();
    if (build) BUILDING.set(task.file, stamp);
    cx.notify();
    cx.spawn(async (cx) => {
      let failed = "The start stopped before its agent was there.";
      let started = false; // the agent's tab or space was made
      try {
        if (build) {
          const head = split((await readTextFile(task.file)) ?? "").head;
          const now = agentOf({ ...task, terminal: field(head, "terminal"), tab: field(head, "tab") }, agents(), terminals());
          if (now?.live) throw new Error(`Its builder (${now.name}) is running already: Go to on the card shows it.`);
        }
        // Never on the card of a spec that was withdrawn, declined or deleted, or isn't there, read now: every start comes through here (the card's
        // buttons, Start with…, Build slices…, Specs' own Start, Build and Start again…). A group's plan leaves such a card out.
        const specId = String(task.spec ?? "").trim() || (build && !isGroupCard(task) ? mainSpecOf(task, this.tasks) : "");
        const info = specId ? await specInfo(def.id, specId) : null;
        const never = cantBuild(info, task);
        if (never) throw new Error(never.why);
        // A card with its own worktree runs there, unless it's made a new one or Start with… says where.
        const tree = !worktree && !over && task.worktree ? expand(task.worktree) : null;
        const own = tree && await fs.exists(tree).catch(() => false) ? tree : folderPath(def, task.folder);
        const who = whoStarts(over, task.agent || b.agent, own);
        const folder = who.folder, name = who.name;
        // The titles of its decisions as they are now (a card loaded earlier may predate a rename).
        if (!over && task.adrs?.length) task.adrTitles = { ...task.adrTitles, ...await adrTitles(def.id, task.adrs) };
        // Specs' lines as they are now: on or off here, and the slice card's spec read again.
        if (!over) {
          task.specsOn = (await specsGate(def.id, true)).on;
          if (task.specsOn && task.spec) task.specInfo = info;
        }
        const text = over ? firstMessage(over.text, task) : brief(task, b);
        const preset = who.preset ? presetsFor(def.id).find((x) => x.name === name) : null;
        let argv, first;
        // A build's Run on (over.run): another agent, model or effort than the pick's own.
        const run = hasRun(over?.run) ? over.run : null;
        if (preset) {
          const known = run?.on ? await knownAgents().catch(() => []) : [];
          ({ argv, task: first } = presetLaunch(preset, text, run, known.find((a) => agentKey(a.key) === run?.on)?.run));
        } else {
          const known = await knownAgents().catch(() => []);
          argv = known.find((a) => a.key === name)?.run ?? [name];
          if (run) argv = withKnobs(argv, run.model, run.effort);
          first = text;
        }
        ({ argv, task: first } = withTask(argv, first));
        let made, extra = {};
        if (worktree) {
          const wt = await makeWorktree(folder, task);
          // The repo's setup script (the Worktrees screen's Scripts), once per worktree.
          // If it fails the agent doesn't start; Worktree again tries it again.
          await setUp({ home, readTextFile, writeTextFile, exec }, { ws: def.id, repo: wt.name, path: wt.path, main: wt.repo, branch: wt.branch });
          made = await herdr("space.new", { folder: wt.path, tab: task.id, argv, ...(first ? { task: first } : {}), ...(stay ? { focus: false } : {}) });
          extra = { worktree: tilde(wt.path), branch: wt.branch };
        } else {
          const space = spaceFor(def, folder);
          made = space
            ? await herdr("tab.new", { space: space.id, name: task.id, folder, argv, ...(first ? { task: first } : {}), ...(stay ? { focus: false } : {}) })
            : await herdr("space.new", { folder, tab: task.id, argv, ...(first ? { task: first } : {}), ...(stay ? { focus: false } : {}) });
        }
        started = true;
        await this.update(task, { status: b.start, terminal: made.terminal ?? null, tab: made.tab ?? null, started: today(), ...extra });
        // A build's pick is remembered once its agent started (Build slices…'s "build" pick).
        // Where the dialog's pick came from (buildfacts.js buildKeep): the workspace's own (the Specs gear's Only in),
        // the pick for every workspace (settings.jsonc, as before), or nowhere (its own stays as it is).
        if (build && over.keep !== "none") {
          const id = `${over.kind === "agent" ? "agent" : "preset"}:${over.name}`;
          const kept = await (over.keep === "own" ? saveOwnBuildPick(def.id, id, over.run) : saveBuildPick(id, over.run)).catch((e) => message(e));
          if (kept) notify({ title: "Who builds isn't remembered", body: kept, level: "warning" });
        }
        failed = null;
      } catch (e) {
        failed = message(e);
        notify({ title: `Couldn't start ${task.id}`, body: failed, level: "error" });
      }
      try { await done?.(failed, started); } catch (e) { console.error(`ws-board: after starting ${task.id}: ${message(e)}`); }
      delete this.busy[task.id];
      // Only this start's own entry: one that expired and was taken by a later start stays the later one's.
      if (build && BUILDING.get(task.file) === stamp) BUILDING.delete(task.file);
      cx.notify();
    });
  }

  // Build together…'s Start for loose cards (the dialog hands this copy { files: every selected card, name, shownId } and the
  // pick in `over`). The cards are read once more; the GROUP card is made as tasks/group-<slug>.md, its id from the
  // name (buildfacts.js groupIdFrom: -2, -3 on a name taken, never a ticket id; read again: a group that took the id
  // the dialog showed makes it the next one; the write refuses a file that exists), then `parent:` is written on each
  // card over the text just read (over a parent: naming a card that isn't on the board too): a card that can't be written
  // is left out and named, the others go on, and the group card then lists only the cards under it. The
  // selection is cleared and the builder starts as the group card's agent in the workspace's root. A
  // builder that didn't start leaves a note on the group card; its Build cards… starts it again.
  makeGroup(g, over, cx) {
    const def = defOf(this.workspace);
    const files = (Array.isArray(g?.files) ? g.files : []).map(String);
    if (!def || files.length < 2) return;
    if (files.some(grouping)) { notify({ title: "These cards are being put under a group card", body: "One start at a time: the group card shows on the board in a moment." }); return; }
    const stamp = Date.now();
    for (const f of files) GROUPING.set(f, stamp);
    const release = () => { for (const f of files) if (GROUPING.get(f) === stamp) GROUPING.delete(f); };
    cx.spawn(async (cx) => {
      // Once a card is under it, the group card stays, and a failure from there is noted on it.
      let id = "", file = "", grouped = false;
      try {
        const b = boardOf(def);
        const name = groupName(g.name);
        if (!name) throw new Error("The group has no name.");
        const tasks = await loadTasks(def.id);
        await specsRead(tasks);
        // What a group's id steps over: the tasks folder's files as they are now, every card's id and parent: line.
        const taken = async () => { let names = []; try { names = await fs.readdir(tasksDir(def.id)); } catch {} return groupTaken(names, tasks); };
        id = groupIdFrom(name, await taken());
        const plan = planOf(def, { id, title: name, file: `${tasksDir(def.id)}/${id}.md` }, tasks, null, agents(), terminals(), { kind: "loose", picked: files });
        if (plan.count < 2) throw new Error(`${plan.count ? `Only ${plan.build[0].card} can` : "None of them can"} be built now: ${plan.out.map((o) => `${o.card}: ${o.why}`).join("; ")}. Building together needs two cards.`);
        // The group card first, so no card is ever under a group whose card doesn't exist.
        let text = "";
        for (let i = 0; ; i++) {
          file = `${tasksDir(def.id)}/${id}.md`;
          text = groupCardText({ id, name, status: b.start, created: today(), cards: plan.build.map((r) => ({ id: r.card })) });
          try { await writeTextFile(file, text, null); break; }
          catch (e) {
            const next = groupIdFrom(name, await taken());
            if (i >= 4 || next === id) throw new Error(`Couldn't make the group card ${id}: ${message(e)}`);
            id = next;
          }
        }
        // parent: on each card, over the text read now; a card that moved, got a parent or an agent, or whose
        // file changed between the read and the write, is left out.
        const under = [], failed = [];
        const cols = b.columns;
        for (const r of plan.build) {
          const old = await readTextFile(r.file).catch(() => null);
          if (old === null) { failed.push({ ...r, why: "its file is gone" }); continue; }
          const head = split(old).head;
          const st = (field(head, "status") || "").toLowerCase();
          const up = field(head, "parent");
          const live = agentOf({ id: r.card, terminal: field(head, "terminal"), tab: field(head, "tab") }, agents(), terminals());
          // A parent: naming a card that was on the board at the read is kept; one naming none (a deleted group's) is replaced.
          const own = up && up.toLowerCase() === String(r.card).toLowerCase();
          if (own || (up && tasks.some((x) => String(x.id).toLowerCase() === up.toLowerCase()))) { failed.push({ ...r, why: own ? "its card says parent: its own id" : `it's under ${up} now` }); continue; }
          if (cols.includes(st) && cols.indexOf(st) >= cols.indexOf(b.finish)) { failed.push({ ...r, why: `it moved to ${label(st)}` }); continue; }
          if (live?.live) { failed.push({ ...r, why: `${live.name} is running on it` }); continue; }
          try { await writeTextFile(r.file, withFields(old, { parent: id }), old); under.push(r); grouped = true; }
          catch (e) { failed.push({ ...r, why: "its file changed on disk before parent: could be written" }); }
        }
        const named = (xs) => xs.map((f) => `${f.card}: ${f.why}`).join("; ");
        if (!under.length) {
          // Nothing went under it: the card just made goes to the Trash as the board deletes a card, only while
          // it's still as it was made. A mod may not remove a file under ~/.herdr itself (fs writes only its own
          // folder), so it's the same shell step as Delete.
          let stays = "it has changed since it was made, so it stays";
          try {
            const now = await readTextFile(file).catch(() => null);
            if (now === null) stays = ""; // gone already: nothing stays
            else if (now === text) {
              const r = await exec("sh", ["-c", TRASH, "sh", file, `${workspacesDir()}/.trash`]);
              stays = r.code === 0 ? "" : `it couldn't be moved to the ${trashName()} (${oneLine(r.stderr) || `exit ${r.code}`}), so it stays`;
            }
          } catch (e) { stays = `it couldn't be moved to the ${trashName()} (${oneLine(message(e))}), so it stays`; }
          throw new Error(`No card could be put under ${id} (${named(failed)}), so nothing has started.${stays ? ` The empty card ${id}: ${stays}; delete it from the board.` : ""}`);
        }
        if (failed.length) {
          const leftLine = `Left out at the start: ${named(failed)}.`;
          const fixed = withNoteLine(groupCardText({ id, name, status: b.start, created: today(), cards: under.map((r) => ({ id: r.card })) }), leftLine);
          // When the list can't be written again (the card changed meanwhile), the left-outs still go into its notes.
          const ok = await writeTextFile(file, fixed, text).then(() => { text = fixed; return true; }, () => false);
          if (!ok) {
            const now = await readTextFile(file).catch(() => null);
            const kept = now !== null && await writeTextFile(file, withNoteLine(now, leftLine), now).then(() => true, () => false);
            if (!kept) console.error(`ws-board: ${id}'s list couldn't be written again; ${leftLine}`);
          }
          notify({ title: `${andList(failed.map((f) => f.card))} ${failed.length === 1 ? "isn't" : "aren't"} under ${id}`, body: `${named(failed)}. The others are, and their builder starts.`, level: "warning" });
        }
        this.sel = new Set();
        this.selSay = null;
        cx.notify();
        // The first message names the card really made and the cards really under it: written again from them,
        // or, when the person edited it, the id they were shown swapped for the real one.
        const real = { ...plan, parent: { id, title: name, file }, build: under, out: [...plan.out, ...failed.map((f) => ({ ...f, code: "write", reason: f.why }))], count: under.length };
        let first = over.edited
          ? swapId(String(over.text ?? ""), String(g.shownId ?? ""), id) + (failed.length ? `\n\nLeft out at the start (not under ${id}): ${named(failed)}.` : "")
          : buildMessage(real, { finish: label(b.finish), workspace: def.name, home: home(), worktrees: await worktreeRoot(), style: over.style });
        if (!first.trim()) first = buildMessage(real, { finish: label(b.finish), workspace: def.name, home: home(), worktrees: await worktreeRoot(), style: over.style });
        const task = { file, id, kind: "group", title: name, status: b.start, folder: null, adrs: [], body: "" };
        release();
        this.start(task, false, cx, { name: over.name, kind: over.kind, folder: def.root, text: first, build: true, run: over.run ?? null, keep: over.keep ?? "default" }, false, (why, started) => why && this.noteBuilderFailed(file, why, started));
      } catch (e) {
        // Cards are under the group card already: it stays, says why on it, and its Build cards… goes on.
        if (grouped) {
          notify({ title: `${id} is made, but its builder didn't start`, body: `${oneLine(message(e))} Build cards… on ${id} starts it.`, level: "error" });
          await this.noteBuilderFailed(file, message(e), false);
        } else notify({ title: "Couldn't build them together", body: message(e), level: "error" });
      } finally {
        release();
      }
    });
  }

  // The group card stays, its cards under it, and says why its builder didn't start; its Build cards…
  // starts it again (the cards are under it already, so no second group is made). started: the agent's tab
  // was made and only this card couldn't record it, so the builder runs. `why` goes in as one line.
  async noteBuilderFailed(file, why, started = false) {
    const said = oneLine(why).replace(/[.\s]*$/, ".");
    const line = started
      ? `${today()}: The builder started, but this card couldn't record it: ${said} Its tab is named after this card.`
      : `${today()}: The builder didn't start: ${said} Build cards… on this card starts it again.`;
    for (let i = 0; i < 3; i++) {
      const old = await readTextFile(file).catch(() => null);
      if (old === null) return;
      try { await writeTextFile(file, withNoteLine(old, line), old); return; } catch {}
    }
  }

  openTask(task, status) {
    openOverlay({
      mod: "ws-board", kind: "dialog", width: 860, height: 620, modal: true,
      props: { dialog: "task", workspace: this.workspace, status, task: task ? { ...task } : null, owner: this.copyId },
    });
  }

  // One frame: the big shared values read once for all of it (framed()).
  render() {
    FRAME = new Map(); FRAME_AT = Date.now();
    try { return this.drawFrame(); } finally { FRAME = null; }
  }

  drawFrame() {
    const t = theme();
    if (props()?.dialog) return this.dialog(t);
    const def = defOf(this.workspace);
    const shell = v_flex().id("board").size_full().min_h(0).bg(t.canvas).text_size(13).text_color(t.foreground)
      // Sizes come in window px; the limits here (PANE_BOARD, LIST_MIN, COL_MIN) are in the mod's units.
      .on_size_change((size, cx) => { const w = size.width / (Number(settings().zoom) > 0 ? Number(settings().zoom) : 1); if (w !== this.width) { this.width = w; cx.notify(); } })
      // Every copy holds the keyboard once a card is ⌘-clicked (toggleSel), so Esc reaches it. Herdr binds Esc
      // only inside overlays, so on the board it arrives here, after the search box's own Esc.
      .track_focus(this.handle)
      .on_key_down((e, cx) => { if (e.key === "escape" && this.source !== "github" && this.clearSel(cx)) cx.stop_propagation(); });
    // Between two workspaces (retarget() is a moment behind): nothing of the last one.
    if (this.follow && (shared("workspaces.active") ?? null) !== this.workspace) return shell;
    if (!def) {
      return shell.items_center().justify_center().text_color(t.dim)
        .child(this.workspace ? "This board's workspace is gone." : this.follow ? "Choose a workspace in the switcher to see its board." : "Open a board from Views, in the tab bar.");
    }
    const b = boardOf(def);
    const ag = agents(), tm = terminals();
    const columnOf = (task) => (b.columns.includes(task.status) ? task.status : b.columns[0]);
    const open = this.tasks.filter((x) => columnOf(x) !== b.columns[b.columns.length - 1]).length;
    // Parents and their slices, from every card (not only those a search shows).
    this.slices = sliceView(this.tasks, b.columns, b.finish);

    const github = this.source === "github";
    // A tab or a pane beside the terminals can be narrow: its header wraps rather than lose its buttons.
    // A pane beside the terminals: one slim row of controls (Herdr's header names it); narrow,
    // without the counts and with New task as its + alone. It wraps rather than lose a button.
    const slim = this.beside, tiny = slim && !(this.width >= PANE_BOARD);
    if (slim) {
      const header = h_flex().min_h(36).flex_none().px(10).py(4).gap(8).items_center().flex_wrap().border_b(1).border_color(t.border)
        .child(this.sourceToggle(t))
        .when(!tiny, (el) => el.child(div().min_w(0).truncate().text_size(12).text_color(t.dim)
          .child(github ? (this.gh.board && this.ghRef(def) ? `${this.gh.board.title} on GitHub` : "") : `${open} open · ${this.tasks.length - open} done`)))
        .child(div().flex_1())
        .children(github ? this.ghTools(def, t) : [
          ...(tiny ? [] : [this.taskSearchBox(t, 160)]),
          this.viewToggle(t),
          h_flex().id("board-new").h(26).px(tiny ? 0 : 10).when(tiny, (el) => el.w(26).justify_center()).gap(6).flex_none().items_center().rounded(7).cursor_pointer()
            .bg(t.solid).text_color(t.solid_foreground).text_size(12).font_medium().hover((s) => s.opacity(0.88))
            .when(tiny, (el) => this.tip(el, "board-new", "New task"))
            .on_click((_e, cx) => { this.tipClicked("board-new", cx); this.openTask(null, b.columns[0]); })
            .child(svg("mods/workspace-chrome/plus.svg").size(13)).when(!tiny, (el) => el.child("New task")),
        ]);
      if (github) return shell.child(header).child(this.github(def, b, t));
      if (this.shownView() === "list") return shell.child(header).child(this.list(b, t, ag, tm, columnOf));
      return this.columns(shell, header, b, def, t, ag, tm, columnOf);
    }
    const header = h_flex().h(48).flex_none().px(16).gap(10).items_center().border_b(1).border_color(t.border)
      // Wraps only when its parts don't fit on one line: 48px when they do (the Board | List pill is 32).
      .h_auto().min_h(48).py(8).flex_wrap()
      .child(mark(def, t, 20))
      .child(div().flex_none().font_semibold().child(`${def.name} board`))
      .child(this.sourceToggle(t))
      .child(div().min_w(0).truncate().text_size(12).text_color(t.dim)
        .child(github ? (this.gh.board && this.ghRef(def) ? `${this.gh.board.title} on GitHub` : "") : `${open} open · ${this.tasks.length - open} done`))
      .child(div().flex_1())
      .children(github ? this.ghTools(def, t) : [
        this.taskSearchBox(t, 200),
        this.viewToggle(t),
        h_flex().id("board-new").h(30).px(12).gap(6).flex_none().items_center().rounded(8).cursor_pointer()
          .bg(t.solid).text_color(t.solid_foreground).text_size(12.5).font_medium().hover((s) => s.opacity(0.88))
          .on_click(() => this.openTask(null, b.columns[0]))
          .child(svg("mods/workspace-chrome/plus.svg").size(13)).child("New task"),
      ]);

    if (github) return shell.child(header).child(this.github(def, b, t));
    if (this.shownView() === "list") return shell.child(header).child(this.list(b, t, ag, tm, columnOf));
    return this.columns(shell, header, b, def, t, ag, tm, columnOf);
  }

  // The board view: a column per status.
  columns(shell, header, b, def, t, ag, tm, columnOf) {
    // How wide each open column is, for the cards' Worktree button (agentArea()).
    this.colWidth = columnWidth({ width: this.width, columns: b.columns.length, folded: this.lastFolded, squeezed: this.squeezed(b), min: COL_MIN });
    // A GROUP card's cards are rows of its fold, not cards in their columns (slicefacts.js boardCards).
    const shown = boardCards(filterTasks(this.tasks, this.taskSearch?.value()), this.tasks, this.slices);
    // The selection's bar: drawn over the columns, which scroll BAR_ROOM further while it's there.
    const st = this.selState(new Set(shown.map((x) => x.file)));
    this.barUp = st.show;
    // What each column draws: the board's ceiling shared between them (boardlistfacts.js); a folded last column none.
    const last = b.columns[b.columns.length - 1], searching = Boolean(this.taskSearch?.value());
    const d = this.draw("board", sectionsOf(b.columns, shown, columnOf, (col) => col === last && this.lastFolded), searching);
    const columns = d.sections.map((s) => this.column(s, searching, def, b, t, ag, tm));
    // Open on board (revealCard): columns that scroll sideways bring the card's column into view, once.
    const rv = this.revealed?.view === "board" && this.revealCols && this.squeezed(b) ? this.revealed : null;
    if (rv && !rv.colsScrolled) { rv.colsScrolled = true; const i = b.columns.indexOf(rv.col); if (i >= 0) this.revealCols.scroll_to_item(i); }
    return shell
      .on_mouse_up("left", (_e, cx) => { if (this.drag) { this.drag = null; this.over = null; cx.notify(); } })
      .child(header)
      // min_w(0): the columns scroll sideways inside it, so it's never wider than the board (nor is the bar).
      .child(div().flex_1().min_h(0).min_w(0).relative().flex().flex_col()
        .child(h_flex().id("board-columns").flex_1().min_h(0).items_stretch().p(12).gap(10).children(columns)
          .when(this.squeezed(b), (el) => el.overflow_x_scrollbar()).when(Boolean(rv), (el) => el.track_scroll(this.revealCols)))
        .when(st.show, (el) => el.child(this.selectionBar(st, t))));
  }

  // The Tasks side's search box, drawn as the GitHub side's: an × while it holds text, and Esc in it empties it.
  taskSearchBox(t, w) {
    return h_flex().id("task-search").w(w).h(28).flex_none().px(8).gap(6).items_center().rounded(8).border_1().border_color(t.input).bg(t.background)
      .on_key_down((e, cx) => { if (e.key === "escape" && this.taskSearch.value()) { this.taskSearch.set_value(""); cx.stop_propagation(); cx.notify(); } })
      .child(svg("mods/workspace-chrome/search.svg").size(12).flex_none().text_color(t.dim))
      .child(Input.new(this.taskSearch).flex_1().min_w(0).text_size(12).text_color(t.foreground))
      .when(Boolean(this.taskSearch.value()), (el) => el.child(div().id("task-search-x").flex_none().cursor_pointer().text_color(t.dim).hover((x) => x.text_color(t.foreground))
        .tooltip("Clear the search").on_click((_e, cx) => { this.taskSearch.set_value(""); cx.notify(); }).child(svg("mods/workspace-chrome/x.svg").size(12))));
  }

  // Board | List, as two segments: for the tasks, or (github) for the GitHub view, each remembered apart.
  viewToggle(t, github = false) {
    const now = this.shownView(github);
    const segment = (view, text, icon) => h_flex().id(`${github ? "gh-" : ""}view-${view}`).h(26).px(10).gap(6).items_center().rounded(6).cursor_pointer()
      .text_size(12).when(now === view, (el) => el.bg(t.selected).text_color(t.foreground))
      .when(now !== view, (el) => el.text_color(t.muted).hover((s) => s.text_color(t.foreground)))
      .on_click((_e, cx) => {
        if (github) this.gh.view = view; else this.view = view;
        this.keep(github ? "gh.view" : "view", view);
        cx.notify();
      })
      .child(svg(icon).size(13)).child(text);
    return h_flex().flex_none().p(2).gap(2).rounded(8).border_1().border_color(t.border).bg(t.chrome)
      .child(segment("board", "Board", "mods/ws-board/board.svg"))
      .child(segment("list", "List", "mods/ws-board/list.svg"));
  }

  // The list: a section per column (click its header to fold it), a row per task.
  list(b, t, ag, tm, columnOf) {
    const last = b.columns[b.columns.length - 1];
    const folded = this.folded ?? new Set([last]);
    const fold = (col, cx) => {
      const next = new Set(folded);
      next.has(col) ? next.delete(col) : next.add(col);
      this.folded = next;
      this.keep("folded", JSON.stringify([...next]));
      cx.notify();
    };
    // A GROUP card's cards are rows of its fold, under its row (slicefacts.js boardCards).
    const shown = boardCards(filterTasks(this.tasks, this.taskSearch?.value()), this.tasks, this.slices);
    // Not shown: hidden by the search or in a folded section.
    const st = this.selState(new Set(shown.filter((x) => !folded.has(columnOf(x))).map((x) => x.file)));
    this.barUp = st.show;
    // What each section draws: the list's ceiling shared between the open ones (boardlistfacts.js).
    const searching = Boolean(this.taskSearch?.value());
    const d = this.draw("list", sectionsOf(b.columns, shown, columnOf, (col) => folded.has(col)), searching);
    // Each section's rows as the list draws them, with its Show 20 earlier and its more line (Open on board counts them
    // to scroll).
    const parts = d.sections.map((s) => ({ ...s, earlier: this.earlierRow(`sec-earlier-${s.key}`, s.w, t), more: this.moreRow(`sec-more-${s.key}`, s.w, searching, t) }));
    const lines = parts.flatMap(({ key: col, items: tasks, shut, earlier, more, rows }) => {
      const head = h_flex().id(`sec-${col}`).h(34).flex_none().pl(14).pr(8).gap(8).items_center().cursor_pointer()
        .when(this.narrow(LIST_MIN + 40) && !this.compact(), (el) => el.min_w(LIST_MIN))
        .bg(t.chrome).border_b(1).border_color(t.border).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => fold(col, cx))
        .child(svg(`mods/workspace-chrome/chevron-${shut ? "right" : "down"}.svg`).size(11).flex_none().text_color(t.dim))
        .child(div().text_size(12).font_semibold().text_color(t.muted).child(label(col)))
        .child(div().text_size(11.5).text_color(t.dim).child(String(tasks.length)))
        .child(div().flex_1())
        .child(div().id(`sec-new-${col}`).size(24).flex().items_center().justify_center().rounded(6).text_color(t.dim)
          .hover((s) => s.bg(t.raised).text_color(t.foreground)).when(true, (el) => this.tip(el, `sec-new-${col}`, `New task in ${label(col)}`))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.tipClicked(`sec-new-${col}`, cx); this.openTask(null, col); })
          .child(svg("mods/workspace-chrome/plus.svg").size(13)));
      const line = (el) => el.pl(36).py(8).border_b(1).border_color(t.border);
      return [head, ...(earlier ? [line(earlier)] : []), ...rows.map((task) => this.row(task, col === last, b, t, ag, tm)),
        ...(more ? [line(more)] : [])];
    });
    // Open on board (revealCard): the list scrolls the card's row into view, once.
    const rv = this.revealed?.view === "list" && this.revealScroll ? this.revealed : null;
    if (rv && !rv.scrolled) {
      rv.scrolled = true;
      const i = listIndex(parts.map((p) => ({ col: p.key, shut: p.shut, ids: [...(p.earlier ? [null] : []), ...p.rows.map((x) => x.id), ...(p.more ? [null] : [])] })), rv.id);
      if (i >= 0) this.revealScroll.scroll_to_item(i);
    }
    // Narrow (a tab or a pane beside the terminals), the rows keep their width and the list scrolls sideways too.
    const wide = !this.narrow(LIST_MIN + 40);
    const list = v_flex().id("board-list").flex_1().min_h(0).when(wide, (el) => el.overflow_y_scrollbar()).when(!wide, (el) => el.overflow_scrollbar()).children(lines)
      .when(Boolean(rv), (el) => el.track_scroll(this.revealScroll))
      .when(!this.tasks.length && this.loaded, (el) => el.child(div().px(16).py(12).text_size(12).text_color(t.dim).child("No tasks yet. New task adds one.")))
      .when(st.show, (el) => el.child(div().flex_none().h(BAR_ROOM)));
    return div().flex_1().min_h(0).min_w(0).relative().flex().flex_col().child(list).when(st.show, (el) => el.child(this.selectionBar(st, t)));
  }

  // Narrow: a tab or a pane always (it may be); the full-size screen once its width is
  // known and under `least`.
  narrow(least) { return !this.follow || (this.width > 0 && this.width < least); }
  // The columns don't fit at COL_FIT each: they take COL_MIN and scroll sideways (a tab or
  // pane whose width isn't known yet counts as too narrow; the screen as wide enough).
  squeezed(b) {
    const need = b.columns.length * (COL_FIT + 10) + 24;
    return this.width > 0 ? this.width < need : !this.follow;
  }

  // A narrow pane beside the terminals: list rows of two lines (id and title, then the agent
  // or Start), without the priority and folder columns, so nothing scrolls sideways.
  compact() { return this.beside && !(this.width >= LIST_MIN); }

  // The tick a selected card or row shows (so it isn't told by colour alone); a ring in amber while a
  // row (ring) whose card can't be selected flashes.
  selMark(task, t, ring = false) {
    if (this.sel.has(task.file)) {
      return h_flex().size(15).flex_none().rounded_full().bg(t.accent).items_center().justify_center()
        .child(svg("mods/workspace-chrome/check.svg").size(10).text_color(t.accent_foreground));
    }
    if (ring && this.flashing(task)) return div().size(15).flex_none().rounded_full().border_2().border_color(t.working);
    return null;
  }
  flashing(task) { const f = this.selFlash; const d = Date.now() - (f?.at ?? 0); return f?.file === task.file && d >= 0 && d < FLASH_MS; }
  // A card's or row's click: ⌘-click (Ctrl-click) selects; a plain click opens it.
  cardClick(task, e, cx) {
    if (selectsOnClick(e?.modifiers, window()?.platform)) { this.toggleSel(task, cx); return true; }
    return false;
  }

  // Open on board in the list: the row ringed in the accent for a moment (drawn over it, so nothing in it moves).
  litRing(el, task, t) {
    if (!this.revealed?.lit || !revealLit(this.revealed, task.id)) return el;
    return el.relative().child(div().absolute().inset_0().rounded(4).border_2().border_color(t.accent));
  }

  row(task, last, b, t, ag, tm) {
    const compact = this.compact();
    const picked = this.sel.has(task.file);
    const mark = this.selMark(task, t, true); // a row has no border to flash: an amber ring where the tick goes
    const pr = task.priority && PRIORITY[task.priority] ? task.priority : null;
    const prColor = pr === "high" ? t.blocked : pr === "medium" ? t.working : t.dim;
    const pull = this.prChip(task, t, true);
    const merges = pull ? this.mergeBtns(task, t, "row") : [];
    const hub = this.ghChip(task, t);
    // A spec card (its slices are its Slices table's rows) or a GROUP card (its cards): the card's fold under its row,
    // as on the board's card, the row and the fold sharing one border below.
    const kids = slicesFor(this.slices, task);
    const fold = kids?.rows || kids?.nest ? this.sliceFold(task, kids, b, t, ag, tm, !compact) : null;
    // The fold sits under the title (left) and ends where the row's own columns start (right).
    const under = (el, left, right) => (fold ? v_flex().flex_none().border_b(1).border_color(t.border)
      .when(!compact && this.narrow(LIST_MIN + 40), (w) => w.min_w(LIST_MIN))
      .child(el).child(div().pl(left).pr(right).pb(6).child(fold)) : el.border_b(1).border_color(t.border));
    if (compact) {
      const area = this.agentArea(task, last, b, t, ag, tm, true);
      return under(this.menuHost(this.litRing(v_flex().id(`row-${task.id}`), task, t), task).flex_none().pl(14).pr(10).py(7).gap(5).cursor_pointer().when(picked, (el) => el.bg(t.selected)).when(!picked, (el) => el.hover((s) => s.bg(t.hover)))
        .on_click((e, cx) => { if (this.cardClick(task, e, cx)) return; if (!this.dialogJustClosed()) { this.tipClicked(`row-title-${task.id}`, cx); this.openTask(task); } })
        .child(h_flex().gap(10).items_center()
          .when(Boolean(mark), (el) => el.child(mark))
          .child(this.idSlot(task, t, div().flex_none().text_size(11.5).text_color(t.dim)))
          .child(this.tip(div().id(`row-title-${task.id}`).flex_1().min_w(0).truncate().text_size(13).text_color(t.foreground), `row-title-${task.id}`, task.title).child(task.title))
          .when(Boolean(hub), (el) => el.child(hub))
          .when(Boolean(pull), (el) => el.child(pull))
          .child(this.moreButton(task, t)))
        // Merge… with the agent's buttons: the first line has no room beside the chip.
        .when(Boolean(area) || merges.length > 0, (el) => el.child(h_flex().justify_end().gap(6).when(merges.length > 1, (x) => x.flex_wrap())
          .children(merges).when(Boolean(area), (x) => x.child(area)))), 14, 10);
    }
    // Merge… beside the chip, as on the card: the title gives the room, then several chips (cut), so the columns stay put.
    const several = this.prsOf(task.file).length > 1;
    const pullEl = pull && merges.length ? h_flex().gap(6).items_center().when(several, (x) => x.min_w(0).overflow_hidden()).when(!several, (x) => x.flex_none()).child(pull).children(merges) : pull;
    // In a list too narrow for both, the chips and Merge… take a second line, under the title.
    const below = mergeBelow(this.width, merges.length, Boolean(hub));
    const line = below ? h_flex() : this.litRing(h_flex().id(`row-${task.id}`), task, t);
    const host = (el) => (below ? this.litRing(v_flex().id(`row-${task.id}`), task, t).child(el).child(h_flex().pl(112).pr(12).pb(8).gap(12).items_center()
      .when(Boolean(hub), (x) => x.child(hub)).child(pullEl)) : el);
    // The tick sits in the row's left gutter (8 + 16 + the gap's 12 = the 36 a row's id always started at).
    return under(this.menuHost(host(line.h(40).flex_none().pl(8).pr(12).gap(12).items_center()
      .child(h_flex().w(16).flex_none().items_center().child(mark ?? div()))
      .child(this.idSlot(task, t, h_flex().w(64).flex_none().text_size(11.5).text_color(t.dim)))
      .child(this.tip(div().id(`row-title-${task.id}`).flex_1().min_w(0).truncate().text_size(13).text_color(t.foreground), `row-title-${task.id}`, task.title).child(task.title))
      .when(Boolean(hub) && !below, (el) => el.child(hub))
      .when(Boolean(pull) && !below, (el) => el.child(pullEl))
      .child(div().w(52).flex_none().text_size(11.5).text_color(prColor).child(pr ?? ""))
      .child(h_flex().w(120).flex_none().gap(6).items_center().text_size(11).text_color(t.dim)
        .when(Boolean(task.folder), (el) => el.child(div().min_w(0).px(6).rounded(4).bg(t.raised).truncate().tooltip(task.folder).child(base(task.folder))))
        .when(Boolean(task.branch), (el) => el.child(svg("mods/workspace-chrome/git-branch.svg").size(11).flex_none())))
      .child(h_flex().w(210).flex_none().gap(6).items_center().justify_end().child(this.agentArea(task, last, b, t, ag, tm, true) ?? div()).child(this.moreButton(task, t)))), task).flex_none()
      .when(this.narrow(LIST_MIN + 40), (el) => el.min_w(LIST_MIN))
      .cursor_pointer().when(picked, (el) => el.bg(t.selected)).when(!picked, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((e, cx) => { if (this.cardClick(task, e, cx)) return; if (!this.dialogJustClosed()) { this.tipClicked(`row-title-${task.id}`, cx); this.openTask(task); } }), 112, 12 + 52 + 12 + 120 + 12 + 210 + 12);
  }

  // A tooltip on something that opens a dialog goes once it's clicked with the pointer on it
  // (it would stay up over what it opened), and is back once the pointer has left it or is
  // on another one (the clicked thing may be gone, as Start is). While the dialog is up,
  // its backdrop keeps the board from being hovered at all.
  tip(el, id, text) {
    return el.on_hover((on, cx) => {
      if (on) { this.tipOver = id; if (this.tipGone && this.tipGone !== id) { this.tipGone = null; cx.notify(); } return; }
      if (this.tipOver === id) this.tipOver = null;
      if (this.tipGone === id) { this.tipGone = null; cx.notify(); }
    }).when(this.tipGone !== id, (x) => x.tooltip(text));
  }
  tipClicked(id, cx) { if (this.tipOver === id) { this.tipGone = id; cx?.notify(); } }

  // The task dialog just closed (a save or a delete): the second half of a double-click on its
  // button lands on the board under it, where it mustn't open or start a card.
  // The stamp is shared state, which Herdr keeps: a clock now behind it (set back) mustn't freeze the board.
  dialogJustClosed() { const d = Date.now() - (shared("workspaces.board.closed") ?? 0); return d >= 0 && d < 500; }

  // The last column folds to a strip and back, remembered per board.
  foldLast(cx) {
    this.lastFolded = !this.lastFolded;
    this.keep("col.folded", this.lastFolded ? "1" : "");
    cx.notify();
  }

  // Above a column's or section's drawn cards once its first ones gave way: "Show 20 earlier" (longlistfacts.js). page:
  // keeps what was pressed (the Tasks side's this.paged unless given; the GitHub view keeps its own).
  earlierRow(id, w, t, page = (p) => { this.paged = p; }) {
    const text = earlierLine(w);
    if (!text) return null;
    return h_flex().flex_none().items_center().text_size(12)
      .child(div().id(id).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8))
        .on_click((_e, cx) => { page(pressEarlier(w)); cx.notify(); }).child(text));
  }
  // Under a column's or section's drawn cards when some aren't drawn: "180 more · Show 20 more", the link in accent,
  // or with a search typed "180 more · narrow the search" (longlistfacts.js).
  moreRow(id, w, searching, t, page = (p) => { this.paged = p; }) {
    const m = moreLine(w, searching);
    if (!m) return null;
    return h_flex().flex_none().gap(4).items_center().text_size(12).text_color(t.dim)
      .child(`${m.count} ·`)
      .child(m.action ? div().id(id).cursor_pointer().text_color(t.accent).hover((s) => s.opacity(0.8))
        .on_click((_e, cx) => { page(pressMore(w)); cx.notify(); }).child(m.action) : div().child(m.note));
  }

  // What a Tasks view draws (boardlistfacts.js boardDraw: the cards and the unfolded folds' rows within its ceiling);
  // the folds' windows are kept for sliceFold().
  draw(view, sections, searching) {
    const d = boardDraw(view, sections, { paged: this.paged, searching, pin: this.pin?.id ?? null, foldPaged: this.foldPaged,
      foldsOf: (task) => (SLICES_OPEN.has(foldKey(this.workspace, task.id)) ? slicesFor(this.slices, task)?.kids?.length ?? 0 : 0) });
    this.foldWins = d.folds;
    return d;
  }

  // s: the column as boardDraw() gives it ({ key, items, w, rows }), from columns().
  column(s, searching, def, b, t, ag, tm) {
    const { key: col, items: tasks, w, rows: shown } = s;
    const dropping = this.drag?.moved && this.over === col && this.drag.from !== col;
    // Narrow (a tab or a pane beside the terminals), the columns keep a card's width and scroll sideways.
    const squeezed = this.squeezed(b);
    const last = col === b.columns[b.columns.length - 1];
    // Folded (as the GitHub view's finished columns): a strip with its name and count. A card
    // dropped on it still lands in that column.
    if (last && this.lastFolded) {
      return this.dropOn(col, v_flex().id(`col-${col}`).w(96).flex_none().min_h(0).rounded(10).bg(t.chrome).border_1()
        .border_color(dropping ? t.accent : t.border).p(10).gap(4).cursor_pointer().hover((s) => s.border_color(dropping ? t.accent : t.input))
        .tooltip(`Show ${label(col)}`).on_click((_e, cx) => { if (!this.drag && Date.now() - this.dropped > 300) this.foldLast(cx); })
        .child(div().min_w(0).truncate().text_size(12).font_semibold().text_color(t.muted).child(label(col)))
        .child(div().text_size(11.5).text_color(t.dim).child(String(tasks.length))));
    }
    const earlier = this.earlierRow(`col-earlier-${col}`, w, t), more = this.moreRow(`col-more-${col}`, w, searching, t);
    // Open on board (revealCard): this column's list scrolls the card into view, once (past "Show 20 earlier").
    const rv = this.revealed?.view === "board" && this.revealed.col === col && this.revealScroll ? this.revealed : null;
    if (rv && !rv.scrolled) { rv.scrolled = true; const i = cardIndex(shown.map((x) => x.id), rv.id); if (i >= 0) this.revealScroll.scroll_to_item(i + (earlier ? 1 : 0)); }
    return this.dropOn(col, v_flex().id(`col-${col}`).when(squeezed, (el) => el.w(COL_MIN).flex_none()).when(!squeezed, (el) => el.flex_1().min_w(0)).min_h(0).rounded(10).bg(t.chrome).border_1()
      .border_color(dropping ? t.accent : t.border))
      .child(h_flex().id(`col-head-${col}`).h(38).flex_none().pl(12).pr(6).gap(6).items_center()
        // The last column's header folds it; its + keeps its own click.
        .when(last, (el) => el.cursor_pointer().tooltip("Fold this column").on_click((_e, cx) => this.foldLast(cx)))
        .child(div().min_w(0).truncate().text_size(12).font_semibold().text_color(t.muted).child(label(col)))
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(String(tasks.length)))
        .child(div().flex_1())
        .child(div().id(`col-new-${col}`).size(24).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).when(true, (el) => this.tip(el, `col-new-${col}`, `New task in ${label(col)}`))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.tipClicked(`col-new-${col}`, cx); this.openTask(null, col); }).child(svg("mods/workspace-chrome/plus.svg").size(13))))
      .child(v_flex().id(`col-list-${col}`).flex_1().min_h(0).px(8).pb(this.barUp ? 8 + BAR_ROOM : 8).gap(8).overflow_y_scrollbar()
        .when(Boolean(rv), (el) => el.track_scroll(this.revealScroll))
        .when(Boolean(earlier), (el) => el.child(earlier.px(4).py(6)))
        .children(s.rows.map((task) => this.card(task, col, b, t, ag, tm)))
        .when(Boolean(more), (el) => el.child(more.px(4).py(6)))
        .when(!tasks.length && this.loaded, (el) => el.child(div().px(4).py(6).text_size(12).text_color(t.dim)
          .child(searching ? "None like that" : "Empty"))));
  }

  // A column, open or folded, as a place to drop a dragged card.
  dropOn(col, el) {
    return el
      .on_mouse_move((e, cx) => {
        if (!this.drag) return;
        // Let go outside the board (the sidebar, the tab bar, another window): no release reached
        // it, so the first move back with no button held ends the drag (else the next click moves the card).
        if (e?.pressed_button !== "left") { this.drag = null; this.over = null; cx.notify(); return; }
        if (this.over === col) return;
        this.over = col;
        if (col !== this.drag.from) this.drag.moved = true;
        cx.notify();
      })
      .on_mouse_up("left", (_e, cx) => {
        const d = this.drag;
        if (!d) return;
        this.drag = null;
        this.over = null;
        const task = this.tasks.find((x) => x.id === d.id);
        if (d.moved && task && col !== d.from) { this.dropped = Date.now(); this.move(task, col, cx); }
        cx.notify();
      });
  }

  // A task's agent: starting, live (status and Go to), or Start / Worktree.
  // `inline`: one row for the list; else wrapping, for a card.
  agentArea(task, last, b, t, ag, tm, inline) {
    const a = agentOf(task, ag, tm);
    const busy = this.busy[task.id];
    const stop = (_e, cx) => cx.stop_propagation();
    // Off: greyed, a press does nothing, with why beside it (offWords).
    const never = this.noBuild(task);
    const offButton = (id, text) => div().id(id).h(24).px(8).flex().flex_none().items_center().rounded(6).border_1().border_color(t.input)
      .text_size(11.5).text_color(t.muted).opacity(0.5).on_mouse_down("left", stop).on_click(stop).child(text);
    const offWords = () => this.tip(div().id(`off-${task.id}`).min_w(0).truncate().text_size(11.5).text_color(t.dim), `off-${task.id}`, never.why).child(never.short);
    const small = (id, text, action, tip) => div().id(id).h(24).px(8).flex().flex_none().items_center().rounded(6).border_1().border_color(t.input)
      .text_size(11.5).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .when(Boolean(tip), (el) => this.tip(el, id, tip))
      .on_mouse_down("left", stop).on_click((e, cx) => { cx.stop_propagation(); if (!this.dialogJustClosed()) { this.tipClicked(id, cx); action(cx, Boolean(e?.modifiers?.shift)); } }).child(text);
    if (busy) {
      return div().text_size(11.5).text_color(t.dim).child(busy === "worktree" ? "Making the worktree…" : "Starting…");
    }
    if (a?.live) {
      return h_flex().gap(6).items_center().text_size(11.5).text_color(t.muted).when(inline, (el) => el.justify_end())
        .child(div().size(7).flex_none().rounded_full().bg(a.status ? (t[a.status] ?? t.unknown) : t.unknown))
        .child(div().when(!inline, (el) => el.flex_1()).min_w(0).truncate().child(`${a.name} · ${a.status ? STATUS_WORD[a.status] ?? a.status : "running"}`))
        .child(small(`go-${task.id}`, "Go to", () => run("agent.focus", { terminal: task.terminal }), "Show this task's agent"));
    }
    // What its column offers (cardmenufacts.js): in Review and Done no Start and no "Agent ended" (its agent
    // finished and handed it over); the rest is in the card's ⋯ menu.
    const acts = this.actionsOf(task, b, ag, tm);
    // A list row has room for the buttons only: "Agent ended" goes into Start's tooltip there.
    const ended = acts.ended;
    // A parent with slices on the board: its work is its slices. Build N slices… where Start would be,
    // counting what the start dialog will build (buildfacts.js); nothing when none is left to build. In the last
    // column too (boardplan.js offersBuild, Specs' rule as well): a slice added since shows Build, and Start
    // moves the card back to the start column with its agent. No other button comes back there.
    if (!offersStart(this.slices, task)) {
      const def = defOf(this.workspace);
      // A spec card (rows): its own spec:; slice cards under a card: the spec most of them name.
      const main = (slicesFor(this.slices, task)?.rows ? String(task.spec ?? "") : mainSpecOf(task, this.tasks)).toLowerCase();
      const info = main ? this.tasks.find((x) => String(x.spec ?? "").toLowerCase() === main && x.specInfo)?.specInfo ?? null : null;
      // An odd card file must cost this button at most, never the board.
      let plan = null;
      // One whose spec was deleted: its rows as they were, for the greyed button.
      try { plan = def ? planOf(def, task.deletedSpec ? { ...task, spec: task.deletedSpec } : task, this.tasks, info, ag, tm) : null; }
      catch (e) { console.error(`ws-board: Build slices on ${task.id}: ${message(e)}`); }
      // Open PR… per unit with commits and no pull request (a spec card's repos), beside Build where both are.
      const prs = acts.buttons.includes("openpr") ? this.openPrButtons(task, t, inline ? "row" : "card") : [];
      const off = Boolean(never) && !last; // said even with no Build button to turn off (every slice in Review)
      if (!offersBuild(plan) && !prs.length && !off) return null;
      return h_flex().gap(6).items_center().when(!inline, (el) => el.flex_wrap()).when(inline, (el) => el.justify_end())
        .when(ended && !inline, (el) => el.child(div().w_full().text_size(11.5).text_color(t.dim).child("Agent ended")))
        .when(offersBuild(plan) && Boolean(never), (el) => el.child(offButton(`build-${task.id}`, plan.label)))
        .when(off, (el) => el.child(offWords()))
        .when(offersBuild(plan) && !never, (el) => el.child(small(`build-${task.id}`, plan.label, () => this.openBuild(task), `${ended && inline ? "Its agent ended. " : ""}${stalledTip(plan)}Pick who builds, see the order, then start one agent for them all.`)))
        .children(prs);
    }
    if (last || (!acts.buttons.length && !never)) return null;
    const where = task.treeThere ? `in its worktree${task.branch ? ` (${task.branch})` : ""}` : `in ${task.folder || "the workspace root"}`;
    const has = (id) => acts.buttons.includes(id);
    return h_flex().gap(6).items_center().when(!inline, (el) => el.flex_wrap()).when(inline, (el) => el.justify_end())
      .when(ended && !inline, (el) => el.child(div().w_full().text_size(11.5).text_color(t.dim).child("Agent ended")))
      .when(Boolean(never) && (has("start") || has("continue")), (el) => el.child(offButton(`start-${task.id}`, has("continue") ? "Continue" : "Start")))
      .when(Boolean(never), (el) => el.child(offWords()))
      .when(has("continue") && !never, (el) => el.child(small(`start-${task.id}`, "Continue", (cx, shift) => this.start(task, false, cx, null, shift), `${inline ? "Its agent ended. " : ""}Run ${task.agent || b.agent} on it again ${where}. Shift-click starts it and stays on the board.`)))
      .when(has("openpr"), (el) => el.children(this.openPrButtons(task, t, inline ? "row" : "card")))
      .when(has("start") && !never, (el) => el.child(small(`start-${task.id}`, "Start", (cx, shift) => this.start(task, false, cx, null, shift), `${ended && inline ? "Its agent ended. " : ""}Run ${task.agent || b.agent} on it ${where}. Shift-click starts it and stays on the board.`)))
      .when(has("worktree"), (el) => el.child(small(`wt-${task.id}`, !inline && this.colWidth >= WIDE_COLUMN ? "Start in worktree" : "Worktree", (cx, shift) => this.start(task, true, cx, null, shift), "Run it on a new branch in its own worktree")));
  }

  // A card's or a row's ⋯: drawn while the pointer is on it (a slot of its size otherwise, so nothing moves),
  // opening the card's menu under it (openCardMenu); the right-click on the card opens the same menu at the pointer.
  moreButton(task, t) {
    const id = `more-${task.id}`;
    if (this.hoverCard !== task.file) return div().size(18).flex_none();
    return this.tip(div().id(id).size(18).flex_none().flex().items_center().justify_center().rounded(4).text_color(t.dim).cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.moreBounds = e.bounds ?? null; })
      .on_click((_e, cx) => { cx.stop_propagation(); this.tipClicked(id, cx); this.openCardMenu(task, menuAt(this.moreBounds)); this.moreBounds = null; }), id, "More")
      .child(svg("mods/ws-board/dots.svg").size(13));
  }

  // The pointer on a card or row (its ⋯ shows), and its right-click (the card's menu at the pointer).
  menuHost(el, task) {
    return el
      .on_hover((on, cx) => { const was = this.hoverCard; if (on) this.hoverCard = task.file; else if (this.hoverCard === task.file) this.hoverCard = null; if (was !== this.hoverCard) cx.notify(); })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.openCardMenu(task); });
  }

  // A card's pull requests, each as it shows: Merged as soon as Merge… saw GitHub say so (mergecardfacts.js shownPr).
  prsOf(file) { const merges = framed(MERGE_KEY); return cardPrs(framed("workspaces.prs"), file).map((pr) => shownPr(pr, merges)); }

  // The task's pull request, as the switcher reads it from GitHub (shared
  // "workspaces.prs"): one status and its number. A click opens it. In a list
  // row both sit in one chip. On a card the number follows the chip, and wraps
  // out of sight when the card is too narrow for both. A spec card whose rows name several repos
  // has one per pull request (ghfacts.js cardPrs), each with its repo's name beside it: stacked on
  // a card, side by side in a row.
  prChip(task, t, inline) {
    const list = this.prsOf(task.file);
    if (!list.length) return null;
    if (list.length === 1 && !list[0].repo) return this.prPill(task, list[0], "", t, inline);
    const pills = list.map((pr, i) => {
      const pill = this.prPill(task, pr, i ? `-${i}` : "", t, inline);
      return pr.repo ? h_flex().gap(5).items_center().min_w(0).when(inline, (el) => el.flex_none())
        .child(div().flex_none().text_size(11).text_color(t.dim).child(pr.repo)).child(pill) : pill;
    });
    // In a row the group gives way first (clipped at its right), so the row's own columns and buttons keep their place.
    return inline ? h_flex().min_w(0).overflow_hidden().gap(8).items_center().children(pills) : v_flex().gap(4).min_w(0).children(pills);
  }
  prPill(task, pr, sfx, t, inline) {
    // Its pr: line couldn't be read yet (gh missing, signed out, no GitHub remote, not a pull
    // request's link): the icon with "?" and the reason, no click.
    if (pr.unread) {
      return h_flex().child(h_flex().id(`pr-${task.id}${sfx}`).flex_none().h(20).px(6).gap(5).items_center().rounded(5).bg(t.raised)
        .text_size(11).text_color(t.muted).tooltip(pr.tip || "This pull request couldn't be read")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => cx.stop_propagation())
        .child(svg("mods/ws-board/pr.svg").size(11).flex_none()).child("?"));
    }
    const opens = (el) => el.cursor_pointer().tooltip(pr.tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        openLink(pr.url);
      });
    const number = () => div().flex_none().text_color(t.muted).child(`#${pr.number}`);
    // Marked ready and not read again yet: "Ready" in `muted` (markfacts.js: the note goes with the next read of it,
    // or after 3 minutes); a draft whose label says something else ("Checks failing") ends in "· draft".
    const readied = markOf(framed(MARK_KEY), pr, Date.now()) === "ready";
    const status = pr.label ? div().text_color(readied ? t.muted : t[pr.tone] ?? t.muted).child(pillLabel(pr, readied ? "ready" : null)) : null;
    const chip = (kids) => opens(h_flex().id(`pr-${task.id}${sfx}`).h(20).px(6).gap(5).items_center().rounded(5).bg(t.raised)
      .text_size(11).text_color(t.muted).hover((s) => s.bg(t.hover))
      .child(svg("mods/ws-board/pr.svg").size(11).flex_none())
      .children(kids));
    if (inline) return chip([number(), status?.flex_none()].filter(Boolean)).flex_none();
    if (!status) return h_flex().child(chip([number()]).flex_none());
    return h_flex().h(20).min_w(0).flex_wrap().items_start().overflow_hidden().gap(6)
      .child(chip([status.min_w(0).truncate()]).min_w(0).max_w_full())
      .child(opens(h_flex().id(`pr-number-${task.id}${sfx}`).flex_none().h(20).items_center().text_size(11).child(number())));
  }

  // Mark ready, one per open draft pull request of the card (a spec card's rows may name several repos: then each
  // names its number), on the card, its list row and in the task dialog, drawn as the button beside it there (`look`).
  // Only on a click: `gh pr ready <url>` (a link needs no folder); "Marking…" and off meanwhile, as wide from the
  // start; a failure is a toast with gh's words. A press within 500 ms of any mark starting or ending doesn't count
  // (a button changed its words, went, or slid into its place). Ids by number, so none takes over another's.
  markButtons(task, t, look) {
    const list = this.prsOf(task.file);
    const marks = framed(MARK_KEY), now = Date.now();
    const drafts = list.filter((pr) => isDraftPr(pr) && markOf(marks, pr, now) !== "ready" && /^https:\/\/github\.com\//.test(String(pr.url ?? "")));
    const many = list.length > 1;
    return drafts.map((pr) => {
      const busy = markOf(marks, pr, now) === "marking";
      const id = `${look === "dialog" ? "task" : `card-${task.id}`}-mark-${pr.number}`;
      const text = markText(busy, many, pr.number);
      return h_flex().id(id).h(24).px(8).flex_none().items_center().justify_center().rounded(6).border_1().border_color(t.input)
        .text_size(11.5).text_color(look === "dialog" ? t.foreground : t.muted).tooltip(MARK_TIP)
        .when(busy, (el) => el.opacity(0.45))
        .when(!busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          if (look === "dialog") this.disarm(cx);
          else if (this.dialogJustClosed()) return;
          if (busy) return;
          if (look === "dialog") this.askMark(pr, cx); else this.markReady(pr, cx);
        })
        .child(v_flex().items_center().child(div().child(text))
          .children(markWidths(many, pr.number).filter((w) => w !== text).map((w) => div().h(0).overflow_hidden().invisible().child(w))));
    });
  }
  // The task dialog's Mark ready: asks the board copy that opened it (props owner), whose beat runs gh (markAsked),
  // since a dialog's tasks end when it closes and the answer, a toast included, would be lost. Nobody takes it within
  // ASK_KEEP (that board was closed meanwhile): the dialog, while still open, says so in a toast and the button comes back.
  askMark(pr, cx) {
    const now = Date.now(), marks = shared(MARK_KEY) ?? {}, owner = props()?.owner;
    if (!pressOk(lastAt(marks), now) || markOf(marks, pr, now) === "marking") return;
    if (!owner) return this.markReady(pr, cx); // an older board copy opened it: run here (closing drops the answer)
    this.putMark(pr.url, { state: "ask", at: now, owner, number: pr.number });
    cx.notify();
    cx.timer.after(ASK_KEEP, (cx) => {
      if (!askLeft(shared(MARK_KEY), pr.url, now)) return;
      this.putMark(pr.url, { state: "failed", at: Date.now() });
      notify({ title: `Couldn't mark #${pr.number} ready`, body: "The board that opened this card is closed. Mark it ready from the card on the board.", level: "error" });
      cx.notify();
    });
  }
  // The board copy's beat: runs the asks its dialogs made.
  markAsked(cx) {
    for (const a of asksFor(shared(MARK_KEY), this.copyId, Date.now())) this.markReady(a, cx, true);
  }
  // The marks with this one written (and the ones that no longer count taken out): every board copy redraws.
  putMark(url, m) {
    const all = shared(MARK_KEY) ?? {};
    const prs = new Map(Object.values(shared("workspaces.prs") ?? {}).filter((e) => e?.url).map((e) => [e.url, e]));
    setShared(MARK_KEY, { ...(pruned(all, prs, Date.now()) ?? all), [url]: m });
  }
  // Runs `gh pr ready <url>` in this copy (a card's button, or a dialog's ask: `asked`, already pressed there), then
  // writes "ready" (with the entry it compares) or "failed" and the toast.
  markReady(pr, cx, asked = false) {
    const now = Date.now();
    const marks = shared(MARK_KEY) ?? {};
    if (!asked && (!pressOk(lastAt(marks), now) || markOf(marks, pr, now) === "marking")) return;
    this.putMark(pr.url, { state: "marking", at: now });
    cx.notify();
    cx.spawn(async (cx) => {
      let r;
      try { r = await exec("gh", ["pr", "ready", pr.url], { timeout: 30000 }); }
      catch (x) { r = { code: 1, stdout: "", stderr: /start|not found|ENOENT/i.test(message(x)) ? "gh isn't installed" : message(x) }; }
      // The note compares the entry as it is now: the switcher's next read of it ends the note.
      const entry = Object.values(shared("workspaces.prs") ?? {}).find((e) => e?.url === pr.url);
      if (r.code === 0) this.putMark(pr.url, { state: "ready", at: Date.now(), seen: sigOf(entry ?? pr) });
      else {
        this.putMark(pr.url, { state: "failed", at: Date.now() }); // not a mark: only the 500 ms wait for the button coming back
        notify({ title: `Couldn't mark #${pr.number} ready`, body: ghError(r.stderr || r.stdout), level: "error" });
      }
      cx.notify();
    });
  }

  // Merge…, one per pull request of the card that can be merged (mergecardfacts.js mergeButtons), beside Mark ready's
  // place and drawn as it (`look`: "card", "row" for a list row, "dialog" for the task dialog). A press only opens the
  // Merge dialog; "Merging…" and off while the switcher merges that one, as wide from the start. Ids by the whole
  // address, so none takes over another's.
  mergeBtns(task, t, look) {
    const marks = framed(MARK_KEY), now = Date.now();
    return mergeButtons(this.prsOf(task.file), framed(MERGE_KEY), now, (pr) => markOf(marks, pr, now) === "ready").map((b) => {
      const id = `${look === "dialog" ? "task" : `${look}-${task.id}`}-merge-${b.key}`;
      return this.tip(h_flex().id(id).h(24).px(8).flex_none().items_center().justify_center().rounded(6).border_1().border_color(t.input)
        .text_size(11.5).text_color(look === "dialog" ? t.foreground : t.muted)
        .when(b.busy, (el) => el.opacity(0.45))
        .when(!b.busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          if (look === "dialog") this.disarm(cx);
          else if (this.dialogJustClosed()) return;
          if (b.busy || !mergePressOk(shared(MERGE_KEY), Date.now(), lastAt(shared(MARK_KEY)))) return;
          this.tipClicked(id, cx);
          this.openMerge(b.pr, look === "dialog" ? props()?.workspace : this.workspace);
        }), id, b.tip)
        .child(v_flex().items_center().child(div().child(b.text))
          .children(b.widths.filter((w) => w !== b.text).map((w) => div().h(0).overflow_hidden().invisible().child(w))));
    });
  }
  // ws-changes' Merge pull request dialog (its mergedialog.js), over the board or over the task dialog. ws: the board's
  // workspace, or the task dialog's.
  openMerge(pr, ws) {
    const def = defOf(ws);
    openOverlay(mergeOverlay(pr, mergeRoot(pr, def ? [...folderChoices(def), def.root] : [])));
  }

  // Open PR…: the card's units that get the button now, each with its facts and its words (openprfacts.js
  // openPrButton), [] when none: no facts read yet, no commits its base lacks, or a pull request just opened for it.
  // ws: the board's workspace, or the task dialog's.
  openPrList(task, ws = this.workspace, row = false) {
    const def = defOf(ws);
    if (!def || !task) return [];
    const seen = openedNow();
    return openPrUnits(task, framed("workspaces.prs"), task.folder || def.root).flatMap((u) => {
      const f = OPEN_PR.get(factsKey(task.file, u));
      if (!f || openedHas(seen, f.root, u.branch)) return [];
      const btn = openPrButton(u, f, f.root ? tilde(f.root) : "", row);
      return btn ? [{ unit: u, facts: f, ...btn }] : [];
    });
  }
  // Its buttons, drawn as Mark ready's (`look`: "card", "row" for a list row, "dialog" for the task dialog). Greyed
  // (uncommitted changes): Mark ready's busy look, no click, the reason in its tooltip. A list row's slot is 210px:
  // it shows the button only when the card has one, as "Open PR…" (several repos' are on the card and in its dialog).
  openPrButtons(task, t, look) {
    const ws = look === "dialog" ? props()?.workspace : this.workspace;
    const list = this.openPrList(task, ws, look === "row");
    if (look === "row" && list.length > 1) return [];
    return list.map((b, i) => {
      const id = `${look === "dialog" ? "task" : `${look}-${task.id}`}-openpr-${i}-${b.unit.branch}`;
      return h_flex().id(id).h(24).px(8).flex_none().items_center().justify_center().rounded(6).border_1().border_color(t.input)
        .text_size(11.5).text_color(look === "dialog" ? t.foreground : t.muted).tooltip(b.tip)
        .when(b.greyed, (el) => el.opacity(0.45))
        .when(!b.greyed, (el) => el.cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          cx.stop_propagation();
          if (look === "dialog") this.disarm(cx);
          else if (this.dialogJustClosed()) return;
          if (!b.greyed) this.openPr(b, ws);
        })
        .child(b.label);
    });
  }
  // ws-changes' pull request dialog for the unit's branch, as a Worktrees row's Open PR… opens it (it pushes, opens the
  // pull request, writes the card's pr: where the card's worktree: is this checkout, and sets "workspaces.pr.opened").
  openPr(b, ws) {
    const f = b.facts;
    openOverlay({
      mod: "ws-changes", kind: "dialog", width: 640, height: 620, modal: true,
      props: { dialog: "pr", root: f.root, on: null, branch: b.unit.branch, base: prBaseName(f.baseRef), baseRef: f.baseRef, ahead: f.ahead,
        dirty: f.dirty ?? 0, workspace: ws, repo: f.repo },
    });
  }
  // The units of a card that could show Open PR… in its column now (cardmenufacts.js offersOpenPr): the ones git is read for.
  openPrTodo(task, b, def, ag, tm, prs) {
    const a = agentOf(task, ag, tm);
    const phase = phaseOf(b.columns.includes(task.status) ? task.status : b.columns[0], b.columns, b.start, b.finish);
    return offersOpenPr(phase, Boolean(a?.live), Boolean(a && !a.live)) ? openPrUnits(task, prs, task.folder || def.root) : [];
  }
  // On the board's beat (openprfacts.js readPlan): Open PR…'s git facts read again for the cards changed since the last
  // read, or for all its cards after a pull request was opened, every READ_EVERY, and once as the screen shows again;
  // nothing while the screen is hidden or within READ_GAP of the last read; one read at a time, for those cards only.
  openPrBeat(cx) {
    if (!this.loaded) return;
    const hidden = this.follow && !this.showing;
    const back = !hidden && Boolean(this.prHidden);
    if (hidden) this.prHidden = true;
    const opened = shared("workspaces.pr.opened")?.at ?? null;
    const plan = readPlan({ reading: this.prReading, hidden, at: this.prReadAt, now: Date.now(), opened, openedSeen: this.prOpened, want: this.prChanged.size > 0, back });
    if (!plan) return;
    const ws = this.workspace, def = defOf(ws), only = plan === "some" ? new Set(this.prChanged) : null;
    this.prHidden = false;
    this.prChanged.clear();
    this.prOpened = opened;
    this.prReadAt = Date.now();
    if (!def) return;
    const b = boardOf(def), ag = agents(), tm = terminals(), prs = framed("workspaces.prs");
    const todo = this.tasks.filter((task) => !only || only.has(task.file)).map((task) => [task, this.openPrTodo(task, b, def, ag, tm, prs)]).filter(([, u]) => u.length);
    if (!todo.length) return;
    this.prReading = true;
    cx.spawn(async (cx) => {
      try { for (const [task, units] of todo) await readOpenPr(def, task, units).catch(() => {}); }
      finally { this.prReading = false; this.prReadAt = Date.now(); if (ws === this.workspace) cx.notify(); }
    });
  }

  // The id's slot on a card or a list row: its id, or for a GROUP card (no ticket id) the GROUP badge, drawn as the
  // card's folder chip (raised, 4px corners), its id in the tooltip.
  idSlot(task, t, el) {
    if (!isGroupCard(task)) return el.child(task.id);
    return el.child(div().id(`group-badge-${task.id}`).flex_none().px(6).rounded(4).bg(t.raised).text_size(10.5).font_semibold().text_color(t.muted)
      .tooltip(`A group of cards built together (${task.id})`).child("GROUP"));
  }

  card(task, col, b, t, ag, tm) {
    const last = col === b.columns[b.columns.length - 1];
    const pr = task.priority && PRIORITY[task.priority] ? task.priority : null;
    const prColor = pr === "high" ? t.blocked : pr === "medium" ? t.working : t.dim;
    const foot = this.agentArea(task, last, b, t, ag, tm, false);
    const pull = this.prChip(task, t, false);
    const hub = this.ghChip(task, t);
    const kids = slicesFor(this.slices, task);
    const sliceOf = kids ? null : sliceOfLine(this.slices, task);
    // Selected: the accent border inset (2px, the padding 1px less, so the card doesn't grow), a faint
    // background and the tick; a card that can't be selected flashes its border amber.
    const picked = this.sel.has(task.file), flash = !picked && this.flashing(task);
    const mark = this.selMark(task, t);
    // Open on board: the card's border lit in the accent for a moment (2px inset, as a selected card's, without its fill).
    const lit = !picked && Boolean(this.revealed?.lit) && revealLit(this.revealed, task.id);

    return this.menuHost(v_flex().id(`card-${task.id}`), task).flex_none().gap(7).rounded(8)
      .when(picked, (el) => el.p(9).border_2().border_color(t.accent).bg(t.selected))
      .when(lit, (el) => el.p(9).border_2().border_color(t.accent).bg(t.background))
      .when(!picked && !lit, (el) => el.p(10).border_1().bg(t.background).border_color(flash ? t.working : t.border).hover((s) => s.border_color(flash ? t.working : t.input)))
      .cursor_pointer()
      .when(this.drag?.id === task.id && this.drag.moved, (el) => el.opacity(0.4))
      .on_mouse_down("left", () => { this.drag = { id: task.id, from: col, moved: false }; this.over = col; })
      .on_click((e, cx) => { if (this.cardClick(task, e, cx)) return; if (Date.now() - this.dropped > 300 && !this.dialogJustClosed()) this.openTask(task); })
      .child(h_flex().gap(6).flex_wrap().items_center().text_size(11).text_color(t.dim)
        .child(this.idSlot(task, t, div().flex_none()))
        .when(Boolean(task.folder), (el) => el.child(div().flex_none().px(6).rounded(4).bg(t.raised).child(base(task.folder))))
        .when(Boolean(task.branch), (el) => el.child(svg("mods/workspace-chrome/git-branch.svg").size(11).flex_none()))
        .when(Boolean(task.agent), (el) => el.child(div().flex_none().child(task.agent)))
        .child(div().flex_1())
        .when(Boolean(pr), (el) => el.child(div().flex_none().text_color(prColor).child(pr)))
        .when(Boolean(mark), (el) => el.child(mark))
        .child(this.moreButton(task, t)))
      .child(v_flex().gap(2).child(div().text_size(13).text_color(t.foreground).child(task.title))
        .when(Boolean(sliceOf), (el) => el.child(div().id(`partof-${task.id}`).text_size(11.5).text_color(t.dim).tooltip(sliceOfTip(this.slices, task) ?? sliceOf).child(sliceOf))))
      .when(Boolean(kids), (el) => el.child(this.sliceFold(task, kids, b, t, ag, tm)))
      .when(Boolean(hub), (el) => el.child(h_flex().min_w(0).child(hub.max_w_full())))
      .when(Boolean(pull), (el) => { const marks = [...this.markButtons(task, t, "card"), ...this.mergeBtns(task, t, "card")];
        return el.child(marks.length ? h_flex().gap(6).flex_wrap().items_center().min_w(0).child(pull).children(marks) : pull); })
      .when(Boolean(foot), (el) => el.child(foot));
  }

  // A parent card's slices: one quiet line with a chevron that folds a slim row per slice (id, title,
  // column). Folded by default; a row's click does what a click on that slice's card does.
  // A spec card's slices are its Slices table's rows (kids.rows): a row also shows its repo when the spec's rows name
  // more than one, and its agent (a dot and its name) while its Terminal is live; its click opens the spec in Specs,
  // or the card's dialog when Specs is off here. A GROUP card's rows are its cards: each with its agent and its pull
  // request's state, its click opens that card. oneLine: the list's rows, which are wide.
  sliceFold(task, kids, b, t, ag = agents(), tm = terminals(), oneLine = false) {
    const key = foldKey(this.workspace, task.id);
    const unfolded = SLICES_OPEN.has(key);
    const stop = (_e, cx) => cx.stop_propagation();
    // At most its share of the view's fold rows (boardDraw), with its own "N more · Show N more" past them.
    const fw = unfolded ? this.foldWins?.get(task.id) : null;
    const all = unfolded ? sliceRows(kids.kids, b.columns, task.title) : [];
    const rows = fw ? drawnOf(all, fw) : [];
    const page = (p) => { this.foldPaged = p; };
    const foldEarlier = fw ? this.earlierRow(`slices-earlier-${task.id}`, fw, t, page) : null, foldMore = fw ? this.moreRow(`slices-more-${task.id}`, fw, false, t, page) : null;
    // A narrow column: the title on the first line, id · column under it (slicefacts.js rowLines).
    const two = !oneLine && rowLines(this.colWidth) === 2;
    return v_flex().gap(2)
      // The line wraps in a narrow column rather than lose its counts; the chevron stays on its first line.
      .child(h_flex().id(`slices-${task.id}`).min_h(22).py(3).gap(6).items_start().rounded(5).text_size(11.5).text_color(t.muted)
        .cursor_pointer().hover((s) => s.text_color(t.foreground))
        .tooltip(foldTip(kids, unfolded))
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => {
          cx.stop_propagation();
          if (unfolded) SLICES_OPEN.delete(key); else SLICES_OPEN.add(key);
          cx.notify();
        })
        .child(h_flex().h(18).flex_none().items_center().child(svg(`mods/workspace-chrome/${unfolded ? "chevron-down" : "chevron-right"}.svg`).size(12)))
        .child(div().flex_1().min_w(0).child(kids.line)))
      .when(Boolean(foldEarlier), (el) => el.child(foldEarlier.px(4).py(2)))
      .when(rows.length > 0, (el) => el.child(v_flex().mt(2).pt(4).border_t(1).border_color(t.border).gap(1).children(rows.map((r) => {
        const kid = kids.kids.find((k) => String(k.id) === r.id);
        // A row's agent: live while its Terminal cell's terminal is (boardplan.js rowAgentOf, the build plan's rule);
        // none on a row in the last column (Done: the slice is closed, whatever its terminal does now).
        const closed = kid?.status === b.columns[b.columns.length - 1];
        // A GROUP card's row is a card of its own: its agent as its card would show it, and its pull request's state.
        const a = kids.rows && r.terminal && !closed ? rowAgentOf(r.terminal, ag, tm, r.started)
          : kids.nest && kid && !closed ? agentOf(kid, ag, tm) : null;
        const live = a?.live ? { ...a, terminal: a.terminal ?? kid?.terminal } : null;
        // A spec card in a group's fold: the first of its pills (cardPrs: its main pull request, else by repo).
        const pr = kids.nest && kid ? this.prsOf(kid.file)[0] ?? null : null;
        // The agent: its dot and name; a card's one-line row (narrow beside the title) has the dot alone, its name in
        // the row's tooltip. The name gives way first: the row's column word stays whole.
        const dotOnly = !two && !oneLine;
        const agentEl = live ? h_flex().gap(4).items_center().text_size(11).text_color(t.muted).when(dotOnly, (el) => el.flex_none()).when(!dotOnly, (el) => el.min_w(0))
          .child(div().size(7).flex_none().rounded_full().bg(live.status ? (t[live.status] ?? t.unknown) : t.unknown))
          .when(!dotOnly, (el) => el.child(div().min_w(0).truncate().child(live.name))) : null;
        // Its pull request: the PR icon in its state's colour (a list row and a two-line row add the number).
        const prEl = pr && !pr.unread && pr.number ? h_flex().gap(3).flex_none().items_center().text_size(11).text_color(t[pr.tone] ?? t.muted)
          .child(svg("mods/ws-board/pr.svg").size(11).flex_none()).when(!dotOnly, (el) => el.child(`#${pr.number}`)) : null;
        const tip = [r.id, r.title, r.repo, r.column, live ? `${live.name} · ${live.status ? STATUS_WORD[live.status] ?? live.status : "running"} in ${live.terminal}` : null,
          prEl ? `PR #${pr.number}${pr.label ? ` ${pr.label.toLowerCase()}` : ""}` : null].filter(Boolean).join(" · ");
        const row = (two ? v_flex().py(3).gap(1) : h_flex().h(24).gap(8).items_center())
          .id(`slice-${task.id}-${r.id}`).px(4).rounded(5).text_size(12)
          .cursor_pointer().hover((s) => s.bg(t.hover))
          .tooltip(kids.rows ? `${tip}. ${this.showsSpec(task) ? "Click to open the spec in Specs" : "Click to open the card"}` : kids.nest ? `${tip}. Click to open the card` : tip)
          .on_mouse_down("left", stop)
          .on_click((_e, cx) => {
            cx.stop_propagation();
            if (Date.now() - this.dropped <= 300 || this.dialogJustClosed()) return;
            if (kids.rows) this.openSpecOf(task);
            else if (kid) this.openTask(kid);
          });
        if (two) {
          return row.child(div().min_w(0).truncate().text_color(t.foreground).child(r.title))
            .child(h_flex().gap(6).items_center().min_w(0)
              .child(div().flex_none().text_size(11).text_color(t.dim).child([r.id, r.repo, r.column].filter(Boolean).join(" · ")))
              .when(Boolean(prEl), (el) => el.child(prEl))
              .when(Boolean(agentEl), (el) => el.child(agentEl)));
        }
        // The title keeps some room beside an agent's name or a pull request: the name gives way first.
        return row.child(div().flex_none().text_size(11).text_color(t.dim).child(r.id))
          .child(div().flex_1().min_w(agentEl || prEl ? 72 : 0).truncate().text_color(t.foreground).child(r.title))
          .when(Boolean(r.repo), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(r.repo)))
          .when(Boolean(prEl), (el) => el.child(prEl))
          .when(Boolean(agentEl), (el) => el.child(agentEl))
          .child(div().flex_none().text_size(11).text_color(t.dim).child(r.column));
      }))))
      .when(Boolean(foldMore), (el) => el.child(foldMore.px(4).py(2)));
  }

  // A spec card's row: the spec in Specs (its Specs tab, that spec selected: shared workspaces.specs.open, then the
  // switcher shows the screen), or the card's dialog when Specs is off for the workspace, or no switcher runs to
  // show it (Specs takes the ask only while the switcher is there: "Is the switcher there?").
  // One whose spec was deleted, or isn't there, opens its card too.
  showsSpec(task) { return task.specsOn === true && Boolean(String(task.spec ?? "").trim()) && task.specInfo?.state !== "gone"; }
  openSpecOf(task) {
    const alive = shared("workspaces.switcher.alive") ?? null;
    const d = Date.now() - Number(alive?.at ?? 0);
    if (!this.showsSpec(task) || !(d >= 0 && d < 15000)) return this.openTask(task);
    setShared("workspaces.specs.open", { workspace: this.workspace, spec: String(task.spec).trim(), at: Date.now() });
    run(`ws-switcher.show/specs/${this.workspace}`, {});
  }

  // --- the GitHub view: the workspace's GitHub project board, read with your gh login ---
  // Nothing here writes to GitHub. Take makes a card on this board from an item.

  initGithub(cx) {
    this.ghReset();
    if (checking()) return;
    cx.timer.every(2000, (cx) => this.ghBeat(cx));
  }

  // The view's state for the board's workspace, as it opens.
  ghReset() {
    const who = this.pref("gh.who");
    let folds = {};
    try { folds = JSON.parse(this.pref("gh.folds") ?? "{}") ?? {}; } catch {}
    this.gh = {
      board: null, link: null, at: 0, tried: 0, drawn: 0, loading: false, opening: false, error: null,
      who: ["all", "mine", "none"].includes(who) ? who : "all", repo: this.pref("gh.repo") ?? "", folds,
      view: ["list", "board"].includes(this.pref("gh.view")) ? this.pref("gh.view") : null,
      order: ORDERS.some(([o]) => o === this.pref("gh.order")) ? this.pref("gh.order") : "board",
      // paged: the column or section whose Show 20 more or Show 20 earlier was pressed last (longlistfacts.js).
      taking: {}, paged: null, folders: null, foldersKey: null,
      found: null, finding: false, linking: false, linkError: null, relink: false, pending: null, pendingAt: 0,
    };
    this.ghSearch = InputState.new({ value: "", placeholder: "Search issues" });
    this.ghSearch.on("change", (_e, cx) => cx.notify());
    this.ghLink = InputState.new({ value: "", placeholder: "https://github.com/orgs/acme/projects/1" });
    this.ghLink.on("change", (_e, cx) => { if (this.gh.linkError) { this.gh.linkError = null; cx.notify(); } });
    this.ghLink.on("submit", (_e, cx) => this.linkBoard(this.ghLink.value(), cx));
  }

  // The board the view shows: the workspace's, or the one just linked (until its file is read again).
  ghRef(def) {
    const g = this.gh;
    if (g.relink) return null;
    return parseBoard(def?.board?.github) ?? (g.pending ? parseBoard(g.pending) : null);
  }

  // Every 2s while the view is the GitHub one: a newly shown board is opened (from
  // its kept copy when there is one), one read more than 10 minutes ago is read
  // again, and "Read 3m ago" keeps moving.
  ghBeat(cx) {
    this.addedAsked(cx);
    if (this.source !== "github") return;
    // The screen stays in the layout once shown: it asks GitHub nothing while it isn't the one shown.
    const scr = this.follow ? shared("workspaces.screen") : null;
    if (this.follow && !(scr?.screen === "board" && scr.ws === this.workspace)) return;
    const def = defOf(this.workspace);
    if (!def) return;
    const g = this.gh, now = Date.now();
    const saved = parseBoard(def.board?.github);
    if (g.pending && (saved?.url === g.pending || now - g.pendingAt > 15000)) { g.pending = null; cx.notify(); }
    const ref = saved ?? (g.pending ? parseBoard(g.pending) : null);
    if (!ref) { if (!g.found && !g.finding) this.findBoards(def, cx); return; }
    if (g.loading || g.opening) return;
    if (g.link !== ref.url) { g.board = null; g.error = null; g.link = ref.url; g.at = 0; g.tried = 0; g.paged = null; this.openGithub(ref, cx); return; }
    if (now - g.tried > FRESH) { this.openGithub(ref, cx); return; }
    if (now - g.drawn > 60e3) { g.drawn = now; cx.notify(); }
  }

  setSource(source, cx) {
    this.source = source;
    this.keep("source", source);
    this.ghBeat(cx);
    cx.notify();
  }

  // Which of the workspace's folders is each GitHub repo: by its origin remote.
  async repoFolders(def) {
    const g = this.gh, places = [...folderChoices(def), def.root].filter(Boolean);
    const key = places.join("|");
    if (g.folders && g.foldersKey === key) return g.folders;
    const map = {};
    for (const f of places) {
      const r = await exec("git", ["-C", f, "remote", "get-url", "origin"], { timeout: 10000 }).catch(() => null);
      const repo = r?.code === 0 ? repoOfRemote(r.stdout) : null;
      if (repo && !(repo in map)) map[repo] = rel(def, f);
    }
    g.folders = map;
    g.foldersKey = key;
    return map;
  }

  // The card's folder for an item: its repo's folder here, else one of the same name.
  folderOf(def, item) {
    if (!item.repo) return "";
    const known = this.gh.folders?.[item.repo];
    if (known !== undefined) return known;
    const same = folderChoices(def).find((f) => base(f) === shortRepo(item.repo));
    return same ? rel(def, same) : "";
  }

  // The board from its kept copy when that's newer than what's shown: any board tab's
  // read counts, also one from before Herdr restarted. GitHub is read only when the
  // newest copy is older than 10 minutes (it's shown meanwhile), or there is none.
  openGithub(ref, cx) {
    const g = this.gh;
    if (g.opening || g.loading) return;
    g.opening = true;
    cx.spawn(async (cx) => {
      let kept = null;
      try { kept = keptBoard(await readTextFile(keptFile(ref)), ref.url, Date.now()); } catch {}
      g.opening = false;
      if (g.link !== ref.url) return;
      if (kept && kept.at > g.at) {
        Object.assign(g, { board: kept.board, at: kept.at, tried: Math.max(g.tried, kept.at), drawn: Date.now(), error: null });
        cx.notify();
      }
      if (Date.now() - g.tried > FRESH) this.readGithub(ref, cx);
    });
  }

  readGithub(ref, cx) {
    const def = defOf(this.workspace), g = this.gh;
    if (!def || !ref || g.loading) return;
    g.loading = true;
    g.tried = Date.now();
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await this.repoFolders(def).catch(() => {});
        const pages = [];
        let after = null;
        for (let i = 0; i < 30; i++) {
          const args = ["api", "graphql", "-f", `query=${BOARD_QUERY}`, "-f", `owner=${ref.owner}`, "-F", `number=${ref.number}`, ...(after ? ["-f", `after=${after}`] : [])];
          let r;
          try { r = await exec("gh", args, { timeout: 60000 }); }
          catch (x) { r = { code: 1, stdout: "", stderr: /start|not found|ENOENT/i.test(message(x)) ? "gh isn't installed" : message(x) }; }
          let page = null;
          try { page = JSON.parse(r.stdout); } catch {}
          const project = page?.data?.repositoryOwner?.projectV2;
          if (!project) {
            if (page?.data && !page.errors?.length) throw new Error("GitHub has no such board, or your gh login can't see it.");
            throw new Error(ghError(r.stderr || page?.errors?.[0]?.message || r.stdout));
          }
          pages.push(page);
          if (!project.items?.pageInfo?.hasNextPage) break;
          after = project.items.pageInfo.endCursor;
        }
        const board = boardFrom(pages);
        if (board.error) throw new Error(board.error);
        if (g.link === ref.url) { g.board = board; g.at = Date.now(); g.drawn = g.at; g.error = null; }
        // Kept for the next time the view opens. A write names the text it replaces: twice, for another board tab's write in between.
        const file = keptFile(ref), text = keptText(board, ref.url, Date.now());
        for (let n = 0; n < 2; n++) {
          try { await writeTextFile(file, text, await readTextFile(file)); break; } catch {}
        }
      } catch (e) {
        // A failed read is tried again after 5 minutes, not 10.
        if (g.link === ref.url) { g.error = message(e); g.tried = Date.now() - FRESH / 2; }
      }
      g.loading = false;
      cx.notify();
    });
  }

  // For the link screen: the open boards of the owners of this workspace's repos.
  findBoards(def, cx) {
    const g = this.gh;
    if (g.finding) return;
    g.finding = true;
    cx.spawn(async (cx) => {
      const found = [];
      try {
        const map = await this.repoFolders(def);
        const owners = [...new Set(Object.keys(map).map((r) => r.split("/")[0]))].filter((o) => /^[A-Za-z0-9][A-Za-z0-9-]*$/.test(o)).slice(0, 4);
        for (const o of owners) {
          const r = await exec("gh", ["project", "list", "--owner", o, "--format", "json", "--limit", "30"], { timeout: 30000 }).catch(() => null);
          let list = [];
          try { list = JSON.parse(r.stdout).projects ?? []; } catch {}
          for (const p of list) {
            const ref = parseBoard(p.url);
            if (ref && !p.closed) found.push({ title: String(p.title ?? `#${p.number}`), url: ref.url, owner: o });
          }
        }
      } catch {}
      g.found = found.slice(0, 12);
      g.finding = false;
      cx.notify();
    });
  }

  // Saves the board's link as "board": { "github": … } in the workspace's file.
  linkBoard(link, cx) {
    const def = defOf(this.workspace), g = this.gh, ref = parseBoard(link);
    if (!def || g.linking) return;
    if (!ref) {
      g.linkError = "That isn't a GitHub project board's link. One looks like https://github.com/orgs/acme/projects/1.";
      cx.notify();
      return;
    }
    g.linking = true;
    g.linkError = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const file = `${def.dir}/workspace.jsonc`;
        for (let i = 0; ; i++) {
          const old = await readTextFile(file);
          if (old === null) throw new Error("its workspace.jsonc is gone");
          try { await writeTextFile(file, withBoardLink(old, ref.url), old); break; }
          catch (e) { if (i >= 2) throw e; }
        }
        g.pending = ref.url;
        g.pendingAt = Date.now();
        g.relink = false;
      } catch (e) {
        g.linkError = `Couldn't save the link: ${message(e)}`;
      }
      g.linking = false;
      this.ghBeat(cx);
      cx.notify();
    });
  }

  // A card on this board from a GitHub item: its text is read now, and the card
  // keeps the item's link, which the switcher follows from then on (ghboard.js).
  take(item, cx) {
    const def = defOf(this.workspace), g = this.gh;
    if (!def || g.taking[item.item] || taskOf(item, this.tasks)) return;
    g.taking[item.item] = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const b = boardOf(def);
        const query = itemsQuery([item.item], true);
        let r;
        try { r = await exec("gh", ["api", "graphql", "-f", `query=${query}`], { timeout: 60000 }); }
        catch (x) { r = { code: 1, stdout: "", stderr: /start|not found|ENOENT/i.test(message(x)) ? "gh isn't installed" : message(x) }; }
        let nodes = null;
        try { nodes = JSON.parse(r.stdout)?.data?.nodes ?? null; } catch {}
        if (!Array.isArray(nodes)) throw new Error(ghError(r.stderr || r.stdout));
        const got = shape(nodes[0]);
        if (!got) throw new Error("It isn't on the GitHub board any more. Refresh to see the board as it is now.");
        const loaded = await loadTasks(def.id);
        if (taskOf(got, loaded)) return;
        const f = taskFields(got);
        for (let i = 0; ; i++) {
          const id = await nextId(def.id, b.prefix, loaded);
          const text = withFields("---\n---\n", {
            id, title: f.title, status: takeColumn(b.columns), folder: this.folderOf(def, got), priority: f.priority, created: today(),
            github: f.github, github_item: f.github_item,
          }, taskBody(got));
          try {
            await writeTextFile(`${tasksDir(def.id)}/${id}.md`, text, null);
            notify({ title: `Took ${refOf(got)} as ${id}`, body: `${got.title}. Its card is in ${label(takeColumn(b.columns))} on your board; nothing changed on GitHub.`, level: "success" });
            break;
          } catch (e) { if (i >= 2) throw e; } // the ID was just taken: the next one
        }
        this.tasks = await loadTasks(def.id);
      } catch (e) {
        notify({ title: `Couldn't take ${refOf(item)}`, body: message(e), level: "error" });
      } finally {
        delete g.taking[item.item];
        cx.notify();
      }
    });
  }

  // Tasks | GitHub, as two segments.
  sourceToggle(t) {
    const segment = (source, text) => h_flex().id(`source-${source}`).h(26).px(10).items_center().rounded(6).cursor_pointer()
      .text_size(12).when(this.source === source, (el) => el.bg(t.selected).text_color(t.foreground))
      .when(this.source !== source, (el) => el.text_color(t.muted).hover((s) => s.text_color(t.foreground)))
      .on_click((_e, cx) => this.setSource(source, cx)).child(text);
    return h_flex().flex_none().p(2).gap(2).rounded(8).border_1().border_color(t.border).bg(t.chrome)
      .child(segment("tasks", "Tasks")).child(segment("github", "GitHub"));
  }

  ghButton(t, id, text, action, tip) {
    return div().id(id).h(26).px(10).flex().flex_none().items_center().rounded(7).border_1().border_color(t.input)
      .text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(text);
  }

  // The header's right side in the GitHub view: when it was read, Refresh, Open, Change board.
  ghTools(def, t) {
    const g = this.gh, ref = this.ghRef(def);
    if (!ref) return [];
    return [
      this.viewToggle(t, true),
      g.loading
        ? h_flex().flex_none().gap(6).items_center().text_size(11.5).text_color(t.dim)
          .child(svg("mods/workspace-chrome/spinner.svg").size(13).spin(900)).child("Reading…")
        : div().flex_none().text_size(11.5).text_color(t.dim).child(g.at ? `Read ${ago(g.at, Date.now())}` : ""),
      this.ghButton(t, "gh-refresh", "Refresh", (cx) => this.readGithub(ref, cx), "Read the board from GitHub now. Otherwise it's read again 10 minutes after the last read."),
      this.ghButton(t, "gh-open", "Open on GitHub", () => openLink(ref.url), ref.url),
      this.ghButton(t, "gh-change", "Change board", (cx) => { g.relink = true; g.found = null; this.ghLink.set_value(ref.url); this.findBoards(def, cx); cx.notify(); }, "Show another GitHub board here"),
    ];
  }

  github(def, b, t) {
    const g = this.gh, ref = this.ghRef(def);
    const middle = () => v_flex().flex_1().min_h(0).items_center().justify_center().gap(10).px(24);
    if (!ref) return this.linkScreen(def, t);
    if (!g.board) {
      if (g.error) {
        return middle()
          .child(div().text_size(13).text_color(t.foreground).child("Couldn't read the board"))
          .child(div().max_w(520).text_size(12).text_color(t.muted).child(g.error))
          .child(this.ghButton(t, "gh-again", "Try again", (cx) => this.readGithub(ref, cx)));
      }
      return middle().child(h_flex().gap(8).items_center().text_size(12.5).text_color(t.dim)
        .child(svg("mods/workspace-chrome/spinner.svg").size(14).spin(900)).child("Reading the board from GitHub…"));
    }
    const board = g.board, me = board.me;
    const { repos, drafts } = reposOf(board.items);
    const repo = g.repo === "draft" ? (drafts ? "draft" : "") : repos.includes(g.repo) ? g.repo : "";
    const shown = sortItems(filterItems(board.items, { who: g.who, repo, text: this.ghSearch.value() }, me), g.order);
    const chip = (id, text, on, action) => div().id(id).h(24).px(9).flex().flex_none().items_center().rounded(12).border_1()
      .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(11.5)
      .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { action(); cx.notify(); }).child(text);
    const setWho = (who) => () => { g.who = who; this.keep("gh.who", who); };
    const setRepo = (value) => () => { g.repo = value; this.keep("gh.repo", value); };
    const setOrder = (value) => () => { g.order = value; this.keep("gh.order", value); };
    const choices = repos.length + (drafts ? 1 : 0) > 1;
    const bar = h_flex().min_h(44).py(8).flex_none().flex_wrap().px(16).gap(6).items_center().border_b(1).border_color(t.border)
      .child(chip("gh-who-all", "Everyone", g.who === "all", setWho("all")))
      .child(chip("gh-who-mine", "Mine", g.who === "mine", setWho("mine")))
      .child(chip("gh-who-none", "Unassigned", g.who === "none", setWho("none")))
      .when(choices, (el) => el
        .child(div().w(1).h(16).mx(4).flex_none().bg(t.border))
        .child(chip("gh-repo-all", "All repos", repo === "", setRepo("")))
        .children(repos.slice(0, 6).map((r) => chip(`gh-repo-${r}`, shortRepo(r), repo === r, setRepo(r))))
        .when(drafts, (el) => el.child(chip("gh-repo-draft", "Drafts", repo === "draft", setRepo("draft")))))
      .child(div().w(1).h(16).mx(4).flex_none().bg(t.border))
      .children(ORDERS.map(([value, text]) => chip(`gh-order-${value}`, text, g.order === value, setOrder(value))))
      .child(div().flex_1())
      .child(div().flex_none().text_size(11.5).text_color(t.dim).child(shown.length === board.items.length ? `${shown.length} items` : `${shown.length} of ${board.items.length}`))
      // As Files' filter: an × while it holds text, and Esc in it empties it.
      .child(h_flex().id("gh-search").w(200).h(28).flex_none().px(8).gap(6).items_center().rounded(8).border_1().border_color(t.input).bg(t.background)
        .on_key_down((e, cx) => { if (e.key === "escape" && this.ghSearch.value()) { this.ghSearch.set_value(""); cx.stop_propagation(); cx.notify(); } })
        .child(svg("mods/workspace-chrome/search.svg").size(12).flex_none().text_color(t.dim))
        .child(Input.new(this.ghSearch).flex_1().min_w(0).text_size(12).text_color(t.foreground))
        .when(Boolean(this.ghSearch.value()), (el) => el.child(div().id("gh-search-x").flex_none().cursor_pointer().text_color(t.dim).hover((x) => x.text_color(t.foreground))
          .tooltip("Clear the search").on_click((_e, cx) => { this.ghSearch.set_value(""); cx.notify(); }).child(svg("mods/workspace-chrome/x.svg").size(12)))));
    const cols = columnsOf(board, shown);
    // What each column or section draws: the GitHub view's ceiling shared between the open ones (boardlistfacts.js).
    const list = this.shownView(true) === "list", searching = Boolean(this.ghSearch.value());
    const { sections: secs } = boardDraw("github", cols.map((c) => ({ key: c.name, items: c.items, shut: this.ghFolded(c.name) })), { paged: g.paged, searching });
    return v_flex().flex_1().min_h(0)
      .child(bar)
      .when(Boolean(g.error), (el) => el.child(div().px(16).py(6).flex_none().text_size(11.5).text_color(t.blocked).child(`Couldn't read it again: ${g.error} Showing what was read ${ago(g.at, Date.now())}.`)))
      .child(list
        ? this.ghList(cols, secs, searching, b, t, me)
        : h_flex().id("gh-columns").flex_1().min_h(0).items_stretch().p(12).gap(10).overflow_x_scrollbar().children(cols.map((c, i) => this.ghColumn(c, secs[i], searching, b, t, me))));
  }

  // Finished columns (Done, Canceled, …) start folded, in the columns and in the list alike.
  ghFolded(name) {
    const f = this.gh.folds;
    return name in f ? f[name] === true : doneLike(name);
  }

  ghFold(name, cx) {
    const g = this.gh;
    g.folds = { ...g.folds, [name]: !this.ghFolded(name) };
    this.keep("gh.folds", JSON.stringify(g.folds));
    cx.notify();
  }

  // What an item offers on the right: Take, or the card it already is (a click opens the card).
  ghAction(i, task, b, t) {
    if (task) {
      return div().id(`gh-card-${i.item}`).h(22).px(8).flex().flex_none().items_center().rounded(6).bg(t.selected)
        .text_size(11.5).text_color(t.foreground).cursor_pointer().hover((s) => s.opacity(0.85)).when(true, (el) => this.tip(el, `gh-card-${i.item}`, "On your board: open its card"))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); this.tipClicked(`gh-card-${i.item}`, cx); this.openTask(task); })
        .child(`${task.id} · ${label(b.columns.includes(task.status) ? task.status : b.columns[0])}`);
    }
    if (this.gh.taking[i.item]) return div().flex_none().text_size(11.5).text_color(t.dim).child("Taking…");
    return this.ghButton(t, `gh-take-${i.item}`, "Take", (cx) => this.take(i, cx), "Make a card for it on your board. Nothing changes on GitHub.").h(24).px(9).text_size(11.5);
  }

  // The list: a section per column of the GitHub board (a click on its header folds it), a row per item.
  ghList(cols, secs, searching, b, t, me) {
    const now = Date.now();
    const rows = cols.flatMap((c, n) => {
      const shut = this.ghFolded(c.name);
      const head = h_flex().id(`ghsec-${c.name}`).h(34).flex_none().pl(14).pr(8).gap(8).items_center().cursor_pointer()
        .bg(t.chrome).border_b(1).border_color(t.border).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => this.ghFold(c.name, cx))
        .child(svg(`mods/workspace-chrome/chevron-${shut ? "right" : "down"}.svg`).size(11).flex_none().text_color(t.dim))
        .child(div().text_size(12).font_semibold().text_color(t.muted).child(c.name))
        .child(div().text_size(11.5).text_color(t.dim).child(String(c.items.length)));
      if (shut) return [head];
      const sec = secs[n], w = sec.w, earlier = this.earlierRow(`ghsec-earlier-${c.name}`, w, t, (p) => this.ghPage(p)), more = this.moreRow(`ghsec-more-${c.name}`, w, searching, t, (p) => this.ghPage(p));
      const line = (el) => el.pl(36).py(8).border_b(1).border_color(t.border);
      return [head, ...(earlier ? [line(earlier)] : []), ...sec.rows.map((i) => this.ghRow(i, b, t, me, now)), ...(more ? [line(more)] : [])];
    });
    return v_flex().id("gh-list").flex_1().min_h(0).overflow_y_scrollbar().children(rows);
  }

  // One item as a row: where it is, its title, its pull request, priority, who has it, how long ago it was opened, Take.
  ghRow(i, b, t, me, now) {
    const shut = i.state === "closed" || i.state === "merged";
    const rankColor = i.priority === "high" ? t.blocked : i.priority === "medium" ? t.working : t.dim;
    return h_flex().id(`ghrow-${i.item}`).h(40).flex_none().pl(36).pr(12).gap(12).items_center().border_b(1).border_color(t.border)
      .when(Boolean(i.url), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => openLink(i.url)))
      .child(div().w(104).flex_none().truncate().text_size(11.5).text_color(t.dim).tooltip(refOf(i)).child(refOf(i)))
      .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(shut ? t.muted : t.foreground).tooltip(i.title).child(i.title))
      // The pull request's mark opens the pull request; the rest of the row opens the issue.
      .when(i.prs.length > 0, (el) => el.child(h_flex().id(`ghpr-${i.item}`).flex_none().gap(3).items_center().text_size(11).text_color(t.dim)
        .tooltip(`Pull request #${i.prs[0]?.number} (${i.prs[0]?.state})${opensLink(i.prs[0]?.url) ? " · click opens it" : ""}`)
        .when(opensLink(i.prs[0]?.url), (x) => x.cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); openLink(i.prs[0].url); }))
        .child(svg("mods/ws-board/pr.svg").size(11)).child(`#${i.prs[0]?.number}`)))
      .child(div().w(52).flex_none().truncate().text_size(11.5).text_color(rankColor).child(i.rank ?? ""))
      .child(div().w(120).flex_none().truncate().text_size(11.5).text_color(t.dim).when(Boolean(whoOf(i, me)), (el) => el.tooltip(whoOf(i, me))).child(whoOf(i, me)))
      .child(div().w(48).flex_none().text_size(11.5).text_color(t.dim)
        .when(Boolean(i.created), (el) => el.tooltip(`Opened ${String(i.created).slice(0, 10)}`)).child(age(i.created, now)))
      .child(h_flex().w(124).flex_none().justify_end().child(this.ghAction(i, taskOf(i, this.tasks), b, t)));
  }

  // What the GitHub view's Show 20 more and Show 20 earlier keep: its own paging, not the Tasks side's.
  ghPage(p) { this.gh.paged = p; }

  // A column of the GitHub board. Finished ones (Done, Canceled, …) start folded to a strip.
  // sec: the column as boardDraw() gives it ({ w, rows }), from github().
  ghColumn(c, sec, searching, b, t, me) {
    const w = sec.w;
    const folded = this.ghFolded(c.name);
    const fold = (_e, cx) => this.ghFold(c.name, cx);
    if (folded) {
      return v_flex().id(`ghcol-${c.name}`).w(96).flex_none().min_h(0).rounded(10).bg(t.chrome).border_1().border_color(t.border)
        .p(10).gap(4).cursor_pointer().hover((s) => s.border_color(t.input)).tooltip(`Show ${c.name}`).on_click(fold)
        .child(div().text_size(12).font_semibold().text_color(t.muted).child(c.name))
        .child(div().text_size(11.5).text_color(t.dim).child(String(c.items.length)));
    }
    const earlier = this.earlierRow(`ghcol-earlier-${c.name}`, w, t, (p) => this.ghPage(p)), more = this.moreRow(`ghcol-more-${c.name}`, w, searching, t, (p) => this.ghPage(p));
    return v_flex().id(`ghcol-${c.name}`).w(288).flex_none().min_h(0).rounded(10).bg(t.chrome).border_1().border_color(t.border)
      .child(h_flex().id(`ghcol-head-${c.name}`).h(38).flex_none().px(12).gap(6).items_center().cursor_pointer().tooltip("Fold this column").on_click(fold)
        .child(div().min_w(0).truncate().text_size(12).font_semibold().text_color(t.muted).child(c.name))
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(String(c.items.length))))
      .child(v_flex().id(`ghcol-list-${c.name}`).flex_1().min_h(0).px(8).pb(8).gap(8).overflow_y_scrollbar()
        .when(Boolean(earlier), (el) => el.child(earlier.px(4).py(6)))
        .children(sec.rows.map((i) => this.ghCard(i, b, t, me)))
        .when(Boolean(more), (el) => el.child(more.px(4).py(6)))
        .when(!c.items.length, (el) => el.child(div().px(4).py(6).text_size(12).text_color(t.dim).child("Empty"))));
  }

  // One item of the GitHub board: a click opens it on GitHub, Take puts it on your
  // board, and one already taken shows its card (a click opens the card).
  ghCard(i, b, t, me) {
    const g = this.gh;
    const task = taskOf(i, this.tasks);
    const shut = i.state === "closed" || i.state === "merged";
    const rankColor = i.priority === "high" ? t.blocked : i.priority === "medium" ? t.working : t.dim;
    return v_flex().id(`gh-${i.item}`).flex_none().gap(6).p(10).rounded(8).bg(t.background).border_1().border_color(task ? t.accent : t.border)
      .when(Boolean(i.url), (el) => el.cursor_pointer().hover((s) => s.border_color(task ? t.accent : t.input)).on_click(() => openLink(i.url)))
      .child(h_flex().gap(6).items_center().text_size(11).text_color(t.dim)
        .child(div().min_w(0).truncate().tooltip(refOf(i)).child(refOf(i)))
        .when(Boolean(i.rank), (el) => el.child(div().flex_none().text_color(rankColor).child(i.rank)))
        .when(shut, (el) => el.child(div().flex_none().px(5).rounded(4).bg(t.raised).child(i.state)))
        .when(g.order !== "board" && Boolean(i.created), (el) => el.child(div().flex_none().tooltip(`Opened ${String(i.created).slice(0, 10)}`).child(age(i.created, Date.now()))))
        .child(div().flex_1())
        .when(i.prs.length > 0, (el) => el.child(h_flex().id(`ghcpr-${i.item}`).flex_none().gap(3).items_center()
          .tooltip(`Pull request #${i.prs[0].number} (${i.prs[0].state})${opensLink(i.prs[0].url) ? " · click opens it" : ""}`)
          .when(opensLink(i.prs[0].url), (x) => x.cursor_pointer().hover((s) => s.text_color(t.foreground))
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); openLink(i.prs[0].url); }))
          .child(svg("mods/ws-board/pr.svg").size(11)).child(`#${i.prs[0].number}`))))
      .child(div().text_size(13).text_color(shut ? t.muted : t.foreground).child(i.title))
      .child(h_flex().gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).when(Boolean(whoOf(i, me)), (el) => el.tooltip(whoOf(i, me))).child(whoOf(i, me)))
        .child(this.ghAction(i, task, b, t)));
  }

  // No board yet (or Change board): paste its link, or pick one of your repos' owners' boards.
  linkScreen(def, t) {
    const g = this.gh;
    const button = (id, text, primary, action) => h_flex().id(id).h(34).px(14).flex_none().items_center().rounded(8).border_1()
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .text_size(12.5).font_medium().cursor_pointer().when(g.linking, (el) => el.opacity(0.5)).hover((s) => s.opacity(0.88))
      .on_click(action).child(text);
    return v_flex().flex_1().min_h(0).items_center().justify_center().px(24)
      .child(v_flex().w(560).max_w_full().gap(10)
        .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Show a GitHub project board here"))
        .child(div().text_size(12.5).text_color(t.muted).child(`Paste the board's link. Herdr reads it with your gh login and changes nothing on GitHub. Take then puts any issue on your ${def.name} board.`))
        .child(h_flex().gap(8).items_center()
          .child(Input.new(this.ghLink).flex_1().min_w(0).h(34).px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))
          .child(button("gh-link", g.linking ? "Linking…" : "Link board", true, (_e, cx) => this.linkBoard(this.ghLink.value(), cx)))
          .when(g.relink, (el) => el.child(button("gh-link-cancel", "Cancel", false, (_e, cx) => { g.relink = false; g.linkError = null; cx.notify(); }))))
        .when(Boolean(g.linkError), (el) => el.child(div().text_size(11.5).text_color(t.blocked).child(g.linkError)))
        .when(Boolean(g.found?.length), (el) => el
          .child(div().pt(8).text_size(11.5).text_color(t.dim).child("Or pick one: the boards of your repos' owners"))
          .child(h_flex().gap(6).flex_wrap().children((g.found ?? []).map((f, n) => div().id(`gh-found-${n}`).h(26).px(10).flex().items_center().rounded(13).border_1()
            .border_color(t.input).bg(t.background).text_size(12).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
            .tooltip(f.url).on_click((_e, cx) => this.linkBoard(f.url, cx)).child(`${f.title} · ${f.owner}`)))))
        .when(g.finding, (el) => el.child(div().pt(8).text_size(11.5).text_color(t.dim).child("Looking for your repos' boards…")))
        .child(div().pt(8).text_size(11).text_color(t.dim).child(`Saved as "board": { "github": … } in ${tilde(def.dir)}/workspace.jsonc.`)));
  }

  // The card's GitHub item, as the switcher reads it (shared "workspaces.github"):
  // its number and its status on the GitHub board. A click opens it.
  ghChip(task, t) {
    if (!task.github && !task.github_item) return null;
    const live = (framed("workspaces.github") ?? {})[task.file];
    const number = live?.number ?? (/\/(?:issues|pull)\/(\d+)/.exec(task.github ?? "")?.[1] ?? null);
    const url = live?.url ?? task.github ?? null;
    const tone = live?.tone === "done" ? t.done : live?.tone === "dim" ? t.dim : t.muted;
    return h_flex().id(`gh-chip-${task.id}`).h(20).px(6).gap(5).flex_none().items_center().rounded(5).bg(t.raised)
      .text_size(11).text_color(t.muted).tooltip(live?.tip ?? "From the GitHub board. Its status shows here once it's been read.")
      .when(Boolean(url), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); openLink(url); }))
      .child(svg("mods/ws-board/issue.svg").size(11).flex_none())
      .child(div().flex_none().child(number ? `#${number}` : "Draft"))
      .when(Boolean(live?.label), (el) => el.child(div().min_w(0).truncate().text_color(tone).child(live.label)));
  }

  // --- the task dialog ---

  initDialog(cx) {
    const p = props();
    if (p.dialog === "start") return this.initStartWith(cx);
    if (p.dialog === "build") return this.initBuild(cx);
    if (p.dialog === "menu") { this.handle = cx.focus_handle(); this.handle.focus(); this.at = Math.max(0, (p.menu ?? []).findIndex((m) => !m.off)); return; }
    const task = p.task;
    const def = defOf(p.workspace);
    const b = boardOf(def);
    this.form = {
      status: task?.status && b.columns.includes(task.status) ? task.status : (p.status ?? b.columns[0]),
      folder: task?.folder ?? "",
      priority: task?.priority ?? "",
      agent: task?.agent ?? "",
      shape: normShape(task?.shape),
    };
    // Before building (Specs): shown once herdr-ws-spec says Specs is on here and the skill is in.
    this.shapeRow = false;
    if (!checking()) cx.spawn(async (cx) => {
      const g = await specsGate(p.workspace, true).catch(() => null);
      if (g?.row) { this.shapeRow = true; cx.notify(); }
    });
    this.titleInput = InputState.new({ value: task?.title ?? "", placeholder: "What needs doing" });
    this.bodyInput = TextareaState.new({ value: task?.body ?? "", rows: 9, placeholder: "Details, acceptance criteria, links. Agents get this as the task." });
    this.formAt = { ...this.form };
    // What the fields held as the dialog opened: "changed" is against these, not the file's text.
    this.titleAt = this.titleInput.value();
    this.bodyAt = this.bodyInput.value();
    this.escAsked = false;
    this.titleInput.on("submit", (_e, cx) => this.save(cx));
    this.titleInput.on("change", (_e, cx) => { this.unask(cx); this.disarm(cx); });
    this.bodyInput.on("change", (_e, cx) => { this.unask(cx); this.disarm(cx); });
    // ⌘/Ctrl+Enter in the notes saves (a plain Enter is a line break there).
    this.bodyInput.on("submit", (e, cx) => { if (!e?.secondary) return; dropEnterBreak(this.bodyInput); this.save(cx); });
    // Open PR…'s git facts for this card, read as it opens (the board's may be up to a minute old).
    if (task && !checking() && def) cx.spawn(async (cx) => {
      const units = this.openPrTodo(task, b, def, agents(), terminals(), shared("workspaces.prs"));
      if (!units.length) return;
      await readOpenPr(def, task, units).catch(() => {});
      cx.notify();
    });
    // The installed agents for the Agent chips: the + menu's last list at once, then asked again.
    this.tdAgents = shared("new-menu.agents")?.[""] ?? [];
    cx.spawn(async (cx) => {
      const known = await knownAgents().catch(() => null);
      if (known) { this.tdAgents = known; cx.notify(); }
    });
    this.titleInput.focus();
    cx.timer.after(400, () => this.titleInput.focus());
    this.handle.focus();
  }

  // Esc and the Close × of both dialogs (`via`: "esc" or "x"): at once when nothing typed or
  // changed would be lost, else the first one asks (ASK_AGAIN on the dialog's own line) and the
  // second, either of them, closes.
  guardedClose(changed, cx, via) {
    if (this.busy) return; // saving or deleting: it closes by itself when that's done
    if (changed && !this.escAsked) { this.escAsked = via; cx.notify(); return; }
    closeOverlay(props().overlay);
  }

  // Go to on the task dialog: shows the card's agent and closes the dialog; with something
  // typed, the first click asks on the dialog's line (as Esc and × do), the second goes.
  goTo(task, cx) {
    if (this.busy) return;
    if (this.taskChanged() && this.escAsked !== "go") { this.escAsked = "go"; this.goAskedAt = Date.now(); cx.notify(); return; }
    // The second half of a double-click isn't a yes.
    const d = Date.now() - (this.goAskedAt ?? 0);
    if (this.escAsked === "go" && d >= 0 && d < 500) return;
    run("agent.focus", { terminal: task.terminal });
    closeOverlay(props().overlay);
  }

  // Typing or a click anywhere else in the dialog: Esc asks again before dropping anything.
  unask(cx) {
    if (!this.escAsked) return;
    this.escAsked = false;
    cx.notify();
  }

  // The task dialog's Open PR…: where its card offers it (cardmenufacts.js: its column as saved, its agent).
  dialogOffersPr(task) {
    const def = defOf(props()?.workspace);
    if (!def) return false;
    const b = boardOf(def), a = agentOf(task, agents(), terminals());
    return cardActions({ column: b.columns.includes(task.status) ? task.status : b.columns[0], live: Boolean(a?.live), ended: Boolean(a && !a.live),
      openPr: this.openPrList(task, def.id).length > 0 }, b).buttons.includes("openpr");
  }

  // The delete question (asked in the footer) goes when anything else is typed or clicked.
  disarm(cx) {
    if (!this.confirming || this.busy) return;
    this.confirming = false;
    cx.notify();
  }

  // The task dialog: something typed or picked that Save hasn't written.
  taskChanged() {
    return this.titleInput.value() !== this.titleAt || this.bodyInput.value() !== this.bodyAt
      || Object.keys(this.form).some((k) => this.form[k] !== this.formAt[k]);
  }

  // A dialog's Close ×, where its header said "Esc". Its press doesn't reach the dialog's
  // own (which resets the Esc guard), so a second click closes.
  closeX(t, id, action) {
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => action(cx))
      .child(svg("mods/workspace-chrome/x.svg").size(14));
  }

  // Either dialog once its workspace is gone: what happened, and the Close × (it's modal).
  goneDialog(t, id) {
    return v_flex().size_full().p(18).gap(10).bg(t.popover).text_color(t.muted)
      .child(h_flex().items_center().child(div().flex_1().child("This task's workspace is gone."))
        .child(this.closeX(t, id, () => closeOverlay(props().overlay))));
  }

  save(cx) {
    const p = props();
    const def = defOf(p.workspace);
    const title = this.titleInput.value().trim();
    if (!def || this.busy) return;
    this.confirming = false; // a key that saves takes the delete question back first
    if (!title) { this.error = "A task needs a title."; cx.notify(); return; }
    this.busy = true;
    cx.notify();
    const b = boardOf(def);
    const body = this.bodyInput.value();
    cx.spawn(async (cx) => {
      try {
        const old = p.task;
        if (old) {
          // Only what changed here, so an agent's edits in the meantime stay.
          const fields = {};
          if (title !== old.title) fields.title = title;
          if (this.form.status !== old.status) fields.status = this.form.status;
          if ((this.form.folder || null) !== (old.folder || null)) fields.folder = this.form.folder;
          if ((this.form.priority || null) !== (old.priority || null)) fields.priority = this.form.priority;
          if ((this.form.agent || null) !== (old.agent || null)) fields.agent = this.form.agent;
          if ((this.form.shape || "") !== normShape(old.shape)) fields.shape = this.form.shape;
          const bodyChanged = body.trim() !== old.body;
          for (let i = 0; ; i++) {
            const text = await readTextFile(old.file);
            if (text === null) throw new Error("its file is gone");
            // Notes edited: the card's Slices table as the file has it now, unless the person changed it here too
            // (slicefacts.js bodyToSave): an agent's spec start or done meanwhile isn't written over.
            const kept = bodyChanged ? bodyToSave({ opened: old.body, edited: body, current: split(text).body }) : null;
            if (kept?.error) throw new Error(`${old.id}'s slices changed while it was open: reopen it`);
            try { await writeTextFile(old.file, closedRows(withFields(text, fields, bodyChanged ? kept.body : undefined), fields, b.columns), text); break; }
            catch (e) { if (i >= 2) throw e; }
          }
        } else {
          let id = null;
          for (let i = 0; ; i++) {
            id = await nextId(def.id, b.prefix);
            const text = withFields("---\n---\n", {
              id, title, status: this.form.status, folder: this.form.folder, priority: this.form.priority, agent: this.form.agent, shape: this.form.shape, created: today(),
            }, body);
            try { await writeTextFile(`${tasksDir(def.id)}/${id}.md`, text, null); break; }
            catch (e) { if (i >= 2) throw e; } // the ID was just taken: the next one
          }
          // The board's search mustn't hide the card just added (addedAsked()).
          setShared("workspaces.board.added", { ws: def.id, id, at: Date.now() });
        }
        setShared("workspaces.board.closed", Date.now());
        closeOverlay(p.overlay);
      } catch (e) {
        this.error = `Couldn't save: ${message(e)}`;
        this.busy = false;
        cx.notify();
      }
    });
  }

  remove(cx) {
    const p = props();
    if (!p.task || this.busy) return;
    if (!this.confirming) { this.confirming = true; this.confirmAt = Date.now(); this.escAsked = false; cx.notify(); return; }
    if (Date.now() - this.confirmAt < 500) return; // the second half of a double-click isn't a yes
    this.busy = true;
    this.deleting = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", TRASH, "sh", p.task.file, `${workspacesDir()}/.trash`]);
        if (r.code !== 0) throw new Error(r.stderr.trim() || `exit ${r.code}`);
        const where = r.stdout.trim();
        notify({ title: `Deleted ${p.task.id}`, body: where === "Trash" ? `Its file is in the ${trashName()}.` : `Its file is in ${tilde(where)}.`, level: "success" });
        setShared("workspaces.board.closed", Date.now());
        closeOverlay(p.overlay);
      } catch (e) {
        this.error = `Couldn't delete it: ${message(e)}`;
        this.busy = false;
        this.deleting = false;
        cx.notify();
      }
    });
  }

  dialog(t) {
    const p = props();
    if (p.dialog === "start") return this.startDialog(t);
    if (p.dialog === "build") return this.buildDialog(t);
    if (p.dialog === "menu") return this.cardMenu(t);
    const def = defOf(p.workspace);
    const close = () => closeOverlay(p.overlay);
    if (!def) return this.goneDialog(t, "task-close");
    const b = boardOf(def);
    const mac = window()?.platform === "macos";
    const section = (text) => div().flex_none().pt(14).pb(6).text_size(11.5).text_color(t.dim).child(text);
    const chip = (id, text, on, action) => div().id(id).h(26).px(10).flex().items_center().rounded(13).border_1()
      .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(12)
      .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => { action(); cx.notify(); }).child(text);
    const button = (id, text, kind, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8).border_1()
      .border_color(kind === "primary" ? t.solid : t.input).bg(kind === "primary" ? t.solid : t.raised)
      .text_color(kind === "primary" ? t.solid_foreground : kind === "danger" ? t.blocked : t.foreground)
      .text_size(12.5).font_medium().cursor_pointer().when(this.busy, (el) => el.opacity(0.5)).hover((s) => s.opacity(0.88))
      .on_click(action).child(text);
    const folders = folderChips([["", "Workspace root"], ...folderChoices(def).map((f) => [rel(def, f), base(f)])], p.task?.folder ?? "", tilde, (v) => folderPath(def, v));
    const task = p.task;

    // Esc, and Cmd/Ctrl+W, reach a dialog as Herdr's actions, never as keys: claim them here.
    // A handler that returns without closing keeps the dialog open.
    // While Delete asks, Esc only drops the question.
    const onClose = (_e, cx) => { cx.stop_propagation(); if (this.confirming) this.disarm(cx); else this.guardedClose(this.taskChanged(), cx, "esc"); };
    // Delete asked once: the footer holds only the question (Cancel where Delete was, the
    // named delete beside it, where it goes); Save and the rest step aside.
    const armed = Boolean(task) && this.confirming;
    const pair = (id, action, el) => el.id(id).h(32).items_center().rounded(8).border_1().text_size(12.5).font_medium()
      .when(this.busy, (x) => x.opacity(0.45)).when(!this.busy, (x) => x.cursor_pointer().hover((s) => s.opacity(0.88)))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { if (!this.busy && Date.now() - this.confirmAt >= 500) action(cx); });
    const named = task ? `Delete “${task.title}”` : "";
    // What the card is tied to, under its title: its live agent with Go to, its worktree and
    // its pull request, drawn as on the card (nothing when it has none of them).
    const live = task ? agentOf(task, agents(), terminals()) : null;
    const tree = task?.treeThere ? task.worktree : null;
    const pull = task ? this.prChip(task, t, true) : null;
    // Open PR… where the card would offer it (its column, its agent ended or none running: cardActions), beside Mark ready.
    const opens = task && this.dialogOffersPr(task) ? this.openPrButtons(task, t, "dialog") : [];
    const ties = live?.live || tree || pull || opens.length ? h_flex().pt(8).gap(8).flex_wrap().items_center().text_size(11.5)
      .when(Boolean(live?.live), (el) => el.child(h_flex().gap(6).items_center()
        .child(div().size(7).flex_none().rounded_full().bg(live.status ? (t[live.status] ?? t.unknown) : t.unknown))
        .child(div().text_color(t.muted).child(`${live.name} · ${live.status ? STATUS_WORD[live.status] ?? live.status : "running"}`))
        .child(div().id("task-goto").h(24).px(8).flex().flex_none().items_center().rounded(6).border_1().border_color(t.input)
          .text_color(t.foreground).cursor_pointer().hover((s) => s.bg(t.hover))
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { this.disarm(cx); this.goTo(task, cx); }).child("Go to"))))
      .when(Boolean(tree), (el) => el.child(h_flex().id("task-tree").flex_none().h(20).px(6).gap(5).items_center().rounded(5).bg(t.raised).text_color(t.muted)
        .tooltip(`${tilde(expand(tree))}${task.branch ? `, on ${task.branch}` : ""}`)
        .child(svg("mods/workspace-chrome/git-branch.svg").size(11).flex_none())
        .child(String(tilde(expand(tree))).replace(/^~\/\.herdr\/worktrees\//, ""))))
      .when(Boolean(pull), (el) => el.child(pull))
      .children(task ? this.markButtons(task, t, "dialog") : [])
      .children(task ? this.mergeBtns(task, t, "dialog") : [])
      .children(opens) : null;
    const question = () => [
      pair("task-delete-cancel", (cx) => { this.confirming = false; cx.notify(); },
        h_flex().flex_none().px(14).border_color(t.input).bg(t.raised).text_color(t.foreground).child("Cancel")),
      pair("task-delete-yes", (cx) => this.remove(cx),
        h_flex().min_w(0).max_w(320).px(13).border_color(t.blocked).bg(t.blocked).text_color(t.solid_foreground)
          .when(named.length > 40, (x) => x.tooltip(named))
          .child(div().min_w(0).truncate().child(this.deleting ? "Deleting…" : named))),
      div().flex_1().min_w(0).text_size(11.5).text_color(t.muted).child(`It goes to the ${trashName()}.`),
    ];
    return v_flex().id("task-dialog").track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13)
      .on_action("overlay.close", onClose).on_action("tab.close", onClose).on_action("pane.close", onClose)
      .on_mouse_down("left", (_e, cx) => { this.unask(cx); this.disarm(cx); })
      .on_key_down((e, cx) => {
        this.disarm(cx); // any key drops the delete question
        // (Esc never arrives here: Herdr sends it as overlay.close, claimed above.)
        // ⌘Enter (Ctrl+Enter elsewhere) saves from anywhere, the notes too, as Start with… starts.
        if (e.key === "enter" && (e.modifiers?.platform || e.modifiers?.control)) this.save(cx);
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child(task ? `${task.id}` : `New task in ${def.name}`))
        .child(this.closeX(t, "task-close", (cx) => { this.disarm(cx); this.guardedClose(this.taskChanged(), cx, "x"); })))
      .when(Boolean(ties), (el) => el.child(ties))
      // Two columns: the card's text on the left, Notes filling its height whatever the chips
      // need; what Start uses on the right, scrolling inside its own column when it runs long.
      .child(h_flex().flex_1().min_h(0).items_stretch()
        .child(v_flex().flex_1().min_w(0).min_h(0).pr(18)
          .child(section("Title"))
          .child(Input.new(this.titleInput).h(36).px(10).rounded(9).border_1().border_color(t.input).bg(t.background).text_size(13).text_color(t.foreground))
          .child(section("Notes"))
          .child(div().flex_1().min_h(120).child(Textarea.new(this.bodyInput).size_full().p(8).rounded(9).border_1().border_color(t.input).bg(t.background).text_size(12.5).text_color(t.foreground))))
        .child(v_flex().id("task-props").w(260).flex_none().min_h(0).pl(18).border_l(1).border_color(t.border).overflow_y_scrollbar()
          .child(section("Status"))
          .child(h_flex().flex_none().gap(6).flex_wrap().children(b.columns.map((c) => chip(`st-${c}`, label(c), this.form.status === c, () => { this.form.status = c; }))))
          .child(section("Folder: where Start runs the agent"))
          .child(h_flex().flex_none().gap(6).flex_wrap().children(folders.map(([value, name]) => chip(`fd-${value || "root"}`, name, this.form.folder === value || folderPath(def, this.form.folder) === folderPath(def, value), () => { this.form.folder = value; }))))
          .child(section("Priority"))
          .child(h_flex().flex_none().gap(6).flex_wrap().children([["", "None"], ["low", "Low"], ["medium", "Medium"], ["high", "High"]]
          .map(([value, name]) => chip(`pr-${value || "none"}`, name, this.form.priority === value, () => { this.form.priority = value; }))))
          .child(section(`Agent: who Start runs (default: ${b.agent})`))
          .child(h_flex().flex_none().gap(6).flex_wrap().children(agentChips(presetsFor(def.id), this.tdAgents ?? [], p.task?.agent ?? "")
          .map(([value, name]) => chip(`ag-${value || "default"}`, name, this.form.agent === value, () => { this.form.agent = value; }))))
          // Before building (Specs): a slice card names its slice; any other card picks its shape:.
          .when(this.shapeRow && Boolean(task?.spec || task?.deletedSpec), (el) => el
            .child(section("Before building"))
            .child(div().flex_none().text_size(12).text_color(t.foreground).child(sliceRow({ spec: task.spec, slice: task.slice, title: task.specInfo?.title, deleted: task.deletedSpec }))))
          .when(this.shapeRow && !task?.spec && !task?.deletedSpec, (el) => el
            .child(section("Before building"))
            .child(h_flex().flex_none().gap(6).flex_wrap().children(SHAPE_CHIPS.map(([value, name]) => chip(`sh-${value || "agent"}`, name, this.form.shape === value, () => { this.form.shape = value; }))))
            .child(div().flex_none().pt(8).text_size(11.5).text_color(t.muted).child(shapeNote(this.form.shape))))))
      .when(Boolean(this.error || this.escAsked), (el) => el.child(div().pt(8).text_size(11.5).text_color(this.escAsked ? t.working : t.blocked).child(this.escAsked ? ASK_AGAIN[this.escAsked] : this.error)))
      .when(armed, (el) => el.child(h_flex().pt(14).gap(8).items_center().children(question())))
      .when(!armed, (el) => el.child(h_flex().pt(14).gap(8).items_center()
        .when(Boolean(task), (el) => el.child(button("task-delete", "Delete", "danger", (_e, cx) => this.remove(cx))))
        .when(Boolean(task?.file), (el) => el.child(div().id("task-file").flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).tooltip(tilde(task.file)).child(tilde(task.file))))
        .when(!task, (el) => el.child(div().flex_1()))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(`${mac ? "⌘" : "Ctrl+"}Enter saves`))
        // Like Esc and the ×: nothing while it saves or deletes (it closes by itself when done).
        .child(button("task-cancel", "Cancel", "plain", () => { if (!this.busy) close(); }))
        .child(button("task-save", task ? "Save" : "Add task", "primary", (_e, cx) => this.save(cx)))));
  }

  // --- A card's menu (props { dialog: "menu", workspace, owner, task: { file, id, title }, menu }) ---
  // The Agents list's ⋯ menu copied: ↑ ↓ and the pointer light one row, Enter or a click picks it; Esc closes it
  // (Herdr's, for a popup). A pick goes to the board copy that opened it (MENU_ASK, menuAsked) and the menu closes.

  cardMenu(t) {
    const p = props();
    const items = p.menu ?? [];
    const pick = (it) => {
      if (!it || it.off) return;
      const [act, column] = it.id.startsWith("move:") ? ["move", it.column] : [it.id, null];
      setShared(MENU_ASK, { owner: p.owner, file: p.task?.file, act, column, slices: it.slices ?? null, at: Date.now() });
      closeOverlay(p.overlay);
    };
    return v_flex().id("card-menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (!items.length) return;
        if (e.key === "down") this.at = (this.at + 1) % items.length;
        else if (e.key === "up") this.at = (this.at + items.length - 1) % items.length;
        else if (e.key === "enter") return pick(items[this.at]);
        else return;
        cx.notify();
      })
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(`${p.task?.id ?? ""} · ${p.task?.title ?? ""}`))
      .children(items.map((it, i) => v_flex()
        .when(Boolean(it.sep), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
        .child(h_flex().id(`cm-${i}`).h(31).px(8).rounded(7).items_center().text_color(t.foreground).cursor_pointer()
          .when(i === this.at, (el) => el.bg(t.selected))
          .on_mouse_move((_e, cx) => { if (this.at !== i) { this.at = i; cx.notify(); } })
          .on_click(() => pick(it))
          .when(Boolean(it.off), (el) => el.text_color(t.dim).gap(8))
          .child(div().flex_1().min_w(0).truncate().child(it.label))
          .when(Boolean(it.off), (el) => el.child(div().flex_none().text_size(11).child(it.off))))));
  }

  // --- Start with… (props { dialog: "start", workspace, task, owner }) ---

  initStartWith(cx) {
    const p = props();
    const def = defOf(p.workspace);
    const b = boardOf(def);
    // The installed agents: the + menu's last list at once, then asked again.
    // Until one is clicked, the pick is whoever the card's Start would run, found again
    // when the installed agents arrive (the card's agent may be one of them).
    this.swAgents = shared("new-menu.agents")?.[""] ?? [];
    this.swChosen = false;
    const who = p.task?.agent || b.agent;
    cx.spawn(async (cx) => {
      const known = await knownAgents().catch(() => null);
      if (known) {
        this.swAgents = known;
        if (!this.swChosen && def) this.swPick = firstPick(this.swChoices(), who);
        cx.notify();
      }
    });
    this.swPick = def ? firstPick(this.swChoices(), who) : null;
    // A card with its own worktree starts there unless another folder is picked.
    this.swFolder = def ? (p.task?.treeThere ? expand(p.task.worktree) : folderPath(def, p.task?.folder)) : null;
    this.swTree = false;
    this.swFolderAt = this.swFolder;
    this.escAsked = false;
    this.swText = TextareaState.new({ value: def && p.task ? brief(p.task, b) : "", rows: 10, placeholder: "Its first message. Leave empty to start it idle." });
    this.swTextAt = this.swText.value();
    this.swText.on("change", (_e, cx) => this.unask(cx));
    // ⌘/Ctrl+Enter in the message starts it (a plain Enter is a line break there).
    this.swText.on("submit", (e, cx) => { if (!e?.secondary) return; dropEnterBreak(this.swText); this.swStart(); cx.notify(); });
    this.swText.focus();
    cx.timer.after(400, () => this.swText.focus());
    this.handle.focus();
  }

  // Start with…: an agent picked, another folder, the worktree box or the message changed.
  swChanged() {
    return this.swChosen || this.swFolder !== this.swFolderAt || this.swTree || this.swText.value() !== this.swTextAt;
  }

  swChoices() {
    return startChoices(presetsFor(props().workspace), this.swAgents ?? []);
  }

  // Start: the board copy that opened the dialog starts it (startWithAsked), then this closes.
  swStart() {
    const p = props();
    const over = overOf(this.swChoices(), this.swPick, this.swFolder, this.swText.value());
    if (!over) { this.swError = this.swChoices().length ? "Pick an agent and a folder first." : "No agents yet: still checking which are installed."; return; }
    if (this.swDone) return; // asked once already (the key and the box can both say so)
    this.swDone = true;
    setShared(START_WITH, { owner: p.owner, file: p.task.file, worktree: this.swTree, over, at: Date.now() });
    closeOverlay(p.overlay);
  }

  // A who-runs-it chip's icon (Start with… and the build dialog): the agent's own, or the program a
  // preset runs, else a terminal.
  choiceIcon(t, c, list, def) {
    const a = c.kind === "agent" ? list.find((x) => x.key === c.name)
      : list.find((x) => x.key === programOf(words(presetsFor(def.id).find((x) => x.name === c.name)?.command ?? "")));
    return a?.icon ? (a.tint ? svg(a.icon).text_color(t.foreground) : image(a.icon)).size(13).flex_none()
      : svg("mods/workspace-chrome/terminal.svg").size(13).flex_none().text_color(t.muted);
  }

  startDialog(t) {
    const p = props();
    const def = defOf(p.workspace);
    const task = p.task;
    const close = () => closeOverlay(p.overlay);
    if (!def || !task) return this.goneDialog(t, "sw-close");
    const b = boardOf(def);
    const choices = this.swChoices();
    const pick = choices.find((c) => c.id === this.swPick) ?? null;
    const agents = this.swAgents ?? [];
    const section = (text) => div().pt(12).pb(6).text_size(11.5).text_color(t.dim).child(text);
    const iconFor = (c) => this.choiceIcon(t, c, agents, def);
    const chip = (id, kids, on, action, tip) => h_flex().id(id).h(26).px(10).gap(6).flex_none().items_center().rounded(13).border_1()
      .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(12)
      .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => { action(); cx.notify(); }).children(kids);
    const button = (id, text, primary, action) => h_flex().id(id).h(32).px(14).items_center().rounded(8).border_1()
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .text_size(12.5).font_medium().cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action).child(text);
    // The card's own worktree first, when it has one that's still there.
    const tree = task.treeThere ? expand(task.worktree) : null;
    const places = [tree, def.root, ...folderChoices(def)].filter((f, i, all) => f && all.indexOf(f) === i);
    const placeName = (f) => (f === tree ? "Its worktree" : f === def.root ? `${def.name} root` : base(f));
    // The key first: the line is cut at the end in a narrow dialog (its tooltip has it all).
    const note = `${window()?.platform === "macos" ? "⌘" : "Ctrl+"}Enter starts it. The card moves to ${label(b.start)} and keeps its own agent and folder.`;
    // Esc, and Cmd/Ctrl+W, reach a dialog as Herdr's actions, never as keys: claim them here.
    const onClose = (_e, cx) => { cx.stop_propagation(); this.guardedClose(this.swChanged(), cx, "esc"); };
    return v_flex().id("start-with").track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_action("overlay.close", onClose).on_action("tab.close", onClose).on_action("pane.close", onClose)
      .on_mouse_down("left", (_e, cx) => this.unask(cx))
      .on_key_down((e, cx) => {
        // (Esc never arrives here: Herdr sends it as overlay.close, claimed above.)
        if (e.key === "enter" && (e.modifiers?.platform || e.modifiers?.control)) { this.swStart(); cx.notify(); }
        else return;
        cx.stop_propagation();
      })
      .child(h_flex().gap(10).items_center()
        .child(div().flex_none().text_size(15).font_semibold().child(`Start ${task.id} with…`))
        .child(div().id("sw-title").flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).tooltip(task.title).child(task.title))
        .child(this.closeX(t, "sw-close", (cx) => this.guardedClose(this.swChanged(), cx, "x"))))
      .child(section("Agent"))
      .child(h_flex().gap(6).flex_wrap().children(choices.map((c) => chip(`sw-${c.id}`, [iconFor(c), c.label ?? c.name], this.swPick === c.id, () => { this.swPick = c.id; this.swChosen = true; this.swError = null; }, c.tip))))
      .when(!choices.length, (el) => el.child(div().text_size(12).text_color(t.dim).child("Checking installed agents…")))
      .child(section("Folder"))
      .child(h_flex().gap(6).flex_wrap()
        .children(places.map((f, i) => chip(`sw-dir-${i}`, [placeName(f)], this.swFolder === f, () => { this.swFolder = f; }, f === tree && task.branch ? `${tilde(f)}, on ${task.branch}` : tilde(f)))))
      // Not a fifth place: an on/off for whichever folder is picked, so a tick box of its own (as Worktrees draws one).
      .child(h_flex().id("sw-tree").pt(10).gap(8).items_center().cursor_pointer().text_size(12.5).text_color(t.foreground)
        .on_click((_e, cx) => { this.swTree = !this.swTree; cx.notify(); })
        .child(h_flex().size(15).flex_none().rounded(4).border_1().items_center().justify_center()
          .border_color(this.swTree ? t.accent : t.input).when(this.swTree, (el) => el.bg(t.accent).text_color(t.accent_foreground)
            .child(svg("mods/workspace-chrome/check.svg").size(11))))
        .child("In a new worktree of that folder's repo"))
      .child(section(pick?.kind === "preset" ? "First message: after the preset's instructions" : "First message"))
      .child(div().flex_1().min_h(80).child(Textarea.new(this.swText).size_full().p(10).rounded(8).border_1().border_color(t.accent)
        .bg(t.background).text_size(12.5).text_color(t.foreground)))
      .when(Boolean(this.swError || this.escAsked), (el) => el.child(div().pt(8).text_size(11.5).text_color(this.escAsked ? t.working : t.blocked).child(this.escAsked ? ASK_AGAIN[this.escAsked] : this.swError)))
      .child(h_flex().pt(12).gap(8).items_center()
        .child(div().id("sw-note").flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).tooltip(note).child(note))
        .child(button("sw-cancel", "Cancel", false, close))
        .child(button("sw-go", "Start", true, (_e, cx) => { this.swStart(); cx.notify(); })));
  }

  // --- Build slices… (props { dialog: "build", workspace, task, owner, mode, picked }; buildfacts.js) ---
  // mode "parent": a parent card's Build N slices… or Build N cards…; "loose": Build together… for loose
  // cards (task null; the group's name first); "picked": Build together… for cards under `task`.

  initBuild(cx) {
    const p = props();
    const def = defOf(p.workspace);
    this.bdMode = p.mode === "loose" || p.mode === "picked" ? p.mode : "parent";
    this.bdPicked = Array.isArray(p.picked) ? p.picked.map(String) : [];
    this.bdTrees = ""; // where Start in worktree puts worktrees, for a group's message
    // Loose cards: the group card's name, its title. The message names it, so it's written again as it's typed.
    this.bdName = this.bdMode === "loose" ? InputState.new({ value: "", placeholder: "What these cards are for, e.g. Small fixes before launch" }) : null;
    if (this.bdName) {
      this.bdName.on("change", (_e, cx) => { this.unask(cx); this.bdWrite(); cx.notify(); });
      this.bdName.on("submit", (e, cx) => { if (e?.secondary) this.bdStart(cx); });
    }
    // Who builds: the remembered pick while it's offered, else the orchestrator preset, else nobody.
    this.bdAgents = shared("new-menu.agents")?.[""] ?? [];
    this.bdChosen = false;
    this.bdPick = def ? firstBuildPick(this.bdChoices(), null) : null;
    // What it runs on over its own agent, model and effort (Default until the saved one is read or one is picked).
    this.bdRun = { ...NO_RUN };
    this.bdRunOn = new RunOn(cx, { onPick: (run) => { if (this.bdBusy) return false; this.bdRun = run; this.bdChosen = true; }, onClose: () => this.handle.focus(), onStart: (cx) => { this.bdRunOn.close(cx); this.bdStart(cx); } });
    this.bdSrc = null; // buildSource's last readable answer: what builds here and from where (the Specs gear's row), read at opening and at Start
    this.bdUnread = false; // the last read couldn't read herdr-ws-spec status (bdSrc keeps the one before)
    // The build style for this build (buildfacts.js styleApplies): the workspace's, read with who builds, until the
    // person picks one here (bdSetStyle). Only this build's: workspace.jsonc isn't changed.
    this.bdStyle = "slices";
    this.bdStyleChosen = false;
    this.bdTextStyle = null; // the style the box's text was last written for (bdWrite)
    this.bdPlan = null; // { plan, specsOn, read, parentAgent } once the cards are read
    this.bdChecks = null; // a spec's slices: which rows are checked (buildfacts.js checksStart / checksToggle), once read
    this.bdOpen = false; // the message shown in full (Show and edit)
    this.bdShowOut = false; // Left out, while the message is open
    this.bdChanged = new Map(); // row key → { word, why }: what changed since the dialog opened (Start's check)
    this.bdNotice = null;
    this.bdGen = ""; // the message as last written from the list; the box holding anything else is an edit
    this.escAsked = false;
    this.bdText = TextareaState.new({ value: "", rows: 12, placeholder: "The builder's first message." });
    this.bdText.on("change", (_e, cx) => { this.unask(cx); cx.notify(); });
    // ⌘/Ctrl+Enter in the message starts it (a plain Enter is a line break there).
    this.bdText.on("submit", (e, cx) => { if (!e?.secondary) return; dropEnterBreak(this.bdText); this.bdStart(cx); });
    this.handle.focus();
    // The keyboard in the name box (as the task dialog's title, a moment later again).
    if (this.bdName) { this.bdName.focus(); cx.timer.after(400, () => this.bdName.focus()); }
    if (!def || checking()) return;
    cx.spawn(async (cx) => {
      const known = await knownAgents().catch(() => null);
      if (known) this.bdAgents = known;
      // What builds here and from where: the Specs gear's row shows the same (buildfacts.js buildSourceFrom). The agents
      // Start passes too, so the two reads can't differ by that.
      const src = await buildSource(def.id, this.bdAgents?.length ? this.bdAgents : null).catch(() => null);
      this.bdUnread = !src || Boolean(src.unread);
      if (!this.bdUnread) this.bdSrc = src;
      if (!this.bdChosen && !this.bdUnread) { this.bdPick = src.start; this.bdRun = src.startRun; }
      // The workspace's build style, only from a readable answer (an unread one says "slices" for want of knowing).
      if (!this.bdStyleChosen && !this.bdUnread) { this.bdStyle = src.style; this.bdWrite(); }
      cx.notify();
    });
    cx.spawn(async (cx) => {
      this.bdTrees = await worktreeRoot().catch(() => "");
      this.bdWrite();
      cx.notify();
    });
    this.bdLoad(cx);
  }

  // The first read of the cards (again from Read again when it failed).
  bdLoad(cx) {
    this.bdReadError = null;
    cx.spawn(async (cx) => {
      try {
        const prev = this.bdPlan?.plan ?? null;
        this.bdPlan = await this.bdRead();
        // Read again: the checks carried over from the plan they were made on; a first read, all checked.
        this.bdChecks = this.bdChecks && prev ? checksKept(this.bdChecks, prev, this.bdPlan.plan) : checksStart(this.bdPlan.plan);
        this.bdWrite();
      }
      catch (e) { this.bdReadError = `Couldn't read the cards: ${message(e)}`; }
      cx.notify();
    });
  }

  bdChoices() {
    return startChoices(presetsFor(props().workspace), this.bdAgents ?? []);
  }

  // The cards as they are now, the parent's slices planned (planOf, the card's button's own rule):
  // { plan, specsOn, read, parentAgent }. read: "spec" (the spec read), "off" (Specs is off here) or
  // "cards" (Specs on, the spec not read): the last two from what the slice cards hold.
  // read "group": a group's cards or loose ones, nothing of Specs. For loose cards what a group's id steps over is
  // read here too (bdTaken): the group card's id follows the name as it's typed (bdGroupParent), until Start reads it again.
  async bdRead() {
    const p = props();
    const def = defOf(p.workspace);
    const tasks = await loadTasks(def.id);
    await specsRead(tasks);
    if (this.bdMode === "loose") {
      let names = [];
      try { names = await fs.readdir(tasksDir(def.id)); } catch {}
      this.bdTaken = groupTaken(names, tasks);
      return { plan: planOf(def, this.bdGroupParent(def), tasks, null, agents(), terminals(), { kind: "loose", picked: this.bdPicked }), specsOn: false, read: "group", parentAgent: null };
    }
    const parent = tasks.find((x) => x.file === p.task.file) ?? p.task;
    const base = buildKindOf(parent, tasks) ?? "slices";
    const extra = this.bdMode === "picked" ? { kind: "picked", base, picked: this.bdPicked } : {};
    const a = agentOf(parent, agents(), terminals());
    if (base === "group") return { plan: planOf(def, parent, tasks, null, agents(), terminals(), extra), specsOn: false, read: "group", parentAgent: a?.live ? a.name : null };
    // A spec card (its rows): its own spec:; else the spec most of the slice cards under it name.
    const specId = (isSpecCard(parent) ? String(parent.spec ?? "").trim() : mainSpecOf(parent, tasks)) || null;
    const specsOn = (await specsGate(def.id, true).catch(() => ({ on: false }))).on;
    const info = specsOn && specId ? await specInfo(def.id, specId) : null;
    const plan = await markGoneBranches(def, planOf(def, parent, tasks, info, agents(), terminals(), extra));
    return { plan, specsOn, read: !specsOn ? "off" : info?.state === "found" ? "spec" : "cards", parentAgent: a?.live ? a.name : null, never: cantBuild(info, parent)?.why ?? null };
  }

  // A press on a chip under Who builds: another one runs with its own agent, model and effort again.
  bdChoose(id) {
    if (this.bdPick !== id) { this.bdRun = { ...NO_RUN }; this.bdRunOn.close(); }
    this.bdPick = id;
    this.bdChosen = true;
  }

  bdEdited() { return this.bdText.value() !== this.bdGen; }

  // Loose cards: the GROUP card the name typed now makes, { id, title, file } (buildfacts.js groupIdFrom over what the
  // tasks folder held at the last read; group-cards while no name is typed).
  bdGroupParent(def) {
    const name = groupName(this.bdName?.value());
    const id = groupIdFrom(name, this.bdTaken ?? new Set());
    return { id, title: name, file: `${tasksDir(def.id)}/${id}.md` };
  }

  // The plan as the checkboxes leave it (a spec's slices: buildfacts.js checkedPlan); a group's or picked cards'
  // plan as it is. The list, the order, the message and Start all read this one.
  bdShown(plan = this.bdPlan?.plan) { return plan && this.bdChecks ? checkedPlan(plan, this.bdChecks) : plan; }

  // A press on a slice's checkbox: the list, the order and the message (unless edited) follow.
  bdToggle(key) {
    if (!this.bdPlan || this.bdBusy) return;
    this.bdChecks = checksToggle(this.bdChecks ?? checksStart(this.bdPlan.plan), this.bdPlan.plan, key);
    this.bdNotice = null;
    this.bdWrite();
  }

  // A press on a build style: the message (unless edited) follows, as for a checkbox; workspace.jsonc isn't changed.
  bdSetStyle(style, cx) {
    if (this.bdBusy) return;
    this.bdStyle = styleOf(style);
    this.bdStyleChosen = true;
    this.bdNotice = null;
    this.bdWrite();
    cx?.notify();
  }

  // The message written again from the list, unless it was edited (then it's kept as it is).
  bdWrite(force = false) {
    const p = props();
    const def = defOf(p.workspace);
    if (!def || !this.bdPlan) return;
    const b = boardOf(def);
    // Loose cards: the group's name as typed now is the new card's title, and its id, that the message names.
    const plan = this.bdMode === "loose" ? { ...this.bdPlan.plan, parent: this.bdGroupParent(def) } : this.bdShown();
    const gen = buildMessage(plan, { finish: label(b.finish), workspace: def.name, home: home(), specsOn: this.bdPlan.read === "spec", worktrees: this.bdTrees, style: this.bdStyle });
    // bdTextStyle: the style the box's text was written for, so an edited box can say it no longer follows the chips.
    if (force || !this.bdEdited()) { this.bdText.set_value(gen); this.bdTextStyle = this.bdStyle; }
    this.bdGen = gen;
  }

  // Start: the cards read again. When a listed card moved or got an agent meanwhile, nothing starts: the
  // list and the message (unless edited) are brought up to date and the notice says why; Start asks
  // again. Else the board copy that opened the dialog starts the picked agent (startWithAsked → start()).
  bdStart(cx) {
    const p = props();
    const def = defOf(p.workspace);
    if (!def || this.bdBusy || this.bdDone || !this.bdPlan) return;
    const choice = this.bdChoices().find((c) => c.id === this.bdPick) ?? null;
    // Who Start goes by is what the dialog shows at this press: the opening's read of who builds can come back
    // while the reads below are waited for, and changes bdPick, bdRun and bdSrc under them.
    const was = this.bdSrc, chosen = this.bdChosen, run = { ...this.bdRun };
    const loose = this.bdMode === "loose";
    const shown = this.bdShown();
    if (!choice || shown.count < (shown.least ?? 1) || !shown.count || this.bdPlan.parentAgent || this.bdPlan.never || !this.bdText.value().trim()) { cx.notify(); return; }
    if (loose && !groupName(this.bdName?.value())) { cx.notify(); return; }
    // A press within half a second of the list changing under the pointer isn't an answer to it.
    const d = Date.now() - (this.bdChangedAt ?? 0);
    if (d >= 0 && d < 500) return;
    this.bdBusy = true;
    this.bdError = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const fresh = await this.bdRead();
        // The checks carried over to what was just read: a slice built now is checked, as when the dialog opens.
        const kept = this.bdChecks ? checksKept(this.bdChecks, this.bdPlan.plan, fresh.plan) : null;
        const check = startCheck(this.bdShown(), kept ? checkedPlan(fresh.plan, kept) : fresh.plan, { edited: this.bdEdited() });
        // An amber row says what changed since the dialog opened; when its reason changed again, it's a plain row.
        for (const [k, v] of this.bdChanged) if (fresh.plan.out.find((o) => o.key === k)?.why !== v.why) this.bdChanged.delete(k);
        if (fresh.never) { this.bdPlan = fresh; this.bdBusy = false; cx.notify(); return; }
        if (fresh.parentAgent || !check.same) {
          for (const g of check.gone) this.bdChanged.set(g.key, { word: g.word, why: fresh.plan.out.find((o) => o.key === g.key)?.why });
          this.bdNotice = fresh.parentAgent
            ? [{ text: `${p.task?.id ?? fresh.plan.parent.id}'s builder is running now`, bold: true }, { text: ` (${fresh.parentAgent}), so nothing has started. Go to on its card shows it.` }]
            : check.notice;
          this.bdPlan = fresh;
          if (kept) this.bdChecks = kept;
          this.bdWrite();
          this.bdChangedAt = Date.now();
          this.bdBusy = false;
          cx.notify();
          return;
        }
        // Who builds: one read at Start (buildfacts.js buildSourceFrom). A status that can't be read starts nothing;
        // with nothing picked here, a read that differs from what the dialog showed updates it and Start asks again.
        const src = await buildSource(def.id, this.bdAgents?.length ? this.bdAgents : null);
        if (src.unread) {
          this.bdUnread = true;
          throw new Error(`who builds in ${def.name} couldn't be read (herdr-ws-spec status gave no answer), so nothing was started. Try again`);
        }
        this.bdUnread = false;
        // Against the last readable answer: none yet (the opening's read failed or hadn't come back), what builds
        // changed (nothing picked here), or where a pick made here would be kept changed: say it, start nothing.
        const ask = !chosen && !was ? [{ text: "Who builds was read just now", bold: true },
            { text: src.start ? `: ${buildPickWords(src.start, src.choices, src.startRun)}. Press Start again to start it.` : ": nobody is picked. Pick who builds, then press Start." }]
          : !chosen && buildChanged(was, src) ? [{ text: "Who builds changed since the dialog opened", bold: true },
            { text: src.start ? `: ${buildPickWords(src.start, src.choices, src.startRun)} now. Press Start again to start it.` : ": nobody is picked now. Pick who builds, then press Start." }]
          : chosen && was && was.from !== src.from ? [{ text: "Where your pick is kept changed since the dialog opened", bold: true },
            { text: `: ${(buildNote(src, def.name, true)?.text ?? "for every workspace.").replace(/^K/, "k")} Press Start again to start it.` }]
          : null;
        // The build style, as who builds: with none picked here, a style that differs from the one shown (the opening's
        // read failed, or the gear changed it meanwhile) is shown now, the message follows (unless edited), and Start asks again.
        const styleNow = styleToShow(src, { chosen: this.bdStyleChosen, shown: this.bdStyle, plan: kept ? checkedPlan(fresh.plan, kept) : fresh.plan });
        const styleAsk = styleNow ? [{ text: `${whose(def.name)} build style ${was ? "changed since the dialog opened" : "was read just now"}`, bold: true },
            { text: `: ${STYLE_WORDS[styleNow]}${ask ? "." : " now. Press Start again to start it."}` }] : null;
        if (ask || styleAsk) {
          this.bdSrc = src;
          if (!this.bdChosen) { this.bdPick = src.start; this.bdRun = src.startRun; }
          if (styleNow) { this.bdStyle = styleNow; this.bdWrite(); }
          this.bdNotice = ask && styleAsk ? [...styleAsk, { text: " " }, ...ask] : ask ?? styleAsk;
          this.bdChangedAt = Date.now();
          this.bdBusy = false;
          cx.notify();
          return;
        }
        this.bdSrc = src;
        const keep = buildKeep(src, chosen);
        // The same slices to build: the message is written again from what was just read (unless edited), so
        // the builder isn't told a reason, a repo or criteria that no longer hold.
        this.bdPlan = fresh;
        if (kept) this.bdChecks = kept;
        this.bdWrite();
        this.bdDone = true;
        // Loose cards: the board copy makes the group card (with the id it reads then), puts the cards under
        // it and starts the builder (makeGroup). The id shown here goes with it, for an edited message.
        if (loose) {
          setShared(START_WITH, { owner: p.owner, group: { files: [...this.bdPicked], name: groupName(this.bdName.value()), shownId: this.bdGroupParent(def).id },
            over: { name: choice.name, kind: choice.kind, text: this.bdText.value(), edited: this.bdEdited(), run, keep, style: this.bdStyle }, at: Date.now() });
          closeOverlay(p.overlay);
          return;
        }
        const text = this.bdText.value();
        // Picked cards: the board copy clears its selection as the start goes ahead, as for loose ones.
        setShared(START_WITH, { owner: p.owner, file: p.task?.file, worktree: false, clearSel: this.bdMode === "picked", over: { name: choice.name, kind: choice.kind, folder: def.root, text, build: true, run, keep }, at: Date.now() });
        closeOverlay(p.overlay);
      } catch (e) {
        this.bdError = `Couldn't start it: ${message(e)}`;
        this.bdBusy = false;
        this.bdDone = false;
        cx.notify();
      }
    });
  }

  // A sentence of [{ text, bold }] pieces that wraps at its words, the bold ones semibold in the
  // foreground colour (a word's punctuation stays on its word), then `tail` (a link) after the last word.
  prose(t, pieces, color, tail = null) {
    const words = [];
    for (const x of pieces) {
      const parts = String(x.text).split(/(\s+)/);
      parts.forEach((w, i) => {
        if (!w) return;
        if (/^\s+$/.test(w)) { words.push(null); return; }
        const last = words[words.length - 1];
        // Glued to the word before (no space between the pieces): one word.
        if (i === 0 && Array.isArray(last)) last.push({ w, bold: x.bold }); else words.push([{ w, bold: x.bold }]);
      });
    }
    const runs = words.filter(Boolean);
    return h_flex().w_full().min_w(0).flex_wrap().gap_x(3.5).gap_y(1).items_center().text_color(color)
      .children(runs.map((word) => h_flex().flex_none().children(word.map((r) => div().when(Boolean(r.bold), (el) => el.font_semibold().text_color(t.foreground)).child(r.w)))))
      .when(Boolean(tail), (el) => el.child(tail));
  }

  buildDialog(t) {
    const p = props();
    const def = defOf(p.workspace);
    let task = p.task;
    const close = () => { if (!this.bdBusy) closeOverlay(p.overlay); };
    const mode = this.bdMode, loose = mode === "loose";
    if (!def || (!task && !loose)) return this.goneDialog(t, "bd-close");
    const b = boardOf(def);
    const mac = window()?.platform === "macos";
    const choices = this.bdChoices();
    const pick = choices.find((c) => c.id === this.bdPick) ?? null;
    // A spec's slices: the plan as the checkboxes leave it (checkedPlan); plan.checkRows is every row it can build.
    const st = this.bdPlan, plan = st ? this.bdShown() : null;
    const finish = label(b.finish);
    const busy = Boolean(this.bdBusy);
    const blank = !this.bdText.value().trim();
    // A group's cards (or loose ones) are built each on its own branch: no order numbers, the repo as the line.
    const cards = plan ? isCardsPlan(plan) : loose;
    const name = loose ? groupName(this.bdName.value()) : "";
    // Loose cards: the GROUP card's id follows the name (group-<slug>), shown once a name is typed.
    const pid = loose ? (name ? this.bdGroupParent(def).id : "") : plan?.parent?.id ?? task?.id ?? "";
    const least = plan?.least ?? 1;
    const canStart = Boolean(pick && plan?.count && plan.count >= least && !st?.parentAgent && !st?.never && !busy && !blank && (!loose || name));
    const typed = () => this.bdChosen || this.bdEdited() || Boolean(this.bdName?.value().trim());
    const dim = (text) => div().flex_none().text_size(11.5).text_color(t.dim).child(text);
    const link = (id, text, action) => div().id(id).flex_none().text_size(11.5).text_color(t.accent).cursor_pointer().hover((s) => s.opacity(0.8))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); action(cx); cx.notify(); }).child(text);
    const section = (text, right) => h_flex().flex_none().pt(12).pb(6).gap(8).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(text))
      .when(Boolean(right), (el) => el.child(right));
    const chip = (id, kids, on, action, tip) => h_flex().id(id).h(26).px(10).gap(6).flex_none().items_center().rounded(13).border_1()
      .border_color(on ? t.accent : t.input).bg(on ? t.selected : t.background).text_size(12)
      .text_color(on ? t.foreground : t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => { if (busy) return; action(); cx.notify(); }).children(kids);
    const box = () => v_flex().flex_none().rounded(8).border_1().border_color(t.border).bg(t.background);
    const rowsOf = (list, draw) => list.map((r, i) => draw(r, i).when(i < list.length - 1, (el) => el.border_b(1).border_color(t.border)));

    // Title: the spec's name (or the group's), then its card and where the list comes from. Loose cards: how
    // many, and the group card it makes; picked ones: how many of whose, and what was added.
    const n = plan?.count ?? 0;
    const titleText = loose ? `Build ${plan ? n : this.bdPicked.length} ${(plan ? n : 2) === 1 ? "card" : "cards"} together`
      : mode === "picked" ? `Build ${n} of ${whose(plan?.specTitle || task.title)} ${plan?.base === "group" ? "cards" : "slices"}`
      : `Build ${plan?.specTitle || task.title}`;
    const sub = loose ? (pid ? `a new group card, ${pid}` : "a new group card")
      : !st ? task.id
      : mode === "picked" ? `${task.id} · you picked ${plan.picked}${plan.added?.length ? `, ${andList(plan.added)} added` : ""}`
      : st.read === "group" ? `${task.id} · a group card`
      : st.read === "spec" ? `${task.id} · spec ${plan.spec}${plan.checks && plan.count !== plan.all ? ` · ${plan.count} of ${plan.all} checked` : ""}`
      : st.read === "off" ? `${task.id} · Specs is off: built from what the cards say`
      : `${task.id} · spec ${plan.spec || "?"} couldn't be read: built from what the cards say`;
    const title = h_flex().flex_none().gap(10).items_center()
      .child(div().flex_none().max_w(300).truncate().text_size(15).font_semibold().child(titleText))
      .child(div().id("bd-sub").flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).tooltip(sub).child(sub))
      .child(this.closeX(t, "bd-close", (cx) => { if (!busy) this.guardedClose(typed(), cx, "x"); }));
    // Loose cards: the group's name first, with the keyboard in it (the task dialog's title box).
    const nameBox = loose ? v_flex().flex_none()
      .child(section("Name of the group", dim(pid ? `The new card ${pid}'s title` : "The new card's title")))
      .child(Input.new(this.bdName).h(34).px(10).rounded(8).border_1().border_color(t.input).bg(t.background).text_size(13).text_color(t.foreground)) : null;

    // Who builds: the chips Start with… draws, with where it runs at the right instead of a Folder row.
    const whoNote = this.bdUnread
      ? { text: `Couldn't read who builds in ${def.name} (herdr-ws-spec status gave no answer); Start reads it again.`, tone: "blocked" }
      : buildNote(this.bdSrc, def.name, this.bdChosen);
    // Run on: what the pick runs on over its own (none for an agent that takes no model from here). A preset that
    // changes keeps the picker: show() hands it the pick as it is now.
    const runOn = this.bdRunOn;
    if (pick) runOn.show({ kind: pick.kind, name: pick.label ?? pick.name, own: buildOwn(pick.id, presetsFor(def.id), this.bdAgents ?? []), run: this.bdRun });
    const runs = pick && runOn.offers() ? h_flex().flex_none().pt(10).gap(8).items_center()
      .child(dim(pick.kind === "preset" ? "Run on" : "Run with"))
      .child(runOn.popup(t, "bd-run"))
      .child(div().id("bd-run-own").flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).tooltip(runOn.ownWords()).child(runOn.ownWords())) : null;
    const who = v_flex().flex_none()
      .child(section("Who builds", dim(`in ${def.name}'s root, as ${pid || "the group card"}'s agent`)))
      .child(h_flex().flex_none().gap(6).flex_wrap().children(choices.map((c) => chip(`bd-${c.id}`, [this.choiceIcon(t, c, this.bdAgents ?? [], def), c.label ?? c.name], this.bdPick === c.id,
        () => this.bdChoose(c.id), c.tip))))
      .when(!choices.length, (el) => el.child(div().text_size(12).text_color(t.dim).child("Checking installed agents…")))
      .when(Boolean(choices.length) && !pick, (el) => el.child(div().pt(8).text_size(11.5).text_color(t.working)
        .child(`Pick who builds. ${choices.some((c) => c.kind === "preset" && c.name === "orchestrator") ? "" : `${def.name} has no orchestrator preset; `}any agent can lead the build.`)))
      .when(Boolean(runs), (el) => el.child(runs))
      // Where the pick lives, or why what shows isn't what starts (buildfacts.js buildNote, the gear row's words).
      .when(Boolean(whoNote), (el) => el.child(div().pt(8).text_size(11.5).line_height("17px").text_color(whoNote.tone ? t[whoNote.tone] : t.dim).child(whoNote.text)));

    // The lists: what it builds in order, then what's left out and why (what changed since it opened first, amber).
    const outRows = plan ? [...plan.out].sort((x, y) => Number(this.bdChanged.has(y.key)) - Number(this.bdChanged.has(x.key))) : [];
    const builds = !plan ? [h_flex().flex_none().py(8).gap(8).items_center().text_size(12).text_color(this.bdReadError ? t.blocked : t.dim)
        .child(div().min_w(0).child(this.bdReadError ?? "Reading the cards…"))
        .when(Boolean(this.bdReadError), (el) => el.child(link("bd-reread", "Read again", (cx) => this.bdLoad(cx))))]
      // A spec's slices: every row it can build, each with a checkbox (Worktrees' tick), the order theirs; with none
      // checked the rows stay, to check again.
      : plan.checks && plan.checkRows.length ? [box().children(rowsOf(plan.checkRows, (r, i) => {
          const why = r.checked ? addedLine(r) : droppedLine(r);
          const line = buildRowLine(r, plan);
          return h_flex().id(`bd-row-${i}`).flex_none().px(12).py(7).gap(10).items_start().cursor_pointer().hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => { this.bdToggle(r.key); cx.notify(); })
            .child(h_flex().id(`bd-tick-${i}`).size(15).mt(1).flex_none().rounded(4).border_1().items_center().justify_center()
              .tooltip(r.checked ? (r.addedFor?.length ? `Added: ${andList(r.addedFor)} ${r.addedFor.length === 1 ? "waits" : "wait"} for it. Unchecking it unchecks ${r.addedFor.length === 1 ? "that" : "those"} too` : "In this build: uncheck it to leave it out") : "Not in this build: check it to build it")
              .border_color(r.checked ? t.accent : t.input).when(r.checked, (el) => el.bg(t.accent).text_color(t.accent_foreground)
                .child(svg("mods/workspace-chrome/check.svg").size(11))))
            .child(v_flex().flex_1().min_w(0).gap(1)
              .child(div().min_w(0).truncate().text_size(13).text_color(r.checked ? t.foreground : t.muted).child(rowTitle(r)))
              .child(h_flex().min_w(0).text_size(11.5).text_color(t.dim)
                .child(div().flex_shrink(1).min_w(0).truncate().child(line))
                .when(Boolean(why), (el) => el.child(div().flex_none().text_color(r.checked ? t.accent : t.working).child(`${line ? " · " : ""}${why}`)))));
        }))]
      : !plan.build.length ? [box().px(12).py(9).child(div().text_size(12.5).text_color(t.muted).child(`Nothing is left to build: every ${cards ? "card" : "slice"} is done, in review, being built or left out below.`))]
      : [box().children(rowsOf(plan.build, (r, i) => h_flex().id(`bd-row-${i}`).flex_none().px(12).py(7).gap(10).items_start()
          .when(!cards, (el) => el.child(div().w(14).flex_none().pt(1).text_size(11.5).text_color(t.dim).child(String(i + 1))))
          .child(v_flex().flex_1().min_w(0).gap(1)
            .child(div().min_w(0).truncate().text_size(13).text_color(t.foreground).child(rowTitle(r)))
            // A slice added for the picked ones says for which, in the accent colour.
            .child(h_flex().min_w(0).text_size(11.5).text_color(t.dim)
              .child(div().flex_shrink(1).min_w(0).truncate().child(buildRowLine(r, plan)))
              .when(Boolean(addedLine(r)), (el) => el.child(div().flex_none().text_color(t.accent).child(`${buildRowLine(r, plan) ? " · " : ""}${addedLine(r)}`)))))))];
    // Picked cards: the parent's other ones left to build aren't in this build, and its own button builds them all.
    const hint = mode === "picked" && plan?.notIn?.length
      ? div().flex_none().pt(8).text_size(11.5).text_color(t.dim).child(`Not in this build: ${andList(plan.notIn)}. ${plan.fullLabel} on ${task.id} builds them all.`) : null;
    const leftOut = plan && plan.out.length ? box().children(rowsOf(outRows, (r, i) => {
      const changed = this.bdChanged.get(r.key)?.word;
      return v_flex().id(`bd-out-${i}`).flex_none().px(12).py(7).gap(1).when(Boolean(changed), (el) => el.bg(t.raised))
        .child(div().min_w(0).truncate().text_size(13).text_color(t.foreground).child(`${rowTitle(r)}${r.card && !cards && !plan?.rows ? ` · ${r.card}` : ""}`))
        .child(div().min_w(0).text_size(11.5).text_color(changed ? t.working : t.muted).child(changed ?? r.reason));
    })) : null;
    const outs = plan?.out.length ?? 0;
    const buildsRight = this.bdOpen && outs
      ? h_flex().flex_none().gap(4).items_center().child(dim(`${outs} left out ·`)).child(link("bd-out-toggle", this.bdShowOut ? "Hide them" : "Show them", () => { this.bdShowOut = !this.bdShowOut; }))
      : plan && orderNote(plan) ? dim(orderNote(plan)) : null;
    // How it's built: only where the style changes the message (a spec's slices, two or more, in one repo), whether
    // the spec was read or the slices come from the cards. A press is this build's only (workspace.jsonc isn't changed) and rewrites the message unless it
    // was edited; then an amber line says what it still says.
    const styleWords = STYLE_WORDS;
    const styled = Boolean(plan && styleApplies(plan));
    const styleStale = styled && this.bdEdited() && this.bdTextStyle && this.bdTextStyle !== this.bdStyle;
    const how = styled ? v_flex().flex_none()
      .child(section("How it's built", dim(`this build only · Specs' gear sets ${whose(def.name)} default`)))
      .child(h_flex().flex_none().gap(6).flex_wrap()
        .child(chip("bd-style-slices", ["One slice at a time"], this.bdStyle === "slices", () => this.bdSetStyle("slices")))
        .child(chip("bd-style-together", ["Together on one branch"], this.bdStyle === "together", () => this.bdSetStyle("together"))))
      .when(Boolean(styleStale), (el) => el.child(div().pt(8).text_size(11.5).line_height("17px").text_color(t.working)
        .child(`You edited the message, so it still says ${styleWords[this.bdTextStyle]}. Write it again to follow this.`))) : null;
    const lists = v_flex().flex_none()
      .child(section(plan?.build.length && !cards ? "Builds, in this order" : "Builds", buildsRight))
      .children(builds)
      .when(Boolean(hint), (el) => el.child(hint))
      .when(Boolean(leftOut) && (!this.bdOpen || this.bdShowOut), (el) => el.child(section("Left out", dim(String(outs)))).child(leftOut));

    // The first message: one sentence until Show and edit, then the whole of it, editable.
    const showEdit = link("bd-show", "Show and edit", () => { this.bdOpen = true; this.bdText.focus(); }).text_size(12.5);
    const folded = v_flex().flex_none()
      .child(section("First message"))
      .child(box().px(12).py(10).text_size(12.5).text_color(t.muted)
        .child(plan ? this.prose(t, buildSays(plan, { who: pick ? pick.label ?? pick.name : null, finish, specsOn: st.read === "spec", workspace: def.name, style: this.bdStyle }), t.muted, showEdit) : div().child("")));
    const edited = this.bdEdited();
    const messageHead = section(pick?.kind === "preset" ? "First message: after the preset's instructions" : "First message",
      edited ? h_flex().flex_none().gap(4).items_center().child(dim("Edited ·")).child(link("bd-rewrite", "Write it again", () => { this.bdWrite(true); }))
        : dim("Rewritten from the list until you edit it"));
    const opened = Textarea.new(this.bdText).size_full().p(10).rounded(8).border_1().border_color(t.accent).bg(t.background).text_size(12.5).text_color(t.foreground);

    const notice = this.bdNotice ? v_flex().flex_none().mt(12).px(12).py(9).rounded(8).border_1().border_color(t.working).bg(t.raised)
      .text_size(12.5).child(this.prose(t, this.bdNotice, t.muted)) : null;
    const note = !pick ? "Pick who builds to start."
      : !plan ? (this.bdReadError ? "The cards couldn't be read." : "Reading the cards…")
      : st.never ? st.never
      : st.parentAgent ? `${task.id}'s builder is running: Go to on its card shows it.`
      : loose && !name ? "Name the group to start."
      : plan.checks && !plan.count && plan.all ? "Pick at least one slice to build: check it in the list."
      : !plan.count ? "Nothing is left to build."
      : plan.count < least ? "Building together needs two cards."
      : blank ? "Write the first message to start."
      : loose ? `${mac ? "⌘" : "Ctrl+"}Enter starts it. Makes ${pid} in ${label(b.start)} with these ${n} under it.`
      : `${mac ? "⌘" : "Ctrl+"}Enter starts it. ${task.id} moves to ${label(b.start)} with its agent.`;
    const button = (id, text, primary, on, action) => h_flex().id(id).h(32).px(14).min_w(primary ? 86 : 0).justify_center().items_center().rounded(8).border_1()
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .text_size(12.5).font_medium().when(!on, (el) => el.opacity(0.45)).when(on, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)))
      .on_click((_e, cx) => { if (on) action(cx); }).child(text);
    // Esc with the Run on chips open closes those, as a press outside them does.
    const onClose = (_e, cx) => { cx.stop_propagation(); if (runOn.open) { runOn.close(cx); return; } if (!busy) this.guardedClose(typed(), cx, "esc"); };

    return v_flex().id("build-dialog").track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_action("overlay.close", onClose).on_action("tab.close", onClose).on_action("pane.close", onClose)
      .on_mouse_down("left", (_e, cx) => this.unask(cx))
      .on_key_down((e, cx) => {
        // (Esc never arrives here: Herdr sends it as overlay.close, claimed above.)
        if (e.key === "enter" && (e.modifiers?.platform || e.modifiers?.control) && !e.is_held) this.bdStart(cx);
        else return;
        cx.stop_propagation();
      })
      .child(title)
      .when(Boolean(nameBox), (el) => el.child(nameBox))
      // Who and the list scroll; folded, the message's sentence stays under them, always in view. Open, the
      // message is a box of its own height at the end of the scroll area (the list scrolls away above it).
      .child(v_flex().id("bd-body").flex_1().min_h(0).overflow_y_scrollbar().child(who).child(lists).when(Boolean(how), (el) => el.child(how))
        .when(this.bdOpen, (el) => el.child(messageHead).child(div().flex_none().h(340).child(opened))))
      .when(!this.bdOpen, (el) => el.child(folded))
      .when(Boolean(notice), (el) => el.child(notice))
      .when(Boolean(this.bdError || this.escAsked), (el) => el.child(div().flex_none().pt(8).text_size(11.5).text_color(this.escAsked ? t.working : t.blocked).child(this.escAsked ? ASK_AGAIN[this.escAsked] : this.bdError)))
      .child(h_flex().flex_none().pt(12).gap(8).items_center()
        // It wraps rather than cut what Start makes ("Makes ACM-40 in Doing with these 3 under it.").
        .child(div().id("bd-note").flex_1().min_w(0).text_size(11).line_height(1.35).text_color(t.dim).child(note))
        .child(button("bd-cancel", "Cancel", false, !busy, () => close()))
        .child(button("bd-go", busy ? "Starting…" : "Start", true, canStart, (cx) => this.bdStart(cx))));
  }
}
