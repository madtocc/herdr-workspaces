// Run buttons: a workspace's named commands, each run in a terminal tab of its own from the tab bar
// (pinned buttons beside the ▶ Run icon, the Run menu under it). The rules, with no imports, so
// `node` can test them; the bar (main.js) draws and runs them.
//
// Files:
//   ~/.herdr/workspaces/<ws>/commands.json   { "commands": [ { id, name, command, folderMode, subfolder | folder, pinned } ] }
//   ~/.herdr/workspaces/.run-commands.json   { "<ws>/<id>": "<the command allowed>" }
// The New / Edit dialog writes both: a command saved there is allowed as written. (S2: a command that
// got into commands.json any other way stops at Allow & Run.)
//
// A run is a terminal Herdr started with the button's command (tab.new argv: Herdr's login shell runs
// it and stays open at a prompt after it ends), labelled RUN_LABEL = "<ws>/<id>". It's running while
// a program other than that shell holds the terminal (terminals()' `foreground`). The command runs
// through RUN_SCRIPT, which notes how it ended in ~/.herdr/cache/run-buttons/<terminal>.exit.

export const RUN_LABEL = "ws.run";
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

// A button's runs that count here, newest first, each { terminal, tab, space, running, at }: a Current
// space button's in the shown space only (one run per space), a Fixed folder button's in the whole
// workspace (one run for it).
export function runsOf(terms, ws, button, spaceId = null) {
  const key = runKey(ws, button.id);
  return (terms ?? [])
    .filter((t) => t?.labels?.[RUN_LABEL] === key && t.state === "live")
    .filter((t) => button.folderMode === "fixed" || (spaceId && t.labels["herdr.space"] === localId(spaceId)))
    .map((t) => ({ terminal: t.address, tab: t.labels["herdr.tab"] ?? null, space: t.labels["herdr.space"] ?? null, running: isRunning(t), at: t.created_ms ?? 0 }))
    .sort((a, b) => b.at - a.at);
}

// A button's state here: "starting" (clicked, and its command not seen running nor ended yet), "running",
// or "idle". start: { at, terminal } from the click (terminal once tab.new made it), or null. A started
// run's terminal shows up labelled before its command holds it (Herdr's login shell loads its profile
// first, and the core reads the foreground about twice a second), so a labelled terminal that isn't
// running yet still counts as starting: settleStarts() ends it.
export function stateOf(runs, start = null, now = Date.now()) {
  if (runs.some((r) => r.running)) return "running";
  if (start?.at && now - start.at < STARTING_MS) return "starting";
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

// What an exit file holds: the code as a number once the command ended, else null ("running", nothing).
// runId: the start's own id (runArgv()'s second word, written after the state); given, a file from another
// run of the same terminal address (an older one, or a Restart's, which has none) doesn't count.
export function exitCodeOf(text, runId = null) {
  const m = /^\s*(-?\d+)(?:[ \t]+(\S+))?\s*$/.exec(String(text ?? ""));
  if (!m) return null;
  if (runId != null && m[2] !== String(runId)) return null;
  return Number(m[1]);
}

// The run a click shows: the newest one still running.
export const runToShow = (runs) => runs.find((r) => r.running) ?? null;

// The script every run goes through: notes "running" and then the exit code in
// ~/.herdr/cache/run-buttons/<terminal>.exit, and runs the command in the person's shell. Its traps
// aren't "ignore", so the command still gets Ctrl+C, and the script lives to write the code after it.
// No single quotes inside: restartLine() quotes it whole.
export const RUN_SCRIPT = [
  'f="$HOME/.herdr/cache/run-buttons/${HC_TERMINAL_ID:-unknown}.exit"',
  'mkdir -p "${f%/*}" 2>/dev/null',
  'printf "running %s\\n" "$2" > "$f" 2>/dev/null',
  "trap : INT TERM",
  '"${SHELL:-/bin/sh}" -c "$1"',
  "c=$?",
  'printf "%s %s\\n" "$c" "$2" > "$f" 2>/dev/null',
  'exit "$c"',
].join("\n");

// tab.new's argv for a command: through runbutton.sh beside this file (script: its path), or, on
// another machine where that file isn't, through the same lines given to sh -c.
// runId (a start's id) goes in as the second word, written beside the state in the exit file (exitCodeOf()).
export const runArgv = (command, script = null, runId = null) => {
  const words = runId == null ? [command] : [command, String(runId)];
  return script ? ["sh", script, ...words] : ["sh", "-c", RUN_SCRIPT, "sh", ...words];
};

// A word for a POSIX shell, quoted when it needs to be.
export const shQuote = (s) => (/^[A-Za-z0-9_@%+=:,./-]+$/.test(String(s)) ? String(s) : `'${String(s).replace(/'/g, `'\\''`)}'`);

// The line typed into a run's tab to start its command again there (Restart), in its folder.
export const restartLine = (command, script = null, dir = null) =>
  (dir ? `cd ${shQuote(dir)} && ` : "") + runArgv(command, script).map(shQuote).join(" ");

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
