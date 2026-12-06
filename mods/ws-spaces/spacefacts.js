// Where spaces are and which of their places want a git look, without imports so `node --test`
// can check them. main.js reads Herdr's live data and hands it in; nothing here calls Herdr.

// A place: a machine (null for this computer) and a folder, as one string. The \0 can't be in a
// machine's name or a path, so the key splits back exactly; "" before it is this computer.
export const placeKey = (machine, cwd) => `${machine ?? ""}\0${cwd ?? ""}`;
export function parsePlaceKey(key) {
  const at = key.indexOf("\0");
  return [key.slice(0, at) || null, key.slice(at + 1)];
}
// The folder alone, without splitting the whole key.
export const placeCwd = (key) => key.slice(key.indexOf("\0") + 1);
export const placeMachine = (key) => key.slice(0, key.indexOf("\0")) || null;

// Each tab's first terminal with a folder, from one read of panes(): tab -> [its pane's place in
// panes(), cwd]. One pass over the panes for every space, in place of a scan per space.
export function cwdByTab(ps) {
  const map = new Map();
  ps.forEach((p, i) => { if (p.cwd && !map.has(p.tab)) map.set(p.tab, [i, p.cwd]); });
  return map;
}

// Where a space is now: its first terminal's live folder (the first in panes() among its tabs),
// else where it was made.
export function placeFromMap(s, map) {
  let best = null;
  for (const t of s.tabs ?? []) {
    const hit = map.get(t.id);
    if (hit && (!best || hit[0] < best[0])) best = hit;
  }
  return best?.[1] || s.folder;
}
export const whereFromMap = (s, map) => placeKey(s.machine, placeFromMap(s, map));

// The order the list wants against the one Herdr has, and the machines' layouts, as one string:
// a move is sent again only when one of them changed (or its retry is due).
export const orderingKey = (order, target, ms) =>
  `${order.join("\n")}\0${target.join("\n")}\0${ms.map((m) => `${m.name ?? ""}:${m.layout ?? ""}`).join("\n")}`;

// `key` and the other places in its repo (a commit there moves their ahead/behind).
export function sameRepo(git, key, keys) {
  const repo = git[key]?.repo;
  return [key, ...(repo ? [...keys].filter((k) => git[k]?.repo === repo) : [])];
}

// Places whose git could have changed: new ones (a new space, a cd), where a command or an
// agent's turn just ended (a checkout, a commit, edits), those on a machine that is back, and
// repos in view whose fallback is due while the window is shown and in front.
// `st` is the view's memory, changed here: git, checked, unsure, at, busy, ready, folded, watching.
// `look`: { now, sp: spaces(), ps: panes(), ms: machines(), win: window(), fallback }.
export function dueKeys(st, { now, sp, ps, ms, win, fallback }) {
  const map = cwdByTab(ps);
  // Moved there: what it knew of that place may be old.
  const at = {};
  for (const s of sp) at[s.id] = whereFromMap(s, map);
  const keys = new Set(Object.values(at).filter((k) => placeCwd(k)));
  // A place no space is in any more is forgotten, and a repo none of them is in is no longer watched.
  for (const k of Object.keys(st.git)) if (!keys.has(k)) {
    delete st.git[k];
    delete st.checked[k];
    st.unsure.delete(k);
  }
  const repos = new Set(Object.values(st.git).filter(Boolean).map((g) => g.repo));
  for (const [repo, pending] of st.watching) if (!repos.has(placeKey(null, repo))) {
    st.watching.delete(repo);
    pending?.cancel?.(); // a watch has cancel() from Herdr 0.1.16 on
  }
  const due = new Set([...keys].filter((k) => !(k in st.git)));
  for (const [id, k] of Object.entries(at)) if (st.at[id] && st.at[id] !== k && keys.has(k)) due.add(k);
  st.at = at;
  const spaceOf = {};
  for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
  const busy = {};
  for (const p of ps) {
    if (!p.terminal || !spaceOf[p.tab]) continue;
    busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
    if (st.busy[p.pane] && !busy[p.pane]) sameRepo(st.git, at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
  }
  st.busy = busy;
  for (const m of ms) {
    const ready = m.layout === "ready";
    if (ready && st.ready[m.name] === false) for (const k of keys) if (placeMachine(k) === m.name) due.add(k);
    st.ready[m.name] = ready;
  }
  if (win?.active && win.visible !== false) {
    for (const k of keys) {
      const asks = st.git[k] || st.unsure.has(k);
      if (asks && !st.folded.has(placeMachine(k)) && now - (st.checked[k] ?? 0) > fallback) due.add(k);
    }
  }
  return due;
}
