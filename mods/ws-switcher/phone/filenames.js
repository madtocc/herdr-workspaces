// The names of a workspace's files, for the search and for paths that are only a name: git's own list in each repo, and
// `find` around the repos in a plain folder. They're kept in memory, in the reader, for 10 minutes after the last question.
// Nothing here says that a file may be opened: whoever sends a name on opens it first (filefind.js, filelead.js).
//
// A repo that hasn't said yet whose folders are whose is waited for, and the others' names are there meanwhile. When that
// takes too long the names aren't whole, and each question hears so (`late`) until they are. After a second reading that ends
// in the same doubt nobody waits any more: what's there is told, and that some are missing (`missing`).

import fs from "node:fs";
import { normalizePath, relFromRoot } from "../filesfacts.js";
import { isBareAt, isGitFolder, isDark, leadsTo, same, holds, covers, inOf, strays, straysAtLast, groundAt, LONG } from "./fence.js";
import { withDeep } from "./git.js";
import { under } from "./homes.js";

export const MOST = 200000; // names of one workspace
const OLD = 10000;          // ms after which a question starts a new reading
const WAIT = 700;           // ms a question waits for that reading
const KEEP = 600000;        // ms without a question after which the names go
const AT_ONCE = 4;          // lists read at the same time
const RUN = 20000;          // ms one list may take. The others are there long before
const TELL = 1000;          // ms between two nudges while the names are read for the first time

const join = (...parts) => parts.filter(Boolean).join("/");
// The number of a line or of a sign in it as it goes to a phone: somebody may have written twenty digits.
export const numberOf = (n) => (n ? Math.min(n, 2 ** 31 - 1) : n);
// Two spellings of one name on this Mac's disk: any letter case, and an accent as one sign or as two.
export const fold = (p) => p.normalize("NFC").toLowerCase();
const nfc = (p) => (/[^\0-\x7f]/.test(p) ? p.normalize("NFC") : p);
const folders = (p) => p.split("/").filter(Boolean).length;
const closer = (a, b) => folders(b.at) - folders(a.at);
const forms = (p) => [...new Set([p, p.normalize("NFC"), p.normalize("NFD")])];
// A path without its first n folders.
const without = (p, n) => { let i = 0; for (; n > 0 && i >= 0; n--) i = p.indexOf("/", i) + 1 || -1; return i < 0 ? "" : p.slice(i); };
// The part of a full path below a folder, as it's written, or null. The two may have an accent in another form.
export function relIn(dir, at) {
  const rel = relFromRoot(nfc(dir), nfc(at));
  return rel ? normalizePath(at).split("/").slice(-rel.split("/").length).join("/") : rel;
}
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
// In small letters, each at its place: one whose small letter is longer stays, or it would move the letters behind it.
const lower = (s) => { const low = s.toLowerCase(); return low.length === s.length ? low : Array.from(s, (c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join(""); };

export const treeOf = (ground, key) => ground.places.find((p) => p.key === key && p.kind === "tree") ?? null;
// The place a full path is in, the closest one, as it's written: { p, path }, or null. gone: also one whose folder is gone.
export function placeOf(ground, at, gone = false) {
  let best = null;
  for (const p of ground.places) {
    if (p.gone && !gone) continue;
    const path = relIn(p.at, at);
    if (path !== null && (!best || closer(p, best.p) < 0)) best = { p, path };
  }
  return best;
}

// What a project is called in front of its files, as Open file writes it: nothing when there's only one folder, and with its
// parent's name when two are called the same (openfacts.js pickRoots, buildItems).
export function titles(ground) {
  const mine = ground.places.filter((p) => p.kind !== "tree" && !p.gone), out = new Map();
  for (const p of mine) {
    const twin = mine.some((o) => o !== p && o.name === p.name);
    out.set(p.key, mine.length < 2 ? "" : twin ? p.at.split("/").filter(Boolean).slice(-2).join("/") : p.name);
  }
  for (const p of ground.places) if (p.kind === "tree") out.set(p.key, out.get(p.of) ?? (mine.length ? p.name : ""));
  for (const [k, t] of out) out.set(k, nfc(t)); // as the names are, or its length would be another one
  return out;
}

// Whether a path lies in one of these folders, by the folders on its way: there may be 100,000 paths and hundreds of folders.
function lieIn(dirs) {
  const all = new Set(dirs);
  return (p) => { if (all.size) for (let i = p.indexOf("/"); i > 0; i = p.indexOf("/", i + 1)) if (all.has(p.slice(0, i))) return true; return false; };
}
// One run of git says it all: "? <new>", "H <mode> <sha> 0\t<in the index>", the same with "R" right after it when it was
// deleted, and once for each side of a conflict. "S": left out of a sparse checkout, and there all the same (partly()). inner: the repos inside, which git names as one entry.
// not: folders in it that are repos git didn't take for one (hidden()).
function gitNames(text, not = []) {
  const names = [], inner = [...not], hid = lieIn(not);
  for (const e of text.split("\0")) {
    if (e[0] === "?") { const p = e.slice(2); if (p.endsWith("/")) inner.push(p.slice(0, -1)); else if (p && !hid(p)) names.push(p); continue; }
    const tab = e.indexOf("\t");
    if (tab < 0) continue;
    const p = e.slice(tab + 1);
    if (e[0] === "R") { if (names.at(-1) === p) names.pop(); }
    else if (e.startsWith("160000", 2)) { if (inner.at(-1) !== p) inner.push(p); }
    else if (names.at(-1) !== p) names.push(p);
  }
  return { names, inner };
}
// In a sparse checkout git names all that's left out as well, often most of the repo. Of those only what's on the disk stays:
// looked for from the top, so a folder that isn't there is looked for once, whatever was in it, and none through a link.
async function partly(text, base) {
  if (!/(^|\0)S /.test(text)) return text;
  const all = text.split("\0"), left = (e) => (e[0] === "S" && e[1] === " " ? e.slice(e.indexOf("\t") + 1) : null), dirs = new Map(), up = (p) => p.slice(0, Math.max(0, p.lastIndexOf("/")));
  const inside = (dir) => { // what's in a folder: name -> whether it's one itself
    let d = dirs.get(dir);
    if (!d) dirs.set(dir, (d = (async () => (dir && !(await inside(up(dir))).get(fold(dir.slice(dir.lastIndexOf("/") + 1))) ? new Map() : new Map((await fs.promises.readdir(dir ? `${base}/${dir}` : base, { withFileTypes: true }).catch(() => [])).map((e) => [fold(e.name), e.isDirectory()]))))()));
    return d;
  };
  const has = new Map(await eachOf([...new Set(all.map(left).filter((p) => p !== null).map(up))], async (d) => [d, await inside(d)], 32));
  return all.filter((e) => { const p = left(e); return p === null || has.get(up(p)).has(fold(p.slice(p.lastIndexOf("/") + 1))); }).join("\0");
}
// A repo inside whose git folder the box keeps git from reading, a switched-off workspace's: git takes it for a plain folder
// and names all that's in it as new. Its own .git says what it is. every: also one of whose files git names only those that the
// repo around has as well.
const nameIn = (e) => (e[0] === "?" ? e.slice(2) : e.slice(e.indexOf("\t") + 1));
async function hidden(text, base, every = false) {
  const dirs = new Set();
  for (const e of text.split("\0")) if (e[0] === "?" || every) { const p = nameIn(e); for (let i = p.lastIndexOf("/"); i > 0; i = p.lastIndexOf("/", i - 1)) { const d = p.slice(0, i); if (dirs.has(d)) break; dirs.add(d); } }
  const all = [...dirs], has = await eachOf(all, (d) => fs.promises.lstat(`${base}/${d}/.git`).then(() => true, () => false), 32);
  return all.filter((_, i) => has[i]);
}
// A list without what's in a git folder that lies apart under a name of its own: it's git's, and never opens. A repo names it only
// among the new ones.
async function withoutGits(text, base, repo) {
  if (!text.includes("/HEAD\0")) return text;
  const all = text.split("\0"), of = (e) => (repo ? (e[0] === "?" ? e.slice(2) : "") : e.slice(base.length + 1)), heads = all.map(of).filter((p) => p.endsWith("/HEAD")).map((p) => p.slice(0, -5));
  const is = await eachOf(heads, (d) => isGitFolder(`${base}/${d}`)), inOne = lieIn(heads.filter((_, i) => is[i]));
  return is.some(Boolean) ? all.filter((e) => !inOne(of(e))).join("\0") : text;
}
const there = (at) => fs.promises.lstat(at).then(() => true, (e) => e.code !== "ENOENT" && e.code !== "ENOTDIR");
// find names a repo inside by its .git, and what's in that repo as well.
function plainNames(text, base) {
  const all = text.split("\0").filter(Boolean).map((p) => p.slice(base.length + 1)), inner = [];
  for (const p of all) if (p.endsWith("/.git")) inner.push(p.slice(0, -5));
  const hid = lieIn(inner);
  return { names: all.filter((p) => p !== ".git" && !p.endsWith("/.git") && !hid(p)), inner };
}
const GIT = ["ls-files", "-z", "-s", "-t", "-c", "-o", "-d", "--exclude-standard", "--full-name"];
const NEW = ["ls-files", "-z", "-t", "-o", "--exclude-standard", "--full-name"]; // of these the new ones alone
const glob = (p) => p.replace(/[\\*?[\]]/g, "\\$&");
// No dot names and no node_modules, as openfacts.js PLAIN_SH, and nothing of the folders in `not`, by their paths below base,
// nor in `off`, also in other capitals. find compares signs, so each accent form is said.
const findIn = (base, not, off) => [base, "-mindepth", "1", "(", "-name", ".git", "-print0", "-o", "-name", ".*", "-o", "-name", "node_modules", ...[["-path", not], ["-ipath", off]].flatMap(([how, l]) => l.flatMap(forms).flatMap((d) => ["-o", how, glob(`${base}/${d}`)])), ")", "-prune", "-o", "!", "-type", "d", "-print0"];

export class Names {
  constructor(ws) { Object.assign(this, { ws, lists: new Map(), views: new Map(), version: 0, n: 0, at: 0, whole: false, reading: null, said: false, told: 0, job: null, idle: null, dead: false, sign: "", letters: new Map(), vain: null, twice: false, late: false, missing: false, doubt: "" }); }

  // Which folders the names are of. A branch or a commit doesn't change that.
  signOf(ground) { return JSON.stringify([ground.places.map((p) => [p.key, p.kind, p.at, p.of, p.name, p.gone]), ground.off, ground.dark]); }

  // Names that are 10 seconds old at most, or a reading that has begun. ms: how long to wait for it. Answers whether it goes
  // on still. Then the phone is told so, and hears when it's over. quiet: nobody waits for them yet.
  async fresh(ground, tools, ms = WAIT, quiet = false) {
    this.begin(ground, tools, quiet);
    if (this.reading) await Promise.race([this.reading, wait(ms)]);
    if (this.reading) this.said = true;
    return Boolean(this.reading) || this.late;
  }
  // Read before anybody asks for one, when there are none: a phone opened Files, and the first search is to find them there.
  ahead(ground, tools) { if (!this.whole && !this.reading) this.begin(ground, tools, true); }
  // That phone left. A reading that a question waits for goes on.
  leave() { if (this.job?.quiet) { this.job.end(); Object.assign(this, { job: null, reading: null, said: false }); } }
  begin(ground, tools, quiet) {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => drop(this.ws), KEEP);
    this.idle.unref?.();
    if (this.reading && this.job.quiet && !quiet) { this.job.quiet = false; tools.git.wake(); }
    const sign = this.signOf(ground);
    if (!this.reading && (!this.whole || this.late || sign !== this.sign || !(Math.abs(tools.now() - this.at) < OLD))) {
      const stop = new AbortController(), job = { quiet, late: new Set(), signal: stop.signal, end: () => stop.abort() };
      Object.assign(this, { sign, job });
      this.reading = this.read(ground, tools, job).catch(() => {}).then(() => {
        if (this.job !== job) return; // it was left
        this.reading = null;
        this.at = tools.now();
        this.whole = true;
        const doubt = [...job.late].sort().join("\n"); // the folders it isn't known of whose they are
        Object.assign(this, { missing: doubt !== "", late: doubt !== "" && !(doubt === this.doubt && sign === this.doubted), doubt, doubted: sign });
        if (this.twice) Object.assign(this, { twice: false, vain: this.version });
        this.tell(tools);
      });
    }
  }
  // Too many of them don't open: the next question reads them anew, once for these names. vain: the version that's as new as it gets.
  again() { Object.assign(this, { at: -Infinity, twice: true }); }
  tell(tools) {
    if (!this.said || this.dead) return;
    Object.assign(this, { said: false, told: tools.now() });
    tools.tell(this.ws);
  }

  // Every list once. The first time each is taken as it comes, later all at the end, so that nothing is missing meanwhile.
  async read(ground, tools, job) {
    const next = new Map(), live = ground.places.filter((p) => !p.gone), taken = new Set(live.map((p) => fold(p.at))), first = !this.whole;
    let free = AT_ONCE;
    const queue = [];
    const turn = async (fn) => {
      if (free > 0) free--; else await new Promise((r) => queue.push(r));
      try { return await fn(); } finally { const go = queue.shift(); if (go) go(); else free++; }
    };
    const put = (key, list) => {
      const had = this.lists.get(key);
      if (!list && !had) return;
      next.set(key, !list || (had && had.text === list.text && had.cut === list.cut && String(had.not) === String(list.not)) ? had : list);
      if (!first || job.signal.aborted) return;
      this.lists.set(key, next.get(key));
      this.version++;
      this.n = Math.max(this.n + 1, tools.now());
      if (tools.now() - this.told >= TELL) this.tell(tools);
    };
    const off = (at) => ground.off.some((d) => covers(d, at));
    // Whether it's known whose this folder is, by all the .git files on the way to it.
    const known = async (at) => { if (!ground.dark.length || (await groundAt(ground, at, LONG))) return true; if (await there(at)) job.late.add(at); return false; };
    const list = async (base, repo) => {
      const key = nfc(base);
      if (next.has(key)) return;
      next.set(key, null); // it's being read
      if (!repo && (await isGitFolder(base))) return put(key, { base, repo, text: "", not: [], cut: false }); // all in it is git's
      const apart = (l, has) => l.filter((d) => !same(d, base) && has(base, d)).map((d) => inOf(d, base));
      const store = !repo && (await isBareAt(base)) ? [(await leadsTo(base).catch(() => null))?.to].filter((d) => d && holds(base, d)) : []; // a bare repo's own files, whatever their folder is called
      const r = await turn(() => (job.signal.aborted ? null : repo ? tools.git.run(repo, [...GIT, ...(repo.paths.length ? ["--", ...repo.paths] : [])], { within: RUN, job }).then((l) => withDeep(repo, l, NEW, { within: RUN, job }, undefined, tools.git.run)) : tools.git.box(ground, "/usr/bin/find", findIn(base, apart([...live.map((p) => p.at), ...store], holds), apart(ground.off, covers)), { at: base, within: RUN, job }))).catch(() => null);
      next.delete(key);
      // find ends with 1 when it wasn't let into a folder; what it said counts all the same.
      if (!r || r.late || (r.code !== 0 && !r.cut && (repo || r.code !== 1))) return put(key, null);
      let text = r.out.toString("utf8");
      if (r.cut) text = text.slice(0, text.lastIndexOf("\0") + 1);
      if (repo) text = await partly(text, base);
      text = await withoutGits(text, base, Boolean(repo));
      let not = repo ? await hidden(text, base) : [];
      // Of a switched-off one's worktree not even that there's something new, or that a file the repo around has too is there: it
      // would move the list's number. Nor is a repo in there one.
      const tied = repo ? (ground.dark.length ? await hidden(text, base, true) : []) : text.split("\0").filter((p) => p.endsWith("/.git") && p.length > base.length + 5).map((p) => p.slice(base.length + 1, -5));
      const whose = await eachOf(tied, (d) => strays(ground, `${base}/${d}`)), all = text, folders = not;
      for (;;) {
        const theirs = tied.filter((_, i) => whose[i]), inOne = lieIn(theirs), late = tied.map((_, i) => i).filter((i) => whose[i]?.late);
        text = theirs.length ? all.split("\0").filter((e) => !inOne(repo ? nameIn(e) : e.slice(base.length + 1))).join("\0") : all;
        not = repo ? folders.filter((d) => !inOne(`${d}/`)) : folders;
        put(key, { base, repo, text, not, cut: Boolean(r.cut) });
        if (!late.length || job.signal.aborted) break;
        await eachOf(late, async (i) => { const s = await straysAtLast(ground, `${base}/${tied[i]}`); whose[i] = s === false ? false : true; if (s.late) job.late.add(`${base}/${tied[i]}`); });
      }
      // A repo inside is listed as its own, by its own rules. One that has a place of its own is on its way already.
      const { inner } = repo ? gitNames(text, not) : plainNames(text, base);
      await Promise.all(inner.map(async (rel) => {
        const at = `${base}/${rel}`;
        if (taken.has(fold(at)) || off(at)) return;
        taken.add(fold(at));
        // None: a switched-off workspace's, or a plain folder whose .git leads to no repo of its own. Another folder's: a
        // submodule that was never fetched.
        if (!(await known(at))) return;
        const its = await tools.git.repoOf(ground, at).catch(() => null);
        if (its ? fold(its.top) === fold(at) : !(await straysAtLast(ground, at))) await list(at, its);
      }));
    };
    // Each place by itself, so that one whose repo takes long holds up no other.
    const repos = new Map(), byTop = new Map(), runs = new Map();
    if (first) this.repos = repos;
    const begin = async (p) => {
      if (!(await known(p.at))) return;
      const repo = await tools.git.repoOf(ground, p.at).catch(() => null);
      // One whose .git leads nowhere is a plain folder, as Open file takes it.
      repos.set(p.key, repo?.git ? { repo, part: nfc(relIn(repo.top, p.at) ?? "") } : { repo: null, part: "", bare: await isBareAt(p.at) });
      const { repo: its } = repos.get(p.key);
      if (p.kind === "tree") {
        // After its project: only what the project doesn't have is told of it.
        await runs.get(p.of);
        await byTop.get(nfc(repos.get(p.of)?.repo?.top ?? ""));
        if (its && !job.signal.aborted) await list(its.top, its);
        return;
      }
      if (job.signal.aborted) return;
      const run = list(its ? its.top : p.at, its);
      if (its && !byTop.has(nfc(its.top))) byTop.set(nfc(its.top), run); // the first is the one that reads
      await run;
    };
    for (const p of [...live].sort((a, b) => Number(a.kind === "tree") - Number(b.kind === "tree"))) runs.set(p.key, begin(p));
    await Promise.all(runs.values());
    if (job.signal.aborted) return;
    this.repos = repos;
    for (const [k, v] of next) if (!v) next.delete(k);
    const asBefore = next.size === this.lists.size && [...next].every(([k, v]) => this.lists.get(k) === v);
    if (asBefore) return;
    this.lists = next;
    this.version++;
    this.n = Math.max(this.n + 1, tools.now());
  }

  // The names as the search takes them, by the ground as it is now: what isn't in it any more, or is switched off, is in no
  // row and no number, also before it was read again. near: the place that's open. In a worktree its own copies stand in for
  // the project's. Answers { items: [{ path (shown and searched), low, nameAt, first, g }], cut }.
  list(ground, near = null) {
    const tree = near && treeOf(ground, near) ? near : "", key = `${this.version} ${this.signOf(ground)} ${tree}`;
    let v = this.views.get(tree);
    if (v?.key !== key) {
      v = { key, ...this.build(ground, tree) };
      this.views.delete(tree);
      this.views.set(tree, v);
      if (this.views.size > 2) this.views.delete(this.views.keys().next().value);
    }
    for (const g of v.groups) g.p = ground.places.find((p) => p.key === g.p.key) ?? g.p; // its branch as it is now
    if (v.near !== near) { v.near = near; for (const it of v.items) it.first = it.g.p.key === near; }
    return v;
  }

  build(ground, near) {
    const names = titles(ground), live = ground.places.filter((p) => !p.gone), byKey = new Map(live.map((p) => [p.key, p]));
    // Herdr's own folder of any workspace opens by kind and never as a file.
    const kept = [ground.kept?.dir, ground.kept?.dir?.replace(/\/[^/]*$/, ""), `${ground.home}/.herdr/workspaces`].filter(Boolean), dark = [...ground.off, ...kept];
    const closest = (at) => live.filter((p) => holds(p.at, at)).sort(closer)[0] ?? null;
    const items = [], groups = [];
    let cut = false;
    // One list's names, each with the closest place's group. add(g, rel) takes it, rel as it's written in the group's folder.
    const each = (l, take) => {
      const outer = closest(l.base), inside = (d) => covers(l.base, d) && folders(d) > folders(l.base);
      if (outer && dark.some((d) => covers(d, l.base) && folders(d) >= folders(outer.at))) return;
      const group = (p, from) => ({ p, l, from, dir: holds(l.base, p.at) ? "" : inOf(l.base, p.at) }); // from: folders of its names that lead to the place
      const base = outer && group(outer, 0);
      const deeper = [...live.filter((p) => inside(p.at)).map((p) => ({ g: group(p, folders(p.at) - folders(l.base)), at: p.at })), ...dark.filter(inside).map((d) => ({ g: null, at: d }))]
        .map((x) => ({ ...x, rel: fold(inOf(x.at, l.base)) })).sort((a, b) => b.rel.length - a.rel.length || Number(a.g !== null) - Number(b.g !== null));
      const { names: all } = l.repo ? gitNames(l.text, l.not) : plainNames(l.text, l.base);
      for (const rel of all) {
        if (twice.get(l)?.has(nfc(rel))) continue;
        let g = base;
        if (deeper.length) { const low = fold(rel), d = deeper.find((x) => under(low, x.rel)); if (d) g = d.g; }
        if (g) take(g, g.from ? without(rel, g.from) : rel, rel);
      }
    };
    // Names that a repo has in its index and that a repo in it has too are told once, by the one around: git names a repo inside
    // only when something in it is new, and that may be a switched-off one's. list -> names, from its base
    const twice = new Map(), gits = [...this.lists.values()].filter((l) => l?.repo);
    for (const l of gits) {
      const within = gits.filter((x) => !same(x.base, l.base) && holds(l.base, x.base)).map((x) => ({ x, pre: `${nfc(inOf(x.base, l.base))}/` }));
      if (within.length) for (const n of gitNames(l.text, l.not).names) for (const { x, pre } of within) { const p = nfc(n); if (p.startsWith(pre)) (twice.get(x) ?? twice.set(x, new Set()).get(x)).add(p.slice(pre.length)); }
    }
    const add = (g, title, rel) => {
      if (items.length >= MOST) { cut = true; return; }
      const path = nfc(join(title, rel));
      items.push({ path, low: lower(path), nameAt: path.lastIndexOf("/") + 1, first: false, g });
    };
    // A place's folder in its repo, "" for the repo itself: where a worktree has the same file.
    const topOf = (p) => { const r = this.repos?.get(p?.key); return r?.repo ? { top: nfc(r.repo.top), part: r.part } : null; };
    const lists = [...this.lists.values()].filter((l) => l && !(l.repo && ground.dark && [l.repo.git, l.repo.common].some((d) => isDark(ground, d)))), of = (l) => closest(l.base);
    const trees = new Map(live.filter((p) => p.kind === "tree").map((p) => [p.key, []])), mains = [];
    for (const l of lists) { if (l.cut) cut = true; const p = of(l); if (p?.kind === "tree") trees.get(p.key).push(l); else mains.push(l); }

    // The worktree that's open first: all of it.
    const own = new Set(), openTree = near ? byKey.get(near) : null, openTop = topOf(byKey.get(openTree?.of));
    const treeItems = (p, full) => {
      const main = byKey.get(p.of), t = topOf(main), title = names.get(p.key), has = full || !t ? null : have.get(t.top);
      // Without the project's list nobody knows what only the worktree has. A bare one has no files.
      if (!full && main && !this.repos?.get(main.key)?.bare && !(t && lists.some((l) => l.repo && same(l.base, t.top)))) return;
      const cache = new Map();
      for (const l of trees.get(p.key) ?? []) each(l, (g, rel) => {
        if (g.p !== p) return;
        const path = nfc(join(g.dir, rel));
        if (full) own.add(path);
        else if (has?.has(path)) return;
        // In a repo of which only a folder is the project, the rest isn't the project's.
        let shown = path;
        const part = t?.part ?? "";
        if (part) { if (path.startsWith(`${part}/`)) shown = path.slice(part.length + 1); else if (!full) return; }
        let k = cache.get(g), side = shown === path ? 0 : 1;
        if (!k) cache.set(g, (k = []));
        const head = side || !part ? title : nfc(p.name);
        if (!k[side]) groups.push((k[side] = { p, l, add: side ? part : "", cut: head ? head.length + 1 : 0 }));
        add(k[side], head, shown);
      });
    };
    const have = new Map(); // the top of a repo -> the paths in it that a project has
    for (const p of live) if (p.kind === "tree") { const t = topOf(byKey.get(p.of)); if (t) have.set(t.top, new Set()); }
    if (openTree) treeItems(openTree, true);
    const order = new Map(live.map((p, i) => [p.key, i]));
    for (const l of mains.sort((a, b) => (order.get(of(a)?.key) ?? 0) - (order.get(of(b)?.key) ?? 0))) {
      const cache = new Map(), tops = [...have].filter(([t]) => holds(t, l.base)).map(([t, set]) => ({ t, set, pre: same(l.base, t) ? "" : `${inOf(l.base, t)}/` }));
      each(l, (g, rel, whole) => {
        for (const x of tops) { const at = nfc(x.pre + whole); x.set.add(at); if (openTop?.top === x.t && own.has(at)) return; }
        let k = cache.get(g);
        const title = names.get(g.p.key);
        if (!k) { cache.set(g, (k = { p: g.p, l, add: "", cut: title ? title.length + 1 : 0 })); groups.push(k); }
        add(k, title, join(g.dir, rel));
      });
    }
    for (const p of live) if (p.kind === "tree" && p !== openTree) treeItems(p, false);
    return { items, groups, cut, near: null, index: null };
  }

  // The names that end in what's written: a file's name, or some of its folders with it. Any letter case; those written
  // exactly so go before the others.
  ending(view, written) {
    if (!view.index) {
      view.index = new Map();
      for (const it of view.items) { const k = fold(it.path.slice(it.nameAt)), had = view.index.get(k); if (had) had.push(it); else view.index.set(k, [it]); }
    }
    const want = nfc(written), low = fold(want), all = (view.index.get(low.slice(low.lastIndexOf("/") + 1)) ?? []).filter((it) => { const p = fold(it.path); return p === low || p.endsWith(`/${low}`); });
    const exact = all.filter((it) => it.path === want || it.path.endsWith(`/${want}`));
    return exact.length ? exact : all;
  }
}
// A name's path inside its place.
export const pathOf = (it) => join(it.g.add, it.path.slice(it.g.cut));

const kept = new Map(); // workspace -> its names
export const leave = (ws) => { kept.get(ws)?.leave(); };
export function namesOf(ws) { let n = kept.get(ws); if (!n) kept.set(ws, (n = new Names(ws))); return n; }
// Nobody asked for a while, or the workspace was switched off. What's being read of it is ended.
export function drop(ws) { const n = kept.get(ws); if (!n) return; n.dead = true; n.job?.end(); clearTimeout(n.idle); kept.delete(ws); }

// The letters git gives a repo's files, for rows. A repo that takes longer goes without them, and has them the next time.
export async function letterOf(ground, items, tools, ms = 200) {
  const by = namesOf(ground.ws).letters; // top of a repo -> { at, map, run }
  const repos = new Map(items.filter((it) => it.g.l.repo).map((it) => [it.g.l.repo.top, it.g.l.repo]));
  await Promise.race([wait(ms), Promise.all([...repos].map(([top, repo]) => {
    let s = by.get(top);
    if (!s) by.set(top, (s = { at: -Infinity, map: null, run: null }));
    if (!s.run && Math.abs(tools.now() - s.at) >= OLD) s.run = Promise.resolve(tools.git.status(repo)).then((r) => { if (r?.letters) s.map = r.letters; }, () => {}).finally(() => { s.at = tools.now(); s.run = null; });
    return s.run;
  }))]);
  return (it) => {
    const { p, l } = it.g, map = l.repo && by.get(l.repo.top)?.map;
    if (!map) return undefined;
    return map.get(nfc(inOf(`${p.at}/${pathOf(it)}`, l.repo.top)));
  };
}

// The same work for each, 8 at a time, the answers in order.
export async function eachOf(list, fn, most = 8) {
  const out = new Array(list.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(most, list.length) }, async () => { while (i < list.length) { const k = i++; out[k] = await fn(list[k], k); } }));
  return out;
}
// Opens a thing and closes it again: what it is, or null when it can't be told.
export async function look(ground, tools, place, path, dir = false) {
  try { const r = await tools.open(ground, place, path, { dir }); await r.h?.close(); return r; } catch { return null; }
}
