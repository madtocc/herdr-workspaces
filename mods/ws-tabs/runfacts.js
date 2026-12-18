// Run buttons: a workspace's named commands, each run in a terminal tab of its own from the tab bar
// (pinned buttons beside the ▶ Run icon, the Run menu under it). The rules, with no imports, so
// `node` can test them; the bar (main.js) draws and runs them.
//
// Files:
//   ~/.herdr/workspaces/<ws>/commands.json   { "commands": [ { id, name, command, folderMode, subfolder | folder, pinned } ] }
//   ~/.herdr/workspaces/.run-commands.json   { "<ws>/<id>": "<the command allowed>" }
// The New / Edit dialog writes both: a command saved there is allowed as written. A command that got
// into commands.json any other way (an agent, an editor) stops at Allow & Run before it runs (allowCheck()).
//
// A run is a terminal Herdr started with the button's command (tab.new argv: Herdr's login shell runs
// it and stays open at a prompt after it ends), labelled RUN_LABEL = "<ws>/<id>". It's running while
// a program other than that shell holds the terminal (terminals()' `foreground`). The command runs
// through RUN_SCRIPT, which notes how it ended in ~/.herdr/cache/run-buttons/<terminal>.exit.

export const RUN_LABEL = "ws.run";
// The space a Current space run started from, on a run in the bottom terminal panel (it has no herdr.space:
// that would put it in a tab). A run moved out to a tab keeps it beside its new herdr.space.
export const RUN_SPACE = "ws.run.space";
// The space a run belongs to: its tab's, else the one it started from in the panel.
export const runSpaceOf = (t) => t?.labels?.["herdr.space"] || t?.labels?.[RUN_SPACE] || null;
export const STARTING_MS = 8000; // a click's run counts as starting until its tab shows up, at most this long

export const commandsFile = (home, ws) => `${home}/.herdr/workspaces/${ws}/commands.json`;
export const allowedFile = (home) => `${home}/.herdr/workspaces/.run-commands.json`;
export const runKey = (ws, id) => `${ws}/${id}`;
export const EMPTY_FILE = '{ "commands": [] }\n';

// Where JSON.parse stopped, as a line number, when its message gives a position (node: "at position
// 41", or "(line 7 column 3)"); null when it doesn't.
export function errorLine(text, message) {
  const m = /line (\d+)/i.exec(message);
  if (m) return Number(m[1]);
  const p = /position (\d+)/i.exec(message);
  if (!p) return null;
  return String(text).slice(0, Number(p[1])).split("\n").length;
}

const str = (v) => (typeof v === "string" ? v.trim() : "");

// One entry as the file has it, made whole: null when it has no id, name or command.
export function normalize(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const id = str(raw.id), name = str(raw.name), command = str(raw.command);
  if (!id || !name || !command) return null;
  const fixed = raw.folderMode === "fixed";
  return {
    id, name, command,
    folderMode: fixed ? "fixed" : "space",
    ...(fixed ? { folder: str(raw.folder) } : { subfolder: str(raw.subfolder) }),
    pinned: raw.pinned !== false,
  };
}

// commands.json's text: { buttons, error, line, missing, skipped }. A file that isn't there is no
// buttons (missing); one that isn't valid JSON is no buttons and an error (the Run menu says so);
// entries without an id, name or command, or a second with the same id, are skipped and counted.
export function parseCommands(text) {
  if (text === null || text === undefined) return { buttons: [], error: null, line: null, missing: true, skipped: 0 };
  let data;
  try { data = JSON.parse(text); }
  catch (e) {
    const message = String(e?.message ?? e);
    return { buttons: [], error: message, line: errorLine(text, message), missing: false, skipped: 0 };
  }
  const list = data && typeof data === "object" && Array.isArray(data.commands) ? data.commands : null;
  if (!list) return { buttons: [], error: 'It needs a "commands" list.', line: null, missing: false, skipped: 0 };
  const buttons = [], seen = new Set();
  let skipped = 0;
  for (const raw of list) {
    const b = normalize(raw);
    if (!b || seen.has(b.id)) { skipped++; continue; }
    seen.add(b.id);
    buttons.push(b);
  }
  return { buttons, error: null, line: null, missing: false, skipped };
}

// An id for a new button's name: lowercase letters, digits and dashes ("Seed DB" -> "seed-db"), not one
// of `taken` (then -2, -3…).
export function idFromName(name, taken = []) {
  const base = String(name ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "button";
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
}

// Whether another button (not `exceptId`) has this name already (any case).
export const nameTaken = (buttons, name, exceptId = null) =>
  buttons.some((b) => b.id !== exceptId && b.name.toLowerCase() === String(name ?? "").trim().toLowerCase());

// A subfolder of the space: relative, and staying inside it.
export const badSubfolder = (sub) => {
  const s = str(sub);
  if (!s) return null;
  if (s.startsWith("/") || s.startsWith("~")) return "The subfolder is inside the space: write it without / or ~ at the start.";
  if (s.split("/").includes("..")) return "The subfolder is inside the space: no .. in it.";
  return null;
};

// What the dialog holds, checked: { button } to save, or { error } (what to fix, in the person's
// words), or { waiting } (nothing to say yet: the Add button waits, with the reason beside it).
// liveIds: ids still labelled on open terminals of this workspace (a deleted button's run): a new button
// doesn't take one, so it can't inherit that run.
export function checkDraft(d, buttons, editingId = null, liveIds = []) {
  const name = str(d.name), command = str(d.command);
  if (!name && !command) return { waiting: "Name it and give it a command" };
  if (!name) return { waiting: "Name it" };
  if (!command) return { waiting: "Give it a command" };
  if (nameTaken(buttons, name, editingId)) return { error: `There's a button called ${name} already.`, field: "name" };
  const fixed = d.folderMode === "fixed";
  if (fixed && !str(d.folder)) return { waiting: "Pick its folder" };
  if (!fixed) { const bad = badSubfolder(d.subfolder); if (bad) return { error: bad, field: "subfolder" }; }
  const id = editingId ?? idFromName(name, [...buttons.map((b) => b.id), ...liveIds]);
  return {
    button: {
      id, name, command,
      folderMode: fixed ? "fixed" : "space",
      ...(fixed ? { folder: str(d.folder) } : str(d.subfolder) ? { subfolder: str(d.subfolder).replace(/\/+$/, "") } : {}),
      pinned: d.pinned !== false,
    },
  };
}

const expandHome = (p, home) => (p === "~" ? home : p.startsWith("~/") ? `${home}${p.slice(1)}` : p);
const joinPath = (a, b) => (b ? `${a.replace(/\/+$/, "")}/${b.replace(/^\/+/, "")}` : a);

// The folder a button runs in, here: { dir } or { error }. spaceFolder: the shown space's folder (null
// without one); root: the workspace's root as written ("~/work/acme").
export function resolveFolder(button, { spaceFolder = null, root = null, home = "" } = {}) {
  if (button.folderMode === "fixed") {
    const f = str(button.folder);
    if (!f) return { error: `${button.name} has no folder.` };
    if (f.startsWith("/") || f === "~" || f.startsWith("~/")) return { dir: expandHome(f, home).replace(/\/+$/, "") || "/" };
    if (!root) return { error: `${button.name}'s folder ${f} is inside the workspace, and the workspace has no root folder.` };
    return { dir: joinPath(expandHome(root, home), f === "." ? "" : f).replace(/\/+$/, "") };
  }
  if (!spaceFolder) return { error: "noSpace" };
  return { dir: joinPath(spaceFolder, str(button.subfolder)).replace(/\/+$/, "") };
}

// A picked folder as the file keeps it: inside the workspace's root, relative to it; else under home as
// ~/…; else as it is. The root itself is ".".
export function folderAsWritten(path, root, home) {
  const p = String(path ?? "").replace(/\/+$/, "");
  const r = root ? expandHome(root, home).replace(/\/+$/, "") : null;
  if (r && p === r) return ".";
  if (r && p.startsWith(`${r}/`)) return p.slice(r.length + 1);
  if (home && p === home) return "~";
  if (home && p.startsWith(`${home}/`)) return `~${p.slice(home.length)}`;
  return p;
}

// Where a button runs, in dim words for its Run menu row: "api › apps/mobile", "services/api".
export function whereWords(button, spaceName) {
  if (button.folderMode === "fixed") return str(button.folder) === "." ? "the workspace's folder" : str(button.folder);
  const sub = str(button.subfolder);
  const space = spaceName || "the shown space";
  return sub ? `${space} › ${sub}` : space;
}

// The dialog's last line: the whole button read back in words, with the folder it runs in here.
export function readBack(button, { spaceName = null, dir = null, tilde = (p) => p } = {}) {
  const name = str(button.name) || "It", cmd = str(button.command);
  if (!cmd) return "";
  if (button.folderMode === "fixed") return { name, cmd, rest: ` in ${dir ? tilde(dir) : "its folder"}, from any space.`, at: null };
  const sub = str(button.subfolder);
  return { name, cmd, rest: ` in the shown space's ${sub || "folder"}.`, at: spaceName && dir ? { space: spaceName, dir: tilde(dir) } : null };
}

// Ids are local to their machine in labels; spaces() gives another machine's with a "<machine>/" prefix.
const localId = (id) => String(id ?? "").split("/").pop();

// Whether a run's command is still going: its terminal is live and a program other than its shell holds it.
export const isRunning = (t) => t?.state === "live" && Boolean(t.foreground) && t.foreground.pid !== t.pid;

// The button ids labelled on this workspace's open terminals.
export const liveRunIds = (terms, ws) => [...new Set((terms ?? [])
  .filter((t) => t?.state === "live" && String(t.labels?.[RUN_LABEL] ?? "").startsWith(`${ws}/`))
  .map((t) => t.labels[RUN_LABEL].slice(ws.length + 1)))];

// A button's runs that count here, newest first, each { terminal, tab, space, running, failed, code, at }:
// a Current space button's in the shown space only (one run per space), a Fixed folder button's in the
// whole workspace (one run for it). exits: { terminal: its exit file's text } (failedExit()).
export function runsOf(terms, ws, button, spaceId = null, exits = {}) {
  const key = runKey(ws, button.id);
  return (terms ?? [])
    .filter((t) => t?.labels?.[RUN_LABEL] === key && t.state === "live")
    .filter((t) => button.folderMode === "fixed" || (spaceId && runSpaceOf(t) === localId(spaceId)))
    .map((t) => {
      const running = isRunning(t);
      const failed = !running && failedExit(exits?.[t.address]);
      return { terminal: t.address, tab: t.labels["herdr.tab"] ?? null, space: runSpaceOf(t), drawer: Boolean(t.labels["ws.drawer"]), running, failed,
        code: failed ? exitFacts(exits[t.address]).code : null, at: t.created_ms ?? 0 };
    })
    .sort((a, b) => b.at - a.at);
}

// The spaces (local ids) other than spaceId where a Current space button's command runs now: its tooltip
// names them. A Fixed folder button has one run for the workspace, so none.
export function runningElsewhere(terms, ws, button, spaceId = null) {
  if (button.folderMode === "fixed") return [];
  const key = runKey(ws, button.id), here = spaceId ? localId(spaceId) : null;
  return [...new Set((terms ?? [])
    .filter((t) => t?.labels?.[RUN_LABEL] === key && t.state === "live" && isRunning(t) && runSpaceOf(t) && runSpaceOf(t) !== here)
    .map((t) => runSpaceOf(t)))];
}

// A button's state here: "running", "starting" (clicked, and its command not seen running nor ended yet),
// "failed" (a run ended with a code that isn't a stop's, not seen since), or "idle". start: { at,
// terminal } from the click (terminal once tab.new made it), or null. A started run's terminal shows up
// labelled before its command holds it (Herdr's login shell loads its profile first, and the core reads
// the foreground about twice a second), so a labelled terminal that isn't running yet still counts as
// starting: settleStarts() ends it.
export function stateOf(runs, start = null, now = Date.now()) {
  if (runs.some((r) => r.running)) return "running";
  if (start?.at && now - start.at < STARTING_MS) return "starting";
  if (runs.some((r) => r.failed)) return "failed";
  return "idle";
}

// The starts still starting ({ key: { at, terminal } }): one ends once its terminal has been seen running,
// once its exit file holds a code (a quick command that ended before it was seen: exited(terminal)), once
// its terminal is gone, or after STARTING_MS. terms: terminals(). Returns the same object when nothing ended.
export function settleStarts(starts, terms, exited = () => false, now = Date.now()) {
  const out = {};
  let changed = false;
  for (const [key, s] of Object.entries(starts ?? {})) {
    const t = s?.terminal ? (terms ?? []).find((x) => x.address === s.terminal) : null;
    const done = !s?.at || now - s.at >= STARTING_MS
      || (s.terminal && (!t || t.state !== "live" || isRunning(t) || exited(s.terminal)));
    if (done) changed = true; else out[key] = s;
  }
  return changed ? out : starts;
}

// An exit file's line, read: { ended, code, id, seen }. "running <id>" while the command runs (and after
// a SIGKILL, which leaves it so), "<code> <id>" once it ended, "<code> <id> seen" once its failure was
// seen (seenText()). Anything else: not ended.
export function exitFacts(text) {
  const w = String(text ?? "").trim().split(/\s+/).filter(Boolean);
  const seen = w.length > 1 && w[w.length - 1] === "seen";
  if (seen) w.pop();
  if (!w.length || w.length > 2) return { ended: false, code: null, id: null, seen: false };
  const id = w[1] ?? null;
  if (w[0] === "running") return { ended: false, code: null, id, seen: false };
  if (!/^-?\d+$/.test(w[0])) return { ended: false, code: null, id: null, seen: false };
  return { ended: true, code: Number(w[0]), id, seen };
}

// What an exit file holds: the code as a number once the command ended, else null ("running", nothing).
// runId: the start's own id (runArgv()'s second word, written after the state); given, a file from another
// run of the same terminal address (an older one) doesn't count.
export function exitCodeOf(text, runId = null) {
  const f = exitFacts(text);
  if (!f.ended) return null;
  if (runId != null && f.id !== String(runId)) return null;
  return f.code;
}

// The codes a run ends with that leave its button idle: 0, and Ctrl+C's 130 (a program in a group of its
// own that ends on it). A Stop, and an INT or TERM sent to the job, mark their run seen whatever the code
// (the trap, seenText()). A command killed from outside (SIGKILL 137, SIGTERM 143 sent to it alone: the
// OOM killer, `kill`) is a failure: its button turns red.
export const QUIET_CODES = [0, 130];

// Whether an exit file says its run failed: it ended with another code, and that hasn't been seen yet
// (its tab shown, or Stop).
export const failedExit = (text) => { const f = exitFacts(text); return f.ended && !f.seen && !QUIET_CODES.includes(f.code); };

// The line an exit file gets once its run's failure has been seen; null when there's nothing to mark (not
// ended, or seen already).
export function seenText(text) {
  const f = exitFacts(text);
  if (!f.ended || f.seen) return null;
  return `${f.code} ${f.id ?? "-"} seen\n`;
}

// The run a click shows: the newest one still running, else the newest failed one (a failed button's click
// shows its tab first, which clears its red; the next click runs it).
export const runToShow = (runs) => runs.find((r) => r.running) ?? runs.find((r) => r.failed) ?? null;

// What a click on a failed button does: "run" when its tab is the one focused now (the error was read right
// there, so the click clears the red and runs the command), else "show" (its tab first; the next click runs).
export const failedClick = (focusedTerminal, run) => (run?.terminal && focusedTerminal === run.terminal ? "run" : "show");

// Allow & Run's guard against a double-click opening two dialogs: an ask made before the dialog opened (it
// was queued behind the first), or in the few ms it takes to take the clicks, is the same click again. An
// ask after that is a real one (the person closed the dialog and asked again): it opens a new dialog.
// up: { key, at } of the dialog opened last; askedAt: when the click was made (the ask's own time).
export const ALLOW_SETTLE_MS = 250;
export const allowDuplicate = (up, key, askedAt) => Boolean(up) && up.key === key && askedAt != null && Number(askedAt) < up.at + ALLOW_SETTLE_MS;

// The rows a command takes in Allow & Run's command box (JetBrains Mono 12, about 53 characters a row in
// the 460px dialog, 50 counted: the scrollbar takes some): one per line, a long line wraps. Every line break
// is shown as "↵" at its line's end, so a second line can't hide (commandLines()).
export const CMD_COLS = 50;
export const CMD_ROWS_MAX = 6; // the box scrolls above this
export const commandLines = (text) => String(text ?? "").split(/\r\n|\r|\n/);
export const commandRows = (text) => commandLines(text).reduce((n, l) => n + Math.max(1, Math.ceil(l.length / CMD_COLS)), 0);

// How many rows of a command lie below its box's cap (they scroll), and the dim line that says so under the
// box (null when everything is in view): a tail below the fold must never go unsaid. The count is an
// estimate (commandRows()), so CMD_COLS errs on the narrow side: it may say one row too many, never too few.
export const rowsBelow = (text) => Math.max(0, commandRows(text) - CMD_ROWS_MAX);
export const belowWords = (text) => {
  const n = rowsBelow(text);
  return n ? `${n} more ${n === 1 ? "line" : "lines"} below: scroll to read them all` : null;
};

// The terminals whose exit file the bar reads (lookExits()): run terminals here (an address without a
// "<machine>/"), live, their command not running. A string of them with their running flag is what
// render compares (exitLookKey()), so a look is queued only when a run starts, ends or goes.
export const runTerminals = (terms) => (terms ?? [])
  .filter((t) => t?.state === "live" && t.labels?.[RUN_LABEL] && !String(t.address).includes("/"));
export const exitLookKey = (terms, starting = null) => JSON.stringify([
  runTerminals(terms).map((t) => [t.address, isRunning(t)]).sort(),
  Object.values(starting ?? {}).map((s) => s?.terminal ?? null).sort(),
]);

// A button's tooltip: what a click does here, then (a Current space button) the other spaces where it runs
// now. o: { where (whereWords()), here (its run is in the shown space), runSpace (the name of the space its
// run is in), code (a failed run's), elsewhere (names) }.
export function tipWords(b, state, o = {}) {
  const names = o.elsewhere ?? [];
  const also = (word) => (names.length ? `\n${word} in ${names.join(", ")}` : "");
  if (state === "running") {
    if (b.folderMode === "fixed" && o.here === false) return `${b.name} is running in ${o.runSpace ?? "another space"}: show it`;
    return `${b.name} is running here: show its tab${also("Also running")}`;
  }
  if (state === "starting") return `${b.name} is starting`;
  if (state === "failed") return `${b.name} stopped with exit ${o.code}: show its tab${also("Running")}`;
  return `${b.name}: run ${b.command} in ${o.where}${also("Running")}`;
}

// After a look: whether to look again shortly (a one-shot): a run terminal not running whose file doesn't
// hold a code yet, started or restarted less than STARTING_MS ago (recent: { terminal: at }). A quick
// command can end before the core ever saw it running, so no foreground change would tell.
export function exitsUnsure(terms, exits, recent = {}, now = Date.now()) {
  return runTerminals(terms).some((t) => !isRunning(t) && !exitFacts(exits?.[t.address]).ended
    && recent?.[t.address] && now - recent[t.address] < STARTING_MS);
}

// A failed run's tab that was just focused (focus moved to it): its failure is seen. prev, now: focused()
// terminals of two renders; failed: the failed run terminals.
export const focusSeen = (prev, now, failed) => (now && now !== prev && (failed ?? []).includes(now) ? now : null);

// Allow & Run: a button runs at once only when .run-commands.json holds its command exactly. allowed: that
// file parsed (null when missing or broken). { ok } or { ok: false, old } (the command allowed before,
// struck through in the dialog; null when there was none).
export function allowCheck(allowed, ws, button) {
  const all = allowed && typeof allowed === "object" && !Array.isArray(allowed) ? allowed : {};
  const was = all[runKey(ws, button.id)];
  if (was === button.command) return { ok: true };
  return { ok: false, old: typeof was === "string" && was.trim() ? was : null };
}

// The script every run goes through: notes "running" and then the exit code in
// ~/.herdr/cache/run-buttons/<terminal>.exit, and runs the command in the person's shell. Its traps
// aren't "ignore", so the command still gets Ctrl+C, and the script lives to write the code after it.
// The job got SIGINT or SIGTERM (Ctrl+C in its tab, or Stop): the code is written "seen", so however the
// command answered it (130, or a 1 of its own), the button goes idle, not red. `s=` first: an `s` in the
// environment must not mark every run seen.
// No single quotes inside: restartLine() quotes it whole.
export const RUN_SCRIPT = [
  'f="$HOME/.herdr/cache/run-buttons/${HC_TERMINAL_ID:-unknown}.exit"',
  'mkdir -p "${f%/*}" 2>/dev/null',
  'printf "running %s\\n" "$2" > "$f" 2>/dev/null',
  "s=",
  'trap "s=1" INT TERM',
  '"${SHELL:-/bin/sh}" -c "$1"',
  "c=$?",
  'printf "%s %s%s\\n" "$c" "$2" "${s:+ seen}" > "$f" 2>/dev/null',
  'exit "$c"',
].join("\n");

// A run terminal's dot: "running" while its command runs, "failed" once it ended as a failure not seen yet
// (failedExit()), else null. exits: shared EXITS.
export function runDot(t, exits = {}) {
  if (!t?.labels?.[RUN_LABEL]) return null;
  if (isRunning(t)) return "running";
  return failedExit(exits?.[t.address]) ? "failed" : null;
}

// tab.new's argv for a command: through runbutton.sh beside this file (script: its path), or, on
// another machine where that file isn't, through the same lines given to sh -c.
// runId (a start's id) goes in as the second word, written beside the state in the exit file (exitCodeOf()).
export const runArgv = (command, script = null, runId = null) => {
  const words = runId == null ? [command] : [command, String(runId)];
  return script ? ["sh", script, ...words] : ["sh", "-c", RUN_SCRIPT, "sh", ...words];
};

// A panel run's argv (hc run): runbutton.sh with the command and the start's id, then a login shell in its
// place when it ends, so the tab stays at a prompt (Restart types its line there). The wrapper's own INT and
// TERM are caught (`:`), not ignored, so Ctrl+C and Stop reach runbutton.sh, which traps them itself, and the
// wrapper still gets to the shell. The shell is the same process as the wrapper (exec), so isRunning() sees
// the command as a child of the terminal's own process.
export const PANEL_WRAP = 'set -m; trap : INT TERM; sh "$0" "$1" "$2"; trap - INT TERM; set +m; exec "${SHELL:-/bin/sh}" -l';
export const panelArgv = (command, script, runId) => ["sh", "-c", PANEL_WRAP, script, command, String(runId)];

// A word for a POSIX shell, quoted when it needs to be.
export const shQuote = (s) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(String(s)) ? String(s) : `'${String(s).replace(/'/g, `'\\''`)}'`);

// The line typed into a run's tab to start its command again there (Restart), in its folder. runId: the
// restart's own id, into the exit file as a start's.
export const restartLine = (command, script = null, dir = null, runId = null) =>
  (dir ? `cd ${shQuote(dir)} && ` : "") + runArgv(command, script, runId).map(shQuote).join(" ");

// commands.json with a button added or changed (in its place; a new one at the end), keeping whatever
// else the file holds. data: the parsed file (or null when there's none).
export function withButton(data, button, oldId = null) {
  const out = data && typeof data === "object" && !Array.isArray(data) ? { ...data } : {};
  const list = Array.isArray(out.commands) ? [...out.commands] : [];
  const at = list.findIndex((c) => c && str(c.id) === (oldId ?? button.id));
  const entry = { ...(at >= 0 && list[at] && typeof list[at] === "object" ? list[at] : {}), ...button };
  if (button.folderMode === "fixed") delete entry.subfolder; else delete entry.folder;
  if (button.folderMode !== "fixed" && !button.subfolder) delete entry.subfolder;
  if (at >= 0) list[at] = entry; else list.push(entry);
  out.commands = list;
  return out;
}

export function withoutButton(data, id) {
  const out = data && typeof data === "object" && !Array.isArray(data) ? { ...data } : {};
  out.commands = (Array.isArray(out.commands) ? out.commands : []).filter((c) => !(c && str(c.id) === id));
  return out;
}

// --- the files (io = { home, readTextFile, writeTextFile }; Herdr's writeTextFile replaces a file only
// when `expected` is its text now, and creates one only with null)

async function readJson(io, file) {
  const text = await io.readTextFile(file);
  if (text === null || text === undefined) return { text: null, data: null };
  try { return { text, data: JSON.parse(text) }; }
  catch (e) { return { text, data: null, error: String(e?.message ?? e) }; }
}

async function update(io, file, change, label) {
  for (let i = 0; ; i++) {
    const old = await readJson(io, file);
    if (old.error) throw new Error(`${label} isn't valid JSON (${old.error}): fix it first.`);
    const next = change(old.data);
    // `change` handed back what it was given: nothing to write (a hand-formatted file keeps its format, a
    // missing one stays missing, and the folder watch has nothing to react to).
    if (next === old.data) return next;
    try { await io.writeTextFile(file, JSON.stringify(next, null, 2) + "\n", old.text); return next; }
    catch (e) { if (i >= 2) throw e; } // changed under us: read it again
  }
}

export async function loadCommands(io, ws) {
  const text = await io.readTextFile(commandsFile(io.home(), ws)).catch(() => null);
  return { text, ...parseCommands(text) };
}

// Both files must be readable before either is written, so a save never stops halfway (the button in
// commands.json but its command not allowed).
async function checkBoth(io, ws) {
  for (const [file, label] of [[commandsFile(io.home(), ws), "commands.json"], [allowedFile(io.home()), ".run-commands.json"]]) {
    const r = await readJson(io, file);
    if (r.error) throw new Error(`${label} isn't valid JSON (${r.error}): fix it first.`);
  }
}

// Saves a button from the dialog (oldId: the one edited) and allows its command as written.
export async function saveButton(io, ws, button, oldId = null) {
  await checkBoth(io, ws);
  await update(io, commandsFile(io.home(), ws), (data) => withButton(data, button, oldId), "commands.json");
  await update(io, allowedFile(io.home()), (data) => {
    const all = data && typeof data === "object" && !Array.isArray(data) ? { ...data } : {};
    if (oldId && oldId !== button.id) delete all[runKey(ws, oldId)];
    all[runKey(ws, button.id)] = button.command;
    return all;
  }, ".run-commands.json");
}

export async function deleteButton(io, ws, id) {
  await checkBoth(io, ws);
  await update(io, commandsFile(io.home(), ws), (data) => withoutButton(data, id), "commands.json");
  await update(io, allowedFile(io.home()), (data) => {
    const all = data && typeof data === "object" && !Array.isArray(data) ? { ...data } : {};
    delete all[runKey(ws, id)];
    return all;
  }, ".run-commands.json");
}

// Allow & Run's confirm: allows the command as shown, exactly, for that button.
export async function allowCommand(io, ws, id, command) {
  await update(io, allowedFile(io.home()), (data) => {
    const all = data && typeof data === "object" && !Array.isArray(data) ? { ...data } : {};
    all[runKey(ws, id)] = command;
    return all;
  }, ".run-commands.json");
}

// --- the order (AC12): commands.json's order is the Run menu's and the bar's, left to right

// commands.json with a button moved one place up (dir -1) or down (+1) among the buttons, or null when it
// can't go further that way (or isn't there). Only the buttons' entries trade places: whatever else the
// list holds (an entry without a command, a second one with the same id) stays where it is.
export function withMoved(data, id, dir) {
  if (!data || typeof data !== "object" || Array.isArray(data) || !Array.isArray(data.commands)) return null;
  const list = [...data.commands], at = [], seen = new Set();
  list.forEach((raw, i) => { const b = normalize(raw); if (b && !seen.has(b.id)) { seen.add(b.id); at.push(i); } });
  const p = at.findIndex((i) => str(list[i].id) === id), q = p + (dir < 0 ? -1 : 1);
  if (p < 0 || q < 0 || q >= at.length) return null;
  [list[at[p]], list[at[q]]] = [list[at[q]], list[at[p]]];
  return { ...data, commands: list };
}

// Moves a button up or down in commands.json (Move up / Move down, ⌥↑ / ⌥↓ in the Run menu). Both files
// are checked first, as a save does, and the write expects the text it read: a broken file is never
// written over. True when it moved; false at the end of the list.
export async function moveButton(io, ws, id, dir) {
  await checkBoth(io, ws);
  let moved = false;
  await update(io, commandsFile(io.home(), ws), (data) => {
    const next = withMoved(data, id, dir);
    moved = Boolean(next);
    return next ?? data;
  }, "commands.json");
  return moved;
}

// Whether a button can move that way in the list as the Run menu shows it (buttons: parsed, in order).
export const canMove = (buttons, id, dir) => {
  const i = (buttons ?? []).findIndex((b) => b.id === id);
  return i >= 0 && (dir < 0 ? i > 0 : i < buttons.length - 1);
};

// Whether Alt+↑ and Alt+↓ are free for the Run menu's Move up / Move down, from Herdr's key bindings
// (keys(): [{ section, keys, action }], `keys` as in keys.json: "alt-up"). Herdr's Linux and Windows
// defaults bind them in `global` (agent.prev / agent.next) and Herdr acts on a binding before a popup
// sees the key; its macOS defaults don't. Either arrow bound anywhere but `terminal` (which only applies
// in a terminal) is taken: the menu then shows no key for it and doesn't listen for it. { up, down }, true
// where free.
export function altArrowsFree(bindings) {
  const bound = new Set();
  for (const b of bindings ?? []) {
    if (!b || b.section === "terminal") continue;
    const parts = String(b.keys ?? "").toLowerCase().split(/[-+]/);
    const key = parts.pop();
    if ((key === "up" || key === "down") && parts.length === 1 && ["alt", "option", "opt"].includes(parts[0])) bound.add(key);
  }
  return { up: !bound.has("up"), down: !bound.has("down") };
}

// --- folding (AC11): what the bar shows when it's short of room

// A pinned button's width in the bar before it's been drawn (the bar measures each one once drawn): 16
// padding, its name (12.5 px type: 6.7 px a character on average), and with a dot 6 + its 6 gap.
export const BTN_CHAR = 6.7;
export const buttonWidth = (name, dot = false) => 16 + Math.ceil(String(name ?? "").length * BTN_CHAR) + (dot ? 12 : 0);

// The key a button's drawn width is kept under: its name (a folded button isn't drawn, so isn't measured
// again: renamed, it must not keep the old name's width) and whether it has a dot (running, failed, starting:
// wider).
export const btnKey = (b, state) => `btn:${b.id}:${b.name}:${state === "idle" ? 0 : 1}`;

// The room the strip and the group share (foldBar()'s `avail`): the strip's width plus the group's, both as
// drawn now, else `estimate` (from the bar's width). A strip measured while there was no group (in Scratch)
// is too wide for one, so it counts only with a group measured beside it.
export const foldRoom = ({ strip, group, estimate }) => (strip != null && group != null ? strip + group : estimate);

// The group's width with these buttons drawn (their widths, in order): its 1 px border and 2 px padding
// each side, the buttons, with any button the line before the ▶ (1 + 2 + 2), the ▶ (24), all 1 px apart.
export const PLAY_W = 24;
export function groupWidth(widths = []) {
  const n = widths.length;
  return 2 + 4 + widths.reduce((a, b) => a + (Number(b) || 0), 0) + (n ? 5 : 0) + PLAY_W + (n ? n + 1 : 0);
}

// What the bar draws when it's short of room, in this order (the picked look): first the view tabs not
// shown go icon-only, then the trailing pinned buttons fold into the ▶ (its menu lists every button anyway).
// Tabs and the bell are never clipped for a button. All widths in layout px:
//   strip(views, tabs): the strip's width with these view tabs and tabs (views.js stripWidth());
//   views / icons: each view tab's width with its name / as drawn folded; tabs: each tab's;
//   buttons: each pinned button's, in order; avail: the room the strip and the group share (the strip's
//   width plus the group's, as last drawn: it's the same whatever is folded, so folding can't flip back).
// Returns { small: the view tabs go icon-only, shown: how many pinned buttons are drawn (the first ones) }.
export function foldBar({ strip, views = [], icons = [], tabs = [], buttons = [], avail }) {
  const all = buttons.length;
  if (!(avail > 0)) return { small: false, shown: all };
  const fits = (vs, k) => strip(vs, tabs) <= avail - groupWidth(buttons.slice(0, k)) + 0.5;
  if (fits(views, all)) return { small: false, shown: all };
  const small = views.length > 0;
  const vs = small ? icons : views;
  for (let k = all; k > 0; k--) if (fits(vs, k)) return { small, shown: k };
  return { small, shown: 0 };
}

// The ▶'s status dot: the state of the buttons it holds (the folded and the unpinned ones): "failed" when
// any failed (red), else "running" when any runs (green), else null (none). states: theirs (stateOf()).
export function playDot(states) {
  const s = states ?? [];
  if (s.includes("failed")) return "failed";
  if (s.includes("running")) return "running";
  return null;
}

// The ▶'s tooltip: what it opens, and which of the buttons it holds failed or run ("Run buttons · Backend
// failed", "Run buttons · Seed DB is running"). held: [{ name, state }] of the folded and unpinned buttons.
export function playTip(held) {
  const failed = (held ?? []).filter((h) => h.state === "failed").map((h) => h.name);
  const running = (held ?? []).filter((h) => h.state === "running").map((h) => h.name);
  const list = (names) => (names.length > 2 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(" and "));
  if (failed.length) return `Run buttons · ${list(failed)} failed`;
  if (running.length) return `Run buttons · ${list(running)} ${running.length === 1 ? "is" : "are"} running`;
  return "Run buttons";
}

// Run buttons are off on Windows for now: they start runs through sh, stop them by POSIX process group
// and type a POSIX line to restart, and none of that works there yet. platform: window().platform.
export const runButtonsOff = (platform) => platform === "windows";

// The palette's Run… and Add run button… (AC13), when the shown workspace can't have run buttons: the
// toast that says so ({ title, body }), else null. def: the shown workspace's def (null: All spaces);
// entry: its commands.json as read (Add run button… waits while the file is broken: nothing in it is lost);
// platform: on Windows there are none anywhere (runButtonsOff()).
export function paletteBlock(action, def, entry = null, platform = null) {
  if (runButtonsOff(platform)) return { title: "Run buttons aren't on Windows yet", body: "They're on macOS and Linux for now." };
  if (!def) return { title: "Run buttons belong to a workspace", body: "Show a workspace first: its run buttons are in its tab bar." };
  if (def.scratch) return { title: "Scratch has no run buttons", body: "Show a workspace to run its buttons." };
  if (def.error) return { title: `${def.name ?? "This workspace"} can't show run buttons`, body: "Its workspace.jsonc has an error: fix it first." };
  if (action === "add" && entry?.error) return { title: "Fix commands.json first", body: "It has an error, so a new button could lose what's in it. Run… shows where." };
  return null;
}

// .run-commands.json parsed: { data } (null when missing), or { error } when it isn't valid JSON (then
// nothing counts as allowed, and Allow & Run says to fix it).
export async function readAllowed(io) {
  const r = await readJson(io, allowedFile(io.home())).catch((e) => ({ data: null, error: String(e?.message ?? e) }));
  return r.error ? { data: null, error: r.error } : { data: r.data };
}
