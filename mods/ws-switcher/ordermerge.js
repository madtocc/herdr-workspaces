// Saving ~/.herdr/workspaces/.order.json (arrange.js says what's in it) when someone else writes it too: another
// Herdr window, an editor, a program of yours. A window keeps the order in its memory and saves from there, so what
// was written since it last read the file is brought together with its own change here, never written over.
// merge() is the rule, orderSaver() the save (main.js applyArrange()). Imports only arrange.js, so node can test it.
import { arrange, groupOf, orderText, readOrder } from "./arrange.js";

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// An entry's key, as arrange.js has it: a workspace's id, or NUL and the group's name.
const key = (e) => (typeof e === "string" ? e : `\0${e.group}`);
const entry = (k) => (k[0] === "\0" ? { group: k.slice(1) } : k);
const once = (list) => [...new Set(list)];

// What a drop did, for merge(): the row dragged, the row it landed beside (null: the end of the list) and whether
// below it. from, to, after: as arrange.js move() takes them. Into a group's header is below it: its first workspace.
export function movedBy(from, to, after) {
  const of = (row) => (row.kind === "group" || row.kind === "before" ? `\0${row.name}` : row.id);
  if (to.kind === "end") return { key: of(from), beside: null, after: true };
  return { key: of(from), beside: of(to), after: to.kind === "before" ? false : from.kind === "ws" && to.kind === "group" ? true : Boolean(after) };
}

// theirs with what mine put in or took out since base.
function lists(base, mine, theirs) {
  const gone = new Set(base.filter((x) => !mine.includes(x)));
  return once([...theirs.filter((x) => !gone.has(x)), ...mine.filter((x) => !base.includes(x))]);
}

// The keys of the longest run a and b have in common: what didn't move between them.
function common(a, b) {
  const t = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  }
  const out = new Set();
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { out.add(a[i]); i++; j++; } else if (t[i + 1][j] >= t[i][j + 1]) i++; else j++;
  }
  return out;
}

// The menu an order (keys) stands for, as lists of keys: "" the top level, and one for each group's workspaces.
function levels(keys, defs) {
  const out = new Map([["", []]]);
  for (const it of arrange(defs, { order: keys.map(entry) })) {
    if (it.pinned) continue;
    const k = it.group ? `\0${it.group}` : it.ws.id;
    out.get("").push(k);
    if (it.group) out.set(k, it.members.map((d) => d.id));
  }
  return out;
}

// The groups that only got another name between base and mine: [old key, new key]. A header that's gone, whose first
// workspace is now in a group base didn't name.
function renames(base, mine, defs) {
  const groupNow = new Map(defs.map((d) => [d.id, groupOf(d) ? `\0${groupOf(d)}` : null]));
  const out = new Map();
  base.forEach((k, i) => {
    const to = k[0] === "\0" && !mine.includes(k) ? groupNow.get(base[i + 1]) : null;
    if (to && mine.includes(to) && !base.includes(to)) out.set(k, to);
  });
  return out;
}

// The order: theirs, with only what mine moved, added or took out changed in it. Everything else stays exactly where
// theirs has it, also what this window can't place yet (a workspace or a group it hasn't read).
function orders(base, mine, theirs, defs, moved) {
  if (same(base, mine)) return theirs;
  const now = levels(mine, defs), was = levels(base, defs);
  const parent = new Map();
  for (const [p, list] of now) for (const k of list) parent.set(k, p);

  const gone = new Set(base.filter((k) => !mine.includes(k) && !parent.has(k)));
  const out = theirs.filter((k) => !gone.has(k));
  const at = (k) => out.indexOf(k);
  // A row with what goes along with it: a group's header has the workspaces under it, also one theirs put there out
  // of another group. One at the top level by this window's reading stays behind.
  const block = (k) => {
    const list = [k];
    if (k[0] === "\0") for (let i = at(k) + 1; i < out.length && out[i][0] !== "\0"; i++) if (parent.get(out[i])) list.push(out[i]);
    return list;
  };
  const end = (k) => at(block(k).pop()) + 1;

  // What theirs doesn't name, where the menu shows it: a header above its first workspace, the rest at the end.
  for (const [p, list] of levels(out, defs)) for (const k of list) {
    if (out.includes(k)) continue;
    const kin = (k[0] === "\0" ? now.get(k) : p ? list : []).map(at).filter((i) => i >= 0);
    if (k[0] === "\0") out.splice(kin.length ? Math.min(...kin) : out.length, 0, k);
    else out.splice(p ? Math.max(at(p), ...kin) + 1 : out.length, 0, k);
  }

  const hints = new Map();
  for (const m of moved) { hints.delete(m.key); hints.set(m.key, m); } // the last one of each, in the order they came
  const nth = (k) => [...hints.keys()].indexOf(k);
  for (const [p, list] of now) {
    const free = (l) => l.filter((k) => !hints.has(k));
    const kept = common(free(was.get(p) ?? []), free(list));
    const go = list.filter((k) => !kept.has(k)).sort((a, b) => nth(a) - nth(b));
    const taken = new Map(go.map((k) => [k, block(k)]));
    for (const k of [...taken.values()].flat()) out.splice(at(k), 1);
    for (const k of go) {
      const hint = hints.get(k), i = list.indexOf(k), there = (x) => at(x) >= 0;
      const before = list.slice(0, i).reverse().find(there), next = list.slice(i + 1).find(there);
      let to;
      if (hint && hint.beside === null) to = out.length;
      else if (hint && p && hint.beside === p) to = Math.min(...list.filter(there).map(at), at(p) + 1);
      else if (hint && list.includes(hint.beside) && there(hint.beside)) to = hint.after ? end(hint.beside) : at(hint.beside);
      else to = before !== undefined ? end(before) : next !== undefined ? at(next) : p ? at(p) + 1 : out.length;
      out.splice(to, 0, ...taken.get(k));
    }
  }
  return out;
}

// One order out of three: base, what this window last had in common with the file; mine, its memory now; theirs, the
// file now. Both changes are in it, and where both changed the same thing it's mine. theirs the same as base: mine
// itself, so with nobody else writing, a save is the memory as it is.
// defs: the workspaces with their groups as they are after mine, by id (as they're loaded: ties go by it).
// moved: the drops between base and mine (movedBy()), oldest first. Without them a move is worked out from the two
// orders, which can't always tell which of two rows moved past the other.
export function merge(base, mine, theirs, defs = [], moved = []) {
  // What the file says for them: hiddenFolded isn't in it while nothing is hidden.
  const said = (o) => readOrder(orderText(o));
  if (same(said(theirs), said(base))) return mine;
  const keys = (o) => o.order.map(key);
  const names = renames(keys(base), keys(mine), defs);
  const call = (list) => once(list.map((k) => names.get(k) ?? k));
  const callFolded = (list) => once(list.map((n) => names.get(`\0${n}`)?.slice(1) ?? n));

  const order = same(base.order, mine.order) ? theirs.order : same(base.order, theirs.order) ? mine.order : orders(call(keys(base)), once(keys(mine)), call(keys(theirs)), defs, moved).map(entry);
  const one = (k) => (same(mine[k], base[k]) ? theirs[k] : mine[k]);
  const recent = one("recent"), left = one("left");
  const hiddenFolded = !theirs.hidden.length ? mine.hiddenFolded
    : base.hidden.length ? one("hiddenFolded")
    : mine.hidden.length ? mine.hiddenFolded : theirs.hiddenFolded;
  return {
    order, folded: lists(callFolded(base.folded), mine.folded, callFolded(theirs.folded)), scratchFolded: one("scratchFolded"),
    hidden: lists(base.hidden, mine.hidden, theirs.hidden), hiddenFolded, recent,
    left: Object.fromEntries(Object.entries(left ?? {}).filter(([id]) => (recent ?? []).includes(id))),
  };
}

// The file's order, or null when it says none (missing, empty, half written): that's never "everything taken out".
function orderIn(text) {
  try { const o = JSON.parse(text); return o && typeof o === "object" && !Array.isArray(o) ? readOrder(text) : null; } catch { return null; }
}

// The window's saves, one at a time. read(): the file's text, null when it isn't there; write(text, expected): refused
// (it throws) when the file isn't `expected` any more; get() and set(order): the window's memory; defs(): its workspaces.
//   onto(from, mine, defs, drop)  an ask's order, worked out from `from`, with what came into the memory since
//   begin(moved)  before a change goes into the memory, with its movedBy() if it was a drop
//   save()        after it; throws when the third try is refused too, and the next save brings the change then
//   forget()      the memory was read from the file anew: nothing waits any more
export function orderSaver({ read, write, get, set, defs }) {
  const full = (o) => ({ ...readOrder(null), ...(o ?? {}) });
  let base = null; // the memory before the changes that aren't saved yet; null: none waits
  let moved = [], last = Promise.resolve();
  // Workspaces the file named that this window hasn't read yet. Its next change cleans them out of the memory
  // (it knows no such workspace), which mustn't count as taking them out of the file.
  let young = new Set();
  const byId = (list) => [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)); // as loadDefs() reads them
  const known = (o) => ({ ...o, order: o.order.filter((e) => !young.has(e)), hidden: o.hidden.filter((id) => !young.has(id)) });

  async function bring() {
    for (let tries = 1; base; tries++) {
      const old = await read();
      const mine = full(get()), theirs = orderIn(old), had = moved.length;
      const merged = theirs ? merge(base, mine, theirs, byId(defs()), moved) : mine;
      const text = orderText(merged);
      if (old !== text) {
        try { await write(text, old); } catch (e) { if (tries >= 3) throw e; continue; }
      }
      const ids = new Set(defs().map((d) => d.id));
      for (const id of [...merged.order, ...merged.hidden]) {
        if (typeof id === "string" && !ids.has(id) && !mine.order.includes(id) && !mine.hidden.includes(id)) young.add(id);
      }
      // A change made during the write isn't in the file yet: it stays on top, and waits for its own save.
      const shown = full(get()), later = moved.slice(had);
      const waits = !same(shown, mine);
      const next = waits ? merge(mine, shown, merged, byId(defs()), later) : merged;
      if (!same(next, shown)) set(next);
      base = waits ? known(merged) : null;
      moved = later;
      return;
    }
  }

  return {
    onto(from, mine, defs, drop) {
      const cur = full(get());
      return same(full(from), cur) ? mine : merge(full(from), full(mine), cur, byId(defs), drop ? [drop] : []);
    },
    begin(drop) {
      if (!base) { base = known(full(get())); moved = []; }
      if (drop) moved.push(drop);
    },
    save() {
      const run = last.then(bring);
      last = run.catch(() => {});
      return run;
    },
    forget() { base = null; moved = []; young = new Set(); },
  };
}
