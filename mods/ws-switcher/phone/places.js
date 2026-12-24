// Which workspace a session is in, by the window's own rules, from plain data. A session these rules don't place is in
// none and never reaches a phone, and where two of them disagree and one says a workspace that's off, it's off.
//
// 1. The bottom panel's label ws.drawer names its workspace.
// 2. Its space (label herdr.space): the switcher's assignments. A space nobody assigned yet goes by its folder, as the
//    window would place it. With a window open that waits 5 seconds: the window is about to.
// 3. A helper without a space: where its parent is.
// 4. A Run button's command (label ws.run, "<workspace>/<button>"), or an automation's run: the workspace it's of.

const HOLD = 5000;
const STEPS = 20;

// terminals: Map id -> engine.js's records. spaces: the window's, or null while they aren't known. maps: the assignments
// as files have them, { space id: workspace id or false }, the one that counts first, or null while they aren't known:
// then no space is placed. byFolder: whether a space nobody assigned may go by its folder. defs, isOff(id): the
// workspaces; one that's off counts as named even when its file is gone. runs: the runner's. open: whether a window is
// open. born: Map space id -> when it was first seen here (it's kept up to date). ownerOf(folder): the workspace of a
// folder. barred(folder): the id of an off workspace without a file whose folder that was, or null: a session that stands
// there is that one's, whatever an assignment or a label says. Answers { of(id), space(space id): workspace id or null, held: a space still waits,
// by(id): what its place goes by, as a word, lost(id): that is gone, so nobody can say its place any more }.
export function places({ terminals, spaces, maps = [], byFolder = true, defs, isOff, runs = [], open = false, born = new Map(), now = Date.now(), ownerOf, barred = () => null }) {
  const ids = new Set(defs.map((d) => d.id)), scratch = defs.find((d) => d.scratch)?.id ?? null;
  const named = (id) => ids.has(id) || (typeof id === "string" && id !== "" && isOff(id));
  const bySpace = new Map((spaces ?? []).map((s) => [s.id, s])), found = new Map(), placed = new Map();
  let held = false;
  for (const id of bySpace.keys()) if (!born.has(id)) born.set(id, now);
  if (spaces) for (const id of born.keys()) if (!bySpace.has(id)) born.delete(id);
  const first = new Map(); // a space's folder is its first terminal's, else where it was made
  for (const t of terminals.values()) { const s = t.labels["herdr.space"]; if (s && t.live && t.folder && !first.has(s)) first.set(s, t.folder); }
  const run = new Map();
  for (const r of runs) if (r && r.terminal && r.status === "started" && !r.closed && named(r.ws)) run.set(String(r.terminal), r);

  function spaceIn(id) {
    if (found.has(id)) return found.get(id);
    const said = (maps ?? []).map((m) => m?.[id]).filter((w) => w === false || named(w));
    const s = bySpace.get(id), stood = s ? barred(first.get(id) || s.folder) : null;
    let ws = stood ?? said.find((w) => w && isOff(w)) ?? said[0] ?? null;
    if (maps && !said.length && !stood) { // one that's gone can't be placed any more
      if (s && open && now - born.get(id) < HOLD) held = true;
      else if (s && byFolder) ws = ownerOf(first.get(id) || s.folder);
    }
    found.set(id, ws || null);
    return ws || null;
  }
  function of(id, steps = 0) {
    if (placed.has(id)) return placed.get(id);
    const t = terminals.get(id);
    if (!t || steps > STEPS) return null;
    const l = t.labels, drawer = l["ws.drawer"], button = String(l["ws.run"] ?? "").split("/")[0], r = run.get(id);
    const mine = [named(button) ? button : null, r && (r.at ?? 0) <= (t.made ?? 0) + 60000 ? r.ws : null].filter(Boolean);
    let ws;
    if (drawer) ws = drawer === "scratch" ? scratch : named(drawer) ? drawer : null;
    else if (l["herdr.space"]) ws = spaceIn(l["herdr.space"]);
    else if (t.parent) ws = of(t.parent, steps + 1);
    else ws = mine[0] ?? null;
    ws = barred(t.folder) ?? mine.find(isOff) ?? ws;
    placed.set(id, ws);
    return ws;
  }
  // A new space whose workspace isn't written yet, and one that's in none, are still there: not lost.
  const by = (id, steps = 0) => { const t = terminals.get(id), l = t?.labels; return !t || steps > STEPS ? "" : JSON.stringify([l["ws.drawer"], l["herdr.space"], l["ws.run"], t.parent, l["ws.drawer"] || l["herdr.space"] || !t.parent ? "" : by(t.parent, steps + 1)]); };
  function lost(id, steps = 0) {
    const t = terminals.get(id), l = t?.labels;
    if (!t || steps > STEPS) return true;
    if (l["ws.drawer"]) return false;
    if (l["herdr.space"]) return Boolean(spaces) && !bySpace.has(l["herdr.space"]);
    return t.parent ? lost(t.parent, steps + 1) : true; // else it was a run, and that's over
  }
  return { of: (id) => of(id), space: spaceIn, by: (id) => by(id), lost: (id) => lost(id), get held() { return held; } };
}
