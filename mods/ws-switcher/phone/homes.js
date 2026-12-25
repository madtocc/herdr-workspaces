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
const SLOW = 2000;          // ms a read outside ~/.herdr may hold the others up
const STUCK = 2;            // paths that may hang at once, and files being read: each holds one of node's four threads for files

export const no = (word, why) => Object.assign(new Error(why ?? word), { word });
export const under = (p, d) => Boolean(p && d) && (p === d || p.startsWith(d === "/" ? d : `${d}/`));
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

export class Homes {
  constructor(home) { Object.assign(this, { home, root: `${home}/.herdr/workspaces`, seen: new Map(), good: new Map(), folders: new Map(), last: new Map(), stuck: new Set(), reading: new Map(), looking: null, hangs: false }); }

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
  // set: then no folder says whose anything is. lost: the ids that are off and have no file to read.
  view(off, was = {}) {
    const dark = off && new Set([...off].map(fold)), isOff = (id) => !dark || dark.has(fold(id));
    const all = this.all(), here = new Set(all.map((d) => fold(d.id))), lost = [];
    const had = (id) => this.good.get(fold(id)) ?? this.noted(id, was[fold(id)]);
    let unsure = false;
    const out = all.map((d) => {
      if (!d.error || !isOff(d.id)) return d;
      const w = had(d.id);
      if (off) lost.push(d.id);
      if (!w) unsure = true;
      return w ? { ...w, id: d.id, dir: d.dir, error: true } : d;
    });
    for (const id of off ?? []) {
      if (here.has(fold(id)) || !isId(id)) continue;
      const w = had(id);
      lost.push(id);
      if (w) out.push({ ...w, id, gone: true });
      else if (isThere(`${this.root}/${id}`)) unsure = true;
    }
    return Object.assign(out, { isOff, unsure, lost });
  }
  // A workspace as book.js noted it, for one that was never read here. Its folders are read like any other's from now on.
  noted(id, m) {
    if (!m) return null;
    const def = { id, dir: `${this.root}/${id}`, name: m.name ?? id, color: null, root: m.root, listed: m.listed, group: null, scratch: false, board: null, error: false };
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
    return { ...def, group: groupOf({ ...def, group: typeof c.group === "string" ? short(c.group, 40) : null }) };
  }

  // What's in the folders and where they really are: { children, own (the root is the project itself), real: path -> real
  // path }. Known a moment after a workspace is first seen, and looked at again each minute.
  key(def) { return [def.id, def.root, ...def.listed].join("\n"); }
  // What was known of the same folders, else, while a change to them is being read, what was known before it.
  about(def) { return this.folders.get(this.key(def)) ?? this.last.get(def.id) ?? { at: 0, children: [], own: false, real: {} }; }
  // Whether every one's folders were read as they're written now. Until then nothing is compared and no file is read.
  known(defs) { return defs.every((d) => this.folders.has(this.key(d))); }
  // Reads what isn't known yet or is old. Workspaces that are off too: whose a folder is, is decided among all of them,
  // also with the folders one had before its file broke.
  look(now = Date.now()) {
    this.looking ??= (async () => {
      const defs = [...new Map([...this.all(), ...this.good.values()].map((d) => [this.key(d), d])).values()];
      const keep = new Set(defs.map((d) => this.key(d))), old = defs.filter((d) => !(Math.abs(now - (this.folders.get(this.key(d))?.at ?? 0)) < FOLDER_AGAIN));
      for (const k of this.folders.keys()) if (!keep.has(k)) this.folders.delete(k);
      // One after another, so that a share that doesn't answer holds two threads at most.
      const found = [];
      for (const d of old) {
        const was = this.about(d), where = {};
        for (const p of new Set([d.dir, d.root, ...d.listed])) if (p) { const r = (await this.real(p)) ?? was.real[p]; if (r) where[p] = r; }
        found.push([d, { at: now, children: was.children, own: was.own, real: where }]);
      }
      for (const [d, a] of found) {
        const inRoot = d.root ? await this.list(d.root) : [];
        if (inRoot) {
          a.children = inRoot.filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name).sort();
          a.own = !d.listed.length && !d.scratch && await this.isProject(d.root, inRoot, a.children); // no folders listed: the root may be the project itself
        }
        this.folders.set(this.key(d), a);
        this.last.set(d.id, a);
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
  // Where a path really is. One on a share that doesn't answer takes too long: null, and it and what's in it aren't asked
  // again until it's through.
  async real(p) {
    if (this.stuck.size >= STUCK || [...this.stuck].some((s) => under(p, s))) return null;
    const read = fs.promises.realpath(p).catch(() => p), r = await within(read);
    if (r === null) { this.stuck.add(p); read.finally(() => { this.stuck.delete(p); this.stale(); }); }
    return r;
  }
  stale() { for (const a of this.folders.values()) a.at = 0; }
  // A folder's entries. One that takes longer than 2 seconds is waiting for the person's yes to macOS: null, and no other is
  // read until it's through, so at most one read ever hangs.
  async list(p) {
    if (this.hangs || [...this.stuck].some((s) => under(p, s))) return null;
    const read = fs.promises.readdir(p, { withFileTypes: true }).catch(() => []), r = await within(read);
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

  // Whose folder a path is in: the deepest root or listed folder that holds it, a root before another's listed folder, else
  // a worktree of Herdr's: by the repo its .git file names, else by its repo's name (main.js match()). Deep is meant of where the folder really is, not of how
  // it's written: a short link may lead far down. Where two have the same claim and one is off, it's that one's. Answers the workspace, or null, also while an off one's folders aren't known.
  owner(at, defs = this.all()) {
    if (defs.unsure) return null;
    const off = (d) => defs.isOff?.(d.id) === true;
    let best = null, length = -1, rooted = false;
    for (const d of defs) for (const f of [d.root, ...this.foldersOf(d)]) {
      const deep = f ? Math.max(-1, ...this.ways(d, f).filter((w) => under(at, w)).map((w) => w.length)) : -1;
      if (deep < 0) continue;
      const isRoot = f === d.root, tie = deep === length;
      if (deep > length || (tie && off(d) && !off(best)) || (tie && off(d) === off(best) && isRoot && !rooted)) { best = d; length = deep; rooted = isRoot; }
    }
    if (best) return best;
    const trees = `${this.home}/.herdr/worktrees/`;
    if (!at?.startsWith(trees)) return null;
    const of = repoOf(at, trees), from = of && !of.startsWith(trees) ? this.owner(of, defs) : null;
    if (from) return from;
    const repo = at.slice(trees.length).split("/")[0];
    const named = defs.filter((d) => this.about(d).children.includes(repo) || this.foldersOf(d).some((f) => this.ways(d, f).some((w) => base(w) === repo)));
    return named.find(off) ?? named[0] ?? null;
  }
  // The project a path is in, by its folder's name. Only in the workspace itself: any other name would tell of another
  // one. A folder this one lists and an off one lists too is this one's to name: who the session is was said by its space.
  project(at, def, defs = this.all()) {
    if (!at) return null;
    const trees = `${this.home}/.herdr/worktrees/`, o = this.owner(at, defs);
    const held = this.foldersOf(def).flatMap((f) => this.ways(def, f).filter((w) => under(at, w)).map((w) => [w.length, f, w])).sort((a, b) => b[0] - a[0])[0];
    if (o?.id !== def.id) {
      const both = o && held && this.foldersOf(o).some((f) => this.ways(o, f).includes(held[2]));
      const theirs = both ? [o.root, ...this.foldersOf(o)].flatMap((f) => (f ? this.ways(o, f) : [])).filter((w) => under(at, w)).map((w) => w.length) : [];
      if (!both || Math.max(...theirs) > held[0]) return null;
    }
    if (held) return short(base(held[1]), 60) || null;
    for (const w of def.root ? this.ways(def, def.root) : []) if (under(at, w)) return short(at.slice(w.length + 1).split("/")[0], 60) || null;
    return at.startsWith(trees) ? short(at.slice(trees.length).split("/")[0], 60) || null : null;
  }

  // The list as the switcher shows it. defs: only those that are on. So a mark without a colour of its own, and a group
  // without a place in the order, take theirs among these alone, or they'd tell that there are others.
  listed(defs) {
    let text = null;
    try { text = fs.readFileSync(`${this.root}/.order.json`, "utf8"); } catch {}
    const saved = readOrder(text), sorted = [...defs].sort((a, b) => Number(a.scratch) - Number(b.scratch));
    const hidden = new Set(cleanHidden(saved.hidden, defs.map((d) => d.id), defs.find((d) => d.scratch)?.id ?? null));
    const flat = arrange(sorted, saved).flatMap((it) => (it.group ? it.members : [it.ws]));
    return flat.map((d) => ({ id: d.id, name: short(d.name, 80) || d.id, color: hex(wsColorOf(d, flat)), group: d.group, hidden: hidden.has(d.id), scratch: d.scratch }));
  }

  // --- files of a workspace ---

  // Whether a real path may be read for this workspace: in its own folder, its root, a listed one, or `more` (a checkout
  // herdr-ws-spec named for it), and in nothing of an off one's that's deeper than that. While an off one's folders aren't
  // known, only in its own folder.
  mayRead(at, def, defs, isOff, more = []) {
    if (defs.unsure) return this.known(defs) && under(at, this.ways(def, def.dir).at(-1));
    const deepest = (d, extra = []) => Math.max(-1, ...[d.dir, d.root, ...d.listed].filter(Boolean).flatMap((f) => this.ways(d, f)).concat(extra).filter((f) => under(at, f)).map((f) => f.length));
    const mine = deepest(def, more);
    return this.known(defs) && mine >= 0 && !defs.some((d) => d.id !== def.id && isOff(d.id) && (under(at, this.ways(d, d.dir).at(-1)) || deepest(d) > mine));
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
