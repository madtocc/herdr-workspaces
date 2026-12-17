// The bottom terminal panel's controller (drawerfacts.js has the rules): run by the tab bar's main copy,
// which is always shown in the work area, so the panel opens with the sidebar hidden and before its own
// header (ws-terminal, in a block that starts hidden) ever ran. Everything that wants the panel asks
// through shared ASK (ask()): the status bar's Terminal, the "ws-tabs.terminal" command, the header (its
// tabs, +, the + menu, expand, ×, a tab's menu and Rename dialog); the main copy takes the asks on its move
// timer (takeAll()) and does them one at a time (doAsk()).
// Each workspace has its own tabs (bucket: ws.drawer=<id>, "scratch", "_all") and its own memory of
// whether its panel was open and which tab it showed (localStorage "drawer.memory"): switching
// workspaces swaps the panel to the new one's (or hides it), the other's terminals keep running.
// Render only queues a look (look()): a workspace switch, a terminal that ended (the next tab, else the
// panel hides), the expanded panel given back its size when a pane takes the keyboard or a view shows; then
// STATE is published.

import { terminals, focused, spaces, panes, layout, exec, hc, run, notify, shared, setShared, home, appHome, readTextFile, pickFolder } from "herdr";
import {
  DRAWER, fileOwned, bucketOf, hasDrawer, isOpen, isExpanded, boundOf, liveIn, pickTarget, withDrawer, keepPlan, stateOf, sameState,
  labelsFor, nameFor, nextOrder, runArgs, addressFrom, askQueue, takeNew, adjacentOf, switchPlan, remember, folderChoices, viewedFolder,
  moveLabels, withLock, withExpanded, findNode, EXPAND_PX, CENTER_MIN, restorePx, NAME, LABEL,
} from "./drawerfacts.js";
import { runDot } from "./runfacts.js";

export const ASK = "workspaces.terminal.ask";     // [{ id, action, terminal?, folder?, pick?, name?, argv?, labels?, at }]
export const STATE = "workspaces.terminal.state"; // { open, expanded, bucket, active, count, running, failed, dots }
const EXITS = "workspaces.run.exits"; // run.js' EXITS: how runs here ended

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
const tilde = (p) => { const h = home(); return p === h ? "~" : String(p ?? "").startsWith(`${h}/`) ? `~${p.slice(h.length)}` : p; };
const hex = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");

// The shown workspace's bucket, and its def.
export const bucketHere = () => bucketOf(shared("workspaces.active") ?? null, shared("workspaces.defs") ?? []);
const defHere = () => { const ws = shared("workspaces.active") ?? null; return ws ? (shared("workspaces.defs") ?? []).find((d) => d.id === ws) ?? null : null; };

// Per-bucket memory: { [bucket]: { open, active } }.
const MEMORY = "drawer.memory";
const memory = () => { try { return JSON.parse(localStorage.getItem(MEMORY) ?? "{}") ?? {}; } catch { return {}; } };
const keepMemory = (m) => localStorage.setItem(MEMORY, JSON.stringify(m));
const PX = "drawer.px"; // the panel's height before Expand
const CMIN = "drawer.centermin"; // center's min before Expand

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

// From the main copy's render: the folder of the last terminal or agent pane focused on this computer, for
// a new shell (a panel terminal has no pane, so it doesn't count).
export function noteFocus(view) {
  const f = focused();
  if (!f?.pane || !f.cwd || !f.terminal || String(f.terminal).includes("/")) return;
  const sp = spaces().find((s) => s.id === f.space);
  if (!sp?.machine) view.drawerCwd = f.cwd;
}

async function isDir(dir) {
  if (!dir) return false;
  return exec("test", ["-d", dir], { timeout: 10000 }).then((r) => r.code === 0, () => false);
}

// Starts a panel terminal in the bucket: its address, or null (a toast said why). folder: picked (the +
// menu, a run button): it must be there. Without one, the first of folderChoices() that's there.
async function startIn(view, bucket, { folder = null, name = null, argv = [], labels = {} } = {}) {
  let dir = folder;
  if (dir) {
    if (!(await isDir(dir))) { warn("The terminal didn't start", `${tilde(dir)} isn't there.`); return null; }
  } else {
    const viewed = viewedFolder({ screen: shared("workspaces.screen"), spaces: spaces(), panes: panes(), follow: shared("workspaces.follow") ?? {} });
    for (const c of folderChoices({ viewed, lastCwd: view.drawerCwd ?? null, def: defHere(), home: home() })) if (await isDir(c)) { dir = c; break; }
  }
  const all = { ...labelsFor(bucket, name ?? nameFor(dir, home()), nextOrder(terminals(), bucket)), ...labels };
  const r = await hc(runArgs({ folder: dir, labels: all, argv })).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
  const address = r.code === 0 ? addressFrom(r.stdout) : null;
  if (!address) { warn("The terminal didn't start", String(r.stderr || r.stdout || "hc run failed").trim().slice(0, 300)); return null; }
  return address;
}

// Shows `address` in the panel (binding it when it isn't the one bound) and gives it the keyboard.
// fresh: it was just started, so it's ended again when the panel can't show it.
export async function show(view, address, cx, { fresh = false } = {}) {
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
  view.drawerExpandedAt = isExpanded(layout()) ? { screen: shared("workspaces.screen")?.at ?? null } : view.drawerExpandedAt;
  return true;
}

// Expand: the panel fills the work area: layout.set gives it EXPAND_PX and center `min` 0 (Herdr would keep
// center at its min otherwise: a clipped strip of the view), its height and center's min kept to come back to;
// again: back to those (the file can't say: layout.set writes the expanded min into it too). Never by hiding `center` (that hangs Herdr's window).
async function expand(view, cx, on = !isExpanded(layout())) {
  const tree = layout(), d = tree ? findDrawer(tree) : null;
  if (!d || !isOpen(tree)) return;
  const file = await fileTree();
  if (on) {
    if ((d.size?.px ?? 0) < EXPAND_PX) localStorage.setItem(PX, String(d.size?.px ?? ""));
    const was = findNode(tree, "center")?.min;
    if (was > 0) localStorage.setItem(CMIN, String(was));
    const next = fileOwned(withExpanded(layout(), true), file);
    try { await doCommand("layout.set", { layout: next }); } catch (e) { warn("The bottom terminal didn't expand", String(e?.message ?? e)); return; }
    view.drawerExpandedAt = { screen: shared("workspaces.screen")?.at ?? null };
    const b = boundOf(tree);
    for (let i = 0; b && i < 5 && focused()?.terminal !== b; i++) { await pause(cx, 60); run("pane.focus", { terminal: b }); }
  } else {
    const next = fileOwned(withExpanded(layout(), false, { px: restorePx(Number(localStorage.getItem(PX))), centerMin: Number(localStorage.getItem(CMIN)) > 0 ? Number(localStorage.getItem(CMIN)) : CENTER_MIN }), file);
    try { await doCommand("layout.set", { layout: next }); } catch (e) { warn("The bottom terminal didn't shrink back", String(e?.message ?? e)); return; }
    view.drawerExpandedAt = null;
  }
}
const findDrawer = (tree) => { const walk = (n) => { if (!n || typeof n !== "object") return null; if (n.id === DRAWER) return n; for (const c of n.children ?? []) { const f = walk(c); if (f) return f; } return null; }; return walk(tree); };

// Hides the panel; its terminals keep running. Expanded, it gets its height back first. The keyboard goes
// back to the pane it came from, unless a view is shown full size.
async function hide(view, cx, { refocus = true } = {}) {
  const tree = layout();
  if (!isOpen(tree)) return;
  const inside = focused()?.terminal && focused().terminal === boundOf(tree);
  if (isExpanded(tree)) await expand(view, cx, false);
  try { await doCommand("layout.hide", { id: DRAWER }); } catch (e) { warn("The bottom terminal didn't hide", String(e?.message ?? e)); return; }
  // A view shown full size stays (focusing a pane would take the work area back to the terminals).
  const back = view.drawerBefore;
  if (refocus && inside && back && !shared("workspaces.screen") && panes().some((p) => p.pane === back)) { await pause(cx, 30); run("pane.focus", { pane: back }); }
}

// Opens the panel on the bucket's terminal (the bound one, else the one it showed last, else its first),
// starting a shell when it has none.
async function open(view, cx) {
  const bucket = bucketHere(), tree = layout();
  const target = pickTarget(terminals(), bucket, boundOf(tree), memory()[bucket]?.active ?? null);
  if (target) return show(view, target, cx);
  const made = await startIn(view, bucket);
  if (!made) return false;
  // terminals() shows it a moment later; the panel binds the address either way.
  return show(view, made, cx, { fresh: true });
}

// A new tab in the shown workspace's panel (+, the + menu, a run button): started and shown.
async function start(view, a, cx) {
  let folder = a.folder ?? null;
  if (a.pick) {
    folder = await pickFolder({ prompt: "Open a terminal in" }).catch(() => null);
    if (!folder) return false;
  }
  const made = await startIn(view, bucketHere(), { folder, name: a.name ?? null, argv: a.argv ?? [], labels: a.labels ?? {} });
  if (!made) return false;
  return show(view, made, cx, { fresh: true });
}

// Closes a tab: its terminal ends. The one shown gives way to the next tab (else the one before) first;
// the last one hides the panel.
async function close(view, address, cx) {
  const tree = layout(), bucket = bucketHere();
  const order = liveIn(terminals(), bucket).map((t) => t.address);
  if (boundOf(tree) === address && isOpen(tree)) {
    const next = adjacentOf(order, address, order);
    if (next) await show(view, next, cx);
    else await hide(view, cx);
  }
  await hc(["kill", address]).catch(() => null);
}

async function rename(address, name) {
  const n = String(name ?? "").replace(/[\r\n]/g, " ").trim();
  if (!address || !n) return;
  await hc(["label", address, `${NAME}=${n}`]).catch((e) => warn("The tab wasn't renamed", String(e?.message ?? e)));
}

// Move to tab: the terminal leaves the panel (the next tab shows, or the panel hides) and joins a new tab of
// the shown space on this computer, still running (labelled herdr.space / herdr.tab, its ws.drawer labels
// cleared), named as its panel tab was.
async function move(view, address, cx) {
  const space = shared("workspaces.covered") ? null : spaces().find((s) => s.active && !s.machine) ?? null;
  if (!space) { warn("The terminal stays in the panel", "Open a space on this computer to move it to a tab."); return; }
  const term = terminals().find((t) => t.address === address);
  const name = term?.labels?.[NAME] ?? null;
  const tree = layout(), bucket = term?.labels?.[LABEL] ?? bucketHere();
  if (boundOf(tree) === address) {
    const order = liveIn(terminals(), bucket).map((t) => t.address);
    const next = adjacentOf(order, address, order);
    // A bind that fails stops here: labelled anyway, the terminal would be a top tab and still in the panel.
    try {
      if (next) await bind(next);
      else { await hide(view, cx); await bind(null); }
    } catch (e) { warn("The terminal didn't move", String(e?.message ?? e)); return; }
  }
  const tab = `tb${hex(32)}`;
  const r = await hc(["label", address, ...moveLabels(space.id, tab)]).catch((e) => ({ code: 1, stderr: String(e?.message ?? e) }));
  if (r?.code) { warn("The terminal didn't move", String(r.stderr ?? "").trim()); return; }
  // Herdr makes the tab once it sees the labels: shown, named, focused.
  for (let i = 0; i < 40; i++) {
    await pause(cx, 100);
    const t = spaces().find((s) => s.id === space.id)?.tabs?.find((c) => c.id === tab || c.id.endsWith(`/${tab}`));
    if (!t) continue;
    if (shared("workspaces.screen")) setShared("workspaces.screen", null);
    run("tab.select", { id: t.id });
    if (name) run("tab.rename", { id: t.id, name });
    run("pane.focus", { terminal: address });
    return;
  }
}

// One lock for everything that starts or moves panel terminals (the asks takeAll() does, a run button's
// startRun()): fn runs once the ones before it are done, with no way round it. view.drawerBusy says one is
// waiting or running (a toggle then is dropped, a look waits).
const locked = (view, cx, fn) => withLock(view, (f) => cx.spawn(f), fn, () => view.queueDrawerLook?.(cx));

// A run button's run in the panel (run.js start(), the bar's main copy): `argv` (runfacts.js panelArgv()) in
// the workspace's bucket, labelled (ws.run, ws.run.space), named after the button, shown without leaving the
// view shown above. It's the terminal's own command: the run, then a login shell in its place when the
// command ends, so nothing is typed into a shell that may still be reading its rc files. Waits its turn
// behind the asks being done. Returns its address, or null.
export function startRun(view, cx, { ws, folder, name, labels, argv }) {
  return locked(view, cx, async (cx) => {
    const made = await startIn(view, bucketOf(ws, shared("workspaces.defs") ?? []), { folder, name, labels, argv });
    if (!made) return null;
    if (!(await show(view, made, cx, { fresh: true }))) return null;
    return made;
  });
}

// Does one ask, in the bar's main copy.
export async function doAsk(view, a, cx) {
  if (!hasDrawer(layout())) {
    warn("This layout has no bottom terminal", "Install the workspaces layout again to get the panel (layouts/workspaces.json).");
    return;
  }
  switch (a.action) {
    case "toggle": return isOpen(layout()) ? hide(view, cx) : open(view, cx);
    case "open": return isOpen(layout()) && boundOf(layout()) ? show(view, boundOf(layout()), cx) : open(view, cx);
    case "hide": return hide(view, cx);
    case "focus": return a.terminal ? show(view, a.terminal, cx) : null;
    case "start": return start(view, a, cx);
    case "close": return a.terminal ? close(view, a.terminal, cx) : null;
    case "rename": return rename(a.terminal, a.name);
    case "move": return a.terminal ? move(view, a.terminal, cx) : null;
    case "expand": return expand(view, cx);
  }
}

// The asks taken by the main copy's move timer: one at a time, in order, behind a run being started (the
// lock). A toggle that comes while one is still being done (a double press, a key and a click) is dropped:
// one shell, one state.
export function takeAll(view, cx) {
  for (const a of takeAsks()) {
    if (a.action === "toggle" && (view.drawerBusy || view.drawerQueue.some((q) => q.action === "toggle"))) continue;
    view.drawerQueue.push(a);
  }
  if (view.drawerLoop || !view.drawerQueue.length) return;
  view.drawerLoop = true;
  locked(view, cx, async (cx) => {
    while (view.drawerQueue.length) await doAsk(view, view.drawerQueue.shift(), cx).catch((e) => warn("The bottom terminal didn't open", String(e?.message ?? e)));
  }).catch(() => null).finally(() => { view.drawerLoop = false; cx.notify(); });
}

// What render compares to know whether a look is due: the panel's state, the bucket's live terminals, and
// while expanded the focused pane and the view shown (either gives the panel its height back).
export const lookKey = () => {
  const tree = layout(), bucket = bucketHere(), exp = isExpanded(tree);
  const exits = shared(EXITS) ?? {};
  return JSON.stringify([terminals().length > 0, isOpen(tree), exp, boundOf(tree), bucket, liveIn(terminals(), bucket).map((t) => [t.address, runDot(t, exits)]),
    exp ? [focused()?.pane ?? null, shared("workspaces.screen")?.at ?? null] : null]);
};

// A look (queued by render when lookKey() changed; never while an ask is being done). `ready`: the core's
// terminals are known (a look right after a start would see none and hide).
export async function look(view, cx, ready) {
  if (view.drawerBusy) return;
  const tree = layout(), bucket = bucketHere(), terms = terminals();
  // Another workspace: the one left keeps its memory (written each look), the new one's panel comes back
  // as it was left (open on its last tab), else hides; nothing is started.
  if (ready && view.drawerBucket !== undefined && view.drawerBucket !== bucket) {
    view.drawerBucket = bucket;
    const plan = switchPlan({ mem: memory()[bucket], terms, bucket });
    if (plan.show && (boundOf(tree) !== plan.show || !isOpen(tree))) await bind(plan.show, { open: true }).catch((e) => warn("The bottom terminal didn't switch", String(e?.message ?? e)));
    else if (plan.hide && isOpen(tree)) await hide(view, cx, { refocus: false });
  } else if (ready) {
    view.drawerBucket = bucket;
    // A shell just started isn't in terminals() yet: its panel isn't looked at for a few seconds.
    const fresh = view.drawerFresh && Date.now() - view.drawerFresh.at < 5000 && view.drawerFresh.address === boundOf(tree)
      && !terms.some((t) => t.address === view.drawerFresh.address);
    if (!fresh) {
      const plan = keepPlan({ tree, terms, bucket, prefer: memory()[bucket]?.active ?? null, was: view.drawerOrder ?? [] });
      if (plan?.rebind) await bind(plan.rebind).catch((e) => warn("The bottom terminal didn't switch tabs", String(e?.message ?? e)));
      else if (plan?.hide) await hide(view, cx);
    }
    // Expanded: a pane took the keyboard (an agent's row, a tab) or a view was shown → its height back.
    const now = layout();
    if (isExpanded(now) && isOpen(now) && (focused()?.pane || (shared("workspaces.screen")?.at ?? null) !== (view.drawerExpandedAt?.screen ?? null))) await expand(view, cx, false);
  }
  view.drawerOrder = liveIn(terminals(), bucket).map((t) => t.address);
  const after = layout();
  if (ready && view.drawerBucket === bucket) {
    const live = boundOf(after) && view.drawerOrder.includes(boundOf(after)) ? boundOf(after) : null;
    const before = memory();
    const m = remember(before, bucket, { open: isOpen(after) && Boolean(live), active: live });
    if (m !== before) keepMemory(m);
  }
  // The bucket's run dots: the header's per tab, and the status bar's (red over green) while it's hidden.
  const exits = shared(EXITS) ?? {}, dots = {};
  for (const t of liveIn(terminals(), bucket)) { const d = runDot(t, exits); if (d) dots[t.address] = d; }
  const vals = Object.values(dots);
  const s = { ...stateOf({ tree: after, bucket, terms: terminals() }), running: vals.includes("running"), failed: vals.includes("failed"), dots };
  if (!sameState(shared(STATE), s)) setShared(STATE, s);
}
