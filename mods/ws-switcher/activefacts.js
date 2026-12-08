// activefacts.js: the switcher's Active section (main.js menu()) and the visits it remembers. No imports, so
// node can test it.
//
// Active sits right under All spaces, as shortcuts: each workspace keeps its own row in its group below too
// (a hidden one excepted: hiddenwsfacts.js). It lists, top to bottom:
//   1. the workspaces with a live agent: blocked, then done, then working; among equals the one visited last
//      first, then the switcher's order. A hidden one only while blocked or done (working, it stays buried).
//   2. the shown workspace, when it isn't listed yet (hidden or not);
//   3. up to 3 of the workspaces visited last that aren't listed yet, newest first, never a hidden one.
// Scratch is never in it: its row below is a group of its own spaces, which the list shows. Nothing qualifies:
// no section at all (main.js draws no header).
//
// The visits are "recent" in ~/.herdr/workspaces/.order.json (arrange.js reads and writes it): workspace ids,
// the one visited last first, 10 at most. Each time the shown workspace changes to a workspace (not to All
// spaces) its id goes first. An id no workspace has (deleted, renamed) counts for nothing and goes on the
// next save.

export const RECENT_MAX = 10;
// How many visited workspaces Active adds after the live ones and the shown one.
export const ACTIVE_RECENT = 3;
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
// visited ones it adds after the shown one (the filter box's ranking, filterfacts.js, takes them all).
export function activeRows({ tree = [], hidden = [], status = () => null, active = null, recent = [], many = ACTIVE_RECENT } = {}) {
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

// Whether a workspace's row in the list below Active (in its group, at the top level or under Hidden (N)) is
// drawn quiet: muted name, faded mark. It has no space open, its workspace.jsonc reads, and it isn't the
// shown one. Active's own rows never are. count: its open spaces; error: its config error; shown: it's the
// shown workspace.
export const quietRow = ({ count = 0, error = null, shown = false } = {}) => !error && !shown && !(count > 0);

// The key of a workspace's row in Active: never the same as its row below (`w:<id>`), so the arrows walk
// both and a drag below still finds its own row.
export const activeKey = (id) => `a:${id}`;
