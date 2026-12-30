// Which workspace a session is in, by the window's own rules, from plain data. A session these rules don't place is in
// none and never reaches a phone, and where two of them disagree and one says a workspace that's off, it's off.
//
// 1. The bottom panel's label ws.drawer names its workspace.
// 2. Its space (label herdr.space): the switcher's assignments. A space nobody assigned yet goes by its folder, as the
//    window would place it. With a window open that waits 5 seconds: the window is about to.
// 3. A helper without a space: where its parent is.
// 4. A Run button's command (label ws.run, "<workspace>/<button>"), or an automation's run: the workspace it's of.
// 5. A session that a phone started (label ws.phone) names its workspace itself, but only while no assignment says anything of its
//    space: the window may be closed and not know it, or 2 waits. It was chosen, so it counts for more than the folder, which may be
//    in two workspaces. The label is that one session's, not its space's. An assignment wins, also one that keeps it out of all.
// 6. The session of an automation's run says it in the same way, by what the runner wrote down of that very terminal and tab: with the window
//    closed nothing else knows the space it's in. Only while neither the run's folder nor its own is one of a workspace that's off.

import { startOf } from "../phonestartfacts.js";

const HOLD = 5000;
const YOUNG = 30000; // a run is written down a moment after its terminal began
const STEPS = 20;

// terminals: Map id -> engine.js's records. spaces: the window's, or null while they aren't known. maps: the assignments
// as files have them, { space id: workspace id or false }, the one that counts first, or null while they aren't known:
// then no space is placed. byFolder: whether a space nobody assigned may go by its folder. defs, isOff(id): the
// workspaces; one that's off counts as named even when its file is gone. runs: the runner's. tabs: those with a tab of their own, by "<terminal>
// <tab>" (autoruns.js tabs()). clear(folder): whether it's none of an off one's, undefined: that isn't known yet. open: whether a window is
// open. born: Map space id -> when it was first seen here (it's kept up to date). ownerOf(folder): the workspace of a
// folder. barred(folder): the id of an off workspace without a file whose folder that was, or null: a session that stands
// there is that one's, whatever an assignment or a label says. broken: the ids of those without a file. stood: { spaces,
// sessions }: id -> where each stood last, { ws, broken (whose files weren't there then), made, by }: what stood in a workspace while
// a file was whole still does when it isn't, if it wasn't moved. So nobody hears that somebody's file has a typo.
// last(id, made), lastIn(space id): the one that's off and has no file now in which a session was written down last, or a space
// was seen last, or null: `stood` is only from while a phone was there. They say undefined while what's written down can't be
// read: then it's in none that's on. Answers { of(id), space(space id): workspace id or null, held: a space or a new session still waits,
// by(id): what its place goes by, as a word, lost(id): that is gone, so nobody can say its place any more, given(space id):
// the one that's off to which the assignments give it, or null, none(space id): whether they keep it out of all, which only a
// person does, folder(space id): where it stands }.
export function places({ terminals, spaces, maps = [], byFolder = true, defs, isOff, runs = [], tabs = new Map(), clear = () => true, open = false, born = new Map(), now = Date.now(), ownerOf, barred = () => null, broken = new Set(), stood = { spaces: new Map(), sessions: new Map() }, last = () => null, lastIn = () => null }) {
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

  // The run whose session this is. An address may be another terminal's by now, a tab's id never is; and in another space it was moved.
  const runIn = (t) => { const l = t.labels, r = tabs.get(`${t.id} ${l["herdr.tab"]}`); return r && r.space === l["herdr.space"] && named(r.ws) ? r : null; };
  // Whether it may be there: neither folder is one of an off one's. undefined: that isn't known yet.
  const fits = (r, t) => { const all = [r.folder, t.folder].map(clear); return all.includes(false) ? false : all.includes(undefined) ? undefined : true; };

  // Where something is: `ws` by its labels and the assignments, unless its folder is barred. had: where it stood. It was in one
  // that's off: there it stays, because the window may have given it to another one since.
  function stays(had, ws, of) {
    if (!had || ![...broken].some((id) => !had.broken.has(id))) return of ?? ws;
    if (had.ws && isOff(had.ws)) return had.ws;
    return of && (!ws || had.ws !== ws || had.broken.has(of)) ? of : ws;
  }
  const noted = (was, ws) => (was === undefined ? (ws && isOff(ws) ? ws : null) : was ?? ws);
  const saidOf = (id) => (maps ?? []).map((m) => m?.[id]).filter((w) => w === false || named(w)), given = (id) => saidOf(id).find((w) => w && isOff(w)) ?? null;
  function spaceIn(id) {
    if (found.has(id)) return found.get(id);
    const said = saidOf(id);
    const s = bySpace.get(id), waits = Boolean(maps && !said.length && s && open && now - born.get(id) < HOLD);
    let ws = given(id) ?? said[0] ?? null;
    if (maps && !said.length && s && !waits && byFolder) ws = ownerOf(first.get(id) || s.folder); // one that's gone can't be placed any more
    ws = stays(stood.spaces.get(id), ws, s ? barred(first.get(id) || s.folder) : null);
    ws = noted(lastIn(id), ws);
    if (waits && !ws) held = true;
    found.set(id, ws || null);
    return ws || null;
  }
  function of(id, steps = 0) {
    if (placed.has(id)) return placed.get(id);
    const t = terminals.get(id);
    if (!t || steps > STEPS) return null;
    const l = t.labels, drawer = l["ws.drawer"], chosen = startOf(l)?.ws, phone = named(chosen) ? chosen : null, button = String(l["ws.run"] ?? "").split("/")[0], r = run.get(id), its = runIn(t);
    const mine = [named(button) ? button : null, r && (r.at ?? 0) <= (t.made ?? 0) + 60000 ? r.ws : null].filter(Boolean);
    let ws;
    if (drawer) ws = drawer === "scratch" ? scratch : named(drawer) ? drawer : null;
    else if (l["herdr.space"]) ws = spaceIn(l["herdr.space"]);
    else if (t.parent) ws = of(t.parent, steps + 1);
    else ws = mine[0] ?? null;
    const had = stood.sessions.get(id), known = had?.made === t.made, moved = known && had.by !== by(id);
    if (!drawer && l["herdr.space"] && maps && !(ws && isOff(ws)) && !saidOf(l["herdr.space"]).length) {
      const is = phone || !its ? true : fits(its, t);
      // Its space may have been moved or kept out by hand and be gone since, with its assignment: that still counts.
      if (phone || its) ws = known && !moved && (!had.ws || isOff(had.ws)) ? had.ws : phone ?? (is ? its.ws : is === false ? [its.folder, t.folder].map((f) => ownerOf(f)).find((x) => x && isOff(x)) ?? null : null);
      if (is === undefined || (!ws && !its && spaces && t.live && !bySpace.has(l["herdr.space"]) && now - t.made < YOUNG)) held = true;
    }
    ws = stays(known && !moved ? had : null, [...mine, phone, its?.ws].find((x) => x && isOff(x)) ?? ws, barred(t.folder));
    ws = noted(moved ? null : last(id, t.made), ws); // by hand it may have left
    placed.set(id, ws);
    return ws;
  }
  // A new space whose workspace isn't written yet, and one that's in none, are still there: not lost.
  const by = (id, steps = 0) => { const t = terminals.get(id), l = t?.labels, r = t && runIn(t); return !t || steps > STEPS ? "" : JSON.stringify([l["ws.drawer"], l["herdr.space"], l["ws.run"], t.parent, r ? [r.id, fits(r, t)] : null, l["ws.drawer"] || l["herdr.space"] || !t.parent ? "" : by(t.parent, steps + 1)]); };
  function lost(id, steps = 0) {
    const t = terminals.get(id), l = t?.labels;
    if (!t || steps > STEPS) return true;
    if (l["ws.drawer"]) return false;
    if (l["herdr.space"]) return Boolean(spaces) && !bySpace.has(l["herdr.space"]);
    return t.parent ? lost(t.parent, steps + 1) : true; // else it was a run, and that's over
  }
  return { of: (id) => of(id), space: spaceIn, by: (id) => by(id), lost: (id) => lost(id), given, none: (id) => saidOf(id)[0] === false, folder: (id) => first.get(id) || bySpace.get(id)?.folder || "", get held() { return held; } };
}
