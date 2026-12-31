// Which checkouts of a workspace differ from their main branch, and the files of one of them: what a phone sees under
// Changes. Reads only. What it may look at comes with each call (`on`: places and repos, see git.js and fence.js).
//
// A list never comes from a diff against the disk alone: with git's lock settings that one also names files that were
// only touched. It's what the commits changed (two commits compared, kept by their ids) plus what git status names.
import { lstatSync } from "node:fs";
import { lstat, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { covers, holds, inOf, same } from "./fence.js";
import { mayName, repoOf } from "./git.js";
import { LEFT_OUT, MOVED, NUMBERS, PLAIN, STATUS, midway, named, nfc, parseRaw, parseStatus } from "./gitwords.js";

const WAIT = 1500; // a list answers after this with what it has
const TIMES = { reading: 5000, slow: 30000, again: 60000, owed: 5000, main: 10000 }; // ms; owed: how long a late answer waits for who it's late for; main: for "is it in main already?"
const AT_ONCE = 6, IN_ALL = 12, A_REPO = 2, OLD = 5000; // git runs; one older than OLD doesn't count toward AT_ONCE
const NEW_MAX = 200, NEW_BYTES = 1 << 20, HEAD_BYTES = 32768; // new files' lines, counted as ws-changes/repos.js NEW_LINES_SH counts
const NAMES_MAX = 500, NAMES_BYTES = 200000; // more names than this aren't handed to git, it goes through all
const MOST = 128e6; // bytes of one answer of git
const PATCH = ["-p", "-U3", "--inter-hunk-context=0", "--full-index", ...PLAIN, "--src-prefix=a/", "--dst-prefix=b/"];
const BACK = ["-R", ...PATCH.slice(0, -2), "--src-prefix=b/", "--dst-prefix=a/"]; // the same turned round, its names where they were
const PICTURE = /\.(png|jpe?g|gif|webp|heic|heif|avif|bmp|tiff?|ico|icns)$/i;

// ---- how many git runs at once ----

// The time git has worked for one reading. Waiting for a turn doesn't count, two runs side by side count once.
class Clock {
  constructor(most) { this.most = most; this.used = 0; this.on = 0; this.since = 0; }
  start() { if (!this.on++) this.since = performance.now(); }
  stop() { if (!--this.on) this.used += performance.now() - this.since; }
  left() { return this.most - this.used - (this.on ? performance.now() - this.since : 0); }
}

// git.js with a turnstile before `run`: six at once over all, two a repo. One that hangs gives its place away after
// five seconds, up to twelve in all. A repo with none running goes first, and one that hangs gets no second run, so a few
// of those never hold up the rest. One of these for everything in a process. git.js then counts up to the same.
export function limited(git) {
  if (git.limited) return git;
  if (git.how) Object.assign(git.how, { atOnce: IN_ALL, each: A_REPO });
  const running = new Set(), waiting = [];
  let timer = null;
  const start = async (w) => {
    const r = { key: w.key, at: performance.now() }, { clock, first: _, within, ...rest } = w.opts;
    // Its reading has used up its time while this one waited: it isn't begun any more.
    if (clock && clock.left() <= 0) { w.done({ code: null, out: Buffer.alloc(0), err: "", cut: false, late: true }); return; }
    running.add(r);
    clock?.start();
    try { w.done(await git.run(w.repo, w.args, { ...rest, ...(clock || within ? { within: Math.max(1, Math.min(within ?? Infinity, clock ? clock.left() : Infinity)) } : {}) })); } catch (e) { w.failed(e); } finally { clock?.stop(); running.delete(r); next(); }
  };
  const next = () => {
    clearTimeout(timer);
    while (waiting.length && running.size < IN_ALL) {
      const now = performance.now(), all = [...running], young = all.filter((r) => now - r.at < OLD);
      // As soon as one of these is old there may be room.
      if (young.length) timer = setTimeout(next, Math.max(1, OLD - (now - Math.min(...young.map((r) => r.at)))));
      if (young.length >= AT_ONCE) return;
      const of = (w) => all.filter((r) => r.key === w.key), free = waiting.findIndex((w) => !of(w).length);
      const i = free >= 0 ? free : waiting.findIndex((w) => of(w).length < A_REPO && of(w).every((r) => young.includes(r)));
      if (i < 0) return;
      clearTimeout(timer);
      start(waiting.splice(i, 1)[0]);
    }
  };
  const run = (repo, args, opts = {}) => new Promise((done, failed) => {
    waiting[opts.first ? "unshift" : "push"]({ key: repo.common ?? repo.git ?? repo.top, repo, args, opts, done, failed });
    queueMicrotask(next); // those asked for in one go wait together, so the first repo doesn't take two at once
  });
  return { ...git, run, limited: true, runs: () => ({ running: running.size, waiting: waiting.length }) };
}

// ---- small things ----

// What was asked for last stays, up to `most` in weight.
class Kept {
  constructor(most) { this.most = most; this.weight = 0; this.map = new Map(); }
  get(key) { const x = this.map.get(key); if (x) { this.map.delete(key); this.map.set(key, x); } return x?.value; }
  set(key, value, weight = 1) {
    this.weight += weight - (this.map.get(key)?.weight ?? 0);
    this.map.delete(key); this.map.set(key, { value, weight });
    for (const [k, x] of this.map) { if (this.weight <= this.most || k === key) break; this.map.delete(k); this.weight -= x.weight; }
    return value;
  }
  drop(start) { for (const [k, x] of this.map) if (k.startsWith(start)) { this.map.delete(k); this.weight -= x.weight; } }
}

// Why a reading ended without its numbers. why: "slow", "unreadable" (reason: "not_trusted", "damaged", "other") or "no_git".
class Stop extends Error { constructor(why, reason) { super(`git: ${reason ?? why}`); this.why = why; this.reason = reason; } }
function refused(err) {
  if (err === "no git") return new Stop("no_git"); // git.js' own words
  return new Stop("unreadable", /corrupt|smaller than expected|damaged|bad |broken|missing|unable to read|not a git repo|invalid|could not (read|parse|open)|unknown (index|repository)/i.test(err) ? "damaged" : "other");
}

const breath = () => new Promise((done) => setImmediate(done));
const after = (ms) => { let t; const p = new Promise((done) => { t = setTimeout(done, ms); }); p.end = () => clearTimeout(t); return p; };
async function each(list, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length) await fn(list[i++]); })); }
// What stands behind a command, so that it names, counts and shows nothing of a switched-off folder and nothing outside of
// the workspace: git's index and commits know those files, too (repo.paths, git.js). With names: these, taken as they
// are (`*` and `:(…)` in one mean nothing), and only what repo.paths leaves out beside them, because what it takes in
// would bring its whole folder. Too many names: none of them, and git goes through all.
// Never with --literal-pathspecs: git then finds nothing and says so as if nothing had changed.
const few = (names) => names.length <= NAMES_MAX && names.reduce((n, x) => n + x.length + 16, 0) <= NAMES_BYTES;
const only = (repo, names = []) => {
  const all = repo.paths ?? [], specs = names.length && few(names) ? [...names.map(named), ...all.filter((p) => p.startsWith(LEFT_OUT))] : all;
  return specs.length ? ["--", ...specs] : [];
};
// A path of a repo in the words of a folder that lies in it or around it. null: it's beside that.
const inPlace = (dir, repo, p) => { const at = path.join(repo.top, p); return covers(dir, at) ? inOf(at, dir) : null; };
const totals = (files) => {
  const t = { files: files.size, add: 0, del: 0 };
  let un = 0;
  for (const f of files.values()) { if (f.add === undefined) un++; t.add += f.add ?? 0; t.del += f.del ?? 0; }
  return un ? { ...t, uncounted: un } : t;
};

// A folder of a repo for behind "--", as the index may write it: other capitals, the other accent form.
const frontOf = (front) => [...new Set([front, nfc(front), front.normalize("NFD")])].flatMap((p) => { const n = named(p); return n.startsWith(":(top,glob)") ? [`${n}/**`] : [n.replace("literal", "literal,icase")]; });

// ---- the list ----

export class Checkouts {
  // git: git.js, or limited(git). openIn: fence.js. isSecretName: secret.js. heard(ws, place): something that was
  // answered as "reading" or "counting" is there now. times: for tests.
  constructor({ git, openIn, isSecretName, heard, now = Date.now, log = () => {}, times = {} }) {
    if (typeof isSecretName !== "function") throw new Error("Checkouts needs isSecretName");
    this.git = limited(git); this.openIn = openIn; this.isSecret = isSecretName; this.heard = heard ?? (() => {}); this.now = now; this.log = log;
    this.times = { ...TIMES, ...times };
    this.entries = new Map(); // "<ws>\n<place>" -> what's known of a checkout
    this.mains = new Map(); // git folder -> { started, promise }
    this.facts = new Kept(5000); // tied to commits: "<git folder>\n<what> <ids>"
    this.lists = new Kept(400000); // the same, weighed by files
  }

  // Every checkout that differs, and as `clean` those that were read and don't: { place, name, branch?, kind }. Answers after `wait` ms with what it has. keep: places nobody has to read again.
  async list(on, { wait = WAIT, keep } = {}) {
    const asked = performance.now(), at = this.now(), all = this.#checkouts(on);
    const root = on.places.find((p) => p.kind === "root"), answer = { at, all: true, looked: all.length };
    if (!all.length) return { ...answer, none: !root || root.gone ? "no_folder" : "no_repo", rows: [], clean: [] };
    const read = all.filter((c) => c.repo && !c.repo.why).map((c) => this.#fresh(this.#entry(on, c), c, on, asked, keep));
    const t = after(wait);
    await Promise.race([Promise.all(read), t]); t.end();
    const rows = [], clean = [];
    let reading = false;
    for (const c of all) {
      const e = this.#entry(on, c), sure = !c.repo || Boolean(c.repo.why) || this.#enough(e, asked, keep);
      if (!sure) { reading = true; e.owed = true; }
      if (sure && e.last?.stop?.why === "no_git") return { ...answer, looked: 0, none: "no_git", rows: [], clean: [] };
      const row = this.#row(e, c, sure);
      if (row.state || row.commits || row.open || row.midway) rows.push(row);
      else clean.push({ place: row.place, name: row.repo, ...(row.branch && { branch: row.branch }), kind: row.kind });
    }
    const alike = new Map(), name = (r) => JSON.stringify([r.repo, r.branch ?? null, r.commit ?? null]);
    for (const r of rows) alike.set(name(r), (alike.get(name(r)) ?? 0) + 1);
    const folder = new Map(all.map((c) => [c.place.key, path.basename(c.place.at)]));
    const named = rows.map((r) => (alike.get(name(r)) > 1 ? { ...r, folder: folder.get(r.place) } : r));
    named.sort((a, b) => (b.touched ?? 0) - (a.touched ?? 0));
    return { ...answer, ...(reading ? { state: "reading" } : {}), rows: named, clean };
  }

  // The places whose checkouts list() reads, or the one that files() of this place does. A folder in another one's repo is read
  // with that, and has none of its own.
  reads(on, place) {
    const all = this.#checkouts(on), its = place === undefined ? all : [this.#of(on, place, all)];
    return new Set(its.filter((c) => c?.repo && !c.repo.why).map((c) => c.place.key));
  }
  #of(on, place, all) {
    const own = on.places.find((p) => p.key === place), top = on.repos[place]?.top;
    return all.find((x) => x.place.key === place) ?? all.find((x) => own && top && x.repo?.top && same(x.repo.top, top) && holds(x.place.at, own.at));
  }

  // The files of one checkout, all of them: { row, files, state? }. A folder inside a repo of the workspace: that
  // repo's, as the row's place says. { place, state: "no_repo" }: it's in none. null: no such place.
  async files(on, place, what, { wait = WAIT, keep } = {}) {
    if (!on.places.some((p) => p.key === place)) return null;
    const c = this.#of(on, place, this.#checkouts(on));
    if (!c) return { place, state: "no_repo" };
    const e = this.#entry(on, c);
    if (!c.repo || c.repo.why) return { row: this.#row(e, c), files: [] };
    const t = after(wait), late = t.then(() => true), asked = performance.now();
    const ready = this.#fresh(e, c, on, asked, keep).then(async () => { const r = e.last; if (r && !r.stop && !r.moves) { r.moves = await this.#moves(r); r.ended = performance.now(); } return false; });
    const cut = await Promise.race([ready.catch(() => false), late]); t.end();
    const sure = this.#enough(e, asked, keep), row = this.#alike(on, c, this.#row(e, c, sure));
    if (!cut) return e.last?.stop || !e.last ? { row, files: [] } : { row, files: this.#shown(e.last, what, c.here) };
    // Not whole yet. The names of this reading if they are, else those of the last one, else nothing.
    if (sure) { e.last.owed = true; ready.then(() => this.heard(e.ws, e.key), () => {}); } else e.owed = true;
    const part = sure ? e.last : e.running?.off === e.off ? e.running.part : null;
    if (part && !part.stop) return { row, files: this.#shown(part, what, c.here).map(({ add, del, ...f }) => f), state: "counting" };
    return { row, files: e.last && !e.last.stop ? this.#shown(e.last, what, c.here) : [], state: "reading" };
  }

  // One path of a place, read anew: what it was compared with and what became of it. null: nothing differs, or it's in
  // no repo. on.deep: its closest repo, when that isn't the place's own. inside: the path in that repo, for git.
  // was and went are paths of the place, like `name`; one that lies outside of it isn't said.
  async one(on, place, name, what) {
    const at = on.places.find((p) => p.key === place), repo = on.deep?.repo ?? on.repos[place];
    if (!at || at.gone || !repo) return null;
    if (repo.why) throw new Stop("unreadable", repo.why);
    const asked = path.join(at.at, name), inside = on.deep ? on.deep.inside : holds(repo.top, asked) ? inOf(asked, repo.top) : null;
    if (inside === null || !mayName(repo, inside)) return null;
    const here = (p) => inPlace(at.at, repo, p);
    const job = { on, c: { place: at, here }, repo, clock: new Clock(this.times.slow), asked: performance.now(), first: true };
    // git may have the name in the other accent form than who asks: then its own counts from here on.
    let r = await this.#read({ ...job, only: [...new Set([inside, nfc(inside), inside.normalize("NFD")])] });
    const own = [inside, ...r.status.files.map((f) => f.path), ...r[what].keys()].find((p, i) => (i ? same(p, inside) : r[what].has(p))) ?? inside;
    const moves = await this.#moves(r, own), pair = moves[what].was.get(own) ?? moves[what].went.get(own);
    if (pair) r = await this.#read({ ...job, only: [own, pair] });
    r.moves = moves;
    const f = this.#shown(r, what).find((x) => x.path === own);
    if (!f) return null;
    return { from: what === "all" ? r.from : r.head, head: r.head, letter: f.letter, open: Boolean(f.open), was: f.was ? here(f.was) : null, went: f.went ? here(f.went) : null, kind: f.kind ?? null, repo, inside: own, secret: Boolean(f.secret) || this.isSecret(name) };
  }

  // With a place: something changed in it, the next call reads it again. Without: the workspace is forgotten.
  drop(ws, place) {
    for (const [k, e] of this.entries) {
      if (e.ws !== ws || (place !== undefined && e.key !== place)) continue;
      if (place !== undefined) { e.changed = performance.now(); continue; }
      e.dead = true; e.last = null;
      this.entries.delete(k);
      if (e.common) { this.facts.drop(`${e.common}\n`); this.lists.drop(`${e.common}\n`); this.mains.delete(e.common); }
    }
  }

  // The same for those with these git folders.
  past(ws, gits) { for (const e of this.entries.values()) if (e.ws === ws && gits.includes(e.git)) this.drop(ws, e.key); }

  // ---- which, and when each is read ----

  // Places that are in git. A folder inside a repo of the workspace has the place of that repo's top. One in a repo that
  // reaches out of the workspace stands for itself, with what's in it and nothing else (here: git's path as the place's).
  #checkouts(on) {
    const out = [], seen = new Set();
    for (const place of on.places) {
      let repo = on.repos[place.key] ?? null, here = null;
      if (seen.has(place.key) || (place.gone ? place.kind !== "tree" : !repo)) continue;
      if (!place.gone && !repo.why && !same(repo.top, place.at)) {
        if (on.places.some((p) => p !== place && !p.gone && on.repos[p.key]?.top && same(on.repos[p.key].top, repo.top) && !same(place.at, p.at) && holds(p.at, place.at))) continue;
        const front = inOf(place.at, repo.top), { top } = repo;
        repo = { ...repo, only: [front], paths: [...frontOf(front), ...(repo.paths ?? []).filter((p) => p.startsWith(LEFT_OUT))] };
        here = (p) => inPlace(place.at, { top }, p);
      }
      seen.add(place.key);
      const home = place.kind === "tree" ? on.places.find((p) => p.key === place.of) : null;
      out.push({ place, repo: place.gone ? null : repo, here, name: (home ?? place).name, kind: place.kind === "tree" ? "worktree" : "project" });
    }
    return out;
  }

  // last: what the last whole reading said. unsure: since when that isn't enough (null: it is). owed: somebody was
  // answered without it. changed: when something in it was last heard of.
  #entry(on, c) {
    const ws = on.ground.ws, k = `${ws}\n${c.place.key}`;
    let e = this.entries.get(k);
    if (!e) this.entries.set(k, (e = { ws, key: c.place.key, common: c.repo?.common ?? c.repo?.git ?? null, last: null, running: null, unsure: null, owed: false, changed: -1, dead: false, off: null }));
    e.git = c.repo?.git ?? e.git;
    // Other folders in it are switched off by now: what was read before may name their files, so it's gone at once.
    const off = JSON.stringify([c.repo?.off ?? [], c.repo?.paths ?? [], c.repo?.dark ?? []]);
    if (e.off !== null && e.off !== off) { e.last = null; e.changed = performance.now(); }
    e.off = off;
    return e;
  }

  // Is what's known good for somebody who asked then?
  #enough(e, asked, keep) {
    const r = e.last;
    if (!r || r.started < e.changed) return false;
    const since = performance.now() - r.ended;
    if (r.stop?.why === "slow") return since < this.times.again;
    // Somebody was told "reading" and asks again now that it's there: it's this one they come for, or a large repo
    // would be read on and on and never be told.
    if (r.owed && since < this.times.owed) return true;
    return r.started >= asked || (Boolean(keep?.has(e.key)) && !r.stop);
  }

  // Comes back when a reading that began after `asked` is there. One runs, and those who ask meanwhile share the next.
  async #fresh(e, c, on, asked, keep) {
    while (!e.dead && !this.#enough(e, asked, keep)) {
      e.unsure ??= performance.now();
      e.running ??= this.#begin(e, c, on);
      await e.running.promise;
    }
    if (e.dead || e.unsure === null || e.running) return;
    e.unsure = null;
    if (e.owed) { e.owed = false; e.last.owed = true; this.heard(e.ws, e.key); }
  }

  #begin(e, c, on) {
    const run = { started: performance.now(), part: null, off: e.off }, clock = new Clock(this.times.slow);
    const read = this.#read({ on, c, repo: c.repo, clock, asked: run.started, names: (part) => { run.part = part; } })
      .catch((x) => { if (!(x instanceof Stop)) this.log("changes: a reading failed", x?.name ?? "Error"); return { stop: x instanceof Stop ? x : new Stop("unreadable", "other") }; });
    run.promise = read.then((r) => { e.last = e.dead || run.off !== e.off ? null : { ...r, started: run.started, ended: performance.now(), at: this.now() }; e.running = null; });
    return run;
  }

  // What a row says now. With numbers that aren't sure for five seconds: "reading", and when they were true.
  #row(e, c, sure = e.unsure === null) {
    const { place } = c, names = { place: place.key, repo: c.name, kind: c.kind, ...(place.branch ? { branch: place.branch } : place.commit ? { commit: place.commit.slice(0, 7) } : {}) };
    if (place.gone) return { ...names, state: "gone" };
    if (c.repo.why) return { ...names, state: "unreadable", why: c.repo.why };
    const r = e.last, long = !sure && e.unsure !== null && performance.now() - e.unsure >= this.times.reading;
    if (!r || (r.stop && !sure)) return { ...names, state: "reading" };
    if (r.stop) return { ...names, state: r.stop.why, ...(r.stop.reason ? { why: r.stop.reason } : {}) };
    return { ...names, branch: undefined, commit: undefined, ...r.row, ...(long ? { state: "reading", read: r.at } : {}) };
  }

  // The same row on the page of its files: its folder too, when another place of the repo is on the same branch.
  #alike(on, c, row) {
    const same = this.#checkouts(on).some((o) => o.place.key !== c.place.key && o.name === c.name && (() => { const r = this.#row(this.#entry(on, o), o); return (r.branch ?? null) === (row.branch ?? null) && (r.commit ?? null) === (row.commit ?? null) && (r.state || r.commits || r.open || r.midway); })());
    return same ? { ...row, folder: path.basename(c.place.at) } : row;
  }

  // ---- one reading ----

  async #git(job, args, { ok = [0], ...opts } = {}) {
    if (job.clock.left() <= 0) throw new Stop("slow");
    let r;
    try { r = await this.git.run(job.repo, args, { clock: job.clock, first: job.first, most: MOST, ...opts }); } catch (e) { throw refused(String(e?.code ?? e?.message ?? e)); }
    if (r.late) throw new Stop("slow");
    if (r.cut) throw new Stop("unreadable", "other");
    if (!ok.includes(r.code)) throw refused(String(r.err ?? ""));
    return { code: r.code, text: r.out.toString("utf8") };
  }
  // Something that stays true as long as the commits in its key are the same, and what may be seen of them.
  async #kept(job, key, make, store = this.facts, weigh = () => 1) {
    const k = `${job.repo.common ?? job.repo.git}\n${(job.repo.paths ?? []).join("\n")}\n${key}`, had = store.get(k);
    if (had !== undefined) return had;
    const v = await make();
    return store.set(k, v, weigh(v));
  }

  // { row, head, from, all, open, committed, status }. only: these paths and nothing else, for one().
  // names(part): the names are whole, the numbers not yet.
  async #read(job) {
    const { only: some } = job;
    const [status, main, mid] = await Promise.all([this.#status(job, some), this.#main(job), midway(job.repo.git)]);
    const head = status.oid, since = head && main ? await this.#since(job, head, main.oid, mid?.heads ?? []) : null;
    const state = !head ? "no_commits" : !main ? "no_main" : !since ? "apart" : null;
    const from = since && !since.inMain ? since.base : head; // the old side of "all"
    let committed = from && from !== head ? await this.#committed(job, from, head) : new Map();
    if (some) committed = new Map(some.filter((p) => committed.has(p)).map((p) => [p, committed.get(p)]));
    job.names?.(this.#names(job, status, committed, head, from));

    const tracked = status.files.filter((f) => !f.fresh), fresh = status.files.filter((f) => f.fresh);
    const [was, now] = await Promise.all([this.#open(job, status, tracked), head && from !== head && tracked.length ? this.#against(job, from, tracked) : null]);
    const open = new Map();
    for (const f of tracked) { const x = was.get(f.path); open.set(f.path, { path: f.path, letter: f.letter, add: x?.add ?? 0, del: x?.del ?? 0, binary: x?.binary ?? false, kind: f.kind ?? x?.kind ?? null, open: true }); }
    // git rm --cached: git names it twice, gone from what's to be committed and new on the disk.
    for (const f of fresh) open.set(f.path, { path: f.path, letter: "A", add: 0, del: open.get(f.path)?.del ?? 0, binary: false, kind: f.kind, open: true });
    await this.#count(job, fresh.map((f) => open.get(f.path)));

    let all = open;
    if (from !== head) {
      all = new Map();
      for (const x of committed.values()) all.set(x.path, { path: x.path, letter: x.letter, add: x.add, del: x.del, binary: x.binary, kind: x.kind, open: false });
      for (const f of tracked) {
        const x = now.get(f.path);
        if (x) all.set(f.path, { path: f.path, letter: f.letter === "U" ? "U" : x.letter, add: x.add, del: x.del, binary: x.binary, kind: x.kind, open: true });
        else if (f.letter === "U") all.set(f.path, open.get(f.path));
        else all.delete(f.path); // put back to what main has
      }
      for (const f of fresh) all.set(f.path, open.get(f.path));
    }
    const result = { head, from, all, open, committed, status, job: { repo: job.repo, first: job.first }, since };
    if (some) return result;

    const branch = mid?.branch ?? status.branch, touched = Math.max(head ? await this.#committedAt(job, head) : 0, await this.#saved(job, status.files));
    result.row = {
      ...(branch ? { branch } : head ? { commit: head.slice(0, 7) } : {}),
      ...(main && state !== "no_commits" ? { main: main.ref, ...(main.fetched ? { fetched: main.fetched } : {}) } : {}),
      ...(touched ? { touched: Math.min(touched, this.now()) } : {}),
      ...(state ? { state } : { commits: since.inMain ? 0 : since.commits, ...totals(all) }),
      ...(open.size ? { open: totals(open) } : {}),
      ...(mid ? { midway: { what: mid.what, ...(mid.step !== undefined ? { step: mid.step } : {}), ...(mid.of !== undefined ? { of: mid.of } : {}), conflicts: tracked.filter((f) => f.letter === "U").length } } : {}),
    };
    return result;
  }

  // What isn't committed, without what isn't the workspace's. A repo in the repo that's broken, or leads out of the workspace,
  // makes git refuse the whole: then it isn't looked into, and the others keep their letters.
  async #status(job, some) {
    const ask = (...more) => this.#git(job, [...STATUS, ...more, ...only(job.repo, some)]);
    const r = await ask().catch((e) => { if (e.why !== "unreadable") throw e; job.shut = ["--ignore-submodules=dirty"]; return ask(...job.shut); });
    const s = await this.#ours(job, parseStatus(r.text + (some ? "" : await this.#deeper(job, r.text))));
    return { ...s, files: await this.#theirWork(job, s.files.filter((f) => mayName(job.repo, f.path))) };
  }
  // New files of a folder that lies deeper in a repo that reaches out of the workspace. status begins at the repo's top, may not
  // read the folders on the way, and leaves those files out without an error. Asked for by its name as the disk has it,
  // with a "/" behind it, git begins in the folder itself. What status has already doesn't come twice.
  async #deeper(job, text) {
    const only = (job.repo.only ?? []).filter((p) => p.includes("/")), had = new Set(text.split("\0"));
    const out = await Promise.all(only.map((p) => this.#git(job, ["ls-files", "--others", "--exclude-standard", "-z", "--", `:(top,literal)${p}/`, ...(job.repo.paths ?? []).filter((x) => x.startsWith(LEFT_OUT))])));
    return [...new Set(out.flatMap((r) => r.text.split("\0")).filter(Boolean).map((p) => `? ${p}`))].filter((l) => !had.has(l)).map((l) => `${l}\0`).join("");
  }
  // A repo in the repo counts as open when something in it isn't committed, and git doesn't say what. With something switched
  // off that repo is asked itself: work in a folder that's off, or in an off one's worktree, isn't told.
  async #theirWork(job, files) {
    if (!job.repo.dark?.length || !files.some((f) => f.dirt)) return files;
    const out = await Promise.all(files.map(async (f) => {
      if (!f.dirt) return f;
      const repo = await repoOf(job.on.ground, path.join(job.repo.top, f.path)), open = repo && !repo.why && !same(repo.top, job.repo.top) && (await this.#status({ ...job, repo, shut: undefined }).catch((e) => { if (e.why === "unreadable") return null; throw e; }))?.files.length;
      return open ? f : f.moved ? { ...f, dirt: false } : null;
    }));
    return out.filter(Boolean);
  }

  // Without what's in a worktree of a switched-off workspace's repo that lies in this one (git.js ours()): git can't look into
  // that repo, so it takes the worktree's files for new ones. Any other worktree is one repo in the repo.
  async #ours(job, status) {
    const fresh = status.files.filter((f) => f.fresh);
    if (!fresh.length || !this.git.ours) return status;
    const had = new Map(fresh.map((f) => [f.kind === "repo" ? `${f.path}/` : f.path, f])), said = {}, left = await this.git.ours(job.repo, [...had.keys()], said);
    if (said.late) throw new Stop("slow"); // whose one of them is isn't known yet, so the list isn't whole
    if (left.length === had.size && left.every((p) => had.has(p))) return status;
    return { ...status, files: [...status.files.filter((f) => !f.fresh), ...left.map((p) => had.get(p) ?? { path: p.replace(/\/$/, ""), xy: "??", letter: "A", fresh: true, kind: "repo", staged: false })] };
  }

  // What isn't committed against the last commit, as Changes asks for it. Without a commit: staged and not staged together.
  async #open(job, status, tracked) {
    if (!tracked.length) return new Map();
    const names = only(job.repo, tracked.map((f) => f.path));
    if (status.oid) return parseRaw((await this.#git(job, [...NUMBERS, ...(job.shut ?? []), status.oid, ...names])).text);
    const [staged, now] = await Promise.all([this.#git(job, [...NUMBERS, "--cached", ...names]), this.#git(job, [...NUMBERS, ...(job.shut ?? []), ...names])]);
    const list = parseRaw(staged.text);
    for (const [p, x] of parseRaw(now.text)) { const f = list.get(p); if (f) { f.add += x.add; f.del += x.del; f.binary ||= x.binary; } else list.set(p, x); }
    return list;
  }

  // What isn't committed against where the branch left main. git also names one that's exactly as it was there, when
  // it was only saved again: without numbers, or a binary one with them. Those are looked at once more.
  async #against(job, from, tracked) {
    const list = parseRaw((await this.#git(job, [...NUMBERS, ...(job.shut ?? []), from, ...only(job.repo, tracked.map((f) => f.path))])).text);
    const names = new Set(tracked.map((f) => f.path));
    for (const p of list.keys()) if (!names.has(p)) list.delete(p);
    const odd = [...list.values()].filter((x) => x.letter === "M" && !x.kind && x.modes[0] === x.modes[1] && /^0+$/.test(x.ids[1]) && (x.binary || !x.counted) && !x.path.includes("\n"));
    if (odd.length) {
      const r = await this.#git(job, ["hash-object", "--stdin-paths"], { input: Buffer.from(odd.map((x) => `${x.path}\n`).join("")), ok: [0, 128] });
      if (r.code === 0) r.text.split("\n").forEach((id, i) => { if (id && odd[i]?.ids[0] === id) list.delete(odd[i].path); });
    }
    return list;
  }

  // The names before the numbers. One that's back to what main has may still be among them.
  #names(job, status, committed, head, from) {
    const open = new Map(status.files.map((f) => [f.path, { path: f.path, letter: f.letter, kind: f.kind, open: true }]));
    let all = open;
    if (from !== head) {
      all = new Map([...committed.values()].map((x) => [x.path, { path: x.path, letter: x.letter, kind: x.kind, binary: x.binary, open: false }]));
      for (const f of open.values()) { const had = all.get(f.path)?.letter; if (f.letter === "D" && had === "A") all.delete(f.path); else all.set(f.path, { ...f, letter: f.letter === "M" && had === "A" ? "A" : f.letter }); }
    }
    return { all, open, moves: null };
  }

  // Lines of new files: the first 200, up to 1 MB each. Without `add`: not counted. A link has none.
  async #count(job, files) {
    const { place } = job.c;
    for (const f of files.slice(NEW_MAX)) f.add = undefined;
    await each(files.slice(0, NEW_MAX), 8, async (f) => {
      if (f.kind || f.binary) return;
      const here = job.c.here ? job.c.here(f.path) : f.path, s = here === null ? null : await lstat(path.join(place.at, here)).catch(() => null);
      if (s?.isSymbolicLink()) { f.kind = "link"; return; }
      if (!s?.isFile() || s.size > NEW_BYTES) { f.add = undefined; return; }
      let o = null;
      try {
        o = await this.openIn(job.on.ground, place.key, here);
        if (!o?.h || Number(o.stat.size) > NEW_BYTES) { f.add = undefined; return; }
        const b = Buffer.alloc(NEW_BYTES + 1);
        let n = 0;
        for (;;) { const { bytesRead } = await o.h.read(b, n, b.length - n, n); n += bytesRead; if (!bytesRead || n === b.length) break; }
        const text = b.subarray(0, n);
        if (n > NEW_BYTES) f.add = undefined;
        else if (text.subarray(0, HEAD_BYTES).includes(0)) f.binary = true;
        else { let lines = 0; for (let i = text.indexOf(10); i >= 0; i = text.indexOf(10, i + 1)) lines++; f.add = lines + (n && text[n - 1] !== 10 ? 1 : 0); }
      } catch { f.add = undefined; } finally { await o?.h?.close().catch(() => {}); }
    });
  }

  // The last save of what isn't committed. A deleted one: its folder's last change. Only times are taken, no names.
  async #saved(job, files) {
    const top = job.repo.top, dirs = new Map();
    const time = (p) => { try { return lstatSync(p).mtimeMs; } catch { return null; } };
    const folder = (d) => { if (!dirs.has(d)) dirs.set(d, time(d) ?? (d.length > top.length ? folder(path.dirname(d)) : 0)); return dirs.get(d); };
    let last = 0;
    for (let i = 0; i < files.length; i++) {
      const p = path.join(top, files[i].path);
      last = Math.max(last, (files[i].xy[1] === "D" || files[i].xy === "D " ? null : time(p)) ?? folder(path.dirname(p)));
      if (i % 500 === 499) await breath();
    }
    return Math.round(last);
  }
  #committedAt(job, id) { return this.#kept(job, `at ${id}`, async () => Number((await this.#git(job, ["rev-list", "--timestamp", "--max-count=1", id, ...only(job.repo)])).text.split(" ")[0]) * 1000 || 0); }

  // ---- the main branch ----

  // { ref, oid, fetched } or null. All checkouts of a repo that are read in one go share one look.
  #main(job) {
    const key = job.repo.common ?? job.repo.git, had = this.mains.get(key);
    if (had && had.started >= job.asked) return had.promise;
    const look = { started: performance.now(), promise: this.#lookMain(job) };
    this.mains.set(key, look);
    look.promise.catch(() => { if (this.mains.get(key) === look) this.mains.delete(key); });
    return look.promise;
  }
  // Worktrees' own rule (ws-worktrees/main.js readBase), in one run. An origin/HEAD whose branch is gone doesn't count.
  async #lookMain(job) {
    const names = ["refs/remotes/origin/HEAD", "refs/remotes/origin/main", "refs/remotes/origin/master", "refs/heads/main", "refs/heads/master"], refs = new Map();
    for (const l of (await this.#git(job, ["for-each-ref", "--format=%(refname)%09%(symref)%09%(objectname)", ...names])).text.split("\n")) { const [n, to, oid] = l.split("\t"); if (oid) refs.set(n, { to, oid }); }
    const head = refs.get(names[0]), ref = head?.to ? head.to : names.slice(1).find((n) => refs.has(n));
    if (!ref) return null;
    const oid = head?.to ? head.oid : refs.get(ref).oid;
    if (!ref.startsWith("refs/remotes/")) return { ref: ref.replace("refs/heads/", ""), oid };
    return { ref: ref.replace("refs/remotes/", ""), oid, fetched: await this.#fetched(job, ref.replace(/^refs\/remotes\/[^/]+\//, "")) };
  }

  // When the Mac last fetched that branch. A worktree has a FETCH_HEAD of its own. None names it: the clone's time.
  async #fetched(job, branch) {
    const common = job.repo.common ?? job.repo.git, line = `\tbranch '${branch}' of `, trees = path.join(common, "worktrees");
    const files = [path.join(common, "FETCH_HEAD"), ...(await readdir(trees).catch(() => [])).map((t) => path.join(trees, t, "FETCH_HEAD"))], hits = [];
    await each(files, 8, async (f) => {
      const s = await lstat(f).catch(() => null);
      if (!s?.isFile() || s.size > 16e6) return;
      const from = await this.#kept(job, `fetch ${f} ${s.mtimeMs} ${s.size}`, async () => (await readFile(f, "utf8").catch(() => "")).split("\n").filter((l) => l.includes(line)).map((l) => l.slice(l.indexOf(line) + line.length).trim()));
      if (from.length) hits.push({ at: s.mtimeMs, from });
    });
    hits.sort((a, b) => b.at - a.at);
    const mine = hits.length ? await this.#origin(job, common) : null, hit = hits.find((h) => !mine || h.from.some((u) => tail(u) === mine));
    if (hit) return Math.round(hit.at);
    for (const f of ["refs/remotes/origin/HEAD", "packed-refs"]) { const s = await lstat(path.join(common, f)).catch(() => null); if (s) return Math.round(s.mtimeMs); }
    return undefined;
  }
  // Where origin is, when the repo has other remotes as well: their main isn't this one. null: there's only one.
  async #origin(job, common) {
    const s = await lstat(path.join(common, "config")).catch(() => null);
    return (await this.#kept(job, `remotes ${s?.mtimeMs} ${s?.size}`, async () => {
      const r = await this.#git(job, ["config", "--local", "--get-regexp", "^remote\\..*\\.url$"], { ok: [0, 1] }), urls = r.text.split("\n").filter(Boolean), own = urls.find((l) => l.startsWith("remote.origin.url "));
      return { mine: urls.length > 1 && own ? tail(own.slice(18)) : null };
    })).mine;
  }

  // Where the branch left main: { base, commits, inMain }, or null when they share nothing.
  // heads: what a stopped merge brings in. When that has a later part of main, its point counts, or main's own new
  // files would show as the branch's.
  #since(job, head, main, heads) {
    return this.#kept(job, `since ${head} ${main} ${heads.join(" ")}`, async () => {
      const meet = async (a) => (await this.#git(job, ["merge-base", a, main], { ok: [0, 1] })).text.trim() || null;
      const own = await meet(head);
      let base = own;
      for (const h of heads) { const other = await meet(h); if (other && (!base || (other !== base && (await this.#git(job, ["merge-base", "--is-ancestor", base, other], { ok: [0, 1] })).code === 0))) base = other; }
      if (!base) return null;
      const commits = own === head ? 0 : Number((await this.#git(job, ["rev-list", "--count", head, `^${main}`, ...only(job.repo)])).text);
      return { base, commits, inMain: Boolean(commits && own && !heads.length && (await this.#inMain(job, own, head, main))) };
    });
  }

  // Is all of the branch in main already? When it can't be told in time: no, so nothing open goes missing.
  async #inMain(job, own, head, main) {
    const names = [...(await this.#committed(job, own, head)).keys()], some = only(job.repo, names), git = (args, o) => this.#git(job, args, { within: this.times.main, ...o });
    if (!names.length) return true; // commits that change nothing in the end
    if (own === main) return false;
    try {
      // Its files are the same there.
      if (few(names) ? (await git(["diff", "--quiet", ...PLAIN, main, head, ...some], { ok: [0, 1] })).code === 0 : await git([...NUMBERS, main, head, ...some]).then((r) => { const other = parseRaw(r.text); return !names.some((n) => other.has(n)); })) return true;
      if (await this.#asOne(git, own, head, main, names, some)) return true;
      // Each commit has its like there. A merge isn't among them: it may hold work of its own only if git says none.
      // git cherry is quick and takes no paths, so with some of the repo left out it isn't asked.
      const all = only(job.repo), like = all.length ? null : (await git(["cherry", main, head])).text.split("\n").filter(Boolean);
      if ((like && (!like.length || !like.every((l) => l[0] === "-"))) || !(await this.#likeForLike(git, own, head, main, some, all))) return false;
      if (!Number((await git(["rev-list", "--count", "--merges", head, `^${main}`])).text)) return true;
      return !(await git(["log", "--no-show-signature", "--merges", "--cc", "-p", "--format=", "--no-ext-diff", "--no-textconv", "--no-color", head, `^${main}`, ...all])).text.trim();
    } catch (e) { if (e instanceof Stop && job.clock.left() > 0) return false; throw e; }
  }
  // git cherry takes two changes that differ in their spaces for the same. So once more, to the letter.
  async #likeForLike(git, own, head, main, some, all) {
    const ids = (to, not, names, as = PATCH) => this.#ids(git, ["log", "--no-show-signature", "--no-merges", "--format=commit %H", ...as, to, `^${not}`, ...names]);
    const [mine, theirs] = await Promise.all([ids(head, main, all), ids(main, own, some)]);
    return mine.length > 0 && this.#stays(mine, theirs, () => ids(main, own, some, BACK));
  }
  // Is each of these changes in main, more often than it was taken back there? back(): main's changes turned round.
  async #stays(mine, theirs, back) {
    if (!mine.every((x) => theirs.includes(x))) return false;
    const undone = await back(), times = (list, x) => list.filter((y) => y === x).length;
    return mine.every((x) => times(theirs, x) > times(undone, x));
  }
  // The changes of a log or a diff, each as one id. An older git has no --verbatim: spaces don't count there.
  async #ids(git, args) {
    for (const as of ["--verbatim", "--stable"]) { const r = await git(args, { into: ["patch-id", as], ok: [0, 129] }); if (r.code === 0) return r.text.split("\n").filter(Boolean).map((l) => l.split(" ")[0]); }
    return [];
  }
  // One commit of main holds the whole change, and none took it back: only commits that touch exactly these files are compared, by the change
  // itself. Binary files count by their ids, spaces count too.
  async #asOne(git, own, head, main, names, some) {
    const out = (await git(["log", "--no-show-signature", "--name-only", "-z", "--first-parent", "-m", "--no-renames", "--format=%x01%H", main, `^${own}`, ...some])).text, want = [...names].sort().join("\0"), near = [];
    for (const part of out.split("\x01").slice(1)) { const [h, ...f] = part.split("\0"); if (f.map((x) => x.replace(/^\n/, "")).filter(Boolean).sort().join("\0") === want) near.push(h.trim()); }
    if (!near.length) return false;
    const [mine] = await this.#ids(git, ["diff", ...PATCH, own, head, ...some]), theirs = (as) => this.#ids(git, ["log", "--no-show-signature", "--no-walk=unsorted", "--first-parent", "-m", "--format=commit %H", ...as, ...near.slice(0, 200), ...some]);
    return Boolean(mine) && this.#stays([mine], await theirs(PATCH), () => theirs(BACK));
  }

  // What the commits between two commits changed, never different for the same two.
  #committed(job, from, to) { return this.#kept(job, `files ${from} ${to}`, async () => { const l = parseRaw((await this.#git(job, [...NUMBERS, from, to, ...only(job.repo)])).text); for (const p of l.keys()) if (!mayName(job.repo, p)) l.delete(p); return l; }, this.lists, (m) => m.size + 1); }

  // ---- moved files, locks, and what's sent ----

  // Who was moved: { all: { was, went }, open: { was, went }, tied }. From the commits, and staged. tied: every pair of
  // names of one file, for its lock, whatever is looked at. name: only what matters to this one.
  async #moves(r, name) {
    const job = { ...r.job, clock: new Clock(this.times.slow) }, both = (list, is) => { let a = false, d = false; for (const f of list) if (is(f)) { a ||= f.letter === "A"; d ||= f.letter === "D"; } return a && d; };
    const pairs = async (args) => [...parseRaw((await this.#git(job, [...MOVED, ...args, ...only(job.repo)])).text).values()].map((f) => [f.was, f.path]).filter((two) => two.every((p) => mayName(job.repo, p)));
    const staged = r.head && (name ? r.status.files.some((f) => f.path === name && /^[AD]/.test(f.xy)) : both(r.status.files.map((f) => ({ letter: f.xy[0] })), () => true)) ? await pairs(["--cached", r.head]) : [];
    // Also when the branch is in main already: its old names still say what has a lock.
    const base = r.since?.base, before = base && base !== r.head && both((await this.#committed(job, base, r.head)).values(), () => true) ? await this.#kept(job, `moved ${base} ${r.head}`, () => pairs([base, r.head]), this.lists, (l) => l.length + 1) : [];
    const next = new Map(staged), done = new Set(before.map(([, n]) => n));
    const whole = [...before.map(([o, n]) => [o, next.get(n) ?? n]), ...staged.filter(([o]) => !done.has(o))];
    const maps = (list) => ({ was: new Map(list.map(([o, n]) => [n, o])), went: new Map(list) }), openMaps = maps(staged);
    return { open: openMaps, all: r.from === r.head ? openMaps : maps(whole), tied: [...before, ...staged] };
  }

  // The files as they go over the line: conflicts first, then by path. here: git's path in the words of the place.
  #shown(r, what, here) {
    const list = r[what === "open" ? "open" : "all"], m = r.moves?.[what === "open" ? "open" : "all"], locked = new Set();
    // A file with a lock keeps it under each name it had or has.
    for (const pass of [r.moves?.tied ?? [], [...(r.moves?.tied ?? [])].reverse()]) for (const [o, n] of pass) if (this.isSecret(o) || this.isSecret(n) || locked.has(o) || locked.has(n)) { locked.add(o); locked.add(n); }
    const out = [];
    for (const f of list.values()) {
      const kind = f.kind ?? (f.binary || (f.letter === "A" && f.add === undefined) ? (PICTURE.test(f.path) ? "picture" : f.binary ? "binary" : null) : null);
      const was = f.letter === "A" && list.get(m?.was.get(f.path))?.letter === "D" ? m.was.get(f.path) : null, went = f.letter === "D" && list.get(m?.went.get(f.path))?.letter === "A" ? m.went.get(f.path) : null;
      out.push({ path: f.path, letter: f.letter, ...(f.add === undefined ? {} : { add: f.add }), ...(f.del === undefined ? {} : { del: f.del }), ...(f.open ? { open: true } : {}), ...(kind ? { kind } : {}), ...(locked.has(f.path) || this.isSecret(f.path) ? { secret: true } : {}), ...(was ? { was } : {}), ...(went ? { went } : {}) });
    }
    if (here) for (const f of out) { f.path = here(f.path); if (f.was) f.was = here(f.was); if (f.went) f.went = here(f.went); }
    return out.filter((f) => f.path !== null).sort((a, b) => (b.letter === "U") - (a.letter === "U") || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  }
}

// The last two parts of a remote's address, however it's written: git@host:acme/shop.git and https://host/acme/shop.
const tail = (url) => url.trim().replace(/\/+$/, "").replace(/\.git$/, "").split(/[/:]/).filter(Boolean).slice(-2).join("/").toLowerCase();
