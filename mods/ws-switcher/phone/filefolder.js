// What a phone sees of a workspace's folders: `start` is where Files opens (the root, its projects, their worktrees),
// `folder` is what's in one folder, in parts. Both are plain functions over the ground (fence.js) and run in the reader.
//
// Names come only from the opened folder. git adds letters, numbers, deleted names and what it ignores, always by the
// closest repo of the folder that's open, however one got there. It gets a second: then the rows go without it, and
// `tools.tell` says when there's more.

import fs from "node:fs";
import { createHash } from "node:crypto";
import { same, holds, covers, inOf, straysAtLast } from "./fence.js";
import { withDeep } from "./git.js";

const USUAL = 500, MOST = 2000;  // rows in a part
const HEAVY = 200 * 1024;        // bytes of rows in a part: names can be long
const WAIT = 1000, START = 1700; // ms an answer waits for git
const STUCK = 5000;              // a git that takes longer is "reading" again, though there are older letters
const SEEN = 10000, NUMBERS = 2000, REPOS = 300;
const LOOK = { deep: 7, within: 10000, again: 8000, most: 60000 }; // for repos in a plain folder: how deep, ms, after how many ms again, and at most when a look takes long
const NO_LINK = 0x20000000;      // O_NOFOLLOW_ANY of macOS: no part of the path may be a link

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const under = (p, d) => p === d || p.startsWith(d === "/" ? d : `${d}/`); // of two in one form
const join = (d, n) => (d ? `${d}/${n}` : n);
const base = (p) => p.slice(p.lastIndexOf("/") + 1);
const above = (p) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
const nfc = (s) => s.normalize("NFC"); // git writes accents its own way, the disk as they were typed
const inside = (p, d) => nfc(inOf(p, d));
const no = (word, why) => Object.assign(new Error(why ?? word), { word });

// --- in memory, as long as the reader lives ---

const repos = new Map();   // ws and repo -> what git said of it
const walks = new Map();   // ws and plain folder -> { at: when, found, job }, the repos found in it
const numbers = new Map(); // what was asked -> { hash, n }
const waits = new Map();   // ws -> answers that left without all of git, and whose rest is still being read
let count = 0;             // `n` goes on from the clock, so that it's no old one after a restart

const idOf = (ground, ...more) => [ground.home, ground.ws, ...more].join("\0");
const cap = (map, most) => { for (const k of map.keys()) { if (map.size <= most) return; map.delete(k); } };
const again = (map, key, value, most) => { map.delete(key); map.set(key, value); cap(map, most); return value; };

// Forgets a workspace's names: it was switched off.
export function forget(ws) {
  for (const m of [repos, walks, numbers]) for (const k of m.keys()) if (k.split("\0")[1] === ws) m.delete(k);
}

// When the Mac last saw something there, for `seen` in a state "gone". Whoever sends a file or a row notes it.
export const seenKey = (ws, place, path) => `${ws} ${place} ${path}`;
export const saw = (seen, ws, place, path, at) => again(seen, seenKey(ws, place, path), at, SEEN);

// Something git said is new. Whoever got an answer without it hears of it, once for all that came together.
function moved(ground) {
  const w = waits.get(idOf(ground));
  if (!w?.size || w.timer) return;
  const tells = new Set(w.values());
  w.timer = setTimeout(() => { w.timer = null; for (const tell of tells) tell(ground.ws); }, 50);
}

// Waits for `work`, `ms` at most. What isn't there by then goes on, and is told of when it's new, or when the answer that
// left without it said it's still reading: that sets `whole` on what this gives back.
async function atMost(ground, work, ms, tools) {
  let timer;
  const there = await Promise.race([work.then(() => true), new Promise((r) => { timer = setTimeout(r, Math.max(0, ms), false); })]);
  clearTimeout(timer);
  const it = { whole: there };
  if (there) return it;
  const key = idOf(ground), me = Symbol(), w = waits.get(key) ?? waits.set(key, new Map()).get(key);
  w.set(me, tools.tell);
  work.finally(() => { if (!it.whole) moved(ground); w.delete(me); });
  return it;
}

// --- git ---

// What's known of a repo, and a new look at it (git.js decides whether it runs git again). folds: a folder of it is open, so
// what it ignores has to be as new as its letters.
function look(ground, repo, tools, folds = false) {
  const key = idOf(ground, repo.top);
  const e = again(repos, key, repos.get(key) ?? { letters: null, scan: null, ignored: null, subs: [], refused: false, tree: null, inner: new Map(), job: null }, REPOS);
  e.repo = repo;
  e.folds ||= folds;
  if (!e.job) {
    e.began = performance.now();
    e.job = read(e, ground, tools).catch(() => {}).finally(() => { e.job = null; });
  }
  return e;
}
async function read(e, ground, tools) {
  const s = await tools.git.status(e.repo, { ground });
  if (Boolean(s.refused) !== e.refused) { e.refused = Boolean(s.refused); moved(ground); }
  if (s.refused) return void Object.assign(e, { letters: null, scan: null, tree: null });
  if (s.letters && s.letters !== e.scan) {
    e.scan = s.letters;
    if (!sameMap(e.letters, s.letters)) { e.letters = s.letters; e.tree = null; moved(ground); }
  } else if (!s.letters || (e.ignored && !(e.folds && e.at !== s.at))) return; // a new ignored file changes no letter
  Object.assign(e, { at: s.at, folds: false });
  await aside(e, ground, tools); // after it and not beside it: one that hangs takes one of git's places, not two
}
const sameMap = (a, b) => { if (a?.size !== b.size) return false; for (const [k, v] of b) if (a.get(k) !== v) return false; return true; };

// What the repo ignores (a folder as one name), and its submodules.
async function aside(e, ground, tools) {
  const ask = ["ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "-z"];
  const [ig, mods] = await Promise.all([
    tools.git.run(e.repo, [...ask, ...(e.repo.paths?.length ? ["--", ...e.repo.paths] : [])]).then((r) => withDeep(e.repo, r, ask, undefined, undefined, tools.git.run)),
    fs.promises.lstat(`${e.repo.top}/.gitmodules`).then(() => tools.git.run(e.repo, ["config", "--file", ".gitmodules", "-z", "--get-regexp", "^submodule\\..*\\.path$"])).catch(() => null),
  ]);
  if (mods?.code === 0) { e.subs = lines(mods.out).map((l) => nfc(l.slice(l.indexOf("\n") + 1))); e.tree = null; }
  if (ig.code !== 0 || ig.cut || ig.late) return;
  const was = e.ignored;
  e.ignored = new Set(lines(ig.out).map((p) => nfc(p.replace(/\/$/, ""))));
  if (!was || was.size !== e.ignored.size || [...e.ignored].some((p) => !was.has(p))) moved(ground);
}
const lines = (out) => String(out).split("\0").filter(Boolean);

// A repo's letters by folder, made once for each status: "" and every folder with a change in it -> { n: how many files
// under it, files: name -> letter, dirs: name -> the same again }. nests: the repos inside that git names by their folder
// alone, subs: its submodules with a change. Nothing of a switched-off folder is in it.
function treeOf(e, ground) {
  const off = ground.off.filter((d) => covers(e.repo.top, d)).map((d) => inside(d, e.repo.top)), key = off.join("\0");
  if (e.tree?.key === key) return e.tree;
  const all = new Map(), t = { key, all, nests: [], subs: [], conflicts: 0 }, subs = new Set(e.subs);
  const at = (dir) => {
    let d = all.get(dir);
    if (!d) {
      const up = dir ? at(above(dir)) : null;
      all.set(dir, (d = { n: 0, up, files: new Map(), dirs: new Map() }));
      up?.dirs.set(base(dir), d);
    }
    return d;
  };
  at("");
  for (const [as, letter] of e.letters) {
    const p = nfc(as), nest = p.endsWith("/"), path = nest ? p.slice(0, -1) : p;
    if (off.length && off.some((d) => covers(d, path))) continue;
    if (nest) { t.nests.push(path); continue; }
    if (letter === "U") t.conflicts++;
    if (letter !== "D" && subs.has(path)) t.subs.push(path);
    const d = at(above(path));
    d.files.set(base(path), letter);
    d.n++;
  }
  for (const d of [...all.values()].reverse()) if (d.up) d.up.n += d.n; // a folder stands after the one it's in
  return (e.tree = t);
}

// Reads a repo, and the repos in it below `from`, until everything is there.
async function settle(ground, e, from, tools) {
  await e.job;
  if (!e.letters) return;
  const t = treeOf(e, ground);
  await Promise.all([...t.nests, ...t.subs].filter((p) => !from || under(p, from)).map(async (p) => {
    const at = join(e.repo.top, p), repo = await tools.git.repoOf(ground, at).catch(() => null), own = repo && same(repo.top, at);
    const it = own ? look(ground, repo, tools) : null;
    e.inner.set(p, it);
    if (it) await settle(ground, it, "", tools);
  }));
}
const waiting = (e) => Boolean(e.job) && performance.now() - e.began > STUCK;
// How many files under a folder of a repo aren't committed, with the repos in it. Null while one of them isn't known.
function openIn(ground, e, dir) {
  if (e.refused) return 0;
  if (!e.letters) return null;
  const t = treeOf(e, ground);
  let n = t.all.get(dir)?.n ?? 0;
  for (const [list, sub] of [[t.nests, false], [t.subs, true]]) for (const p of list) {
    if (dir && !under(p, dir)) continue;
    const it = e.inner.get(p);
    if (it === undefined) return null;
    const m = it ? openIn(ground, it, "") : 0;
    if (m === null) return null;
    n += !sub ? m : p === dir ? Math.max(1, m) : Math.max(0, m - 1); // a submodule with changes is one of its outer repo's files already
  }
  return n;
}

// The repos in a plain folder, by their real paths: the places in it, and what `find` sees in the box. Each is asked for as a
// repo again before it counts. A later look holds nobody up: until it's through, what the last one found counts.
async function reposIn(ground, o, tools) {
  const key = idOf(ground, o.at), w = again(walks, key, walks.get(key) ?? { at: null, rest: 0, found: null, job: null }, REPOS), here = ground.places.filter((p) => p.git && !p.gone && !same(p.at, o.at) && holds(o.at, p.at)).map((p) => p.at);
  if (!w.job && (w.at === null || Date.now() - w.at >= w.rest)) {
    const began = performance.now(), skip = here.flatMap((at) => [...new Set(["NFC", "NFD"].map((f) => inOf(at, o.at).normalize(f)))]).flatMap((p) => ["-o", "-path", `./${p}`.replace(/[*?[\]\\]/g, "\\$&")]); // find compares signs
    const args = [".", "-mindepth", "1", "-maxdepth", String(LOOK.deep), "(", "-name", "node_modules", ...skip, ")", "-prune", "-o", "-name", ".git", "-print0", "-prune", "-o", "-name", ".*", "-prune"];
    w.job = tools.git.box(ground, "/usr/bin/find", args, { at: o.at, within: LOOK.within }).then((r) => lines(r.out).filter((p) => p.endsWith("/.git")).map((p) => join(o.at === "/" ? "" : o.at, p.slice(2, -5))), () => []).then((l) => {
      const was = w.found;
      Object.assign(w, { at: Date.now(), rest: Math.min(LOOK.most, Math.max(LOOK.again, 3 * (performance.now() - began))), found: new Set(l), job: null });
      if (was?.size !== l.length || l.some((at) => !was.has(at))) moved(ground);
    });
  }
  if (!w.found) await w.job;
  const all = [...new Map([...[...w.found].filter((at) => !ground.off.some((d) => covers(d, at))), ...here].map((at) => [nfc(at), at])).values()];
  // One in another one is that one's, unless that is no repo: its .git leads nowhere, or it's bare with its worktrees in it.
  const around = [o.at, ...all].filter((d) => all.some((at) => !same(d, at) && holds(d, at)));
  const none = await Promise.all(around.map(async (d) => !(await tools.git.repoOf(ground, d).catch(() => null)) && !(await straysAtLast(ground, d)))), theirs = around.filter((_, i) => !none[i]);
  return all.filter((at) => !same(at, o.at) && !theirs.some((d) => !same(d, at) && holds(d, at)));
}

// Whether git stopped halfway in this folder of its own, and at what. Only from its git folder's names and two numbers.
export async function midway(git) {
  const is = (f) => fs.promises.lstat(`${git}/${f}`).then(() => true, () => false);
  const num = async (f) => {
    let h;
    try { h = await fs.promises.open(`${git}/${f}`, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK | NO_LINK); return Number.parseInt((await h.read(Buffer.alloc(16), 0, 16, 0)).buffer.toString("latin1"), 10) || undefined; }
    catch { return undefined; }
    finally { await h?.close(); }
  };
  for (const [dir, step, of] of [["rebase-merge", "msgnum", "end"], ["rebase-apply", "next", "last"]]) {
    if (!(await is(dir)) || await is(`${dir}/applying`)) continue; // applying: `git am`, no rebase
    return clean({ what: "rebase", step: await num(`${dir}/${step}`), of: await num(`${dir}/${of}`) });
  }
  for (const [file, what] of [["MERGE_HEAD", "merge"], ["CHERRY_PICK_HEAD", "cherry-pick"], ["REVERT_HEAD", "revert"], ["BISECT_LOG", "bisect"]]) if (await is(file)) return { what };
  return null;
}
const clean = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; };

// --- one folder ---

const inOrder = (a, b) => b.dir - a.dir || collator.compare(a.name, b.name) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
// Where a part ended: the last row's kind and name, so a folder that changes meanwhile loses and doubles none.
const pack = (r) => Buffer.from(`${r.dir ? "d" : "f"}:${r.name}`).toString("base64url");
function unpack(s) {
  const t = typeof s === "string" ? Buffer.from(s, "base64url").toString() : "", m = /^([df]):([^]+)$/.exec(t);
  if (!m) throw no("failed", "no such place to go on from");
  return { dir: m[1] === "d", name: m[2] };
}

// The rows of an opened folder: { rows, total, next, folded?, in_folded?, git?, state? }.
async function listing(ground, o, args, tools, ms) {
  const until = performance.now() + ms, off = new Set(ground.off.map((d) => nfc(d).toLowerCase())), mine = (n) => nfc(`${o.at === "/" ? "" : o.at}/${n}`);
  const names = (await o.rows()).filter((r) => r.name.toLowerCase() !== ".git" && !off.has(mine(r.name).toLowerCase()));
  const repo = await tools.git.repoOf(ground, o.at).catch(() => null);
  const e = repo ? look(ground, repo, tools, true) : null, here = e ? inside(o.at, repo.top) : "";

  // The places right in this folder: each has a number of its own, also one the repo around it ignores.
  const places = new Map(ground.places.filter((p) => !p.gone && !same(p.at, o.at) && same(above(p.at), o.at)).map((p) => [nfc(p.at), p])), direct = new Map();
  const without = args.without === "projects" ? new Set([...places.values()].filter((p) => p.kind === "project").map((p) => nfc(p.at))) : new Set();
  const read = async (at) => { const r = await tools.git.repoOf(ground, at).catch(() => null), it = r && same(r.top, at) ? look(ground, r, tools) : null; direct.set(nfc(at), it); if (it) await settle(ground, it, "", tools); };
  let found = Boolean(e);
  const work = Promise.all([
    e && settle(ground, e, here, tools),
    ...[...places].filter(([at]) => !without.has(at)).map(([, p]) => read(p.at)),
    // In a plain folder the repos deeper down count too.
    !e && names.some((r) => r.type === "dir") && (async () => {
      const deep = (await reposIn(ground, o, tools)).filter((at) => !places.has(nfc(at)));
      found = true;
      await Promise.all(deep.map(read));
    })(),
  ]).then(() => {});
  const wait = await atMost(ground, work, until - performance.now(), tools);
  if (!e && !names.some((r) => r.type === "dir")) found = true;

  // What a link leads to says where it stands, so all of them are looked at. Of the rest only what's sent.
  const looked = new Map();
  await each(names.filter((r) => r.type === "link"), async (r) => looked.set(r.name, await o.row(r.name)));
  const here2 = e?.letters ? treeOf(e, ground).all.get(here) : null;
  let all = names.filter((r) => !without.has(mine(r.name)) && !(r.type === "link" && !looked.get(r.name)))
    .map((r) => ({ name: r.name, link: r.type === "link", dir: r.type === "dir" || looked.get(r.name)?.kind === "dir" }));

  // What git ignores is folded away, outside git what starts with a dot. In an ignored folder nothing is.
  const parts = here.split("/"), inFolded = Boolean(e?.ignored && here && parts.some((_, i) => e.ignored.has(parts.slice(0, i + 1).join("/"))));
  const isFolded = inFolded ? () => false : e ? (r) => Boolean(e.ignored?.has(nfc(join(here, r.name)))) : (r) => r.name.startsWith(".");
  const folded = all.filter(isFolded);
  if (args.folded) all = folded;
  else {
    all = folded.length ? all.filter((r) => !isFolded(r)) : all;
    if (here2) {
      const files = new Set(), dirs = new Set();
      for (const r of names) (r.type === "dir" ? dirs : files).add(nfc(r.name));
      for (const [name, letter] of here2.files) if (!files.has(name) && (letter === "D" || (letter === "U" && !dirs.has(name)))) all.push({ name, dir: false, gone: true, letter });
      for (const [name, d] of here2.dirs) if (!dirs.has(name) && left(d)) all.push({ name, dir: true, gone: true });
    }
  }
  const from = args.from == null ? null : unpack(args.from), most = Math.min(MOST, Math.max(1, Math.trunc(Number(args.most)) || USUAL));
  const after = from ? all.filter((r) => inOrder(r, from) > 0) : all, part = firstOf(after, most), rows = new Array(part.length);
  let unsure = false;
  const numberOf = (r) => { // null: not known yet
    const at = mine(r.name);
    const own = places.has(at) ? direct.get(at) : null; // a place may be a plain folder with repos in it
    if (own === undefined) return null;
    if (own) return openIn(ground, own, "");
    if (e) return openIn(ground, e, join(here, nfc(r.name)));
    if (!found) return null;
    let n = 0;
    for (const [d, it] of direct) if (under(d, at)) { const m = it ? openIn(ground, it, "") : 0; if (m === null) return null; n += m; }
    return n;
  };
  await each(part, async (r, i) => {
    const file = !r.gone && !r.dir && !r.link ? await o.row(r.name) : looked.get(r.name) ?? null;
    if (!r.gone && !r.dir && !file) return; // gone since it was listed
    const kind = r.gone ? (r.dir ? "dir" : "file") : file?.kind ?? "dir", place = kind === "dir" && !r.gone ? ground.places.find((p) => !p.gone && same(p.at, (r.link ? file?.at : mine(r.name)) ?? "")) : null;
    const letter = r.letter ?? (r.dir && !r.link && here2?.files.get(nfc(r.name)) === "D" ? undefined : here2?.files.get(nfc(r.name)));
    const open = r.dir && !r.link ? numberOf(r) : 0;
    if (open === null) unsure = true;
    const lock = kind !== "dir" && (tools.secret.isSecretName(mine(r.name)) || Boolean(r.link && file?.at && tools.secret.isSecretName(file.at)));
    rows[i] = clean({
      name: r.name, kind, link: r.link || undefined, leads: file?.leads,
      size: kind === "file" && !r.gone ? Number(file.size) : undefined, saved: kind === "file" && !r.gone ? Math.round(Number(file.saved)) : undefined,
      letter: kind === "dir" && !r.link ? undefined : letter, open: open || undefined, gone: r.gone, secret: lock || undefined, place: place?.key, branch: place?.branch || undefined,
    });
  });
  let bytes = 0, end = 0;
  while (end < part.length && (!bytes || bytes < HEAVY)) bytes += Buffer.byteLength(JSON.stringify(rows[end++] ?? ""));
  const sent = rows.slice(0, end).filter(Boolean), now = tools.now();
  for (const r of sent) if (!r.gone) { saw(tools.seen, ground.ws, o.place, join(o.path, r.name), now); if (r.place && !r.link) saw(tools.seen, ground.ws, r.place, "", now); }

  const reading = e ? !e.refused && (!e.letters || !e.ignored || waiting(e)) : false;
  // A folder whose repo hasn't said yet whose it is was left out: then the rows aren't whole either.
  const state = o.late?.().length ? "reading" : e?.refused ? "unreadable" : reading || unsure || [...direct.values()].some((it) => it && waiting(it)) ? "reading" : undefined;
  wait.whole = state !== "reading";
  const stands = e && !e.refused ? await midway(repo.git) : null;
  if (stands && e.letters) stands.conflicts = treeOf(e, ground).conflicts;
  return clean({
    state, in_folded: inFolded || undefined, rows: sent, total: all.length, next: end < after.length ? pack(part[end - 1]) : null,
    git: e && !e.refused ? clean({ branch: repo.branch || undefined, commit: repo.branch ? undefined : repo.commit || undefined, midway: stands ?? undefined }) : undefined,
    folded: !args.folded && folded.length ? { count: folded.length, why: e ? "ignored" : "dot" } : undefined,
  });
}
// Whether a folder that isn't there any more was deleted, or only never listed yet.
const left = (d) => [...d.files.values()].includes("D") || [...d.dirs.values()].some(left);
// The first k as if all were sorted. Of many, only those before a guard taken from a sample are: comparing names as people
// read them is what costs in a folder of 50,000.
function firstOf(list, k) {
  const N = 200, by = (l) => [...l].sort(inOrder).slice(0, k);
  if (list.length <= 4 * k) return by(list);
  const some = Array.from({ length: N }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / N)]).sort(inOrder), guard = some[Math.min(N - 1, Math.ceil((1.5 * N * k) / list.length) + 3)];
  const near = list.filter((r) => inOrder(r, guard) <= 0);
  return by(near.length >= k ? near : list);
}
// fn over all of them, 32 at once.
async function each(list, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(32, list.length) }, async () => { while (i < list.length) { const k = i++; await fn(list[k], k); } }));
}

// An answer's number. It's another one as soon as the answer to the same question would differ.
function numbered(ground, asked, since, answer, tools) {
  const key = idOf(ground, JSON.stringify(asked)), hash = createHash("sha1").update(JSON.stringify(answer)).digest("base64"), had = numbers.get(key), at = tools.now();
  count ||= Math.floor(Date.now() / 1000) - 1.7e9;
  const n = again(numbers, key, had?.hash === hash ? had : { hash, n: ++count }, NUMBERS).n;
  return since != null && since === n ? { n, at, same: true } : { n, at, ...answer };
}

// When it was last there. Never for something in a switched-off folder: that would say it's there.
export function seenAt(ground, seen, place, path) {
  const p = ground.places.find((x) => x.key === place), at = p && (path ? `${p.at}/${path}` : p.at);
  return at && !ground.off.some((d) => covers(d, at)) ? seen?.get(seenKey(ground.ws, place, path)) : undefined;
}
// What isn't a folder that opens.
function closed(ground, args, s, tools) {
  const a = { place: s.place ?? args.place, path: s.path ?? args.path, state: s.state };
  if (s.state !== "gone") return a;
  return clean({ ...a, tree: s.tree || undefined, up: s.up, seen: seenAt(ground, tools.seen, a.place, a.path) });
}
const denied = (e) => e?.code === "EPERM" || e?.code === "EACCES";

// `files_in`
export async function folder(ground, args, tools) {
  const o = await tools.open(ground, args.place, args.path, { dir: true });
  if (o.state) return closed(ground, args, o, tools);
  try {
    const l = await listing(ground, o, args, tools, WAIT), { place, path, up } = o;
    saw(tools.seen, ground.ws, place, path, tools.now());
    const asked = ["files_in", place, path, args.folded === true, args.from ?? null, args.most ?? USUAL, args.without ?? null];
    return numbered(ground, asked, args.since, { place, path, up, ...l }, tools);
  } catch (e) {
    if (denied(e)) return { place: o.place, path: o.path, state: "denied" };
    throw e;
  } finally { await o.h.close().catch(() => {}); }
}

// --- where Files opens ---

// When a worktree was last touched: its last commit or a change to what's staged, whatever came later. Only times of
// git's own files. git is asked only when none of them says when the commit was.
async function touched(ground, p, repo, tools) {
  const git = p.git ?? repo?.git, common = repo?.common ?? (git && git.replace(/\/worktrees\/[^/]+$/, ""));
  if (!git) return undefined;
  const time = (f) => fs.promises.lstat(f).then((s) => Math.round(s.mtimeMs), () => 0), safe = p.branch && !p.branch.split("/").includes("..");
  const [index, ref, log] = await Promise.all([time(`${git}/index`), safe ? time(`${common}/refs/heads/${p.branch}`) : 0, time(`${git}/logs/HEAD`)]);
  let commit = ref || log;
  if (!commit && repo) { const r = await tools.git.run(repo, ["log", "-1", "--format=%ct"]).catch(() => null); commit = r?.code === 0 ? Number(String(r.out).trim()) * 1000 || 0 : 0; }
  return Math.max(index, commit) || undefined;
}

// `files`
export async function start(ground, args, tools) {
  const until = performance.now() + START, places = [...new Map(ground.places.map((p) => [p.key, p])).values()]; // a root that's listed as a project is the root
  const root = places.find((p) => p.kind === "root" && !p.gone), projects = places.filter((p) => p.kind === "project" && p.key !== root?.key), trees = places.filter((p) => p.kind === "tree");
  const known = new Map(), times = new Map();
  const work = Promise.all(places.filter((p) => p !== root || !p.gone).map(async (p) => {
    const repo = p.gone ? null : await tools.git.repoOf(ground, p.at).catch(() => null), e = repo ? look(ground, repo, tools) : null;
    if (!p.gone) known.set(p.key, { repo, e });
    if (p.kind === "tree") times.set(p.key, await touched(ground, p, repo, tools));
    if (e) await e.job;
  })).then(() => {});
  const o = root ? await tools.open(ground, root.key, "", { dir: true }) : null;
  let rest = null;
  if (o && !o.state) {
    try { rest = await listing(ground, o, { without: "projects" }, tools, Math.min(WAIT, until - performance.now())); }
    catch (e) { if (!denied(e)) throw e; rest = { rows: [], total: 0, next: null, state: "denied" }; }
    finally { await o.h.close().catch(() => {}); }
  }
  const wait = await atMost(ground, work, until - performance.now(), tools);

  let reading = rest?.state === "reading";
  const line = (p) => {
    const k = known.get(p.key), who = { place: p.key, name: p.name }, on = p.branch ? { branch: p.branch } : p.commit ? { commit: p.commit } : {};
    if (p.gone) return { ...who, ...(p.kind === "tree" ? on : {}), state: "gone" };
    if (k && !k.repo) return { ...who, state: "no_git" };
    if (k?.e.refused) return { ...who, state: "unreadable" };
    let open;
    if (k?.e.letters) { // as Changes counts them: a repo inside is one
      const t = treeOf(k.e, ground), dir = inside(p.at, k.repo.top);
      open = (t.all.get(dir)?.n ?? 0) + t.nests.filter((n) => !dir || under(n, dir)).length;
    }
    const late = !k?.e.letters || waiting(k.e);
    if (late) reading = true;
    return clean({ ...who, ...on, open: open || undefined, state: late ? "reading" : undefined });
  };
  const treesOf = (p) => trees.filter((t) => t.of === p.key).map((t) => clean({ ...line(t), at: times.get(t.key) })).sort((a, b) => (b.at ?? 0) - (a.at ?? 0) || collator.compare(a.name, b.name) || (a.name < b.name ? -1 : 1));
  const whole = (p) => ({ ...line(p), trees: treesOf(p) });
  const there = o && !o.state, answer = { ...(there ? { root: whole(root) } : { none: "no_root" }), projects: projects.map(whole) };
  if (there) answer.rest = clean({ rows: rest.rows, total: rest.total, next: rest.next, folded: rest.folded, state: rest.state === "denied" ? "denied" : undefined });
  if (reading) answer.state = "reading";
  wait.whole = !reading;
  if (there) for (const p of [root, ...projects, ...trees]) if (!p.gone) saw(tools.seen, ground.ws, p.key, "", tools.now());
  return numbered(ground, ["files"], args.since, answer, tools);
}
