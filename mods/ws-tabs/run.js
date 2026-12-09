// Run buttons in the tab bar (runfacts.js has the rules and the files): the group at the bar's right
// end (the pinned buttons, then the ▶ Run icon, in one outlined box), the Run menu under the ▶, a
// button's own menu (its right-click, and a Run menu row's ⋯), and the New / Edit button dialog.
// The menus and the dialog are popups of this mod (props.runMenu, props.runItem, props.runDialog). What a
// click does is asked of the bar's main copy (shared RUN_ASK), which starts, shows, stops and restarts
// runs: a popup's tasks end when it closes.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { spaces, terminals, exec, hc, run, openOverlay, closeOverlay, shared, setShared, props, notify, home, appHome, readTextFile, writeTextFile, pickFolder, watchFolder } from "herdr";
import { pushAsk } from "./views.js";
import {
  RUN_LABEL, runKey, loadCommands, saveButton, deleteButton, checkDraft, resolveFolder, folderAsWritten, whereWords, readBack,
  runsOf, stateOf, runToShow, isRunning, runArgv, restartLine, settleStarts, exitCodeOf, liveRunIds, badSubfolder,
} from "./runfacts.js";

export const STORE = "workspaces.run.buttons";   // { [ws]: { text, buttons, error, line } }, read by the bar's main copy
export const ASK = "workspaces.run.ask";         // what a click asked of the bar's main copy
export const STARTING = "workspaces.run.starting"; // { "<ws>/<id>/<space>": { at, terminal } }: a click's run until its terminal shows up labelled
export const MENU_W = 320, ITEM_W = 240, DIALOG_W = 460;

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
  const runs = runsOf(terms, ws, b, space?.id ?? null);
  return { runs, state: stateOf(runs, shared(STARTING)?.[startKey(ws, b.id, b.folderMode === "fixed" ? "" : space?.id)] ?? null) };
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
export async function doAsk(a, cx) {
  const ws = a.ws, b = buttonsOf(ws)?.buttons?.find((x) => x.id === a.button);
  if (!b) return;
  const space = shownSpace();
  const { runs, state } = stateHere(ws, b, space);
  const live = runToShow(runs);
  if (a.action === "click") {
    if (live) return showRun(live);
    if (state === "starting") return; // a second click before its tab is there (F7)
    return start(ws, b, space);
  }
  if (a.action === "another") return start(ws, b, space);
  if (offQueue(a)) {
    if (!live) { if (a.action === "restart") ask("click", ws, b.id); return; }
    if (stopping.has(live.terminal)) return; // already being stopped or restarted
    stopping.add(live.terminal);
    try { await stopOrRestart(a, ws, b, live, space, cx); } finally { stopping.delete(live.terminal); }
  }
}

async function stopOrRestart(a, ws, b, live, space, cx) {
  if (a.action === "stop") { if (!(await stop(live, space, cx))) toast(`${b.name} didn't stop`, "It's still running after Ctrl+C, SIGTERM and SIGKILL. Look in its tab."); return; }
  if (!(await stop(live, space, cx))) return toast(`${b.name} didn't restart`, "It didn't stop, so it wasn't started again. Look in its tab.");
  const where = place(ws, b, space);
  if (where.error) return toast(`${b.name} didn't restart`, where.error);
  // hc send waits while someone has typed at that prompt: this waits 5 s at most, and the send goes on
  // by itself after that.
  const sent = hc(["send", live.terminal, restartLine(b.command, space?.machine ? null : SCRIPT(), where.dir)]).then(() => true, () => false);
  const r = await Promise.race([sent, wait(cx, 5000).then(() => null)]);
  if (r === null) toast(`${b.name} restarts once its prompt is free`, "Something is typed at its prompt: it runs after that line.");
  else if (!r) toast(`${b.name} didn't restart`, "Its command couldn't be typed into its tab.");
  showRun(live);
}

// Where a button runs from the shown space: { dir } or { error } (what the toast says).
function place(ws, b, space) {
  const def = defOf(ws);
  if (!space) return { error: `Open a space in ${def?.name ?? "this workspace"} first: run buttons open their tab in a space.` };
  if (b.folderMode === "fixed" && space.machine) return { error: `${b.name} runs in a folder on this computer, and ${space.name} is on ${space.machine}. Show a space on this computer to run it.` };
  const r = resolveFolder(b, { spaceFolder: space.folder ?? null, root: def?.root ?? null, home: home() });
  if (r.error === "noSpace") return { error: `${space.name} has no folder to run ${b.name} in.` };
  return r;
}

// Starts a button's command in a new tab named after it, in the shown space, and labels its terminal.
async function start(ws, b, space) {
  const where = place(ws, b, space);
  if (where.error) return toast(`${b.name} didn't run`, where.error);
  const ok = await exec("test", ["-d", where.dir], { ...(space.machine ? { on: space.machine } : {}), timeout: 10000 }).then((r) => r.code === 0).catch(() => false);
  if (!ok) {
    if (b.folderMode === "fixed") return toast(`${b.name} didn't run`, `Its folder ${tilde(where.dir)} doesn't exist.`);
    return toast(`${b.name} didn't run`, `${b.subfolder || "Its folder"} isn't in ${space.name}. Change its folder with Edit….`);
  }
  const key = startKey(ws, b.id, b.folderMode === "fixed" ? "" : space.id);
  const at = Date.now();
  const mark = (v) => { const s = { ...(shared(STARTING) ?? {}) }; if (v) s[key] = v; else delete s[key]; setShared(STARTING, s); };
  mark({ at, terminal: null });
  try {
    setShared("workspaces.screen", null);
    // `at` goes in as the run's id, so only this run's exit file can end its start (settleStarting()).
    const made = await herdr("tab.new", { space: space.id, name: b.name, folder: where.dir, argv: runArgv(b.command, space.machine ? null : SCRIPT(), at) });
    if (made.terminal) await hc(["label", made.terminal, `${RUN_LABEL}=${runKey(ws, b.id)}`]);
    // Starting until terminals() shows it with its label (stateOf()): a second click meanwhile does nothing.
    mark(made.terminal ? { at, terminal: made.terminal } : null);
  } catch (e) {
    mark(null);
    toast(`${b.name} didn't run`, String(e?.message ?? e));
  }
}

// Shows a run's tab (in its space), back from a view shown full size.
export function showRun(r) {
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
export const STOP_GRACE = [8000, 3000, 2000];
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

// What a button's tooltip says: what a click does here.
function buttonTip(b, state, space) {
  if (state === "running") return `${b.name} is running${b.folderMode === "fixed" ? "" : " here"}: show its tab`;
  if (state === "starting") return `${b.name} is starting`;
  return `${b.name}: run ${b.command} in ${whereWords(b, space?.name)}`;
}

// The group: pinned buttons and the ▶, in one outlined box. o: { ws, space, menuUp(which), onPlay(e, cx),
// onButtonDown(e, cx) (the press: where it was, for the menus) }.
export function group(t, o) {
  const entry = buttonsOf(o.ws);
  const pinned = (entry?.buttons ?? []).filter((b) => b.pinned);
  const terms = terminals();
  const playOpen = o.menuUp("run");
  const item = (b) => {
    const { state } = stateHere(o.ws, b, o.space, terms);
    const up = o.menuUp(`run:${b.id}`);
    return h_flex().id(`run-${b.id}`).h(23).px(8).gap(6).rounded(6).flex_none().items_center().text_size(12.5)
      .bg(up ? t.selected : t.chrome).text_color(up ? t.foreground : t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .when(!up && !o.drag, (el) => el.tooltip(buttonTip(b, state, o.space)))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); o.onButtonDown?.(e); })
      .on_click(() => ask("click", o.ws, b.id))
      .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); o.onButtonDown?.(e); openItem(o.ws, b.id, o.at?.(e)); })
      .child(b.name)
      .when(Boolean(dot(t, state)), (el) => el.child(dot(t, state)));
  };
  return h_flex().id("run-group").h(29).p(2).gap(1).flex_none().items_center().rounded(8).border(1).border_color(t.border)
    .children(pinned.map(item))
    .when(pinned.length > 0, (el) => el.child(div().w(1).h(14).mx(2).flex_none().bg(t.border)))
    .child(h_flex().id("run-menu-button").w(24).h(23).flex_none().items_center().justify_center().rounded(6)
      .bg(playOpen ? t.selected : t.chrome).text_color(playOpen ? t.foreground : t.muted)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .when(!playOpen && !o.drag, (el) => el.tooltip("Run buttons"))
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); o.onButtonDown?.(e); })
      .on_click((e, cx) => o.onPlay(e, cx))
      .child(svg("mods/ws-tabs/run.svg").size(12)));
}

// The width the group takes, before it's measured (the bar's estimate of what's left for the tabs).
export function groupWidth(ws) {
  const pinned = (buttonsOf(ws)?.buttons ?? []).filter((b) => b.pinned);
  return 2 + 2 + 24 + pinned.reduce((w, b) => w + 1 + 16 + b.name.length * 7 + 12, 0) + (pinned.length ? 5 : 0) + 2;
}

// A button's own menu (its right-click), under the press when known.
export function openItem(ws, id, at) {
  const b = buttonsOf(ws)?.buttons?.find((x) => x.id === id);
  if (!b) return;
  const running = stateHere(ws, b).state === "running";
  openOverlay({ mod: "ws-tabs", kind: "popup", width: ITEM_W, height: 10 + 24 + (running ? 3 : 1) * 31 + 11 + 31, ...(at ? { at } : {}), props: { runItem: { ws, id } } });
}

export const openDialog = (ws, id = null) =>
  openOverlay({ mod: "ws-tabs", kind: "dialog", modal: true, width: DIALOG_W, height: 540, props: { runDialog: { ws, id } } });

// --- the menus (popups: this.sel and this.drill are the copy's own)

const MARK = (t, state) => state === "running" || state === "failed" ? dot(t, state, 7)
  : div().size(7).flex_none().rounded(4).border(1).border_color(t.dim);

const iconBtn = (t, id, icon, tip, action) => h_flex().id(id).size(24).flex_none().items_center().justify_center().rounded(6)
  .text_color(t.muted).hover((s) => s.bg(t.raised).text_color(t.foreground)).tooltip(tip)
  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
  .on_click((_e, cx) => { cx.stop_propagation(); action(); })
  .child(svg(icon).size(14));

// A button's actions, as its menu lists them: running ones get Stop, Restart, Run another; an idle one Run.
function actionsOf(ws, b, running) {
  const go = (action) => () => { closeOverlay(props().overlay); ask(action, ws, b.id); };
  const edit = () => { closeOverlay(props().overlay); openDialog(ws, b.id); };
  return running
    ? [{ id: "stop", icon: "mods/ws-tabs/stop.svg", label: "Stop", go: go("stop") }, { id: "restart", icon: "mods/ws-tabs/restart.svg", label: "Restart", go: go("restart") },
      { id: "another", icon: "mods/ws-tabs/run-another.svg", label: "Run another", go: go("another") }, { line: true }, { id: "edit", icon: "mods/ws-tabs/edit.svg", label: "Edit…", go: edit }]
    : [{ id: "run", icon: "mods/ws-tabs/run.svg", label: "Run", go: go("click") }, { line: true }, { id: "edit", icon: "mods/ws-tabs/edit.svg", label: "Edit…", go: edit }];
}

function itemRows(t, view, items, prefix) {
  return items.map((it, i) => it.line ? div().id(`${prefix}-line-${i}`).h(1).mx(4).my(5).flex_none().bg(t.border)
    : h_flex().id(`${prefix}-${it.id}`).h(31).px(8).gap(9).flex_none().rounded(7).items_center().text_color(t.foreground)
      .bg(view.sel === it.id ? t.hover : t.popover).hover((s) => s.bg(t.hover))
      .on_hover((on, cx) => { if (on && view.sel !== it.id) { view.sel = it.id; cx.notify(); } })
      .on_click(() => it.go())
      .child(svg(it.icon).size(14).flex_none().text_color(t.muted))
      .child(div().flex_1().min_w(0).truncate().child(it.label)));
}

// Up and down through a list's ids (lines skipped), Enter does the selected one.
function keys(view, ids, enter) {
  return (e, cx) => {
    if (e.key === "down" || e.key === "up") {
      const at = ids.indexOf(view.sel), n = ids.length;
      if (!n) return;
      view.sel = ids[at < 0 ? (e.key === "down" ? 0 : n - 1) : (at + (e.key === "down" ? 1 : -1) + n) % n];
      cx.stop_propagation(); cx.notify(); return;
    }
    if (e.key === "enter") { cx.stop_propagation(); enter(view.sel); }
  };
}

// A button's right-click menu: its name, then what applies.
export function itemMenu(t, view) {
  const { ws, id } = props().runItem;
  const b = buttonsOf(ws)?.buttons?.find((x) => x.id === id);
  if (!b) return v_flex().id("run-item").size_full().p(5).bg(t.popover).child(div().px(8).py(6).text_size(12).text_color(t.dim).child("This button is gone."));
  const running = stateHere(ws, b).state === "running";
  const items = actionsOf(ws, b, running);
  const ids = items.filter((it) => !it.line).map((it) => it.id);
  return v_flex().id("run-item").track_focus(view.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
    .on_key_down(keys(view, ids, (sel) => items.find((it) => it.id === sel)?.go()))
    .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(b.name))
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
  // A row's ⋯: its menu, in the popup, with a way back.
  const drilled = view.drill ? buttons.find((b) => b.id === view.drill) : null;
  if (drilled) {
    const running = stateHere(ws, drilled, space, terms).state === "running";
    const items = actionsOf(ws, drilled, running);
    const ids = items.filter((it) => !it.line).map((it) => it.id);
    return v_flex().id("run-menu").track_focus(view.handle).w_full().min_h(0).p(6).bg(t.popover).text_size(12.8)
      .on_key_down(keys(view, ids, (sel) => items.find((it) => it.id === sel)?.go()))
      .child(h_flex().id("run-menu-back").h(25).px(6).pt(2).gap(4).flex_none().items_center().rounded(6).text_size(11).text_color(t.dim)
        .hover((s) => s.text_color(t.foreground)).tooltip("Back to the list")
        .on_click((_e, cx) => { view.drill = null; view.sel = drilled.id; cx.notify(); })
        .child(svg("mods/workspace-chrome/chevron-left.svg").size(12)).child(drilled.name))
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
  const ids = [...buttons.map((b) => b.id), "new"];
  return v_flex().id("run-menu").track_focus(view.handle).w_full().min_h(0).p(6).bg(t.popover).text_size(12.8)
    .on_key_down(keys(view, ids, (sel) => { if (sel === "new") newButton(); else if (sel) { close(); ask("click", ws, sel); } }))
    .children(items);
}

// The Run menu's height: a popup fits what it draws, this is the most it may grow to.
export function menuHeight(ws) {
  const entry = buttonsOf(ws);
  const n = entry?.buttons?.length ?? 0;
  return 12 + 25 + (entry?.error ? 90 : n ? 0 : 70) + n * 32 + 11 + 32 + 4;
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
