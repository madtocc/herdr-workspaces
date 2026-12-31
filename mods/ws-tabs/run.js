// Run buttons in the tab bar (runfacts.js has the rules and the files): the group at the bar's right
// end (the pinned buttons, then the ▶ Run icon, in one outlined box), the Run menu under the ▶, a
// button's own menu (its right-click, and a Run menu row's ⋯), and the New / Edit button dialog.
// The menus and the dialogs are popups of this mod (props.runMenu, props.runItem, props.runDialog,
// props.runAllow: Allow & Run). What a click does is asked of the bar's main copy (shared RUN_ASK), which
// starts, shows, stops and restarts runs and opens commands.json floating: a popup's tasks end when it
// closes. That copy also reads how runs ended (lookExits(), shared EXITS) when render sees a run start,
// end or go, so a failed one gets its red dot; never from render itself.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input, Scrollbar } from "gpui-base";
import { spaces, terminals, focused, exec, hc, run, window, openOverlay, closeOverlay, shared, setShared, props, notify, home, appHome, readTextFile, writeTextFile, pickFolder, watchFolder, keys as herdrKeys } from "herdr";
import { pushAsk } from "./views.js";
import { openFloating } from "./floatfile.js";
import { holdBy, Held } from "./cardhold.js";
import * as Drawer from "./drawer.js";
import {
  RUN_LABEL, RUN_SPACE, RUN_AT, STOP_GRACE, lockName, runKey, loadCommands, saveButton, deleteButton, checkDraft, resolveFolder, folderAsWritten, whereWords, readBack,
  runsOf, runSpaceOf, stateOf, runToShow, isRunning, runArgv, panelArgv, restartLine, settleStarts, exitCodeOf, liveRunIds, badSubfolder,
  runningElsewhere, failedExit, seenText, runTerminals, exitLookKey, exitsUnsure, focusSeen, allowCheck, allowCommand, readAllowed,
  commandsFile, EMPTY_FILE, STARTING_MS, tipWords, failedClick, allowDuplicate, commandLines, commandRows, rowsBelow, belowWords, CMD_ROWS_MAX,
  moveButton, canMove, altArrowsFree, buttonWidth, btnKey, playDot, playTip, PLAY_W,
} from "./runfacts.js";

export const STORE = "workspaces.run.buttons";   // { [ws]: { text, buttons, error, line } }, read by the bar's main copy
export const ASK = "workspaces.run.ask";         // what a click asked of the bar's main copy
export const STARTING = "workspaces.run.starting"; // { "<ws>/<id>/<space>": { at, terminal } }: a click's run until its terminal shows up labelled
export const EXITS = "workspaces.run.exits";       // { terminal: its exit file's text }: run terminals here whose command isn't running
export const PLACES = "workspaces.run.places";     // { folder: its real path }: of the spaces shown while a run from a phone has no space of its own
export const MENU_W = 320, ITEM_W = 240, DIALOG_W = 460, ALLOW_W = 460;

const io = { home, readTextFile: (p) => readTextFile(p), writeTextFile };
const SCRIPT = () => `${appHome()}/mods/ws-tabs/runbutton.sh`;
const tilde = (p) => { const h = home(); return p === h ? "~" : String(p ?? "").startsWith(`${h}/`) ? `~${p.slice(h.length)}` : p; };
const defOf = (ws) => (shared("workspaces.defs") ?? []).find((d) => d.id === ws) ?? null;
export const buttonsOf = (ws) => (ws ? shared(STORE)?.[ws] ?? null : null);
const localId = (id) => String(id ?? "").split("/").pop();

// The shown space of the shown workspace (null while it has none and Herdr shows another's).
const shownSpace = () => (shared("workspaces.covered") ? null : spaces().find((s) => s.active) ?? null);
const startKey = (ws, id, space) => `${ws}/${id}/${space ?? ""}`;
// A toast: a short title (what didn't happen), and why with what to do in its body.
const toast = (title, body) => notify({ title, ...(body ? { body } : {}), level: "warning" });

// Reads a workspace's commands.json again; shared only when its text changed (every mod re-renders on a set).
export async function refreshButtons(ws) {
  if (!ws) return;
  const c = await loadCommands(io, ws).catch((e) => ({ text: null, buttons: [], error: String(e?.message ?? e), line: null }));
  const all = shared(STORE) ?? {};
  if (all[ws] && all[ws].text === c.text && all[ws].error === c.error) return;
  setShared(STORE, { ...all, [ws]: { text: c.text, buttons: c.buttons, error: c.error, line: c.line } });
}

// Keeps the shown workspace's buttons current without a poll: watches ~/.herdr/workspaces/<ws>
// (watchFolder) and, each pass, arms the next watch first and then reads commands.json (it's shared only
// when its text changed), so a change between two watches (an editor's write-then-rename, a second edit
// during the read) is never lost. One watch per bar main copy (view.runWatch); a new workspace cancels the
// old one. A watch Herdr refuses (64 folders at most; an idle one can be reclaimed) reads the file once,
// marks the workspace as waiting (so render doesn't ask again at once) and tries again WATCH_RETRY later,
// once (a one-shot, armed again only while it keeps failing). Called from a timer the bar's render queues
// when the shown workspace changed, and from that retry; never from render.
export const WATCH_RETRY = 10000;
export function watchButtons(view, ws, cx) {
  if (view.runWatch?.ws === ws) return;
  view.runWatch?.current?.cancel?.();
  const me = ws ? { ws, current: null } : null;
  view.runWatch = me;
  if (!me) return;
  const dir = `${home()}/.herdr/workspaces/${ws}`;
  cx.spawn(async (cx) => {
    for (;;) {
      if (view.runWatch !== me) return;
      let failed = false;
      try { me.current = watchFolder(dir); } catch { failed = true; }
      await refreshButtons(ws);
      if (!failed) { try { await me.current; } catch { failed = true; } }
      if (view.runWatch !== me) return;
      if (failed) {
        me.waiting = true;
        cx.timer.after(WATCH_RETRY, (cx) => {
          if (view.runWatch !== me) return; // another workspace since
          view.runWatch = null;
          watchButtons(view, ws, cx);
        });
        return;
      }
    }
  });
}

// A button's runs and state here.
export function stateHere(ws, b, space = shownSpace(), terms = terminals()) {
  const runs = runsOf(terms, ws, b, space?.id ?? null, shared(EXITS) ?? {}, space && !space.machine ? shared(PLACES)?.[space.folder] ?? null : null);
  return { runs, state: stateOf(runs, shared(STARTING)?.[startKey(ws, b.id, b.folderMode === "fixed" ? "" : space?.id)] ?? null) };
}

// --- how runs ended (the bar's main copy; render only compares exitKey() and queues lookExits())

const exitFile = (terminal) => `${home()}/.herdr/cache/run-buttons/${terminal}.exit`;
const recent = new Map(); // terminal -> when a run was started or restarted in it (exitsUnsure())
// A run from a phone may have no space yet, only the real folder it was started for (runsOf()): then the shown space's folder counts too.
const spaceless = () => terminals().some((t) => t.state === "live" && t.labels?.[RUN_LABEL] && t.labels[RUN_AT] && !runSpaceOf(t));
const folderToLook = () => { const s = shownSpace(); return s && !s.machine && s.folder && spaceless() ? s.folder : null; };
export const exitKey = () => `${exitLookKey(terminals(), shared(STARTING))} ${folderToLook() ?? ""}`;
// The real path of the shown space's folder, looked up once for each.
async function lookPlace() {
  const folder = folderToLook();
  if (!folder || shared(PLACES)?.[folder]) return;
  const r = await exec("sh", ["-c", 'cd "$1" && pwd -P', "sh", folder], { timeout: 10000 }).catch(() => null), at = r?.code === 0 ? r.stdout.replace(/\n$/, "") : null;
  if (at) setShared(PLACES, { ...(shared(PLACES) ?? {}), [folder]: at });
}
export const failedTerminals = () => Object.entries(shared(EXITS) ?? {}).filter(([, x]) => failedExit(x)).map(([a]) => a);
// The failed run's terminal focus just moved to (its failure is seen), or null.
export const focusAck = (prev, now) => focusSeen(prev, now, failedTerminals());

// Reads the exit file of every run terminal here whose command isn't running into shared EXITS (set only
// when something changed). A terminal being stopped keeps what it had: Stop marks its file seen when it's
// done, so its run never flashes red. Returns true while a run started or restarted lately has no code yet
// (a quick command the core may never have seen running): the caller looks again once, a little later.
export async function lookExits() {
  await lookPlace();
  const was = shared(EXITS) ?? {};
  const next = {};
  for (const t of runTerminals(terminals())) {
    if (isRunning(t)) continue;
    if (stopping.has(t.address)) { if (t.address in was) next[t.address] = was[t.address]; continue; }
    next[t.address] = await readTextFile(exitFile(t.address)).catch(() => null) ?? null;
  }
  const now = shared(EXITS) ?? {};
  const keys = new Set([...Object.keys(now), ...Object.keys(next)]);
  if ([...keys].some((k) => now[k] !== next[k])) setShared(EXITS, next);
  const at = Date.now();
  for (const [a, when] of recent) if (at - when >= STARTING_MS) recent.delete(a);
  return exitsUnsure(terminals(), next, Object.fromEntries(recent), at);
}

// A run's failure is seen (its tab shown, Stop, the button run again): its exit file gets " seen" (only
// while it still holds that line), and EXITS follows at once.
export async function ackExit(terminal) {
  if (!terminal || String(terminal).includes("/")) return;
  const file = exitFile(terminal);
  const text = await readTextFile(file).catch(() => null);
  const seen = text == null ? null : seenText(text);
  if (seen) await writeTextFile(file, seen, text).catch(() => null);
  const after = await readTextFile(file).catch(() => null);
  const all = shared(EXITS) ?? {};
  if (terminal in all && all[terminal] !== after) setShared(EXITS, { ...all, [terminal]: after });
}

// Ends the starts that are over (settleStarts()): reads the exit file of each start's terminal here (one on
// another machine waits for its first sight running, or STARTING_MS). The bar's main copy, twice a second.
export async function settleStarting() {
  const starts = shared(STARTING);
  if (!starts || !Object.keys(starts).length) return;
  const codes = {};
  for (const s of Object.values(starts)) {
    if (!s?.terminal || s.terminal.includes("/")) continue;
    codes[s.terminal] = exitCodeOf(await readTextFile(`${home()}/.herdr/cache/run-buttons/${s.terminal}.exit`).catch(() => null), s.at);
  }
  const now = shared(STARTING);
  const next = settleStarts(now, terminals(), (t) => codes[t] != null);
  if (next !== now) setShared(STARTING, next);
}

// --- asks: a click anywhere (the bar, a menu, the dialog) asks; the bar's main copy does it

let asked = 0;
// action: "click" (run, or show its running or failed tab), "another", "again" (a failed button's Run
// again: a new run), "stop", "restart", "editfile" (commands.json floating; id null).
export function ask(action, ws, id) {
  const now = Date.now();
  setShared(ASK, pushAsk(shared(ASK), { action, ws, button: id }, now, `${now}-${++asked}-${Math.random().toString(36).slice(2, 7)}`));
}
let seen = null; // module state, shared by the bar copies of every window: each ask is done once
export function takeAsks() {
  const q = Array.isArray(shared(ASK)) ? shared(ASK) : [];
  const was = new Set(seen ?? q.map((a) => a?.id)); // the first look takes nothing from before
  seen = q.map((a) => a?.id);
  return q.filter((a) => a && !was.has(a.id) && Date.now() - (a.at ?? 0) < 10000);
}

const wait = (cx, ms) => new Promise((resolve) => cx.timer.after(ms, () => resolve()));

// Runs an app command and returns what it made ({ space, tab, terminal }), as the board does.
async function herdr(command, args) {
  const r = await exec("herdr-app", ["do", command, JSON.stringify(args)], { timeout: 60000 });
  let out = null;
  try { out = JSON.parse(r.stdout); } catch {}
  if (!out || out.error) throw new Error(out?.error || String(r.stderr ?? "").trim() || `herdr-app do ${command} failed`);
  return out;
}

// Stop and Restart take seconds (Ctrl+C's grace), so they don't wait in the queue nor hold it: the bar's
// main copy runs each in a task of its own (offQueue()), one at a time per terminal (stopping). Starts stay
// in the queue, in order, which F7's one-tab rule needs; a Restart with nothing running asks for a click.
export const offQueue = (a) => a?.action === "stop" || a?.action === "restart";
const stopping = new Set();

// Does one ask, in the bar's main copy.
export async function doAsk(a, cx, view = null) {
  if (a.action === "editfile") return editCommands(a.ws);
  const ws = a.ws, b = buttonsOf(ws)?.buttons?.find((x) => x.id === a.button);
  if (!b) return;
  const space = shownSpace();
  const { runs, state } = stateHere(ws, b, space);
  const shown = runToShow(runs);
  const live = shown?.running ? shown : null;
  if (a.action === "click") {
    if (live) return showRun(live);
    // A failed one: its tab first, which clears its red (the error is read before anything runs again). When
    // that tab is the one in front already, the error was read there: this click clears the red and runs it.
    if (shown?.failed) {
      if (state !== "starting" && failedClick(focused()?.terminal ?? null, shown) === "run") {
        await ackExit(shown.terminal);
        return start(ws, b, space, a.action, a.at, view, cx);
      }
      showRun(shown);
      return ackExit(shown.terminal);
    }
    if (state === "starting") return; // a second click before its tab is there (F7)
    return start(ws, b, space, a.action, a.at, view, cx);
  }
  if (a.action === "another" || a.action === "again") return start(ws, b, space, a.action, a.at, view, cx);
  if (offQueue(a)) {
    if (!live) { if (a.action === "restart") ask("click", ws, b.id); return; }
    if (stopping.has(live.terminal)) return; // already being stopped or restarted
    // Held from here, through a Restart's checks (its folder, the allow list), so a second one can't begin meanwhile.
    stopping.add(live.terminal);
    try { await stopOrRestart(a, ws, b, live, cx); } finally { stopping.delete(live.terminal); }
  }
}

// Stop and Restart act in the run's own space, not the shown one: a Fixed folder button has one run for the
// workspace, in whichever space it was started, and the folder it restarts in, the machine its signals go
// to and the machine its restart line is typed for are that space's (F6, AC6). A Restart checks all of it
// first (its folder, the allow list) and refuses before it stops anything.
async function stopOrRestart(a, ws, b, live, cx) {
  const at = live.space ? null : terminals().find((t) => t.address === live.terminal)?.labels?.[RUN_AT];
  const own = spaces().find((s) => (at ? !s.machine && shared(PLACES)?.[s.folder] === at : localId(s.id) === live.space)) ?? null;
  // A Fixed folder run in the bottom panel belongs to no space: it restarts in its own folder.
  const loose = !own && live.drawer && b.folderMode === "fixed";
  // A stopped run is never a failure, whatever code the stop gave it: its exit file is marked seen.
  if (a.action === "stop") {
    if (!(await stop(live, own, cx))) toast(`${b.name} didn't stop`, "It's still running after Ctrl+C, SIGTERM and SIGKILL. Look in its tab.");
    else await ackExit(live.terminal);
    return;
  }
  if (!own && !loose) return toast(`${b.name} didn't restart`, "The space its tab is in isn't open any more.");
  const where = place(ws, b, own);
  if (where.error) return toast(`${b.name} didn't restart`, where.error);
  const missing = await folderMissing(b, own, where);
  if (missing) return toast(`${b.name} didn't restart`, missing);
  if (!(await allowed(ws, b, own, a.action, a.at))) return;
  // Held from before the stop until it runs again: a phone would find the button free in between.
  const held = own?.machine ? null : await takeLock(ws, b);
  if (held === false) return;
  try { await restart(b, live, own, where, cx); } finally { await held?.free(); }
}

async function restart(b, live, own, where, cx) {
  if (!(await stop(live, own, cx))) return toast(`${b.name} didn't restart`, "It didn't stop, so it wasn't started again. Look in its tab.");
  await ackExit(live.terminal);
  // hc send waits while someone has typed at that prompt: this waits 5 s at most, and the send goes on
  // by itself after that. The restart has an id of its own in the exit file, as a start does.
  const id = Date.now();
  recent.set(live.terminal, id);
  const sent = hc(["send", live.terminal, restartLine(b.command, own?.machine ? null : SCRIPT(), where.dir, id)]).then(() => true, () => false);
  const r = await Promise.race([sent, wait(cx, 5000).then(() => null)]);
  if (r === null) toast(`${b.name} restarts once its prompt is free`, "Something is typed at its prompt: it runs after that line.");
  else if (!r) toast(`${b.name} didn't restart`, "Its command couldn't be typed into its tab.");
  showRun(live);
  for (let i = 0; r && i < 15 && !isRunning(terminals().find((t) => t.address === live.terminal)); i++) await wait(cx, 200);
}

// Where a button runs from a space (the shown one for a start, a run's own for a restart): { dir } or
// { error } (what the toast says).
function place(ws, b, space) {
  const def = defOf(ws);
  // A Fixed folder button runs in the bottom panel on this computer, with no space open too.
  if (!space && b.folderMode !== "fixed") return { error: `Open a space in ${def?.name ?? "this workspace"} first: a Current space button runs in the shown space's folder.` };
  if (b.folderMode === "fixed" && space?.machine) return { error: `${b.name} runs in a folder on this computer, and ${space.name} is on ${space.machine}. Show a space on this computer to run it.` };
  const r = resolveFolder(b, { spaceFolder: space?.folder ?? null, root: def?.root ?? null, home: home() });
  if (r.error === "noSpace") return { error: `${space?.name ?? "This workspace"} has no folder to run ${b.name} in.` };
  return r;
}

// Allow & Run (AC9): whether the button's command is the one .run-commands.json allows for it. When it
// isn't (added or changed outside the dialog), the confirmation opens instead, with the exact command and
// the folder it would run in here, and its Allow & Run asks `action` again once it has allowed it.
let allowUp = null; // { key, at }: the dialog opened last. A click made before it opened is a double-click's
// second one (allowDuplicate()); an ask after it is a real one, also right after Cancel or ×.
async function allowed(ws, b, space, action, askedAt = null) {
  const a = await readAllowed(io);
  const c = allowCheck(a.data, ws, b);
  if (c.ok) return true;
  const key = runKey(ws, b.id);
  if (allowDuplicate(allowUp, key, askedAt)) return false;
  allowUp = { key, at: Date.now() };
  const where = place(ws, b, space);
  openOverlay({ mod: "ws-tabs", kind: "dialog", modal: true, width: ALLOW_W, height: allowHeight(b.command, c.old, Boolean(a.error)),
    props: { runAllow: { ws, id: b.id, name: b.name, action, command: b.command, old: c.old, dir: where.dir ? tilde(where.dir) : null, broken: a.error ?? null } } });
  return false;
}

// Edit commands.json (the Run menu, its F3 banner, Allow & Run): the file floating in Files' one-file
// editor (ADR-0001, floatfile.js), made as an empty list first when there's none. The bar's folder watch
// reads it again after each save.
async function editCommands(ws) {
  if (!ws) return;
  await openFloating(commandsFile(home(), ws), { kind: "window", starter: EMPTY_FILE });
}

// Whether the folder `where.dir` is there (test -d, on the space's machine): null when it is, else what the
// toast says (a Fixed folder's own path, or the subfolder that isn't in the space).
async function folderMissing(b, space, where) {
  const ok = await exec("test", ["-d", where.dir], { ...(space?.machine ? { on: space.machine } : {}), timeout: 10000 }).then((r) => r.code === 0).catch(() => false);
  if (ok) return null;
  if (b.folderMode === "fixed") return `Its folder ${tilde(where.dir)} doesn't exist.`;
  return `${b.subfolder || "Its folder"} isn't in ${space?.name ?? "the shown space"}. Change its folder with Edit….`;
}

// Start keys being started right now. Module state, shared by the bar copies of every window (as `seen` is):
// each window's copy has a queue of its own, and a second click can reach another copy while this one is
// still checking the folder and the allow list, before STARTING says "starting": that copy would see the
// button idle and open a second tab (F7). It drops the click instead.
const starting = new Set();
const lock = holdBy({ exec, file: () => `${appHome()}/mods/ws-switcher/bin/herdr-ws-once`, none: () => window()?.platform === "windows" }, "window");
// One start of a button at a time, whoever starts it: a phone takes the same lock. false: somebody has it, which is said (its first
// start may be in another space, where nothing of it shows here); null: none can be taken here, so it starts as if it were alone.
async function takeLock(ws, b) {
  try { return await lock({ ws, card: lockName(b.id) }); } catch (e) {
    if (!(e instanceof Held)) return null;
    toast(e.by === "phone" ? `${b.name} is being started from a phone` : `${b.name} is still starting`);
    return false;
  }
}

// Starts a button's command, and labels its terminal: on this computer in a new tab of the bottom terminal
// panel named after it (drawer.js startRun(); the view shown above stays), labelled ws.run and, for a
// Current space button, ws.run.space with the space it ran from; for a space on another machine in a new
// tab named after it in that space, as before. Running it again clears the red of its failed runs here.
async function start(ws, b, space, action = "click", askedAt = null, view = null, cx = null) {
  const where = place(ws, b, space);
  if (where.error) return toast(`${b.name} didn't run`, where.error);
  const panel = Boolean(view?.drawerQueue && cx) && !space?.machine;
  if (!panel && !space) return toast(`${b.name} didn't run`, "Open a space to run it in.");
  const key = startKey(ws, b.id, b.folderMode === "fixed" ? "" : space.id);
  if (starting.has(key)) return;
  starting.add(key); // before the first await; from the tab being made on, STARTING says it
  let held = null, made = null;
  try {
    if (!space?.machine) held = await takeLock(ws, b);
    if (held === false) return;
    // It may have been started from a phone since the click.
    const there = action === "click" && held ? stateHere(ws, b, space).runs.find((r) => r.running) : null;
    if (there) return showRun(there);
    const missing = await folderMissing(b, space, where);
    if (missing) return toast(`${b.name} didn't run`, missing);
    if (!(await allowed(ws, b, space, action, askedAt))) return;
    const failed = stateHere(ws, b, space).runs.filter((r) => r.failed);
    const at = Date.now();
    const mark = (v) => { const s = { ...(shared(STARTING) ?? {}) }; if (v) s[key] = v; else delete s[key]; setShared(STARTING, s); };
    mark({ at, terminal: null });
    try {
      if (panel) {
        // `at` goes in as the run's id, so only this run's exit file can end its start (settleStarting()).
        const labels = { [RUN_LABEL]: runKey(ws, b.id), ...(b.folderMode === "fixed" ? {} : { [RUN_SPACE]: localId(space.id) }) };
        const terminal = await Drawer.startRun(view, cx, { ws, folder: where.dir, name: b.name, labels, argv: panelArgv(b.command, SCRIPT(), at) });
        if (!terminal) { mark(null); return; }
        made = { terminal };
        recent.set(terminal, at);
      } else {
        setShared("workspaces.screen", null);
        made = await herdr("tab.new", { space: space.id, name: b.name, folder: where.dir, argv: runArgv(b.command, space.machine ? null : SCRIPT(), at) });
        if (made.terminal) { recent.set(made.terminal, at); await hc(["label", made.terminal, `${RUN_LABEL}=${runKey(ws, b.id)}`]); }
      }
      // Starting until terminals() shows it with its label (stateOf()): a second click meanwhile does nothing.
      mark(made.terminal ? { at, terminal: made.terminal } : null);
      for (const r of failed) await ackExit(r.terminal);
    } catch (e) {
      mark(null);
      toast(`${b.name} didn't run`, String(e?.message ?? e));
    }
  } finally {
    starting.delete(key);
    // Given back once the terminal is listed: whoever comes next sees it.
    if (held) {
      for (let i = 0; cx && made?.terminal && i < 15 && !terminals().some((t) => t.address === made.terminal); i++) await wait(cx, 200);
      await held.free();
    }
  }
}

// Shows a run's tab (in its space), back from a view shown full size.
export function showRun(r) {
  // In the bottom terminal panel: it opens there on its tab, the view shown above stays.
  if (r.drawer) { Drawer.ask("focus", { terminal: r.terminal }); return; }
  if (shared("workspaces.screen")) setShared("workspaces.screen", null);
  const sp = spaces().find((s) => localId(s.id) === r.space);
  const tab = sp?.tabs?.find((c) => localId(c.id) === r.tab);
  if (sp && !sp.active) run("space.select", { id: sp.id });
  if (tab) run("tab.select", { id: tab.id });
  run("pane.focus", { terminal: r.terminal });
}

// Stops a run's command, as Ctrl+C in its tab does. A command still running 8 s later (a tool that cleans
// up after Ctrl+C gets that long) gets SIGTERM, its whole job; 3 s after that SIGKILL. Its tab stays at the
// shell's prompt. True once it stopped; false when it outlived all three (the caller says so).
async function stop(r, space, cx) {
  const fg = () => terminals().find((t) => t.address === r.terminal);
  const until = async (ms) => { for (let i = 0; i < ms / 200; i++) { await wait(cx, 200); if (!isRunning(fg())) return true; } return false; };
  const signal = async (sig) => {
    const pid = fg()?.foreground?.pid;
    if (pid) await exec("sh", ["-c", `g=$(ps -o pgid= -p "$1" | tr -d " "); [ -n "$g" ] && kill -${sig} -- "-$g"`, "sh", String(pid)],
      { ...(space?.machine ? { on: space.machine } : {}), timeout: 10000 }).catch(() => null);
  };
  await hc(["keys", r.terminal, "ctrl+c"]).catch(() => null);
  if (await until(STOP_GRACE[0])) return true;
  await signal("TERM");
  if (await until(STOP_GRACE[1])) return true;
  await signal("KILL");
  return until(STOP_GRACE[2]);
}

// --- the bar's group

const dot = (t, state, size = 6) => state === "running" ? div().size(size).flex_none().rounded(size / 2).bg(t.ansi2 ?? t.done)
  : state === "failed" ? div().size(size).flex_none().rounded(size / 2).bg(t.blocked)
    : state === "starting" ? div().size(size).flex_none().rounded(size / 2).border(1).border_color(t.dim) : null;

const spaceName = (id) => spaces().find((s) => localId(s.id) === id)?.name ?? null;

// What a button's tooltip says (runfacts.js tipWords()), from what's known here.
function buttonTip(b, state, space, runs, elsewhere) {
  const shown = runToShow(runs);
  return tipWords(b, state, {
    where: whereWords(b, space?.name),
    here: !space || !shown || shown.space === localId(space.id),
    runSpace: spaceName(shown?.space),
    code: shown?.code ?? null,
    elsewhere: elsewhere.map(spaceName).filter(Boolean),
  });
}

// The group: pinned buttons and the ▶, in one outlined box. o: { ws, space, menuUp(which), onPlay(e, cx),
// onButtonDown(e, cx) (the press: where it was, for the menus), shown (how many pinned buttons fit: the
// rest fold into the ▶, AC11; all when not given), measure(key, size, cx) (a button's width as drawn),
// onPlayBounds(bounds) (where the ▶ is, for the palette's Run…) }.
// The ▶ holds the folded and the unpinned buttons: while one of them failed it has a red dot, else while
// one runs a green one (playDot()), and its tooltip names them (playTip()).
export function group(t, o) {
  const entry = buttonsOf(o.ws);
  const all = entry?.buttons ?? [];
  const pinned = all.filter((b) => b.pinned);
  const shown = pinned.slice(0, o.shown ?? pinned.length);
  const terms = terminals();
  const playOpen = o.menuUp("run");
  const stateOfB = (b) => stateHere(o.ws, b, o.space, terms);
  const drawn = new Set(shown.map((b) => b.id));
  const held = all.filter((b) => !drawn.has(b.id)).map((b) => ({ name: b.name, state: stateOfB(b).state }));
  const heldDot = playDot(held.map((h) => h.state));
  const item = (b) => {
    const { state, runs } = stateOfB(b);
    const up = o.menuUp(`run:${b.id}`);
    return h_flex().id(`run-${b.id}`).h(23).px(8).gap(6).rounded(6).flex_none().items_center().text_size(12.5)
      .bg(up ? t.selected : t.chrome).text_color(up ? t.foreground : t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
      // Its width as drawn, with or without its dot, for folding (main.js; runfacts.js foldBar()).
      .when(Boolean(o.measure), (el) => el.on_size_change((size, cx) => o.measure(btnKey(b, state), size, cx)))
      .when(!up && !o.drag, (el) => el.tooltip(buttonTip(b, state, o.space, runs, runningElsewhere(terms, o.ws, b, o.space?.id ?? null))))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); o.onButtonDown?.(e); })
      .on_click(() => ask("click", o.ws, b.id))
      .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); o.onButtonDown?.(e); openItem(o.ws, b.id, o.at?.(e)); })
      .child(b.name)
      .when(Boolean(dot(t, state)), (el) => el.child(dot(t, state)));
  };
  return h_flex().id("run-group").h(29).p(2).gap(1).flex_none().items_center().rounded(8).border(1).border_color(t.border)
    .when(Boolean(o.measure), (el) => el.on_size_change((size, cx) => o.measure("run-group", size, cx)))
    .children(shown.map(item))
    .when(shown.length > 0, (el) => el.child(div().w(1).h(14).mx(2).flex_none().bg(t.border)))
    .child(h_flex().id("run-menu-button").relative().w(PLAY_W).h(23).flex_none().items_center().justify_center().rounded(6)
      .bg(playOpen ? t.selected : t.chrome).text_color(playOpen ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .when(!playOpen && !o.drag, (el) => el.tooltip(playTip(held)))
      .when(Boolean(o.onPlayBounds), (el) => el.on_window_mouse_move((e) => o.onPlayBounds(e.bounds ?? null)))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); o.onButtonDown?.(e); })
      .on_click((e, cx) => o.onPlay(e, cx))
      .child(svg("mods/ws-tabs/run.svg").size(12))
      .when(Boolean(heldDot), (el) => el.child(div().id("run-menu-dot").absolute().top(3).right(4).size(6).rounded(3)
        .bg(heldDot === "failed" ? t.blocked : t.ansi2 ?? t.done))));
}

// The bar's pinned buttons here, each with its state (for folding: main.js measures them).
export function pinnedHere(ws, space) {
  const terms = terminals();
  return (buttonsOf(ws)?.buttons ?? []).filter((b) => b.pinned).map((b) => ({ b, state: stateHere(ws, b, space, terms).state }));
}

// A pinned button's width: as drawn last in this state, else estimated (runfacts.js buttonWidth()).
export const widthOf = (widths, { b, state }) => widths.get(btnKey(b, state)) ?? buttonWidth(b.name, state !== "idle");

// A button's own menu (its right-click), under the press when known.
export function openItem(ws, id, at) {
  const b = buttonsOf(ws)?.buttons?.find((x) => x.id === id);
  if (!b) return;
  const { state } = stateHere(ws, b);
  openOverlay({ mod: "ws-tabs", kind: "popup", width: ITEM_W, height: 10 + 24 + (state === "running" ? 3 : state === "failed" ? 2 : 1) * 31 + 11 + 31, ...(at ? { at } : {}), props: { runItem: { ws, id } } });
}

export const openDialog = (ws, id = null) =>
  openOverlay({ mod: "ws-tabs", kind: "dialog", modal: true, width: DIALOG_W, height: 540, props: { runDialog: { ws, id } } });

// Allow & Run's height: a command box is its rows (20px each, CMD_ROWS_MAX at most: it scrolls above that)
// with its padding, border and gap; the footer stays in sight whatever the commands (the body scrolls).
const CMD_ROW_H = 20, CMD_MORE_H = 22; // CMD_MORE_H: the "N more lines below" line under a box that scrolls
const cmdBoxH = (text) => 26 + CMD_ROW_H * Math.min(commandRows(text), CMD_ROWS_MAX) + (rowsBelow(text) ? CMD_MORE_H : 0);
const allowHeight = (command, old, broken) => 18 + 36 + 58 + (old ? cmdBoxH(old) : 0) + cmdBoxH(command) + 24 + (broken ? 34 : 0) + 46 + 18;

// --- the menus (popups: this.sel and this.drill are the copy's own)

const MARK = (t, state) => state === "running" || state === "failed" ? dot(t, state, 7)
  : div().size(7).flex_none().rounded(4).border(1).border_color(t.dim);

const iconBtn = (t, id, icon, tip, action) => h_flex().id(id).size(24).flex_none().items_center().justify_center().rounded(6)
  .text_color(t.muted).hover((s) => s.bg(t.raised).text_color(t.foreground)).tooltip(tip)
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click((_e, cx) => { cx.stop_propagation(); action(); })
  .child(svg(icon).size(14));

// A button's actions, as its menu lists them: running ones get Stop, Restart, Run another; a failed one
// Show its tab and Run again; an idle one Run.
function actionsOf(ws, b, state) {
  const go = (action) => () => { closeOverlay(props().overlay); ask(action, ws, b.id); };
  const edit = () => { closeOverlay(props().overlay); openDialog(ws, b.id); };
  const editRow = [{ line: true }, { id: "edit", icon: "mods/ws-tabs/edit.svg", label: "Edit…", go: edit }];
  if (state === "running") return [{ id: "stop", icon: "mods/ws-tabs/stop.svg", label: "Stop", go: go("stop") }, { id: "restart", icon: "mods/ws-tabs/restart.svg", label: "Restart", go: go("restart") },
    { id: "another", icon: "mods/ws-tabs/run-another.svg", label: "Run another", go: go("another") }, ...editRow];
  if (state === "failed") return [{ id: "show", icon: "mods/ws-tabs/show-tab.svg", label: "Show its tab", go: go("click") },
    { id: "again", icon: "mods/ws-tabs/restart.svg", label: "Run again", go: go("again") }, ...editRow];
  return [{ id: "run", icon: "mods/ws-tabs/run.svg", label: "Run", go: go("click") }, ...editRow];
}

// A failed button's menu says how it ended: "Backend · stopped with exit 1".
const menuTitle = (b, state, runs) => (state === "failed" ? `${b.name} · stopped with exit ${runToShow(runs)?.code}` : b.name);

// A row: its icon, its label and, when it has one, its key on the right (dim). An `off` row is dim and
// does nothing (Move up on the first button).
function itemRows(t, view, items, prefix) {
  return items.map((it, i) => it.line ? div().id(`${prefix}-line-${i}`).h(1).mx(4).my(5).flex_none().bg(t.border)
    : h_flex().id(`${prefix}-${it.id}`).h(31).px(8).gap(9).flex_none().rounded(7).items_center().text_color(it.off ? t.dim : t.foreground)
      .bg(!it.off && view.sel === it.id ? t.hover : t.popover)
      .when(!it.off, (el) => el.hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => { if (on && view.sel !== it.id) { view.sel = it.id; cx.notify(); } })
        .on_click((_e, cx) => it.go(cx)))
      .child(svg(it.icon).size(14).flex_none().text_color(it.off ? t.dim : t.muted))
      .child(div().flex_1().min_w(0).truncate().child(it.label))
      .when(Boolean(it.keys), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(it.keys))));
}

// ⌥↑ / ⌥↓ as this computer writes them (the Run menu's Move up / Move down).
const moveKeys = (dir) => (window()?.platform === "macos" ? `⌥${dir < 0 ? "↑" : "↓"}` : `Alt+${dir < 0 ? "↑" : "↓"}`);

// Which of Alt+↑ / Alt+↓ the Run menu may use: only one Herdr hasn't bound (altArrowsFree(): its Linux and
// Windows defaults take both for agent.prev / agent.next, ahead of a popup's own keys). The popup reads it
// once when it opens (view.altFree, main.js init), never from render; { up, down }, neither when Herdr can't say.
export function altKeysFree() {
  try { return altArrowsFree(herdrKeys()); } catch { return { up: false, down: false }; }
}

// Moves a button up (-1) or down (+1) in commands.json (AC12; runfacts.js moveButton(): both files read
// first, an expected-text write, never over a broken file), then reads the file into the bar at once.
// From the Run menu, which stays open: moves asked quickly one after another are done in order.
function moveNow(view, ws, id, dir, cx) {
  (view.moveQ ??= []).push({ id, dir });
  if (view.moving) return;
  view.moving = true;
  cx.spawn(async (cx) => {
    while (view.moveQ.length) {
      const m = view.moveQ.shift();
      try { await moveButton(io, ws, m.id, m.dir); await refreshButtons(ws); }
      catch (e) { view.moveQ = []; toast("The button didn't move", String(e?.message ?? e)); }
      cx.notify();
    }
    view.moving = false;
  });
}

// A Run menu row's Move up and Move down (its ⋯ menu), off at the list's ends. Each shows its key only
// where Alt+↑ / Alt+↓ are free (view.altFree).
function moveRows(view, ws, b) {
  const buttons = buttonsOf(ws)?.buttons ?? [];
  return [-1, 1].map((dir) => ({ id: dir < 0 ? "up" : "down", icon: `mods/ws-tabs/arrow-${dir < 0 ? "up" : "down"}.svg`,
    label: dir < 0 ? "Move up" : "Move down", keys: view.altFree?.[dir < 0 ? "up" : "down"] ? moveKeys(dir) : undefined,
    off: !canMove(buttons, b.id, dir), go: (cx) => moveNow(view, ws, b.id, dir, cx) }));
}

// Up and down through a list's ids (lines skipped), Enter does the selected one. alt(dir, cx): ⌥↑ / ⌥↓
// (the Run menu moves the selected button), when given and the arrow is free (view.altFree).
function keys(view, ids, enter, alt = null) {
  return (e, cx) => {
    if (alt && e.modifiers?.alt && view.altFree?.[e.key] && (e.key === "down" || e.key === "up")) { cx.stop_propagation(); alt(e.key === "up" ? -1 : 1, cx); return; }
    if (e.key === "down" || e.key === "up") {
      const at = ids.indexOf(view.sel), n = ids.length;
      if (!n) return;
      view.sel = ids[at < 0 ? (e.key === "down" ? 0 : n - 1) : (at + (e.key === "down" ? 1 : -1) + n) % n];
      cx.stop_propagation(); cx.notify(); return;
    }
    if (e.key === "enter") { cx.stop_propagation(); enter(view.sel, cx); }
  };
}

// A button's right-click menu: its name, then what applies.
export function itemMenu(t, view) {
  const { ws, id } = props().runItem;
  const b = buttonsOf(ws)?.buttons?.find((x) => x.id === id);
  if (!b) return v_flex().id("run-item").size_full().p(5).bg(t.popover).child(div().px(8).py(6).text_size(12).text_color(t.dim).child("This button is gone."));
  const { state, runs } = stateHere(ws, b);
  const items = actionsOf(ws, b, state);
  const ids = items.filter((it) => !it.line).map((it) => it.id);
  return v_flex().id("run-item").track_focus(view.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
    .on_key_down(keys(view, ids, (sel) => items.find((it) => it.id === sel)?.go()))
    .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(menuTitle(b, state, runs)))
    .children(itemRows(t, view, items, "run-item"));
}

// The Run menu: the workspace's buttons (a row: its state, name, where it runs here; Stop and Restart on a
// running one; ⋯ its own menu, shown in place of the list), then New button….
export function runMenu(t, view) {
  const ws = props().runMenu?.ws ?? null;
  const def = defOf(ws);
  const entry = buttonsOf(ws);
  const space = shownSpace();
  const terms = terminals();
  const buttons = entry?.buttons ?? [];
  const close = () => closeOverlay(props().overlay);
  const newButton = () => { if (entry?.error) return; close(); openDialog(ws); };
  const editFile = () => { close(); ask("editfile", ws, null); };
  // A row's ⋯: its menu, in the popup, with a way back.
  const drilled = view.drill ? buttons.find((b) => b.id === view.drill) : null;
  if (drilled) {
    const { state, runs } = stateHere(ws, drilled, space, terms);
    // Its actions as its right-click has them, then Move up and Move down (AC12): the menu stays open on it.
    const items = [...actionsOf(ws, drilled, state), ...moveRows(view, ws, drilled)];
    const ids = items.filter((it) => !it.line && !it.off).map((it) => it.id);
    return v_flex().id("run-menu").track_focus(view.handle).w_full().min_h(0).p(6).bg(t.popover).text_size(12.8)
      .on_key_down(keys(view, ids, (sel, cx) => items.find((it) => it.id === sel && !it.off)?.go(cx),
        (dir, cx) => { if (canMove(buttons, drilled.id, dir)) moveNow(view, ws, drilled.id, dir, cx); }))
      .child(h_flex().id("run-menu-back").h(25).px(6).pt(2).gap(4).flex_none().items_center().rounded(6).text_size(11).text_color(t.dim)
        .hover((s) => s.text_color(t.foreground)).tooltip("Back to the list")
        .on_click((_e, cx) => { view.drill = null; view.sel = drilled.id; cx.notify(); })
        .child(svg("mods/workspace-chrome/chevron-left.svg").size(12)).child(menuTitle(drilled, state, runs)))
      .children(itemRows(t, view, items, "run-drill"));
  }
  const row = (b) => {
    const { state } = stateHere(ws, b, space, terms);
    const running = state === "running";
    return h_flex().id(`run-row-${b.id}`).h(32).pl(9).pr(4).gap(9).flex_none().items_center().rounded(7).text_color(t.foreground)
      .bg(view.sel === b.id ? t.hover : t.popover).hover((s) => s.bg(t.hover))
      .on_hover((on, cx) => { if (on && view.sel !== b.id) { view.sel = b.id; cx.notify(); } })
      .on_click(() => { close(); ask("click", ws, b.id); })
      .child(h_flex().w(14).flex_none().justify_center().child(MARK(t, state)))
      .child(div().flex_none().max_w(150).truncate().child(b.name))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(whereWords(b, space?.name)))
      .when(running, (el) => el.child(iconBtn(t, `run-stop-${b.id}`, "mods/ws-tabs/stop.svg", "Stop", () => ask("stop", ws, b.id)))
        .child(iconBtn(t, `run-restart-${b.id}`, "mods/ws-tabs/restart.svg", "Restart", () => ask("restart", ws, b.id))))
      .child(h_flex().id(`run-more-${b.id}`).size(24).flex_none().items_center().justify_center().rounded(6)
        .text_color(t.muted).hover((s) => s.bg(t.raised).text_color(t.foreground)).tooltip("More")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); view.drill = b.id; view.sel = null; cx.notify(); })
        .child(svg("mods/ws-tabs/dots.svg").size(14)));
  };
  const items = [];
  items.push(h_flex().h(25).px(9).pt(4).gap(6).flex_none().items_center().text_size(11).text_color(t.dim)
    .child(div().flex_none().font_medium().text_color(t.muted).child(def?.name ?? "This workspace")).child("run buttons"));
  if (entry?.error) {
    items.push(h_flex().mx(2).mt(2).mb(6).p(10).gap(9).flex_none().items_start().rounded(7).bg(t.raised).text_size(12).text_color(t.blocked)
      .child(svg("mods/ws-files/warn.svg").size(14).flex_none())
      .child(v_flex().flex_1().min_w(0).gap(4)
        .child(div().child(`commands.json has an error${entry.line ? ` on line ${entry.line}` : ""}, so no buttons are shown.`))
        .child(div().text_size(11).text_color(t.muted).child(entry.error))));
  } else if (!buttons.length) {
    items.push(div().px(9).pt(10).pb(8).text_size(12.5).text_color(t.muted)
      .child("A button runs one command in a terminal tab of its own, in the folder you pick: your app, a dev server, a script."));
  }
  for (const b of buttons) items.push(row(b));
  items.push(div().h(1).mx(4).my(5).flex_none().bg(t.border));
  const off = Boolean(entry?.error);
  items.push(h_flex().id("run-new").h(32).px(9).gap(9).flex_none().items_center().rounded(7)
    .text_color(off ? t.dim : t.foreground).bg(!off && view.sel === "new" ? t.hover : t.popover)
    .when(!off, (el) => el.hover((s) => s.bg(t.hover)).on_hover((on, cx) => { if (on && view.sel !== "new") { view.sel = "new"; cx.notify(); } }))
    .on_click(() => newButton())
    .child(svg("mods/workspace-chrome/plus.svg").size(14).flex_none().text_color(off ? t.dim : t.muted))
    .child(div().flex_1().child("New button…"))
    .when(off, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child("fix the file first"))));
  // Edit commands.json: the file floating in Files' editor (with the F3 banner up, to fix it).
  items.push(h_flex().id("run-edit-file").h(32).px(9).gap(9).flex_none().items_center().rounded(7).text_color(t.foreground)
    .bg(view.sel === "file" ? t.hover : t.popover).hover((s) => s.bg(t.hover))
    .on_hover((on, cx) => { if (on && view.sel !== "file") { view.sel = "file"; cx.notify(); } })
    .on_click(() => editFile())
    .child(svg("mods/ws-tabs/braces.svg").size(14).flex_none().text_color(t.muted))
    .child(div().flex_1().child(off ? "Open commands.json to fix it" : "Edit commands.json")));
  const ids = [...buttons.map((b) => b.id), ...(off ? [] : ["new"]), "file"];
  return v_flex().id("run-menu").track_focus(view.handle).w_full().min_h(0).p(6).bg(t.popover).text_size(12.8)
    .on_key_down(keys(view, ids, (sel) => { if (sel === "new") newButton(); else if (sel === "file") editFile(); else if (sel) { close(); ask("click", ws, sel); } },
      // ⌥↑ / ⌥↓ move the selected button; it stays selected.
      (dir, cx) => { if (canMove(buttons, view.sel, dir)) moveNow(view, ws, view.sel, dir, cx); }))
    .children(items);
}

// The Run menu's height: a popup fits what it draws, this is the most it may grow to: the list, or a
// row's ⋯ menu in its place (a running button's: Stop, Restart, Run another, a line, Edit…, Move up, Move down).
export function menuHeight(ws) {
  const entry = buttonsOf(ws);
  const n = entry?.buttons?.length ?? 0;
  const list = 12 + 25 + (entry?.error ? 130 : n ? 0 : 70) + n * 32 + 11 + 32 + 32 + 4;
  return n ? Math.max(list, 12 + 25 + 3 * 31 + 11 + 3 * 31 + 4) : list;
}

// --- the New / Edit button dialog

// Fills the dialog's fields (from the button edited, or empty).
export function initDialog(view, cx) {
  const { ws, id } = props().runDialog;
  const b = id ? buttonsOf(ws)?.buttons?.find((x) => x.id === id) ?? null : null;
  view.editing = b?.id ?? null;
  view.mode = b?.folderMode === "fixed" ? "fixed" : "space";
  view.pinned = b ? b.pinned !== false : true;
  view.folder = b?.folderMode === "fixed" ? b.folder ?? "" : "";
  view.picking = false;
  view.deleting = false;
  view.busy = false;
  view.error = null;
  view.nameIn = InputState.new({ value: b?.name ?? "", placeholder: "iOS, Backend, Seed DB…" });
  view.cmdIn = InputState.new({ value: b?.command ?? "", placeholder: "npx expo run:ios" });
  view.subIn = InputState.new({ value: b?.folderMode !== "fixed" ? b?.subfolder ?? "" : "", placeholder: "Subfolder (optional), e.g. apps/mobile" });
  for (const input of [view.nameIn, view.cmdIn, view.subIn]) {
    input.on("change", (_e, cx) => { view.error = null; view.deleting = false; if (input === view.subIn) checkSub(view, cx); cx.notify(); });
    input.on("submit", (_e, cx) => saveDialog(view, cx));
  }
  view.subMissing = null;
  checkSub(view, cx);
  view.nameIn.focus();
  cx.timer.after(600, () => view.nameIn.focus());
}

// Whether the subfolder is in the shown space (the same test -d as a click's): a warning under the field,
// not a block. Run when the field changes, never from render; a late answer for an older value is dropped.
function checkSub(view, cx) {
  const sub = view.subIn.value().trim();
  const space = shownSpace();
  view.subAsked = sub;
  if (view.mode === "fixed" || !sub || !space?.folder || badSubfolder(sub)) { view.subMissing = null; return; }
  const dir = `${space.folder.replace(/\/+$/, "")}/${sub.replace(/\/+$/, "")}`;
  cx.spawn(async (cx) => {
    const ok = await exec("test", ["-d", dir], { ...(space.machine ? { on: space.machine } : {}), timeout: 10000 }).then((r) => r.code === 0).catch(() => true);
    if (view.subAsked !== sub) return;
    view.subMissing = ok ? null : { sub, space: space.name };
    cx.notify();
  });
}

const draftOf = (view) => ({ name: view.nameIn.value(), command: view.cmdIn.value(), folderMode: view.mode, subfolder: view.subIn.value(), folder: view.folder, pinned: view.pinned });

export function saveDialog(view, cx) {
  const { ws } = props().runDialog;
  if (view.busy) return;
  const entry = buttonsOf(ws);
  if (entry?.error) { view.error = "commands.json has an error: fix it first, so nothing in it is lost."; cx.notify(); return; }
  const c = checkDraft(draftOf(view), entry?.buttons ?? [], view.editing, liveRunIds(terminals(), ws));
  if (!c.button) { view.error = c.error ?? null; cx.notify(); return; }
  view.busy = true; cx.notify();
  cx.spawn(async (cx) => {
    try {
      await saveButton(io, ws, c.button, view.editing);
      await refreshButtons(ws);
      closeOverlay(props().overlay);
    } catch (e) { view.error = String(e?.message ?? e); view.busy = false; cx.notify(); }
  });
}

function deleteNow(view, cx) {
  const { ws } = props().runDialog;
  if (view.busy || !view.editing) return;
  view.busy = true; cx.notify();
  cx.spawn(async (cx) => {
    try {
      await deleteButton(io, ws, view.editing);
      // Its runs keep their tabs, unlabelled: a new button that gets this id doesn't take them over.
      const key = runKey(ws, view.editing);
      for (const t of terminals()) if (t.labels?.[RUN_LABEL] === key) await hc(["label", t.address, `${RUN_LABEL}=`]).catch(() => null);
      await refreshButtons(ws);
      closeOverlay(props().overlay);
    } catch (e) { view.error = String(e?.message ?? e); view.busy = false; view.deleting = false; cx.notify(); }
  });
}

// The folders the Fixed folder picker offers: the workspace's root, its folders, its spaces' folders.
function pickList(ws) {
  const def = defOf(ws);
  const h = home();
  const ex = (p) => (p === "~" ? h : String(p).startsWith("~/") ? h + String(p).slice(1) : String(p));
  const out = [];
  const add = (path, name, sub) => { const p = ex(path).replace(/\/+$/, ""); if (p && !out.some((x) => x.path === p)) out.push({ path: p, name, sub }); };
  if (def?.root) add(def.root, def.name, tilde(ex(def.root)));
  for (const f of def?.folders ?? []) { const p = ex(f); add(p, folderAsWritten(p, def?.root, h), tilde(p)); }
  const assigned = shared("workspaces.assigned") ?? {};
  for (const s of spaces()) if (assigned[s.id] === ws && s.folder && !s.machine) add(s.folder, s.name, `space · ${tilde(s.folder)}`);
  return out.slice(0, 8);
}

export function dialog(t, view) {
  const { ws } = props().runDialog;
  const def = defOf(ws);
  const entry = buttonsOf(ws);
  const space = shownSpace();
  const close = () => { if (!view.busy) closeOverlay(props().overlay); };
  const editing = view.editing ? entry?.buttons?.find((b) => b.id === view.editing) ?? null : null;
  const c = checkDraft(draftOf(view), entry?.buttons ?? [], view.editing, liveRunIds(terminals(), ws));
  const draft = c.button ?? { ...draftOf(view), name: view.nameIn.value().trim(), command: view.cmdIn.value().trim() };
  const fixed = view.mode === "fixed";
  const where = resolveFolder(draft, { spaceFolder: space?.folder ?? null, root: def?.root ?? null, home: home() });
  const nameErr = c.field === "name";
  const subErr = c.field === "subfolder";
  const running = editing ? stateHere(ws, editing, space).state === "running" : false;
  const input = (state, mono, err = false) => Input.new(state).h(32).px(10).rounded(7).border_1().border_color(err ? t.blocked : t.input).bg(t.background)
    .text_size(mono ? 12 : 13).text_color(t.foreground).when(mono, (el) => el.font_family("JetBrains Mono"));
  const label = (text, hint) => h_flex().pb(5).gap(6).text_size(12).text_color(t.muted).child(text).when(Boolean(hint), (el) => el.child(div().text_color(t.dim).child(hint)));
  const help = (text, color) => div().pt(5).text_size(11.5).text_color(color).child(text);
  const radio = (id, on, title, sub, body) => h_flex().id(id).pt(7).pb(4).gap(9).items_start().cursor_pointer()
    .on_click((_e, cx) => { if (view.mode !== (id === "run-mode-fixed" ? "fixed" : "space")) { view.mode = id === "run-mode-fixed" ? "fixed" : "space"; view.error = null; checkSub(view, cx); cx.notify(); } })
    .child(h_flex().mt(1).size(14).flex_none().items_center().justify_center().rounded(7).border(1).border_color(on ? t.foreground : t.dim)
      .when(on, (el) => el.child(div().size(6).rounded(3).bg(t.foreground))))
    .child(v_flex().flex_1().min_w(0)
      .child(div().text_color(on ? t.foreground : t.muted).child(title))
      .child(div().pt(2).text_size(11.5).text_color(t.dim).child(sub))
      .when(Boolean(body), (el) => el.child(body)));
  // The shown space's folder, and whether the subfolder is in it (a warning, not a block: F1 is at the click).
  const subBody = !fixed ? v_flex().pt(7)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .child(input(view.subIn, false, subErr))
    .when(subErr, (el) => el.child(help(c.error, t.blocked)))
    .when(!subErr && Boolean(view.subMissing) && view.subMissing?.sub === view.subIn.value().trim(), (el) => el.child(help(`${view.subMissing.sub} isn't in ${view.subMissing.space}. You can still save: the button will say so when pressed there.`, t.working))) : null;
  const pick = fixed ? v_flex().pt(7)
    .child(h_flex().id("run-folder-pick").h(32).px(10).gap(8).items_center().rounded(7).border_1().border_color(view.picking ? t.accent : t.input).bg(t.background).cursor_pointer()
      .on_click((_e, cx) => { view.picking = !view.picking; cx.notify(); })
      .child(svg("mods/ws-files/folder.svg").size(14).flex_none().text_color(t.muted))
      .child(div().flex_1().min_w(0).truncate().text_color(view.folder ? t.foreground : t.dim).child(view.folder ? (view.folder === "." ? def?.name ?? "The workspace's folder" : view.folder) : "Pick a folder"))
      .child(svg("mods/workspace-chrome/chevron-down.svg").size(12).flex_none().text_color(t.dim)))
    .when(view.picking, (el) => el.child(v_flex().mt(4).p(5).rounded(8).border(1).border_color(t.input).bg(t.popover)
      .child(h_flex().h(22).px(6).gap(6).items_center().text_size(11).text_color(t.dim).child(div().font_medium().text_color(t.muted).child(def?.name ?? "Workspace")).child("its folders"))
      .children(pickList(ws).map((f, i) => h_flex().id(`run-pick-${i}`).h(30).px(8).gap(9).items_center().rounded(6).hover((s) => s.bg(t.hover))
        .on_click((_e, cx) => { view.folder = folderAsWritten(f.path, def?.root, home()); view.picking = false; view.error = null; cx.notify(); })
        .child(svg("mods/ws-files/folder.svg").size(14).flex_none().text_color(t.muted))
        .child(div().flex_none().max_w(150).truncate().child(f.name))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(f.sub))))
      .child(div().h(1).mx(4).my(4).bg(t.border))
      .child(h_flex().id("run-pick-choose").h(30).px(8).gap(9).items_center().rounded(6).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => cx.spawn(async (cx) => {
          const picked = await pickFolder({ prompt: "Run the button in" });
          if (picked) { view.folder = folderAsWritten(picked, def?.root, home()); view.error = null; }
          view.picking = false; cx.notify();
        }))
        .child(div().w(14).flex_none()).child("Choose a folder…")))) : null;
  // The read-back line: the whole button in words, with the folder it runs in here.
  const rb = draft.name && draft.command ? readBack(draft, { spaceName: space?.name ?? null, dir: where.dir ?? null, tilde }) : null;
  const sum = rb ? div().mt(12).flex_none().px(10).py(9).rounded(7).bg(t.chrome).text_size(12).text_color(t.muted)
    .child(h_flex().flex_wrap().gap_x(4)
      .child(div().font_medium().text_color(t.foreground).child(rb.name))
      .child(div().child("runs"))
      .child(div().font_family("JetBrains Mono").text_color(t.foreground).child(rb.cmd))
      .child(div().child(rb.rest.trim()))
      .when(Boolean(rb.at), (el) => el.child(div().child(`In ${rb.at.space} now:`)).child(div().font_medium().text_color(t.foreground).child(rb.at.dir)))) : null;
  const button = (id, text, kind, action, off = false) => h_flex().id(id).h(30).px(kind === "link" ? 6 : 13).items_center().rounded(7)
    .border_1().border_color(kind === "primary" ? t.solid : kind === "danger" ? t.blocked : kind === "link" ? t.popover : t.input)
    .bg(kind === "primary" ? t.solid : kind === "danger" ? t.blocked : t.popover)
    .text_color(kind === "primary" || kind === "danger" ? t.solid_foreground : kind === "link" ? t.blocked : t.foreground).text_size(12.5).font_medium().cursor_pointer()
    .when(view.busy || off, (el) => el.opacity(0.45)).when(!off, (el) => el.hover((s) => s.opacity(0.88)))
    .on_click((_e, cx) => { if (!off) action(cx); }).child(text);
  const waiting = c.waiting ?? null;
  const footer = view.deleting
    ? h_flex().pt(16).gap(8).items_center()
      .child(div().flex_1().min_w(0).text_size(12).text_color(t.foreground).child(`Delete ${editing?.name ?? "it"}?${running ? " Its tab stays open." : ""}`))
      .child(button("run-keep", "Keep it", "plain", (cx) => { view.deleting = false; cx.notify(); }))
      .child(button("run-delete-yes", "Delete", "danger", (cx) => deleteNow(view, cx)))
    : h_flex().pt(16).gap(8).items_center()
      .when(Boolean(editing), (el) => el.child(button("run-delete", "Delete", "link", (cx) => { view.deleting = true; cx.notify(); })))
      .child(div().flex_1())
      .when(Boolean(waiting), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(waiting)))
      .child(button("run-cancel", "Cancel", "plain", () => close()))
      .child(button("run-save", editing ? "Save" : "Add button", "primary", (cx) => saveDialog(view, cx), Boolean(waiting || c.error || entry?.error)));
  return v_flex().id("run-dialog").track_focus(view.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13)
    .on_key_down((e, cx) => { if (e.key === "enter" && !e.is_held && !view.deleting) { cx.stop_propagation(); saveDialog(view, cx); } })
    .child(h_flex().pb(14).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().text_color(t.foreground).child(editing ? `Edit ${editing.name}` : "New run button"))
      .child(div().id("run-dialog-close").size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close")
        .on_click((_e, cx) => { cx.stop_propagation(); close(); })
        .child(svg("mods/workspace-chrome/x.svg").size(14))))
    .child(v_flex().id("run-dialog-body").flex_1().min_h(0).overflow_y_scrollbar()
    .when(running, (el) => el.child(div().pb(12).text_size(12.5).text_color(t.muted)
      .child(`${editing.name} is running${space && editing.folderMode !== "fixed" ? ` in ${space.name}` : ""}. Saving keeps that tab as it is; the change is for its next run.`)))
    .child(v_flex().pb(12).child(label("Name")).child(input(view.nameIn, false, nameErr)).when(nameErr, (el) => el.child(help(c.error, t.blocked))))
    .child(v_flex().pb(12).child(label("Command", "runs in your shell")).child(input(view.cmdIn, true)))
    .child(v_flex().pb(6).child(label("Runs in"))
      .child(radio("run-mode-space", !fixed, "The shown space's folder", "One run per space: each space gets its own tab.", subBody))
      .child(radio("run-mode-fixed", fixed, "A fixed folder", "One run for the workspace, whichever space is shown.", pick)))
    .child(h_flex().id("run-pin").pt(4).pb(2).gap(9).items_center().cursor_pointer()
      .on_click((_e, cx) => { view.pinned = !view.pinned; cx.notify(); })
      .child(h_flex().size(14).flex_none().items_center().justify_center().rounded(4).border(1).border_color(view.pinned ? t.foreground : t.dim)
        .bg(view.pinned ? t.foreground : t.popover).when(view.pinned, (el) => el.child(svg("mods/workspace-chrome/check.svg").size(10).text_color(t.popover))))
      .child(div().text_color(t.foreground).child("Pin to the tab bar")))
    .when(Boolean(view.error) && !c.field, (el) => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).child(view.error))))
    // The read-back stays in sight above the footer while the fields scroll (a warning, the folder list).
    .when(Boolean(sum), (el) => el.child(sum))
    .child(footer);
}

// --- Allow & Run (AC9, F5): a button whose command isn't the one allowed stops here before it runs

export function initAllow(view) {
  view.busy = false;
  view.error = null;
}

function confirmAllow(view, cx) {
  const a = props().runAllow;
  if (view.busy || a.broken) return;
  view.busy = true; cx.notify();
  cx.spawn(async (cx) => {
    try {
      // The command as shown, exactly; the ask runs it again through the same check, so a command that
      // changed again meanwhile opens a new confirmation instead of running.
      await allowCommand(io, a.ws, a.id, a.command);
      ask(a.action, a.ws, a.id);
      closeOverlay(props().overlay);
    } catch (e) { view.error = String(e?.message ?? e); view.busy = false; cx.notify(); }
  });
}

export function allowDialog(t, view) {
  const a = props().runAllow;
  const close = () => { if (!view.busy) closeOverlay(props().overlay); };
  const why = a.old
    ? `${a.name}'s command was changed in commands.json since you last allowed it. Check it before it runs.`
    : `${a.name} was added to commands.json outside Herdr. Check it before it runs.`;
  // The command as written: one row per line, a "↵" at the end of each line that is followed by another, so a
  // hidden second line shows. Above CMD_ROWS_MAX rows the box scrolls, with a scrollbar and a dim line under
  // it saying how many lines are below (belowWords()), so a tail past the fold can't go unnoticed; the
  // footer never leaves.
  const cmdBox = (id, text, old) => {
    const lines = commandLines(text), more = belowWords(text);
    // The scroll area and its bar are matched by id; the bar is always shown (Scrollbar's "always"), not
    // only while scrolling, so a box that holds more than it shows says so before anyone touches it.
    return v_flex().flex_none().mb(8)
      .child(v_flex().relative().flex_none().rounded(7).bg(t.background).border_1().border_color(t.input)
        .child(v_flex().id(id).px(10).py(8).flex_none().max_h(CMD_ROWS_MAX * CMD_ROW_H + 16).overflow_y_scroll()
          .font_family("JetBrains Mono").text_size(12).text_color(old ? t.dim : t.foreground)
          .when(old, (el) => el.line_through())
          .children(lines.map((l, i) => h_flex().items_end().gap(6)
            .child(div().flex_1().min_w(0).child(l || " "))
            .when(i < lines.length - 1, (el) => el.child(div().flex_none().text_color(t.dim).child("↵"))))))
        .child(Scrollbar.vertical(id).mode("always").absolute().inset_0()))
      .when(Boolean(more), (el) => el.child(div().id(`${id}-more`).pt(3).px(2).text_size(11.5).text_color(t.dim).child(more)));
  };
  const button = (id, text, primary, action, off = false) => h_flex().id(id).h(30).px(13).items_center().rounded(7)
    .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.popover)
    .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium().cursor_pointer()
    .when(view.busy || off, (el) => el.opacity(0.45)).when(!off, (el) => el.hover((s) => s.opacity(0.88)))
    .on_click((_e, cx) => { if (!off) action(cx); }).child(text);
  return v_flex().id("run-allow").track_focus(view.handle).size_full().min_h(0).p(18).bg(t.popover).text_size(13)
    .child(h_flex().pb(10).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().text_color(t.foreground).child(`Run ${a.name}?`))
      .child(div().id("run-allow-close").size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip("Close")
        .on_click((_e, cx) => { cx.stop_propagation(); close(); })
        .child(svg("mods/workspace-chrome/x.svg").size(14))))
    .child(v_flex().id("run-allow-body").flex_1().min_h(0).overflow_y_scrollbar()
      .child(div().pb(12).text_size(12.5).text_color(t.muted).child(why))
      .when(Boolean(a.old), (el) => el.child(cmdBox("run-allow-old", a.old, true)))
      .child(cmdBox("run-allow-cmd", a.command, false))
      .child(h_flex().pt(2).gap(10).text_size(12.5)
        .child(div().w(22).flex_none().text_color(t.dim).child("In"))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(a.dir ?? "a space's folder, once one is shown")))
      .when(Boolean(a.broken), (el) => el.child(div().pt(10).text_size(11.5).text_color(t.blocked)
        .child(`.run-commands.json isn't valid JSON, so nothing can be allowed: fix it first (${a.broken}).`)))
      .when(Boolean(view.error), (el) => el.child(div().pt(10).text_size(11.5).text_color(t.blocked).child(view.error))))
    .child(h_flex().pt(16).gap(8).items_center()
      .child(h_flex().id("run-allow-file").h(30).px(6).items_center().rounded(7).text_size(12.5).text_color(t.muted).cursor_pointer()
        .hover((s) => s.text_color(t.foreground))
        .on_click(() => { if (view.busy) return; ask("editfile", a.ws, null); closeOverlay(props().overlay); })
        .child("Open commands.json"))
      .child(div().flex_1())
      .child(button("run-allow-cancel", "Cancel", false, () => close()))
      .child(button("run-allow-yes", "Allow & Run", true, (cx) => confirmAllow(view, cx), Boolean(a.broken))));
}
