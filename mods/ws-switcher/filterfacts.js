// filterfacts.js: the switcher's filter box (main.js menu()), what a typed query keeps and in what order.
// Imports only activefacts.js (no imports of its own), so node can test it.
//
// The rows it can keep: All spaces, every workspace as arrange.js orders them (members of a folded group
// too, since a query doesn't care what's folded), Scratch itself, its open spaces and its kept folders.
// Group headers aren't kept: they fold, they don't switch. A query matches a row whose name holds it,
// ignoring case; digits are matched like any other letter (a name like "Area 51" or "web3"), never read as
// a row's number. Each row keeps what it was made from (def, space, folder) for main.js to draw and run. A
// hidden workspace (hiddenwsfacts.js) is kept too, folded under Hidden or not, its row marked
// `hidden: true`.
//
// The matches come busiest first, so the first one (lit, Enter takes it) is likeliest the one meant:
//   1. the workspaces with a live agent: blocked, then done, then working (a hidden one only while blocked
//      or done), as Active orders them;
//   2. the shown workspace, then every visited one not hidden, the one visited last first (Active's order,
//      with all the visits rather than 3);
//   3. the other rows as the switcher draws them: All spaces, the other workspaces, Scratch and its rows;
//   4. the buried hidden workspaces (under Hidden), in the switcher's order.
// Tiers 1 and 2 are activefacts.js activeRows(), so an id in "recent" that no workspace has counts for nothing.

import { activeRows } from "./activefacts.js";

// The query as matched: trimmed, lower case. "" is no filter.
export function queryOf(text) {
  return typeof text === "string" ? text.trim().toLowerCase() : "";
}

// Whether a name holds the query (an empty query holds everything).
export function nameMatches(name, query) {
  const q = queryOf(query);
  return !q || String(name ?? "").toLowerCase().includes(q);
}

// tree: arrange()'s items ({ ws } | { group, members } | { pinned, ws }). scratch: { def, open, kept }, its
// open spaces ({ id, name }) and kept folders ({ folder, name }); def null when Scratch is gone.
// allName: the All spaces row's words. hidden: the hidden workspaces' ids. status(id): a workspace's most
// urgent agent ("blocked", "done", "working" or null); active: the shown workspace's id (null in All spaces);
// recent: the visits, newest first ("recent" in .order.json).
// Returns [{ key, kind, name, def?, group?, hidden?, space?, folder? }], ranked as above.
export function filterRows(text, { tree = [], scratch = null, allName = "All spaces", hidden = [], status = () => null, active = null, recent = [] } = {}) {
  const q = queryOf(text);
  if (!q) return [];
  const hid = new Set(Array.isArray(hidden) || hidden instanceof Set ? hidden : []);
  const ws = (d, group) => ({ key: `w:${d.id}`, kind: "ws", name: d.name, def: d, ...(group ? { group } : {}), ...(hid.has(d.id) ? { hidden: true } : {}) });
  const rows = [{ key: "ws-all", kind: "all", name: allName }];
  for (const it of Array.isArray(tree) ? tree : []) {
    if (!it || it.pinned) continue;
    if (it.group) for (const d of it.members ?? []) rows.push(ws(d, it.group));
    else if (it.ws) rows.push(ws(it.ws, null));
  }
  if (scratch?.def) rows.push({ key: "s:", kind: "scratch", name: scratch.def.name, def: scratch.def });
  for (const s of scratch?.open ?? []) rows.push({ key: `s:${s.id}`, kind: "scratch-space", name: s.name, space: s });
  for (const f of scratch?.kept ?? []) rows.push({ key: `f:${f.folder}`, kind: "scratch-folder", name: f.name, folder: f.folder });
  const found = rows.filter((r) => nameMatches(r.name, q));
  // Tiers 1 and 2: where Active (with every visit) has the workspace. Then the rest in the switcher's order,
  // the buried hidden ones last.
  const busy = new Map(activeRows({ tree, hidden: hid, status, active, recent, many: Infinity }).map((a, i) => [a.def.id, i]));
  const tier = (r) => (r.kind === "ws" && busy.has(r.def.id) ? 0 : r.hidden ? 2 : 1);
  return found.map((r, at) => ({ r, at, t: tier(r) }))
    .sort((a, b) => (a.t - b.t) || (a.t === 0 ? busy.get(a.r.def.id) - busy.get(b.r.def.id) : a.at - b.at))
    .map((x) => x.r);
}

// The match lit first (Enter takes it): the first, unless it's the workspace you're in (its row, or Scratch's
// when you're in Scratch) and another one matched; then the next. null: nothing matched. found: filterRows()'s;
// active: the shown workspace's id.
export function litKey(found, active) {
  const list = Array.isArray(found) ? found : [];
  const mine = (r) => Boolean(active) && (r.kind === "ws" || r.kind === "scratch") && r.def?.id === active;
  return (list.find((r) => !mine(r)) ?? list[0])?.key ?? null;
}
