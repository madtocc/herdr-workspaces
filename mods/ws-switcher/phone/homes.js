// The workspaces as a phone may know them, from their files in ~/.herdr/workspaces: names, colours, groups, order, briefs
// and which folders are whose. It works with Herdr closed. defs.js reads the same files for the window, but runs in it.
//
// Reading a folder of the person's (Documents, say) may make macOS ask them first, and a read waits for the answer. So
// what's outside ~/.herdr is only ever read without holding up the worker.

import fs from "node:fs";
import path from "node:path";
import { readOrder, arrange, groupOf } from "../arrange.js";
import { cleanHidden } from "../hiddenwsfacts.js";
import { wsColorOf } from "../notif.js";
import { finishOf } from "../inboxfacts.js";
import { parseJsonc } from "../specfacts.js";
import { workspaceIds, isId, fold } from "./book.js";

export const BRIEF_MOST = 200 * 1024;
const FOLDER_AGAIN = 60000; // how old what's known of a workspace's folders may get
const KEEP = 1000;          // ms between two tries to write down what an off one was seen to have
const SLOW = 2000;          // ms a read outside ~/.herdr may hold the others up
const STUCK = 2;            // paths that may hang at once, and files being read: each holds one of node's four threads for files

export const no = (word, why) => Object.assign(new Error(why ?? word), { word });
export const under = (p, d) => Boolean(p && d) && (p === d || p.startsWith(d === "/" ? d : `${d}/`));
// Paths are compared in one accent form: the settings, git and the disk may each write a name in another one, and it's the
// same file. holds() is that. covers() leaves capitals out too, and is for what's switched off: its folder may be made only
// after its settings were read, in other capitals, and on a disk that tells them apart it hides one folder too many, never
// one too few. How deep one lies is counted in folders, not in signs.
const nfc = (p) => p.normalize("NFC");
export const holds = (dir, at) => Boolean(dir && at) && under(nfc(at), nfc(dir));
export const covers = (dir, at) => Boolean(dir && at) && under(fold(at), fold(dir));
const deep = (p) => (p === "/" ? 0 : p.split("/").length - 1);
const same = (a, b) => fold(a) === fold(b);
// What of a path comes below a folder it's in ("/src", or "").
const below = (p, d) => { const rest = p.split("/").slice(deep(d) + 1).join("/"); return rest && d !== "/" ? `/${rest}` : rest; };
// Where a path is, also one that isn't there yet: the closest folder above it that is, by its real path, and the rest as
// it's written. A link that leads to nothing yet is followed too.
async function whereIs(p, links = 40) {
  if (!p.startsWith("/")) return p;
  for (let d = p, rest = []; ; rest.unshift(path.basename(d)), d = path.dirname(d)) {
    try {
      const at = path.join(await fs.promises.realpath(d), ...rest);
      return rest.includes("..") ? whereIs(at, links) : at;
    } catch {}
    const to = links ? await fs.promises.readlink(d).catch(() => null) : null;
    if (to) return whereIs([to.startsWith("/") ? to : `${path.dirname(d)}/${to}`, ...rest].join("/"), links - 1);
    if (d === "/") return p;
  }
}
// The repo a worktree is of, as its .git file says it: …/repo/.git/worktrees/name. Null when none says.
function repoOf(at, trees) {
  for (let d = at; d.length > trees.length; d = path.dirname(d)) {
    let st;
    try { st = fs.lstatSync(`${d}/.git`); } catch { continue; }
    try {
      const m = st.isFile() && st.size < 4096 ? /^gitdir:[ \t]*(.+?)[ \t\r]*$/m.exec(fs.readFileSync(`${d}/.git`, "utf8")) : null;
      const g = m ? path.resolve(d, m[1]) : "", i = g.lastIndexOf("/.git/worktrees/");
      return i > 0 ? g.slice(0, i) : null;
    } catch { return null; }
  }
  return null;
}
const GITDIR = /^gitdir:[ \t]*(.+?)[ \t\r\n]*$/;
// What a folder's .git says, or null without one: { repo: its repo's git folder, main: it's no worktree, bare: that repo has
// no main checkout, beside: the folder that git folder is in, when a checkout may be there }. Kept in `kept` for a second at
// most, and only while .git and what names its repo stay as they are: it's asked for every file.
function gitAt(d, kept) {
  const mark = (f) => { const s = fs.statSync(f, { throwIfNoEntry: false, bigint: true }); return s && `${s.ino} ${s.ctimeNs} ${s.size}`; };
  const text = (f, most = 65536) => { const st = fs.statSync(f); if (!st.isFile() || st.size > most) throw no("unreadable"); return fs.readFileSync(f, "utf8"); };
  const is = mark(`${d}/.git`), had = kept.get(d);
  if (!is) return null;
  if (had?.is === is && Math.abs(Date.now() - had.at) < 1000 && mark(had.common) === had.names) return had;
  const git = fs.realpathSync.native(fs.statSync(`${d}/.git`).isDirectory() ? `${d}/.git` : path.resolve(d, GITDIR.exec(text(`${d}/.git`))[1]));
  const common = `${git}/commondir`, names = mark(common), o = { is, at: Date.now(), common, names, repo: git, main: !names };
  if (names) {
    o.repo = fs.realpathSync.native(path.resolve(git, text(common).trim()));
    o.bare = /^\s*bare\s*=\s*true\s*$/im.test(text(`${o.repo}/config`, 4 << 20)); // git writes a few lines there for each branch
    const up = path.dirname(o.repo);
    o.beside = path.basename(o.repo) === ".git" && fs.readdirSync(up).length > 1 ? up : null; // alone in there: nothing is checked out
  }
  if (kept.size > 500) kept.clear();
  kept.set(d, o);
  return o;
}
// For each worktree a real path is in, up to the folder `own`: the same path in its repo's main checkout. That's beside
// .git, or, with the git folder elsewhere, the one a workspace has (ours, theirs: the checkouts their folders are in). A bare
// repo has none: its own folder counts, and the same path in each checkout an off one has a folder in. Null when that can't
// be told, also when `tree`, a checkout herdr-ws-spec named, is none of our repos' now.
function inMain(at, own, tree, ours, theirs, kept) {
  const out = [];
  try {
    for (let d = path.dirname(at); !under(own, d); d = path.dirname(d)) {
      const g = gitAt(d, kept);
      if (d === tree && !ours.some((c) => g && c.repo === g.repo)) return null; // gone, or a clone of its own by now
      if (!g || g.main) continue; // a repo of its own or a submodule goes with the folder it lies in
      const same = (list) => list.filter((c) => c.repo === g.repo).map((c) => c.top + at.slice(d.length));
      const mains = g.bare ? [g.repo, ...same(theirs)] : same([...ours, ...theirs].filter((c) => c.main));
      if (g.beside && !g.bare) mains.push(g.beside + at.slice(d.length));
      if (!mains.length || (g.bare && theirs.some((c) => !c.repo))) return null;
      out.push(...mains);
    }
    return out;
  } catch { return null; }
}
// Where a path leads whose end may not be there. An error when that can't be told: a link to nowhere, say.
function leads(p) {
  const there = (f) => { try { return fs.lstatSync(f, { throwIfNoEntry: false }); } catch (e) { if (e.code !== "ENOTDIR") throw e; } };
  let d = p;
  while (!there(d)) d = path.dirname(d);
  return path.join(fs.realpathSync.native(d), p.slice(d.length));
}
// The checkout at a folder: { top, repo: its repo's git folder (null when that can't be told), main: it's no worktree }, or
// null when it's none.
async function checkoutAt(top) {
  const { stat, readFile, realpath } = fs.promises, gone = (e) => { if (e.code === "ENOENT" || e.code === "ENOTDIR") return null; throw e; };
  try {
    const st = await stat(`${top}/.git`).catch(gone);
    if (!st) return null;
    if (!st.isDirectory() && !st.isFile()) throw no("unreadable");
    const git = await realpath(st.isDirectory() ? `${top}/.git` : path.resolve(top, GITDIR.exec(await readFile(`${top}/.git`, "utf8"))[1]));
    const common = await readFile(`${git}/commondir`, "utf8").catch(gone);
    return { top, repo: common === null ? git : await realpath(path.resolve(git, common.trim())), main: common === null };
  } catch { return { top, repo: null, main: false }; }
}
const base = (p) => String(p).split("/").filter(Boolean).pop() ?? "";
const stampOf = (f) => { try { const s = fs.statSync(f, { bigint: true }); return `${s.ino} ${s.mtimeNs} ${s.size}`; } catch { return "none"; } };
const isThere = (f) => { try { fs.lstatSync(f); return true; } catch (e) { return e.code !== "ENOENT"; } };
// What a read answered, or null when it took too long. It goes on, and whoever asked looks after it.
const within = (read) => { let t; return Promise.race([read, new Promise((done) => { t = setTimeout(done, SLOW, null); })]).finally(() => clearTimeout(t)); };

// A text as a phone gets it: one line without control characters, at most n long, a cut one ending in "…".
export function short(s, n) {
  const t = [...String(s ?? "").replace(/[\p{Cc}\p{Zl}\p{Zp}\s]+/gu, " ").trim()];
  return t.length > n ? `${t.slice(0, n - 1).join("")}…` : t.join("");
}

// A group as the Mac reads it (defs.js), at most 40 characters, and never half a sign at the end.
export function groupText(s) {
  const t = s.trim().replace(/\s+/g, " ").slice(0, 40);
  return (s.isWellFormed() && !t.isWellFormed() ? t.slice(0, -1) : t).trim();
}

export class Homes {
  // keep(Map id -> { at, names }): writes down with the switches what an off one was seen to have (book.js), set by worker.js.
  constructor(home) { Object.assign(this, { home, root: `${home}/.herdr/workspaces`, seen: new Map(), good: new Map(), folders: new Map(), last: new Map(), gits: new Map(), dark: new Map(), keptAt: 0, keep: () => {}, keys: new WeakMap(), stuck: new Set(), reading: new Map(), looking: null, hangs: false, n: 0, index: null }); }

  // Every workspace there is, on or off, in no order that means anything. Only the gate hands them on.
  all() {
    const ids = workspaceIds(this.root);
    for (const id of this.seen.keys()) if (!ids.includes(id)) this.seen.delete(id);
    return ids.map((id) => {
      const file = `${this.root}/${id}/workspace.jsonc`, stamp = stampOf(file), had = this.seen.get(id);
      if (had?.stamp === stamp) return had.def;
      const def = this.read(id, file);
      this.seen.set(id, { stamp, def });
      if (!def.error) this.good.set(fold(id), def);
      return def;
    });
  }
  // All of them as they count for who owns what. off: the ids switched off, or null when that isn't known. was: what
  // book.js noted of each one that's off. One that's off and whose workspace.jsonc is broken or gone keeps the folders it
  // had (a gone one is marked so: it's in no list). When none are known of one whose folder is still there, `unsure` is
  // set: then no folder says whose anything is. lost: the ids that are off and have no file to read. And each one that's
  // off has every folder it had since it was switched off, whatever its file says now.
  view(off, was = {}) {
    const dark = off && new Set([...off].map(fold)), isOff = (id) => !dark || dark.has(fold(id));
    const all = this.all(), here = new Set(all.map((d) => fold(d.id))), lost = [];
    const had = (id) => this.good.get(fold(id)) ?? this.noted(id, was[fold(id)]);
    let unsure = false;
    if (dark) for (const k of this.dark.keys()) if (!dark.has(k)) this.dark.delete(k);
    const ever = (d) => (off ? this.ever(d, was[fold(d.id)]) : d);
    const out = all.map((d) => {
      if (!isOff(d.id)) return d;
      if (!d.error) return ever(d);
      const w = had(d.id);
      if (off) lost.push(d.id);
      if (!w) unsure = true;
      return w ? { ...ever(w), id: d.id, dir: d.dir, error: true } : d;
    });
    for (const id of off ?? []) {
      if (here.has(fold(id)) || !isId(id)) continue;
      const w = had(id);
      lost.push(id);
      if (w) out.push({ ...ever(w), id, gone: true });
      else if (isThere(`${this.root}/${id}`)) unsure = true;
    }
    this.tell(was);
    return Object.assign(out, { isOff, unsure, lost });
  }
  // One that's off, with what it had since it was switched off, as its mark says it and as it was seen here: the folders, by
  // where they really were too, that its file doesn't name any more are listed ones, and `names` are those of the folders its
  // root had, which say whose a worktree is once that's gone. The same object while nothing of that changes.
  ever(d, mark) {
    const k = fold(d.id), was = this.dark.get(k), a = this.about(was?.def ?? d);
    if (was && was.of === d && was.mark === mark && was.about === a) return was.def;
    const at = new Set([...(was?.at ?? []), ...(mark?.had?.at ?? [])]), names = new Set([...(was?.names ?? []), ...(mark?.had?.names ?? []), ...a.children]), now = new Set();
    for (const f of [d.root, ...d.listed]) for (const w of f?.startsWith("/") ? [f, a.real[f] ?? f] : []) { at.add(w); now.add(fold(w)); if (a.own) names.add(base(w)); }
    const gone = [...at].filter((p) => !now.has(fold(p))), def = { ...d, listed: [...d.listed, ...gone], names: [...names] };
    this.dark.set(k, { of: d, mark, about: a, at, names, def });
    return def;
  }
  // What the marks don't say yet. One that can't be written is tried again, and counts all the same.
  tell(marks) {
    if (Math.abs(Date.now() - this.keptAt) < KEEP) return;
    const found = new Map();
    for (const [k, { at, names }] of this.dark) {
      const m = marks[k];
      if (!m) continue;
      const more = { at: [...at].filter((p) => p !== m.root && !m.listed.includes(p) && !m.had?.at.includes(p)), names: [...names].filter((n) => !m.had?.names.includes(n)) };
      if (more.at.length || more.names.length) found.set(k, more);
    }
    if (!found.size) return;
    this.keptAt = Date.now();
    this.keep(found);
  }
  // A workspace as book.js noted it, for one that was never read here. Its folders are read like any other's from now on.
  noted(id, m) {
    if (!m) return null;
    const def = { id, dir: `${this.root}/${id}`, name: m.name ?? id, color: null, root: m.root, listed: m.listed, group: null, scratch: m.scratch === true, board: null, error: false };
    this.good.set(fold(id), def);
    return def;
  }
  // workspace.jsonc as the switcher reads it (defs.js loadDefs). One that doesn't parse: its id is its name.
  read(id, file) {
    const dir = `${this.root}/${id}`, bad = { id, dir, name: id, color: null, root: "", listed: [], group: null, scratch: false, board: null, error: true };
    let c;
    try { c = parseJsonc(fs.readFileSync(file, "utf8")); } catch { return bad; }
    if (!c || typeof c !== "object" || Array.isArray(c)) return bad;
    const expand = (p) => { const s = String(p ?? "").trim(), full = s === "~" || s.startsWith("~/") ? this.home + s.slice(1) : s; return full.length > 1 ? full.replace(/\/+$/, "") : full; };
    const root = expand(c.root);
    const listed = (Array.isArray(c.folders) ? c.folders : []).map((f) => { const e = expand(f); return e.startsWith("/") ? e : e === "." ? root : `${root}/${e}`; });
    const def = { id, dir, name: String(c.name || id), color: c.color ? String(c.color) : null, root, listed, scratch: c.scratch === true, board: c.board && typeof c.board === "object" ? c.board : null, error: false };
    return { ...def, group: groupOf({ ...def, group: typeof c.group === "string" ? short(groupText(c.group), 40) : null }) };
  }

  // What's in the folders and where they really are: { children, own (the root is the project itself), real: path -> real
  // path, checkouts: those the root and the listed folders are in }. Known a moment after a workspace is first seen, and looked at again each minute.
  key(def) {
    let k = this.keys.get(def);
    if (k === undefined) this.keys.set(def, k = [def.id, def.root, ...def.listed].join("\n")); // it's asked for each folder of each conversation
    return k;
  }
  // What was known of the same folders, else, while a change to them is being read, what was known before it.
  about(def) { return this.folders.get(this.key(def)) ?? this.last.get(def.id) ?? { at: 0, children: [], own: false, real: {}, checkouts: [] }; }
  // Whether every one's folders were read as they're written now. Until then nothing is compared and no file is read.
  known(defs) { return defs.every((d) => this.folders.has(this.key(d))); }
  // Reads what isn't known yet or is old. Workspaces that are off too: whose a folder is, is decided among all of them,
  // also with the folders one had before its file broke.
  look(now = Date.now()) {
    this.looking ??= (async () => {
      const defs = [...new Map([...this.all(), ...this.good.values(), ...[...this.dark.values()].map((x) => x.def)].map((d) => [this.key(d), d])).values()];
      const keep = new Set(defs.map((d) => this.key(d))), old = defs.filter((d) => !(Math.abs(now - (this.folders.get(this.key(d))?.at ?? 0)) < FOLDER_AGAIN));
      for (const k of this.folders.keys()) if (!keep.has(k)) { this.folders.delete(k); this.n++; }
      // One after another, so that a share that doesn't answer holds two threads at most.
      const found = [];
      for (const d of old) {
        const was = this.about(d), where = {};
        for (const p of new Set([d.dir, d.root, ...d.listed])) if (p) { const r = (await this.real(p)) ?? was.real[p]; if (r) where[p] = r; }
        found.push([d, { at: now, children: was.children, own: was.own, real: where, checkouts: was.at ? was.checkouts : [{ repo: null }] }]);
      }
      const tops = new Map();
      for (const [d, a] of found) {
        const inRoot = d.root ? await this.list(d.root) : [], ever = d.names ?? [];
        a.checkouts = (await this.checkouts([d.root, ...d.listed].filter(Boolean).map((f) => a.real[f] ?? f), tops)) ?? a.checkouts;
        if (inRoot) {
          a.children = inRoot.filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name).sort();
          if (ever.length) a.children = [...new Set([...a.children, ...ever])].sort();
          a.own = !d.listed.length && !d.scratch && await this.isProject(d.root, inRoot, a.children); // no folders listed: the root may be the project itself
        }
        this.folders.set(this.key(d), a);
        this.last.set(d.id, a);
        this.n++;
      }
    })().catch(() => {}).finally(() => { this.looking = null; });
    return this.looking;
  }
  // Reads until every one of defs() is known. A change that lands during a read takes one more.
  async settle(defs) {
    for (let i = 0; i < 3; i++) {
      await this.look();
      if (this.known(defs())) return;
    }
  }
  // Where a path really is, or would be. One on a share that doesn't answer takes too long: null, and it and what's in it aren't asked
  // again until it's through.
  async real(p) {
    if (this.stuck.size >= STUCK || [...this.stuck].some((s) => under(p, s))) return null;
    const read = whereIs(p).catch(() => p), r = await within(read);
    if (r === null) { this.stuck.add(p); read.finally(() => { this.stuck.delete(p); this.stale(); }); }
    return r;
  }
  stale() { for (const a of this.folders.values()) a.at = 0; }
  // A folder's entries, or null when that takes too long.
  list(p) { return this.one(p, () => fs.promises.readdir(p, { withFileTypes: true }).catch(() => [])); }
  // The checkouts these folders are in, or null as above. tops: folder -> what's there, for this look.
  async checkouts(folders, tops) {
    const out = new Set();
    for (const f of folders) for (let d = f; ; d = path.dirname(d)) {
      if (!tops.has(d)) { const r = await this.one(d, async () => [await checkoutAt(d)]); if (!r) return null; tops.set(d, r[0]); }
      if (tops.get(d)) out.add(tops.get(d));
      if (d === path.dirname(d)) break;
    }
    return [...out];
  }
  // One read. One that takes longer than 2 seconds is waiting for the person's yes to macOS: null, and no other is started
  // until it's through, so at most one ever hangs.
  async one(p, fn) {
    if (this.hangs || [...this.stuck].some((s) => under(p, s))) return null;
    const read = fn(), r = await within(read);
    if (r === null) { this.hangs = true; read.finally(() => { this.hangs = false; this.stale(); }); }
    return r;
  }
  // defs.js rootIsProject().
  async isProject(root, inRoot, children) {
    if (inRoot.some((e) => e.name === ".git")) return true;
    if (!inRoot.some((e) => !e.isDirectory() && !e.name.startsWith("."))) return false;
    for (const c of children) if ((await this.list(`${root}/${c}`))?.some((e) => e.name === ".git")) return false;
    return true;
  }
  foldersOf(def) { return def.listed.length ? def.listed : this.about(def).own ? [def.root] : []; }
  ways(def, p) { const r = this.about(def).real[p]; return r && r !== p ? [p, r] : [p]; }
  // How deep the folder lies in which one of these holds a path, or -1.
  depth(at, ways, off = false) { return Math.max(-1, ...ways.filter((w) => (off ? covers : holds)(w, at)).map(deep)); }

  // Who has the deepest claim on a path: [{ d, rooted }], more than one on a tie. The deepest root or listed folder that holds
  // it, else a worktree of Herdr's: by the repo its .git file names, else by its repo's name (main.js match()). Deep is meant
  // of where the folder really is, not of how it's written: a short link may lead far down. rooted: by its root.
  claims(at, defs) {
    const list = this.claimed(defs), held = at && this.up(fold(at), (p) => list.get(p));
    if (held) return held.map((x) => ({ ...x }));
    const trees = `${this.home}/.herdr/worktrees`;
    if (!this.isTree(at)) return [];
    const of = repoOf(at, trees), from = of && !this.isTree(of) ? this.claims(of, defs) : [];
    if (from.length) return from;
    const repo = below(at, trees).split("/")[1];
    return defs.filter((d) => this.about(d).children.some((c) => same(c, repo)) || this.foldersOf(d).some((f) => this.ways(d, f).some((w) => same(base(w), repo)))).map((d) => ({ d, rooted: false }));
  }
  // Whether it's a worktree Herdr made, or in one.
  isTree(at) { const trees = `${this.home}/.herdr/worktrees`; return covers(trees, at) && below(at, trees) !== ""; }
  // Every folder somebody claims, by where it is: folded path -> [{ d, rooted }]. The same as long as the workspaces and what's
  // known of their folders are.
  claimed(defs) {
    if (this.index?.defs === defs && this.index.n === this.n) return this.index.at;
    const at = new Map();
    for (const d of defs) for (const f of [d.root, ...this.foldersOf(d)]) for (const w of f ? this.ways(d, f).map(fold) : []) {
      if (!at.has(w)) at.set(w, []);
      const had = at.get(w).find((x) => x.d === d);
      if (had) had.rooted ||= f === d.root;
      else at.get(w).push({ d, rooted: f === d.root });
    }
    this.index = { defs, n: this.n, at };
    return at;
  }
  // The first answer on the way from a path up to the top.
  up(at, find) {
    for (let p = at; p;) {
      const r = find(p), i = p.lastIndexOf("/");
      if (r) return r;
      p = i > 0 ? p.slice(0, i) : i === 0 && p !== "/" ? "/" : "";
    }
    return null;
  }
  // Whose folder a path is in: of those with the deepest claim the one that's off, then the one with it as its root. Answers the workspace, or null, also while an off one's folders aren't known.
  owner(at, defs = this.all()) {
    if (defs.unsure) return null;
    const list = this.claims(at, defs), off = list.filter(({ d }) => defs.isOff?.(d.id) === true), of = off.length ? off : list;
    return (of.find((x) => x.rooted) ?? of[0])?.d ?? null;
  }
  // All of them, for what has to be asked of each one. While an off one's folders aren't known: none, as above.
  owners(at, defs = this.all()) { return defs.unsure ? [] : this.claims(at, defs).map((x) => x.d); }
  // The workspace whose own folder in ~/.herdr/workspaces a path is in, by its id, or null. Also of one that isn't there any
  // more. owner() doesn't know that folder.
  own(at, defs = this.all()) {
    if (typeof at !== "string") return null;
    const d = defs.find((x) => this.ways(x, x.dir).some((w) => covers(w, at)));
    if (d) return d.id;
    try { this.rootReal ??= fs.realpathSync(this.root); } catch {}
    for (const r of [this.root, this.rootReal]) if (r && covers(r, at) && below(at, r)) { const id = below(at, r).split("/")[1]; return isId(id) ? id : null; }
    return null;
  }
  // The project a path is in, by its folder's name. Only in the workspace itself: any other name would tell of another
  // one. A folder this one lists and an off one lists too is this one's to name: who the session is was said by its space.
  project(at, def, defs = this.all()) { return short(this.inside(at, def, defs)?.name, 60) || null; }
  // The same path from the workspace's folder on ("acme-app/src"), or null.
  shown(at, def, defs = this.all()) {
    const mine = at && this.own(at, [def]) === def.id ? this.ways(def, def.dir).find((w) => covers(w, at)) : null;
    return short(this.inside(at, def, defs)?.from ?? (mine ? `${def.id}${below(at, mine)}` : ""), 300) || null;
  }
  inside(at, def, defs) {
    if (!at) return null;
    const o = this.owner(at, defs);
    const held = this.foldersOf(def).flatMap((f) => this.ways(def, f).filter((w) => covers(w, at)).map((w) => [deep(w), f, w])).sort((a, b) => b[0] - a[0])[0];
    if (o?.id !== def.id) {
      const both = o && held && this.foldersOf(o).some((f) => this.ways(o, f).some((w) => same(w, held[2])));
      const theirs = both ? [o.root, ...this.foldersOf(o)].flatMap((f) => (f ? this.ways(o, f) : [])).filter((w) => covers(w, at)).map(deep) : [];
      if (!both || Math.max(...theirs) > held[0]) return null;
    }
    if (held) return { name: base(held[1]), from: base(held[1]) + below(at, held[2]) };
    for (const w of def.root ? this.ways(def, def.root) : []) if (covers(w, at)) { const from = below(at, w).replace(/^\//, ""); return { name: from.split("/")[0], from: from || base(def.root) }; }
    const tree = this.isTree(at) ? below(at, `${this.home}/.herdr/worktrees`).slice(1) : null;
    return tree ? { name: tree.split("/")[0], from: tree } : null;
  }

  // The list as the switcher shows it. defs: only those that are on. So a mark without a colour of its own, and a group
  // without a place in the order, take theirs among these alone, or they'd tell that there are others.
  // Each as its file is now: whoever asks may have waited since it had them, and a typed group is about what's there now.
  listed(defs) {
    const is = new Map(this.all().map((d) => [d.id, d]));
    defs = defs.map((d) => is.get(d.id) ?? d);
    let text = null;
    try { text = fs.readFileSync(`${this.root}/.order.json`, "utf8"); } catch {}
    let saved = readOrder(text);
    if (this.spelled) ({ defs, saved } = this.spelled.list(defs, saved)); // a group as it was typed on a phone
    const sorted = [...defs].sort((a, b) => Number(a.scratch) - Number(b.scratch));
    const hidden = new Set(cleanHidden(saved.hidden, defs.map((d) => d.id), defs.find((d) => d.scratch)?.id ?? null));
    const flat = arrange(sorted, saved).flatMap((it) => (it.group ? it.members : [it.ws]));
    return flat.map((d) => ({ id: d.id, name: short(d.name, 80) || d.id, color: hex(wsColorOf(d, flat)), group: d.group, hidden: hidden.has(d.id), scratch: d.scratch }));
  }

  // --- files of a workspace ---

  // Whether a real path may be read for this workspace: in its own folder, its root, a listed one or `tree` (a checkout
  // herdr-ws-spec named for it), and in nothing of an off one's that's deeper than its own. A worktree is whoever's its repo
  // is, wherever it lies: what's held back where the same path in the main checkout leads is held back in it too, and so is
  // what can't be told while one is off. While an off one's folders aren't known, only in its own folder.
  mayRead(at, def, defs, isOff, tree = null) {
    const own = this.ways(def, def.dir).at(-1);
    if (defs.unsure) return this.known(defs) && holds(own, at);
    const off = defs.filter((d) => d.id !== def.id && isOff(d.id));
    const deepest = (d, p, dark = false) => this.depth(p, [d.dir, d.root, ...d.listed].filter(Boolean).flatMap((f) => this.ways(d, f)), dark);
    const held = (p) => off.some((d) => covers(this.ways(d, d.dir).at(-1), p) || deepest(d, p, true) > deepest(def, p));
    if (!this.known(defs) || (deepest(def, at) < 0 && !holds(tree, at)) || held(at)) return false;
    if (!off.length) return true;
    const ours = this.about(def).checkouts, theirs = off.flatMap((d) => this.about(d).checkouts), seen = [at];
    const goes = (p, named) => inMain(p, own, named, ours, theirs, this.gits)?.every((m) => {
      const r = leads(m);
      return !held(r) && (seen.includes(r) || (seen.push(r), goes(r, null)));
    }) === true;
    try { return goes(at, tree); } catch { return false; }
  }
  // One read of a file, while there's a place for it. One that doesn't come back (macOS asking, a dead share) keeps its
  // place until it does. So there are two, and one file takes only one: asked for again, or with both held, it's
  // "failed" at once.
  async reads(file, fn) {
    for (;;) {
      const same = this.reading.get(file), ahead = same ? [same] : [...this.reading.values()];
      if (!same && ahead.length < STUCK) break;
      if ([...this.stuck].some((s) => under(file, s)) || ahead.every((r) => Date.now() - r.began >= SLOW)) throw no("failed", "a file doesn't open");
      await within(Promise.race(ahead.map((r) => r.over)));
    }
    let done;
    this.reading.set(file, { began: Date.now(), over: new Promise((r) => { done = r; }) });
    try { return await fn(); }
    finally { this.reading.delete(file); done(true); }
  }
  // A file's bytes, or an error with one of the gate's words: not_there for one that leads out, isn't a plain file or isn't
  // there. most: a longer one is too_long, or with `cut` only its start is read. may(realPath): whether it's allowed.
  bytes(file, may, most, cut = false) { return this.reads(file, () => this.readBytes(file, may, most, cut)); }
  async readBytes(file, may, most, cut) {
    let at, h;
    try { at = await fs.promises.realpath(file); } catch (e) { throw no(["ENOENT", "ENOTDIR", "ELOOP"].includes(e.code) ? "not_there" : "unreadable", String(e.code)); }
    if (!may(at)) throw no("not_there", "it leads out of its workspace");
    // Not through a link that's put there now, and a pipe doesn't make this wait.
    try { h = await fs.promises.open(at, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK); }
    catch (e) { throw no(["ENOENT", "ELOOP", "ENXIO"].includes(e.code) ? "not_there" : "unreadable", String(e.code)); }
    try {
      const st = await h.stat({ bigint: true });
      if (!st.isFile() || (await fs.promises.realpath(at)) !== at) throw no("not_there", "not a plain file");
      if (Number(st.size) > most && !cut) throw no("too_long");
      const b = Buffer.alloc(Math.min(Number(st.size), most) + (cut ? 0 : 1));
      let n = 0;
      while (n < b.length) { const { bytesRead } = await h.read(b, n, b.length - n, n); if (!bytesRead) break; n += bytesRead; }
      if (n > most) throw no("too_long"); // it grew
      return { bytes: b.subarray(0, n), stamp: `${st.ino} ${st.mtimeNs} ${st.size}`, at: Number(st.mtimeMs), cut: Number(st.size) > most };
    } catch (e) { throw e.word ? e : no("unreadable", String(e.code ?? e.message)); }
    finally { await h.close(); }
  }
  async brief(def, may) {
    let r;
    try { r = await this.bytes(`${def.dir}/BRIEF.md`, may, BRIEF_MOST, true); } catch (e) { if (e.word === "not_there") return null; throw e; }
    let b = r.bytes;
    if (r.cut) { let i = b.length; while (i > 0 && (b[i - 1] & 0xc0) === 0x80) i--; if (i > 0 && b[i - 1] >= 0xc0) b = b.subarray(0, i - 1); } // no half a character at the end
    return { text: textOf(b), at: r.at, cut: r.cut };
  }
}

// The exact text, a byte order mark too; bytes that aren't UTF-8 would change on the way, so they're unreadable.
export function textOf(bytes) {
  try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); } catch { throw no("unreadable", "not UTF-8"); }
}
const hex = (c) => { const m = /^#([0-9a-f]{3}|[0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(String(c)); return !m ? "#22a99a" : `#${m[1].length === 3 ? [...m[1]].map((x) => x + x).join("") : m[1]}`.toLowerCase(); };
export const finish = (def) => finishOf(def.board);
