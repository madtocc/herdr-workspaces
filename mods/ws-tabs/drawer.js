// The bottom terminal panel's controller (drawerfacts.js has the rules): run by the tab bar's main copy,
// which is always shown in the work area, so the panel opens with the sidebar hidden and before its own
// header (ws-terminal, in a block that starts hidden) ever ran. Everything that wants the panel asks
// through shared ASK (ask()): the status bar's Terminal, the "ws-tabs.terminal" command, the header's ×;
// the main copy takes the asks on its move timer (takeAsks()) and does them one at a time (doAsk()).
// Render only queues a look (look()), which rebinds or hides the panel when its terminal went, and
// publishes STATE.

import { terminals, focused, spaces, panes, layout, exec, hc, run, notify, shared, setShared, home, appHome, readTextFile } from "herdr";
import {
  DRAWER, CENTER, fileOwned, bucketOf, hasDrawer, isOpen, isExpanded, boundOf, liveIn, pickTarget, withDrawer, keepPlan, stateOf, sameState,
  labelsFor, nameFor, nextOrder, runArgs, addressFrom, askQueue, takeNew,
} from "./drawerfacts.js";

export const ASK = "workspaces.terminal.ask";     // [{ id, action, ws?, terminal?, folder?, name?, argv?, labels?, at }]
export const STATE = "workspaces.terminal.state"; // { open, expanded, bucket, active, count }

let asked = 0;
export function ask(action, extra = {}) {
  const now = Date.now();
  setShared(ASK, askQueue(shared(ASK), { action, ...extra }, now, `${now}-${++asked}-${Math.random().toString(36).slice(2, 7)}`));
}
// Module state, shared by the bar copies of every window: each ask is done once.
let seen = null;
export function takeAsks() {
  const r = takeNew(shared(ASK), seen, Date.now());
  seen = r.seen;
  return r.take;
}

const pause = (cx, ms) => new Promise((resolve) => cx.timer.after(ms, () => resolve()));
const warn = (title, body) => notify({ title, ...(body ? { body } : {}), level: "warning" });

// The shown workspace's bucket.
export const bucketHere = () => bucketOf(shared("workspaces.active") ?? null, shared("workspaces.defs") ?? []);

// An app command through herdr-app, which answers (run() answers nothing in a mod).
async function doCommand(name, args) {
  const r = await exec("herdr-app", ["do", name, JSON.stringify(args)], { timeout: 30000 });
  let out = {};
  try { out = JSON.parse(r.stdout || "{}"); } catch { /* not JSON */ }
  if (r.code !== 0 || out?.error) throw new Error(out?.error || String(r.stderr ?? "").trim() || `${name} failed`);
  return out;
}

// The layout file as written (no clicks), or null.
async function fileTree() {
  const name = shared("layout");
  if (!name || !/^[\w.-]+$/.test(name)) return null;
  const text = await readTextFile(`${appHome()}/layouts/${name}.json`).catch(() => null);
  try { return text ? JSON.parse(text) : null; } catch { return null; }
}

// Binds the panel's slot to `terminal` (layout.set, through herdr-app: a mod's run() can't pass a tree
// this deep), shown when `open`. Throws with Herdr's reason when it didn't take it.
async function bind(terminal, { open = null } = {}) {
  // The file first, then the tree, built the moment before it's handed over: layout.set writes the whole
  // tree, so a change made in between (a divider drag, ws-switcher selecting a screen) would be undone.
  const file = await fileTree();
  const next = fileOwned(withDrawer(layout(), { terminal, ...(open === null ? {} : { open }) }), file);
  await doCommand("layout.set", { layout: next });
}

// Where a new shell starts: the focused terminal's folder when it's on this computer, else the shown
// workspace's one folder, else its root, else home.
function folderHere() {
  const f = focused();
  const sp = f?.space ? spaces().find((s) => s.id === f.space) : null;
  if (f?.cwd && !sp?.machine && !String(f.terminal ?? "").includes("/")) return f.cwd;
  const ws = shared("workspaces.active") ?? null;
  const def = ws ? (shared("workspaces.defs") ?? []).find((d) => d.id === ws) : null;
  if (def?.folders?.length === 1) return def.folders[0];
  return def?.root || home();
}
async function isDir(dir) {
  if (!dir) return false;
  return exec("test", ["-d", dir], { timeout: 10000 }).then((r) => r.code === 0, () => false);
}

// Starts a panel terminal in the bucket: its address, or null (a toast said why). Nothing is left behind
// when it fails.
async function startIn(bucket, { folder = null, name = null, argv = [] } = {}) {
  let dir = folder ?? folderHere();
  if (!(await isDir(dir))) dir = home();
  const labels = labelsFor(bucket, name ?? nameFor(dir, home()), nextOrder(terminals(), bucket));
  const r = await hc(runArgs({ folder: dir, labels, argv })).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
  const address = r.code === 0 ? addressFrom(r.stdout) : null;
  if (!address) { warn("The terminal didn't start", String(r.stderr || r.stdout || "hc run failed").trim().slice(0, 300)); return null; }
  return address;
}

// Shows `address` in the panel (binding it when it isn't the one bound) and gives it the keyboard.
// fresh: it was just started, so it's ended again when the panel can't show it.
async function show(view, address, cx, { fresh = false } = {}) {
  const tree = layout();
  try {
    if (boundOf(tree) !== address) await bind(address, { open: true });
    else if (!isOpen(tree)) await doCommand("layout.show", { id: DRAWER });
  } catch (e) {
    if (fresh) await hc(["kill", address]).catch(() => null);
    warn("The bottom terminal didn't open", String(e?.message ?? e));
    return false;
  }
  if (fresh) view.drawerFresh = { address, at: Date.now() };
  const f = focused();
  if (f?.terminal !== address) view.drawerBefore = f?.pane ?? view.drawerBefore ?? null;
  // The block shows a frame after the layout changed: focus then, and once more if it didn't take.
  for (let i = 0; i < 3; i++) {
    await pause(cx, 60 * (i + 1));
    run("pane.focus", { terminal: address });
    await pause(cx, 30);
    if (focused()?.terminal === address) break;
  }
  return true;
}

// Hides the panel; its terminals keep running. The keyboard goes back to the pane it came from, unless a view
// is shown full size.
async function hide(view, cx) {
  const tree = layout();
  if (!isOpen(tree)) return;
  const inside = focused()?.terminal && focused().terminal === boundOf(tree);
  try {
    if (isExpanded(tree)) run("layout.show", { id: CENTER });
    await doCommand("layout.hide", { id: DRAWER });
  } catch (e) { warn("The bottom terminal didn't hide", String(e?.message ?? e)); return; }
  // A view shown full size stays (focusing a pane would take the work area back to the terminals).
  const back = view.drawerBefore;
  if (inside && back && !shared("workspaces.screen") && panes().some((p) => p.pane === back)) { await pause(cx, 30); run("pane.focus", { pane: back }); }
}

// Opens the panel on the bucket's terminal (the bound one, else the first live one), starting a shell when
// it has none.
async function open(view, cx) {
  const bucket = bucketHere(), tree = layout();
  const target = pickTarget(terminals(), bucket, boundOf(tree));
  if (target) return show(view, target, cx);
  const made = await startIn(bucket);
  if (!made) return false;
  // terminals() shows it a moment later; the panel binds the address either way.
  return show(view, made, cx, { fresh: true });
}

// Does one ask, in the bar's main copy.
export async function doAsk(view, a, cx) {
  if (!hasDrawer(layout())) {
    warn("This layout has no bottom terminal", "Install the workspaces layout again to get the panel (layouts/workspaces.json).");
    return;
  }
  if (a.action === "toggle") return isOpen(layout()) ? hide(view, cx) : open(view, cx);
  if (a.action === "open") return open(view, cx);
  if (a.action === "hide") return hide(view, cx);
  if (a.action === "focus" && a.terminal) return show(view, a.terminal, cx);
}

// The asks taken by the main copy's move timer: one at a time, in order. A toggle that comes while one is
// still being done (a double press, a key and a click) is dropped: one shell, one state.
export function takeAll(view, cx) {
  for (const a of takeAsks()) {
    if (a.action === "toggle" && (view.drawerBusy || view.drawerQueue.some((q) => q.action === "toggle"))) continue;
    view.drawerQueue.push(a);
  }
  if (view.drawerBusy || !view.drawerQueue.length) return;
  view.drawerBusy = true;
  cx.spawn(async (cx) => {
    while (view.drawerQueue.length) await doAsk(view, view.drawerQueue.shift(), cx).catch((e) => warn("The bottom terminal didn't open", String(e?.message ?? e)));
    view.drawerBusy = false;
    view.queueDrawerLook?.(cx);
    cx.notify();
  });
}

// What render compares to know whether a look is due: the panel's state and the bucket's live terminals.
export const lookKey = () => {
  const tree = layout(), bucket = bucketHere();
  return JSON.stringify([terminals().length > 0, isOpen(tree), isExpanded(tree), boundOf(tree), bucket, liveIn(terminals(), bucket).map((t) => t.address)]);
};

// A look (queued by render when lookKey() changed; never while an ask is being done): the bound terminal
// gone while the panel is open → another of the bucket, else the panel hides; then STATE is published when
// it changed. `ready`: the core's terminals are known (a look right after a start would see none and hide).
export async function look(view, cx, ready) {
  if (view.drawerBusy) return;
  const tree = layout(), bucket = bucketHere(), terms = terminals();
  // A shell just started isn't in terminals() yet: its panel isn't looked at for a few seconds.
  const fresh = view.drawerFresh && Date.now() - view.drawerFresh.at < 5000 && view.drawerFresh.address === boundOf(tree)
    && !terms.some((t) => t.address === view.drawerFresh.address);
  if (ready && !fresh) {
    const plan = keepPlan({ tree, terms, bucket });
    if (plan?.rebind) await bind(plan.rebind).catch(() => null);
    else if (plan?.hide) await hide(view, cx);
  }
  const s = stateOf({ tree: layout(), bucket, terms: terminals() });
  if (!sameState(shared(STATE), s)) setShared(STATE, s);
}
