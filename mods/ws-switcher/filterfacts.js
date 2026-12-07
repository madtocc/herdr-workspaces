// filterfacts.js: the switcher's filter box (main.js menu()), what a typed query keeps. No imports.
//
// The rows it can keep, in the order the switcher draws them: All spaces, every workspace as arrange.js
// orders them (members of a folded group too, since a query doesn't care what's folded), Scratch itself,
// its open spaces and its kept folders. Group headers aren't kept: they fold, they don't switch. A query
// matches a row whose name holds it, ignoring case; digits are matched like any other letter (a name
// like "Area 51" or "web3"), never read as a row's number. Each row keeps what it was made from (def,
// space, folder) for main.js to draw and run. A hidden workspace (hiddenwsfacts.js) is kept too, folded under
// Hidden (N) or not, its row marked `hidden: true`.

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
// allName: the All spaces row's words. hidden: the hidden workspaces' ids.
// Returns [{ key, kind, name, def?, group?, hidden?, space?, folder? }].
export function filterRows(text, { tree = [], scratch = null, allName = "All spaces", hidden = [] } = {}) {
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
  return rows.filter((r) => nameMatches(r.name, q));
}
