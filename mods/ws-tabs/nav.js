// Back and Forward (the tab bar's arrows at its left end; navfacts.js has the rules): each workspace's
// visits, kept here for the window's life, and the going back to them.
// - Visits are noted by the bar's main copy (observe(), from its render, which reads focused(), panes()
//   and the shown view, so a change draws it again): a place that stays SETTLE_MS is a visit of the
//   shown workspace's (shared "workspaces.active"), one list per workspace id, so a rename keeps it and
//   Back never crosses into another workspace.
// - go(): the nearest visit that way that can still be reached (a pane that closed or moved to another
//   workspace, a view turned off: skipped) is shown the way a click shows it: a pane through pane.focus
//   (its space and tab come with it; a zoomed pane beside it unzooms), a view by shared
//   "workspaces.screen" (a space's view once its space is shown; Files and Changes with unpin, so a copy
//   pinned to a project's folder goes back to its checkout). Nothing is started, resumed or opened a
//   second time. Leaving a view is what a click on a tab does, so its own guards over unsaved edits hold.
// - Files or Changes pinned to a project's folder (a Projects row) is a visit of that folder: it's shown again
//   the way the row does it, through the switcher's sidebar copy (shared "workspaces.files.open" with pin,
//   "workspaces.changes.open"), full size, with no space needed and none selected. Its folder is looked at
//   first (test -d) and skipped when it's gone; the folders of the shown workspace's visits are looked at again
//   at each press, so the arrows follow.
// - While one is under way no visit is noted; it ends once its place is shown (or RESTORE_MS), and what
//   is shown then decides (navfacts.js settle()). Each press has its number: a newer press, or another
//   workspace shown, stops an older one before it does anything more.

import { spaces, panes, focused, run, shared, setShared, layout, exec } from "herdr";
import { holderTabIds } from "./holderfacts.js";
import { pushAsk } from "./views.js";
import { destOf, reachable, livePane, visit, stepTo, settle, sameDest, foldersOf, answersLater, lastHolds, SPACE_SCREENS, SETTLE_MS, RESTORE_MS } from "./navfacts.js";

// Module state: workspace id ("" for All spaces) -> { list, at }; and the press under way.
const HIST = new Map();
const GO = { seq: 0, busy: false, ws: undefined, base: -1 };
// Each workspace's last press ({ base, to, at }: where it started, landed and when) while a view can still
// answer it (navfacts.js answersLater(), lastHolds()): a Files that kept you over unsaved edits after the press
// stopped waiting (its Cancel) puts you back where it started. A press to anywhere else, and one older than
// LAST_MS, is forgotten, so a place you open by hand later is a visit like any other.
const LAST = new Map();
// Project folders found missing (path -> true), from the last look (lookFolders(), a press's own look).
const GONE = new Map();

const keyOf = (ws) => ws ?? "";
const activeWs = () => shared("workspaces.active") ?? null;
const pause = (cx, ms) => new Promise((resolve) => cx.timer.after(ms, () => resolve()));

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Where you are now (navfacts.js destOf()).
export function here() {
  const ps = panes();
  return destOf({ ws: activeWs(), screen: shared("workspaces.screen") ?? null, covered: Boolean(shared("workspaces.covered")),
    focused: focused(), panes: ps, spaces: spaces(), assigned: shared("workspaces.assigned") ?? {}, holders: holderTabIds(ps) });
}

// What reachable() goes by, read now. on(key): the add-on is on (the bar's featureOn()); Needs you goes
// with Notifications. A workspace's view needs a workspace (but History and Needs you) and its block in
// the layout; Worktrees isn't Scratch's; a space's view, its panel on in Herdr's welcome.
function world(on) {
  const ws = activeWs(), ps = panes(), root = layout();
  const def = ws ? (shared("workspaces.defs") ?? []).find((d) => d.id === ws) ?? null : null;
  const panels = shared("workspace.panels");
  return {
    ws, panes: ps, spaces: spaces(), assigned: shared("workspaces.assigned") ?? {}, holders: holderTabIds(ps),
    viewOn: (k) => on(k === "inbox" ? "notifications" : k) && Boolean(find(root, `screen-${k}`))
      && (Boolean(ws) || k === "history" || k === "inbox" || SPACE_SCREENS.includes(k)) && !(k === "worktrees" && def?.scratch),
    spaceViewOn: (k) => !Array.isArray(panels) || panels.includes(k),
    gone: (f) => GONE.get(f) === true,
  };
}

// Whether a folder is there (a failed look counts as there: the view says what's wrong).
async function folderThere(path) {
  try { return (await exec("test", ["-d", path])).code === 0; } catch { return true; }
}

// The shown workspace's visited project folders looked at again (one look at a time); the arrows follow.
// While one of them is missing, looked at again every FOLDER_AGAIN ms (nothing else would turn its arrow on
// once both are off); none missing, no timer.
const FOLDER_AGAIN = 10000;
let looking = false, lookQueued = false;
function lookFolders(ws, cx) {
  const folders = foldersOf(HIST.get(keyOf(ws)));
  if (looking || !folders.length || !cx?.spawn) return;
  looking = true;
  cx.spawn(async (cx) => {
    let changed = false;
    try {
      for (const f of folders) {
        const gone = !(await folderThere(f));
        if (gone !== (GONE.get(f) === true)) { changed = true; if (gone) GONE.set(f, true); else GONE.delete(f); }
      }
    } finally { looking = false; }
    if (changed) cx.notify?.();
    if (!lookQueued && foldersOf(HIST.get(keyOf(activeWs()))).some((f) => GONE.get(f) === true)) {
      lookQueued = true;
      cx.timer.after(FOLDER_AGAIN, (cx) => { lookQueued = false; lookFolders(activeWs(), cx); });
    }
  });
}

// From the main copy's render: the place changed, so it's looked at again SETTLE_MS later (a timer; render
// changes nothing), and noted as a visit if it's still where you are.
export function observe(view, cx) {
  const ws = activeWs(), d = here();
  const key = JSON.stringify([ws, d]);
  if (key === view.navSeen) return;
  view.navSeen = key;
  if (!d || !cx?.timer) return;
  cx.timer.after(SETTLE_MS, (cx) => {
    if (view.navSeen !== key || (GO.busy && GO.ws === ws)) return;
    if (activeWs() !== ws || !sameDest(here(), d)) return;
    const k = keyOf(ws), h = HIST.get(k) ?? null, last = LAST.get(k);
    const next = lastHolds(last, h, Date.now()) ? settle(h, d, last.base) : visit(h, d);
    if (next !== h) { HIST.set(k, next); LAST.delete(k); cx.notify?.(); }
    if (d.folder) GONE.delete(d.folder); // shown just now: it's there
  });
}

// Whether Back and Forward have somewhere to go now (the arrows' on or off).
export function arrows(on) {
  const w = world(on), h = HIST.get(keyOf(w.ws)) ?? null, ok = (d) => reachable(d, w);
  return { back: stepTo(h, -1, ok) >= 0, forward: stepTo(h, 1, ok) >= 0 };
}

// Shows a visit, the way a click would. A space's view whose space isn't shown yet: the space is selected
// and false returned (follow() shows the view once it is).
function show(d, w) {
  if (d.kind === "view" && d.folder) {
    // As a Projects row asks (ws-spaces projfacts.js projectAsk()), full size.
    const now = Date.now(), id = `${now}-nav-${Math.random().toString(36).slice(2, 8)}`;
    // ws: the switcher drops it if another workspace is shown by the time it takes it.
    const [key, ask] = d.screen === "changes" ? ["workspaces.changes.open", { path: d.folder, placement: "full", ws: w.ws }]
      : ["workspaces.files.open", { path: d.folder, isDir: true, pin: true, on: null, placement: "full", ws: w.ws }];
    setShared(key, pushAsk(shared(key), ask, now, id));
    return true;
  }
  if (d.kind === "pane") {
    const live = livePane(d, w);
    if (!live) return true;
    if (shared("workspaces.screen")) setShared("workspaces.screen", null);
    const zoomed = w.panes.find((p) => p.tab === live.pane.tab && p.zoomed && p.pane !== live.pane.pane);
    if (zoomed) run("pane.zoom", { pane: zoomed.pane }); // on the zoomed pane, it unzooms
    run("pane.focus", { pane: live.pane.pane });
    return true;
  }
  if (!SPACE_SCREENS.includes(d.screen)) { setShared("workspaces.screen", { ws: w.ws, screen: d.screen, at: Date.now() }); return true; }
  const s = w.spaces.find((x) => x.id === d.space);
  if (!s) return true;
  if (!s.active || shared("workspaces.covered")) { run("space.select", { id: s.id }); return false; }
  // Files or Changes at its space's own checkout (no folder): unpin, so the full-size copy goes back from a project's
  // folder it was pinned to (↩), once per `at` (ws-files, ws-changes); else it would go on showing that folder.
  setShared("workspaces.screen", { ws: w.ws, space: s.id, screen: d.screen, at: Date.now(), unpin: true });
  return true;
}

// Back (dir -1) or Forward (1). False when there's nowhere to go.
export function go(dir, cx, on) {
  const w = world(on), ws = w.ws, k = keyOf(ws), h = HIST.get(k) ?? null;
  const i = stepTo(h, dir, (d) => reachable(d, w));
  if (i < 0) return false;
  // The first of a run of quick presses remembers where it started (settle()).
  if (!GO.busy || GO.ws !== ws) GO.base = h.at;
  const seq = ++GO.seq;
  GO.busy = true; GO.ws = ws;
  HIST.set(k, { list: h.list, at: i });
  const d = h.list[i];
  // A project's folder is looked at first (follow()); anything else is shown now.
  const shown = d.folder ? false : show(d, w);
  cx.spawn(async (cx) => follow({ seq, ws, d, on, shown, dir, from: h.at }, cx));
  lookFolders(ws, cx);
  cx.notify?.();
  return true;
}

// Waits for the visit to be shown (a space's view: its space first), shows it once more if a moment
// passes without it (something else took the focus meanwhile), then lets what is shown decide.
async function follow({ seq, ws, d, on, shown, dir, from }, cx) {
  const live = () => GO.seq === seq && activeWs() === ws;
  // A project's folder that's gone: skipped, the press goes on past it (from where it was).
  if (d.folder) {
    const there = await folderThere(d.folder);
    if (!live()) { if (GO.seq === seq) finish(seq, ws, cx, d); return; }
    if (!there) {
      GONE.set(d.folder, true);
      const k = keyOf(ws), h = HIST.get(k);
      if (h) HIST.set(k, { list: h.list, at: from });
      GO.busy = false;
      if (!go(dir, cx, on)) cx.notify?.();
      lookFolders(ws, cx); // looked at again while it's missing
      return;
    }
    show(d, world(on));
    shown = true;
  }
  const end = Date.now() + RESTORE_MS;
  // Shown once more if it isn't after a moment, but never a project's folder (Files would ask again over unsaved edits).
  let again = d.folder ? Infinity : Date.now() + 300;
  for (;;) {
    await pause(cx, 40);
    // Files asking Save, Discard or Cancel over it (screen.asking) has taken it: shown once answered, and its Cancel is
    // answered later (LAST), so there's nothing to wait for or to show again.
    if (!live() || sameDest(here(), d) || shared("workspaces.screen")?.asking === true || Date.now() >= end) break;
    if (!shown && spaces().find((x) => x.id === d.space)?.active && !shared("workspaces.covered")) { shown = show(d, world(on)); continue; }
    if (shown && Date.now() >= again) { again = Infinity; show(d, world(on)); }
  }
  finish(seq, ws, cx, d);
}

// d: the visit the press went to.
function finish(seq, ws, cx, d) {
  if (GO.seq !== seq) return; // a newer press took over
  GO.busy = false;
  const k = keyOf(ws), h = HIST.get(k) ?? null;
  LAST.delete(k); // the one before is over
  // Another workspace shown meanwhile: this one stays where the presses started.
  if (activeWs() !== ws) { if (h && GO.base >= 0 && GO.base < h.list.length) HIST.set(k, { list: h.list, at: GO.base }); }
  else {
    const next = settle(h, here(), GO.base);
    HIST.set(k, next);
    // Landed where it went: remembered while that view can still answer it (anything else was noted as a visit just now).
    if (next && next === h && answersLater(d)) LAST.set(k, { base: GO.base, to: next.at, at: Date.now() });
  }
  cx.notify?.();
}
