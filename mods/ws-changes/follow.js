// Which folder Changes and Files show, and on which machine. No imports, so `node`
// can test it. Copied byte for byte in ws-changes and ws-files.
//
// - A pane beside the terminals (props { beside, tab }) follows the terminal beside it:
//   the last focused terminal pane of its own tab. Focus on the view's own pane, or on
//   a terminal of another tab or space, changes nothing. At start (and after a restart,
//   when the view's pane is the focused one) it's the terminal it followed last time
//   (`last`), else the tab's focused terminal, else its first.
// - Full size (props { screen }) follows the space it was opened in (view.space, from
//   shared "workspaces.screen"), else the shown space: the focused terminal of that
//   space's shown tab, else the one it followed last in that tab, else the tab's first.
// - Anything else (no tab, or no terminal left in it): Herdr's own rule, the focused
//   pane's folder, else the focused block's, else the space's.
//
// spaces, panes, focused: as Herdr's spaces(), panes(), focused(). last: tab id -> the
// pane id followed there last (shared "workspaces.follow"; toRemember() says what to
// write). Returns { cwd, on, space, tab, pane } where `pane` is the terminal pane
// followed (null under Herdr's rule) and `tab` the tab it was looked for in.

// The terminal pane to follow in a tab, or null when the tab has none.
export function followed(tab, panes, last) {
  const mine = (panes ?? []).filter((p) => p.tab === tab && p.terminal);
  if (!mine.length) return null;
  const focused = mine.find((p) => p.focused);
  if (focused) return focused;
  return mine.find((p) => p.pane === last) ?? mine[0];
}

// Herdr's rule (its files and changes mods' location()).
export function herdrRule(spaces, panes, f) {
  const space = (spaces ?? []).find((s) => s.active);
  const pane = f?.pane ? (panes ?? []).find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder || null, on, space: space?.id ?? null, tab: null, pane: null };
}

export function locate(view, { spaces, panes, focused, last = {} }) {
  const all = spaces ?? [];
  let space = null, tab = null;
  if (view?.screen) {
    space = (view.space ? all.find((s) => s.id === view.space) : null) ?? all.find((s) => s.active) ?? null;
    tab = space?.tabs?.find((t) => t.active)?.id ?? null;
  } else if (view?.beside && view.tab) {
    tab = view.tab;
    space = all.find((s) => (s.tabs ?? []).some((t) => t.id === tab)) ?? null;
  }
  const pane = space && tab ? followed(tab, panes, last[tab]) : null;
  if (!pane) return herdrRule(spaces, panes, focused);
  return { cwd: pane.cwd || space.folder || null, on: space.machine ?? null, space: space.id, tab, pane: pane.pane };
}

// What a copy writes to "workspaces.follow" this tick, or null for nothing. held: the
// terminal it last saw with the keyboard ({ tab, pane }). Only a copy in sight writes: a
// hidden one (a full-size copy under the terminals, a pane in another tab) holds what it
// saw when it was last shown, and writing that would fight the copy in sight. Entries
// for tabs that are gone are dropped, except a remote machine's (tab "<machine>/…")
// while that machine isn't ready: its tabs aren't listed yet. tabs: every listed tab id;
// ready: the names of the other machines whose layout is ready.
export function toRemember({ held, seen, last = {}, tabs = [], ready = [] }) {
  if (!seen || !held?.tab || !held.pane || last[held.tab] === held.pane) return null;
  const listed = new Set(tabs), up = new Set(ready);
  const kept = Object.entries(last).filter(([tab]) => listed.has(tab) || (tab.includes("/") && !up.has(tab.split("/")[0])));
  return { ...Object.fromEntries(kept), [held.tab]: held.pane };
}

// What a location is compared by: another folder or machine is another visit.
export const placeKey = (loc) => JSON.stringify({ cwd: loc.cwd, on: loc.on });

// Whether asking for a project's folder (a Projects row, Back or Forward to its visit: target { path, on, isDir, pin })
// is no move, because this copy shows that folder already: the one it's pinned to (pin: { root, on } or null), else,
// not pinned, the one it shows as its own (follow: { cwd, on }). Nothing is asked over unsaved edits for it, as for
// the open file asked for again (filesfacts sameFile).
export function shownFolder(target, pin, follow) {
  if (target?.pin !== true || target.isDir !== true || typeof target.path !== "string" || !target.path) return false;
  const shown = pin ? { cwd: pin.root, on: pin.on } : follow;
  return typeof shown?.cwd === "string" && shown.cwd === target.path && (shown.on ?? null) === (target.on ?? null);
}

const bare = (p) => (typeof p === "string" ? p.replace(/\/+$/, "") : "");

// Whether a folder is one the workspace ws has: one of its projects (shared "workspaces.projects": { ws, rows: [{ path }] },
// the shown workspace's, hidden projects too) or its root (the Projects header's Open root; shared "workspaces.defs":
// [{ id, root }]).
export function ownFolder(folder, ws, projects, defs) {
  const f = bare(folder);
  if (!f || !ws) return false;
  if (projects?.ws === ws && (projects.rows ?? []).some((r) => bare(r?.path) === f)) return true;
  return bare((defs ?? []).find((d) => d?.id === ws)?.root) === f;
}

// The folder shared "workspaces.screen" may name for a full-size copy pinned to pin ({ root, on } or null): the pinned
// folder when it's on this computer and the workspace ws's own (ownFolder()), else null. There's one full-size copy and
// it keeps its pin over a workspace switch, so it can show another workspace's folder: the screen never names that
// one, or a visit of this workspace would open it.
export function pinnedFolder(pin, ws, projects, defs) {
  return typeof pin?.root === "string" && pin.root && (pin.on ?? null) === null && ownFolder(pin.root, ws, projects, defs) ? pin.root : null;
}

// The folder shared "workspaces.screen" should name when a full-size Files or Changes (view: "files" | "changes")
// comes into view pinned (pin: { root, on } or null): the pinned folder, when the screen has a space and no folder, so
// the lit Projects row and Back and Forward don't take it for its checkout. Else null, the screen left as it is: a
// screen that names a folder already or isn't this view's, one with no space, a Back or Forward asking for the
// checkout (unpin), and a folder pinnedFolder() doesn't name (another machine's, or not this workspace's).
export function raisedFolder(scr, view, pin, projects, defs) {
  if (scr?.screen !== view || scr.folder || scr.unpin || !scr.space) return null;
  return pinnedFolder(pin, scr.ws ?? null, projects, defs);
}

// Whether the screen names a folder this copy doesn't show and can't be made to: it's pinned to a folder pinnedFolder()
// won't name (another workspace's) while the screen names another, the asked one a Cancel kept out (a workspace with no
// space: with one, the screen's folder is dropped). The screen then stays asking (navfacts.js destOf(): no place), so no
// visit takes a folder that isn't shown.
export function foreignPin(scr, pin, projects, defs) {
  return Boolean(pin?.root) && Boolean(scr?.folder) && scr.folder !== pin.root && pinnedFolder(pin, scr.ws ?? null, projects, defs) === null;
}
