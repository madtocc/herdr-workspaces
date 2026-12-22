// activefacts.js: the switcher's Active section (main.js menu()) and the visits it remembers. No imports, so
// node can test it.
//
// Active sits right under All spaces, as shortcuts: a workspace in it isn't drawn again in its group below
// (main.js rowsOf()); it goes back to its place there once it leaves Active. It lists, top to bottom:
//   1. the workspaces with a live agent: blocked, then done, then working; among equals the one visited last
//      first, then the switcher's order. A hidden one only while blocked or done (working, it stays buried).
//   2. the shown workspace, when it isn't listed yet (hidden or not);
//   3. up to 3 of the workspaces visited last that aren't listed yet, newest first, never a hidden one, and only
//      for 10 minutes after you left one (ACTIVE_FOR, by "left" in .order.json; Settings > Features "Recent in
//      Active" makes it 30 or 60, or none): after that it goes back to its place below, unless an agent there is
//      at work.
// Scratch is never in it: its spaces are the open Scratch's rows (main.js draws the shown scratch space first, above
// the line, while you're in Scratch: homeKey()). Nothing qualifies: no rows and no line (Active has no header).
//
// The visits are "recent" in ~/.herdr/workspaces/.order.json (arrange.js reads and writes it): workspace ids,
// the one visited last first, 10 at most. Each time the shown workspace changes to a workspace (not to All
// spaces) its id goes first. An id no workspace has (deleted, renamed) counts for nothing and goes on the
// next save. "left" in the same file: { id: ms }, when each visited workspace stopped being the shown one (to
// another workspace or to All spaces); only ids still in "recent" are kept.

export const RECENT_MAX = 10;
// How many visited workspaces Active adds after the live ones and the shown one.
export const ACTIVE_RECENT = 3;
// How long a workspace you left stays in Active (tier 3) without an agent at work there, unless Settings >
// Features "Recent in Active" ("active-recent" in ~/.herdr/settings.jsonc, minutes) says otherwise.
export const ACTIVE_FOR = 10 * 60 * 1000;
// A live agent's urgency, the most urgent first (as the dot or ring shows it).
const TIER = { blocked: 0, done: 1, working: 2 };

// The visits as kept: strings, each once, the newest first, at most max. ids: the workspaces' ids, or null to
// keep every string.
export function cleanRecent(list, ids = null, max = RECENT_MAX) {
  const known = ids ? new Set(ids) : null;
  const out = [];
  for (const id of Array.isArray(list) ? list : []) {
    if (out.length >= max) break;
    if (typeof id !== "string" || !id || (known && !known.has(id)) || out.includes(id)) continue;
    out.push(id);
  }
  return out;
}

// The visits with id visited now: first, once. No id (All spaces): as they were.
export function withVisit(list, id, max = RECENT_MAX) {
  const now = cleanRecent(list, null, Infinity);
  if (typeof id !== "string" || !id) return cleanRecent(now, null, max);
  return cleanRecent([id, ...now.filter((x) => x !== id)], null, max);
}

// The leave times with prev left now: { id: ms }, kept only for ids in recent (when given).
export function withLeft(left, prev, now, recent = null) {
  const keep = recent ? new Set(cleanRecent(recent, null, Infinity)) : null;
  const out = {};
  for (const [id, at] of Object.entries(left && typeof left === "object" && !Array.isArray(left) ? left : {})) {
    if (typeof id === "string" && id && Number.isFinite(at) && (!keep || keep.has(id))) out[id] = at;
  }
  if (typeof prev === "string" && prev && Number.isFinite(now) && (!keep || keep.has(prev))) out[prev] = now;
  return out;
}

// The workspaces of arrange()'s tree in the switcher's order, with the group each is in (Scratch left out).
function inOrder(tree) {
  const out = [];
  for (const it of Array.isArray(tree) ? tree : []) {
    if (!it || it.pinned) continue;
    if (it.group) for (const d of it.members ?? []) { if (d && !d.scratch) out.push({ def: d, group: it.group }); }
    else if (it.ws && !it.ws.scratch) out.push({ def: it.ws, group: null });
  }
  return out;
}

// Active's rows: [{ def, group, hidden, live }] (group: the one it's in, or null; hidden: its id is hidden;
// live: its agent's status when that put it there, else null). tree: arrange()'s; hidden: the hidden ids;
// status(id): the most urgent status of the workspace's spaces ("blocked", "done", "working" or null);
// active: the shown workspace's id (null in All spaces); recent: the visits, newest first; many: how many
// visited ones it adds after the shown one (the filter box's ranking, filterfacts.js, takes them all); left: the
// leave times ({ id: ms }), or null for no time limit (the filter's ranking); now: the time to measure them from;
// within: how long a left one stays, in ms (Settings > Features "Recent in Active"; 0: none is added). With left
// given, a visited workspace is added only when it was left less than within ago (never left, or no time known:
// not added).
export function activeRows({ tree = [], hidden = [], status = () => null, active = null, recent = [], many = ACTIVE_RECENT, left = null, now = Date.now(), within = ACTIVE_FOR } = {}) {
  const hid = new Set(Array.isArray(hidden) || hidden instanceof Set ? hidden : []);
  const statusOf = typeof status === "function" ? status : () => null;
  const all = inOrder(tree);
  const visits = cleanRecent(recent, all.map((x) => x.def.id), Infinity);
  const visited = (id) => { const i = visits.indexOf(id); return i < 0 ? Infinity : i; };
  const listed = new Set();
  const rows = [];
  const add = (x, live) => { listed.add(x.def.id); rows.push({ def: x.def, group: x.group, hidden: hid.has(x.def.id), live }); };

  const live = [];
  all.forEach((x, at) => {
    const s = statusOf(x.def.id);
    if (!(s in TIER)) return;
    if (hid.has(x.def.id) && s === "working") return; // a hidden one surfaces only while blocked or done
    live.push({ x, s, at });
  });
  live.sort((a, b) => (TIER[a.s] - TIER[b.s]) || (visited(a.x.def.id) - visited(b.x.def.id)) || (a.at - b.at));
  for (const l of live) add(l.x, l.s);

  const shown = all.find((x) => x.def.id === active);
  if (shown && !listed.has(shown.def.id)) add(shown, null);

  let more = 0;
  for (const id of visits) {
    if (more >= many) break;
    if (listed.has(id) || hid.has(id)) continue;
    if (left && !(now - (left[id] ?? -Infinity) < within)) continue;
    add(all.find((x) => x.def.id === id), null);
    more++;
  }
  return rows;
}

// The quick switches, ws-tabs' Previous workspace and Next active workspace (done by the switcher's sidebar copy:
// main.js quickSwitch()). Each gives the id of the workspace to show, or null: none, the view stays.
//
// Previous: the workspace visited last that still exists and isn't the shown one, so twice goes back and forth;
// from All spaces, the one visited last. ids: every workspace's id. Hidden ones and Scratch count here (unlike
// Active's visited rows): it goes back where you were.
export function previousOf({ ids = [], active = null, recent = [] } = {}) {
  return cleanRecent(recent, ids, Infinity).find((id) => id !== active) ?? null;
}

// Next active: the workspaces with a live agent, as Active lists them (blocked, then done, then working; a hidden
// one only while blocked or done; never Scratch): from one of them the next, after the last the first; from any
// other workspace or All spaces the first. Ties go by the switcher's order, not by the last visit: each switch is a
// visit, and the visits would reorder the cycle under it (two working workspaces would swap and a third never come).
// Same arguments as activeRows(), recent left out.
export function nextActiveOf({ tree = [], hidden = [], status = () => null, active = null } = {}) {
  const live = activeRows({ tree, hidden, status, active, recent: [], many: 0 }).filter((r) => r.live).map((r) => r.def.id);
  if (!live.length) return null;
  return live[(live.indexOf(active) + 1) % live.length];
}

// Whether a workspace's row in the list below Active (in its group, at the top level or under Hidden) is
// drawn quiet: muted name, faded mark. It has no space open, its workspace.jsonc reads, and it isn't the
// shown one. Active's own rows never are. count: its open spaces; error: its config error; shown: it's the
// shown workspace.
export const quietRow = ({ count = 0, error = null, shown = false } = {}) => !error && !shown && !(count > 0);

// The key of a workspace's row in Active: never the same as its row below (`w:<id>`), so the arrows walk
// both and a drag below still finds its own row.
export const activeKey = (id) => `a:${id}`;

// The key of a scratch space's row: the same under an open Scratch and first in Active, where the shown scratch
// space is drawn while you're in Scratch (never both: rowsOf() leaves it out below). The filter's rows use it too.
export const scratchKey = (id) => `s:${id}`;

// Active as main.js draws it: the shown workspace's row first (position alone marks it: no bold), the others in
// activeRows()' order. Draw order only: Next active, Previous and the filter's ranking keep activeRows()' own.
// rows: activeRows()'s; active: the shown workspace's id (null in All spaces).
export function shownFirst(rows, active) {
  const list = Array.isArray(rows) ? rows : [];
  const mine = list.filter((r) => r?.def?.id === active && active);
  return [...mine, ...list.filter((r) => !mine.includes(r))];
}

// The row lit as the switcher opens, like ⌘-Tab: the Active row after yours (the first other one), so Enter goes
// somewhere; with none, yours. Gives a workspace id, or null for All spaces (no Active rows, or in All spaces or
// Scratch with none to go to). rows, active: as shownFirst().
export function homeOf(rows, active) {
  const list = Array.isArray(rows) ? rows : [];
  const other = list.find((r) => r?.def && r.def.id !== active);
  if (other) return other.def.id;
  return list.some((r) => active && r?.def?.id === active) ? active : null;
}

// The key of the row lit as the switcher opens (main.js menu()): homeOf()'s row in Active, else, in Scratch with a
// scratch space shown (scratchId: its id, drawn first above the line), that row, as yours would be; else null for
// All spaces. rows, active: as homeOf().
export function homeKey(rows, active, scratchId = null) {
  const id = homeOf(rows, active);
  if (id) return activeKey(id);
  return scratchId ? scratchKey(scratchId) : null;
}

// Helper agents (hc children with no pane of their own) count for the space their agent is in, so a workspace
// whose agent only waits on a working helper still shows working (in Active, the filter's ranking, Next active).
// Such a helper is only in terminals() (live, with a parent), not in agents() nor in a space's status. The rule is
// ws-agents' (kidStatus()): a helper in agents() (a kept one, with a pane) is left out, its pane's space has it
// already; error counts as blocked; done counts as nothing (its parent's done is the news). From a live helper the
// parents are walked up to the nearest one in agents(), whose space it is; a parent gone or not live: nothing.
// agents, terminals: herdr's agents() and terminals(). Returns { [space id]: "blocked" | "working" }, the most
// urgent its helpers add.
const HELPER = { blocked: "blocked", error: "blocked", working: "working" };
export function helperStatus(agents = [], terminals = []) {
  const listed = new Map((Array.isArray(agents) ? agents : []).filter((a) => a && a.address != null).map((a) => [String(a.address), a]));
  const live = new Map((Array.isArray(terminals) ? terminals : []).filter((k) => k && k.address != null && k.state === "live").map((k) => [String(k.address), k]));
  const out = {};
  for (const [addr, k] of live) {
    const s = HELPER[k.status];
    if (!s || k.parent == null || listed.has(addr)) continue;
    let up = String(k.parent), owner = null;
    for (let guard = 0; guard < 50 && up; guard++) {
      if (listed.has(up)) { owner = listed.get(up); break; }
      const p = live.get(up);
      if (!p || p.parent == null) break;
      up = String(p.parent);
    }
    const space = owner?.space;
    if (space == null) continue;
    if (!(space in out) || TIER[s] < TIER[out[space]]) out[space] = s;
  }
  return out;
}

// The spaces with their helpers' status folded in: each one's status the more urgent of its own and its helpers'
// (helperStatus()). The rest of each space is as it was; one with nothing added is the same object.
export function withHelpers(spaces = [], extra = {}) {
  const tier = (s) => (s in TIER ? TIER[s] : Infinity);
  return (Array.isArray(spaces) ? spaces : []).map((s) => {
    const h = s && extra?.[s.id];
    return h && tier(h) < tier(s.status) ? { ...s, status: h } : s;
  });
}

// The spaces with work going on, as a Set of space ids (strings): an agent working in one, or a helper of one.
// A row whose mark says done (a finished agent nobody has looked at yet) draws its working ring beside the dot when
// one of its spaces is here, so the news doesn't hide the work. agents: herdr's agents(); extra: helperStatus()'s.
export function busySpaces(agents = [], extra = {}) {
  const out = new Set();
  for (const a of Array.isArray(agents) ? agents : []) if (a?.status === "working" && a.space != null) out.add(String(a.space));
  for (const [space, s] of Object.entries(extra ?? {})) if (s === "working") out.add(space);
  return out;
}

// What a row's mark draws, left to right: "ring" (working), "blocked" and "done" (their dots). Blocked is alone;
// done has the ring before it while one of the row's spaces is busy. status: the most urgent of its spaces
// ("blocked", "done", "working" or null); spaces: the row's; busy: busySpaces()'s.
export function markParts(status, spaces = [], busy = new Set()) {
  if (status === "working") return ["ring"];
  if (status === "done" && spaces.some((s) => busy.has(String(s.id)))) return ["ring", "done"];
  return status ? [status] : [];
}

// Ctrl+Tab's cycle (ws-tabs' "workspace-cycle" commands, the switcher opened with props.cycle): ⌘-Tab over Active.
// ring: the keys of the rows Active draws, in draw order (yours, or the shown scratch space, first). A step goes
// from the lit row to the next (dir 1) or the one before (-1), round the ring; from a row outside it, to the
// first (1) or the last (-1). Gives null with no ring: the lit row stays.
export function cycleStep(ring, sel, dir) {
  const list = Array.isArray(ring) ? ring.filter(Boolean) : [];
  if (!list.length) return null;
  const at = list.indexOf(sel);
  if (at < 0) return dir < 0 ? list[list.length - 1] : list[0];
  return list[(at + (dir < 0 ? -1 : 1) + list.length) % list.length];
}

// The row lit as Ctrl+Shift+Tab opens the switcher: the last Active row that isn't yours (mine: your row's key),
// so a tap goes the other way round from Ctrl+Tab's homeKey(); null with none (the caller falls back to homeKey()).
export function cycleBackKey(ring, mine = null) {
  const others = (Array.isArray(ring) ? ring : []).filter((k) => k && k !== mine);
  return others.length ? others[others.length - 1] : null;
}
