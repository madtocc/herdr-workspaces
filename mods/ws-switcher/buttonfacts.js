// Run buttons: the rules that whoever starts, stops or lists them goes by, with no imports: the tab bar (runfacts.js
// hands them on, with what only the bar draws) and the part for phones (ws-switcher's copy, phone/buttons.js).
// runfacts.js says what the files and the labels are.

export const RUN_LABEL = "ws.run";
// The space a Current space run started from, on a run in the bottom terminal panel (it has no herdr.space:
// that would put it in a tab). A run moved out to a tab keeps it beside its new herdr.space.
export const RUN_SPACE = "ws.run.space";
// The space a run belongs to: its tab's, else the one it started from in the panel.
export const runSpaceOf = (t) => t?.labels?.["herdr.space"] || t?.labels?.[RUN_SPACE] || null;
// The real folder of the place a run from a phone was started for, on a Current space button's run: that place often has
// no space open yet. Whoever draws the button in a space counts it by this (runsOf()). It's a path: never handed to a phone.
export const RUN_AT = "ws.run.at";
// The press of a phone a run is from: its start's own id too, so its exit file names it.
export const RUN_ACT = "ws.run.act";
export const STARTING_MS = 8000; // a click's run counts as starting until its tab shows up, at most this long

export const commandsFile = (home, ws) => `${home}/.herdr/workspaces/${ws}/commands.json`;
export const allowedFile = (home) => `${home}/.herdr/workspaces/.run-commands.json`;
export const runKey = (ws, id) => `${ws}/${id}`;

// Where JSON.parse stopped, as a line number, when its message gives a position (node: "at position
// 41", or "(line 7 column 3)"); null when it doesn't.
export function errorLine(text, message) {
  const m = /line (\d+)/i.exec(message);
  if (m) return Number(m[1]);
  const p = /position (\d+)/i.exec(message);
  if (!p) return null;
  return String(text).slice(0, Number(p[1])).split("\n").length;
}

export const str = (v) => (typeof v === "string" ? v.trim() : "");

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

// A subfolder of the space: relative, and staying inside it.
export const badSubfolder = (sub) => {
  const s = str(sub);
  if (!s) return null;
  if (s.startsWith("/") || s.startsWith("~")) return "The subfolder is inside the space: write it without / or ~ at the start.";
  if (s.split("/").includes("..")) return "The subfolder is inside the space: no .. in it.";
  return null;
};

export const expandHome = (p, home) => (p === "~" ? home : p.startsWith("~/") ? `${home}${p.slice(1)}` : p);
export const joinPath = (a, b) => (b ? `${a.replace(/\/+$/, "")}/${b.replace(/^\/+/, "")}` : a);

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

// Ids are local to their machine in labels; spaces() gives another machine's with a "<machine>/" prefix.
export const localId = (id) => String(id ?? "").split("/").pop();

// Whether a run's command is still going: its terminal is live and a program other than its shell holds it.
export const isRunning = (t) => t?.state === "live" && Boolean(t.foreground) && t.foreground.pid !== t.pid;

// A button's runs that count here, newest first, each { terminal, tab, space, running, failed, code, at }:
// a Current space button's in the shown space only (one run per space), a Fixed folder button's in the
// whole workspace (one run for it). exits: { terminal: its exit file's text } (failedExit()). at: the shown
// space's real folder, when it's known: a run from a phone that no space has yet counts in the one at its folder.
export function runsOf(terms, ws, button, spaceId = null, exits = {}, at = null) {
  const key = runKey(ws, button.id);
  return (terms ?? [])
    .filter((t) => t?.labels?.[RUN_LABEL] === key && t.state === "live")
    .filter((t) => button.folderMode === "fixed" || (spaceId && runSpaceOf(t) === localId(spaceId))
      || Boolean(at && !runSpaceOf(t) && t.labels[RUN_AT] === at))
    .map((t) => {
      const running = isRunning(t);
      const failed = !running && failedExit(exits?.[t.address]);
      return { terminal: t.address, tab: t.labels["herdr.tab"] ?? null, space: runSpaceOf(t), drawer: Boolean(t.labels["ws.drawer"]), running, failed,
        code: failed ? exitFacts(exits[t.address]).code : null, at: t.created_ms ?? 0 };
    })
    .sort((a, b) => b.at - a.at);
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

// Allow & Run: a button runs at once only when .run-commands.json holds its command exactly. allowed: that
// file parsed (null when missing or broken). { ok } or { ok: false, old } (the command allowed before,
// struck through in the dialog; null when there was none).
export function allowCheck(allowed, ws, button) {
  const all = allowed && typeof allowed === "object" && !Array.isArray(allowed) ? allowed : {};
  const was = all[runKey(ws, button.id)];
  if (was === button.command) return { ok: true };
  return { ok: false, old: typeof was === "string" && was.trim() ? was : null };
}

// .run-commands.json's data with this command allowed for the button, everything else in it kept.
export function withAllowed(data, ws, id, command) {
  const all = data && typeof data === "object" && !Array.isArray(data) ? { ...data } : {};
  all[runKey(ws, id)] = command;
  return all;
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

// A panel run's argv (hc run): runbutton.sh with the command and the start's id, then a login shell in its
// place when it ends, so the tab stays at a prompt (Restart types its line there). The wrapper's own INT and
// TERM are caught (`:`), not ignored, so Ctrl+C and Stop reach runbutton.sh, which traps them itself, and the
// wrapper still gets to the shell. The shell is the same process as the wrapper (exec), so isRunning() sees
// the command as a child of the terminal's own process.
export const PANEL_WRAP = 'set -m; trap : INT TERM; sh "$0" "$1" "$2"; trap - INT TERM; set +m; exec "${SHELL:-/bin/sh}" -l';
export const panelArgv = (command, script, runId) => ["sh", "-c", PANEL_WRAP, script, command, String(runId)];

// What a Stop gives a command before the next one, in ms: Ctrl+C, SIGTERM, SIGKILL.
export const STOP_GRACE = [8000, 3000, 2000];

// The name of a button's lock (bin/herdr-ws-once `card`, by cardhold.js): one start of a button at a time, whoever starts it.
// It's a file's name, so of a long id only the beginning is in it, and a number made of the whole.
export const lockName = (id) => {
  const all = encodeURIComponent(id);
  if (all.length <= 150) return `run-${all}`;
  let a = 5381, b = 52711;
  for (const c of all) { a = Math.imul(a, 33) ^ c.charCodeAt(0); b = Math.imul(b, 31) + c.charCodeAt(0) | 0; }
  return `run-${all.slice(0, 120)}-${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
};
