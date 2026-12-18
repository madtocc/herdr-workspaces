// Back and Forward (the tab bar's arrows at its left end; navfacts.js has the rules): each workspace's
// visits, kept here for the window's life, and the going back to them.
// - Visits are noted by the bar's main copy (observe(), from its render, which reads focused(), panes()
//   and the shown view, so a change draws it again): a place that stays SETTLE_MS is a visit of the
//   shown workspace's (shared "workspaces.active"), one list per workspace id, so a rename keeps it and
//   Back never crosses into another workspace.
// - go(): the nearest visit that way that can still be reached (a pane that closed or moved to another
//   workspace, a view turned off: skipped) is shown the way a click shows it: a pane through pane.focus
//   (its space and tab come with it; a zoomed pane beside it unzooms), a view by shared
//   "workspaces.screen" (a space's view once its space is shown). Nothing is started, resumed or opened a
//   second time. Leaving a view is what a click on a tab does, so its own guards over unsaved edits hold.
// - While one is under way no visit is noted; it ends once its place is shown (or RESTORE_MS), and what
//   is shown then decides (navfacts.js settle()). Each press has its number: a newer press, or another
//   workspace shown, stops an older one before it does anything more.

import { spaces, panes, focused, run, shared, setShared, layout } from "herdr";
import { holderTabIds } from "./holderfacts.js";
import { destOf, reachable, livePane, visit, stepTo, settle, sameDest, SPACE_SCREENS, SETTLE_MS, RESTORE_MS } from "./navfacts.js";

// Module state: workspace id ("" for All spaces) -> { list, at }; and the press under way.
const HIST = new Map();
const GO = { seq: 0, busy: false, ws: undefined, base: -1 };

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
  };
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
    const k = keyOf(ws), h = HIST.get(k) ?? null, next = visit(h, d);
    if (next !== h) { HIST.set(k, next); cx.notify?.(); }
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
  setShared("workspaces.screen", { ws: w.ws, space: s.id, screen: d.screen, at: Date.now() });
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
  const shown = show(d, w);
  cx.spawn(async (cx) => follow({ seq, ws, d, on, shown }, cx));
  cx.notify?.();
  return true;
}

// Waits for the visit to be shown (a space's view: its space first), shows it once more if a moment
// passes without it (something else took the focus meanwhile), then lets what is shown decide.
async function follow({ seq, ws, d, on, shown }, cx) {
  const live = () => GO.seq === seq && activeWs() === ws;
  const end = Date.now() + RESTORE_MS;
  let again = Date.now() + 300;
  for (;;) {
    await pause(cx, 40);
    if (!live() || sameDest(here(), d) || Date.now() >= end) break;
    if (!shown && spaces().find((x) => x.id === d.space)?.active && !shared("workspaces.covered")) { shown = show(d, world(on)); continue; }
    if (shown && Date.now() >= again) { again = Infinity; show(d, world(on)); }
  }
  if (GO.seq !== seq) return; // a newer press took over
  GO.busy = false;
  const k = keyOf(ws), h = HIST.get(k) ?? null;
  // Another workspace shown meanwhile: this one stays where the presses started.
  if (activeWs() !== ws) { if (h && GO.base >= 0 && GO.base < h.list.length) HIST.set(k, { list: h.list, at: GO.base }); }
  else HIST.set(k, settle(h, here(), GO.base));
  cx.notify?.();
}
