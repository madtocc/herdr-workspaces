// Back and Forward (the tab bar's arrows): the rules of each workspace's visits, with no imports, so
// `node` can test them. nav.js keeps the visits and goes to them; this file only says what a visit is,
// which ones count and where Back and Forward land.
//
// A visit is where you were looking: a pane that had the keyboard (an agent, a terminal, a view opened
// beside the terminals as its own pane) or a view shown full size. Not a visit: what you pick inside a
// view (a session, a file, a card), the bottom terminal panel, a floating editor, a space's empty screen.
// Like a browser's history: a new visit drops what Forward had; the current place again is no visit.
//   { kind: "pane", pane, terminal }     terminal: the terminal it shows (null for a view's pane), so a
//                                        terminal moved to another pane of the workspace is still found
//   { kind: "view", screen, space }      space: a space's view's space (Changes, Files), null for the
//                                        workspace's own (Board, Notes, Worktrees, History, Specs, Needs you)

// At most this many visits per workspace; the oldest go first.
export const NAV_MAX = 50;
// A place counts as a visit once it has been where you are this long: a restore, a key held down or a
// command passing through a tab on its way to another isn't one.
export const SETTLE_MS = 250;
// How long a Back or Forward waits to see its place shown before it stops waiting (and lets what is
// shown then decide: settle()).
export const RESTORE_MS = 1500;

// The views shown full size: a space's (Changes, Files) and the workspace's.
export const SPACE_SCREENS = ["changes", "files"];
export const SCREENS = ["changes", "files", "board", "notes", "worktrees", "history", "specs", "inbox"];
export const isScreen = (key) => SCREENS.includes(key);

// Whether two visits are the same place. A pane: the same pane, or the same terminal (which is in one
// pane at a time). A view: the same view, in the same space for a space's view.
export function sameDest(a, b) {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === "pane") return a.pane === b.pane || (Boolean(a.terminal) && a.terminal === b.terminal);
  return a.screen === b.screen && (a.space ?? null) === (b.space ?? null);
}

// Where you are now, or null when it isn't a place (no workspace's pane has the keyboard, the bottom
// terminal panel has it, the workspace has no space of its own and no view is shown).
//   ws: the shown workspace (null: All spaces); screen: shared "workspaces.screen"; covered: shared
//   "workspaces.covered"; focused: focused(); panes, spaces: panes(), spaces(); assigned: shared
//   "workspaces.assigned" (space id -> workspace id); holders: holderTabIds(panes) (a space's empty screen).
export function destOf({ ws = null, screen = null, covered = false, focused = null, panes = [], spaces = [], assigned = {}, holders = new Set() } = {}) {
  if (screen && isScreen(screen.screen) && (screen.ws ?? null) === (ws ?? null)) {
    const spaceView = SPACE_SCREENS.includes(screen.screen);
    return { kind: "view", screen: screen.screen, space: spaceView ? screen.space ?? null : null };
  }
  if (covered || !focused?.pane) return null;
  const p = panes.find((x) => x.pane === focused.pane);
  if (!p || holders.has(p.tab)) return null;
  const s = spaces.find((x) => x.active);
  if (!s || !(s.tabs ?? []).some((c) => c.id === p.tab) || !inWorkspace(s.id, ws, assigned)) return null;
  return { kind: "pane", pane: p.pane, terminal: p.terminal ?? null };
}

// A space belongs to the workspace (All spaces, ws null: every space does).
const inWorkspace = (spaceId, ws, assigned) => ws == null || assigned?.[spaceId] === ws;

// A pane visit's live pane and its space, or null when it's gone, moved to another workspace or is a
// space's empty screen. w: { ws, panes, spaces, assigned, holders }.
export function livePane(d, w) {
  if (d?.kind !== "pane") return null;
  const ps = w.panes ?? [];
  const p = ps.find((x) => x.pane === d.pane) ?? (d.terminal ? ps.find((x) => x.terminal === d.terminal) : null);
  if (!p || w.holders?.has(p.tab)) return null;
  const s = (w.spaces ?? []).find((x) => (x.tabs ?? []).some((c) => c.id === p.tab));
  return s && inWorkspace(s.id, w.ws ?? null, w.assigned) ? { pane: p, space: s } : null;
}

// Whether a visit can be gone back to now. w as livePane's, plus viewOn(key): the view is on and has a
// tab in this workspace; spaceViewOn(key, space): a space's view is offered in that space.
export function reachable(d, w) {
  if (!d) return false;
  if (d.kind === "pane") return Boolean(livePane(d, w));
  if (d.kind !== "view" || !w.viewOn?.(d.screen)) return false;
  if (!SPACE_SCREENS.includes(d.screen)) return true;
  const s = (w.spaces ?? []).find((x) => x.id === d.space);
  return Boolean(s) && inWorkspace(s.id, w.ws ?? null, w.assigned) && (w.spaceViewOn?.(d.screen, s) ?? true);
}

// A workspace's visits: { list, at } (at: the one you're on), or null before the first.
// visit(): you're at d now. The first one starts the list (Back and Forward both have nothing). The one
// you're on again: nothing (its pane id refreshed when its terminal moved). Else it goes after the one
// you're on, and what Forward had goes.
export function visit(h, d, max = NAV_MAX) {
  if (!d) return h ?? null;
  if (!h?.list?.length) return { list: [d], at: 0 };
  const cur = h.list[h.at];
  if (sameDest(cur, d)) return cur.kind === "pane" && cur.pane !== d.pane ? { list: h.list.map((x, i) => (i === h.at ? d : x)), at: h.at } : h;
  const list = [...h.list.slice(0, h.at + 1), d];
  const cut = Math.max(0, list.length - max);
  return { list: list.slice(cut), at: list.length - 1 - cut };
}

// Where Back (dir -1) or Forward (1) lands: the nearest visit that way that can be reached (ok(d)) and
// isn't the place you're on; -1 when there's none (the button is off).
export function stepTo(h, dir, ok = () => true) {
  if (!h?.list?.length || (dir !== -1 && dir !== 1)) return -1;
  const cur = h.list[h.at];
  for (let i = h.at + dir; i >= 0 && i < h.list.length; i += dir) {
    const d = h.list[i];
    if (!sameDest(d, cur) && ok(d)) return i;
  }
  return -1;
}

// A Back or Forward is done (or stopped waiting): what is shown now decides. The visit it went to:
// nothing. The one it left from (base: where you were before a run of quick presses), as when a view
// kept you there over unsaved edits: back on it, both directions as they were. Anything else (you went
// somewhere meanwhile): a visit.
export function settle(h, now, base = -1) {
  if (!h?.list?.length || !now) return h ?? null;
  if (sameDest(h.list[h.at], now)) return h;
  if (base >= 0 && base < h.list.length && sameDest(h.list[base], now)) return { list: h.list, at: base };
  return visit(h, now);
}
