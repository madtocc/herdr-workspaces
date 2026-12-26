// What of the Mac's disk a phone may see of a workspace, in one rule: a path is whose folder holds it closest. Folders are
// each workspace's root and projects, and the worktrees of their repos, wherever these lie. A repo is a folder's only when
// its git folder says so too: a file in a project can name any repo there is. One that's switched off wins a tie, has every
// worktree that lies in its folders or is of a repo of its, and when its folder lies in a repo, the same folder in each
// worktree of that repo: the files committed there are its files. In a workspace's own folders nothing opens
// that is another one's that's off, nothing of git's own folder, nothing Herdr keeps in ~/.herdr but worktrees, and
// nothing of the agents' conversations and Herdr's own state elsewhere (OWN), which tell of all workspaces.
//
// What isn't known is closed, never open, and only what the disk says isn't there (missing()) isn't: one of git's files that
// can't be read or is empty may say anything. It's looked at again, and then all it could be about is closed. What isn't known
// yet, because a disk is slow, is closed too, but said: "reading".
// The lists of worktrees are up to 10 seconds old and a repo may lie where nobody looks, so each folder on the way to a thing
// is asked for its own .git before the next name in it is (learn()). What such a .git closes is one rule, closes(), for the
// reader and for the worker, which hears of the .git files with what was opened.
//
// Fence runs in the worker and knows all workspaces. ground(ws) is what it says of one, as plain data; openIn() opens by
// that, also in another process. A thing is opened by its real path so that no part of it may be a link any more, and a
// folder is listed as /.vol/<device>/<inode>, the opened folder itself: whoever swaps a folder for a link meanwhile, by
// hand or a branch that's checked out, brings nothing from outside in. A hard link can't be told from a file.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { no, under, letters, holds, covers, deep } from "./homes.js";
export { holds, covers }; // how paths are compared is said there

const { O_RDONLY, O_NONBLOCK } = fs.constants;
export const NOFOLLOW_ANY = 0x20000000;                      // sys/fcntl.h: no part of the path may be a link, not only the last
export const OPEN = O_RDONLY | O_NONBLOCK | NOFOLLOW_ANY;    // and a pipe doesn't make it wait
const LONGEST = 4096;  // signs of a path
const AGAIN = 10000;   // ms after which worktrees are read again
const SLOW = 2000;     // ms one repo may take to say its worktrees
const STUCK = 2;       // repos that may hang at once: each holds one of node's four threads for files
const TRIES = 3;       // how often something that's swapped while it's opened, or can't be read, is tried
const SMALL = 65536;   // bytes of one of git's small files
const LARGE = 4e6;     // and of its settings: each branch has some lines there
const REPOS = 40;      // repos around the worktrees of one, and around theirs. Of one with more nothing is known
const COPIES = 2000;   // folders that these close in each other's
const YES = /^(true|yes|on|[+-]?0*[1-9]\d*[kmg]?)$/i; // as git reads it
const LINKS = 40;      // links behind each other
const SOON = 1000;     // ms the worktrees that a repo itself lists are kept, and how long whoever opens something in it waits for them
export const LONG = 20000; // ms that somebody waits for them who can
const OPENED = 5000;   // opened things whose .git files are remembered
const DATA = "/System/Volumes/Data";
const io = fs.promises;

export const placeKey = (ws, at) => (BigInt(`0x${crypto.createHash("sha256").update(`${ws}\0${at}`).digest("hex")}`) % 36n ** 12n).toString(36).padStart(12, "0");
export const isGit = (name) => name.toLowerCase() === ".git";
const hasGit = (at) => at.split("/").some(isGit);
const nameOf = (at) => at.slice(at.lastIndexOf("/") + 1);
const join = (dir, name) => (dir === "/" ? `/${name}` : `${dir}/${name}`);
const nfc = (p) => p.normalize("NFC"), fold = letters;
export const same = (a, b) => nfc(a) === nfc(b);
export const inOf = (at, dir) => at.split("/").slice(deep(dir) + 1).join("/");
const missing = (e) => e?.code === "ENOENT" || e?.code === "ENOTDIR";
const shut = (e) => e?.code === "EACCES" || e?.code === "EPERM";
const linkAt = (p) => io.lstat(p).then((s) => s.isSymbolicLink(), () => false);
const SWAPPED = Object.assign(new Error("swapped while it was looked at"), { code: "SWAPPED" }); // then it's looked at again

// Where a path really is, written as the disk has it. macOS leaves its second name for the disk in some of them.
export async function realOf(p) {
  const r = await io.realpath(p);
  if (!r.startsWith(`${DATA}/`)) return r;
  const s = r.slice(DATA.length), [a, b] = await Promise.all([r, s].map((x) => io.lstat(x, { bigint: true }).catch(() => null)));
  return a && b && a.dev === b.dev && a.ino === b.ino ? s : r;
}
// A path that git wrote down, as the disk has it, or null: it isn't there, or it goes through a link. One of git's files in
// here names a folder that may be swapped for a link right now, and what lies behind that is another repo.
const alike = (a, b) => fold(a) === fold(b);
export async function plain(p) {
  try {
    const r = await realOf(p);
    if (!alike(r, p)) return null;
    await (await io.open(r, OPEN)).close();
    return r;
  } catch { return null; }
}
// The same for one that isn't there (any more), or lies where nobody is let in: as far as it is, and the rest as it's written.
// Throws when the disk doesn't say.
export async function wouldBe(p) {
  for (let d = p, rest = []; ; rest.unshift(nameOf(d)), d = path.dirname(d)) {
    try { return [await realOf(d), ...rest].join("/").replace(/^\/\//, "/"); } catch (e) {
      if (!missing(e) && !shut(e) && !["ELOOP", "ENAMETOOLONG"].includes(e.code)) throw e;
      if (d === "/") return p;
    }
  }
}
// One of git's small files by its real path, or null: it isn't there. Throws when it is and can't be read, or is no file.
// Never a pipe, and nothing through a link.
async function small(file, most = SMALL) {
  let h;
  try { h = await io.open(file, OPEN); } catch (e) { if (missing(e)) return null; throw e; }
  try {
    const st = await h.stat();
    if (!st.isFile() || st.size > most) throw new Error("not one of git's small files");
    return (await h.readFile("utf8")).replace(/[\r\n \t]+$/, "");
  } finally { await h.close(); }
}
// What `read` makes of it, tried again while that's nothing: somebody writes the file just now. Null: it isn't there. Throws
// when it's there and still says nothing.
async function told(file, read = (text) => text) {
  for (let i = 1; ; i++) {
    let why = null;
    try { const text = await small(file); if (text === null) return null; const said = read(text); if (said) return said; } catch (e) { why = e; }
    if (i === TRIES) throw why ?? new Error("one of git's files says nothing");
    await wait(3 * i);
  }
}
const quiet = (p) => p.catch(() => null); // where nothing is closed or opened by it

// --- git's folders, read without git ---

// A folder as it stands there now: { at, stat, by: a way to it that follows no name, lead }. lead: where its .git says its git
// folder is, there or not: { to, own: it's right in there }, or null when it has none; { to: null, unsaid: true } when that
// can't be told, shut: because nobody is let into the folder at all. Asked of the opened folder, not of its
// name: whoever puts a link in its place meanwhile would have git's folder of another repo read out here. by: another way to
// the same folder, for one that was opened already. Something that's no folder has only a stat.
async function lookAt(at, by = at) {
  const h = await io.open(by, OPEN);
  try {
    const stat = await h.stat({ bigint: true });
    if (!stat.isDirectory()) return { at, stat, by: null, lead: null };
    const v = `/.vol/${stat.dev}/${stat.ino}`, known = await io.lstat(v).then(() => true, () => false);
    return { at, stat, by: known ? v : by, lead: await leadIn(at, known ? v : by) };
  } finally { await h.close(); }
}
const UNSAID = { to: null, own: false, unsaid: true };
async function leadIn(top, by) {
  const f = join(by, ".git"), said = async (file) => { const to = await told(file, (t) => /^gitdir: ?([^]+)$/.exec(t)?.[1]); return to && { to: path.resolve(top, to), own: false }; };
  for (let i = 1; i <= TRIES; i++) {
    try {
      const st = await io.lstat(f);
      if (st.isDirectory()) return { to: join(top, ".git"), own: true };
      if (st.isSymbolicLink()) { // to git's folder, or to a file that says where that is
        const to = path.resolve(top, await io.readlink(f)), is = await io.stat(to).catch((e) => { if (missing(e)) return null; throw e; });
        return (is?.isFile() ? await said(await realOf(to)) : null) ?? { to, own: false };
      }
      const lead = st.isFile() ? await said(f) : null; // a pipe isn't one for git either
      if (lead || !st.isFile()) return lead;
    } catch (e) {
      if (e.syscall === "lstat" && missing(e)) return null;
      if (e.syscall === "lstat" && shut(e)) return { ...UNSAID, shut: true };
    }
    await wait(3 * i);
  }
  return UNSAID;
}
// The same of a folder that didn't open. It may only not be listed, and what's in it opens by name all the same. What is no
// folder has none.
async function leadShut(top, by, e) {
  if (shut(e)) return leadIn(top, by);
  return io.lstat(by).then((s) => (s.isDirectory() ? UNSAID : null), (x) => (missing(x) ? null : UNSAID));
}
// gone: what it answers for a folder that isn't there.
export async function leadsTo(top, by = top, gone = null) {
  try { return (await lookAt(top, by)).lead; } catch (e) {
    if (e.code === "ELOOP") throw e;
    return missing(e) ? gone : leadShut(top, by, e);
  }
}
// The git folder of a folder by its real path, and the one its worktrees share: { git, common }, or null when it's no repo, or
// not this folder's. Both have to look like git's, because git may read all that's in them. What's in the folder proves
// nothing, since anybody may write a .git file, or a commondir into a .git folder. Null also when it can't be told. It's this folder's when the git folder
// lies in it, when it's an entry of its repo's worktrees that leads back here, or a submodule's that does.
// loose: also one that nothing proves, marked so. Then whoever asks has to see that it lies in the workspace's own folders.
export async function gitOf(top, { loose = false } = {}) {
  try {
    const l = await leadsTo(top);
    if (!l || l.unsaid) return null;
    const there = l.own ? l.to : await plain(l.to), git = there ?? (await realOf(l.to)); // else it's written through a link (/tmp is one)
    const c = await small(join(git, "commondir")), common = c ? await plain(path.resolve(git, c)) : git;
    if (!common || !(await hasHead(git)) || !(await isGitFolder(common))) return null;
    const back = await small(join(git, "gitdir")), of = path.dirname(git);
    if (back && nameOf(of) === "worktrees" && same(path.dirname(of), common) && same(await realOf(path.dirname(path.resolve(git, back))), top)) return { git, common };
    if (!there) return null;
    if ((holds(top, git) && holds(top, common)) || (!c && (await isModule(top, git)))) return { git, common };
    return loose ? { git, common, loose } : null;
  } catch { return null; }
}
// Whether a git folder is that of a submodule here: it lies with the submodules of the repo around, and names this folder.
async function isModule(top, git) {
  const at = await treeIn(git);
  if (!at || !same(await realOf(at), top)) return false;
  for (let d = top; d !== "/"; ) {
    d = path.dirname(d);
    if (await leadsTo(d)) { const g = await gitOf(d); return Boolean(g) && holds(join(g.git, "modules"), git); }
  }
  return false;
}
// Settings of git, which may be kept elsewhere behind a link: git goes there, and only what saysOf() looks for is taken.
const settingsIn = async (file) => { try { return await small(file, LARGE); } catch (e) { if (e.code !== "ELOOP") throw e; return small(await realOf(file), LARGE); } };
// What a git folder's own settings say of <section>.<name>: the last word, "true" for a name alone, null for none. The second
// file counts only where the first one says so, as for git. Throws when they can't be read.
async function saysOf(git, name, section = "core", files = ["config", "config.worktree"]) {
  let to = null;
  const its = new RegExp(`^\\s*${name}\\s*(?:=\\s*(.*)|[#;].*)?$`, "i");
  for (const f of files) {
    let here = false;
    if (f !== "config" && !YES.test((await saysOf(git, "worktreeConfig", "extensions", ["config"])) ?? "")) break;
    for (const line of ((await settingsIn(join(git, f))) ?? "").split("\n")) {
      const s = /^\s*\[([^\]]*)\](.*)$/.exec(line), v = its.exec(s ? s[2] : line);
      if (s) here = s[1].trim().toLowerCase() === section;
      if (here && v) to = (v[1] ?? (name === "worktree" ? "" : "true")).replace(/"((?:[^"\\]|\\.)*)"|\\(.)|\s*[#;].*$|\s+$/g, (_, q, e) => (q ?? e ?? "").replace(/\\(.)/g, "$1"));
    }
  }
  return to;
}
// The folder they name as its files' (core.worktree), or null.
async function treeIn(git) { const to = await saysOf(git, "worktree"); return to ? path.resolve(git, to) : null; }
// Whether a repo has no files of its own (core.bare), only worktrees. git says so of its main folder and refuses there.
const bareIn = async (common) => YES.test((await saysOf(common, "bare")) ?? "");
export const isBare = (common) => bareIn(common).catch(() => false);
export const isBareAt = async (top) => { const g = await gitOf(top, { loose: true }); return Boolean(g) && g.git === g.common && (await isBare(g.common)); };
// The closest repo around a folder, never the folder's own.
async function around(at) {
  for (let d = at; d !== "/"; ) { d = path.dirname(d); if ((await io.lstat(join(d, ".git")).then(() => true, () => false)) && (await gitOf(d, { loose: true }))) return d; }
  return null;
}
// What's checked out: { branch, commit }, one of them or none. Halfway through a rebase or a bisect it's still the branch.
export async function headOf(git) {
  const [head, merge, apply, bisect] = await Promise.all(["HEAD", "rebase-merge/head-name", "rebase-apply/head-name", "BISECT_START"].map((n) => quiet(small(`${git}/${n}`))));
  const of = (t) => (t?.startsWith("refs/heads/") ? t.slice(11) : null), ref = /^ref: ?([^]+)$/.exec(head ?? "")?.[1];
  const branch = of(ref) ?? of(merge) ?? of(apply) ?? (bisect && !/^[0-9a-f]{40,64}$/.test(bisect) ? of(bisect) ?? bisect : null);
  if (branch === ".invalid") return { branch: null, commit: null }; // a repo that keeps its refs in one table: only git can say
  return { branch, commit: !branch && /^[0-9a-f]{40,64}$/.test(head ?? "") ? head.slice(0, 7) : null };
}
// Whether a folder called .git lies apart too: none of the files its index knows is beside it. Then they're in another folder, whose .git is a
// link to this one, and that's the repo's own. Throws when the index is there and can't be read. An index that knows nothing gives no name away.
async function filesElsewhere(common) {
  if (!isGit(nameOf(common))) return false;
  let h;
  try { h = await io.open(join(common, "index"), OPEN); } catch (e) { if (missing(e)) return false; throw e; }
  try {
    const st = await h.stat({ bigint: true }), stamp = `${st.ino} ${st.mtimeNs} ${st.size}`, dir = path.dirname(common), here = (n) => io.lstat(join(dir, n)).then(() => true, (e) => { if (missing(e)) return false; throw e; });
    let had = indexes.get(common);
    if (had?.stamp !== stamp) had = { stamp, first: null, all: null };
    had.first ??= await indexNames(h, common, FIRST);
    for (const n of had.first) if (await here(n)) { keep(indexes, common, had); return false; } // nearly always the first one
    had.all ??= await indexNames(h, common, WHOLE);
    keep(indexes, common, had);
    for (const n of had.all) if (await here(n)) return false;
    return had.all.length > 0;
  } finally { await h.close(); }
}
const FIRST = 4096, WHOLE = 64e6, indexes = new Map(); // bytes of an index that are read; common folder -> what was found in it
const keep = (m, k, v) => { m.delete(k); m.set(k, v); if (m.size > 500) m.delete(m.keys().next().value); };
// The names on top that the first `most` bytes of an index have, each once.
async function indexNames(h, common, most) {
  const { size } = await h.stat(), b = Buffer.alloc(Math.min(size, most)), { bytesRead } = await h.read(b, 0, b.length, 0);
  if (bytesRead < 12 || b.toString("latin1", 0, 4) !== "DIRC") throw new Error("no index of git's");
  const v = b.readUInt32BE(4), n = b.readUInt32BE(8), id = /^sha256$/i.test((await saysOf(common, "objectformat", "extensions", ["config"])) ?? "") ? 32 : 20, out = new Set();
  let at = 12, name = "";
  for (let i = 0; i < n; i++) {
    let p = at + 40 + id; // times, numbers and the like, then the file's id
    if (p + 4 > bytesRead) break;
    p += b.readUInt16BE(p) & 0x4000 ? 4 : 2;
    let same = 0; // version 4 says how much of the last name goes, and what comes in its place
    if (v === 4) { let c = b[p++]; for (same = c & 127; c & 128; same = ((same + 1) << 7) | (c & 127)) c = b[p++]; }
    const end = b.indexOf(0, p);
    if (end < 0 || end >= bytesRead) break;
    name = (v === 4 ? name.slice(0, name.length - same) : "") + b.toString("latin1", p, end);
    out.add(name.split("/", 1)[0]);
    at = v === 4 ? end + 1 : at + ((end - at + 8) & ~7);
  }
  return [...out].map((x) => Buffer.from(x, "latin1").toString("utf8"));
}
// The worktrees of a repo as `git worktree list` has them, the main one with them: [{ at, git, branch, commit, gone, hollow }].
// One counts only when its own .git file leads back here: a list made by hand could name any folder. One whose folder isn't
// there is gone; git goes on listing it while it's locked, and until it tidies up. hollow: git's word for the main one, and its files are elsewhere.
async function treesOf(common) {
  const out = [], own = isGit(nameOf(common)), main = own ? path.dirname(common) : await quiet(treeIn(common)); // else a submodule's
  if (main && !(own && (await isBare(common)))) {
    const at = own ? main : await realOf(main).catch(() => main);
    if (same((await gitOf(at))?.git ?? "", common)) out.push({ at, git: common, gone: false, ...(await headOf(common)), ...((await filesElsewhere(common).catch(() => true)) && { hollow: true }) });
  }
  for (const n of (await io.readdir(`${common}/worktrees`).catch(() => [])).sort()) {
    const git = `${common}/worktrees/${n}`, to = await quiet(small(`${git}/gitdir`)); // where its .git file is
    if (!to) continue;
    const f = path.resolve(git, to);
    if (nameOf(f) !== ".git") continue;
    let at = null, gone = false;
    try { at = await realOf(path.dirname(f)); } catch (e) { if (!missing(e)) continue; const was = path.dirname(f); at = (await quiet(wouldBe(was))) ?? was; if (!alike(at, was)) at = was; gone = true; }
    if (!gone && !same((await gitOf(at))?.git ?? "", git)) continue;
    out.push({ at, git, gone, ...(await headOf(git)) });
  }
  return out;
}
// Whether a folder is git's own under another name: a bare repo, or one whose .git is a file that leads there. HEAD is no
// folder: on most disks one called "head" answers to that name.
const hasHead = (d) => io.lstat(join(d, "HEAD")).then((s) => !s.isDirectory(), () => false);
export async function isGitFolder(d) {
  if (!(await hasHead(d))) return false;
  return (await Promise.all(["objects", "refs"].map((n) => io.stat(`${d}/${n}`).then((s) => s.isDirectory(), () => false)))).every(Boolean);
}

// --- one workspace's ground ---

// The closest place a real path is in, or null: in none, or in what's switched off.
export function inside(ground, at) {
  let best = null;
  for (const p of ground.places) if (!p.gone && holds(p.at, at) && !(best && deep(best.at) >= deep(p.at))) best = p;
  return best && !ground.off.some((o) => deep(o) >= deep(best.at) && covers(o, at)) ? best : null;
}
// Whether what lies at this path is an off one's among the folders of all: the closest, and a tie is its.
export const isDark = ({ dark, lit }, at) => {
  const most = (l, has) => Math.max(-1, ...l.filter((d) => has(d, at)).map(deep)), n = most(dark, covers);
  return n >= 0 && n >= most(lit, holds);
};
// What a folder's .git ties it to, plain data: { at, to: where it leads, common, linked, main, trees, alone, near, late }.
// common: the folder its repo's worktrees share. linked: it's one of these, by a commondir, or by its path when git's folder
// isn't there any more. trees: the folders this repo itself lists, main: the one of them it's of, if it says so. alone: nothing
// in it says which that is (--separate-git-dir, or a .git that's a link to it). around: the folders around those trees whose .git leads to this same repo.
// near: the same of the folders around those trees and around git's folder that are other repos', and
// around theirs. trees is null when that can't be told: it's closed then; late: only not yet, because it's still being read.
// whole: it waits for the list as long as that takes, and leaves `near` out.
export async function linkOf(at, lead, whole = false) {
  const none = { at, to: [], common: at, linked: false, main: null, trees: null, alone: false, near: [], around: [], late: false };
  if (lead.unsaid) return none;
  try {
    const git = lead.own ? lead.to : await wouldBe(lead.to), c = await told(join(git, "commondir")), up = path.dirname(git);
    const lost = !c && !lead.own && nameOf(up) === "worktrees" && !(await isGitFolder(git)), common = c ? await wouldBe(path.resolve(git, c)) : lost ? path.dirname(up) : git;
    const one = { ...none, to: [...new Set([...(lead.own ? [] : [lead.to, git]), ...(lead.own && !c ? [] : [common])])], common, linked: Boolean(c) || lost };
    const [list, near] = await Promise.all(whole ? [listed(common).job, { near: [], around: [] }] : [soon(listed(common)), soon(nearOf(common))]);
    if (list === LATE || near === LATE) return { ...one, late: true };
    return list && near ? { ...one, ...list, ...near } : one;
  } catch { return none; }
}
async function linkAtLast(at, lead) { for (;;) { const l = await linkOf(at, lead); if (!l.late) return l; await read([l.common]); } } // for who waits however long it takes
const LATE = Symbol("late"), lists = new Map(), nears = new Map(); // common folder -> { began, until, over, job }
const now = () => performance.now(), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
// What was read of a repo, or the reading that's on its way. It's kept a second, one that took
// longer from its end on: whoever waited for it asks again only then. Null for what can't be read.
function once(all, common, read) {
  let e = all.get(common);
  if (e && !(e.over && now() >= e.until)) return e;
  const mine = (e = { began: now(), until: 0, over: false, job: null });
  all.delete(common);
  all.set(common, e);
  if (all.size > 500) all.delete(all.keys().next().value);
  e.job = read(common).catch(() => null).finally(() => { const t = now(); Object.assign(mine, { over: true, until: (t - mine.began < SOON ? mine.began : t) + SOON }); });
  return e;
}
const listed = (common) => once(lists, common, readList), nearOf = (common) => once(nears, common, readNear);
// What it says within a second of its beginning, or LATE.
async function soon(e) {
  if (e.over) return e.job;
  let t;
  try { return await Promise.race([e.job, new Promise((r) => { t = setTimeout(r, Math.max(0, SOON - (now() - e.began)), LATE); })]); } finally { clearTimeout(t); }
}
// Until what takes longer is there. commons: of these repos alone.
export const read = (commons = [...lists.keys(), ...nears.keys()]) => Promise.all(commons.flatMap((c) => [lists.get(c), nears.get(c)]).filter((e) => e && !e.over).map((e) => e.job)).then(() => {});
async function readList(common) {
  // One whose settings go on in another file may say something else there: then its main folder is one of them, to be safe.
  const own = isGit(nameOf(common)), said = await bareIn(common), bare = said && !/^\s*\[include/im.test((await settingsIn(join(common, "config"))) ?? ""), of = own ? (said || !(await filesElsewhere(common)) ? path.dirname(common) : null) : await treeIn(common);
  const main = of && !(own && bare) ? (own ? of : await wouldBe(of)) : null, trees = main ? [main] : [];
  const names = await io.readdir(join(common, "worktrees")).catch((e) => { if (missing(e)) return []; throw e; });
  await Promise.all(names.map(async (n) => {
    const git = `${common}/worktrees/${n}`, to = await told(`${git}/gitdir`), f = to && path.resolve(git, to);
    if (f && nameOf(f) === ".git") trees.push(await wouldBe(path.dirname(f)));
  }));
  return { trees, main, alone: !of && !bare };
}
// The other repos whose folders the trees of one or its git folder lie in, and those around theirs, as links. It waits for lists alone, never
// for another one of these: two repos may lie in each other's.
async function readNear(common) {
  const out = [], names = [], seen = new Set([common]), asked = new Set();
  for (const c of seen) {
    const list = await listed(c).job, dirs = [];
    if (!list || seen.size > REPOS) return null;
    for (const t of [...list.trees, isGit(nameOf(c)) ? path.dirname(c) : c]) for (let d = path.dirname(t); !asked.has(d); d = path.dirname(d)) { asked.add(d); dirs.push(d); }
    for (const l of await Promise.all(dirs.map(nearOne))) {
      if (!l) continue;
      if (!l.trees) return null;
      if (l.common !== common) out.push(l);
      else if (!l.linked) names.push(l.at); // the folder of this very repo, with a worktree in it
      seen.add(l.common);
    }
  }
  return { near: out, around: names };
}
async function nearOne(d) {
  if (await io.lstat(join(d, ".git")).then(() => false, (e) => missing(e) || shut(e))) return null;
  const lead = await leadsTo(d);
  return lead && linkOf(d, lead, true);
}
// What a folder's .git closes, of what's off now: paths, that folder itself or some in it.
// - The folder: its repo is an off one's, or in nobody's folder and an off one has a worktree of it, or it's one that lies apart
//   and whose own folder isn't known, wherever its git folder lies: an off one's may lead there (apart: those that are, [common, folder]). In the last two a folder that the settings of
//   one that's on name stays that one's. A repo is whose its git folder is, by where that really lies, and whose its own folder is:
//   the one it names, or that names it (apart) when it names none.
// - The off one's folder in any worktree of this repo, and what's always closed: the same one in here. So is the copy of what
//   another repo closes in one of these worktrees, and the copy of that one, until nothing new comes. Each repo has its
//   turn once in such a row: a file that's in one twice isn't anywhere.
// While its worktrees aren't known, or too many to say, all of it.
export function closes(world, link) {
  const { dark, always = [] } = world, { at, trees, near = [] } = link;
  if (!dark.length && !always.length) return [];
  if (!trees) return dark.length ? [at] : [];
  let more = [];
  for (let n = new Set(near.map((l) => l.common)).size; n > 0; n--) {
    const all = new Set([...more, ...near.flatMap((l) => step(world, l, more))]);
    if (all.size === more.length) break;
    if (all.size > COPIES) return dark.length ? [at] : [];
    more = [...all];
  }
  return step(world, link, more);
}
// The same of one repo alone. more: what's closed besides.
function step({ dark, lit, always = [], apart = [] }, { at, to, common, linked, main, trees: listed, alone, around = [] }, more) {
  const w = { dark: more.length ? [...dark, ...more] : dark, lit }, out = new Set(), of = [...apart.filter(([c]) => same(c, common)).map(([, top]) => top), ...around], trees = [...listed, ...of];
  const named = lit.some((d) => same(d, at)), nobodys = linked && !named && !lit.some((d) => holds(d, common));
  if (dark.length && (to.some((p) => isDark(w, p)) || (main && isDark(w, main)) || (linked && alone && of.some((t) => isDark(w, t))) || (linked && !named && alone && !of.length) || (nobodys && trees.some((t) => isDark(w, t))))) out.add(at);
  const tops = new Map(trees.map((t) => [fold(t), t]));
  tops.delete(fold(at));
  if (tops.size) for (const d of [...w.dark, ...always]) for (let up = path.dirname(fold(d)); ; up = path.dirname(up)) { const t = tops.get(up); if (t) out.add(join(at, inOf(d, t))); if (up === "/" || up === ".") break; }
  return [...out];
}
// Whether a git folder's files are elsewhere, and not in a folder of one that's on: beside it they'd all be told as deleted ones.
export const isHollow = async (ground, common) => ground.dark.length > 0 && !(ground.apart ?? []).some(([c, top]) => same(c, common) && !isDark(ground, top)) && filesElsewhere(common).catch(() => true);
// Whether a folder is a worktree of a repo that's an off one's, also when that repo isn't there any more: false, true, or
// { late: its repo } while that repo hasn't said it yet. That's closed as well, but whoever leaves it out says so. One that's
// being swapped, that's gone by now, or of which it can't be told, counts as one. Where nobody is let in there's nothing to close.
const GONE = {};
export async function strays(ground, dir, by = dir) {
  if (!ground.dark.length) return false;
  let l;
  try { l = await leadsTo(dir, by, GONE); } catch { return true; }
  if (l === GONE) return true;
  if (!l || l.shut) return false;
  const link = await linkOf(dir, l);
  return link.late ? { late: link.common } : closes({ ...ground, always: [] }, link).some((p) => same(p, dir));
}
// `ask` again until it isn't late any more, ms at most.
async function atLast(ask, lateOf, ms) {
  for (const end = now() + ms; ;) {
    const r = await ask(), late = lateOf(r);
    if (!late.length || now() >= end) return r;
    let t;
    await Promise.race([read(late), new Promise((d) => { t = setTimeout(d, end - now()); })]);
    clearTimeout(t);
  }
}
// The same for somebody who can wait. Only a repo that takes longer still is late.
export const straysAtLast = (ground, dir, ms = LONG) => atLast(() => strays(ground, dir), (s) => (s.late ? [s.late] : []), ms);

// The way to a thing: what's known of each folder on it, from the disk's own down, and the ground with what their .git files
// close added to `off`. stops: folders that can't be passed now, [folder, state, its repo]: "reading", its repo hasn't said its
// worktrees yet, "denied", nobody is let in.
const wayOf = (ground, had = []) => ({ ground: { ...ground, off: [...ground.off] }, by: new Map(had), links: [], stops: [] });
async function learn(way, at) {
  const more = [];
  for (let d = at; !way.by.has(d); d = path.dirname(d)) { more.push(d); if (d === "/") break; }
  await Promise.all(more.map(async (d) => {
    let one;
    try { one = await lookAt(d); } catch (e) {
      if (missing(e) || e.code === "ELOOP") throw SWAPPED; // it was there just now, and by its real path
      one = { at: d, stat: null, by: null, lead: await leadShut(d, d, e) };
    }
    way.by.set(d, one);
    if (!one.lead) return;
    const link = await linkOf(d, one.lead);
    way.links.push(link);
    if (way.ground.dark.length && (link.late || one.lead.shut)) way.stops.push([d, link.late ? "reading" : "denied", link.common]); else way.ground.off.push(...closes(way.ground, link));
  }));
}
const stopAt = (way, at) => way.stops.find(([d]) => holds(d, at))?.[1];
const lateOf = (way) => way.stops.filter(([, state]) => state === "reading").map(([, , common]) => common);
// Whether what was opened is what was learned of: each folder still the one that stands in the one before, by their numbers. A
// folder that was put in the place of another one between the two looks has another number.
async function held(way, at, stat) {
  const is = (a, b) => a.ino === b.ino && a.dev === b.dev, checks = [];
  const last = way.by.get(at)?.stat;
  if (last && !is(last, stat)) return false;
  for (let d = at; d !== "/"; d = path.dirname(d)) {
    const one = way.by.get(d), up = way.by.get(path.dirname(d));
    if (one?.stat && up?.by && one.stat.dev === up.stat.dev) checks.push(io.lstat(join(up.by, nameOf(d)), { bigint: true }).then((s) => is(s, one.stat), () => false));
  }
  return (await Promise.all(checks)).every(Boolean);
}
// A ground with what the .git files on the way to a real path close, or null: it's not to be told now. ms: how long to wait for
// a repo that hasn't said its worktrees yet.
export async function groundAt(ground, at, ms = 0) {
  const way = await atLast(async () => { const w = wayOf(ground); try { await learn(w, at); } catch { return null; } return w; }, (w) => (w ? lateOf(w) : []), ms);
  return !way || way.stops.length ? null : way.ground;
}

// The parts of a path on top, from the root down to `at`. What isn't this workspace's to see is left out.
export function upOf(ground, at, last = inside(ground, at)) {
  if (!last) return [];
  const part = (p) => ({ name: p.name, place: p.key, path: "", ...(p.branch ? { branch: p.branch } : {}) }), by = (k) => ground.places.find((p) => p.key === k);
  const below = (from, to) => {
    const out = [];
    for (let d = to; deep(d) > deep(from); d = path.dirname(d)) { const p = inside(ground, d); if (p) out.unshift(same(p.at, d) ? part(p) : { name: nameOf(d), place: p.key, path: inOf(d, p.at) }); }
    return out;
  };
  const chain = (p) => {
    const root = by(ground.root), project = p.kind === "tree" ? by(p.of) : null;
    if (p.kind === "root" || (!project && !root)) return [part(p)];
    if (project) return [...chain(project), part(p)];
    return holds(root.at, p.at) && !root.gone ? [part(root), ...below(root.at, path.dirname(p.at)), part(p)] : [part(root), part(p)];
  };
  return [...chain(last), ...below(last.at, at)];
}

// Where a link that leads to nothing would lead: "nowhere" when that's in here, else "outside", whether there's something
// or not. link: the link itself, in a folder by its real path.
async function dangling(way, link) {
  const ours = async (d) => { if (inside(way.ground, d)) await learn(way, d); return Boolean(inside(way.ground, d)); };
  let at = link;
  for (let i = 0; i < LINKS; i++) {
    let text;
    try { text = await io.readlink(at); } catch { break; }
    let d = text.startsWith("/") ? "/" : path.dirname(at), next = null;
    for (const n of text.split("/")) {
      if (!n || n === ".") continue;
      try { d = await realOf(join(d, n)); } catch (e) {
        if (await linkAt(join(d, n))) next = join(d, n);
        else if (shut(e)) return (await ours(d)) ? "denied" : "outside";
        break;
      }
    }
    if (!next) return (await ours(d)) ? "nowhere" : "outside";
    at = next;
  }
  return (await ours(path.dirname(at))) ? "nowhere" : "outside";
}

// One name after another from a real folder, so that what's outside is never asked anything: a name behind a link that
// leads out isn't looked for, and none in a folder that's an off one's. Answers { at } or { state, at: how far it came, rest:
// the names from there }. Throws SWAPPED where the disk said two things.
async function walk(way, from, names) {
  let at = from;
  const g = way.ground, left = [...names];
  // A folder's name is only said when it's there: macOS may put the name it was moved to outside behind where it was.
  const ends = async (state, d = at, rest = left) => { if (d !== from && !(await realOf(d).then((r) => same(r, d), () => false))) throw SWAPPED; return { state, at: d, rest }; };
  await learn(way, at);
  if (!inside(g, at)) return { state: "gone", at, rest: left, lost: true };
  while (left.length) {
    if (stopAt(way, at)) return ends(stopAt(way, at));
    const to = join(at, left[0]);
    let r;
    try { r = await realOf(to); } catch (e) {
      if (await linkAt(to)) return ends(await dangling(way, to));
      if (shut(e)) return ends("denied");
      if (missing(e) || e.code === "ENAMETOOLONG" || e.code === "ELOOP") return ends("gone");
      throw e;
    }
    const link = await linkAt(to);
    if (inside(g, r)) await learn(way, r); // and it has to be there: macOS may put a name from outside behind where it was
    if (!inside(g, r)) return ends(link ? "outside" : "gone");
    if (stopAt(way, r)) return ends(stopAt(way, r));
    if (hasGit(r)) return ends("git");
    at = r;
    left.shift();
  }
  if (stopAt(way, at)) return ends(stopAt(way, at));
  // Every folder from the place down: none may be git's own.
  const place = inside(g, at), all = [];
  for (let d = at; deep(d) >= deep(place.at); d = path.dirname(d)) { all.push(d); if (d === "/") break; }
  return (await Promise.all(all.map((d) => isGitFolder(way.by.get(d)?.by ?? d)))).some(Boolean) ? ends("git") : { at };
}

// The names of a path as a phone sends it. Whatever isn't one under a folder: not_there.
export function namesOf(rel) {
  if (typeof rel !== "string" || rel.length > LONGEST || rel.includes("\0") || /^[/~]/.test(rel)) throw no("not_there");
  const names = rel.split("/").filter((n) => n && n !== ".");
  if (names.includes("..")) throw no("not_there");
  return names;
}

// Opens a file or a folder in a workspace. place: a key, path: the names below it. dir: true wants a folder, false a file,
// left out takes either. Answers { h, stat, at, name, place, path, up, rows(), row(name) }: h is open, whoever asked reads from it alone
// and closes it; stat is of the opened thing, with bigint; place and path are those of the closest place; at is its real
// path, only for showing and for git. Or { state, place, path }, with `up` (and `tree`) for "gone", in the words of the
// phone's contract: gone, outside, nowhere, git, denied, other, folder, file, reading (its repo hasn't said yet which of its
// folders are whose). late(): the repos for which something was left out of rows() or row() for the same reason. links: the
// .git files on the way, for Fence.opened(); those that are late have it on them. between(at): a test's, right before it opens.
export async function openIn(ground, place, rel, { dir, between } = {}) {
  const names = namesOf(rel), start = ground.places.find((p) => p.key === place);
  if (!start) throw no("not_there");
  if (names.some(isGit)) return { state: "git", place, path: names.join("/") };
  for (let i = 0; i < TRIES; i++) {
    const r = await tryOpen(ground, start, names, dir, between);
    if (r) return r;
  }
  throw no("busy", "it was swapped each time while it was opened");
}
async function tryOpen(all, start, names, dir, between) {
  const way = wayOf(all), { ground } = way, again = (e) => e === SWAPPED || e.code === "EINVAL"; // EINVAL: what macOS says of a link that was taken away just then
  const not = (state, at, rest = []) => {
    const p = inside(ground, at) ?? start, rel = holds(p.at, at) ? inOf(at, p.at) : "";
    return { state, place: p.key, path: [rel, ...rest].filter(Boolean).join("/"), ...(state === "gone" ? { up: upOf(ground, at) } : {}) };
  };
  // Without its own folder: up ends at what it was in.
  const lost = () => {
    const of = start.kind === "tree" ? ground.places.find((p) => p.key === start.of) : null, up = of ? upOf(ground, of.at, of) : upOf(ground, start.at, start).slice(0, -1);
    return { state: "gone", place: start.key, path: names.join("/"), ...(start.kind === "tree" ? { tree: true } : {}), up };
  };
  if (start.gone) return lost();
  let real;
  try { real = await realOf(start.at); } catch (e) { if (missing(e)) return lost(); if (shut(e)) return not("denied", start.at, names); if (again(e)) return null; throw e; }
  if (!same(real, start.at)) return { state: "outside", place: start.key, path: names.join("/") }; // a link by now
  let w;
  try { w = await walk(way, start.at, names); } catch (e) { if (again(e)) return null; throw e; }
  const linked = (o) => Object.defineProperty(o, "links", { value: way.links }); // not among its keys: a state goes to the phone as it is
  if (w.lost) return linked(lost());
  if (w.state) return linked(not(w.state, w.at, w.rest));
  await between?.(w.at);
  let h;
  try { h = await io.open(w.at, OPEN); } catch (e) {
    if (missing(e) || e.code === "ELOOP") return null;
    if (shut(e)) return not("denied", w.at);
    if (["ENXIO", "EOPNOTSUPP", "ENOTSUP"].includes(e.code) || e.errno === -102) return not("other", w.at);
    throw e;
  }
  let keep = false;
  try {
    const stat = await h.stat({ bigint: true }), isDir = stat.isDirectory();
    if (!(await held(way, w.at, stat))) return null;
    if (!isDir && !stat.isFile()) return not("other", w.at);
    if (dir === true && !isDir) return not("file", w.at);
    if (dir === false && isDir) return not("folder", w.at);
    const p = inside(ground, w.at), one = { h, stat, at: w.at, name: same(w.at, p.at) ? p.name : nameOf(w.at), place: p.key, path: inOf(w.at, p.at), up: upOf(ground, w.at, p) };
    linked(one);
    if (isDir) {
      const l = new Listing(way, one);
      try { await l.look(); } catch (e) { if (shut(e)) return not("denied", w.at); if (missing(e) || e.word === "busy") return null; throw e; }
      Object.assign(one, { by: l.by, rows: () => l.rows(), row: (name) => l.row(name), hidden: () => l.hidden, late: () => [...l.late] });
    }
    keep = true;
    return one;
  } finally { if (!keep) await h.close(); }
}

// An opened folder's rows. `by` is its own number as a path, which follows no name.
class Listing {
  constructor(way, { at, stat }) { Object.assign(this, { way, ground: way.ground, at, stat, by: `/.vol/${stat.dev}/${stat.ino}`, named: false, hidden: [], late: new Set() }); }
  // Some disks (a stick, a share) can't be asked by number: then by name, and only while the name is still the opened folder.
  async look() {
    const s = await io.lstat(this.by, { bigint: true }).catch(() => null);
    if (s?.ino === this.stat.ino && s.dev === this.stat.dev) return void (await (await io.opendir(this.by)).close());
    Object.assign(this, { named: true, by: this.at });
    await this.held(async () => (await io.opendir(this.at)).close());
  }
  async held(fn) {
    if (!this.named) return fn();
    const same = async () => {
      let h;
      try { h = await io.open(this.at, OPEN); } catch { return false; }
      try { const s = await h.stat({ bigint: true }); return s.ino === this.stat.ino && s.dev === this.stat.dev; } finally { await h.close(); }
    };
    let last; // what two looks both say
    for (let i = 0; i < 4; i++) {
      if (!(await same())) break;
      const r = await fn(), text = JSON.stringify(r) ?? "";
      if (!(await same())) break;
      if (text === last) return r;
      last = text;
    }
    throw no("busy", "a folder was swapped while it was listed");
  }
  // Whether a folder in here is an off one's. While its repo hasn't said it yet it counts as one, and `late` has that repo:
  // then what's said of this folder isn't all there is.
  async closed(at, by) { const s = await strays(this.ground, at, by); if (s.late) this.late.add(s.late); return s; }
  // [{ name, type: "dir" | "file" | "link" | "other" }], in no order, without git's own folder and what's switched off.
  async rows() {
    const names = async () => { try { return await this.held(async () => (await io.readdir(this.by, { withFileTypes: true })).map((e) => ({ name: e.name, type: e.isDirectory() ? "dir" : e.isFile() ? "file" : e.isSymbolicLink() ? "link" : "other" }))); } catch (e) { throw e.word ? e : no("busy", String(e.code)); } };
    const touched = () => io.stat(this.by, { bigint: true }).then((s) => s.mtimeNs, () => null), was = await touched(), all = await names();
    const off = new Set(this.ground.off.filter((o) => covers(path.dirname(o), this.at) && deep(o) === deep(this.at) + 1).map((o) => fold(nameOf(o)))), out = all.filter((r) => !isGit(r.name) && !(off.has(fold(r.name)) && !inside(this.ground, join(this.at, r.name))));
    if (!this.ground.dark.length) return out;
    const dirs = out.filter((r) => r.type === "dir"), theirs = new Map();
    for (let i = 0; i < dirs.length; i += 256) await Promise.all(dirs.slice(i, i + 256).map(async (r) => { const s = await this.closed(join(this.at, r.name), join(this.by, r.name)); if (s) theirs.set(r, s); }));
    this.hidden = [...theirs].filter(([, s]) => s === true).map(([r]) => r.name);
    // A folder that was taken away after it was asked for its .git may have lost that first: an off one's worktree that goes just now.
    const still = dirs.length && (was === null || (await touched()) !== was) ? new Set((await names()).map((r) => r.name)) : null;
    return theirs.size || still ? out.filter((r) => !theirs.has(r) && (!still || r.type !== "dir" || still.has(r.name))) : out;
  }
  // Whether this very path is one of those that are off.
  shuts(at) { this.off ??= new Set(this.ground.off.map(fold)); return this.off.has(fold(at)); }
  // One row looked at: { kind: "dir" | "file" | "other", size, saved, at, link, leads }, null when it's gone. at: the real
  // path of a folder and of what a link in here leads to, never for a phone. leads: "outside" or "nowhere".
  async row(name) {
    if (typeof name !== "string" || !name || name.includes("/") || name === "." || name === ".." || isGit(name)) return null;
    const at = join(this.at, name);
    if (this.shuts(at) && !inside(this.ground, at)) return null;
    const looks = (s) => (s.isDirectory() ? { kind: "dir" } : s.isFile() ? { kind: "file", size: s.size, saved: Math.round(s.mtimeMs) } : { kind: "other" });
    let s;
    try { s = await this.held(async () => { const x = await io.lstat(join(this.by, name)); return { isLink: x.isSymbolicLink(), ...looks(x) }; }); } catch (e) { if (missing(e)) return null; throw e.word || !shut(e) ? e : no("unreadable", e.code); }
    const { isLink, ...row } = s;
    if (!isLink) return row.kind === "dir" ? ((await this.closed(at, join(this.by, name))) ? null : { ...row, at }) : row;
    const way = wayOf(this.ground, this.way.by), w = await walk(way, this.at, [name]).catch((e) => ({ state: e === SWAPPED ? "swapped" : "nowhere" }));
    if (w.state === "reading") for (const c of lateOf(way)) this.late.add(c);
    if (w.state === "outside" || w.state === "nowhere") return { kind: "other", link: true, leads: w.state };
    if (w.state === "gone") return null; // swapped just now
    if (w.state) return { kind: w.state === "git" ? "dir" : "other", link: true };
    let h;
    try {
      h = await io.open(w.at, OPEN);
      return (await held(way, w.at, await h.stat({ bigint: true }))) ? { ...looks(await h.stat()), link: true, at: w.at } : { kind: "other", link: true };
    } catch { return { kind: "other", link: true }; } finally { await h?.close(); }
  }
}

// --- all workspaces ---

// What Herdr and the agents keep in the home folder of all that was said and opened, whichever workspace it was in: nobody's
// files, and closed whatever is off. Two of ~/.herdr by name, because somebody may keep them elsewhere behind a link. The
// agents' are the places ws-history/scan.js reads. state_<n>.sqlite of Codex beside them.
const OWN = [".herdr", ".herdr/phone", ".herdr/workspaces", ".config/herdr-app/shared.json", ".local/state/herdr-core", ".claude/projects", ".claude/history.jsonl", ".codex/sessions", ".codex/archived_sessions", ".codex/history.jsonl", ".pi/agent/sessions", ".grok/sessions", ".local/share/opencode", ".gemini/antigravity-cli"];
const MOVED = { CLAUDE_CONFIG_DIR: ["projects", "history.jsonl"], CODEX_HOME: ["sessions", "archived_sessions", "history.jsonl"], PI_CODING_AGENT_DIR: ["sessions"], GROK_HOME: ["sessions"], XDG_DATA_HOME: ["opencode"], XDG_STATE_HOME: ["herdr-core"] }; // where a setting puts them

// The one for these workspaces, whoever asks first: files and texts go by the same.
const fences = new WeakMap();
export function fenceOf(homes, gate, log) {
  if (!fences.has(homes)) fences.set(homes, new Fence({ homes, look: () => gate.look(), log }));
  return fences.get(homes);
}
export class Fence {
  // homes: homes.js. look(): gate.js's, { all, on, isOff }. now(): the clock.
  constructor({ homes, look, now = Date.now, log = () => {} }) { Object.assign(this, { homes, look, now, log, repos: new Map(), reading: new Map(), stuck: new Set(), flying: new Set(), shut: OWN.map((n) => `${homes.home}/${n}`), herdr: [`${homes.home}/.herdr`], ways: new Map(), links: new Map(), asked: new Map(), claimed: new Set(), turns: 0, last: null }); }

  // The folders a workspace has by its settings, as they really are. all: also as they're written, for one that's off.
  folders(d, all = false) {
    const list = [d.root, ...d.listed, ...this.homes.foldersOf(d)].filter((p) => p?.startsWith("/"));
    return [...new Set(list.flatMap((p) => (all ? this.homes.ways(d, p) : [this.homes.ways(d, p).at(-1)])))].map(usual);
  }
  // Where repos may be: the root, the listed folders, what's directly in the root, and the repo each of them lies in.
  tops(d) {
    const root = d.root?.startsWith("/") ? usual(this.homes.ways(d, d.root).at(-1)) : null;
    const own = this.folders(d);
    return [...new Set([...own, ...(root ? this.homes.about(d).children.map((c) => join(root, c)) : []), ...own.map((f) => this.repos.get(f)?.up).filter(Boolean)])];
  }

  // Reads the repos of these folders whose worktrees aren't known or are old. One that hangs keeps what was known of it.
  async read(tops) {
    const { all, isOff } = this.look(), any = all.some((d) => isOff(d.id)); // what a .git closes is asked for only then
    const old = tops.filter((t) => { const had = this.repos.get(t); return !had || (any && had.link === undefined) || Math.abs(this.now() - had.read) >= AGAIN; });
    const one = (top) => this.reading.get(top) ?? this.reading.set(top, (async () => {
      while (this.flying.size && this.stuck.size + this.flying.size >= STUCK) await Promise.race(this.flying); // over all who ask
      if (this.stuck.size >= STUCK || [...this.stuck, ...this.homes.stuck].some((s) => under(top, s))) return;
      const read = (async () => {
        const gone = await io.lstat(top).then(() => false, missing), g = await gitOf(top, { loose: true }), proven = g && !g.loose, l = proven && !any ? null : await leadsTo(top), to = l && !l.own && !proven ? l.to : null;
        const git = g && { ...g, ...(await headOf(g.git)), trees: g.loose ? [] : await treesOf(g.common) };
        if (git) git.alone = isGit(nameOf(g.common)) ? (g.loose ? await filesElsewhere(g.common).catch(() => true) : git.trees.some((t) => t.hollow)) : !g.loose && (await readList(g.common).catch(() => null))?.alone === true;
        const one = { gone, up: this.claimed.has(top) ? await around(top) : null, to: to && (await wouldBe(to)), git, ...(any && { link: l && !l.shut ? await linkAtLast(top, l) : null }) }, had = this.repos.get(top);
        if (!had || JSON.stringify({ ...had, read: 0 }) !== JSON.stringify({ ...one, read: 0 })) this.turns++;
        this.repos.set(top, { ...one, read: this.now() });
      })().catch(() => {});
      let t;
      const turn = Promise.race([read, new Promise((r) => { t = setTimeout(r, SLOW, true); })]).then((slow) => {
        clearTimeout(t);
        this.flying.delete(turn);
        if (slow) { this.stuck.add(top); read.finally(() => this.stuck.delete(top)); }
      });
      this.flying.add(turn);
      await turn;
    })().finally(() => this.reading.delete(top))).get(top);
    let i = 0;
    await Promise.all([0, 1].map(async () => { while (i < old.length) await one(old[i++]); }));
  }
  // What's known of the repos in these folders, or of all with this git folder, is old: the next one who asks has them read anew.
  old(tops) { for (const t of tops) { const r = this.repos.get(t); if (r) r.read = -Infinity; } }
  oldOf(common) { this.old([...this.repos.keys()].filter((t) => this.repos.get(t).git?.common === common)); }
  // Until enough is known to say what's ws's: its own repos, and those of all that are off. The others' follow meanwhile, for
  // ownerOf(). Without ws: until all of it is.
  async ready(ws = null) {
    await this.homes.settle(() => this.look().all);
    { const { all, isOff } = this.look(); await this.homes.again(all.filter((d) => ws === null || d.id === ws || isOff(d.id))); }
    await this.close();
    const { all, isOff } = this.look(), tops = (l) => [...new Set(l.flatMap((d) => this.tops(d)))], every = tops(all), keep = new Set(every);
    this.claimed = new Set(all.flatMap((d) => this.folders(d, true)));
    const both = async (l) => { await this.read(tops(l)); await this.read(tops(l)); }; // then the repos around them, known by now
    for (const t of this.repos.keys()) if (!keep.has(t)) this.repos.delete(t);
    if (ws !== null) await both(all.filter((d) => d.id === ws || isOff(d.id)));
    const rest = both(all);
    if (ws === null) await rest;
  }

  // What world() says and what known() made of it, kept until something they go by is another: the settings, what's on, a
  // folder or a repo that was read. That's asked before anything is given out. Null while the folders of one aren't known.
  kept() {
    const { all, on } = this.look(), { homes } = this;
    if (all.unsure || !homes.known(all)) return null;
    const key = JSON.stringify([homes.version, homes.folders.size, this.turns, this.repos.size, on.map((d) => d.id), all.map((d) => [d.id, d.name, d.dir, d.root, d.listed, d.gone, d.error])]);
    if (this.last?.key !== key) this.last = { key, world: this.world(), grounds: new Map() };
    return this.last;
  }
  // Whose is what, by what's known now and what's on now: { dark, lit, trees, strong(at) }.
  world() {
    const { all, on, isOff } = this.look();
    const claims = all.flatMap((d) => this.folders(d, isOff(d.id)).map((at) => ({ d, at, off: isOff(d.id), root: at === usual(this.homes.ways(d, d.root).at(-1)) })));
    const strong = (at) => {
      let best = null;
      for (const c of claims) if ((c.off ? covers : holds)(c.at, at) && (!best || deep(c.at) > deep(best.at) || (deep(c.at) === deep(best.at) && ((c.off && !best.off) || (c.off === best.off && c.root && !best.root))))) best = c;
      return best;
    };
    // A repo that lies in a worktree of an off one's is that one's too, so what's found is looked at again until nothing comes.
    let w = this.sorted(claims, strong, []);
    for (let n = 0; ;) {
      const off = w.trees.filter((t) => t.off);
      if (off.length <= n) break;
      n = off.length;
      w = this.sorted(claims, strong, off);
    }
    return { all, on, claims, strong, trees: w.trees, apart: w.apart, dark: [...w.dark], lit: [...w.lit] };
  }
  // One look over all repos: { trees, apart, dark, lit }. strays: the folders that are known to be an off one's by a repo.
  sorted(claims, strong, strays) {
    const { all } = this.look(), any = claims.some((c) => c.off);
    // Whose something is that a repo is judged by, never by what that repo itself has.
    const whose = (at, common) => { let best = strong(at); for (const t of strays) if (t.common !== common && covers(t.at, at) && !(best && deep(best.at) > deep(t.at))) best = { at: t.at, d: t.d, off: true }; return best; };
    // Each repo once, with whose it is: the one its git folder lies with or its own folder, else whoever has a worktree of it,
    // one that's off before the others.
    const repos = new Map(), lost = [], apart = [], owners = new Map(), dark = new Set(claims.filter((c) => c.off).map((c) => c.at)), lit = new Set(claims.filter((c) => !c.off).map((c) => c.at));
    for (const d of all) for (const top of this.tops(d)) {
      const { git: g, to, link } = this.repos.get(top) ?? {};
      if (to && strong(to)?.off) lost.push({ at: top, common: null, off: true, d: strong(to).d, gone: false }); // its repo was removed
      if (!g && link?.linked && whose(top, link.common)?.off) apart.push([link.common, top]); // a worktree of an off one's that git has forgotten: it was moved by hand
      if (!g) continue;
      if (g.loose) { // nothing says that it's this folder's: known() looks whether it's in here. It brings no other folder with it
        const theirs = [g.git, g.common].map((p) => whose(p, g.common)).find((c) => c?.off), mine = whose(top, g.common);
        // But its worktrees are whose it is: an off one's, unless it's the git folder of another folder that's in one that's on, with its files.
        if (mine?.off && !(isGit(nameOf(g.common)) && !g.alone && strong(g.common)?.off === false)) { dark.add(g.common); owners.set(nfc(g.common), mine); }
        apart.push([g.common, top]);
        lost.push({ at: top, git: g.git, common: theirs ? null : top, real: g.common, loose: true, off: Boolean(theirs), d: theirs?.d ?? null, gone: false, branch: g.branch, commit: g.commit });
        continue;
      }
      for (const t of link?.around ?? []) apart.push([g.common, t]);
      const one = nfc(g.common), r = repos.get(one) ?? repos.set(one, { common: g.common, home: whose(g.common, g.common), alone: g.alone, has: [], trees: new Map() }).get(one);
      const mine = strong(top);
      if (mine) r.has.push(mine);
      r.trees.set(nfc(top), { at: top, git: g.git, gone: false, branch: g.branch, commit: g.commit, hollow: g.trees.some((t) => t.hollow && same(t.at, top)) });
      for (const t of g.trees) if (!r.trees.has(nfc(t.at))) r.trees.set(nfc(t.at), t);
    }
    const trees = lost;
    for (const r of repos.values()) {
      // One whose files are elsewhere is a plain folder, as for isHollow().
      if (any && !apart.some(([c, top]) => same(c, r.common) && !whose(top, r.common)?.off)) for (const [k, t] of r.trees) if (t.hollow) r.trees.delete(k);
      // A submodule's git folder lies with the repo around it, and it's still whose folder it is. So is one that lies apart.
      const main = [...r.trees.values()].find((t) => same(t.git, r.common)), its = owners.get(nfc(r.common)) ?? (main && whose(main.at, r.common));
      if (its?.off && !r.home?.off) { r.home = its; dark.add(r.common); }
      const of = r.home ?? r.has.find((c) => c.off) ?? r.has[0] ?? null;
      const unsure = any && r.alone && !apart.some(([c, top]) => same(c, r.common) && !whose(top, r.common)?.off); // as in closes()
      for (const t of r.trees.values()) {
        const by = strong(t.at), own = Boolean(by) && same(by.at, t.at); // a folder the settings name is that workspace's, unless the repo itself is an off one's
        const off = Boolean(by?.off || r.home?.off || (!own && (of?.off || unsure)));
        trees.push({ ...t, common: r.common, off, d: by?.off ? by.d : r.home?.off ? r.home.d : own ? by.d : of?.d ?? null });
      }
    }
    // The folder of an off one in a repo: the same one in every other worktree of that repo, and the copies of that one in the
    // repos around it, as in closes(). Each repo has its turn once in such a row.
    const tops = [...repos.values()].map((r) => ({ r, at: [...r.trees.values()].map((t) => t.at) }));
    for (const [c, top] of apart) { const x = tops.find((o) => same(o.r.common, c)); if (x) x.at.push(top); }
    const copies = claims.filter((c) => c.off).map((c) => ({ at: c.at, d: c.d, been: [] })), had = new Set(copies.map((c) => fold(c.at)));
    for (const c of copies) for (const x of tops) {
      if (c.been.includes(x) || copies.length > COPIES) continue;
      const of = x.at.filter((t) => fold(t) !== fold(c.at) && covers(t, c.at)).sort((p, q) => deep(q) - deep(p))[0];
      for (const t of of ? x.r.trees.values() : []) {
        const at = join(t.at, inOf(c.at, of));
        if (same(t.at, of) || had.has(fold(at))) continue;
        had.add(fold(at));
        copies.push({ at, d: c.d, been: [...c.been, x] });
        trees.push({ at, git: null, common: null, off: true, d: c.d, gone: false });
        dark.add(at);
      }
    }
    return { trees, apart, dark, lit };
  }
  // Nothing Herdr and the agents keep for themselves is a place or in one; the worktrees Herdr makes are.
  keeps(at) { return this.shut.some((h) => covers(h, at) && !(this.herdr.includes(h) && holds(`${h}/worktrees`, at))); }
  // Where that is now, as it's written and as it really is: somebody's ~/.claude is a link.
  async close() {
    const { homes } = this, { home } = homes, of = (d, names) => names.map((n) => `${d}/${n}`), said = Object.entries(MOVED).filter(([k]) => process.env[k]?.startsWith("/"));
    const codex = [`${home}/.codex`, ...said.filter(([k]) => k === "CODEX_HOME").map(([k]) => process.env[k])];
    const states = (await Promise.all(codex.map((d) => ([...homes.stuck].some((s) => under(d, s)) ? [] : io.readdir(d).then((l) => of(d, l.filter((n) => /^state_\d+\.sqlite/.test(n))), () => []))))).flat();
    const out = new Set(), was = new Map(this.shut.map((p) => [p, p]));
    for (const p of [...of(home, OWN), ...said.flatMap(([k, names]) => of(process.env[k], names)), ...states]) { out.add(p); const at = await homes.real(p); if (at) out.add(usual(at)); }
    for (const p of was.keys()) if (homes.stuck.size) out.add(p); // one that doesn't answer keeps what was known
    const herdr = await homes.real(this.herdr[0]);
    if (herdr) this.herdr = [...new Set([this.herdr[0], usual(herdr)])];
    if (out.size !== was.size || [...out].some((p) => !was.has(p))) { this.shut = [...out]; this.turns++; }
  }

  // What's known of a workspace now, without reading anything. null: it can't be told yet. Throws not_there for one that's off.
  known(ws) {
    const kept = this.kept(), w = kept?.world;
    if (!w) return null;
    const d = w.on.find((x) => x.id === ws);
    if (!d) throw no("not_there");
    if (!kept.grounds.has(ws)) kept.grounds.set(ws, this.groundOf(d, w));
    return kept.grounds.get(ws);
  }
  groundOf(d, w) {
    const { homes } = this, real = (p) => usual(homes.ways(d, p).at(-1)), about = homes.about(d);
    const mine = this.folders(d), here = (t) => t.off || !t.loose || [t.git, t.real].every((x) => mine.some((f) => holds(f, x)));
    const tree = new Map(w.trees.filter(here).map((t) => [nfc(t.at), t])), places = [];
    // What a .git on the way to it closes and no list knows: nothing in it opens (learn()), and it has no name here either.
    const shuts = new Map(), closed = (at) => {
      const by = [];
      for (let d = at; ; d = path.dirname(d)) {
        const l = this.repos.get(d)?.link;
        if (l && !shuts.has(d)) shuts.set(d, closes({ dark: w.dark, lit: w.lit, apart: w.apart }, l));
        by.push(...(shuts.get(d) ?? []));
        if (d === "/") return isDark({ dark: by, lit: w.lit }, at);
      }
    };
    const add = (kind, at, more = {}) => {
      if (places.some((p) => same(p.at, at)) || closed(at) || this.keeps(at) || hasGit(at) || w.strong(at)?.off || tree.get(nfc(at))?.off) return null;
      const t = tree.get(nfc(at)), p = { key: placeKey(d.id, at), kind, name: nameOf(at) || "/", at, of: null, branch: t?.branch ?? null, commit: t?.commit ?? null, gone: this.repos.get(at)?.gone ?? false, git: t?.git ?? null, ...more };
      places.push(p);
      return p;
    };
    const root = d.root?.startsWith("/") ? add("root", real(d.root)) : null;
    const listed = homes.foldersOf(d), projects = [];
    for (const at of listed.length ? listed.filter((p) => p.startsWith("/")).map(real) : root ? about.children.map((c) => join(root.at, c)) : []) { const p = add("project", at); if (p) projects.push(p); }
    longer(projects);
    // Worktrees stand with the project that is the repo itself, else the first that has one of it.
    const tops = [root, ...projects].filter((p) => p?.git).sort((a, b) => Number(tree.get(nfc(b.at)).git === tree.get(nfc(b.at)).common) - Number(tree.get(nfc(a.at)).git === tree.get(nfc(a.at)).common));
    for (const p of tops) for (const t of w.trees) if (t.common === tree.get(nfc(p.at)).common) add("tree", t.at, { of: p.key, gone: t.gone });
    const off = [...new Set([...w.dark, ...w.trees.filter((t) => t.off).map((t) => t.at), ...this.shut])].filter((o) => places.some((p) => covers(p.at, o)));
    return { ws: d.id, name: d.name, root: root?.key ?? null, places, off, dark: w.dark, lit: w.lit, apart: w.apart, always: this.shut, kept: { dir: homes.ways(d, d.dir).at(-1) }, home: homes.home };
  }
  // A workspace as openIn() and git.js take it, plain data, worktrees at most 10 seconds old:
  // { ws, name, root: the root's key or null, places: [{ key, kind: "root" | "project" | "tree", name, at, of, branch,
  // commit, gone, git }], off: what in them is switched off or Herdr's own, dark and lit: the folders of all that are off
  // and on, always: what's closed whatever is off, apart: closes(), kept: { dir }: the folder Herdr has for it, home }
  async ground(ws) {
    await this.ready(ws);
    const g = this.known(ws);
    if (!g) throw this.look().all.unsure ? no("failed", "whose some folders are isn't known") : no("busy", "folders are still being read");
    return g;
  }
  async places(ws) { return (await this.ground(ws)).places; }
  async open(ws, place, rel, how) { const r = await openIn(await this.ground(ws), place, rel, how); this.opened([noteOf(r)]); return r; }

  // What was opened, and the .git files on the way there (noteOf()): whoever has it still open, or watches it, is told by them
  // whether it's closed by now. The lists of worktrees alone don't know every one.
  opened(notes) {
    for (const { at, dir, links } of notes) {
      const whole = links.every((l) => l.trees), its = new Map(links.map((l) => [l.at, l]));
      if (at) {
        for (let d = at; ; d = path.dirname(d)) { if (!its.has(d)) this.links.delete(d); if (d === "/") break; } // no .git there any more
        this.ways.delete(at);
        this.ways.set(at, { dir, whole });
      }
      for (const [d, l] of its) if (l.trees) { this.links.delete(d); this.links.set(d, l); }
    }
    for (const m of [this.ways, this.links]) for (const at of m.keys()) { if (m.size <= OPENED) break; m.delete(at); }
  }
  linksTo(at) { const l = []; for (let d = at; ; d = path.dirname(d)) { if (this.links.has(d)) l.push(this.links.get(d)); if (d === "/") return l; } }
  // Whether what lies at this path is still ws's. was: the ground it was opened by, for what's closed since.
  allows(g, at, was = null) {
    const note = this.ways.get(at), links = this.linksTo(at);
    const more = (w) => links.flatMap((l) => closes(w, l));
    if (hasGit(at) || !inside({ ...g, off: [...g.off, ...more(g)] }, at)) return false;
    if (!was) return true;
    // A folder with something in it that was switched off meanwhile: that's among its rows.
    const old = new Set([...was.off, ...more(was)]);
    if ([...g.off, ...more(g)].some((o) => !old.has(o) && covers(at, o))) return false;
    // What isn't told by its way: which .git files are in a folder's folders, or a thing whose way isn't known.
    return (note?.whole && !note.dir) || g.dark.every((d) => was.dark.includes(d));
  }

  // Whether a real path may be read for this workspace as things stand now. undefined: not to be told yet, so no.
  mayRead(ws, at) {
    let g;
    try { g = this.known(ws); } catch { return false; }
    return g ? this.allows(g, at) : this.look().all.unsure ? false : undefined;
  }
  // For a file that isn't opened by openIn() but is read by its real path, one of a workspace's texts: opens it once by
  // that rule, or the closest folder there is when it isn't there yet, and keeps what came of it. Then opens() says it
  // without waiting. A disk or a repo that doesn't answer in time leaves it untold; what it says later counts the next time.
  async learn(ws, at) {
    const key = `${ws}\n${at}`, job = (ws ? this.tryOut(ws, at) : this.tryAlone(at)).catch(() => undefined).then((is) => { this.asked.delete(key); if (is !== undefined) this.asked.set(key, is); if (this.asked.size > OPENED) this.asked.delete(this.asked.keys().next().value); });
    let t;
    await Promise.race([job, new Promise((r) => { t = setTimeout(r, SLOW); })]);
    clearTimeout(t);
  }
  async tryOut(ws, at, ms = LONG) {
    const g = await this.ground(ws), p = inside(g, at);
    if (!p) return false;
    let d = at;
    while (!same(d, p.at) && (await io.lstat(d).then(() => false, missing))) d = path.dirname(d);
    const late = (o) => (o.state === "reading" ? o.links.filter((l) => l.late) : []);
    const r = await atLast(async () => {
      const o = await openIn(g, p.key, inOf(d, p.at));
      if (late(o).some((l) => this.links.get(l.at)?.common !== l.common)) this.asked.delete(`${ws}\n${at}`); // it lies in another repo by now: what was said of it no longer counts
      return o;
    }, (o) => late(o).map((l) => l.common), ms);
    await r.h?.close();
    if (!r.h && !["denied", "other"].includes(r.state)) return r.state === "reading" ? undefined : false; // it's there, so "gone" means that it's closed
    this.opened([{ ...noteOf(r), at, dir: false }]);
    return true; // whoever reads one that's denied hears that it can't be
  }
  // Whether such a file may be read as things stand now. undefined: not to be told yet, so no.
  opens(ws, at) {
    const is = this.asked.get(`${ws}\n${at}`), may = this.mayRead(ws, at);
    return may && is !== true ? is : may;
  }
  // A picture that a conversation shows, by its real path: the same rule, for whichever workspace that's on has it. own: its agent
  // keeps it for this very conversation, in a folder that's nobody's. Then it's enough that it's no off one's.
  async learnShown(at, own) {
    const late = Symbol("late"), end = this.now() + SLOW, d = this.ownerOf(at);
    if (own) return this.learn("", at);
    if (!d) { // nobody's, or in a worktree that isn't known yet
      if (!this.every || Math.abs(this.now() - this.every.at) >= AGAIN) this.every = { at: this.now(), job: this.ready().catch(() => {}) };
      let t;
      const was = await Promise.race([this.every.job, new Promise((r) => { t = setTimeout(r, Math.max(0, end - this.now()), late); })]);
      clearTimeout(t);
      if (was === late) return;
    }
    const ws = this.ownerOf(at)?.id;
    if (ws !== undefined && this.look().on.some((x) => x.id === ws)) await this.learn(ws, at);
  }
  // undefined: not to be told yet, so no.
  shows(at, own) {
    const w = this.kept()?.world, d = w && this.ownerOf(at);
    if (!w) return this.look().all.unsure ? false : undefined;
    if (d && !w.on.some((x) => x.id === d.id)) return false;
    if (!own) return d ? this.opens(d.id, at) : false;
    if (isDark(w, at) || this.linksTo(at).some((l) => closes(w, l).some((o) => covers(o, at)))) return false;
    return this.asked.get(`\n${at}`);
  }
  // Learns the .git files on the way to one that's in no workspace's folders.
  async tryAlone(at) {
    const w = this.kept()?.world;
    if (!w) return undefined;
    const way = await atLast(async () => { const x = wayOf({ dark: w.dark, lit: w.lit, apart: w.apart, off: [] }); await learn(x, at); return x; }, lateOf, LONG);
    if (way.stops.length) return undefined;
    this.opened([{ at, dir: false, links: way.links }]);
    return true;
  }
  // Whose a real path is, with the worktrees counted in: a workspace, on or off, or null.
  ownerOf(at) {
    const w = this.kept()?.world;
    if (!w) return null;
    const by = w.strong(at);
    let t = null;
    for (const x of w.trees) if (x.d && (x.off ? covers : holds)(x.at, at) && !(t && deep(t.at) >= deep(x.at))) t = x;
    if (t && (!by || deep(t.at) > deep(by.at) || (deep(t.at) === deep(by.at) && t.off))) return t.d;
    return by?.d ?? this.homes.owner(at, w.all);
  }

  // The gate's kind "file": a call with { ws, place, path }. What it gets as `on`: { ws, place, path, ground }, and it puts the
  // real path of what it opened in on.at (or several). Those are asked for once more right before the answer leaves, and
  // so is whether anything in there was switched off meanwhile.
  kind() {
    return {
      find: async ({ ws, place, path: rel }, now) => {
        if (typeof ws !== "string" || typeof place !== "string" || typeof rel !== "string" || !now.on.some((d) => d.id === ws)) return null;
        const ground = await this.ground(ws);
        return ground.places.some((p) => p.key === place) ? { ws, place, path: rel, ground, at: null } : null;
      },
      may: ({ ws, place }, _now, found) => {
        let g;
        try { g = this.known(ws); } catch { return false; }
        if (!g) return this.look().all.unsure ? false : undefined;
        if (!g.places.some((p) => p.key === place)) return false;
        return [found?.at ?? []].flat().every((x) => this.allows(g, x, found?.ground ?? null));
      },
    };
  }
}
// What to remember of an answer of openIn(): the real path when it opened, and the .git files that were seen on the way.
export const noteOf = (r) => ({ at: r.h ? r.at : null, dir: Boolean(r.h) && r.stat.isDirectory(), links: r.links ?? [] });
// A name that two projects have gets the folder above in front, until they differ.
function longer(projects) {
  for (let n = 2; n < 9; n++) {
    const twice = projects.filter((p) => projects.some((q) => q !== p && q.name === p.name));
    if (!twice.length) return;
    for (const p of twice) p.name = p.at.split("/").filter(Boolean).slice(-n).join("/");
  }
}
const usual = (p) => (p.startsWith(`${DATA}/Users/`) ? p.slice(DATA.length) : p);
