// windowfacts.js: the rules for workspace windows (windows.js does the work with Herdr and
// bin/herdr-ws-window.sh). Import-free, so node can test it.
//
// A workspace window is another Herdr window for one workspace (macOS): its own app home under
// ~/.herdr/windows/<name> (its selection, its layout's state, where it sits) on the same herdr-core
// session, so the spaces, terminals and agents are the ones every window has. At most one live window
// shows a workspace id. Each window says what it shows in a record, ~/.herdr/windows/live/<key>.json:
//   { key, home, ws, at, since, main, pending? }   ws: the workspace shown (null: All spaces);
//   at: renewed every BEAT_MS (older than STALE_MS: a window that's gone, a crash); since: when that
//   window's switcher started; main: the person's own app home (not one under ~/.herdr/windows);
//   pending: written by the helper while the window starts (held for it PENDING_MS).
// Next to the records, two files every window reads (dot names: not records):
//   .assigned.json  { map }: space id -> workspace id (false: none), the switcher's
//                   workspaces.assigned, which belongs to the workspace across windows
//   .state.json     { automations, global, runs, prs, github }: what the window that runs the
//                   automations publishes for the others (as the background runner's state.json)

export const STALE_MS = 15000;
export const BEAT_MS = 5000;
export const PENDING_MS = 45000;
// A window next in line runs the automations (and rings) only after it's been next this long, so
// two never do it at once while the one before hands over.
export const LEAD_WAIT_MS = 3000;

export const windowsDir = (home) => `${home}/.herdr/windows`;
export const liveDir = (home) => `${windowsDir(home)}/live`;
export const ASSIGNED_FILE = ".assigned.json";
export const STATE_FILE = ".state.json";
// The runner's state a window that runs it publishes: shared key -> the field in .state.json.
export const STATE_KEYS = [["workspaces.automations", "automations"], ["workspaces.automations.global", "global"],
  ["workspaces.automation.runs", "runs"], ["workspaces.prs", "prs"], ["workspaces.github", "github"]];

// FNV-1a, 32 bits, as 8 hex digits: a short stable name for a path or an id.
export function hash(text) {
  let h = 0x811c9dc5;
  for (const ch of String(text)) {
    const c = ch.codePointAt(0);
    h ^= c & 0xff; h = Math.imul(h, 0x01000193) >>> 0;
    if (c > 0xff) { h ^= c >>> 8; h = Math.imul(h, 0x01000193) >>> 0; }
  }
  return h.toString(16).padStart(8, "0");
}

const trim = (p) => String(p ?? "").replace(/\/+$/, "");
export const isWindowHome = (appHome, home) => trim(appHome).startsWith(`${windowsDir(trim(home))}/`);
// A window's record key: its home's folder name under ~/.herdr/windows, else "main-<hash of the home>".
export function keyOf(appHome, home) {
  return isWindowHome(appHome, home) ? trim(appHome).split("/").pop() : `main-${hash(trim(appHome))}`;
}
// The home folder a workspace's window is made in (the helper adds -2, -3 … while that one is busy).
export const nameFor = (id) => `w${hash(id)}`;
export const validId = (id) => typeof id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id);

export function parseRecord(text) {
  try {
    const r = JSON.parse(String(text ?? ""));
    if (!r || typeof r !== "object" || typeof r.key !== "string" || typeof r.home !== "string") return null;
    return { key: r.key, home: r.home, ws: typeof r.ws === "string" ? r.ws : null, at: Number(r.at) || 0,
      since: Number(r.since) || Number(r.at) || 0, main: r.main === true, pending: r.pending === true };
  } catch { return null; }
}

// The records of windows that are there: renewed lately, or being opened.
export function liveOf(records, now) {
  return (records ?? []).filter((r) => r && now - r.at < (r.pending ? PENDING_MS : STALE_MS) && now - r.at > -STALE_MS);
}

// The other live window that shows (or is being opened for) workspace `id`, else null.
export function holderOf(records, id, myKey, now) {
  if (!id) return null;
  return liveOf(records, now).find((r) => r.key !== myKey && r.ws === id) ?? null;
}

// { [workspace id]: { key, pending } } for every workspace another live window shows.
export function heldMap(records, myKey, now) {
  const out = {};
  for (const r of liveOf(records, now)) if (r.key !== myKey && r.ws && !out[r.ws]) out[r.ws] = { key: r.key, pending: r.pending };
  return out;
}

// The window that runs the automations and rings for agents: the person's own app home's while it's
// open, else the workspace window that started first. Every window works it out the same way.
export function leaderOf(records, now) {
  const live = liveOf(records, now).filter((r) => !r.pending);
  live.sort((a, b) => (a.main === b.main ? 0 : a.main ? -1 : 1) || a.since - b.since || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return live[0]?.key ?? null;
}

// Assignments: what this window changed since it last agreed with the file (base), put on what the
// file says now. A space this window didn't touch takes the file's value.
export function merge3(base, local, remote) {
  const b = base ?? {}, l = local ?? {}, out = { ...(remote ?? {}) };
  for (const k of new Set([...Object.keys(b), ...Object.keys(l)])) {
    const had = k in b, has = k in l;
    if (had && !has) delete out[k];
    else if (has && (!had || b[k] !== l[k])) out[k] = l[k];
  }
  return out;
}
export const sameMap = (a, b) => {
  const ka = Object.keys(a ?? {}), kb = Object.keys(b ?? {});
  return ka.length === kb.length && ka.every((k) => k in (b ?? {}) && b[k] === a[k]);
};

// The layout a new window starts with: the asking window's, with the bottom panel closed on no
// terminal (its terminals are the other workspace's) and the work area shown.
export function freshLayout(tree) {
  if (!tree || typeof tree !== "object") return tree;
  const next = JSON.parse(JSON.stringify(tree));
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    if (n.id === "drawer") n.hidden = true;
    if (n.id === "drawer-term") n.content = { mod: "ws-terminal", props: { placeholder: true } };
    if (n.id === "center") { delete n.hidden; if (n.min === 0) n.min = 120; }
    (n.children ?? []).forEach(walk);
    (n.floating ?? []).forEach(walk);
  };
  walk(next);
  return next;
}

// A workspace window's settings.json: the person's own (the main home's), with Herdr's attention
// sounds and desktop notifications only in the window that leads, so an agent rings once.
// null: the person's file doesn't read (a window that leads then keeps its own).
export function windowSettings(mainText, lead) {
  let s = null;
  try { s = JSON.parse(String(mainText ?? "")); } catch { s = null; }
  if (!s || typeof s !== "object" || Array.isArray(s)) return lead ? null : `${JSON.stringify({ sounds: { enabled: false } }, null, 2)}\n`;
  const out = { ...s };
  if (!lead) {
    out.sounds = { ...(s.sounds && typeof s.sounds === "object" ? s.sounds : {}), enabled: false };
    delete out.notifications;
  }
  return `${JSON.stringify(out, null, 2)}\n`;
}

// What a new window's shared.json starts with: the layout, no welcome, the workspace it shows, the
// assignments and the features as the asking window has them, and the person's own app home.
export function seedShared({ layout, active, assigned, settings, main }) {
  return `${JSON.stringify({
    layout: layout || "workspaces", "frame.welcomed": "finished", "workspaces.active": active,
    "workspaces.assigned": assigned ?? {}, ...(settings ? { "workspaces.settings": settings } : {}),
    "workspaces.window.main": main ?? null,
  })}\n`;
}

// Which spaces a window may claim for its own shown workspace when nothing else decides (no folder
// match): with other windows open, only one it shows; the window that leads takes one nobody shows
// after CLAIM_LATE_MS, so a space a script made still finds a workspace.
export const CLAIM_LATE_MS = 5000;
export function mayClaim({ multi, shownHere, lead, age }) {
  if (!multi) return true;
  return shownHere || (lead && age >= CLAIM_LATE_MS);
}
