// The process that reads changes for a phone: which checkouts differ, their files, one change, its colours, and pictures as
// they are and were. git's answer about 64,000 files is never taken apart in the process that carries an open session's keys.
// The worker starts it (changes.js) and keeps it as it keeps the reader of files (fileask.js), so what goes over is alike:
//
// In:  { n, fn, ground, args, ms }             a call. ground: what a workspace may see (fence.js). ms: how long a list may take
//      { n, fn: "read" | "check" | "close", h, … }   a picture that's open
//      { watch: [ws] }                          the workspaces that are followed, all of them
//      { past: ws, gits }                       something was done to the checkouts with these git folders: they're read anew when somebody asks
//      { drop: ws }                             switched off: nothing of it is known any more
//      { end: true }
// Out: { n, ok, at, ways }                      at, ways: what was opened, for the gate's last look (filereader.js)
//      { n, error, why }                        why: where it failed, for the log, without a name
//      { saved: { ws, trees } }                 something changed: the worker asks for the list anew, with what may be seen by then.
//                                               trees: the worktrees of this repo are others now
//      { tell: ws }                             a phone was told less than is known now, or something changed that can't be read yet
//      { up: true }, { git: pid, runs }         as in filereader.js
//
// It decides nothing about who may see what, and writes nothing but a picture that's made smaller, in a folder of its own.
// It ends with the worker, when it has grown too large, and after argv[2] ms without a call while nothing is followed.

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import * as git from "./git.js";
import { groundAt, inOf, inside, isGit, namesOf, noteOf, openIn, realOf, same } from "./fence.js";
import { Checkouts, limited } from "./checkouts.js";
import { OneChange } from "./onechange.js";
import { Colours } from "./colours.js";
import { about, screen } from "./pictures.js";
import { gitLook, prBefore } from "./gitlook.js";
import { markOf } from "./mark.js";
import { isSecretName } from "./secret.js";
import { Watches } from "./changeswatch.js";

const KEEP = Number(process.argv[2]) || 60000, LARGE = Number(process.argv[3]) || 700e6; // ms; bytes
const REPOS = 1000;          // ms a list waits for a repo to say whose it is
const LONG = 8000;           // ms one file waits for it
const PART = 200, PARTS = 1000, FULL = 200 * 1024; // files in a part, the most of them, and bytes
const YOUNG = 2000;          // ms the next part may go by what was read for the first
const LISTS = 3;             // of files that are kept for their next parts
const LAST = 250;            // ms for its last answer to arrive, before it ends because it's too large
const LISTED = 10000;        // files of which it's remembered when they were in a list last
const CLEAN = 100;           // checkouts without a change that are named
const ROW = 5000;            // ms after which a row says itself that something in it isn't read
const PICTURES = `${process.env.HOME}/.herdr/phone/pictures`; // not in run/: the worker empties that when it starts, and takes only files away

try { os.setPriority(5); } catch {}

const say = (m) => { if (process.connected) process.send(m, () => {}); };
const no = (word) => Object.assign(new Error(word), { word });
const what = (args) => (args.what === "open" ? "open" : "all");
const tick = (ms) => { let t; const p = new Promise((r) => { t = setTimeout(r, ms); }); p.end = () => clearTimeout(t); return p; };

// --- what's put together ---

const notes = new WeakMap(); // a call's ground -> what it opened
const open = async (ground, ...more) => {
  const o = await openIn(ground, ...more), c = notes.get(ground);
  if (c && (o.links?.length || o.h)) c.ways.push(noteOf(o));
  if (c && o.h) c.at.push(o.at);
  return o;
};
// Remembers of a change what its answer doesn't say: whether it has a lock, and which text of git's it was compared with.
class Change extends OneChange {
  async see(on, args) { return (on.seen = await super.see(on, args)); }
  async look(a) {
    const c = await super.look(a);
    if (c?.kind && a.old) c.before = { repo: a.repo, oid: a.old.oid };
    return c;
  }
}
const one = limited(git), colours = new Colours();
const checkouts = new Checkouts({ git: one, openIn: open, isSecretName, heard: (ws) => { learned(ws); say({ tell: ws }); } });
const change = new Change({ checkouts, openIn: open, git: one, colours, about, markOf, isSecretName });
const watches = new Watches({ due: (m) => say({ saved: m }), tell: (ws) => say({ tell: ws }) });

// Numbers that grow when what they stand for is another one. They begin with the time, so one of an earlier process is
// never taken for a new one.
const numbers = new Map(); // "<ws>\n…" -> { sum, n }
let last = Date.now();
function numberOf(key, said) {
  const sum = crypto.createHash("sha1").update(JSON.stringify(said)).digest("base64"), had = numbers.get(key);
  if (had?.sum === sum) return had.n;
  numbers.set(key, { sum, n: ++last });
  return last;
}

// --- the repos ---

const asking = new Map(); // "<ws>\n<place>" -> { by, job }: one that doesn't answer isn't asked twice at once
// The repo of each place, or null for one in none. late: places whose repo hasn't said yet whose it is.
async function reposOf(ground, ms) {
  const by = JSON.stringify([ground.off, ground.dark]), repos = {}, late = new Set(), t = tick(ms);
  await Promise.all(ground.places.map(async (p) => {
    if (p.gone) { repos[p.key] = null; return; }
    const key = `${ground.ws}\n${p.key}`;
    let a = asking.get(key);
    if (a?.by !== by) asking.set(key, (a = { by, job: git.repoOf(ground, p.at).catch(() => null).finally(() => { if (asking.get(key) === a) asking.delete(key); }) }));
    late.add(p);
    await Promise.race([a.job.then((r) => { if (late.delete(p)) repos[p.key] = r; }), t]);
  }));
  t.end();
  for (const p of late) asking.get(`${ground.ws}\n${p.key}`)?.job.then(() => say({ tell: ground.ws }));
  const slow = [...late];
  late.clear(); // what comes from now on is for the next one
  return { on: { ground, places: ground.places, repos }, late: slow };
}

// What a call about one path goes by: its place's repo, and the closest one of the file when that's another. shut: nothing
// of git may be asked about it, only whether it opens. bare: it lies in what's off, and the folder around that is in no repo.
async function pathOn(ground, args) {
  const { place } = args, names = namesOf(args.path), p = ground.places.find((x) => x.key === place), on = { ground, places: ground.places, repos: {} };
  if (!p) throw no("not_there");
  if (p.gone || names.some(isGit)) return { on, shut: true };
  on.repos[place] = await git.repoOf(ground, p.at);
  let d = p.at;
  const way = [];
  for (const n of names.slice(0, -1)) {
    const to = path.join(d, n), s = await fs.promises.lstat(to).catch(() => null);
    if (!s?.isDirectory()) break;
    way.push(d = await realOf(to).catch(() => to));
  }
  if (d === p.at) return { on, shut: false };
  const known = async (at) => { const g = await groundAt(ground, at); return Boolean(g) && inside(g, at); };
  if (!(await known(d))) {
    let near = p.at;
    for (const w of way) if (await known(w)) near = w; else break;
    return { on, shut: true, bare: !(near === p.at ? on.repos[place] : await git.repoOf(ground, near)) };
  }
  const own = on.repos[place], repo = await git.repoOf(ground, d);
  if (repo && !(own && same(repo.top, own.top))) on.deep = { repo, inside: inOf(path.join(p.at, ...names), repo.top) };
  return { on, shut: Boolean(own) && !repo };
}

// --- the calls ---

// Of a workspace's rows, what stays the same while nothing changed.
const bare = ({ read, ...row }) => row;
// What the watches have to know of what was read just now.
function learned(ws) {
  for (const [k, e] of checkouts.entries) if (e.ws === ws && e.last) watches.saw(ws, e.key, { began: e.last.started, ended: e.last.ended, sum: JSON.stringify(e.last.row ?? e.last.stop?.why ?? null) });
}
// Those the watch wants read now. One that was given up is only tried again when it's told that something changed. One that came
// too late for its answer is good for a while where nothing is watched; here the watch knows better, and it would wait for a
// reading that nobody makes.
function again(ws, keep) {
  if (!watches.has(ws)) return;
  for (const e of checkouts.entries.values()) if (e.ws === ws && !keep.has(e.key) && e.last) { if (e.last.stop) checkouts.drop(ws, e.key); else e.last.owed = false; }
}

async function list(ground, args, ms) {
  const { ws } = ground, began = performance.now(), left = () => Math.max(50, ms - (performance.now() - began));
  const { on, late } = await reposOf(ground, Math.min(REPOS, left())), at = Date.now();
  const reads = checkouts.reads(on);
  if (args.follow && followed.has(ws)) watches.follow(ws, ground, Object.fromEntries([...reads].map((k) => [k, on.repos[k]]))); // it may have been given up since it was asked
  const keep = watches.ask(ws, reads);
  again(ws, keep);
  const l = Object.values(on.repos).some(Boolean) && !(await git.gitPath()) ? { at, all: true, looked: 0, none: "no_git", rows: [] } : await checkouts.list(on, { wait: left(), keep });
  learned(ws);
  const held = watches.held(ws);
  let rows = l.rows.map((r) => (held.get(r.place) > ROW && !r.state ? { ...r, state: "reading", read: checkouts.entries.get(`${ws}\n${r.place}`)?.last?.at } : r));
  if (l.none !== "no_git") rows = rows.concat(late.filter((p) => p.git).map((p) => ({ place: p.key, repo: (ground.places.find((x) => x.key === p.of) ?? p).name, kind: p.kind === "tree" ? "worktree" : "project", ...(p.branch ? { branch: p.branch } : p.commit ? { commit: p.commit.slice(0, 7) } : {}), state: "reading" })));
  const reading = l.state || held.size || late.length ? { state: "reading" } : {}, none = l.none && !late.length ? { none: l.none } : {};
  // The number is the same whether somebody asks for the clean ones or not: whoever follows is told by it.
  const says = { all: true, ...reading, looked: l.looked + (l.none === "no_git" ? 0 : late.length), ...none, rows }, clean = (l.clean ?? []).slice(0, CLEAN), n = numberOf(`${ws}\n`, { ...says, rows: rows.map(bare), clean });
  return args.since === n ? { n, at: l.at, same: true } : { n, at: l.at, ...says, ...(args.clean && { clean }) };
}

// When a file was last in a list that a phone got, for `seen` beside "gone". time: { at, by }, one for each list, so it moves on for
// all of its files at once; by: what was off then. With anything else off the time isn't said, until it's listed again.
const listed = new Map(); // "<ws>\n<place>\n<path>" -> time
function lists(ws, place, rows, time) {
  for (const { path: p } of rows) { const k = `${ws}\n${place}\n${p}`; listed.delete(k); listed.set(k, time); }
  for (const k of listed.keys()) { if (listed.size <= LISTED) break; listed.delete(k); }
}
async function withSeen(ground, args, ok) {
  const time = ok.state === "gone" ? listed.get(`${ground.ws}\n${args.place}\n${args.path}`) : null, p = time && ground.places.find((x) => x.key === args.place);
  if (!p || time.by !== JSON.stringify([ground.off, ground.dark])) return ok;
  const full = path.join(p.at, args.path);
  // A repo that came to lie around it since may be an off one's, and only its .git says so: the closest folder that's still there tells.
  if (!p.gone) {
    let d = path.dirname(full);
    while (d.length > p.at.length && !(await fs.promises.lstat(d).catch(() => null))) d = path.dirname(d);
    const g = await groundAt(ground, d);
    if (!g || !inside(g, full)) return ok;
  }
  notes.get(ground)?.at.push(full); // and once more when the answer leaves
  return { ...ok, seen: time.at };
}

const kept = new Map(); // "<ws>\n<place>\n<what>" -> the files of a checkout as they were read last: { n, by, at, time, read, says, row, files }
async function files(ground, args, ms) {
  const { ws } = ground, { place } = args, key = `${ws}\n${place}\n${what(args)}`, next = args.n !== undefined || args.from > 0, by = JSON.stringify([ground.off, ground.dark]);
  let l = kept.get(key);
  const goesOn = next && l?.n === args.n && l.by === by; // something else is switched off since: its names go
  if (!(goesOn && performance.now() - l.read < YOUNG)) {
    const began = performance.now(), left = () => Math.max(50, ms - (performance.now() - began)), { on, late } = await reposOf(ground, Math.min(REPOS, left())), p = ground.places.find((x) => x.key === place);
    if (!p) throw no("not_there");
    if (late.includes(p)) return { late: true };
    const keep = watches.ask(ws, checkouts.reads(on, place));
    again(ws, keep);
    const at = Date.now(), r = await checkouts.files(on, place, what(args), { wait: left(), keep });
    learned(ws);
    if (!r) throw no("not_there");
    if (r.state === "no_repo") return { place, state: "no_repo" };
    const state = r.state ?? (watches.held(ws).has(r.row.place) ? "reading" : undefined), whole = r.state !== "counting" && !(r.files.length === 0 && (state || ["gone", "reading", "slow", "unreadable"].includes(r.row.state)));
    // Not read to its end, or read and the same files: the parts go on as they began. `changed` is said once that's known, or
    // a large list on a busy Mac would be begun anew on and on.
    if (goesOn && (r.state || isDeepStrictEqual(r.files, l.files))) l.read = performance.now();
    else {
      let add = 0, del = 0, un = 0;
      for (const f of r.files) { if (f.add === undefined) un++; add += f.add ?? 0; del += f.del ?? 0; }
      const says = { files: r.files.length, ...(whole && { add, del, ...(un && { uncounted: un }) }), ...(state && { state }) };
      const n = numberOf(key, [bare(r.row), says, r.files]), time = l?.n === n && l.by === by ? Object.assign(l.time, { at }) : { at, by };
      l = { n, by, at, time, read: performance.now(), says, row: r.row, files: r.files };
      kept.delete(key);
      kept.set(key, l);
      if (kept.size > LISTS) kept.delete(kept.keys().next().value);
    }
  }
  if (next && args.n !== l.n) throw no("changed");
  if (args.since === l.n) return { n: l.n, at: l.at, same: true };
  const from = Math.min(l.files.length, Math.max(0, Math.trunc(args.from) || 0)), most = Math.min(PARTS, Math.max(1, Math.trunc(args.most) || PART)), rows = [];
  for (let i = from, bytes = 0; i < l.files.length && rows.length < most; i++) {
    bytes += Buffer.byteLength(JSON.stringify(l.files[i]));
    if (bytes > FULL && rows.length) break;
    rows.push(l.files[i]);
  }
  lists(ws, place, rows, l.time);
  return { n: l.n, at: l.at, what: what(args), ...(!next && { row: l.row }), ...l.says, from, rows };
}

// Why a path doesn't open, in the words of Files.
const stateOf = (args, { state, up, tree }) => ({ place: args.place, path: args.path, state, ...(up && { up }), ...(tree && { tree }) });
async function shutUp(ground, args) {
  const o = await open(ground, args.place, args.path, { dir: false });
  await o.h?.close();
  return o.state ? stateOf(args, o) : { place: args.place, state: "no_repo" };
}
// A call about one path. fn(on): what's asked of it.
async function about1(ground, args, fn) {
  const t = tick(LONG), found = pathOn(ground, args);
  found.catch(() => {});
  const f = await Promise.race([found, t.then(() => null)]);
  t.end();
  if (!f) return { place: args.place, path: args.path, state: "slow" };
  if (f.shut) {
    const r = await shutUp(ground, args);
    return f.bare && r.state === "gone" ? { place: args.place, state: "no_repo" } : r; // as for a folder that isn't there
  }
  const ok = await fn(f.on), names = f.on.seen?.names;
  if (ok.state || !names) return ok;
  // What may not be read any more when the answer leaves: the file itself, also one that's gone, and where it was before.
  const p = ground.places.find((x) => x.key === args.place);
  for (const n of [args.path, names.was]) if (n) notes.get(ground)?.at.push(path.join(p.at, n));
  return names.secret && args.show === true ? { ...ok, lock: true } : ok;
}

// The bytes of a picture for the screen: { head, read(at, most), check(), close() }, or { head } alone.
async function picture(ground, args) {
  const most = Math.min(4096, Math.max(16, Math.trunc(args.most) || 1600)), names = namesOf(args.path), old = args.side === "old";
  let lock = false, mark, from;
  if (old || args.for !== undefined) {
    // By the rules of the change it belongs to: a name it had before can have a lock.
    let seen = null;
    const says = await about1(ground, args, async (on) => { seen = await change.told(() => change.see(on, { ...args, what: args.for })); return seen.instead ?? {}; });
    if (says.secret) return { head: { no: "secret" } };
    if (says.state) return { head: says };
    lock = says.lock === true;
    if (old) {
      const was = seen.sides?.old ? { repo: seen.sides.old.repo, oid: seen.sides.old.key } : seen.before;
      if (!was) throw no(seen.kind === "same" ? "changed" : "not_there"); // somebody put it back, or it never had one
      const b = await change.told(() => change.blob(was.repo, was.oid, 64 * 1024 * 1024 + 1));
      [mark, from] = [was.oid.slice(0, 12), async () => b];
    }
  }
  let real = null;
  if (!old) {
    const o = await open(ground, args.place, args.path, { dir: false });
    if (!o.h) return { head: stateOf(args, o) };
    [mark, real] = [markOf(o.stat), o];
    lock ||= [args.path, o.path, o.at].some(isSecretName);
    if (lock && args.show !== true) { await o.h.close(); return { head: { no: "secret" } }; }
    from = async () => o.h; // pictures.js closes it
  }
  const s = await screen({ open: from, most, dir: folder() });
  if (!s.head) throw no("unreadable");
  const head = { name: names.at(-1) ?? "", ...s.head, mark, ...(lock && { lock }) }, none = async () => null;
  if (!head.size) return { head, read: async () => Buffer.alloc(0), check: none, close: none };
  if (s.file) {
    const h = await fs.promises.open(s.file);
    await fs.promises.rm(s.file, { force: true }); // it's read from what's open, so nothing is left whatever ends us
    return { head, read: (at, n) => readAt(h, at, n), check: none, close: () => h.close() };
  }
  if (old) { const b = await from(); return { head, read: async (at, n) => b.subarray(at, at + n), check: none, close: none }; }
  const o = await open(ground, args.place, args.path, { dir: false });
  if (!o.h) throw no("changed");
  const check = async () => { const now = await o.h.stat({ bigint: true }); return markOf(now) === mark && now.ctimeNs === real.stat.ctimeNs && now.nlink > 0n ? null : "changed"; };
  if (await check()) { await o.h.close(); throw no("changed"); }
  return { head, read: (at, n) => readAt(o.h, at, n), check, close: () => o.h.close() };
}
async function readAt(h, at, most) {
  const b = Buffer.alloc(most), { bytesRead } = await h.read(b, 0, most, at);
  return b.subarray(0, bytesRead);
}
const mine = `${PICTURES}/${process.pid}`;
function folder() { fs.mkdirSync(mine, { recursive: true, mode: 0o700 }); return mine; }
// What one that was killed left there. Another one that still runs keeps its own.
function tidy() {
  let all = [];
  try { all = fs.readdirSync(PICTURES); } catch {}
  for (const d of all) if (/^\d+$/.test(d) && !runs(Number(d))) fs.rmSync(`${PICTURES}/${d}`, { recursive: true, force: true });
}
const runs = (pid) => { if (pid === process.pid) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

const itself = (ground, args) => { notes.get(ground).at = [ground.places.find((p) => p.key === args.place)].filter((p) => p && !p.gone).map((p) => p.at); };
const CALLS = {
  changes: list,
  git_look: async (ground, args) => { const r = await gitLook(one, ground, args); itself(ground, args); return r; },
  pr_before: async (ground, args) => { const r = await prBefore(one, ground, args); itself(ground, args); return r; },
  changes_files: async (ground, args, ms) => { const r = await files(ground, args, ms); itself(ground, args); return r; },
  changes_file: async (ground, args) => withSeen(ground, args, await about1(ground, args, (on) => change.file(on, args))),
  changes_line: async (ground, args) => withSeen(ground, args, await about1(ground, args, (on) => change.line(on, args))),
  colors: (ground, args) => (args.what === undefined ? fileColors(ground, args) : about1(ground, args, (on) => change.colors(on, args))),
  screen: async (ground, args) => {
    const s = await picture(ground, args);
    if (!s.read) return { head: s.head };
    pictures.set(++handles, s);
    return { head: s.head, h: handles };
  },
};
async function fileColors(ground, args) {
  namesOf(args.path);
  const ok = await change.colors({ ground, places: ground.places, repos: {} }, args), c = notes.get(ground);
  return ok.mark !== undefined && args.show === true && [args.path, ...c.at].some(isSecretName) ? { ...ok, lock: true } : ok;
}
const pictures = new Map(); // handle -> what picture() gave
let handles = 0;
const HELD = {
  read: (s, m) => s.read(m.at, m.most),
  check: (s) => s.check(),
  close: async (s, m) => { pictures.delete(m.h); await s.close(); },
};

// Where it failed, for the log: what kind of error and the line of our own code. Its text could hold a name or a path.
const where = (e) => [e?.name, e?.code, /\n\s+at [^\n]*?([\w-]+\.js:\d+)/.exec(String(e?.stack))?.[1]].filter(Boolean).join(" ");

let working = 0;
async function answer(m) {
  const ws = m.ground?.ws, before = drops.get(ws);
  working++;
  try {
    if (Object.hasOwn(HELD, m.fn)) {
      const s = pictures.get(m.h);
      if (!s) throw no("failed");
      return say({ n: m.n, ok: await HELD[m.fn](s, m), at: [] });
    }
    if (!Object.hasOwn(CALLS, m.fn)) throw no("failed");
    const c = { at: [], ways: [] };
    notes.set(m.ground, c);
    const ok = await CALLS[m.fn](m.ground, m.args, m.ms ?? 1500), { at, ways } = notes.get(m.ground);
    say({ n: m.n, ok, at: [...new Set(at)], ways });
  } catch (e) { say({ n: m.n, error: e?.word ?? "failed", ...(!e?.word || e.word === "failed" ? { why: where(e) } : {}) }); } finally {
    working--;
    // Switched off meanwhile: what this call learned by the old ground goes, too. Is it followed again by now, it's read anew.
    if (drops.get(ws) !== before) { forget(ws); if (followed.has(ws)) say({ saved: { ws, trees: null } }); }
    weigh();
  }
}

// --- its life ---

const followed = new Set(); // workspaces
const drops = new Map();    // workspace -> how often it was switched off
function forget(ws) {
  watches.leave(ws);
  checkouts.drop(ws);
  change.drop(ws);
  colours.kept.clear(); // they aren't kept by workspace
  for (const map of [numbers, kept, asking, listed]) for (const k of map.keys()) if (k.startsWith(`${ws}\n`)) map.delete(k);
}
function end() {
  git.stop();
  try { fs.rmSync(mine, { recursive: true, force: true }); } catch {}
  process.exit(0);
}
let idle = null;
function rest() { clearTimeout(idle); idle = setTimeout(() => (followed.size || working || pictures.size ? rest() : end()), KEEP); }
// Its last answer has to arrive first: the worker would ask the next one all of it again, and take a second end for a failure.
// What's asked meanwhile is still answered, and what comes in its very last moment is asked of the next one (fileask.js).
let ending = null;
function weigh() {
  if (ending || working || pictures.size || process.memoryUsage.rss() <= LARGE) return;
  ending = setTimeout(() => { ending = null; if (!working && !pictures.size) end(); }, LAST);
}

process.on("message", (m) => {
  if (m.end) return end();
  if (m.watch) {
    for (const ws of followed) if (!m.watch.includes(ws)) followed.delete(ws);
    watches.only(m.watch);
    for (const ws of m.watch) { followed.add(ws); if (!watches.has(ws)) say({ saved: { ws, trees: null } }); } // a new process: it's asked for again, with its ground
    return;
  }
  if (m.past) {
    checkouts.past(m.past, m.gits);
    watches.past(m.past, m.gits);
    return;
  }
  if (m.drop) { followed.delete(m.drop); drops.set(m.drop, (drops.get(m.drop) ?? 0) + 1); return forget(m.drop); }
  if (m.fn === "changes" && m.args.follow && m.ground) followed.add(m.ground.ws); // here, so what's said after it counts after it
  rest();
  answer(m);
});
process.on("disconnect", end);
git.tells((pid, runs) => say({ git: pid, runs }));
tidy();
rest();
if (process.connected === false) end(); // the worker ended while this one began
say({ up: true });
