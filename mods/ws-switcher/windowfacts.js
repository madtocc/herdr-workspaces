// windowfacts.js: the rules for workspace windows (windows.js does the work with Herdr and
// bin/herdr-ws-window.sh). Import-free, so node can test it.
//
// A workspace window is another Herdr window for one workspace (macOS): its own app home under
// ~/.herdr/windows/<name> (its selection, its layout's state, where it sits) on the same herdr-core
// session, so the spaces, terminals and agents are the ones every window has. At most one live window
// shows a workspace id. Each window says what it shows in a record, ~/.herdr/windows/live/<key>.json:
//   { key, home, ws, at, since, main, pending? }   ws: the workspace shown (null: All spaces);
//   at: renewed every BEAT_MS (older than STALE_MS: a window that's gone, a crash, for leading; its
//   workspace stays held HOLD_MS, so a window slow to renew it never has its workspace shown twice:
//   bringing it forward asks the helper, which finds it gone or there); since: when that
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
export const HOLD_MS = 60000;
// A window next in line runs the automations (and rings) only after it's been next this long, so
// two never do it at once while the one before hands over.
export const LEAD_WAIT_MS = 3000;

export const windowsDir = (home) => `${home}/.herdr/windows`;
export const liveDir = (home) => `${windowsDir(home)}/live`;
export const ASSIGNED_FILE = ".assigned.json";
export const STATE_FILE = ".state.json";
// The runner's state a window that runs it publishes: shared key -> the field in .state.json.
export const STATE_KEYS = [["workspaces.automations", "automations"], ["workspaces.automations.global", "global"],
  ["workspaces.automation.runs", "runs"], ["workspaces.prs", "prs"], ["workspaces.github", "github"],
  // When the lists were written (putawayfacts.js LIST_AT): after them.
  ["workspaces.automations.at", "automationsAt"], ["workspaces.prs.at", "prsAt"]];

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

// The records of windows that are there: renewed within `within` ms, or being opened.
export function liveOf(records, now, within = STALE_MS) {
  return (records ?? []).filter((r) => r && now - r.at < (r.pending ? PENDING_MS : within) && now - r.at > -STALE_MS);
}

// The window that comes forward after mine (a key bound to ws-switcher.window/next): the live, opened
// ones in the order they opened, your own window first, round to the first again. Null when mine is
// the only one. `me` is my record as all() makes it.
export function nextWindow(records, me, now) {
  const order = [...liveOf(records, now).filter((r) => !r.pending && r.key !== me.key), me]
    .sort((a, b) => Number(Boolean(b.main)) - Number(Boolean(a.main)) || (a.since ?? 0) - (b.since ?? 0) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  if (order.length < 2) return null;
  return order[(order.findIndex((r) => r.key === me.key) + 1) % order.length];
}

// The other live window that shows (or is being opened for) workspace `id`, else null.
export function holderOf(records, id, myKey, now) {
  if (!id) return null;
  return liveOf(records, now).find((r) => r.key !== myKey && r.ws === id) ?? null;
}

// { [workspace id]: { key, pending } } for every workspace another window shows (renewed within HOLD_MS).
export function heldMap(records, myKey, now) {
  const out = {};
  for (const r of liveOf(records, now, HOLD_MS)) if (r.key !== myKey && r.ws && !out[r.ws]) out[r.ws] = { key: r.key, pending: r.pending };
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

// A destination for another window (a bell or Needs you row's target, a board or History command, an
// Investigate, a space chosen from All spaces): that window opens it once, as its own click would.
// Each is a file in the live folder named for the window it's for, taken (removed) when it's opened;
// one older than GO_MS is dropped, so a window that was frozen doesn't jump later.
export const GO_MS = 30000;
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const plain = (v) => PLAIN.test(String(v ?? ""));
export const goName = (key, at, tag) => `.go-${key}-${at}-${tag}.json`;
// The file's time when it's for window `key`, else null.
export function goFor(name, key) {
  const m = String(name ?? "").match(/^\.go-(.+)-(\d{13})-[a-z0-9]+\.json$/);
  return m && m[1] === key ? Number(m[2]) : null;
}
// Any window's destination file's time (for dropping old ones), else null.
export const goAt = (name) => { const m = String(name ?? "").match(/^\.go-.+-(\d{13})-[a-z0-9]+\.json$/); return m ? Number(m[1]) : null; };

// The commands a destination may carry: a workspace's screen, a card on its board, Specs on a spec,
// History at a conversation (main.js showScreen(), historyAt()). Nothing else runs from a file.
const SHOW = /^ws-switcher\.(show\/[A-Za-z0-9._-]+\/[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*){0,2}|history-at\/[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*)$/;

// A destination as read from a file: only the kinds and fields main.js opens, else null.
export function cleanGo(go) {
  if (!go || typeof go !== "object") return null;
  const str = (v) => (typeof v === "string" && v.length < 300 ? v : null);
  switch (go.kind) {
    case "agent": return plain(go.terminal) ? { kind: "agent", terminal: go.terminal } : null;
    case "tab": return plain(go.tab) ? { kind: "tab", tab: go.tab } : null;
    case "space": return plain(go.space) ? { kind: "space", space: go.space, ...(plain(go.tab) ? { tab: go.tab } : {}), ...(plain(go.pane) ? { pane: go.pane } : {}) } : null;
    case "history": return plain(go.ws) ? { kind: "history", ws: go.ws, runId: plain(go.runId) ? go.runId : "" } : null;
    case "board": return plain(go.ws) && plain(go.taskId) ? { kind: "board", ws: go.ws, taskId: go.taskId } : null;
    case "investigate": return plain(go.runId) ? { kind: "investigate", runId: go.runId, word: str(go.word) } : null;
    case "action": {
      if (!SHOW.test(String(go.name ?? ""))) return null;
      const sp = go.specs && typeof go.specs === "object" && plain(go.specs.workspace) ? go.specs : null;
      const specs = sp && str(sp.spec) ? { workspace: sp.workspace, spec: sp.spec } : sp && str(sp.id) ? { workspace: sp.workspace, id: sp.id } : null;
      return { kind: "action", name: go.name, ...(specs ? { specs } : {}) };
    }
    default: return null;
  }
}

// The workspace a destination is in: its agent's or tab's space's (the assignments), or the one it
// names. null: none (All spaces, Needs you, a dialog), so it opens in the window it was chosen in.
export function goWorkspace(go, { agents = [], spaces = [], assigned = {} } = {}) {
  if (!go || typeof go !== "object") return null;
  const owner = (space) => (space && typeof assigned[space] === "string" ? assigned[space] : null);
  switch (go.kind) {
    case "agent": return owner(agents.find((a) => a?.address === go.terminal)?.space);
    case "tab": return owner(spaces.find((s) => (s?.tabs ?? []).some((t) => t?.id === go.tab))?.id);
    case "space": return owner(go.space);
    case "history": case "board": return plain(go.ws) ? go.ws : null;
    case "action": {
      const m = String(go.name ?? "").match(/^ws-switcher\.(?:show\/(?!inbox$)[A-Za-z0-9._-]+\/([A-Za-z0-9][A-Za-z0-9._-]*)|history-at\/[^/]+\/[^/]+\/([A-Za-z0-9][A-Za-z0-9._-]*))/);
      return m ? m[1] ?? m[2] ?? null : null;
    }
    default: return null;
  }
}
