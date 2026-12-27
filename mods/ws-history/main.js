// History: the conversations your agents saved on this computer, newest first, and
// a way back into each. Every agent keeps its own conversations (Claude Code, Codex,
// Pi, Grok, OpenCode); this lists them together, for the workspace shown or for
// everywhere, and Resume continues one in a new tab in the folder it ran in.
//
// It's the workspace's own screen: the layout holds one copy (props { screen: true })
// that follows the workspace shown in the switcher, and the sidebar's History row, the
// + menu's "Resume a conversation…" and the command `ws-switcher.history` show it in
// place of the tabs, from any space. With no workspace chosen (All spaces) it opens
// as a dialog (props { dialog: true }) over everything; in a tab or pane of its own
// (props { workspace }) it keeps to that workspace. A pane beside the terminals (props
// { beside: true, workspace }) has no title row (Herdr's pane header names it), its
// controls in one slim row; with workspace null it lists every conversation.
//
// What it reads: scan.js (Node) reads each agent's own store and prints the list;
// nothing is copied or changed there. What it runs: that script, and on Resume the
// agent's own command with its resume words (histfacts.js: PROVIDERS), started as
// the + menu starts it (Herdr's programs table, so Claude and Codex go through the
// launcher and get the workspace's instructions again). A Claude conversation the
// launcher noted is resumed with the command it was started with, so a preset's
// conversation comes back with the preset's model, permissions and instructions.
//
// A conversation that's open in a terminal now says so and offers Go to instead:
// resuming it would put two agents on one conversation.
//
// Conversations | Automations in the header: the second lists the workspace's automation
// runs (shared "workspaces.automation.runs", published by the switcher's runner), newest
// first, under day headings that count what needs a look ("Yesterday · 1 failed"). Each
// run's grey line is the start of what its agent said last (its report; scan.js reads it
// for Claude, Pi and Antigravity), its state is a word (running, needs you, done, failed,
// nothing to do: the outcome line the runner asks every agent to end with, histfacts.js:
// runState), and its one action is Go to while its tab is open, Resume once it's closed
// (its conversation as the runner noted it, histfacts.js: runSessions). A click opens a
// run: the whole report (scan.js --said), when it ran and for how long, and a way into
// the automation. Quiet runs (a check with nothing new, a skip) are hidden unless asked for;
// a check that failed or isn't allowed, a miss, and an agent's run that ended without its
// outcome line ("no outcome") show and are counted.
//
// A Claude, Pi or Antigravity conversation that was compacted shows the compacted icon
// and how often on its row; opened, it lists when (newest first), how, and how big the
// context was before and after, and what's in the context at the end. Neither shows while
// Agent numbers is off in Settings > Features (shared "workspaces.settings"), and an
// opened run has no way into the automation while Automations is off.
//
// What it cost (numfacts.js, from scan.js' `totals` and a tree's `tree`): a counted row shows
// its cost before its time (`~` for an estimate); a row with helpers or sub-agents shows its
// tree's total instead, with the stacked icon. Opened, a table of its numbers (tokens in,
// cache write, cache read, out, calls, cost, working time): the whole tree on top, then each
// conversation's share; Copy numbers puts the same table on the clipboard as Markdown. Grok
// and OpenCode keep no token counts: nothing on their line, `—` opened. None of it shows
// while Agent numbers is off.
//
// Compare (with Agent numbers on): a row's menu has "Compare with…", which puts a bar over the
// list naming that run (Cancel or Esc ends it); a click on a second row opens Compare in place
// of the list: the two runs side by side (a tree counted whole), each number with the second
// run's difference from the first as a signed %, and Copy Markdown. A row that counts nothing
// (Grok, OpenCode) or the picked run again opens nothing: the bar says why, in amber. "‹ History"
// or Esc goes back to the list where it was. Cmd-click still only ticks rows for Wipe.
//
// Who started whom (treefacts.js): a conversation another agent started (an hc helper)
// or an agent's own sub-agent isn't listed on its own: under its parent's row a quiet line
// ("› 8 helpers  fix-login, review") unfolds them, indented, and so on down. A
// search shows a match under its parent. One whose parent isn't listed stays on its own
// with a "started by …" line. Trees are sorted by their newest activity. Fold state is
// kept in memory only.
//
// A right-click on a row opens its menu (treefacts.js historyMenu()): Resume or Go to,
// Copy conversation id, Wipe conversation…. Wipe moves a Claude or Pi conversation to the Trash, as
// the Agents list's Wipe does (menufacts.js, a copy of ws-agents' own: wipeTargets()),
// in a dialog of this mod's (wipeDialog()): it closes the terminal it's known to be open
// in first, refuses while another agent might be writing it (treefacts.js wipeCheck()),
// and offers "Wipe all" for a conversation with helpers. An Antigravity conversation goes
// to the Agents list's own Wipe dialog (agywipe.js), only while that experiment is on.
//
// Close (viewclose.js): the tab bar's × on History shown full size asks this copy (on its 400ms timer) to close: back
// to the terminals, and the search, the open row, the ticks, Compare, the agent picked and how far back it looks go,
// as when another workspace is shown. Conversations or Automations stays.

import { View, div, svg, image } from "gpui-kit";
import { closeAskFor, takeClose, leaveView } from "./viewclose.js";
import { h_flex, v_flex, InputState, Input, ScrollHandle, TextView } from "gpui-base";
import { spaces, panes, terminals, run, theme, shared, setShared, props, openOverlay, closeOverlay, home, appHome, notify, checking, knownAgents, readTextFile, window } from "herdr";
import { exec } from "./posix.js";
import { node } from "./runnode.js";
import { PROVIDERS, inWorkspace, whereOf, liveOf, openAt, keyOf, titleOf, matches, searchText, queryWords, matchesText, dayLabel, ago, span, modelLabel, resumeArgv, presetOf, tokens, compactionText, compactionsTip, runState, runTip, investigable, behindChip, autoChip, autoKeys, runPrint, quietChip, onlyQuietLine, copyWords, pasteLine, agentLine, saidStart, runMatches, runSessions, clock, ranText, READS, inside, pathsIn, reportPath, linkedLine, revealCommand, fileManager } from "./histfacts.js";
import { forest, treeRows, foldClick, askedRow, chipText, kidNames, indent, historyMenu, wipeCheck, openWords, agyHold, wipeLooksAgain, tooSoon, manyStatus, wipeManyHeight, drawnSigs, sigsDiffer, holdState, liveUnder, helpersOf } from "./treefacts.js";
import { menuHeight, wipeTargets, agyDir } from "./menufacts.js";
import { HIST_PAGE, HIST_CEILING, convWindow, runsWindow, pageMore, pageNewer, pageAt, pageAtKid } from "./histlistfacts.js";
import { numbersOf, rowCostOf, tableRows, tableNote, offNote, numbersMarkdown, COLUMNS, usd, runOf, compareRows, compareNote, compareMarkdown, compareWhyNot, pickedRowOf } from "./numfacts.js";
// The system's trash by its name: the Recycle Bin on Windows, the Trash elsewhere.
const trashName = () => (window()?.platform === "windows" ? "Recycle Bin" : "Trash");

const PALETTE = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };
const KNOWN = "new-menu.agents"; // the agents ws-new-menu last found installed: their icons and run commands
// Shared "workspaces.history.resumed": conversation -> the terminal History resumed it in,
// so it shows as open there (and isn't resumed twice) whichever agent it is.
const RESUMED = "workspaces.history.resumed";
// Rows drawn at first and what "Show more" / "Show newer" move by (PAGE), and the cap per render so paging deep into
// history stays within Herdr's 50 ms budget (MAX_DRAWN): histlistfacts.js, which scripts/check-long-lists.mjs counts.
const PAGE = HIST_PAGE;
const MAX_DRAWN = HIST_CEILING;
const REPORT_LINES = 60; // lines of a run's report shown when it's opened
// A report's links: the address a path it names gets as a Markdown link (LINK and its place
// among that drawing's links), and how many of one report's paths are asked of the disk.
const LINK = "ws-history://path/";
const LINK_PATHS = 80;
// A short word for a text, for the id of the TextView that draws it (it keeps drawing what it first parsed).
const wordOf = (text) => { let h = 5381; for (let i = 0; i < text.length; i++) h = (h * 33 + text.charCodeAt(i)) >>> 0; return h.toString(36); };
// What a day's heading counts among its runs, and in which color (null: the heading's own).
// A run that needs a look is counted in the blocked color (needs you, no outcome, failures,
// a check that failed or isn't allowed, a miss, a sign-in needed), the same rule as Automations and the bell.
const LOOK = [["needs you", "blocked"], ["no outcome", "blocked"], ["failed", "blocked"], ["failed to start", "blocked"], ["timed out", "blocked"], ["stuck", "blocked"],
  ["check failed", "blocked"], ["check not allowed", "blocked"], ["missed", "blocked"], ["needs sign-in", "blocked"], ["running", "working"], ["queued", null]];
// What an open conversation's agent is doing, in words, by Herdr's status (the open tag's tooltip).
const DOING = { working: "it's working", blocked: "it's waiting on you", done: "it has finished" };
const LOG_LINES = 25; // lines of a script run's log shown when it's opened
// A state word as the day's heading counts it: "failed · exit 1" is a failure, "check failed ×3" one run.
const lookWord = (word) => (/^failed · exit/.test(word) ? "failed" : word.replace(/ ×\d+$/, ""));
const SPANS = [90, 365, 3650]; // days back: the first read, then each "Look further back"
const STALE = 20e3; // ms after which the screen, shown again, reads again
// A pane beside the terminals narrower than this keeps search in its slim row and folds the
// other filters (scope, agents, folder gone, Refresh) into one strip that scrolls sideways.
const PANE_NARROW = 560;
const FRESH = 45e3; // ms between reads while it stays shown
// Shared "workspaces.history.act": { from, key, action, at }: the right-click menu (a popup
// of its own, whose tasks end when it closes) asks the History it was opened from to
// resume or go to a conversation, or to read again after an Antigravity wipe.
const ACT = "workspaces.history.act";
// Shared "workspaces.history.wiped": { keys, at }: what History's Wipe took, so every
// History reads again, and a helper left behind says it was started by a wiped conversation.
const WIPED = "workspaces.history.wiped";
// Shared "workspaces.history.open": { ws, runId, at, taken? }: the tab bar's bell asks History (the
// switcher shows it first) to show that automation run, open; or { ws, conversation: { app, id },
// at, taken? } (the switcher's history-at/ command, from a "Put back" toast or bell row): that
// conversation, open and scrolled to; or { ws, conversations: ["claude/<id>", …], name, at, taken? }
// (an always-on agent's page, for the agents it started): those alone, each with what's under it,
// whatever workspace they ran in, under a chip with that name whose × brings the list back. The
// screen (or a dialog) of that workspace takes it once (taken), within 15s.
const HIST_OPEN = "workspaces.history.open";

// Moves each path given after $1 that's there to the Trash, or into $1 where there's
// no Trash command. The same as ws-agents/main.js' TRASH: change both together.
const TRASH = `
dest=$1; shift
for p in "$@"; do
  [ -e "$p" ] || continue
  if command -v trash >/dev/null 2>&1 && trash "$p"; then echo Trash; continue; fi
  if command -v gio >/dev/null 2>&1 && gio trash "$p"; then echo Trash; continue; fi
  mkdir -p "$dest" && mv "$p" "$dest/$(basename "$p")-$(date +%s)" && echo "$dest" || exit 1
done`;
// Puts $1 on the clipboard (as ws-agents/main.js' COPY).
const COPY = `
if command -v pbcopy >/dev/null 2>&1; then printf %s "$1" | pbcopy
elif command -v wl-copy >/dev/null 2>&1; then printf %s "$1" | wl-copy >/dev/null 2>&1
elif command -v xclip >/dev/null 2>&1; then printf %s "$1" | xclip -selection clipboard >/dev/null 2>&1
elif command -v powershell >/dev/null 2>&1; then HERDR_CLIP=$1 powershell -NoProfile -NonInteractive -Command 'for ($i = 0; $i -lt 5; $i++) { try { Set-Clipboard -Value $env:HERDR_CLIP -ErrorAction Stop; exit 0 } catch { Start-Sleep -Milliseconds 150 } }; exit 1'
else echo "no clipboard command (pbcopy, wl-copy, xclip, PowerShell)" >&2; exit 1; fi`;
// When each given transcript was last written (seconds, a tab, the path), after
// "now<tab><seconds>" on the same clock (GNU stat, else BSD's): the newest of it and, for
// Claude, its <id>/subagents/*.jsonl (a sub-agent at work writes only there). A file that
// isn't there prints nothing.
const WRITTEN = `printf "now\\t%s\\n" "$(date +%s)"
at() { stat -c %Y "$1" 2>/dev/null || stat -f %m "$1" 2>/dev/null; }
for f; do
  [ -e "$f" ] || continue
  m=$(at "$f") || continue
  for g in "\${f%.jsonl}"/subagents/*.jsonl; do
    [ -e "$g" ] || continue
    n=$(at "$g") && [ "$n" -gt "$m" ] && m=$n
  done
  printf "%s\\t%s\\n" "$m" "$f"
done
exit 0`;
// What holds an Antigravity conversation, for its Wipe (agyHold()): every process (pid, parent,
// group, name; then pid and arguments), the pids lsof finds on its presence lock ($1; "lsof" first
// when lsof is there), and for each Antigravity terminal ($2.. as address, pid, note in threes) when
// its launcher's note was written (seconds) and when that process started (ps lstart).
const AGY_HOLD = `lock=$1; shift
echo "#procs"; LC_ALL=C ps -A -o pid=,ppid=,pgid=,comm= 2>/dev/null
echo "#args"; LC_ALL=C ps -A -o pid=,args= 2>/dev/null
echo "#holders"
if command -v lsof >/dev/null 2>&1; then echo lsof; [ -e "$lock" ] && lsof -t -- "$lock" 2>/dev/null; fi
echo "#terms"
at() { stat -c %Y "$1" 2>/dev/null || stat -f %m "$1" 2>/dev/null; }
while [ $# -ge 3 ]; do
  printf '%s\t%s\t%s\n' "$1" "$(at "$3")" "$([ -n "$2" ] && LC_ALL=C ps -o lstart= -p "$2" 2>/dev/null)"
  shift 3
done
exit 0`;
// Claude's own record of each running process, ~/.claude/sessions/<pid>.json ($1 the
// folder): the pid, its start time as ps says it (UTC, as Claude writes procStart) and the
// file, a line each, for the processes still alive.
const RUNNING = `for f in "$1"/*.json; do
  [ -f "$f" ] || continue
  p=\${f##*/}; p=\${p%.json}
  case "$p" in '' | *[!0-9]*) continue ;; esac
  s=$(LC_ALL=C TZ=UTC ps -o lstart= -p "$p" 2>/dev/null) && [ -n "$s" ] || continue
  printf "%s\\t%s\\t" "$p" "$s"
  tr -d '\\n\\t' < "$f"
  echo
done
exit 0`;
// Each given folder's real path, a line each (itself when it isn't there).
const REAL = 'for d; do (cd "$d" 2>/dev/null && pwd -P) || printf "%s\\n" "$d"; done';
// Agents History's own Wipe takes (menufacts.js wipeTargets()); Antigravity's is the Agents list's.
const WIPES = new Set(["claude", "pi"]);
const AGY_WIPE = "antigravity-wipe"; // its experiment's key in ~/.herdr/settings.jsonc

const defs = () => shared("workspaces.defs") ?? [];
const defOf = (id) => defs().find((d) => d.id === id) ?? null;
const trees = () => `${home()}/.herdr/worktrees`;
const tilde = (p) => (p === home() ? "~" : p.startsWith(home() + "/") ? "~" + p.slice(home().length) : p);
const base = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
const message = (e) => String(e?.message ?? e);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
// What the switcher takes as a workspace or automation name in a command (automations.js: openAt).
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
// A pointer position as a key ("x,y"), or undefined when there is none.
const pointKey = (p) => (p && Number.isFinite(p.x) && Number.isFinite(p.y) ? `${p.x},${p.y}` : undefined);
// Whether the switcher (its sidebar copy) is there to take a command: it says so in shared
// "workspaces.switcher.alive" every 5 s; missing or older than 15 s, it's away (the sidebar is hidden).
const switcherHere = () => Date.now() - (shared("workspaces.switcher.alive")?.at ?? 0) < 15000;
// Whether an add-on is on in Settings > Features (nothing known yet counts as on).
const featureOn = (key) => shared("workspaces.settings")?.features?.[key] !== false;

// The folders a workspace's conversations ran in: its root and folders (and where
// symlinks lead), and the Herdr worktrees of its repos.
function placesOf(def) {
  const real = def.real ?? {};
  const own = [def.root, ...(def.folders ?? [])].filter(Boolean);
  const repos = [...new Set([...(def.children ?? []), ...(def.folders ?? []).map(base)])].filter(Boolean);
  return [...new Set([...own, ...own.map((p) => real[p]).filter(Boolean), ...repos.map((r) => `${trees()}/${r}`)])];
}

// Where a space is now: its first terminal's live folder, else where it was made.
function placeOf(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder || "";
}

// Which of the listed agents a terminal runs, by Herdr's name for its program or by
// what the agent itself reports ("claude-code"). Null for a shell or anything else.
function agentOf(key, app) {
  if (key === "agy" || app === "agy") return "antigravity"; // Antigravity reports itself as agy
  for (const p of Object.values(PROVIDERS)) {
    if (key === p.program || app === p.program || String(app ?? "").split("-")[0] === p.program) return p.program;
  }
  return null;
}

// The live terminals on this computer that run one of the listed agents.
function liveTerms(allPanes = panes(), allTerms = terminals()) {
  const out = new Map();
  for (const p of allPanes) {
    if (!p.terminal || p.terminal.includes("/")) continue;
    const program = agentOf(p.program?.key, p.app);
    if (program) out.set(p.terminal, { address: p.terminal, program, cwd: p.cwd, status: p.status ?? null, pane: p.pane });
  }
  // A helper agent has no pane of its own.
  for (const x of allTerms) {
    const address = String(x.address ?? "");
    if (!address || address.includes("/") || out.has(address) || (x.state && x.state !== "live")) continue;
    const program = agentOf(x.program?.key, x.app ?? x.agent);
    if (program) out.set(address, { address, program, cwd: x.cwd, status: x.status ?? null, pane: null });
  }
  return [...out.values()];
}

function mark(def, t, size, all = defs()) {
  const c = def.color ?? PALETTE[Math.max(0, all.findIndex((d) => d.id === def.id)) % PALETTE.length];
  const fill = c.startsWith("#") ? c : (MARK[c] ?? t[c] ?? t.accent);
  return h_flex().size(size).flex_none().rounded(5).bg(fill).items_center().justify_center()
    .text_size(Math.round(size * 0.55)).font_bold().text_color("#ffffff").child([...def.name][0]?.toUpperCase() ?? "?");
}

// The Wipe dialog's words about the helpers under a conversation (its own, then all under it).
function helperWords(f, wipeable) {
  const direct = f.direct ?? f.helpers;
  // Each with its title, so a helper that isn't what it seems shows before Wipe all.
  const cut = (t) => (t.length > 34 ? `${t.slice(0, 33).trimEnd()}…` : t);
  const names = direct.slice(0, 6).map((x) => (x.name ? `${x.name} “${cut(x.title)}”` : `“${cut(x.title)}”`)).join(", ") + (direct.length > 6 ? ", …" : "");
  const all = f.helpers.length > direct.length ? `, ${f.helpers.length} conversations under it in all` : "";
  const stay = f.helpers.length - wipeable;
  return `It started ${plural(direct.length, "helper")} (${names})${all}. Wipe leaves them in History, on their own; Wipe all ${wipeable + 1} takes ${wipeable === 1 ? "that one" : "them"} too${stay ? ` (${stay} of another agent stay${stay === 1 ? "s" : ""})` : ""}.`;
}
// The Wipe dialog's height for what it may say: its text, the helpers line, and room for a
// reason it can't (and one for Wipe all). The text scrolls past that, the buttons stay.
function wipeHeight(f) {
  const lines = (text, per) => Math.max(1, Math.ceil(text.length / per));
  let h = 36 + 24 + 12 + 3 * 20 + 8 + 3 * 17 + 14 + 32;
  if (f.helpers.length) h += 8 + lines(helperWords(f, f.helpers.filter((x) => WIPES.has(x.provider)).length), 62) * 18 + 8 + 3 * 17 + 8 + 2 * 17;
  return Math.min(560, h);
}

export default class History extends View {
  init(_props, cx) {
    if (props()?.histMenu || props()?.wipe || props()?.wipeMany) return this.initOverlay(props(), cx);
    this.handle = cx.focus_handle();
    this.dialog = Boolean(props()?.dialog);
    // The layout's screen follows the shown workspace; a tab or a dialog keeps what it was opened with.
    this.follow = Boolean(props()?.screen);
    // A pane beside the terminals: Herdr's pane header names it, so no title row of its own.
    this.beside = !this.follow && !this.dialog && Boolean(props()?.beside);
    // A pane opened with no workspace (All spaces) lists every conversation.
    this.workspace = this.beside ? props()?.workspace ?? null : (this.follow ? null : props()?.workspace) ?? shared("workspaces.active") ?? null;
    this.scope = this.workspace ? "ws" : "all";
    this.provider = null; // one agent's conversations, or null for every agent's
    this.gone = false; // also show the ones whose folder is gone
    this.showAuto = false; // also show the conversations automations' runs started
    this.only = null; // { name, keys, scope }: a list something asked for (onlyAsked()), and the scope it took the place of
    this.span = 0; // index into SPANS
    this.skip = 0; // first root (Conversations) or run (Automations) in the current window
    this.max = PAGE;
    this.foldRev = 0; // incremented when unfolded/folded sets change, for view() cache
    this.open = null; // the row whose details show (a run's: "run:<id>")
    this.reports = new Map(); // runs' whole reports, by conversation file: { at, said, outcome } or "reading"
    this.shellLogs = new Map(); // script runs' logs, by run id: { text } or { error } or "reading"
    this.starting = null; // the row being resumed, until Herdr says which terminal it made
    this.rows = [];
    this.notes = [];
    this.error = null;
    this.loaded = false;
    this.reading = false;
    this.readAt = 0;
    this.turn = 0;
    this.showing = !this.follow;
    this.agents = shared(KNOWN)?.[""] ?? [];
    this.me = Math.random().toString(36).slice(2); // which History a menu was opened from
    this.unfolded = new Set(); // rows whose children show (keys; a run's by its conversation's)
    this.folded = new Set(); // rows a filter opened that were folded by hand (treefacts.js foldClick())
    this.ticked = new Map(); // rows ticked with Cmd-click (Ctrl elsewhere) for one Wipe, by key
    this.core = "default";
    this.actAt = shared(ACT)?.at ?? 0;
    this.wipedAt = shared(WIPED)?.at ?? 0;
    this.rescans = []; // times to read again (after handing a wipe to the Agents list)
    this.query = InputState.new({ value: "", placeholder: "Search conversations" });
    // With text in the search box, one match is highlighted (the first; ↑ ↓ move it) and
    // Enter takes it (`hi`: its place among the matches, picks()). `scrollHi`: bring it into view.
    this.hi = 0;
    this.scrollHi = false;
    this.listScroll = ScrollHandle.new();
    this.query.on("change", (_e, cx) => { this.resetPage(); this.hi = 0; this.listScroll.scroll_to_item(0); cx.notify(); });
    this.query.on("submit", (_e, cx) => { const x = this.picked(); if (x) this.act(x.s, x.at, cx); });
    this.mode = "conversations"; // or "automations": the runs
    this.hideQuiet = true; // runs a check kept from starting, misses and skips
    this.runQuery = InputState.new({ value: "", placeholder: "Search runs" });
    this.runQuery.on("change", (_e, cx) => { this.resetPage(); this.hi = 0; this.listScroll.scroll_to_item(0); cx.notify(); });
    this.runQuery.on("submit", (_e, cx) => { const x = this.picked(); if (x) this.runAct(x.r, x.st, cx); });
    this.away = null; // the run whose "Open the automation" found the switcher away
    // Which of the paths an opened run's report names are there, by run id (linkRun()):
    // { sig, found: path as written -> { path, isDir }, folder: whether its folder is there }.
    this.links = new Map();
    this.awayOpen = null; // { id, at: "report" | "folder" }: the press on a path that found the switcher away
    this.linkMods = null; // the keys held at the last press on a report's line (a link's own click doesn't say)
    // Compare: the run picked with "Compare with…" (its key) while the second is being picked; why the
    // last click picked nothing ({ text, key }, the bar says it in amber), the row whose edge turns amber
    // for a moment (`flash`), and the two runs Compare shows ({ a, b }: keys).
    this.picking = null;
    this.why = null;
    this.flash = null;
    this.comparing = null;
    this.cmpHandle = cx.focus_handle(); // Compare holds the keyboard, for its Esc
    if (checking()) return;
    // A tab or dialog takes the keyboard for its search; a pane beside the terminals only when
    // it's the focused pane (just opened), not when its tab comes back after a start.
    if (!this.follow) { this.load(cx); if (!props()?.beside || panes().find((p) => p.focused)?.mod === "ws-history") this.query.focus(); }
    // Looked at on a timer, not in render: a task started while rendering never gets to run.
    cx.timer.every(this.follow ? 400 : 500, (cx) => {
      const scr = this.follow ? shared("workspaces.screen") ?? null : null;
      const showing = !this.follow || scr?.screen === "history";
      const back = showing && !this.showing;
      this.showing = showing;
      // What this History's right-click menu asked for.
      const asked = shared(ACT);
      if (asked?.at && asked.at !== this.actAt) {
        this.actAt = asked.at;
        if (asked.from === this.me && Date.now() - asked.at < 10000) this.menuAct(asked, cx);
      }
      // A wipe: read again now, or when shown.
      const wiped = shared(WIPED);
      if (wiped?.at && wiped.at !== this.wipedAt) { this.wipedAt = wiped.at; this.readAt = 0; }
      if (this.rescans.length && Date.now() >= this.rescans[0]) { this.rescans.shift(); this.readAt = 0; }
      // Ticks belong to the workspace they were made in: they go when the shown workspace changes,
      // seen here even while the screen is hidden (it would miss a switch away and back otherwise).
      const shownWs = this.follow ? shared("workspaces.active") ?? null : this.workspace;
      if (shownWs !== this.tickWs) { if (this.tickWs !== undefined && this.ticked.size) { this.ticked.clear(); cx.notify(); } this.tickWs = shownWs; }
      // Agent numbers turned off: no pick and no Compare.
      if ((this.picking || this.comparing) && !featureOn("numbers")) { this.endCompare(); cx.notify(); }
      if (!showing) return; // the hidden screen reads nothing
      // The tab bar's × (viewclose.js), full size only: what this History showed goes, back to the terminals.
      const closeAsk = this.follow ? closeAskFor("history", this.closeSeen) : null;
      if (closeAsk) {
        this.closeSeen = closeAsk.id; takeClose(closeAsk);
        if (this.query.value()) this.query.set_value("");
        this.open = null; this.resetPage(); this.provider = null; this.ticked.clear(); this.endCompare(); this.hi = 0;
        if (this.only) { this.scope = this.only.scope; this.only = null; this.rows = []; this.loaded = false; this.readAt = 0; }
        if (this.span) { this.span = 0; this.readAt = 0; }
        this.listScroll.scroll_to_item(0);
        leaveView("history");
        cx.notify();
        return;
      }
      const ws = this.follow ? shared("workspaces.active") ?? null : this.workspace;
      if (ws !== this.workspace) {
        // Another workspace is shown: its conversations from here. A read under way is dropped (turn).
        this.workspace = ws;
        this.scope = ws ? "ws" : "all"; this.only = null;
        this.rows = []; this.loaded = false; this.open = null; this.resetPage(); this.span = 0; this.provider = null; this.ticked.clear(); this.endCompare();
        this.load(cx);
        cx.notify();
      } else if (!this.reading && Date.now() - this.readAt > (back ? STALE : FRESH)) this.load(cx);
      // Keep the automation-run pairing fresh on the timer so Conversations renders don't pay
      // shared("workspaces.automation.runs") on every hover or keystroke.
      if (this.mode !== "automations") {
        const was = this.runMemo;
        if (this.runFacts() !== was) cx.notify();
      }
      this.runAsked(cx);
      this.askedConv(cx);
      // In place of the terminals, it takes the keyboard from them: typing searches, and
      // mustn't land in a terminal nobody sees.
      if (back) this.input().focus();
    });
  }

  // A run the bell asked for (HIST_OPEN): the Automations side, that run open, quiet runs shown when
  // it's one of them (anything but a started run: a check that failed, a miss, a skip).
  runAsked(cx) {
    const want = shared(HIST_OPEN) ?? null;
    if (!want?.at || want.taken || !(this.follow || this.dialog) || Date.now() - want.at > 15000) return;
    if ((want.ws ?? null) !== (this.workspace ?? null)) return;
    if (Array.isArray(want.conversations)) {
      setShared(HIST_OPEN, { ws: want.ws ?? null, at: want.at, taken: true });
      return this.onlyAsked(want, cx);
    }
    setShared(HIST_OPEN, { ...want, taken: true });
    this.dropOnly(cx);
    if (want.conversation) return this.convAsked(want.conversation, cx);
    const r = (shared("workspaces.automation.runs") ?? []).find((x) => x.id === want.runId) ?? null;
    if (!r) notify({ title: "That run isn't listed any more", body: "The runner keeps only each automation's latest runs.", level: "info" });
    if (this.mode !== "automations") { this.mode = "automations"; this.resetPage(); }
    if (r && runState(r).quiet) this.hideQuiet = false;
    // Nothing in the way of the run: no search left in the box, and its row on the page.
    if (this.runQuery.value()) this.runQuery.set_value("");
    const at = this.runsView().shown.findIndex((x) => x.r.id === want.runId);
    if (at >= 0) this.pageTo(pageAt(at, this, this.pager()));
    this.open = `run:${want.runId}`;
    this.scrollRun = r && at >= 0 ? r.id : null; // brought into view when it's next drawn (render())
    if (r) this.loadLog(r, cx);
    this.linkOpen(cx);
    this.input().focus();
    cx.notify();
  }

  // A conversation asked for (HIST_OPEN's `conversation`, after a wipe was put back): the
  // Conversations side with nothing filtering it out, then, once a read lists it (one starts now, as
  // what was put back isn't listed yet; for 15 s), that row open and scrolled to (askedConv()).
  convAsked(conv, cx) {
    if (this.mode !== "conversations") { this.mode = "conversations"; this.resetPage(); }
    if (this.query.value()) this.query.set_value("");
    this.provider = null;
    this.wantConv = { conv, until: Date.now() + 15000 };
    this.load(cx);
    this.input().focus();
    cx.notify();
  }
  // A list asked for (HIST_OPEN's `conversations`): the Conversations side with those alone, read for it
  // (scan.js --only), so none is missing for its folder or for how many there are.
  onlyAsked({ conversations, name }, cx) {
    const keys = [...new Set(conversations.filter((k) => /^[a-z]+\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(k)))];
    if (!keys.length) return;
    this.mode = "conversations"; this.wantConv = null;
    if (this.query.value()) this.query.set_value("");
    this.only = { name: String(name ?? "").trim() || plural(keys.length, "conversation"), keys, scope: this.only?.scope ?? this.scope };
    this.fresh("all", cx);
    this.input().focus();
    cx.notify();
  }
  // Every conversation again, in the scope there was.
  dropOnly(cx) {
    if (!this.only) return;
    const { scope } = this.only;
    this.only = null;
    this.fresh(scope, cx);
    cx.notify();
  }
  // Shows the conversation asked for once it's listed: the chips that hide it on, its tree unfolded
  // down to it, its page grown to it, opened (its Resume one press away) and brought into view when
  // the list is next drawn. Past 15 s with no read listing it, a toast says so.
  askedConv(cx) {
    const w = this.wantConv;
    if (!w) return;
    const found = askedRow(this.rows, w.conv);
    if (!found) {
      if (Date.now() > w.until && !this.reading) {
        this.wantConv = null;
        notify({ title: "That conversation isn't listed here", body: "It may be in another workspace's History, or under Everywhere.", level: "info" });
      }
      return;
    }
    this.wantConv = null;
    if (found.s.gone) this.gone = true;
    if (this.runFacts().keys.has(found.root)) this.showAuto = true;
    for (const k of found.up) this.unfolded.add(k);
    this.foldRev++;
    const roots = this.view().shown.filter((x) => x.depth === 0);
    const at = roots.findIndex((x) => keyOf(x.s) === found.root);
    this.asked = found.key; // its row stays drawn where its conversation's tree is cut (convsPage())
    // A helper that page would cut off: its conversation starts the page instead.
    const plain = (p) => convWindow(this.view().shown, p).rows.some((x) => keyOf(x.s) === found.key);
    if (at >= 0) this.pageTo(pageAtKid(at, this, this.pager(), plain));
    this.open = found.key;
    this.scrollConv = found.key; // render() scrolls to it once
    cx.notify();
  }

  // Reads the list again, in a task of its own. Call it from a click, a timer or
  // init, never from render.
  load(cx) {
    cx.spawn(async (cx) => this.read(cx));
  }

  async read(cx) {
    const turn = ++this.turn;
    this.reading = true;
    cx.notify();
    const def = this.scope === "ws" ? defOf(this.workspace) : null;
    const args = [`${appHome()}/mods/ws-history/scan.js`, "--days", String(SPANS[this.span])];
    if (this.only) for (const k of this.only.keys) args.push("--only", k);
    else if (def) for (const dir of placesOf(def)) args.push("--in", dir);
    // How each agent is started can change (programs.json): asked again with every read.
    const [r, known] = await Promise.all([node(args), knownAgents().catch(() => null)]);
    if (known) this.agents = known;
    if (turn !== this.turn) return;
    let data = null;
    if (r.code === 0) { try { data = JSON.parse(r.stdout); } catch { data = null; } }
    if (data?.sessions) {
      this.rows = data.sessions; this.notes = data.notes ?? []; this.error = null; this.core = data.core || "default";
      // Worked out here, where there's time, rather than in the render that follows.
      const f = this.forestNow();
      this.runFacts();
      this.searchIndex();
      this.view();
      this.linkOpen(cx);
      this.limit = Number(data.limit) || 1200; this.left = Number(data.left) || 0;
      this.keys = new Set(f.by.keys());
      if (this.provider && !this.rows.some((s) => s.provider === this.provider)) this.provider = null;
    } else {
      this.error = r.code === 127 ? "History needs Node (20.6 or newer) on your PATH to read the conversations."
        : `Couldn't read the conversations: ${String(r.stderr ?? "").trim().split("\n").pop() || "the reader gave no reason."}`;
    }
    this.loaded = true;
    this.reading = false;
    this.readAt = Date.now();
    this.askedConv(cx);
    cx.notify();
  }

  // Window pagination: starts at PAGE rows, grows up to MAX_DRAWN on "Show more", then slides
  // forward so a single render never draws hundreds of rows and hits Herdr's 50 ms budget.
  resetPage() { this.skip = 0; this.max = PAGE; this.asked = null; }
  // Each step goes by what's drawn (histlistfacts.js), so an unfolded tree never makes it pass a row.
  showMore() { const was = this.skip; this.pageTo(pageMore(this, this.pager())); if (this.skip !== was) this.listScroll.scroll_to_item(0); }
  showNewer() { this.pageTo(pageNewer(this, this.pager())); this.listScroll.scroll_to_item(0); }
  pageTo({ skip, max }) { this.skip = skip; this.max = max; }
  // The shown list's window at a page (skip, max), its rows worked out once.
  pager() {
    if (this.mode === "automations") { 
      const { shown } = this.runsView(), { f } = this.view(), kids = new Map();
      const kidsOf = (x) => { if (!kids.has(x)) kids.set(x, this.runTree(x.s, x.st, f).tree.length); return kids.get(x); };
      return (skip, max) => runsWindow(shown, { skip, max, kidsOf });
    }
    const { shown } = this.view();
    return (skip, max) => this.convsPage(shown, skip, max);
  }
  // The conversations' page: from skip, their unfolded trees within MAX_DRAWN rows, and the row asked for (askedConv()).
  convsPage(shown, skip = this.skip, max = this.max) {
    return convWindow(shown, { skip, max, pin: this.asked ? (x) => keyOf(x.s) === this.asked : null });
  }
  // The runs' page: from skip, each one's unfolded tree within MAX_DRAWN rows.
  runsPage(shown, f, skip = this.skip, max = this.max) {
    return runsWindow(shown, { skip, max, kidsOf: (x) => this.runTree(x.s, x.st, f).tree.length });
  }
  // A run's conversation with what's under it: { s, under, tree } (tree: its unfolded rows).
  runTree(conv, st, f) {
    const s = st.open || st.quiet ? null : conv, under = s ? f.kids.get(keyOf(s)) ?? [] : [];
    return { s, under, tree: under.length && this.unfolded.has(keyOf(s)) ? treeRows({ ...f, roots: [s] }, { unfolded: this.unfolded }).slice(1) : [] };
  }

  // Worked out once per read, not on every render: a render has 50 ms before Herdr cuts it off,
  // and with a few thousand rows and a couple of hundred runs these alone took most of it.
  // The rows are only ever replaced whole (load()), never changed in place.
  // The conversations (sub-agents aside: they run inside their parent's terminal).
  ownRows() {
    if (this.ownMemo?.rows !== this.rows) this.ownMemo = { rows: this.rows, own: this.rows.filter((s) => !s.readonly) };
    return this.ownMemo.own;
  }
  // The rows as trees (treefacts.js: forest()), plus each root's own-conversation list (sub-agents aside)
  // so view() doesn't re-walk every subtree on every render.
  forestNow() {
    if (this.forestMemo?.rows !== this.rows) {
      const f = forest(this.rows);
      const rootOwn = new Map();
      const collect = (s, out) => {
        if (!s.readonly) out.push(s);
        for (const c of f.kids.get(keyOf(s)) ?? []) collect(c, out);
      };
      for (const r of f.roots) {
        const list = [];
        collect(r, list);
        rootOwn.set(r, list);
      }
      this.forestMemo = { rows: this.rows, f, rootOwn };
    }
    return this.forestMemo.f;
  }
  // Which conversations are open in live terminals now, memoized on rows + live terminals + resumed claims.
  liveNow(terms, resumed) {
    const tPrint = terms.map((x) => `${x.address}|${x.program}|${x.cwd}`).join("\n");
    const rPrint = JSON.stringify(resumed);
    if (this.liveMemo?.rows !== this.rows || this.liveMemo.tPrint !== tPrint || this.liveMemo.rPrint !== rPrint) {
      this.liveMemo = { rows: this.rows, tPrint, rPrint, live: liveOf(this.ownRows(), terms, resumed) };
    }
    return this.liveMemo.live;
  }
  // Each run's conversation (`sessions`, histfacts.js: runSessions()) and the conversations runs
  // started (`keys`, autoKeys()), again only when the rows or what those read of the runs change.
  runFacts(runs = shared("workspaces.automation.runs") ?? []) {
    const print = runPrint(runs);
    if (this.runMemo?.rows !== this.rows || this.runMemo.print !== print) {
      const own = this.ownRows();
      this.runMemo = { rows: this.rows, print, sessions: runSessions(runs, own), keys: autoKeys(runs, own) };
    }
    return this.runMemo;
  }
  // Each row's searchable lowercase text (histfacts.js: searchText()), built once per read so
  // typing in Search doesn't re-tokenize launcher notes or re-lowercase every row on every render.
  searchIndex() {
    if (this.searchMemo?.rows !== this.rows) {
      const by = new Map();
      for (const s of this.rows) {
        const extra = [presetOf(s), s.helper?.name, s.helper?.preset, s.sub?.type, s.sub ? "sub-agent" : ""].filter(Boolean).join(" ");
        by.set(s, searchText(s, extra));
      }
      this.searchMemo = { rows: this.rows, by };
    }
    return this.searchMemo.by;
  }

  // What the list shows now: the rows as trees (treefacts.js), under the filters, and what
  // each is open in. `shown`: the rows to draw in order ({ s, depth, kids, open, hit, at,
  // maybe }: at, the terminal known to hold it; maybe, one only guessed, histfacts.js openAt()),
  // `here`: the conversations in the trees shown (sub-agents aside), `searched`: those the
  // search lets through, `hidden`: those whose folder is gone, behind the chip.
  view(ctx = null) {
    const terms = ctx?.terms ?? liveTerms();
    const resumed = ctx?.resumed ?? shared(RESUMED) ?? {};
    // Sub-agents run inside their parent's terminal: never "open" on their own.
    const live = this.liveNow(terms, resumed);
    const q = this.query.value();
    const f = this.forestNow();
    const rootOwn = this.forestMemo.rootOwn;
    // The conversations automations' runs started wait behind their own chip, as those whose folder is gone.
    const auto = ctx?.auto ?? (this.runMemo?.rows === this.rows ? this.runMemo.keys : this.runFacts().keys);
    // Trees folded by hand under one search or chip: another search or chip starts from none.
    const filterNow = `${q.trim().toLowerCase()}\n${this.provider ?? ""}`;
    if (filterNow !== this.filterWas) { this.folded.clear(); this.foldRev++; this.filterWas = filterNow; }
    const status = new Map(terms.map((x) => [x.address, x.status]));
    // A list that was asked for is whole: nothing of it waits behind those chips.
    const showGone = this.gone || Boolean(this.only), showAuto = this.showAuto || Boolean(this.only);
    const vm = this.viewMemo;
    if (vm && vm.rows === this.rows && vm.gone === showGone && vm.showAuto === showAuto
      && vm.provider === this.provider && vm.q === q && vm.foldRev === this.foldRev
      && vm.auto === auto && vm.live === live) {
      return { ...vm.val, status };
    }
    const words = queryWords(q);
    // Base tree filtering (gone / automation chips) doesn't depend on Search, provider chip or fold state.
    let bm = this.baseMemo;
    if (!bm || bm.rows !== this.rows || bm.gone !== showGone || bm.showAuto !== showAuto || bm.auto !== auto || bm.live !== live) {
      // A tree whose root's folder is gone still shows while anything in it is open: walk up from
      // the few live conversations instead of walking down every tree in the forest.
      const liveRoots = new Set();
      if (live.size) {
        for (const k of live.keys()) {
          let cur = f.by.get(k);
          const seen = new Set();
          while (cur?.parent && f.by.has(cur.parent) && !seen.has(cur)) { seen.add(cur); cur = f.by.get(cur.parent); }
          if (cur) liveRoots.add(cur);
        }
      }
      const here = [];
      const rootOkSet = new Set();
      let hidden = 0, autoHidden = 0;
      for (const r of f.roots) {
        const why = behindChip(r, { showGone, showAuto, auto: auto.has(keyOf(r)), live: liveRoots.has(r) });
        const list = rootOwn.get(r);
        if (why === null) {
          rootOkSet.add(r);
          for (let i = 0; i < list.length; i++) here.push(list[i]);
        } else if (why === "gone") hidden += list.length;
        else if (why === "automation") autoHidden += list.length;
      }
      bm = { rows: this.rows, gone: showGone, showAuto, auto, live, here, rootOkSet, hidden, autoHidden };
      this.baseMemo = bm;
    }
    const { here, rootOkSet, hidden, autoHidden } = bm;
    const rootOk = (s) => rootOkSet.has(s);
    let said = null;
    if (words.length) {
      const idx = this.searchIndex();
      const hit = new Map();
      said = (s) => {
        let v = hit.get(s);
        if (v === undefined) { v = matchesText(idx.get(s), words); hit.set(s, v); }
        return v;
      };
    }
    const searched = said ? here.filter(said) : here;
    const pass = said ? (s) => (!this.provider || s.provider === this.provider) && said(s)
      : this.provider ? (s) => s.provider === this.provider : () => true;
    const filtering = Boolean(words.length) || Boolean(this.provider);
    // An agent chip alone opens a tree only where its first row doesn't pass and one under it does.
    const shown = treeRows(f, { pass, root: rootOk, unfolded: this.unfolded, folded: this.folded, filtering, chipOnly: Boolean(this.provider) && !words.length });
    const hasLive = live.size > 0;
    for (let i = 0; i < shown.length; i++) {
      const x = shown[i];
      x.hit = pass(x.s);
      if (hasLive && !x.s.readonly) {
        const o = openAt(live, keyOf(x.s));
        x.at = o.at; x.maybe = o.maybe;
      } else { x.at = null; x.maybe = null; }
    }
    const val = { f, live, here, searched, shown, hidden, autoHidden };
    this.viewMemo = { rows: this.rows, gone: showGone, showAuto, provider: this.provider, q, foldRev: this.foldRev, auto, live, val };
    return { ...val, status };
  }

  // The search box of the list shown.
  input() { return this.mode === "automations" ? this.runQuery : this.query; }

  // What Enter in the search box can take, in the list's order, while it has text: the
  // matching conversations drawn (sub-agents aside), or the runs drawn.
  // `lists`: the render's own runsView() (`rv`) and view().shown (`shown`), so it doesn't work them out twice.
  picks(lists = null) {
    if (!this.input().value().trim()) return [];
    if (this.mode === "automations") return this.runsPage((lists?.rv ?? this.runsView()).shown, lists?.f ?? this.view().f).runs.map((x) => x.run);
    return this.convsPage(lists?.shown ?? this.view().shown).rows.filter((x) => x.hit && !x.s.readonly);
  }
  // The highlighted one (`hi`, kept inside the list).
  picked(lists = null) {
    const list = this.picks(lists);
    return list.length ? list[Math.min(this.hi, list.length - 1)] : null;
  }
  // A key in a search box: Esc clears it (an empty box lets it through), ↑ ↓ move the
  // highlight among the matches. Esc arrives here as a key only on the screen, in a tab or in
  // a pane; as a dialog it comes as overlay.close (render()'s on_action).
  searchKey(e, input, cx) {
    if (e.key === "escape" && input.value()) { input.set_value(""); this.hi = 0; this.resetPage(); }
    else if (e.key === "escape" && this.picking) this.endCompare(); // an empty box: Esc ends the pick
    else if ((e.key === "down" || e.key === "up") && input.value().trim()) {
      const n = this.picks().length;
      if (!n) return;
      this.hi = Math.max(0, Math.min(n - 1, Math.min(this.hi, n - 1) + (e.key === "down" ? 1 : -1)));
      this.scrollHi = true;
    } else return;
    cx.stop_propagation();
    cx.notify();
  }

  // What Enter does to it, for the hint at the box's end: "Go to", "Resume" or nothing.
  // `live`: the render's liveOf(), when it has it.
  pickWord(x, live = null) {
    if (!x) return "";
    if (this.mode !== "automations") return x.at ? "Go to" : x.s.gone ? "" : "Resume";
    if (x.st.open) return "Go to";
    const own = x.s; // as runAct() finds it
    if (!own) return "";
    const { at } = openAt(live ?? liveOf(this.ownRows(), liveTerms(), shared(RESUMED) ?? {}), keyOf(own));
    return at ? "Go to" : own.gone ? "" : "Resume";
  }

  // The Automations view: the runs of the workspace shown (or of every one), each with
  // its state now (`st`, histfacts.js: runState).
  // `s`: its conversation (runSessions), with what its agent said last.
  runsView(ctx = null) {
    const runs = ctx?.runs ?? shared("workspaces.automation.runs") ?? [];
    const all = runs.filter((r) => this.scope === "all" || r.ws === this.workspace);
    const { sessions } = ctx?.rf ?? this.runFacts(runs);
    const tabs = new Set((ctx?.allSpaces ?? spaces()).flatMap((x) => (x.tabs ?? []).map((c) => c.id)));
    const terms = new Map((ctx?.allTerms ?? terminals()).filter((x) => x.state === "live").map((x) => [String(x.address), x]));
    const records = ctx ? ctx.notifOn : featureOn("notifications");
    const rows = all.map((r) => {
      const term = r.terminal ? terms.get(r.terminal) : null;
      // An address can come back for another terminal later: Herdr's tab label tells them apart.
      const mine = Boolean(term) && (!term.labels?.["herdr.tab"] || term.labels["herdr.tab"] === r.tab);
      const s = sessions.get(r.id) ?? null;
      const found = Boolean(s) && !s.stub;
      return { r, s, st: runState(r, { status: mine ? term.status ?? null : null, live: mine, open: Boolean(r.tab && tabs.has(r.tab)), found, said: found ? s.said ?? null : null, outcome: found ? s.outcome ?? null : null, records }) };
    });
    const q = this.runQuery.value();
    let searched = rows;
    if (q.trim()) {
      const defById = ctx?.defById ?? new Map(defs().map((d) => [d.id, d]));
      searched = rows.filter(({ r, s, st }) => runMatches(r, q, `${defById.get(r.ws)?.name ?? ""} ${st.word} ${s?.said ?? ""}`));
    }
    const shown = searched.filter(({ st }) => !this.hideQuiet || !st.quiet);
    return { all, searched, shown, quiet: searched.length - shown.length, sessions };
  }

  // A click on a run opens it, and reads its whole report when the row has only its start.
  toggleRun(r, s, cx) {
    const id = `run:${r.id}`;
    this.open = this.open === id ? null : id;
    this.away = null; this.awayOpen = null;
    if (this.open && s && !s.stub && s.saidMore && s.file && READS.has(s.provider)) this.readReport(s, cx);
    if (this.open) this.loadLog(r, cx);
    if (this.open) this.linkRun(r, s, cx);
    cx.notify();
  }

  // A script run's log file (~/.herdr/runner/logs/<run>.log), read once when it's opened.
  loadLog(r, cx) {
    if (r.kind !== "shell" || !r.logFile || this.shellLogs.has(r.id)) return;
    this.shellLogs.set(r.id, "reading");
    cx.spawn(async (cx) => {
      const text = await readTextFile(r.logFile).catch(() => null);
      this.shellLogs.set(r.id, text === null ? { error: "Its log file is gone." } : { text });
      cx.notify();
    });
  }

  // Run again: the switcher starts the automation now, as Run now does (whatever its check says).
  // One that's gone, or whose script or check waits to be allowed, doesn't start: the toast says so.
  runAgain(r) {
    const list = shared("workspaces.automations")?.[r.ws];
    const a = Array.isArray(list) ? list.find((x) => x?.name === r.name) : undefined;
    if (Array.isArray(list) && !a) {
      notify({ title: `${r.name} isn't there any more`, body: "Its automation was taken out, so it can't run again. Its past runs stay here.", level: "warning" });
      return;
    }
    if (a && a.allowed === false) {
      const what = a.scriptAllowed === false && a.checkAllowed === false ? "Its script and its check haven't" : a.scriptAllowed === false ? "Its script hasn't" : "Its check hasn't";
      notify({ title: `${r.name} didn't start`, body: `${what} been allowed yet. Read it in Automations, then allow it.`, level: "warning" });
      return;
    }
    setShared("workspaces.automation.run", { workspace: r.ws, name: r.name, at: Date.now() });
    notify({ title: `Running ${r.name} again`, body: r.kind === "shell" ? "Its script runs now; its run shows here when it ends." : "It starts in a new tab in the Automations space.", level: "info" });
  }

  // Investigate: the switcher's sidebar copy starts the reviewer preset in the run's workspace, told which
  // automation it is, how it ended and where its log or conversation is (shared "workspaces.launch" with the
  // run and the word shown, which it uses only where its record has no outcome; the switcher writes the
  // message from its own record). The sidebar away: the row says so. A second
  // press on the same run within 3 s asks nothing more (the switcher, too, starts one per run in 5 s).
  investigate(r, cx, word = null) {
    if (!switcherHere()) { this.away = r.id; cx.notify(); return; }
    this.away = null;
    const now = Date.now();
    if (this.investigated?.id === r.id && now - this.investigated.at >= 0 && now - this.investigated.at < 3000) return;
    this.investigated = { id: r.id, at: now };
    setShared("workspaces.launch", { workspace: r.ws, name: "reviewer", run: { id: r.id, ...(word ? { word } : {}) }, at: now });
    if (this.dialog) closeOverlay(props().overlay);
  }

  // Open log in Files: the log file, full size in Files (shared "workspaces.files.open", which the switcher drains).
  openLog(r) {
    if (!r.logFile) return;
    const now = Date.now(), queue = shared("workspaces.files.open");
    const ask = { path: r.logFile, isDir: false, line: null, on: null, space: null, tab: null, placement: "full", id: `${now}-history-${Math.random().toString(36).slice(2, 8)}`, at: now };
    setShared("workspaces.files.open", [...(Array.isArray(queue) ? queue : []).filter((a) => a && typeof a === "object" && now - (a.at ?? 0) < 15000), ask].slice(-64));
    if (this.dialog) closeOverlay(props().overlay);
  }

  // What a run's agent said last, as its opened row shows it: whole once read, else its start.
  saidOf(s) {
    const found = Boolean(s) && !s.stub;
    const whole = found && s.file ? this.reports.get(s.file) : null;
    return whole && whole !== "reading" && whole.said ? whole.said : found ? s.said ?? null : null;
  }

  // The open run's links (linkRun()), from wherever a run opens or its report changes.
  linkOpen(cx) {
    if (!String(this.open ?? "").startsWith("run:")) return;
    const runs = shared("workspaces.automation.runs") ?? [];
    const r = runs.find((x) => `run:${x.id}` === this.open);
    if (r) this.linkRun(r, this.runFacts(runs).sessions.get(r.id) ?? null, cx);
  }

  // Which of the paths a run's report names are there, and whether its folder is: asked of the
  // disk once per report (`sig`), in one command. A path is looked for as written: under home
  // ("~/…"), from the root ("/…"), else under the folder the run ran in (histfacts.js reportPath).
  // What was found before stays up while the next answer is on its way.
  linkRun(r, s, cx) {
    const win = window()?.platform === "windows", unix = (p) => (win && p ? String(p).replace(/\\/g, "/") : p);
    const folder = unix(r.folder || (s && !s.stub ? s.cwd : null) || null), said = this.saidOf(s) ?? "";
    const sig = `${folder ?? ""}\n${said}`, had = this.links.get(r.id);
    if (had?.sig === sig) return;
    const asked = new Map(); // as written -> where it would be
    for (const p of pathsIn(said.split("\n").slice(0, REPORT_LINES).join("\n"))) {
      if (asked.size >= LINK_PATHS) break;
      const whole = asked.has(p.raw) ? null : reportPath(p.raw, folder, unix(home()));
      if (whole) asked.set(p.raw, whole);
    }
    this.links.set(r.id, { sig, found: had?.found ?? new Map(), folder: had?.folder ?? null });
    if (!folder && !asked.size) return;
    cx.spawn(async (cx) => {
      const script = 'for p in "$@"; do if [ -d "$p" ]; then echo d; elif [ -f "$p" ]; then echo f; else echo -; fi; done';
      const res = await exec("sh", ["-c", script, "sh", folder ?? "", ...asked.values()], { timeout: 10000 }).catch(() => null);
      if (this.links.get(r.id)?.sig !== sig) return; // its report changed meanwhile: that one's answer counts
      const kinds = String(res?.stdout ?? "").split("\n").map((k) => k.trim());
      const found = new Map();
      [...asked].forEach(([raw, whole], i) => {
        if (kinds[i + 1] === "d" || kinds[i + 1] === "f") found.set(raw, { path: win ? whole.replace(/\//g, "\\") : whole, isDir: kinds[i + 1] === "d" });
      });
      this.links.set(r.id, { sig, found, folder: folder ? kinds[0] === "d" : null });
      cx.notify();
    });
  }

  // A path pressed in an opened row (a link in a run's report, a Folder line): in Files, full
  // size, as Open log in Files (shared "workspaces.files.open", which the switcher drains). While
  // the sidebar is hidden nobody would open it: the row says so where the press was (`awayOpen`).
  // root: the folder Files shows it in when it's under it. With Cmd held (Ctrl elsewhere) it's shown
  // in the system's file manager instead (histfacts.js revealCommand), which needs no sidebar.
  openPath(id, at, { path, isDir, line = null, root = null }, cx, mods = null) {
    if (mods?.platform || mods?.control) {
      const c = revealCommand(path, Boolean(isDir), window()?.platform);
      this.awayOpen = null;
      exec(c.cmd, c.args, { timeout: 10000 }).catch(() => notify({ title: `Couldn't show it in ${fileManager(window()?.platform)}`, body: tilde(path), level: "info" }));
      cx.notify();
      return;
    }
    if (!switcherHere()) { this.awayOpen = { id, at }; cx.notify(); return; }
    this.awayOpen = null;
    const now = Date.now(), queue = shared("workspaces.files.open");
    const ask = { path, isDir: Boolean(isDir), line: isDir ? null : line, on: null, space: null, tab: null, placement: "full", root: root && inside(path, root) && path !== root ? root : null, id: `${now}-history-${Math.random().toString(36).slice(2, 8)}`, at: now };
    setShared("workspaces.files.open", [...(Array.isArray(queue) ? queue : []).filter((a) => a && typeof a === "object" && now - (a.at ?? 0) < 15000), ask].slice(-64));
    if (this.dialog) closeOverlay(props().overlay);
    else cx.notify();
  }

  // A link pressed in a run's report: `urls` is that drawing's links, in order (runDetails()).
  openLink(r, urls, url, root, cx) {
    const m = /^ws-history:\/\/path\/(\d+)\/?$/.exec(String(url ?? ""));
    const to = m ? urls[Number(m[1])] : null;
    const mods = this.linkMods; this.linkMods = null;
    if (to) this.openPath(r.id, "report", { ...to, root }, cx, mods);
  }

  // A folder that opens in Files on a press: its path in the foreground color, an arrow after it.
  // action(cx, mods): `mods` the keys held (openPath()).
  pathLink(id, text, t, action) {
    return h_flex().id(id).min_w(0).gap(5).items_center().rounded(4).cursor_pointer().text_color(t.foreground)
      .hover((x) => x.text_decoration_1())
      .tooltip(`Open in Files. ${window()?.platform === "macos" ? "Cmd" : "Ctrl"}-click: ${fileManager(window()?.platform)}`).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((e, cx) => { cx.stop_propagation(); action(cx, e?.modifiers ?? null); })
      .child(div().min_w(0).child(text))
      .child(svg("mods/ws-files/external-link.svg").size(11).flex_none().text_color(t.dim));
  }

  readReport(s, cx) {
    const had = this.reports.get(s.file);
    if (had === "reading" || (had && had.at === s.updated && !had.failed)) return;
    this.reports.set(s.file, "reading");
    cx.spawn(async (cx) => {
      const r = await node([`${appHome()}/mods/ws-history/scan.js`, "--said", s.provider, s.file]);
      let data = null;
      if (r.code === 0) { try { data = JSON.parse(r.stdout); } catch { data = null; } }
      this.reports.set(s.file, data ? { at: s.updated, said: data.said ?? null, outcome: data.outcome ?? null } : { at: s.updated, said: null, failed: true });
      this.linkOpen(cx);
      cx.notify();
    });
  }

  // A run's own action: to its tab while it's open, else its conversation (Go to where
  // it's open now, or Resume).
  runAct(r, st, cx) {
    if (st.open) return this.goToRun(r);
    const own = this.ownRows();
    const s = this.runFacts().sessions.get(r.id);
    if (!s) return;
    const { at } = openAt(liveOf(own, liveTerms(), shared(RESUMED) ?? {}), keyOf(s)); // a guess resumes
    if (at) this.goTo(at);
    else if (!s.gone) this.resume(s, cx);
  }

  goToRun(r) {
    this.leave();
    if (panes().some((p) => p.terminal === r.terminal)) return run("pane.focus", { terminal: r.terminal });
    if (r.space) run("space.select", { id: r.space });
    run("tab.select", { id: r.tab });
  }

  // The Automations screen, on that automation: asked of the switcher through shared state
  // ("workspaces.notifications.act", as the bell asks), which its sidebar copy drains. While
  // the sidebar is hidden nothing would take it: the row says so instead (`away`).
  openAutomation(r, cx) {
    if (!switcherHere()) { this.away = r.id; cx.notify(); return; }
    this.away = null;
    if (!PLAIN.test(String(r.name)) || !(r.ws === "*" || PLAIN.test(String(r.ws)))) return run("mod.open", { name: "ws-automations" });
    const now = Date.now(), q = shared("workspaces.notifications.act");
    const ask = { action: "open", target: { kind: "automation", ws: r.ws, name: r.name }, id: `${now}-history-${Math.random().toString(36).slice(2, 7)}`, at: now };
    setShared("workspaces.notifications.act", [...(Array.isArray(q) ? q : []).filter((a) => a && typeof a === "object" && now - (a.at ?? 0) < 15000), ask].slice(-32));
    if (this.dialog) closeOverlay(props().overlay);
  }

  // The agent as Herdr knows it: its icon, its name and how it's started.
  agent(provider) {
    if (this.agentMemo?.list !== this.agents) {
      this.agentMemo = { list: this.agents, by: new Map(this.agents.map((a) => [a.key, a])) };
    }
    const p = PROVIDERS[provider];
    return p ? this.agentMemo.by.get(p.program) ?? null : null;
  }

  icon(provider, t, size = 15) {
    const a = this.agent(provider);
    const path = a?.icon ?? `icons/${PROVIDERS[provider]?.program ?? "agent"}.svg`;
    return (a ? a.tint : provider !== "claude" && provider !== "codex") ? svg(path).size(size).flex_none().text_color(t.muted) : image(path).size(size).flex_none();
  }

  // Where a terminal is, for people: "web › Claude Code (t7)", its space and tab (an unnamed tab
  // by its place, "tab 2"); a helper with no pane of its own, its address.
  termPlace(address) {
    const ps = this.draw?.panes ?? panes();
    const sps = this.draw?.spaces ?? spaces();
    const p = ps.find((x) => x.terminal === address);
    const sp = p ? sps.find((x) => (x.tabs ?? []).some((tb) => tb.id === p.tab)) : null;
    const tab = sp?.tabs.find((tb) => tb.id === p.tab);
    return tab ? `${sp.name} › ${tab.named ? tab.name : `tab ${tab.index}`} (${address})` : address;
  }

  // The workspace a folder belongs to: the screen's own first, then any other.
  owner(cwd) {
    const mine = defOf(this.workspace);
    if (mine && inWorkspace(cwd, mine, trees())) return mine;
    return defs().find((d) => inWorkspace(cwd, d, trees())) ?? null;
  }

  // owner(), for the rows of one draw: the workspaces read once, each folder looked up once.
  ownerOf(cwd) {
    if (!this.owners) this.owners = { mine: defOf(this.workspace), all: defs(), trees: trees(), by: new Map() };
    const o = this.owners;
    if (!o.by.has(cwd)) o.by.set(cwd, (o.mine && inWorkspace(cwd, o.mine, o.trees) ? o.mine : o.all.find((d) => inWorkspace(cwd, d, o.trees))) ?? null);
    return o.by.get(cwd);
  }

  // Back to the terminals: the screen gives way, the dialog closes.
  leave() {
    if (this.dialog) return closeOverlay(props().overlay);
    // Only the layout's screen gives way; a tab or a pane is already among the terminals.
    if (this.follow && shared("workspaces.screen")) setShared("workspaces.screen", null);
  }

  // A row's own action: to the terminal it's open in, else resume it.
  act(s, at, cx) {
    if (at) return this.goTo(at);
    if (!s.gone) this.resume(s, cx);
  }

  goTo(address) {
    this.leave();
    if (panes().some((p) => p.terminal === address)) run("pane.focus", { terminal: address });
    else run("terminal.peek", { terminal: address });
  }

  // Continues a conversation in a new tab, in the folder it ran in: in the space
  // that sits in that folder, else in a new space there. Started through `herdr-app
  // do`, which says which terminal it made, so the row can say it's open there.
  // One that a phone or another History goes on with already is gone to instead (holder()),
  // and the launcher keeps two starts at the same moment apart (HERDR_WS_ONCE; lost()).
  resume(s, cx) {
    const a = this.agent(s.provider);
    const words = resumeArgv(s, a?.run);
    if (!words || this.starting) return;
    const once = window()?.platform !== "windows" && words.some((w) => base(w) === "herdr-ws-agent");
    const argv = once ? ["env", "HERDR_WS_ONCE=1", ...words] : words;
    const name = presetOf(s) || a?.name || PROVIDERS[s.provider].name;
    const def = this.owner(s.cwd);
    const assigned = shared("workspaces.assigned") ?? {};
    const ps = panes();
    const same = (at) => Boolean(at) && (at === s.cwd || def?.real?.[at] === s.cwd || def?.real?.[s.cwd] === at);
    const space = spaces().find((x) => !x.machine && (def ? assigned[x.id] === def.id : !assigned[x.id]) && (same(placeOf(x, ps)) || same(x.folder)));
    const [command, args] = space ? ["tab.new", { space: space.id, name, folder: s.cwd, argv }] : ["space.new", { folder: s.cwd, tab: name, argv }];
    this.starting = keyOf(s);
    cx.notify();
    // The dialog closes only after: its tasks end when it does.
    cx.spawn(async (cx) => {
      let held = null;
      try {
        held = await this.holder(s);
        if (held) throw new Error(held.terminal ? "" : "It's open already, in another Herdr.");
        const r = await exec("herdr-app", ["do", command, JSON.stringify(args)], { timeout: 20000 });
        const made = JSON.parse(r.stdout || "{}");
        if (made.error || !made.terminal) throw new Error(made.error || String(r.stderr ?? "").trim() || "Herdr didn't say what it made");
        // Remembered while that terminal lives; the ones that ended are dropped here.
        const live = new Set(liveTerms().map((x) => x.address));
        const kept = Object.fromEntries(Object.entries(shared(RESUMED) ?? {}).filter(([, address]) => live.has(address)));
        setShared(RESUMED, { ...kept, [keyOf(s)]: made.terminal });
        held = once ? await this.lost(s, made.terminal) : null;
        if (held) {
          setShared(RESUMED, kept);
          const left = panes().find((p) => p.terminal === made.terminal);
          if (left) run("pane.close", { pane: left.pane });
          throw new Error(held.terminal ? "" : "It's open already, in another Herdr.");
        }
        this.leave();
      } catch (e) {
        if (!held?.terminal) notify({ title: "Couldn't resume that conversation", body: message(e), level: "error" });
      }
      this.starting = null;
      cx.notify();
      if (held?.terminal) this.goTo(held.terminal);
    });
  }

  // Who goes on with this conversation now, by the launcher's note (bin/herdr-ws-once):
  // { terminal }, null there for one this Herdr doesn't have. Null: nobody, or it can't say
  // (then the launcher asks again, and starts nothing when it can't tell either).
  async holder(s) {
    if (window()?.platform === "windows") return null;
    const program = s.provider === "antigravity" ? "agy" : PROVIDERS[s.provider].program;
    const r = await exec(`${appHome()}/mods/ws-switcher/bin/herdr-ws-once`, ["who", program, PROVIDERS[s.provider].resume(s).at(-1)], { timeout: 5000 }).catch(() => null);
    const [terminal, core] = r?.code === 0 ? r.stdout.trim().split("\t") : [];
    return terminal ? { terminal: terminal !== "-" && core === this.core ? terminal : null } : null;
  }

  // Whether the terminal just made for it came too late, looked at for 3 s: who has the conversation
  // (as holder() says it), or null: this one, or nobody yet. The launcher's end can't be waited for:
  // Herdr runs it in the person's shell, which stays at its prompt in that terminal.
  async lost(s, mine) {
    for (const until = Date.now() + 3000; Date.now() < until; await exec("sleep", ["0.1"])) {
      const held = await this.holder(s);
      if (held) return held.terminal === mine ? null : held;
      if (terminals().find((x) => x.address === mine)?.state === "finished") return null;
    }
    return null;
  }

  render() {
    const t = theme();
    if (props()?.histMenu) return this.menuView(t);
    if (props()?.wipe) return this.wipeDialog(t);
    if (props()?.wipeMany) return this.wipeManyDialog(t);
    // Under a tree cut at MAX_DRAWN rows (histlistfacts.js): what wasn't drawn of it.
    const cutLine = (n) => div().px(8).py(4).flex_none().text_size(12).text_color(t.dim).child(`${n} more under it · fold it, or search for one`);
    // Read shared state and Herdr tables once per draw: each shared() copies its JSON across
    // the runtime bridge, so reading them inside a 120-row loop blows the 50 ms render budget.
    const allDefs = defs();
    const defById = new Map(allDefs.map((d) => [d.id, d]));
    const def = defById.get(this.workspace) ?? null;
    this.owners = { mine: def, all: allDefs, trees: trees(), by: new Map() };
    const shell = v_flex().id("history").size_full().min_h(0).bg(this.dialog ? t.popover : t.canvas).text_size(13).text_color(t.foreground)
      .on_size_change((size, cx) => { if (size.width !== this.width) { this.width = size.width; cx.notify(); } })
      .when(this.follow, (el) => el.track_focus(this.handle))
      // As a dialog, Herdr's Esc comes as the action overlay.close (never as a key): while the
      // search box holds text it's claimed to empty the box first; empty, Herdr closes the dialog.
      .when(this.dialog && Boolean(this.input().value()), (el) => el.on_action("overlay.close", (_e, cx) => {
        cx.stop_propagation();
        this.input().set_value(""); this.hi = 0; this.resetPage();
        this.input().focus();
        cx.notify();
      }))
      // The same for a pick or Compare: Esc ends the pick, or goes back to the list.
      .when(this.dialog && !this.input().value() && Boolean(this.picking || this.comparing), (el) => el.on_action("overlay.close", (_e, cx) => {
        cx.stop_propagation();
        this.endCompare();
        this.input().focus();
        cx.notify();
      }));
    // In a pane beside the terminals there's less room: the rows keep what matters.
    const tight = this.width > 0 && this.width < 720;
    // Between two workspaces (the timer is a moment behind): nothing of the last one.
    if (this.follow && (shared("workspaces.active") ?? null) !== this.workspace) return shell;
    const everywhere = this.scope === "all";
    const autos = this.mode === "automations";
    const settings = shared("workspaces.settings") ?? null;
    const numbersOn = settings?.features?.numbers !== false;
    const notifOn = settings?.features?.notifications !== false;
    const autosOn = settings?.features?.automations !== false;
    const runs = autos || this.runMemo?.rows !== this.rows ? (shared("workspaces.automation.runs") ?? []) : null;
    const rf = runs !== null ? this.runFacts(runs) : this.runMemo;
    const allPanes = panes();
    const allSpaces = spaces();
    const allTerms = terminals();
    const terms = liveTerms(allPanes, allTerms);
    const resumed = shared(RESUMED) ?? {};
    const wipedIds = new Set((shared(WIPED)?.keys ?? []).map((k) => k.split("/").pop()));
    this.draw = { defById, numbersOn, notifOn, autosOn, autoKeys: rf.keys, panes: allPanes, spaces: allSpaces, wipedIds };
    let f, liveNow, here, searched, shown, hidden, autoHidden, status, rv;
    if (autos) {
      f = this.forestNow();
      liveNow = this.liveNow(terms, resumed);
      status = new Map(terms.map((x) => [x.address, x.status]));
      rv = this.runsView({ runs, rf, defById, notifOn, allSpaces, allTerms });
      shown = null;
    } else {
      ({ f, live: liveNow, here, searched, shown, hidden, autoHidden, status } = this.view({ terms, resumed, auto: rf.keys }));
      rv = null;
    }
    const now = Date.now();
    // The match Enter takes (picks()): its row is highlighted, its word ends the search box.
    const target = this.picked({ rv, shown, f });
    this.hiKey = target ? (autos ? `run:${target.r.id}` : keyOf(target.s)) : null;
    const enterWord = this.pickWord(target, liveNow);
    let hiChild = -1; // its place among the list's children, to scroll to

    const button = (id, text, action, { tip = null, solid = false } = {}) => div().id(id).h(26).px(10).flex().flex_none().items_center().rounded(7)
      .text_size(12).cursor_pointer()
      .when(solid, (el) => el.bg(t.solid).text_color(t.solid_foreground).font_medium().hover((s) => s.opacity(0.88)))
      .when(!solid, (el) => el.border_1().border_color(t.input).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => action(cx)).child(text);
    const chip = (id, on, action, kids, tip = null) => h_flex().id(id).h(26).px(10).gap(6).flex_none().items_center().rounded(13).border_1().cursor_pointer().text_size(12)
      .border_color(on ? t.accent : t.input).text_color(on ? t.foreground : t.muted).when(on, (el) => el.bg(t.selected))
      .hover((s) => s.text_color(t.foreground)).when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => { action(cx); this.resetPage(); cx.notify(); }).children(kids);
    const count = (n) => div().text_color(t.dim).child(String(n));

    const back = SPANS[this.span];
    const since = this.only || back >= 3650 ? "" : back === 365 ? " in the last year" : ` in the last ${back} days`;
    // Conversations | Automations: which list shows.
    const side = (id, text, on, mode, tip) => div().id(id).h(22).px(9).flex().flex_none().items_center().rounded(6).text_size(12).cursor_pointer().tooltip(tip)
      .when(on, (el) => el.bg(t.background).text_color(t.foreground).font_medium())
      .when(!on, (el) => el.text_color(t.muted).hover((x) => x.text_color(t.foreground)))
      .on_click((_e, cx) => { if (this.mode === mode) return; if (mode === "automations") this.dropOnly(cx); this.mode = mode; this.resetPage(); this.open = null; this.endCompare(); this.input().focus(); cx.notify(); }).child(text);
    const modes = h_flex().h(26).p(2).gap(2).flex_none().items_center().rounded(8).bg(t.raised)
      .child(side("mode-conv", "Conversations", !autos, "conversations", "Your agents' conversations, with Resume"))
      .child(side("mode-runs", "Automations", autos, "automations", "What the automations ran and what each one said at the end"));
    const counted = autos ? plural(rv.all.length, "run") : this.loaded ? `${plural(here.length, "conversation")}${since}` : "Reading…";
    // Which conversations (the workspace's or every one), and Refresh: in the header, or in a
    // narrow pane's filter strip.
    const scopes = () => (def ? [
      chip("scope-ws", !everywhere, (cx) => this.rescope("ws", cx), [def.name], `What ran in ${def.name}'s folders and worktrees`),
      chip("scope-all", everywhere, (cx) => this.rescope("all", cx), ["Everywhere"], "Every conversation on this computer, whatever folder it ran in"),
    ] : []);
    const refreshTip = autos ? "Read the runs' reports again" : "Read the conversations again";
    const refresh = () => button("hist-refresh", "Refresh", (cx) => this.load(cx), { tip: refreshTip });
    // Beside the terminals: an icon at the slim row's end, where it's always in view.
    const refreshIcon = () => div().id("hist-refresh").size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_color(t.muted).hover((x) => x.bg(t.hover).text_color(t.foreground)).tooltip(refreshTip).on_click((_e, cx) => this.load(cx))
      .child(svg("mods/ws-files/refresh.svg").size(14));
    const narrowPane = this.beside && !(this.width >= PANE_NARROW);
    // Esc clears it (on an empty box it goes on to close, as before), ↑ ↓ move the highlight,
    // an × clears it, and while it has text (and there is room) its end says what Enter does.
    const searchBox = (input) => h_flex().id(`${autos ? "runs" : "hist"}-search`).w(tight ? 150 : 240).h(28).px(9).gap(7).flex_none().items_center().rounded(7).border_1().border_color(t.input).bg(t.background)
      .when(narrowPane, (el) => el.w_auto().flex_1().min_w(140))
      .on_key_down((e, cx) => this.searchKey(e, input, cx))
      .child(svg("mods/workspace-chrome/search.svg").size(12).flex_none().text_color(t.dim))
      .child(Input.new(input).flex_1().min_w(0).text_size(12).text_color(t.foreground))
      .when(!tight && Boolean(enterWord) && Boolean(input.value().trim()), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(`↩ ${enterWord}`)))
      .when(Boolean(input.value()), (el) => el.child(div().id(`${autos ? "runs" : "hist"}-search-x`).flex_none().cursor_pointer().text_color(t.dim).hover((x) => x.text_color(t.foreground))
        .tooltip("Clear the search").on_click((_e, cx) => { input.set_value(""); this.hi = 0; this.resetPage(); input.focus(); cx.notify(); })
        .child(svg("mods/workspace-chrome/x.svg").size(12))));
    // A pane beside the terminals: one slim row (Herdr's pane header names it). Narrow, search
    // takes the room the scope chips and Refresh had; they go to the filter strip below.
    // Narrow, it wraps: when search and Refresh don't fit beside the switch, they take a second line.
    const slim = () => h_flex().min_h(36).flex_none().px(10).py(4).gap(8).items_center().border_b(1).border_color(t.border)
      .when(narrowPane, (el) => el.flex_wrap())
      .child(modes)
      .when(!narrowPane && (!tight || (!autos && !this.loaded)), (el) => el.child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(counted)))
      .when(this.reading && this.loaded, (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(13).flex_none().text_color(t.dim).spin(900)))
      .when(!narrowPane, (el) => el.child(div().flex_1()).children(scopes()))
      .when(narrowPane, (el) => el.child(searchBox(autos ? this.runQuery : this.query)))
      .child(refreshIcon());
    // Tight (a pane beside the terminals), the header wraps rather than lose its chips and Refresh.
    const header = this.beside ? slim() : h_flex().h(48).flex_none().px(16).gap(10).items_center().border_b(1).border_color(t.border)
      .when(tight, (el) => el.h_auto().min_h(48).py(9).flex_wrap())
      .child(def && !everywhere ? mark(def, t, 20, allDefs) : svg("mods/ws-history/history.svg").size(16).flex_none().text_color(t.muted))
      .child(div().font_semibold().child(def && !everywhere ? `${def.name} history` : "History"))
      .child(modes)
      .when(!tight || (!autos && !this.loaded), (el) => el.child(div().text_size(12).text_color(t.dim).child(counted)))
      .when(this.reading && this.loaded, (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(13).text_color(t.dim).spin(900)))
      .child(div().flex_1())
      .children(this.beside ? [] : scopes())
      .when(!this.beside, (el) => el.child(refresh()));

    if (autos) {
      const qc = quietChip(this.hideQuiet, rv.quiet);
      const filters = h_flex().h(44).flex_none().px(16).gap(10).items_center()
        .when(narrowPane, (el) => el.h(40).px(10))
        .child(h_flex().id("runs-chips").flex_1().min_w(0).h_full().gap(6).items_center().when(narrowPane, (el) => el.overflow_x_scrollbar())
          .when(narrowPane, (el) => el.children(scopes()))
          .child(chip("runs-quiet", qc.on, () => { this.hideQuiet = !this.hideQuiet; }, [qc.label, ...(qc.count ? [count(qc.count)] : [])],
            "Runs that had nothing to do: a check that printed nothing (or the same as before), or a run skipped while the last one was still working. A check that failed or isn't allowed and a missed schedule always show.")))
        .when(!narrowPane, (el) => el.child(searchBox(this.runQuery)));
      const live = liveNow;
      // Each day's heading counts what needs a look, in the list as it's filtered.
      const tally = new Map();
      const dayOf = new Map();
      for (const { r, st } of rv.shown) {
        const dl = dayLabel(r.at, now);
        dayOf.set(r.id, dl);
        let m = tally.get(dl);
        if (!m) { m = {}; tally.set(dl, m); }
        const w = lookWord(st.word);
        m[w] = (m[w] ?? 0) + 1;
      }
      const heading = (label) => {
        const m = tally.get(label) ?? {};
        const parts = LOOK.filter(([w]) => m[w]);
        return h_flex().h(30).mt(4).px(8).gap(6).flex_none().items_end().pb(5).text_size(11.5).text_color(t.dim).child(label)
          .when(parts.length > 0, (el) => el.child(div().child("·"))
            .child(h_flex().gap(4).children(parts.map(([w, tone], i) => div().text_color(tone ? t[tone] : t.dim).child(`${m[w]} ${w}${i < parts.length - 1 ? "," : ""}`)))));
      };
      const kids = [];
      // The page (histlistfacts.js runsWindow): runs from skip, each one's unfolded tree within MAX_DRAWN rows.
      const win = this.runsPage(rv.shown, f);
      const skip = win.skip;
      if (skip > 0) {
        kids.push(h_flex().h(40).flex_none().items_center().justify_center()
          .child(button("runs-newer", `Show ${Math.min(PAGE, skip)} newer`, (cx) => { this.showNewer(); cx.notify(); })));
      }
      let day = null;
      for (const { run: { r, s: conv, st }, kids: drawnKids } of win.runs) {
        const label = dayOf.get(r.id);
        if (label !== day) { day = label; kids.push(heading(label)); }
        // Its conversation's helpers and sub-agents, as in the Conversations list.
        const { s, under, tree } = this.runTree(conv, st, f);
        if (this.hiKey === `run:${r.id}`) hiChild = kids.length;
        if (this.scrollRun === r.id) { this.listScroll.scroll_to_item(kids.length); this.scrollRun = null; }
        kids.push(this.item(this.runRow(r, st, conv, live, t, now, everywhere, tight, under), t,
          this.open === `run:${r.id}` ? this.runDetails(r, st, conv, t, now) : null));
        if (tree.length) {
          for (const x of tree.slice(0, drawnKids)) {
            const { at, maybe } = x.s.readonly ? { at: null, maybe: null } : openAt(live, keyOf(x.s));
            kids.push(this.item(this.row(x.s, at, at ? status.get(at) : null, t, now, everywhere ? null : def, tight, { ...x, maybe }), t,
              this.open === keyOf(x.s) ? this.details(x.s, at, t, x.depth, maybe) : null));
          }
        }
      }
      if (win.cut > 0) kids.push(cutLine(win.cut));
      const rem = win.rem;
      if (rem > 0) {
        kids.push(h_flex().h(40).flex_none().items_center().justify_center()
          .child(button("runs-more", `Show ${Math.min(PAGE, rem)} more`, (cx) => { this.showMore(); cx.notify(); })));
      }
      if (!rv.shown.length) {
        kids.push(div().p(16).text_color(t.dim).child(rv.quiet ? onlyQuietLine(rv.quiet)
          : this.runQuery.value().trim() ? "None like that."
          : everywhere || !def ? "No automation runs yet." : `No automation runs in ${def.name} yet.`));
      }
      if (this.scrollHi && hiChild >= 0) { this.listScroll.scroll_to_item(hiChild); this.scrollHi = false; }
      return shell.child(header).child(filters).child(v_flex().id("runs-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.listScroll).px(10).pb(16).children(kids));
    }

    // Compare, in place of the list (its rows read again: a wiped one ends it).
    const cmpA = this.comparing ? f.by.get(this.comparing.a) ?? null : null;
    const cmpB = this.comparing ? f.by.get(this.comparing.b) ?? null : null;
    if (this.comparing && cmpA && cmpB && this.numsOf(cmpA) && this.numsOf(cmpB)) return shell.child(header).child(this.compareView(cmpA, cmpB, t));
    this.comparing = null;
    const pickedRow = pickedRowOf(this.rows, this.picking, (x) => this.numsOf(x));
    if (this.picking && !pickedRow) { this.picking = null; this.why = null; }

    const provCounts = new Map();
    for (const s of searched) provCounts.set(s.provider, (provCounts.get(s.provider) ?? 0) + 1);
    const providers = Object.keys(PROVIDERS).filter((k) => provCounts.has(k));
    // The chips scroll sideways when there isn't room; the search box stays in view.
    const filters = h_flex().h(44).flex_none().px(16).gap(10).items_center()
      .when(narrowPane, (el) => el.h(40).px(10))
      .child(h_flex().id("hist-chips").flex_1().min_w(0).h_full().gap(6).items_center().overflow_x_scrollbar()
        .when(narrowPane, (el) => el.children(scopes()))
        .when(Boolean(this.only), (el) => el.child(chip("only", true, (cx) => this.dropOnly(cx), [this.only.name, svg("mods/workspace-chrome/x.svg").size(11).flex_none()], "These alone, each with what it started. Press to list every conversation again.")))
        .child(chip("p-all", !this.provider, () => { this.provider = null; }, ["All", count(searched.length)]))
        .children(providers.map((k) => chip(`p-${k}`, this.provider === k, () => { this.provider = this.provider === k ? null : k; },
          [this.icon(k, t, 13), this.agent(k)?.name ?? PROVIDERS[k].name, count(provCounts.get(k))])))
        .when(hidden > 0 || (this.gone && !this.only), (el) => el.child(chip("gone", this.gone, () => { this.gone = !this.gone; },
          [this.gone ? "Hide folder gone" : "Folder gone", ...(this.gone ? [] : [count(hidden)])],
          "Conversations whose folder isn't there any more (a removed worktree, a deleted scratch folder). They can be read about here but not resumed.")))
        .when(autoHidden > 0 || (this.showAuto && !this.only), (el) => { const ac = autoChip(this.showAuto, autoHidden); return el.child(chip("autos", ac.on, () => { this.showAuto = !this.showAuto; },
          [ac.label, ...(ac.count ? [count(ac.count)] : [])],
          "Conversations an automation's run started. Each run, with what it said, is also on the Automations side.")); }))
      .when(!narrowPane, (el) => el.child(searchBox(this.query)));

    const kids = [];
    // The page (histlistfacts.js convWindow): conversations from skip, their unfolded trees within MAX_DRAWN rows.
    const win = this.convsPage(shown);
    const roots = win.roots, skip = win.skip;
    if (skip > 0) {
      kids.push(h_flex().h(40).flex_none().items_center().justify_center()
        .child(button("newer", `Show ${Math.min(PAGE, skip)} newer`, (cx) => { this.showNewer(); cx.notify(); })));
    }
    let day = null;
    // A tree is listed under the day of its newest activity.
    for (const x of win.rows) {
      const { s, at, maybe } = x;
      if (x.depth === 0) {
        const label = dayLabel(f.latest.get(keyOf(s)) ?? s.updated, now);
        if (label !== day) { day = label; kids.push(div().h(30).mt(4).px(8).flex().flex_none().items_end().pb(5).text_size(11.5).text_color(t.dim).child(label)); }
      }
      if (this.hiKey === keyOf(s)) hiChild = kids.length;
      if (this.scrollConv === keyOf(s)) { this.listScroll.scroll_to_item(kids.length); this.scrollConv = null; }
      kids.push(this.item(this.row(s, at, at ? status.get(at) : null, t, now, everywhere ? null : def, tight, x), t,
        this.open === keyOf(s) ? this.details(s, at, t, x.depth, maybe) : null));
    }
    if (win.cut > 0) kids.push(cutLine(win.cut));
    const rem = win.rem;
    if (rem > 0) {
      kids.push(h_flex().h(40).flex_none().items_center().justify_center()
        .child(button("more", `Show ${Math.min(PAGE, rem)} more`, (cx) => { this.showMore(); cx.notify(); })));
    }
    if (this.error) kids.push(div().p(16).text_color(t.blocked).child(this.error));
    else if (this.loaded && !shown.length) {
      kids.push(div().p(16).text_color(t.dim).child(this.query.value().trim() ? `No title, prompt or folder like that${def && !everywhere ? ` in ${def.name}` : ""}${since}.`
        : this.provider ? "None like that."
        : this.only ? "None of these conversations is there any more."
        : everywhere || !def ? `No conversations${since}.` : `No conversations in ${def.name}${since}.`));
    }
    // The reader stopped at its limit (scan.js: the newest 1,200): reading further back would
    // add nothing, so the end says so instead of offering it.
    const capped = this.loaded && !this.error && this.left > 0 && rem <= 0;
    if (capped) {
      kids.push(div().px(16).py(12).text_size(12).text_color(t.dim)
        .child(`The newest ${this.limit.toLocaleString("en-US")} conversations are listed; ${this.left.toLocaleString("en-US")} older ${this.left === 1 ? "one isn't" : "ones aren't"} listed or searched.${everywhere && def ? ` Pick ${def.name} to narrow it.` : ""}`));
    }
    // The end of what was read: older ones are one more read away.
    if (this.loaded && !this.error && !capped && !this.only && this.span < SPANS.length - 1 && rem <= 0) {
      kids.push(h_flex().h(40).flex_none().items_center().justify_center()
        .child(button("older", "Look further back", (cx) => { this.span++; this.load(cx); }, { tip: this.span === 0 ? "The last year" : "Everything that's kept" })));
    }
    if (this.scrollHi && hiChild >= 0) { this.listScroll.scroll_to_item(hiChild); this.scrollHi = false; }
    const body = v_flex().id("hist-list").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.listScroll).px(10).pb(16).children(kids);
    // Rows ticked for one Wipe (Cmd-click): how many, Clear, and Wipe N…, whose dialog checks each.
    for (const k of [...this.ticked.keys()]) if (!this.keys?.has(k)) this.ticked.delete(k);
    const nTicked = this.ticked.size;
    let tickBar = null;
    if (nTicked > 0) {
      const listed = new Set(shown.map((x) => keyOf(x.s)));
      const unseen = [...this.ticked.keys()].filter((k) => !listed.has(k)).length; // ticked, but a search or chip hides it now
      const barBtn = (id, text, danger, action) => div().id(id).h(24).px(9).flex().flex_none().items_center().rounded(6).text_size(11.5).cursor_pointer()
        .border_1().border_color(t.input).text_color(danger ? t.blocked : t.muted).hover((x) => x.bg(t.hover).text_color(danger ? t.blocked : t.foreground))
        .when(danger, (el) => el.min_w(74).justify_center()) // "Wipe 9…" and "Wipe 12…" in one width: Clear stays put
        .on_click((_e, cx) => { cx.stop_propagation(); action(); cx.notify(); }).child(text);
      tickBar = h_flex().id("hist-ticked").min_h(40).flex_none().px(16).gap(8).items_center().border_t(1).border_color(t.border).bg(t.popover)
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(`${nTicked} selected${unseen ? ` (${unseen} not shown)` : ""}`))
        .child(barBtn("hist-tick-clear", "Clear", false, () => this.ticked.clear()))
        .child(barBtn("hist-tick-wipe", `Wipe ${nTicked}…`, true, () => this.openWipeMany()));
    }
    return shell.child(header).child(filters)
      .when(Boolean(pickedRow), (el) => el.child(this.pickBar(pickedRow, t)))
      .child(body)
      .when(Boolean(tickBar), (el) => el.child(tickBar))
      .when(this.notes.length > 0, (el) => el.child(div().min_h(28).flex_none().px(16).py(6).border_t(1).border_color(t.border).text_size(11.5).text_color(t.dim)
        .child(this.notes.join(" "))));
  }

  // The other scope: read for it, since the reader does the choosing.
  rescope(scope, cx) {
    if (this.scope === scope && !this.only) return;
    this.only = null;
    this.fresh(scope, cx);
  }
  fresh(scope, cx) {
    this.scope = scope;
    this.rows = []; this.loaded = false; this.open = null; this.resetPage(); this.provider = null; this.ticked.clear(); this.endCompare();
    this.load(cx); // a read under way for the old scope is dropped (turn)
  }

  // `at`: the terminal it's open in now, if any, and `status`, that agent's. `x`: where
  // it sits in its tree ({ depth, kids, open }, treefacts.js treeRows()), and `x.maybe`, a
  // terminal only guessed to hold it (tag "open?", Resume stays; Go to in its menu).
  row(s, at, status, t, now, def, tight, x = { depth: 0, kids: [], open: false }) {
    const key = keyOf(s);
    // Its tooltips stay away while its right-click menu is up (`tipOff`, as the buttons'), until the
    // pointer leaves the row.
    const hush = this.tipOff === `h-${key}`;
    const ticks = this.mode !== "automations"; // the bar is on the Conversations side: rows tick only there
    const ticked = ticks && this.ticked.has(key); // Cmd-clicked for one Wipe of several
    const picking = ticks && Boolean(this.picking); // the second run for Compare is being picked
    const numbersOn = this.draw ? this.draw.numbersOn : featureOn("numbers");
    const autoKeys = this.draw?.autoKeys ?? this.runFacts().keys;
    const preset = presetOf(s) || s.helper?.preset || "";
    // Under Everywhere, the workspace its folder belongs to comes first, and the folder from there.
    const ws = !def && this.scope === "all" ? this.ownerOf(s.cwd) : null;
    const sub = [this.startedBy(s), ws?.name, whereOf(s.cwd, def ?? ws, home(), trees()), s.branch, s.last ? `last: ${s.last}` : s.title ? s.first : ""].filter(Boolean).join("  ·  ");
    const tag = (text, c, tip) => {
      let el = div().flex_none().h(20).px(6).flex().items_center().rounded(5).bg(t.raised).text_size(11.5).text_color(c);
      if (tip && !hush) el = el.tooltip(tip);
      return el.child(text);
    };
    const name = s.helper?.name || "";
    const act = (id, text, action, tip, solid) => {
      let el = div().id(id).h(24).px(9).flex().flex_none().items_center().rounded(6).text_size(11.5).cursor_pointer();
      if (!hush) el = el.tooltip(tip);
      el = el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
      el = solid ? el.bg(t.solid).text_color(t.solid_foreground).font_medium().hover((x) => x.opacity(0.88))
        : el.border_1().border_color(t.input).text_color(t.muted).hover((x) => x.bg(t.hover).text_color(t.foreground));
      return el.on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(text);
    };
    // A row with helpers or sub-agents holds the line that folds them in and out, under its
    // own line, in one highlight.
    const folds = x.kids.length > 0;
    let shell = (folds ? v_flex().pt(4).pb(6) : h_flex().h(s.readonly ? 40 : 46).gap(10).items_center())
      .id(`h-${key}`).pl(8 + indent(x.depth)).pr(8).flex_none().rounded(7).cursor_pointer();
    if (this.open !== key) {
      if (this.hiKey === key || ticked) shell = shell.bg(t.selected);
      shell = shell.hover((el) => el.bg(t.hover));
    }
    shell = shell.on_click((e, cx) => this.rowClick(s, at, x, Boolean(ticks && (e?.modifiers?.platform || e?.modifiers?.control)), cx));
    // Picking the second run for Compare: the picked one with a blue edge, those that can't be
    // compared dimmed, the one just refused with an amber edge for a moment.
    if (picking) {
      if (key === this.picking) shell = shell.bg(t.selected).border_l(2).border_color(this.flash === key ? t.ansi3 ?? t.blocked : t.accent);
      else {
        if (this.flash === key) shell = shell.border_l(2).border_color(t.ansi3 ?? t.blocked);
        if (compareWhyNot(s, this.picking)) shell = shell.opacity(0.45);
      }
    }
    shell = shell.on_hover((over, cx) => { if (!over && this.tipOff === `h-${key}`) { this.tipOff = null; cx.notify(); } });
    if (!s.readonly) shell = shell.on_mouse_down("right", (e, cx) => { cx.stop_propagation(); this.tipOff = `h-${key}`; cx.notify(); this.openMenu(s, at, x.maybe ?? null, e?.position ?? null, cx); });
    const title = titleOf(s);
    const fill = (el) => {
      if (ticked) el = el.child(div().size(14).flex_none().flex().items_center().justify_center().rounded(4).bg(t.accent).text_color(t.background).child(svg("mods/workspace-chrome/check.svg").size(10)));
      el = el.child(this.icon(s.provider, t, s.readonly ? 13 : 16));
      let titleRow = h_flex().min_w(0).gap(7).items_center();
      if (name) {
        let ne = div().id(`hn-${key}`).flex_none().max_w(180).truncate().font_medium().text_color(s.gone && !at ? t.muted : t.foreground);
        if (!hush) ne = ne.tooltip(name);
        titleRow = titleRow.child(ne.child(name));
      }
      let te = div().id(`ht-${key}`).flex_1().min_w(0).truncate().text_size(s.readonly ? 12 : 13).text_color(s.gone && !at ? t.muted : name || s.readonly ? t.muted : t.foreground);
      if (!hush) te = te.tooltip(title);
      titleRow = titleRow.child(te.child(title));
      let se = div().id(`hs-${key}`).truncate().text_size(11.5).text_color(t.dim);
      if (sub && !hush) se = se.tooltip(sub);
      el = el.child(v_flex().flex_1().min_w(0).gap(2).child(titleRow).child(se.child(sub)));
      if (picking && key === this.picking) el = el.child(tag("picked", t.accent, "The run Compare starts from; click another one"));
      if (preset && !tight) el = el.child(tag(preset, t.muted, "Started from this agent preset; Resume starts it the same way"));
      if (s.readonly && !tight) el = el.child(tag(s.sub?.type || "sub-agent", t.dim, "The agent's own sub-agent: read here, it can't be resumed on its own"));
      if (s.via === "app" && !tight) el = el.child(tag("app", t.muted, "Started in the agent's desktop app or an editor, not in a terminal. Resume continues it here."));
      if (autoKeys.has(key) && !tight) el = el.child(tag("automation", t.muted, "An automation's run started it; the run is also on the Automations side"));
      if (at) {
        let oe = h_flex().flex_none().h(20).px(6).gap(5).items_center().rounded(5).bg(t.raised).text_size(11.5).text_color(t.accent);
        if (!hush) oe = oe.tooltip(`Open in ${this.termPlace(at)} now${DOING[status] ? `; ${DOING[status]}` : ""}`);
        el = el.child(oe.child(div().size(6).rounded_full().bg(status ? (t[status] ?? t.idle) : t.idle)).child("open"));
      } else if (x.maybe) {
        const agentName = this.agent(s.provider)?.name || PROVIDERS[s.provider]?.name || "agent";
        const guessTip = `${/^[aeiou]/i.test(agentName) ? "An" : "A"} ${agentName} is running in this folder (${x.maybe}). History can't tell whether it holds this conversation.`;
        el = el.child(tag("open?", t.muted, guessTip).id(`hg-${key}`));
      }
      if (s.gone && !at) el = el.child(tag("folder gone", t.dim, `${tilde(s.cwd)} isn't there any more, so it can't be resumed there`));
      if (s.model && !tight) el = el.child(div().flex_none().max_w(150).truncate().text_size(11.5).text_color(t.dim).child(modelLabel(s.model)));
      if (s.compactions > 0 && !tight && numbersOn) {
        let ce = h_flex().id(`hc-${key}`).flex_none().gap(3).items_center().text_size(11.5).text_color(t.dim);
        if (!hush) ce = ce.tooltip(compactionsTip(s.compactions, s.compacted?.[s.compacted.length - 1]));
        el = el.child(ce.child(svg("mods/ws-history/compacted.svg").size(11).text_color(t.dim)).child(String(s.compactions)));
      }
      if (numbersOn) el = el.child(this.costCell(s, key, hush, t));
      el = el.child(div().w(30).flex_none().text_size(11.5).text_color(t.dim).child(ago(s.updated, now)));
      let actBox = h_flex().w(62).flex_none().justify_end();
      // Ticked, its action steps aside (the place stays, so nothing moves).
      if (!ticked) {
        if (at) actBox = actBox.child(act(`go-${key}`, "Go to", () => this.goTo(at), "Show the terminal it's open in"));
        else if (!s.gone && this.starting === key) actBox = actBox.child(div().text_size(11.5).text_color(t.dim).child("Starting…"));
        else if (!s.gone && !s.readonly) actBox = actBox.child(act(`re-${key}`, "Resume", (cx) => this.resume(s, cx), "Continue it in a new tab, in the folder it ran in", true));
      }
      return el.child(actBox);
    };
    if (!folds) return fill(shell);
    return shell.child(fill(h_flex().h(s.readonly ? 32 : 38).gap(10).items_center()))
      .child(this.foldLine(`hf-${key}`, key, x.kids, x.open, s.readonly ? 23 : 26, t, "Show the conversations it started", Boolean(x.forced)));
  }

  // What a row counts (numfacts.js numbersOf()), worked out once per read: rows are new objects then.
  numStore() {
    if (this.numCache?.rows !== this.rows) {
      const byKey = this.forestNow().by;
      this.numCache = { rows: this.rows, find: (k) => byKey.get(k), by: new WeakMap(), costs: new WeakMap() };
    }
    return this.numCache;
  }
  numsOf(s) {
    const c = this.numStore();
    if (!c.by.has(s)) c.by.set(s, numbersOf(s, c.find));
    return c.by.get(s);
  }
  costOf(s) {
    const c = this.numStore();
    if (!c.costs.has(s)) c.costs.set(s, rowCostOf(s, c.find));
    return c.costs.get(s);
  }

  // The cost on a folded row, in a column of its own before the time, so costs line up down the
  // list: the tree's total with the stacked icon, or its own; empty for one that counts nothing.
  costCell(s, key, hush, t) {
    const c = this.costOf(s);
    let el = h_flex().id(`hk-${key}`).w(64).flex_none().gap(4).items_center().justify_end().text_size(11.5).text_color(t.muted);
    if (c) {
      if (!hush) el = el.tooltip(c.tip);
      if (c.tree) el = el.child(svg("mods/workspace-chrome/layers.svg").size(11).flex_none().text_color(t.dim));
      el = el.child(div().flex_none().child(c.text));
    }
    return el;
  }

  // An opened row's numbers: a table, the whole tree's total on top and each conversation's
  // share under it (a lone conversation, its one row; one that counts nothing, `—` and why). It
  // scrolls sideways where the row is too narrow for it.
  numbersTable(s, t) {
    const key = keyOf(s);
    const n = this.numsOf(s);
    const rows = tableRows(n);
    const named = Boolean(n?.tree);
    const W = [44, 68, 68, 40, 36, 60, 72]; // the columns of COLUMNS: with the names', about 630px
    const NAME = 172;
    const cell = (w, kid) => h_flex().w(w).flex_none().justify_end().child(kid);
    const head = h_flex().gap(10).pb(4).text_color(t.dim)
      .when(named, (el) => el.child(div().w(NAME).flex_none()))
      .children(COLUMNS.map((c, i) => cell(W[i], c)));
    const line = (r, i) => {
      const who = h_flex().w(NAME).flex_none().min_w(0).gap(6).items_center()
        .child(div().flex_none().max_w(110).truncate().text_color(r.total ? t.foreground : t.muted).when(Boolean(r.total), (el) => el.font_medium()).child(r.who))
        .when(Boolean(r.note), (el) => el.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(r.note)));
      const el = h_flex().gap(10).py(3).items_center().text_color(r.total ? t.foreground : r.off ? t.dim : t.muted)
        .when(Boolean(r.total), (el) => el.pb(5).mb(3).border_b(1).border_color(t.border))
        .when(named, (el) => el.child(who));
      if (r.off) return el.child(div().flex_none().child(r.off));
      return el.children(r.cells.map((c, j) => (j === 5 && r.tip
        ? cell(W[j], div().id(`hnc-${key}-${i}`).when(Boolean(r.muted), (el) => el.text_color(t.dim)).tooltip(r.tip).child(c))
        : cell(W[j], c))));
    };
    const note = n ? tableNote(n) : offNote(s);
    return h_flex().gap(10).items_start()
      .child(div().w(84).flex_none().text_color(t.dim).child("Numbers"))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().id(`hnt-${key}`).w_full().overflow_x_scrollbar().child(v_flex().flex_none().child(head).children(rows.map(line))))
        .when(Boolean(note), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(note))));
  }

  // A click on a row: with Cmd (Ctrl elsewhere, `tick`) it ticks a row Wipe can take, for one Wipe of
  // several (the bar under the list), also while a run is being picked; while one is, it's the
  // second run for Compare; else it opens or folds the row.
  rowClick(s, at, x, tick, cx) {
    const key = keyOf(s);
    if (tick) {
      if (this.ticked.has(key)) this.ticked.delete(key);
      else if (!s.readonly && WIPES.has(s.provider) && this.canWipe(s, at, x.maybe ?? null)) this.ticked.set(key, { s, at, maybe: x.maybe ?? null });
      return cx.notify();
    }
    if (this.picking && this.mode === "conversations") return this.pickSecond(s, cx);
    this.open = this.open === key ? null : key; this.awayOpen = null; cx.notify();
  }

  // "Compare with…" (the row's menu): that run is picked; the next click on a row picks the second.
  startPick(key, cx) {
    if (!featureOn("numbers") || this.mode !== "conversations") return;
    this.picking = key; this.why = null; this.flash = null; this.comparing = null;
    this.input().focus();
    cx.notify();
  }
  // The second run: Compare opens, or (the same run, one that counts nothing) the bar says why in
  // amber, the row's edge turns amber for a moment, and the pick goes on.
  pickSecond(s, cx) {
    const key = keyOf(s);
    const why = compareWhyNot(s, this.picking);
    if (why) {
      this.why = { text: why, key };
      this.flash = key;
      cx.timer.after(1200, (cx) => { if (this.flash === key) { this.flash = null; cx.notify(); } });
      return cx.notify();
    }
    this.comparing = { a: this.picking, b: key };
    this.picking = null; this.why = null; this.flash = null;
    this.cmpHandle.focus();
    cx.notify();
  }
  // No pick and no Compare: the list as it was.
  endCompare() {
    this.picking = null; this.why = null; this.flash = null; this.comparing = null;
  }

  // The bar over the list while the second run is picked: which run is picked (its name, its agent
  // or tree, its cost), or why the last click picked nothing, in amber; and Cancel.
  pickBar(p, t) {
    const n = this.numsOf(p);
    const name = p.helper?.name || presetOf(p) || this.agent(p.provider)?.name || PROVIDERS[p.provider]?.name || "";
    const run = runOf(p, n, name);
    const facts = [name, n.tree ? `tree of ${n.count}` : modelLabel(p.model), usd(n.totals.cost, n.totals.costKind)].filter(Boolean).join(", ");
    const word = (text, c, bold = false) => div().flex_none().text_color(c).when(bold, (el) => el.font_medium()).child(text);
    const same = this.why?.key === this.picking;
    const say = !this.why ? [word("Compare", t.foreground), div().id("hist-pick-run").flex_shrink(1).min_w(0).truncate().font_medium().text_color(t.foreground).tooltip(titleOf(p)).child(run.short),
        word(`(${facts})`, t.dim), word("with…", t.foreground), word("Click another run.", t.dim)]
      : same ? [word(this.why.text, t.ansi3 ?? t.blocked), word("Click another one to compare", t.foreground), div().id("hist-pick-run").flex_shrink(1).min_w(0).truncate().font_medium().text_color(t.foreground).tooltip(titleOf(p)).child(run.short), word("with.", t.foreground)]
      : [word(this.why.text, t.ansi3 ?? t.blocked), word("Click another run.", t.foreground)];
    return h_flex().id("hist-pick").min_h(40).flex_none().px(16).gap(8).items_center().bg(t.popover).border_b(1).border_color(t.border).text_size(12)
      .child(svg("mods/workspace-chrome/git-compare.svg").size(14).flex_none().text_color(t.accent))
      .child(h_flex().flex_1().min_w(0).gap(4).items_center().overflow_hidden().children(say))
      .child(div().id("hist-pick-cancel").h(24).px(9).flex().flex_none().items_center().rounded(6).text_size(11.5).cursor_pointer()
        .border_1().border_color(t.input).text_color(t.muted).hover((x) => x.bg(t.hover).text_color(t.foreground))
        .tooltip("Stop picking (Esc)")
        .on_click((_e, cx) => { cx.stop_propagation(); this.endCompare(); this.input().focus(); cx.notify(); }).child("Cancel"));
  }

  // Compare, in place of the list: the two runs side by side, a number per line, the second
  // run's difference from the first as a signed %, a line on what ~ and — mean and what isn't
  // counted, and Copy Markdown. ‹ History (or Esc) goes back to the list, where it was.
  compareView(a, b, t) {
    const name = (s) => this.agent(s.provider)?.name || PROVIDERS[s.provider]?.name || "";
    const r1 = runOf(a, this.numsOf(a), name(a)), r2 = runOf(b, this.numsOf(b), name(b));
    const rows = compareRows(r1, r2);
    const back = (cx) => { this.endCompare(); this.input().focus(); cx.notify(); };
    const LABEL = 110, PC = 96;
    const head = (r, i, s) => v_flex().flex_1().min_w(0).items_end().gap(2)
      .child(div().text_size(11.5).text_color(t.dim).child(`Run ${i}`))
      .child(div().id(`cmp-run-${i}`).max_w_full().truncate().font_medium().text_color(t.foreground).tooltip(titleOf(s)).child(r.short))
      .child(h_flex().gap(4).text_size(11.5).text_color(t.dim)
        .child(div().child(r.who))
        .when(Boolean(r.no), (el) => el.child(div().child("·")).child(div().id(`cmp-no-${i}`).text_color(t.ansi3 ?? t.blocked).tooltip(`Not counted: ${r.noWhy.join(", ")}`).child(r.no)))
        .when(Boolean(r.when), (el) => el.child(div().child("·")).child(div().child(r.when))));
    const line = (x) => h_flex().gap(18).py(6).items_center()
      .when(x.cost, (el) => el.border_t(1).border_b(1).border_color(t.border))
      .child(div().w(LABEL).flex_none().text_color(t.dim).child(x.label))
      .child(h_flex().flex_1().min_w(0).justify_end().text_color(t.foreground).child(x.a))
      .child(h_flex().flex_1().min_w(0).justify_end().text_color(t.foreground).child(x.b))
      .child(h_flex().w(PC).flex_none().justify_end().text_color(t.muted).child(x.pc));
    return v_flex().id("hist-compare").track_focus(this.cmpHandle).flex_1().min_h(0).overflow_y_scrollbar().text_size(12.5)
      .on_key_down((e, cx) => { if (e.key === "escape") { cx.stop_propagation(); back(cx); } })
      .child(v_flex().w_full().max_w(760).px(18).pt(14).pb(16)
        .child(h_flex().mb(12).items_center()
          .child(h_flex().id("cmp-back").gap(4).items_center().cursor_pointer().text_size(12).text_color(t.muted).hover((x) => x.text_color(t.foreground))
            .tooltip("Back to the list (Esc)").on_click((_e, cx) => back(cx))
            .child(svg("mods/workspace-chrome/chevron-left.svg").size(13).flex_none()).child("History")))
        .child(h_flex().gap(18).pb(10).items_end().border_b(1).border_color(t.border)
          .child(div().w(LABEL).flex_none())
          .child(head(r1, 1, a)).child(head(r2, 2, b))
          .child(h_flex().w(PC).flex_none().justify_end().text_size(11.5).text_color(t.dim).child("Run 2 against 1")))
        .children(rows.map(line))
        .child(h_flex().mt(12).gap(8).items_center()
          .child(div().flex_1().min_w(0).text_size(11.5).text_color(t.dim).child(compareNote(r1, r2)))
          .child(h_flex().id("cmp-copy").h(24).px(9).gap(6).flex_none().items_center().rounded(6).text_size(11.5).cursor_pointer()
            .border_1().border_color(t.input).text_color(t.muted).hover((x) => x.bg(t.hover).text_color(t.foreground))
            .tooltip("Put this comparison on the clipboard as a Markdown table")
            .on_click((_e, cx) => this.copyText("comparison", compareMarkdown(r1, r2), cx))
            .child(svg("mods/ws-agents/copy.svg").size(12).flex_none()).child("Copy Markdown"))));
  }

  // A row as the list draws it: opened, the row and its details are one piece, the row's
  // highlight holding both.
  item(row, t, details) {
    if (!details) return row;
    return v_flex().flex_none().rounded(7).bg(t.selected).mb(6).child(row).child(details);
  }

  // The quiet line inside a row with helpers or sub-agents, under its own line, from its
  // title's edge (`left`): "› 4 helpers  tree-check, review", which unfolds them; unfolded,
  // the count alone. (A negative margin to pull it up made the row lose its height.)
  // `forced`: a filter opened it (treeRows()); a click folds it all the same (foldClick()).
  foldLine(id, key, kids, open, left, t, tip, forced = false) {
    const names = open ? "" : kidNames(kids);
    const hush = this.tipOff === `h-${key}`; // its row's right-click menu is up (row())
    return h_flex().id(id).h(18).ml(left).gap(6).items_center().flex_none().cursor_pointer()
      .text_size(11.5).text_color(t.muted).hover((el) => el.text_color(t.foreground))
      .when(!hush, (el) => el.tooltip(open ? "Fold them away" : tip))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); foldClick(key, { open, forced }, this.unfolded, this.folded); this.foldRev++; cx.notify(); })
      .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(10).flex_none())
      .child(div().flex_none().child(chipText(kids)))
      .when(Boolean(names), (el) => el.child(div().id(`${id}-n`).flex_1().min_w(0).truncate().text_color(t.dim).when(!hush, (el) => el.tooltip(names)).child(names)));
  }

  // "started by …" for a row whose parent isn't listed: its title when the reader knew it,
  // a wiped one's word, else its id, short.
  startedBy(s) {
    if (!s.parent || this.keys?.has(s.parent)) return "";
    const id = s.parent.split("/").pop();
    const wiped = this.draw?.wipedIds;
    if (wiped ? wiped.has(id) : (shared(WIPED)?.keys ?? []).some((k) => k.split("/").pop() === id)) return "started by a wiped conversation";
    if (s.parentTitle) return `started by “${s.parentTitle}”`;
    return `started by ${id.slice(0, 8)}`;
  }

  // One automation run: its name (and workspace, everywhere), the start of what its agent
  // said last (else why it ran), its state, when, and one action: Go to its tab while it's
  // open, else Go to or Resume its conversation. A click opens it (runDetails()). A run
  // that never started is drawn quieter. `s`: its conversation (runsView()).
  runRow(r, st, s, live, t, now, everywhere, tight, under = []) {
    const own = st.open || st.quiet ? null : s; // the conversation Go to and Resume act on
    const at = own ? openAt(live, keyOf(own)).at : null; // a guess keeps Resume (no tag here)
    const opened = this.open === `run:${r.id}`;
    const wsName = everywhere ? (this.draw?.defById.get(r.ws)?.name ?? defOf(r.ws)?.name ?? r.ws) : null;
    const autosOn = this.draw ? this.draw.autosOn : featureOn("automations");
    const said = s && !s.stub ? s.said ?? "" : "";
    const why = r.note ? `${r.why}. ${r.note}` : r.why;
    const shellRun = r.kind === "shell";
    // A script's first line of output (its summary) stands where an agent's report would.
    const out = shellRun && r.summary && r.closed ? r.summary : "";
    // Opened, the report shows whole below: the line says why it ran.
    const sub = opened || st.quiet ? why : st.word === "running" ? `Running since ${clock(r.at)}  ·  ${r.why}` : out || said || why;
    const act = (id, text, action, tip, solid) => {
      let el = div().id(id).h(24).px(9).flex().flex_none().items_center().rounded(6).text_size(11.5).cursor_pointer().tooltip(tip).on_mouse_down("left", (_e, cx) => cx.stop_propagation());
      el = solid ? el.bg(t.solid).text_color(t.solid_foreground).font_medium().hover((x) => x.opacity(0.88))
        : el.border_1().border_color(t.input).text_color(t.muted).hover((x) => x.bg(t.hover).text_color(t.foreground));
      return el.on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(text);
    };
    const key = own ? keyOf(own) : null;
    // With helpers, the line that folds them sits under its own, in its highlight.
    const folds = under.length > 0 && Boolean(key);
    let shell = (folds ? v_flex().pt(4).pb(6) : h_flex().h(st.quiet ? 38 : 46).gap(10).items_center())
      .id(`run-${r.id}`).px(8).flex_none().rounded(7).cursor_pointer();
    if (!opened) {
      if (this.hiKey === `run:${r.id}`) shell = shell.bg(t.selected);
      shell = shell.hover((x) => x.bg(t.hover));
    }
    shell = shell.on_click((_e, cx) => this.toggleRun(r, s, cx));
    const tip = runTip(st, r.kind);
    const fill = (el) => {
      let nameEl = div().id(`rn-${r.id}`);
      nameEl = tight ? nameEl.min_w(0) : nameEl.flex_none();
      nameEl = nameEl.max_w(320).truncate().text_color(st.quiet ? t.muted : t.foreground).text_size(st.quiet ? 12 : 13).tooltip(r.name).child(r.name);
      let headRow = h_flex().min_w(0).gap(7).items_center().child(nameEl);
      // A script's run: the shell it ran with, as a quiet tag.
      if (shellRun && !st.quiet) headRow = headRow.child(div().flex_none().px(6).h(17).flex().items_center().rounded(5).bg(t.selected).text_size(10.5).text_color(t.accent).child(r.shell || "sh"));
      if (wsName) headRow = headRow.child(div().id(`rw-${r.id}`).flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).tooltip(wsName).child(wsName));
      let subEl = div().id(`rs-${r.id}`).truncate().text_size(11.5).text_color((said && sub === said) || (out && sub === out) ? t.muted : t.dim);
      if (sub) subEl = subEl.tooltip(sub);
      if (out && sub === out) subEl = subEl.font_family("JetBrains Mono");
      let stEl = div().id(`rst-${r.id}`).flex_none().text_size(11.5).text_color(t[st.tone] ?? t.dim);
      if (tip) stEl = stEl.tooltip(tip);
      let actBox = h_flex();
      if (!tight) actBox = actBox.w(80);
      actBox = actBox.flex_none().gap(6).justify_end();
      if (st.open) actBox = actBox.child(act(`rgo-${r.id}`, "Go to", () => this.goToRun(r), "Show its tab", st.word === "needs you"));
      else {
        // A script's run that ended: Run again (opened, it's below with the log instead).
        if (shellRun && !opened && st.ran !== false && st.word !== "running" && st.word !== "queued" && autosOn) actBox = actBox.child(act(`rag-${r.id}`, "Run again", () => this.runAgain(r), "Run its script again now"));
        if (at) actBox = actBox.child(act(`rgo-${r.id}`, "Go to", () => this.goTo(at), `Its conversation is open in ${at} now`));
        else if (own && !own.gone) {
          if (this.starting === key) actBox = actBox.child(div().text_size(11.5).text_color(t.dim).child("Starting…"));
          else actBox = actBox.child(act(`rre-${r.id}`, "Resume", (cx) => this.resume(own, cx),
            r.conv ? "Continue its conversation in a new tab, in the folder it ran in" : "Continue the conversation that ran in its folder then, in a new tab"));
        }
      }
      return el
        .child(svg(shellRun ? "mods/workspace-chrome/terminal.svg" : "mods/ws-automations/automations.svg").size(st.quiet ? 13 : 15).flex_none()
          .text_color(st.quiet ? t.dim : st.tone === "blocked" ? t.blocked : t.muted))
        .child(v_flex().flex_1().min_w(0).gap(2).child(headRow).child(subEl.child(sub)))
        .child(stEl.child(st.word))
        .child(div().w(30).flex_none().text_size(11.5).text_color(t.dim).child(ago(r.at, now)))
        .child(actBox);
    };
    if (!folds) return fill(shell);
    return shell.child(fill(h_flex().h(38).gap(10).items_center()))
      .child(this.foldLine(`rf-${r.id}`, key, under, this.unfolded.has(key), 25, t, "Show the conversations its run started"));
  }

  // Under an opened run, inside its highlight: what its agent said last, whole (read with
  // scan.js --said when the row had only its start), when it ran and for how long, its
  // check, its folder, and a way into the automation.
  runDetails(r, st, s, t, now) {
    const line = (label, value) => h_flex().gap(10).items_start()
      .child(div().w(84).flex_none().text_color(t.dim).child(label))
      .child(typeof value === "string" ? div().flex_1().min_w(0).text_color(t.muted).child(value) : value);
    const found = Boolean(s) && !s.stub;
    const whole = found && s.file ? this.reports.get(s.file) : null;
    const reading = whole === "reading";
    const said = whole && !reading && whole.said ? whole.said : found ? s.said ?? null : null;
    const cut = found && s.saidMore && !(whole && !reading && whole.said);
    // A report's paragraphs and list items as lines of their own, at most REPORT_LINES.
    const paras = said ? said.split("\n") : [];
    // A line that names a path that's there (linkRun()) is drawn as Markdown, its paths as links
    // that open in Files (with Cmd or Ctrl held, in the file manager); every other line stays plain text.
    const lk = this.links.get(r.id) ?? null, urls = [];
    const linkOf = (raw, at) => { const f = lk.found.get(raw); if (!f) return null; urls.push({ ...f, line: at }); return `${LINK}${urls.length - 1}`; };
    const para = (p, i) => {
      if (!p.trim()) return div().h(5);
      const md = lk?.found.size ? linkedLine(p, linkOf) : null;
      return md ? div().on_mouse_down("left", (e) => { this.linkMods = e?.modifiers ?? null; }).child(TextView.markdown(`rp-${r.id}-${i}-${wordOf(md)}`, md).scrollable(false).on_link_click((url, cx) => this.openLink(r, urls, url, r.folder, cx))) : div().child(p);
    };
    const awayAt = this.awayOpen?.id === r.id ? this.awayOpen.at : null;
    const report = v_flex().flex_1().min_w(0).gap(2).text_color(t.foreground)
      .children(paras.slice(0, REPORT_LINES).map(para))
      .when(paras.length > REPORT_LINES || cut, (el) => el.child(div().text_color(t.dim).child(reading ? "Reading the rest…" : paras.length > REPORT_LINES ? "… the rest is in its conversation" : "…")))
      .when(awayAt === "report", (el) => el.child(div().text_color(t.muted).child("Show the sidebar to open it")));
    // Its folder, which opens in Files while it's there (plain words until that's known, and when it's gone).
    const folderLine = h_flex().flex_1().min_w(0).gap(10).items_start()
      .child(lk?.folder ? this.pathLink(`rfo-${r.id}`, tilde(r.folder), t, (cx, mods) => this.openPath(r.id, "folder", { path: r.folder, isDir: true }, cx, mods))
        : div().min_w(0).text_color(t.muted).child(`${tilde(r.folder)}${lk?.folder === false ? "  ·  gone" : ""}`))
      .when(awayAt === "folder", (el) => el.child(div().flex_none().text_color(t.muted).child("Show the sidebar to open it")));
    // Its buttons: Run again (the one solid button for a script's run), Investigate (a run that ended badly),
    // Open log in Files, Open the automation, Copy report.
    const btn = (id, text, tip, action, solid) => div().id(id).h(24).px(9).flex().flex_none().items_center().rounded(6).text_size(11.5).cursor_pointer()
      .when(solid, (el) => el.bg(t.solid).text_color(t.solid_foreground).font_medium().hover((x) => x.opacity(0.88)))
      .when(!solid, (el) => el.border_1().border_color(t.input).text_color(t.muted).hover((x) => x.bg(t.hover).text_color(t.foreground)))
      .tooltip(tip).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(text);
    const shellRun = r.kind === "shell";
    const ended = st.word !== "running" && st.word !== "queued" && !st.open;
    const automation = btn(`rau-${r.id}`, "Open the automation", `Open ${r.name} in Automations`, (cx) => this.openAutomation(r, cx), false);
    const again = btn(`rra-${r.id}`, "Run again", shellRun ? "Run its script again now" : "Start it again now, in a new tab", () => this.runAgain(r), shellRun);
    const investigateBtn = btn(`riv-${r.id}`, "Investigate", "Start a reviewer that says why it failed, changing nothing", (cx) => this.investigate(r, cx, st.word), false);
    const logBtn = btn(`rlf-${r.id}`, "Open log in Files", "Its whole output, in Files", () => this.openLog(r), false);
    // The report as it shows above, on the clipboard: only once it's whole (not while the rest is
    // being read, nor when only its start is known), so what's copied is all of it.
    const whole_ = Boolean(said) && !reading && !cut;
    const copyBtn = btn(`rcr-${r.id}`, "Copy report", "Put what it said on the clipboard", (cx) => this.copyText("report", said, cx), false);
    // A script's output: its log file's first lines, as it printed them.
    const log = shellRun ? this.shellLogs.get(r.id) : null;
    const logLines = log && log !== "reading" && log.text ? log.text.replace(/\n+$/, "").split("\n") : [];
    const output = !shellRun || !r.logFile ? null
      : log === "reading" || !log ? div().text_color(t.dim).child("Reading its log…")
      : log.error ? div().text_color(t.dim).child(log.error)
      : v_flex().flex_1().min_w(0).px(10).py(8).rounded(6).bg(t.background).font_family("JetBrains Mono").text_size(11.5).text_color(t.foreground)
        .children(logLines.slice(0, LOG_LINES).map((p) => div().truncate().child(p || " ")))
        .when(logLines.length > LOG_LINES, (el) => el.child(div().text_color(t.dim).child("… open log in Files for full output")));
    return v_flex().pl(33).pr(8).pt(2).pb(12).gap(7).text_size(12)
      .when(Boolean(said), (el) => el.child(line(st.word === "needs you" ? "It asked" : st.word === "no outcome" ? "It ended on" : "It said", report)))
      .when(Boolean(output), (el) => el.child(line("Output", output)))
      .when(shellRun && !r.logFile && Boolean(r.closed), (el) => el.child(line("Output", r.summary || "It printed nothing.")))
      .child(line(r.status === "started" || r.status === "running" ? "Ran" : "When", ranText(r, st, s, now)))
      .when(Boolean(r.cmd), (el) => el.child(line("Check", r.cmd)))
      .when(Boolean(r.folder), (el) => el.child(line("Folder", folderLine)))
      .when(featureOn("automations"), (el) => el.child(h_flex().gap(8).child(div().w(84).flex_none())
        .when(ended && (shellRun || st.ran !== false), (el) => el.child(again))
        .when(investigable(st, r), (el) => el.child(investigateBtn))
        .when(shellRun && Boolean(r.logFile), (el) => el.child(logBtn))
        .child(automation)
        .when(whole_, (el) => el.child(copyBtn))
        .when(this.away === r.id, (el) => el.child(div().text_color(t.muted).child("Show the sidebar to do this")))))
      // Automations switched off: a script's log, which the output's last line points to, is still one
      // press away, and a report can still be copied.
      .when(!featureOn("automations") && ((shellRun && Boolean(r.logFile)) || whole_), (el) => el.child(h_flex().gap(8).child(div().w(84).flex_none())
        .when(shellRun && Boolean(r.logFile), (el) => el.child(logBtn))
        .when(whole_, (el) => el.child(copyBtn))));
  }

  // Under an opened row, inside its highlight (item()): what was asked first and last,
  // where and when, the command Resume runs, and two of its menu's items as buttons, as a
  // run's (Copy conversation id; Wipe… where the menu offers it; a sub-agent, Copy alone).
  // `maybe`: a terminal only guessed to hold it (row()).
  details(s, at, t, depth = 0, maybe = null) {
    const a = this.agent(s.provider);
    const argv = resumeArgv(s, a?.run) ?? [];
    const quote = (w) => (/^[A-Za-z0-9_\/.:=@%+-]+$/.test(w) ? w : `'${w.replace(/'/g, "'\\''")}'`);
    const line = (label, text) => h_flex().gap(10).items_start()
      .child(div().w(84).flex_none().text_color(t.dim).child(label))
      .child(div().flex_1().min_w(0).text_color(t.muted).child(text));
    const started = s.helper ? [s.helper.name && `as ${s.helper.name}`, s.helper.preset && `(${s.helper.preset})`].filter(Boolean).join(" ") : "";
    const parent = s.parent ? this.rows.find((x) => keyOf(x) === s.parent) : null;
    const command = argv.map((w) => (quote(w) === w ? tilde(w) : quote(w))).join(" "); // as shown
    // What its Copy takes: the command after a cd to its folder, so it resumes wherever it's pasted.
    const pasted = pasteLine(s.cwd, command, window()?.platform);
    // Quiet bordered, as a run's buttons; `danger`: the text in the delete colour.
    // A tooltip stays up over what its button opened (Wipe…'s dialog): `tipOff` drops it from the
    // click until the pointer leaves the button.
    const btn = (id, text, tip, action, danger) => div().id(id).h(24).px(9).flex().flex_none().items_center().rounded(6).text_size(11.5).cursor_pointer()
      .border_1().border_color(t.input).text_color(danger ? t.blocked : t.muted)
      .hover((x) => x.bg(t.hover).text_color(danger ? t.blocked : t.foreground))
      .when(this.tipOff !== id, (el) => el.tooltip(tip))
      .on_hover((over, cx) => { if (!over && this.tipOff === id) { this.tipOff = null; cx.notify(); } })
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); }).child(text);
    const agentWords = agentLine(a?.name || PROVIDERS[s.provider]?.name || "", s.model, presetOf(s) || s.helper?.preset || "");
    const said = saidStart(s);
    return v_flex().pl((s.readonly ? 31 : 34) + indent(depth)).pr(8).pt(2).pb(12).gap(7).text_size(12)
      .when(Boolean(agentWords), (el) => el.child(line("Agent", agentWords)))
      .when(Boolean(s.parent), (el) => el.child(line(s.readonly ? "Sub-agent of" : "Started by", `${parent ? `“${titleOf(parent)}”` : this.startedBy(s).replace(/^started by /, "")}${started ? `  ${started}` : ""}`)))
      .when(Boolean(s.first), (el) => el.child(line("First asked", s.first)))
      .when(Boolean(s.last), (el) => el.child(line("Last asked", s.last)))
      .when(Boolean(said), (el) => el.child(h_flex().gap(10).items_start()
        .child(div().w(84).flex_none().text_color(t.dim).child("It said"))
        .child(div().flex_1().min_w(0).text_color(t.foreground).child(said))))
      // Its folder opens in Files while it's there; its branch stays words.
      .child(s.gone || !s.cwd ? line("Folder", `${tilde(s.cwd)}${s.branch ? `  (${s.branch})` : ""}${s.gone ? "  ·  gone" : ""}`)
        : h_flex().gap(10).items_start().child(div().w(84).flex_none().text_color(t.dim).child("Folder"))
          .child(h_flex().flex_1().min_w(0).gap(10).items_start()
            .child(this.pathLink(`cfo-${keyOf(s)}`, tilde(s.cwd), t, (cx, mods) => this.openPath(keyOf(s), "folder", { path: s.cwd, isDir: true }, cx, mods)))
            .when(Boolean(s.branch), (el) => el.child(div().flex_none().text_color(t.muted).child(`(${s.branch})`)))
            .when(this.awayOpen?.id === keyOf(s), (el) => el.child(div().flex_none().text_color(t.muted).child("Show the sidebar to open it")))))
      .child(line("When", span(s.started, s.updated)))
      .when(s.context != null && featureOn("numbers"), (el) => el.child(line("Context", `${tokens(s.context)} tokens at the end`)))
      .when(s.compactions > 0 && featureOn("numbers"), (el) => el.child(h_flex().gap(10).items_start()
        .child(div().w(84).flex_none().text_color(t.dim).child("Compacted"))
        .child(v_flex().flex_1().min_w(0).gap(3).text_color(t.muted)
          .children([...(s.compacted ?? [])].reverse().slice(0, 5).map((c) => div().child(compactionText(c))))
          .when(s.compactions > Math.min(5, s.compacted?.length ?? 0), (el) => el.child(div().text_color(t.dim)
            .child(`${s.compactions === 1 ? "Once" : `${s.compactions} times`} in all`))))))
      .when(featureOn("numbers"), (el) => el.child(this.numbersTable(s, t)))
      .when(Boolean(at), (el) => el.child(line("Open in", this.termPlace(at))))
      .when(!s.gone && !at && !s.readonly, (el) => el.child(line("Resume runs", command)
        .child(div().id(`hcc-${keyOf(s)}`).h(20).px(7).flex().flex_none().items_center().rounded(6).text_size(11.5).cursor_pointer()
          .border_1().border_color(t.input).text_color(t.muted).hover((x) => x.bg(t.hover).text_color(t.foreground))
          .tooltip("Put the command on the clipboard, with a cd to its folder first")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { cx.stop_propagation(); this.copyText("command", pasted, cx); }).child("Copy"))))
      .child(h_flex().gap(8).child(div().w(84).flex_none())
        .when(featureOn("numbers") && Boolean(this.numsOf(s)), (el) => el.child(btn(`hcn-${keyOf(s)}`, "Copy numbers", "Put its numbers on the clipboard as a Markdown table", (cx) => this.copyText("numbers", numbersMarkdown(s, this.numsOf(s)), cx), false)))
        .child(btn(`hcp-${keyOf(s)}`, "Copy conversation id", "Put its id on the clipboard", (cx) => this.copyId(s.id, cx), false))
        .when(!s.readonly && this.canWipe(s, at, maybe), (el) => el.child(btn(`hwp-${keyOf(s)}`, "Wipe…", "Move its files to the Trash; asks first", (cx) => { this.tipOff = `hwp-${keyOf(s)}`; cx.notify(); if (s.provider === "antigravity") return this.agyWipeFrom(s, at, maybe, cx); this.openWipe(this.menuFacts(s, at, maybe)); }, true))));
  }

  // --- The right-click menu and the Wipe dialog ---

  // A popup or dialog of its own (props histMenu / wipe): nothing of the list.
  initOverlay(p, cx) {
    this.at = 0;
    this.pointerLast = pointKey(p.pointer);
    this.busy = false;
    this.error = null;
    this.refused = null; // the single Wipe's "what stands in the way changed" (drawn under the lines it points to)
    this.hint = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.openedAt = Date.now(); // a press on Wipe this soon doesn't count (tooSoon())
    if (p.wipe || p.wipeMany) {
      this.checks = null;
      if (checking()) return;
      // It looks at once, then again every few seconds while it's open (wipeLooksAgain()). The first
      // look starts from the dialog's own timer, not here: opened from the right-click menu, which
      // closes as it opens this, init runs inside the menu's call, and async work begun here past
      // a plain await becomes the menu's and is dropped when the menu goes.
      this.looking = false;
      this.lookedAt = 0;
      cx.timer.after(1, (cx) => this.look(cx));
      cx.timer.every(1000, (cx) => { if (wipeLooksAgain({ busy: this.busy, looking: this.looking, started: this.lookStarted, last: this.lookedAt, now: Date.now() })) this.look(cx); });
    }
  }

  // One look at what stands in the way of the Wipe (checkWipe()), in a task of its own. Numbered:
  // one that came back after a newer one began (it was taken as lost, wipeLooksAgain()) doesn't end
  // the newer one.
  look(cx) {
    const n = this.lookN = (this.lookN ?? 0) + 1;
    this.looking = true;
    this.lookStarted = Date.now();
    cx.spawn(async (cx) => {
      try { await this.checkWipe(cx); } finally { if (n === this.lookN) { this.looking = false; this.lookedAt = Date.now(); } }
    });
  }

  // Wipe N… under the list: one dialog for the ticked rows (wipeManyDialog()), which checks each.
  openWipeMany() {
    const items = [...this.ticked.values()].map(({ s, at, maybe }) => this.menuFacts(s, at, maybe));
    if (!items.length) return;
    openOverlay({ mod: "ws-history", kind: "dialog", modal: true, width: 480, height: wipeManyHeight(items.length),
      props: { wipeMany: { from: this.me, rows: items.map((i) => i.row), helpers: items.reduce((n, i) => n + i.direct.length, 0), core: this.core } } });
  }

  // What a row's menu and its Wipe need, worked out here where the list is: the row, the
  // terminal it's open in, the helpers under it, and which terminals hold what.
  // `maybe`: a terminal only guessed to hold it (its menu offers both Go to and Resume).
  menuFacts(s, at, maybe = null) {
    const f = this.forestNow();
    const lean = (x) => ({ provider: x.provider, id: x.id, file: x.file ?? null, cwd: x.cwd, title: titleOf(x), name: x.helper?.name || "", terminal: x.terminal ?? null, gone: Boolean(x.gone), readonly: Boolean(x.readonly), via: x.via ?? "" });
    return { from: this.me, key: keyOf(s), row: lean(s), at, maybe, gone: Boolean(s.gone), readonly: Boolean(s.readonly), wipe: this.canWipe(s, at, maybe), agy: s.provider === "antigravity",
      compare: featureOn("numbers") && Boolean(this.numsOf(s)),
      helpers: helpersOf(f, s).map(lean), direct: (f.kids.get(keyOf(s)) ?? []).filter((x) => !x.readonly).map(lean), core: this.core };
  }

  // Whether Wipe can be offered: its agent's files are known (Antigravity's, behind its
  // experiment; which terminal holds it is read when Wipe is asked for, agyHoldOf()).
  canWipe(s, at, maybe = null) {
    const agyOn = shared("workspaces.settings")?.experimental?.[AGY_WIPE] === true;
    return WIPES.has(s.provider) ? wipeTargets({ kind: s.provider, session: s.id, file: s.file }).length > 0
      : s.provider === "antigravity" && agyOn && Boolean(s.file);
  }

  // Which Herdr terminal holds an Antigravity conversation (treefacts.js agyHold()): each live
  // Antigravity terminal's processes (hc get, 3 s at most each) and the launcher's note for it,
  // every process with what it runs, and who has its presence lock (AGY_HOLD). `guess`: the
  // terminal the list only guesses holds it.
  async agyHoldOf(s, guess = null) {
    const core = /^[A-Za-z0-9._-]+$/.test(this.core ?? "") ? this.core : "default";
    const terms = [];
    for (const t of liveTerms().filter((x) => x.program === "antigravity")) {
      const got = await exec("hc", ["get", t.address, "--json"], { timeout: 3000 }).catch(() => null);
      let j = null;
      try { j = JSON.parse(got?.stdout ?? ""); } catch { j = null; }
      const notePath = `${home()}/.herdr/resume/${core}/${t.address}.session`;
      const note = String(await readTextFile(notePath).catch(() => "")).split("\n")[0].trim() || null;
      const num = (v) => (v != null && /^\d+$/.test(String(v)) ? String(v) : null);
      terms.push({ address: t.address, pid: num(j?.pid), fg: num(j?.foreground?.pid), fgArgs: (j?.foreground?.argv ?? []).join(" "), note, notePath });
    }
    const dir = agyDir({ session: s.id, file: s.file });
    const lock = dir ? `${dir}/presence/${s.id}.lock` : "";
    const r = await exec("sh", ["-c", AGY_HOLD, "sh", lock, ...terms.flatMap((t) => [t.address, t.fg ?? t.pid ?? "", t.notePath])], { timeout: 15000 }).catch(() => null);
    const part = {};
    let at = null;
    for (const l of String(r?.stdout ?? "").split("\n")) {
      if (l.startsWith("#")) { at = l.slice(1); part[at] = []; continue; }
      if (at && l.trim()) part[at].push(l);
    }
    const args = new Map((part.args ?? []).map((l) => /^\s*(\d+)\s(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2].trim()]));
    const procs = (part.procs ?? []).map((l) => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter(Boolean)
      .map((m) => ({ pid: m[1], ppid: m[2], pgid: m[3], comm: m[4].trim(), args: args.get(m[1]) ?? "" }));
    const lsof = (part.holders ?? [])[0] === "lsof";
    const holders = (part.holders ?? []).slice(lsof ? 1 : 0).map((l) => l.trim()).filter((l) => /^\d+$/.test(l));
    for (const l of part.terms ?? []) {
      const [address, mtime, lstart] = l.split("\t");
      const t = terms.find((x) => x.address === address);
      if (t) { t.notedAt = Number(mtime) * 1000 || 0; t.started = Date.parse(String(lstart ?? "").trim()) || 0; }
    }
    return agyHold({ id: s.id, terms, procs, holders, lsof, guess });
  }

  // `pointer`: where the right-click was (window points), where the menu's pointer rule starts (pointerRow()).
  // An Antigravity conversation's menu waits for agyHoldOf(), so it offers Wipe (with the terminal it
  // closes first) or says in Wipe's place why it can't.
  openMenu(s, at, maybe = null, pointer = null, cx = null) {
    const menu = this.menuFacts(s, at, maybe);
    const show = (m) => openOverlay({ mod: "ws-history", kind: "popup", width: 220, height: menuHeight(historyMenu(m)), props: { histMenu: m, pointer } });
    if (!menu.agy || !menu.wipe || !cx) return show(menu);
    cx.spawn(async () => {
      const hold = await this.agyHoldOf(s, at ?? maybe).catch(() => ({ state: "maybe", why: "Can't wipe: which terminal has it couldn't be read" }));
      show({ ...menu, hold, why: hold.why || null });
    });
  }

  // The opened row's Wipe… for Antigravity: who holds it first; the dialog, or a toast that says why not.
  agyWipeFrom(s, at, maybe, cx) {
    cx.spawn(async () => {
      const hold = await this.agyHoldOf(s, at ?? maybe).catch(() => ({ state: "maybe", why: "Can't wipe: which terminal has it couldn't be read" }));
      if (hold.why) return notify({ title: "Can't wipe it now", body: hold.why.replace(/^Can't wipe: /, ""), level: "info" });
      this.openWipe({ ...this.menuFacts(s, at, maybe), hold });
    });
  }

  // Copy conversation id (the menu's and the opened row's button): a toast says how it went;
  // `after`, once it has (the menu closes then: its tasks end when it does).
  copyId(id, cx, after = null) {
    return this.copyText("id", id, cx, after);
  }

  // Puts `text` on the clipboard (COPY) and says so in a toast (copyWords(): `kind` "id",
  // "command" or "report"): Copy conversation id, the resume command's Copy, a run's Copy report.
  copyText(kind, text, cx, after = null) {
    const w = copyWords(kind, text);
    return cx.spawn(async () => {
      const r = await exec("sh", ["-c", COPY, "sh", text]).catch((e) => ({ code: 1, stderr: message(e) }));
      if (r?.code !== 0) notify({ title: w.fail, body: String(r?.stderr ?? "").trim() || "it didn't say why", level: "error" });
      else notify({ title: w.ok, body: w.body, level: "success", timeout: 2500 });
      after?.();
    });
  }

  // Wipe (the menu's and the opened row's button): its dialog, or the Agents list's for
  // Antigravity. `f`: menuFacts().
  openWipe(f) {
    if (f.agy) {
      // The Agents list's Wipe, as it does it (agywipe.js): with the terminal that holds it
      // (f.hold, agyHold() "exact") filled in as the Agents row passes it, so it closes that
      // first; with none for a conversation no terminal holds.
      const h = f.hold?.state === "exact" ? f.hold : null;
      const pane = h ? panes().find((q) => q.terminal === h.address) ?? null : null;
      const space = pane ? spaces().find((sp) => (sp.tabs ?? []).some((tb) => tb.id === pane.tab))?.id ?? null : null;
      const all = terminals();
      const term = h ? all.find((x) => x.address === h.address) : null;
      const state = (x) => (typeof x?.status === "string" ? x.status : x?.status?.state ?? null);
      const under = h ? liveUnder(h.address, all).map((u) => all.find((x) => x.address === u.address) ?? u) : [];
      const wipeHelpers = { count: under.length, working: under.filter((x) => state(x) === "working").length, blocked: under.filter((x) => state(x) === "blocked").length };
      setShared(ACT, { from: f.from, key: f.key, action: "rescan", at: Date.now() });
      return openOverlay({ mod: "ws-agents", kind: "dialog", modal: true, width: 480, height: 410, props: { wipe: {
        address: h?.address ?? null, name: f.row.title, pane: pane?.pane ?? null, tab: pane?.tab ?? null, space, status: h ? state(pane) ?? state(term) : null,
        kind: "agy", remote: false, session: f.row.id, file: f.row.file, cwd: f.row.cwd, cmd: null, agyWipe: true, agyFresh: true,
        pid: h?.pid ? Number(h.pid) : null, wipeHelpers } } });
    }
    return openOverlay({ mod: "ws-history", kind: "dialog", modal: true, width: 480, height: wipeHeight(f), props: { wipe: f } });
  }

  // What the menu asked this History for (shared ACT): it can resume, the popup can't.
  menuAct(asked, cx) {
    if (asked.action === "rescan") { const now = Date.now(); this.rescans = [now + 4000, now + 15000, now + 45000]; return; }
    if (asked.action === "compare") return this.startPick(asked.key, cx);
    const s = this.rows.find((x) => keyOf(x) === asked.key);
    if (!s) return;
    if (asked.action === "goto" && asked.terminal) return this.goTo(asked.terminal);
    if (asked.action === "resume") this.act(s, openAt(liveOf(this.ownRows(), liveTerms(), shared(RESUMED) ?? {}), keyOf(s)).at, cx);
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

  menuView(t) {
    const f = props().histMenu;
    const items = historyMenu(f);
    // Esc (and Cmd/Ctrl+W) reach a popup as Herdr's actions, never as keys: Herdr closes it,
    // except while Copy runs (`busy`), whose task ends when the popup does: claimed then, to wait.
    const wait = (_e, cx) => cx.stop_propagation();
    return v_flex().id("hist-menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .when(this.busy, (el) => el.on_action("overlay.close", wait).on_action("tab.close", wait).on_action("pane.close", wait))
      .on_key_down((e, cx) => {
        // ↑ ↓ pass over a row that only says why (`off`).
        const step = (d) => { for (let n = 0; n < items.length; n++) { this.at = (this.at + d + items.length) % items.length; if (!items[this.at].off) break; } };
        if (e.key === "down") step(1);
        else if (e.key === "up") step(-1);
        else if (e.key === "enter") return this.pick(items[this.at], cx);
        // Esc never comes here: Herdr's Esc is the action overlay.close (above).
        else return;
        cx.notify();
      })
      .child(div().id("hm-title").px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().tooltip(f.row.name ? `${f.row.name} · ${f.row.title}` : f.row.title).child(f.row.name ? `${f.row.name} · ${f.row.title}` : f.row.title))
      .children(items.map((it, i) => v_flex()
        .when(Boolean(it.sep), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
        .child(h_flex().id(`hm-${it.id}`).h(31).px(8).gap(9).rounded(7).items_center()
          .text_color(it.off ? t.dim : it.danger ? t.blocked : t.foreground)
          .when(i === this.at, (el) => el.bg(t.selected))
          // The pointer moves the keys' row too (pointerRow()), so it is the one row lit (no hover fill
          // of its own: a menu opened under a resting pointer would show two), and Enter runs it.
          .on_mouse_move((e, cx) => { if (!it.off) this.pointerRow(i, e, cx); })
          .when(Boolean(it.off), (el) => el.tooltip(it.label))
          .on_click((_e, cx) => this.pick(it, cx))
          .child(svg(it.icon).size(14).flex_none().text_color(it.off ? t.dim : it.danger ? t.blocked : t.muted))
          .child(div().flex_1().min_w(0).truncate().child(it.label))
          .when(Boolean(it.hint), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(it.hint))))));
  }

  // A menu item. Resume and Go to are the History's it was opened from (shared ACT);
  // Copy runs here and the popup closes after (its tasks end when it does); Wipe opens
  // its dialog, or the Agents list's for Antigravity.
  pick(it, cx) {
    const p = props();
    const f = p.histMenu;
    const done = () => closeOverlay(p.overlay);
    if (!it || it.off || this.busy) return;
    switch (it.id) {
      case "resume":
      case "goto":
        setShared(ACT, { from: f.from, key: f.key, action: it.id, terminal: f.at ?? f.maybe ?? null, at: Date.now() });
        return done();
      case "copy": {
        this.busy = true;
        cx.notify(); // drawn again, so the popup claims Esc while it copies
        return this.copyId(f.row.id, cx, done);
      }
      case "compare":
        setShared(ACT, { from: f.from, key: f.key, action: "compare", at: Date.now() });
        return done();
      case "wipe":
        done();
        return this.openWipe(f);
    }
  }

  // What stands in the way of wiping each conversation the dialog could take (treefacts.js
  // wipeCheck()), read fresh. For each live terminal running that agent, which conversation
  // it holds (holdState()): Claude's .session note and its status line's stats note
  // (~/.herdr/resume/<core>/<t>.session, ~/.herdr/agents/<core>/<t>.json), Pi's stats note,
  // History's own resume claim; folders by real path; when each transcript was last written;
  // and the live helpers hc ends with a terminal that's closed (`ends`).
  async checkWipe(cx) {
    const p = props();
    const f = p.wipe ?? p.wipeMany; // the single Wipe (the row and its helpers) or the one for several (its rows)
    const all = (p.wipe ? [f.row, ...f.helpers] : f.rows).filter((x) => WIPES.has(x.provider));
    const files = all.map((x) => x.file).filter(Boolean);
    const terms = liveTerms();
    const w = await exec("sh", ["-c", WRITTEN, "sh", ...files], { timeout: 10000 }).catch(() => null);
    let now = Date.now();
    const written = new Map();
    for (const l of String(w?.stdout ?? "").split("\n")) {
      const i = l.indexOf("\t");
      if (i < 0) continue;
      const n = Number(l.slice(0, i)) * 1000, rest = l.slice(i + 1);
      if (!Number.isFinite(n)) { if (l.startsWith("now\t")) now = Number(rest) * 1000 || now; continue; }
      written.set(rest, n);
    }
    const dirs = [...new Set([...all.map((x) => x.cwd), ...terms.map((x) => x.cwd)].filter(Boolean))];
    const rp = dirs.length ? await exec("sh", ["-c", REAL, "sh", ...dirs], { timeout: 10000 }).catch(() => null) : null;
    const reals = String(rp?.stdout ?? "").split("\n");
    const real = new Map(dirs.map((d, i) => [d, rp?.code === 0 && reals[i] ? reals[i] : d]));
    const core = /^[A-Za-z0-9._-]+$/.test(f.core ?? "") ? f.core : "default";
    const claims = Object.entries(shared(RESUMED) ?? {});
    const idOf = (v) => (typeof v === "string" && /^[0-9A-Za-z-]+$/.test(v) ? v : null);
    // Every running Claude, by Claude's own record (pid reused by another program: left out).
    const procs = new Map(); // session id -> pids
    const ran = await exec("sh", ["-c", RUNNING, "sh", `${home()}/.claude/sessions`], { timeout: 10000 }).catch(() => null);
    const norm = (x) => String(x ?? "").replace(/\s+/g, " ").trim();
    for (const l of String(ran?.stdout ?? "").split("\n")) {
      const [pid, started, json] = l.split("\t");
      let j = null;
      try { j = JSON.parse(json ?? ""); } catch { j = null; }
      const sid = idOf(j?.sessionId);
      if (!sid || (j.procStart && norm(j.procStart) !== norm(started))) continue;
      if (!procs.has(sid)) procs.set(sid, []);
      procs.get(sid).push(Number(pid));
    }
    // Each Claude or Pi terminal: the program running there now (hc's foreground pid, 3 s
    // at most), and what's noted for it.
    const facts = new Map();
    for (const term of terms) {
      if (term.program !== "claude" && term.program !== "pi") continue;
      const got = await exec("hc", ["get", term.address, "--json"], { timeout: 3000 }).catch(() => null);
      let pid = null;
      try { pid = JSON.parse(got?.stdout ?? "")?.foreground?.pid ?? null; } catch { pid = null; }
      let note = null, stats = null, statsPid = null, running = null;
      if (term.program === "claude") {
        note = idOf(String(await readTextFile(`${home()}/.herdr/resume/${core}/${term.address}.session`).catch(() => "")).split("\n")[0].trim());
        if (pid) { try { running = idOf(JSON.parse(await readTextFile(`${home()}/.claude/sessions/${pid}.json`))?.sessionId); } catch { running = null; } }
      }
      try {
        const j = JSON.parse(await readTextFile(`${home()}/.herdr/agents/${core}/${term.address}.json`));
        stats = idOf(j?.status?.session_id);
        statsPid = j?.pid ?? null;
      } catch { stats = null; }
      facts.set(term.address, { pid, note, stats, statsPid, running, claims: claims.filter(([, a]) => a === term.address).map(([k]) => k) });
    }
    const everyone = terminals();
    const checks = new Map();
    let gone = false;
    for (const x of all) {
      const k = `${x.provider}/${x.id}`;
      const program = PROVIDERS[x.provider]?.program;
      let open = null;
      const maybe = [], others = [];
      for (const term of terms) {
        if (term.program !== program) continue;
        const h = facts.get(term.address) ?? {};
        const claim = (h.claims ?? []).includes(k) ? x.id : null;
        const st = holdState(x.provider, x.id, { pid: h.pid, running: h.running, note: h.note, stats: h.stats, statsPid: h.statsPid, claim });
        if (st === "exact") open = term.address; // wherever its folder is now
        else if (st === "maybe") maybe.push(term.address);
        else if (st === "unknown" && (real.get(term.cwd) ?? term.cwd) === (real.get(x.cwd) ?? x.cwd)) others.push(term.address);
      }
      // A running Claude with it open that isn't the one in `open`.
      const mine = open ? facts.get(open)?.pid : null;
      const outside = x.provider === "claude" ? (procs.get(x.id) ?? []).filter((p) => String(p) !== String(mine)) : [];
      const missing = Boolean(x.file) && w?.code === 0 && !written.has(x.file);
      if (missing) gone = true;
      const targets = wipeTargets({ kind: x.provider, session: x.id, file: x.file });
      const check = wipeCheck(x, { targets, open, maybe, others, procs: outside, missing, written: written.get(x.file) ?? null, now, name: PROVIDERS[x.provider]?.name, app: x.via === "app" });
      checks.set(k, { x, targets, ends: check.ok && check.close ? liveUnder(check.close, everyone) : [], ...check });
    }
    // Something here is gone already: every History reads again.
    if (gone && !this.toldGone) { this.toldGone = true; setShared(WIPED, { keys: shared(WIPED)?.keys ?? [], at: Date.now() }); }
    // What the dialog shows for each (drawnSigs()), and when that last changed: a press within
    // 500 ms of a change doesn't count, and an error from before it no longer says how things are.
    const sigs = drawnSigs(checks, all.map((x) => `${x.provider}/${x.id}`));
    if (sigsDiffer(this.drawn, sigs)) { this.changedAt = Date.now(); if (!this.busy) { this.error = null; this.refused = null; } }
    this.drawn = sigs;
    this.checks = checks;
    cx.notify();
    return checks;
  }

  // What Wipe all would end besides what it wipes: the live helpers under the terminals it
  // closes that aren't among them.
  allEnds(checks, keys) {
    const list = keys.map((k) => checks.get(k)).filter((x) => x?.ok);
    const closing = new Set(list.map((x) => x.close).filter(Boolean));
    const seen = new Set();
    return list.flatMap((x) => x.ends).filter((e) => !closing.has(e.address) && !seen.has(e.address) && seen.add(e.address));
  }

  wipeDialog(t) {
    const f = props().wipe;
    const c = this.checks?.get(f.key) ?? null;
    const wipeable = f.helpers.filter((x) => WIPES.has(x.provider));
    const helperChecks = wipeable.map((x) => this.checks?.get(`${x.provider}/${x.id}`)).filter(Boolean);
    const blockedHelper = helperChecks.find((x) => !x.ok);
    const who = (list) => list.map((e) => (e.name ? `${e.name} (${e.address})` : e.address)).join(", ");
    // Closing an open conversation's terminal ends its running helpers too (hc).
    const ends = c?.ok ? c.ends : [];
    const allEnds = this.checks ? this.allEnds(this.checks, [f.key, ...wipeable.map((x) => `${x.provider}/${x.id}`)]) : [];
    const opens = [c, ...helperChecks].filter((x) => x?.ok && x.close).length;
    const what = f.row.provider === "pi" ? "its session file" : "its transcript and what Claude keeps beside it";
    // danger: filled red; more: red words on the plain button (Wipe all, the bigger step, isn't the default).
    const button = (id, label, kind, action, off) => h_flex().id(id).h(32).px(14).items_center().rounded(8).border_1()
      .border_color(kind ? t.blocked : t.input).bg(kind === "danger" ? t.blocked : t.raised)
      .text_color(kind === "danger" ? "#ffffff" : kind === "more" ? t.blocked : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .when(this.busy || off, (el) => el.opacity(0.5)).hover((el) => el.opacity(0.88)).on_click(action).child(label);
    const line = (text, color, size = 11.5) => div().pt(8).text_size(size).text_color(color).child(text);
    // Esc, and Cmd/Ctrl+W, reach a dialog as Herdr's actions, never as keys: claimed here, so
    // they close it only when it isn't wiping (wipeClose()).
    const onClose = (_e, cx) => { cx.stop_propagation(); this.wipeClose(); };
    return v_flex().id("hist-wipe").track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13)
      .on_action("overlay.close", onClose)
      .on_action("tab.close", onClose)
      .on_action("pane.close", onClose)
      .on_key_down((e, cx) => this.wipeKey(e, cx))
      .child(h_flex().flex_none().items_center()
        .child(div().id("hist-wipe-title").flex_1().min_w(0).truncate().text_size(15).font_semibold().text_color(t.foreground).tooltip(f.row.title).child(`Wipe “${f.row.title}”?`))
        .child(this.closeX(t, "hist-wipe-close")))
      // What it says scrolls when it's more than the dialog holds; the buttons stay.
      .child(v_flex().id("hist-wipe-text").flex_1().min_h(0).overflow_y_scrollbar()
        .child(div().pt(12).text_color(t.muted).child(`Moves this conversation to the ${trashName()} (${what}), so History won't list it and it can't be resumed.${c?.ok && c.close ? openWords(c.close, liveTerms().find((x) => x.address === c.close)?.status ?? null) : ""}`))
        .when(f.helpers.length > 0, (el) => el.child(line(`${helperWords(f, wipeable.length)}${opens > (c?.close ? 1 : 0) ? " Wipe all closes the ones that are open." : ""}`, t.muted, 12)))
        .when(!this.checks && !this.error, (el) => el.child(line("Looking at what has it open…", t.dim)))
        .when(Boolean(c) && !c.ok && !this.error, (el) => el.child(line(`Can't wipe it now: ${c.why}`, t.blocked)))
        .when(ends.length > 0 && !this.error, (el) => el.child(line(`Closing ${c.close} would also end ${who(ends)}, still running. Wipe is possible once they're done${wipeable.length ? "; Wipe all wipes the ones History lists here too" : ""}.`, t.blocked)))
        .when(Boolean(blockedHelper) && c?.ok && !this.error, (el) => el.child(line(`Wipe all can't go on: ${blockedHelper.x.name || blockedHelper.x.title}: ${blockedHelper.why}`, t.muted)))
        .when(wipeable.length > 0 && allEnds.length > 0 && !blockedHelper && c?.ok && !this.error, (el) => el.child(line(`Wipe all also ends ${who(allEnds)}, still running (their conversations stay).`, t.muted)))
        .when(Boolean(this.refused) && !this.error, (el) => el.child(line(this.refused, t.blocked)))
        .when(Boolean(this.error), (el) => el.child(line(this.error, t.blocked))))
      .child(h_flex().flex_none().pt(14).gap(8).justify_end()
        .child(button("hist-wipe-cancel", "Cancel", null, () => this.wipeClose(), false))
        .when(wipeable.length > 0, (el) => el.child(button("hist-wipe-all", this.busy ? "Wiping…" : `Wipe all ${wipeable.length + 1}`, "more", (_e, cx) => this.doWipe(true, cx), !c?.ok || Boolean(blockedHelper))))
        .child(button("hist-wipe-go", this.busy ? "Wiping…" : "Wipe", "danger", (_e, cx) => this.doWipe(false, cx), !c?.ok || ends.length > 0)));
  }

  // The Wipe dialog for the rows ticked in the list (openWipeMany()): each with what stands in
  // its way (manyStatus(), looked at again every few seconds as the single Wipe's), and one Wipe
  // for those that can go. Helpers they started stay in History, as the single Wipe leaves them.
  wipeManyDialog(t) {
    const f = props().wipeMany;
    const key = (x) => `${x.provider}/${x.id}`;
    const items = f.rows.map((x) => ({ x, st: manyStatus(this.checks?.get(key(x)) ?? null) }));
    const ready = this.checks ? items.filter((i) => i.st.ready).length : 0;
    const line = (text, color, size = 11.5) => div().pt(8).text_size(size).text_color(color).child(text);
    const button = (id, label, danger, action, off) => h_flex().id(id).h(32).px(14).items_center().justify_center().rounded(8).border_1()
      .border_color(danger ? t.blocked : t.input).bg(danger ? t.blocked : t.raised)
      .text_color(danger ? "#ffffff" : t.foreground).text_size(12.5).font_medium().cursor_pointer()
      .when(danger, (el) => el.min_w(88)) // "Wipe 12" and "Wiping…" in one width, so Cancel never moves
      .when(this.busy || off, (el) => el.opacity(0.5)).hover((el) => el.opacity(0.88)).on_click(action).child(label);
    const onClose = (_e, cx) => { cx.stop_propagation(); this.wipeClose(); };
    return v_flex().id("hist-wipe-many").track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13)
      .on_action("overlay.close", onClose)
      .on_action("tab.close", onClose)
      .on_action("pane.close", onClose)
      .on_key_down((e, cx) => this.wipeKey(e, cx))
      .child(h_flex().flex_none().items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(15).font_semibold().text_color(t.foreground).child(`Wipe ${plural(f.rows.length, "conversation")}?`))
        .child(this.closeX(t, "hist-wipe-many-close")))
      .child(v_flex().id("hist-wipe-many-text").flex_1().min_h(0).overflow_y_scrollbar()
        .child(div().pt(12).text_color(t.muted).child(`Moves them to the ${trashName()}, so History won't list them and they can't be resumed.${f.helpers ? " Helpers they started stay in History, on their own." : ""}`))
        .child(v_flex().pt(10).gap(4).text_size(12)
          .children(items.map(({ x, st }, i) => v_flex()
            .child(h_flex().gap(8).items_center()
              .child(div().id(`hwm-${i}`).flex_1().min_w(0).truncate().text_color(t.foreground).tooltip(x.name ? `${x.name} · ${x.title}` : x.title).child(x.name ? `${x.name} · ${x.title}` : x.title))
              .child(div().flex_none().max_w(200).truncate().text_color(st.tone === "blocked" ? t.blocked : st.tone === "dim" ? t.dim : t.muted).child(st.word)))
            .when(Boolean(st.why), (el) => el.child(div().pt(1).pb(3).text_size(11.5).text_color(t.dim).child(st.why))))))
        .when(Boolean(this.error), (el) => el.child(line(this.error, t.blocked))))
      .child(h_flex().flex_none().pt(14).gap(8).justify_end()
        .child(button("hist-wipe-many-cancel", "Cancel", false, () => this.wipeClose(), false))
        .child(button("hist-wipe-many-go", this.busy ? "Wiping…" : `Wipe ${ready}`, true, (_e, cx) => this.doWipeMany(cx), ready === 0)));
  }

  // Wipe in the dialog for several: looks again, and goes on only when what can go is still
  // what the dialog showed (else it shows what changed and waits for another press); then closes
  // their terminals and moves their files to the Trash, as the single Wipe does.
  doWipeMany(cx) {
    const p = props();
    const f = p.wipeMany;
    if (this.busy || !this.checks || tooSoon(this.openedAt) || tooSoon(this.changedAt)) return;
    const key = (x) => `${x.provider}/${x.id}`;
    const keys = f.rows.map(key);
    const readyIn = (checks) => keys.filter((k) => manyStatus(checks.get(k) ?? null).ready);
    const shown = readyIn(this.checks);
    const shownSigs = drawnSigs(this.checks, keys); // what each row said at the press: can go or not, and what it closes
    if (!shown.length) return;
    this.busy = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const checks = await this.checkWipe(cx);
        const now = readyIn(checks);
        if (sigsDiffer(shownSigs, drawnSigs(checks, keys))) throw new Error("what can go, or what it closes, changed since this showed it. The list says so now: press Wipe again to go on");
        const list = now.map((k) => checks.get(k));
        const elsewhere = await this.closeAndTrash(list);
        const n = list.length;
        notify({ title: `Wiped ${plural(n, "conversation")}`, body: `${n > 1 ? "Their conversations are" : "Its conversation is"} in ${elsewhere ? tilde(elsewhere) : `the ${trashName()}`}.`, level: "success" });
        const before = shared(WIPED)?.keys ?? [];
        setShared(WIPED, { keys: [...new Set([...before, ...now])].slice(-200), at: Date.now() });
        closeOverlay(p.overlay);
      } catch (e) {
        // It may have closed a terminal before it failed: one more look first, while still busy, so what
        // the dialog shows is the state after the attempt and the reason stays until something changes.
        await this.checkWipe(cx).catch(() => null);
        this.busy = false;
        this.error = `Couldn't wipe them: ${message(e)}`;
        cx.notify();
      }
    });
  }

  // Enter in the Wipe dialog is Wipe. (Esc never comes here as a key: Herdr's Esc is the
  // action overlay.close, claimed on the dialog's root.)
  wipeKey(e, cx) {
    if (e.key !== "enter") return;
    cx.stop_propagation();
    if (e.is_held) return; // a held Enter (the one that opened it, say) isn't a second press
    if (props()?.wipeMany) this.doWipeMany(cx);
    else this.doWipe(false, cx);
  }
  // Esc, Cmd/Ctrl+W and Cancel: close the Wipe dialog, but not while it wipes: it mustn't
  // stop half way.
  // The Wipe dialogs' Close ×, where their header said "Esc": closes as Esc does (wipeClose()).
  closeX(t, id) {
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); this.wipeClose(); })
      .child(svg("mods/workspace-chrome/x.svg").size(14));
  }

  wipeClose() {
    if (!this.busy) closeOverlay(props().overlay);
  }

  // Closes the terminals that hold what a wipe takes (`list`: checks, helpers last, so closed
  // first) so they can't write to their transcripts again, then moves the files to the Trash.
  // Returns where they went when it isn't the Trash (null), or throws in plain words.
  async closeAndTrash(list) {
    const live = (address) => terminals().some((x) => x.address === address && x.state === "live");
    for (const x of [...list].reverse()) {
      if (!x.close) continue;
      const pane = panes().find((q) => q.terminal === x.close)?.pane ?? null;
      if (live(x.close)) run("terminal.kill", { terminal: x.close });
      for (let i = 0; i < 40 && live(x.close); i++) await exec("sleep", ["0.15"]);
      if (live(x.close)) throw new Error(`${x.close} is still running, so nothing was wiped`);
      if (pane && panes().some((q) => q.pane === pane)) run("pane.close", { pane });
    }
    const r = await exec("sh", ["-c", TRASH, "sh", `${home()}/.herdr/trash`, ...list.flatMap((x) => x.targets)]);
    // What the Mac's part for phones kept of them goes too, whether Phone is on or off (forget.js).
    const f = await node([`${appHome()}/mods/ws-history/forget.js`, `${home()}/.herdr/phone/history`, ...list.map((x) => `${x.x.provider}/${x.x.id}`)]);
    if (r.code !== 0) throw new Error(String(r.stderr ?? "").trim() || `moving it to the ${trashName()} failed`);
    if (f.code !== 0) throw new Error(`it's in the ${trashName()}, but what your phone's part kept of it in ~/.herdr/phone/history couldn't be deleted (${String(f.stderr ?? "").trim() || `code ${f.code}`})`);
    return String(r.stdout ?? "").split("\n").map((l) => l.trim()).find((l) => l && l !== "Trash") ?? null;
  }

  // Looks again (what has it open may have changed while the dialog was open), closes the
  // terminals that hold what it takes (helpers first), then moves the files to the Trash,
  // says where they went and has every History read again. A single Wipe of a conversation
  // whose terminal has live helpers refuses: closing it would end them (hc).
  doWipe(all, cx) {
    const p = props();
    const f = p.wipe;
    if (this.busy || !this.checks || tooSoon(this.openedAt) || tooSoon(this.changedAt)) return;
    const keys = [f.key, ...(all ? f.helpers.filter((x) => WIPES.has(x.provider)).map((x) => `${x.provider}/${x.id}`) : [])];
    const shownSigs = drawnSigs(this.checks, keys); // what was on screen at the press
    this.busy = true;
    this.error = null;
    this.refused = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const shownChecks = this.checks;
        const checks = await this.checkWipe(cx);
        // Something changed since it was drawn (it can go now or not, a terminal to close, a helper that would end): show it, wait for another press.
        if (sigsDiffer(shownSigs, drawnSigs(checks, keys))) {
          this.busy = false;
          this.refused = "What stands in the way changed since this showed it, as it says above. Press Wipe again to go on.";
          return cx.notify();
        }
        // Helpers started since the dialog showed what Wipe all ends: show them first.
        if (all) {
          const shown = new Set(this.allEnds(shownChecks, keys).map((e) => e.address));
          const fresh = this.allEnds(checks, keys).filter((e) => !shown.has(e.address));
          if (fresh.length) throw new Error(`${fresh.map((e) => e.name || e.address).join(", ")} started since this opened and would end too. It's in the list now: press Wipe all again to go on`);
        }
        const list = keys.map((k) => checks.get(k)).filter(Boolean);
        const no = list.find((x) => !x.ok);
        if (!list.length || no) throw new Error(no ? `${no.x === f.row ? "" : `${no.x.name || no.x.title}: `}${no.why}` : "there's nothing to wipe");
        const main = checks.get(f.key);
        if (!all && main.ends.length) throw new Error(`closing ${main.close} would also end ${main.ends.map((e) => e.name || e.address).join(", ")}, still running`);
        const elsewhere = await this.closeAndTrash(list);
        const more = list.length > 1 ? ` and ${plural(list.length - 1, "helper")}` : "";
        notify({ title: `Wiped “${f.row.title}”${more}`, body: elsewhere ? `${list.length > 1 ? "Their conversations are" : "Its conversation is"} in ${tilde(elsewhere)}.` : `${list.length > 1 ? "Their conversations are" : "Its conversation is"} in the ${trashName()}.`, level: "success" });
        const before = shared(WIPED)?.keys ?? [];
        setShared(WIPED, { keys: [...new Set([...before, ...keys])].slice(-200), at: Date.now() });
        closeOverlay(p.overlay);
      } catch (e) {
        // It may have closed a terminal before it failed: one more look first, while still busy, so what
        // the dialog shows is the state after the attempt and the reason stays until something changes.
        await this.checkWipe(cx).catch(() => null);
        this.busy = false;
        this.error = `Couldn't wipe it: ${message(e)}`;
        cx.notify();
      }
    });
  }
}
