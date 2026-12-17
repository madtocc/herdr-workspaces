// Views: the seven views the tab bar opens (its view tabs, and the Views menu the command palette's
// Views… opens), and the rules of the menu and the view tabs. Its one import (holderfacts.js) has none, so `node` can test it.
//
// A view opens full size (it fills the work area, the layout's block `screen-<key>`) or beside the
// shown tab's terminals as a pane. Every view that's on and fits where you are has a tab of its own
// before the terminals' tabs, always (barViews()): Changes and Files belong to the shown space; Board,
// Notes, Worktrees, History and Specs to the shown workspace. Specs is also switched per
// workspace (a "decisions" block in its workspace.jsonc): off there, the menu still lists it, muted,
// "Off for <workspace>", and opening it shows the screen that turns it on. The switcher's sidebar copy does
// the opening (shared "workspaces.view"); these rules only say what the bar and the menu show.

import { holderTabIds } from "./holderfacts.js";

export const VIEWS = {
  changes: { name: "Changes", space: true, icon: "mods/ws-changes/changes.svg" },
  files: { name: "Files", space: true, icon: "mods/ws-files/folder.svg" },
  board: { name: "Board", space: false, icon: "mods/ws-board/board.svg" },
  notes: { name: "Notes", space: false, icon: "mods/ws-notes/notes.svg" },
  worktrees: { name: "Worktrees", space: false, icon: "mods/workspace-chrome/git-branch.svg" },
  history: { name: "History", space: false, icon: "mods/ws-history/history.svg" },
  specs: { name: "Specs", space: false, icon: "mods/ws-specs/specs.svg" },
};
export const SPACE_VIEWS = ["changes", "files"];
export const WORKSPACE_VIEWS = ["board", "notes", "worktrees", "history", "specs"];

// The commands a key runs (keys.json): full size (again: back to the terminals), and beside.
export const viewCommand = (key) => `ws-tabs.view/${key}`;
export const besideCommand = (key) => `ws-tabs.beside/${key}`;
// Whether a key is one of the views (own keys only: "constructor" isn't a view).
export const isView = (key) => typeof key === "string" && Object.hasOwn(VIEWS, key);
// A command's text back to { key, beside }, or null for anything else.
// Why an ask from the tab bar (a key, the command palette, a Views row) can't be done now: a toast's
// { title, body, action }, or null. on(key): an add-on is on in Settings > Features, Specs in Settings >
// Experimental (Changes and Files have no switch). alive: shared "workspaces.switcher.alive", which the switcher's sidebar copy sets
// every 5 s; missing or older than ALIVE_MS, the switcher isn't running (a sidebar hidden since Herdr
// started) and an ask that needs it would wait unseen. needsSwitcher: false for what the bar does itself.
export const ALIVE_MS = 15000;
// Needs you (inbox: ws-inbox, the bell's full list) goes with Notifications.
const SWITCHED = { board: "board", notes: "notes", worktrees: "worktrees", history: "history", specs: "specs", notifications: "notifications", inbox: "notifications" };
export const switcherAway = (alive, now) => !alive || !(now - Number(alive.at) <= ALIVE_MS);
export const AWAY = { title: "Show the sidebar to do this", body: "Its switcher isn't running. Click to show it.", action: { name: "layout.show", args: { id: "sidebar" } } };
export function askBlocker(key, { on = () => true, alive = null, now = Date.now(), needsSwitcher = true } = {}) {
  if (Object.hasOwn(SWITCHED, key) && !on(SWITCHED[key])) {
    if (key === "inbox") return { title: "Notifications are off", body: "Needs you goes with them: turn them on in Settings > Features. Click to open it.", action: { name: "ws-tabs.settings/features" } };
    const name = key === "notifications" ? "Notifications" : VIEWS[key].name;
    if (key === "specs") return { title: "Specs is off", body: "It's experimental: turn it on in Settings > Experimental. Click to open it.", action: { name: "ws-tabs.settings/experimental" } };
    return { title: `${name} ${key === "notifications" ? "are" : "is"} off`, body: "Turn it on in Settings > Features. Click to open it.", action: { name: "ws-tabs.settings/features" } };
  }
  return needsSwitcher && switcherAway(alive, now) ? AWAY : null;
}

export function parseCommand(c) {
  const m = /^(view|beside)\/([a-z_]+)$/.exec(String(c ?? ""));
  return m && isView(m[2]) ? { key: m[2], beside: m[1] === "beside" } : null;
}

// The asks for the switcher (shared "workspaces.view"): a short list, newest last, so two asks close
// together (two keys, a script) are both done; the switcher does each id once (beside.js drainAsks).
// An ask older than ASK_TTL is dropped, never done late. id: unique per ask.
export const ASK_KEEP = 64;
export const ASK_TTL = 15000;
export function pushAsk(queue, ask, now, id) {
  const list = (Array.isArray(queue) ? queue : []).filter((a) => a && typeof a === "object" && now - (a.at ?? 0) < ASK_TTL);
  return [...list, { ...ask, id, at: now }].slice(-ASK_KEEP);
}

// What "Beside <name>" names: the tab's own name when someone named it, else its agent's, else
// "the terminals". panes: panes() (tab, program).
export function backName(tab, panes) {
  if (!tab) return "the terminals";
  if (tab.named && tab.name) return tab.name;
  return (panes ?? []).find((p) => p.tab === tab.id && p.program?.agent)?.program?.name ?? "the terminals";
}

// Whether a view can open beside the terminals here: a shown space of this computer's (a mod pane
// can't join a tab on another machine) that has a tab, and not covered (the shown workspace has no
// space: Herdr still shows another's). panes: panes(), to leave out the space's holder (ws-empty-space's
// hidden tab, holderfacts.js's rule): a space showing its empty screen has no tab to open beside.
export function canBeside(space, covered, panes = []) {
  const holders = holderTabIds(panes);
  return Boolean(space) && !covered && !space.machine && (space.tabs ?? []).some((c) => !holders.has(c.id));
}

// The key bound to a command, as a label ("⌘⇧G" on macOS, "Ctrl+Shift+G" elsewhere), or "".
// bindings: keys() ({ section, keys, action }); only the global and this layout's sections count.
export function keyLabel(bindings, action, platform, layout = "workspaces") {
  const k = (bindings ?? []).find((b) => (b.section === "global" || b.section === `layout:${layout}`) && b.action === action);
  const stroke = String(k?.keys ?? "").trim().split(/\s+/)[0];
  if (!stroke) return "";
  const mac = platform === "macos";
  const names = mac ? { ctrl: "⌃", alt: "⌥", shift: "⇧", cmd: "⌘", fn: "fn" } : { ctrl: "Ctrl", alt: "Alt", shift: "Shift", cmd: "Super", fn: "Fn" };
  const alias = { secondary: mac ? "cmd" : "ctrl", super: "cmd", win: "cmd", option: "alt", control: "ctrl", command: "cmd" };
  const parts = stroke.split("-");
  let key = parts.pop();
  if (key === "") { key = "-"; parts.pop(); }
  const held = parts.map((m) => alias[m.toLowerCase()] ?? m.toLowerCase());
  const label = key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1).toLowerCase();
  const mods = held.map((m) => names[m] ?? m);
  return mac ? mods.join("") + label : [...mods, label].join("+");
}

// "A, B and C".
export function listWords(names) {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// The Views menu for the state now:
//   ws: the shown workspace ({ id, name, scratch, specs }) or null (All spaces); specs: false when its
//     workspace.jsonc has no "decisions" block (Specs is then listed muted, "Off for <name>")
//   space: the shown space ({ id, name, machine, tabs }) or null; covered: the shown workspace has
//     no space (Herdr shows another's), so there's no "this space"
//   on(key): the view's add-on is on (Settings > Features); panels: Herdr's shared "workspace.panels"
//     (the panels its welcome turned on; Changes and Files go by it)
//   panes: the keys open as a pane in the shown tab; livePanes: panes(), for canBeside (the holder)
//   keyOf(key): the label of its key ("" for none); tabName: what "beside <name>" says
// Returns { groups: [{ id, title, sub, rows: [{ key, name, icon, keys, pane, off }] }], note, split,
// hint }: split says the rows have their split icon (beside can open), hint is the footer's words
// after the icon ("or ⌥ opens it beside claude"), note a muted line under the groups (or null). A row
// with off: true is on in Settings > Features but off for this workspace: its keys say so, and it has
// no split icon (it opens full size, on the screen that turns it on).
export function menu({ ws, space, covered, on = () => true, panels, panes = [], livePanes = [], keyOf = () => "", tabName = "the terminals", platform = "macos" }) {
  const row = (key) => ({
    key, name: VIEWS[key].name, icon: VIEWS[key].icon, keys: keyOf(key) || "",
    pane: panes.includes(key), off: false,
  });
  // Specs off for this workspace: listed, muted, with why in its key's place.
  const offHere = (key) => key === "specs" && ws && ws.specs === false;
  const here = covered ? null : space ?? null;
  const groups = [];
  if (here) {
    const enabled = Array.isArray(panels) ? panels : ["files", "changes"];
    const rows = SPACE_VIEWS.filter((k) => on(k) && enabled.includes(k)).map(row);
    if (rows.length) groups.push({ id: "space", title: here.name || "This space", sub: "this space", rows });
  }
  let note = null;
  if (ws) {
    const keys = WORKSPACE_VIEWS.filter((k) => on(k) && !(k === "worktrees" && ws.scratch));
    if (keys.length) groups.push({ id: "workspace", title: ws.name, sub: "workspace",
      rows: keys.map((k) => (offHere(k) ? { ...row(k), keys: `Off for ${ws.name}`, off: true, pane: false } : row(k))) });
  } else {
    if (on("history")) groups.push({ id: "everywhere", title: "All spaces", sub: "", rows: [row("history")] });
    const need = ["board", "notes", "worktrees"].filter((k) => on(k)).map((k) => VIEWS[k].name);
    if (need.length) note = `Choose a workspace for ${listWords(need)}.`;
  }
  const split = canBeside(here, covered, livePanes) && groups.length > 0;
  const hint = split ? `or ${platform === "macos" ? "⌥" : "Alt"} opens it beside ${tabName}` : null;
  return { groups, note, split, hint };
}

// The menu's rows top to bottom (the keyboard moves through these).
export const menuRows = (m) => m.groups.flatMap((g) => g.rows);

// The menu's height, px, as main.js draws it: 6 padding top and bottom; a group's header 25 and
// 32 a row; a line 11 between groups; the note 26; the hint 28. At least 60 (an empty menu says so).
export function menuHeight(m) {
  let h = 12;
  m.groups.forEach((g, i) => { h += (i ? 11 : 0) + 25 + 32 * g.rows.length; });
  if (m.note) h += (m.groups.length ? 11 : 0) + 26;
  if (m.hint) h += 28;
  return Math.max(60, h);
}

// The next row for up (-1) or down (+1), wrapping; sel: the one highlighted now (null: none).
export function moveSel(rows, sel, dir) {
  if (!rows.length) return null;
  const at = rows.findIndex((r) => r.key === sel);
  if (at < 0) return rows[dir > 0 ? 0 : rows.length - 1].key;
  return rows[(at + dir + rows.length) % rows.length].key;
}

// The bar's view tabs, in their fixed order (they never move): the shown workspace's Board, Notes,
// Worktrees (not in Scratch), History and Specs (where it's on for the workspace, or while it's the one
// shown full size: the screen that turns it on), then the shown space's Changes and Files (as Herdr's
// "workspace.panels" has them, or while it's the one shown full size: Open file, a Cmd-click, a remote
// or tab-less space show Files so whatever the panels say; none while the workspace has no space of
// its own, covered, but the one shown pinned to a project's folder there). All spaces (no workspace chosen): History, then the space's.
//   ws: { scratch, specs } or null; space: the shown space or null; on(key): its add-on is on;
//   has(key): the layout has its block (`screen-<key>`); shown: the key of the view shown full size
//   here (its workspace's, or this space's), or null.
// The switcher's screen() closes a view shown full size that has no tab here by the same rules
// (ws-switcher/main.js viewFits(): change both).
export function barViews({ ws = null, space = null, covered = false, on = () => true, has = () => true, panels, shown = null } = {}) {
  const mine = ws
    ? WORKSPACE_VIEWS.filter((k) => !(k === "worktrees" && ws.scratch) && !(k === "specs" && ws.specs !== true && shown !== "specs"))
    : ["history"];
  const enabled = Array.isArray(panels) ? panels : ["files", "changes"];
  // Covered, Files or Changes pinned to a project's folder (ws-spaces' Projects) keeps its tab while it's shown.
  const spaceKeys = space && !covered ? SPACE_VIEWS.filter((k) => enabled.includes(k) || k === shown)
    : covered && SPACE_VIEWS.includes(shown) ? [shown] : [];
  return [...mine, ...spaceKeys].filter((k) => on(k) && has(k));
}

// A view tab's tooltip: its name and what it belongs to ("Changes · api", "Notes · Acme").
export const pillTip = (key, owner) => { const name = isView(key) ? VIEWS[key].name : key; return owner ? `${name} · ${owner}` : name; };

// How wide the bar's things are at full names, estimated, for what hasn't been drawn yet (the bar
// measures each view tab and tab once drawn, foldViews()): a view tab or tab is 2 border + 20 padding
// + a 14 icon + 7 gap + its text (12.8 px type: 6.9 px a character on average) and, shown, 7 + a 12
// close; a tab with an agent working or done adds 7 + 12.
export const CHAR = 6.9;
export const textWidth = (s) => Math.ceil(String(s ?? "").length * CHAR);
export const itemWidth = (name, { close = false, mark = false, label = true } = {}) =>
  2 + 20 + 14 + (label ? 7 + textWidth(name) : 0) + (close ? 19 : 0) + (mark ? 19 : 0);

// The bell at the bar's right end (ws-notifications' list): 28 square bare; with its count, 2 border +
// 14 padding + a 14 icon + 5 gap + the badge (10 padding + 6.5 a digit, at least 16).
export const BELL_WIDTH = 28;
export const bellWidth = (label) => (label ? 2 + 14 + 14 + 5 + Math.max(16, Math.ceil(10 + 6.5 * String(label).length)) : BELL_WIDTH);

// Whether the view tabs not shown go icon-only: only when every view tab with its name and every
// terminal tab drawn wouldn't fit the strip they share (room, layout px), however many views there
// are. views: each view tab's width with its name; tabs: each tab's width as drawn (layout px). The
// strip puts 3 px between its items and 9 px for the line between the view tabs and the tabs. Each
// view tab's width is the one with its name whether it's folded now or not, so folding never unfolds
// it again by itself.
export const STRIP_GAP = 3;
export const DIVIDER = 9;
export function stripWidth(views, tabs) {
  const n = views.length + tabs.length + (views.length && tabs.length ? 1 : 0);
  const sum = (xs) => xs.reduce((a, b) => a + (Number(b) || 0), 0);
  return sum(views) + sum(tabs) + (views.length && tabs.length ? DIVIDER : 0) + STRIP_GAP * Math.max(0, n - 1);
}
export function foldViews(views, tabs, room) {
  if (!views.length || !(room > 0)) return false;
  // Half a pixel of slack: a measured width can be a fraction over what the strip was laid out at.
  return stripWidth(views, tabs) > room + 0.5;
}
