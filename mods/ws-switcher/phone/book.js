// The phones that may come in, and the few files beside them in ~/.herdr/phone. The worker (main.js) and the command
// (bin/herdr-ws-phone) both write them, so every change is made under one lock, on what the file says at that moment.
//
//   phones.json   { v: 1, phones: [{ id, name, kind, lineKey, signKey, added, confirmed, last, removed, how, told, seen, home }] }
//   options.json  { v: 1, awake, off: [workspace id], loose } (loose: also conversations that belong to no workspace)
//   switched.json { off, marks }: there once a switch was written, so that options.json gone missing later isn't taken for
//                 never having been written. off: what it last said, for repairing it. marks: of each one that's off, what
//                 its workspace.jsonc last said of its folders, so that it stays off under another folder name, and `had`:
//                 every folder it had since it was switched off and doesn't name any more, or by where it really was, and
//                 the names of those in its root. `folders`: the numbers on the disk of its own and its listed ones, so that beside.js
//                 knows them under another name. All of it is gone once it's switched on.
//   switch        on | off
//   home.json     { v: 1, on: true, router, hw, net, at, name }: the home network a phone may come in from without Tailscale.
//                 Not there, or not to be read: none
//
// Times are milliseconds. confirmed: when it first came in with its own key; only then it's on the list. removed: it stays
// here with both its keys. how: "page" (Remove), "line" (its line was taken out of authorized_keys by hand) or
// "uninstall" (with all lines). told: when the page showed that its line was gone. seen: Needs you's Dismiss. home: the
// home network's range that its last hello named, null for none, and not there in a list from before that was written down.
//
// off: the workspaces a phone gets nothing of. So one made later is on, and one that's deleted and made again under the
// same id stays off. Ids count without capitals and in one accent form. While an off one's folder is gone (or says other
// folders than before), a new one with its root or its name is off too, and is written down as such. One that lives in
// its own folder goes by its name only.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { parseJsonc } from "../specfacts.js";
import { homeIn } from "./homenet.js";
import { inLook } from "./onelook.js";
import { SameFile } from "./samefile.js";

export const fold = (id) => String(id).normalize("NFC").toLowerCase();

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
export const read = (file) => { try { return fs.readFileSync(file); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };

// A whole new file, renamed into place: nobody ever reads half of one. Only for this account.
export function write(file, text, mode = 0o600) {
  const tmp = `${file}.${process.pid}-${crypto.randomBytes(3).toString("hex")}`;
  try {
    fs.writeFileSync(tmp, text, { mode, flag: "wx" });
    fs.renameSync(tmp, file);
  } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
}
// What a write() that was cut left in a folder: nobody reads it, and what somebody typed may stand in it. One whose writer
// lives is left alone, unless it's too old to be its.
export function sweepDir(dir) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const n of names) {
    const pid = Number(/\.(\d+)-[0-9a-f]{6}$/.exec(n)?.[1]), f = `${dir}/${n}`;
    if (!pid) continue;
    try {
      let lives = pid !== process.pid;
      if (lives) try { process.kill(pid, 0); } catch (e) { lives = e.code !== "ESRCH"; }
      if (!lives || Date.now() - fs.lstatSync(f).mtimeMs > 60000) fs.unlinkSync(f);
    } catch {}
  }
}

// Whether the process that wrote this lock is gone: no such process, or one that started after the lock was made (its
// number was given out again), which is only asked of a lock older than any change takes.
function dead(pid, madeAt) {
  try { process.kill(pid, 0); } catch (e) { return e.code === "ESRCH"; }
  if (Date.now() - madeAt < 5000) return false;
  try {
    const began = Date.parse(execFileSync("/bin/ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { LC_ALL: "C" }, timeout: 3000 }).trim());
    return Number.isFinite(began) && began > madeAt + 1000;
  } catch { return false; }
}

// A dead writer's lock is moved away by one of those waiting: whoever makes the file named after that very lock. Two who
// both saw it dead can't both move it, or the second would move the first one's new lock.
function takeOver(lock, word) {
  const over = `${lock}.over-${word.replace(/[^a-z0-9-]/g, "")}`;
  try { fs.writeFileSync(over, "", { flag: "wx", mode: 0o600 }); }
  catch (e) {
    if (e.code !== "EEXIST") throw e;
    try { if (Date.now() - fs.statSync(over).mtimeMs > 10000) fs.rmSync(over, { force: true }); } catch {} // its maker died just here
    return;
  }
  try { if (read(lock)?.toString() === word) fs.renameSync(lock, `${over}.gone`); }
  finally { fs.rmSync(`${over}.gone`, { force: true }); fs.rmSync(over, { force: true }); }
}

// Runs fn while holding the lock. fn doesn't wait for anything, so a lock is held for milliseconds. most: how often to
// wait 25 ms for one that another program holds.
export function locked(lock, fn, most = 400) {
  const mine = `${process.pid}-${crypto.randomBytes(6).toString("hex")}`;
  for (let i = 0; ; i++) {
    try { fs.writeFileSync(lock, mine, { flag: "wx", mode: 0o600 }); break; }
    catch (e) {
      if (e.code !== "EEXIST") throw e;
      const held = () => Object.assign(new Error("another program holds the list of phones"), { held: true });
      if (i > 400) throw held();
      let word = "", at = Date.now();
      try { word = read(lock)?.toString() ?? ""; at = fs.statSync(lock).mtimeMs; } catch {}
      const pid = Number(word.split("-")[0]);
      // Empty: being written right now, unless it stays so.
      if (pid ? dead(pid, at) : word === "" && Date.now() - at > 5000) takeOver(lock, word);
      else if (i >= most) throw held();
      else pause(25);
    }
  }
  try { return fn(); } finally { if (read(lock)?.toString() === mine) fs.rmSync(lock, { force: true }); }
}

// One of the two switch files: null when nothing is there, else { text }, which is null when what's there can't be read
// (a folder, a link to nowhere, no rights).
function there(file) {
  try { fs.lstatSync(file); } catch (e) { return e.code === "ENOENT" ? null : { text: null }; }
  try { return { text: read(file)?.toString() ?? null }; } catch { return { text: null }; }
}
const texts = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");
const isMark = (m) => Boolean(m) && typeof m.mark === "string" && typeof m.name === "string" && typeof m.root === "string" && texts(m.listed) && texts(m.also) && (m.seen === undefined || texts(m.seen)) && (m.had === undefined || (texts(m.had?.at) && texts(m.had.names)));
// Whether two may be the same workspace under another folder name: the same root, or the same name. Either is enough, so
// that one whose code moved along with the rename is still found. A root that's the workspace's own folder says
// nothing: every one of that kind has it.
const alike = (a, b) => Boolean(a && b) && ((a.root !== "" && a.mark !== "root ." && a.mark === b.mark) || fold(a.name) === fold(b.name));
// Which folder this is, whatever it's called and wherever it lies: its number on the disk, and when it was made, because some disks give
// a number again. numbersOf: those noted in a mark, for beside.js alone: which one is off never goes by them.
export const numberOf = (stat) => `${stat.ino} ${stat.birthtimeNs}`;
export const numbersOf = (m) => (texts(m?.folders) ? m.folders : []);
// What one that's off had before, beside what its file says now: { had, folders }, each only when there's something.
function hadBy(rec, was) {
  const at = [...new Set([...(was?.had?.at ?? []), ...(was ? [was.root, ...was.listed] : [])])].filter((p) => p.startsWith("/") && p !== rec.root && !rec.listed.includes(p)), names = was?.had?.names ?? [];
  return { ...((at.length || names.length) && { had: { at: at.sort(), names } }), ...(numbersOf(was).length && { folders: was.folders }) };
}
const stampOf = (file, stat) => { try { const s = stat(file, { bigint: true }); return `${s.ino} ${s.mtimeNs} ${s.ctimeNs} ${s.size}`; } catch (e) { return e.code; } };
const isFolder = (file) => { try { return fs.lstatSync(file).isDirectory(); } catch { return false; } };
const aside = (file) => { if (isFolder(file)) fs.renameSync(file, `${file}.was-a-folder-${crypto.randomBytes(3).toString("hex")}`); };

const isPhone = (p) => p && typeof p === "object" && /^p[0-9a-f]{10}$/.test(p.id) && typeof p.name === "string" && typeof p.lineKey === "string" && typeof p.signKey === "string";

// The text of phones.json as a list. Anything else than a list of phones throws: a list that can't be read is never
// taken for an empty one.
export function parseList(text) {
  const j = JSON.parse(text);
  if (j?.v !== 1 || !Array.isArray(j.phones) || !j.phones.every(isPhone)) throw new Error("not a list of phones");
  return j.phones;
}

export class Book {
  // ranges: what a home network's range has to be in, for a test (homenet.js).
  constructor(dir, ranges) { this.dir = dir; this.ranges = ranges; this.lock = `${dir}/lock`; this.seen = null; this.list = []; this.recs = new Map(); this.same = new SameFile(); }
  file(name) { return `${this.dir}/${name}`; }

  // The list as the file has it now (read again only when the file changed). No file: no phones yet. Throws when it
  // can't be read.
  phones() {
    let st = null;
    try { st = fs.statSync(this.file("phones.json"), { bigint: true }); } catch (e) { if (e.code !== "ENOENT") { this.seen = null; throw e; } }
    const stamp = st ? `${st.ino} ${st.mtimeNs} ${st.size}` : "none";
    if (stamp === this.seen) return this.list;
    this.seen = null;
    const text = read(this.file("phones.json"));
    this.list = text === null ? [] : parseList(text.toString());
    this.seen = stamp;
    return this.list;
  }

  // fn gets the list (its own copy) and changes it, or returns another one; false: nothing to write. Answers the list. most: as for locked().
  change(fn, most) {
    return locked(this.lock, () => {
      const list = structuredClone(this.phones()), said = fn(list);
      if (said === false) return this.phones();
      write(this.file("phones.json"), `${JSON.stringify({ v: 1, phones: Array.isArray(said) ? said : list }, null, 1)}\n`);
      return this.phones();
    }, most);
  }
  // One phone changed by its id. Answers it, or null when it isn't there.
  edit(id, fn) {
    const one = (l) => l.find((p) => p.id === id);
    return one(this.change((l) => { const p = one(l); return p ? fn(p) : false; })) ?? null;
  }

  // The home network, or null: the switch is off. Or its file couldn't be read just now, which isn't kept: the next look reads it again.
  home() {
    let h = null;
    try { h = this.same.of(this.file("home.json"), () => homeIn(JSON.parse(read(this.file("home.json"))), this.ranges)); } catch {}
    return h && { ...h };
  }
  // fn gets what the file says then, and answers what it says from now on: null for off, undefined to leave it.
  changeHome(fn, most) {
    locked(this.lock, () => {
      const h = fn(this.home()), file = this.file("home.json");
      if (h !== undefined) aside(file);
      if (h) write(file, `${JSON.stringify(h)}\n`);
      else if (h === null) fs.rmSync(file, { force: true });
    }, most);
  }

  on() { return this.same.of(this.file("switch"), () => (read(this.file("switch"))?.toString() ?? "").trim() === "on"); }
  // { awake, off, was, loose }: off is a Set of ids, or null when the files don't say which are off. Then none is on: a file that
  // can't be read never opens a workspace. was: marks, as above. loose: there
  // only when the file says true, so a file that can't be read never opens those either. What it finds renamed or newer is written down here.
  options() { return inLook(this, () => this.optionsNow()); }
  optionsNow() {
    // Asked at every look of the gate, so it's worked out again only when a file it comes from changed.
    const present = this.present(), of = (file) => stampOf(file, fs.lstatSync) + stampOf(file, fs.statSync);
    const key = [of(this.file("options.json")), of(this.file("switched.json")), ...present.map((p) => `${p.k} ${p.stamp}`)].join("\n");
    if (key !== this.worked?.key || this.worked.unwritten) this.worked = { key, ...this.work(present) };
    const { awake, off, was, loose } = this.worked;
    return { awake, off: off && new Set(off), ...(was && { was }), ...(loose && { loose }) };
  }
  work(present) {
    const j = this.kept();
    if (!j) return { awake: false, off: null, was: null };
    let f = this.follow(j.off ?? [], present), unwritten = false;
    // It counts all the same. A look doesn't wait for the lock: the next one tries again.
    if (this.differs(f)) { try { f = locked(this.lock, () => this.writeDown(), 0) ?? f; } catch { unwritten = true; } }
    return { awake: j.awake === true, off: [...f.off, ...f.unread], was: Object.keys(f.marks).length ? f.marks : null, loose: j.loose === true, unwritten };
  }
  // options.json as an object that says which are off, or null. One rule: what's there and can't be read counts as "some
  // were off". So without the file, or without `off` in it, every workspace is on only while switched.json isn't there
  // either or says that none was off.
  kept() {
    const o = there(this.file("options.json")), s = this.switchedNow();
    if (!o) return s ? null : {};
    let j;
    try { j = JSON.parse(o.text); } catch { return null; }
    if (!j || typeof j !== "object" || Array.isArray(j)) return null;
    if (j.off !== undefined && !texts(j.off)) return null;
    if (j.off === undefined && s && s.off?.length !== 0) return null;
    return j;
  }
  // switched.json: null when it isn't there, else { off (null: it can't be read), marks }.
  switchedNow() {
    const s = there(this.file("switched.json"));
    if (!s) return null;
    try {
      const j = JSON.parse(s.text);
      if (!texts(j.off)) return { off: null, marks: {} };
      return { off: j.off, marks: Object.fromEntries(Object.entries(j.marks ?? {}).filter(([, m]) => isMark(m))) };
    } catch { return { off: null, marks: {} }; }
  }
  static switchedText(off, marks) { return `${JSON.stringify({ off, marks: Object.fromEntries(Object.entries(marks).sort()) })}\n`; }
  // Whether the two files don't say what follow() found. Nothing is written where no switch ever was.
  differs(f) {
    if (!there(this.file("options.json"))) return false;
    return f.added || there(this.file("switched.json"))?.text !== Book.switchedText(f.off, f.marks);
  }
  writeDown() { // under the lock, on what the files say now
    const j = this.kept();
    if (!j) return null;
    const f = this.follow(j.off ?? []);
    if (this.differs(f)) this.put(f, f.added ? j : null);
    return f;
  }
  // switched.json, and with `j` options.json too. A folder in a file's place is moved aside, never deleted.
  put({ off, marks }, j) {
    const one = (name, text) => {
      const file = this.file(name);
      aside(file);
      write(file, text);
    };
    const options = () => j && one("options.json", `${JSON.stringify({ ...j, v: 1, off })}\n`);
    // switched.json first, so there's no moment without both. A folder in its place is gone for a moment: then last.
    const later = isFolder(this.file("switched.json"));
    if (later) options();
    one("switched.json", Book.switchedText(off, marks));
    if (!later) options();
  }

  // What homes.js saw of those that are off, by their marks' names: { at: folders, names }, and beside.js: { folders: their numbers }.
  // It's added to their marks. Only when nobody else holds the lock, and never where no mark is.
  keep(found) {
    locked(this.lock, () => {
      const s = this.switchedNow();
      let more = false;
      for (const [k, { at = [], names = [], folders = [] }] of s?.off ? found : []) {
        const m = s.marks[k], had = m?.had ?? { at: [], names: [] }, next = { at: [...new Set([...had.at, ...at])].sort(), names: [...new Set([...had.names, ...names])].sort() };
        if (m && folders.some((n) => !numbersOf(m).includes(n))) { m.folders = [...new Set([...numbersOf(m), ...folders])].sort(); more = true; }
        if (!m || (next.at.length === had.at.length && next.names.length === had.names.length)) continue;
        m.had = next;
        more = true;
      }
      if (more) write(this.file("switched.json"), Book.switchedText(s.off, s.marks));
    }, 0);
  }

  // Every workspace now: { id, k (its id as it's compared), stamp (of its file), rec: what says which one it is, or null while that can't be
  // read }. A root in the workspace's own folder goes by where it is in there, so that a rename keeps it.
  present() {
    const home = path.resolve(this.dir, "../.."), root = `${home}/.herdr/workspaces`;
    let ids = [];
    try { ids = workspaceIds(root); } catch {}
    const expand = (p) => { const s = String(p ?? "").trim(), full = s === "~" || s.startsWith("~/") ? home + s.slice(1) : s; return full.length > 1 ? full.replace(/\/+$/, "") : full; };
    return ids.map((id) => {
      const file = `${root}/${id}/workspace.jsonc`, k = fold(id), stamp = stampOf(file, fs.statSync);
      const had = this.recs.get(file);
      if (had?.stamp === stamp) return { id, k, stamp, rec: had.rec };
      let rec = null;
      try {
        const c = parseJsonc(fs.readFileSync(file, "utf8"));
        if (c && typeof c === "object" && !Array.isArray(c)) {
          const at = expand(c.root), name = String(c.name || id), own = `${root}/${id}`;
          const listed = (Array.isArray(c.folders) ? c.folders : []).map((f) => { const e = expand(f); return e.startsWith("/") ? e : e === "." ? at : `${at}/${e}`; });
          const rel = at === own || at.startsWith(`${own}/`) ? `.${at.slice(own.length)}` : at;
          rec = { mark: at ? `root ${fold(rel)}` : "no root", root: at, listed, name, ...(c.scratch === true && { scratch: true }) };
        }
      } catch {}
      this.recs.set(file, { stamp, rec });
      return { id, k, stamp, rec };
    });
  }
  // What `off` means now. off: with the renamed ones; unread: off only for now, because their workspace.jsonc can't be
  // read while one that's off is missing; marks: of each one in `off`; added: whether `off` grew.
  follow(off, present = this.present()) {
    const had = this.switchedNow()?.marks ?? {};
    const out = [...off], dark = new Set(off.map(fold)), marks = {}, unread = [];
    for (let i = 0; i < out.length; i++) {
      const k = fold(out[i]), was = had[k], cur = present.find((p) => p.k === k);
      if (was && cur?.rec?.mark !== was.mark) { // gone, renamed, or another one took its folder name
        for (const p of present) {
          if (dark.has(p.k) || was.also.includes(p.k)) continue;
          if (alike(p.rec, was)) { dark.add(p.k); out.push(p.id); }
          else if (!p.rec && !cur && !was.seen?.includes(p.k)) { dark.add(p.k); unread.push(p.id); }
        }
      }
      // also: who was alike, or couldn't be read, while it was there. Those aren't it under another name. seen: everyone
      // who was there then: one of them whose file breaks later isn't taken for it.
      const others = present.filter((p) => p.k !== k), seen = others.map((p) => p.k).sort();
      if (cur?.rec) marks[k] = { ...cur.rec, ...hadBy(cur.rec, was), also: others.filter((p) => !p.rec || alike(p.rec, cur.rec)).map((p) => p.k).sort(), seen };
      else if (was) marks[k] = cur ? { ...was, seen } : was;
    }
    return { off: out, unread, marks, added: out.length > off.length };
  }
  // For one that isn't there yet (newws.js): whether follow() would take it for one that's off under another folder name, now or once that
  // one is gone. So it's the same answer whether that one is there, renamed, deleted or its file can't be read. rec: as in present().
  // Only reads. Throws while the files don't say what's off.
  takenForOff(rec) {
    const j = this.kept(), s = this.switchedNow();
    if (!j || (s && !s.off)) throw Object.assign(new Error("what's off can't be read"), { unread: true });
    const off = j.off ?? [];
    return [...off.map((id) => s?.marks[fold(id)]), ...Object.values(this.follow(off).marks)].some((m) => alike(rec, m));
  }
  // next: { awake }, { loose } or { ws, on } (one workspace's switch). all(): every workspace folder there is. A file that can't be
  // read gets them all as off first, and what was off before, so no write switches one on that nobody pressed.
  setOptions({ ws, on, ...next }, all = () => []) {
    locked(this.lock, () => {
      const s = this.switchedNow(), was = this.kept() ?? { off: [...all(), ...(s?.off ?? [])] };
      let off = [...new Set(this.follow(was.off ?? []).off)];
      if (ws !== undefined) {
        const k = fold(ws);
        off = off.filter((x) => fold(x) !== k);
        if (!on) off.push(ws);
        else {
          // Switched on under its new name: the old one goes, or it would be off again at the next look.
          const present = this.present(), me = present.find((p) => p.k === k);
          off = off.filter((x) => { const m = s?.marks[fold(x)]; return !(alike(me?.rec, m) && !m.also.includes(k) && !present.some((p) => p.k === fold(x) && p.rec?.mark === m.mark)); });
        }
      }
      const f = this.follow(off.sort());
      this.put(f, { ...was, ...next });
    });
  }
}

// Every workspace's id, by its folder in ~/.herdr/workspaces: the ones the switcher lists (a link to a folder isn't one
// there either). Throws when that folder is there and can't be read.
export const isId = (id) => typeof id === "string" && /^[^./\p{Cc}][^/\p{Cc}]*$/u.test(id);
export function workspaceIds(root) { return inLook(`ids ${root}`, () => idsNow(root)); }
function idsNow(root) {
  return entries(root).filter((d) => isId(d.name) && d.isDirectory() && fs.existsSync(`${root}/${d.name}/workspace.jsonc`)).map((d) => d.name).sort();
}
// Every folder there, a workspace or not at this moment: what a repair of options.json switches off.
export const folderIds = (root) => entries(root).filter((d) => isId(d.name) && (d.isDirectory() || d.isSymbolicLink())).map((d) => d.name).sort();
function entries(root) {
  try { return fs.readdirSync(root, { withFileTypes: true }); } catch (e) { if (e.code !== "ENOENT") throw e; return []; }
}

// On the page: came in with its own key, and not removed.
export const onList = (p) => Boolean(p.confirmed && !p.removed);
// The key a phone signs with, as the list has it at this moment, while the phone is on it: else null.
export function keyOf(book, id) {
  let p;
  try { p = book.phones().find((x) => x.id === id); } catch { throw Object.assign(new Error("the list of phones can't be read"), { word: "failed" }); }
  return p && onList(p) ? p.signKey : null;
}

// A phone's name as it's kept: one line, no control or invisible characters, 40 characters at most. Empty when nothing in
// it can be seen (U+2800 is a braille sign without dots, U+3164 a letter without ink).
export function cleanName(name) {
  const s = String(name ?? "").replace(/[\p{C}\p{Zl}\p{Zp}\s\u2800\u115f\u1160\u3164\uffa0\u034f]+/gu, " ").trim();
  return /[\p{L}\p{N}\p{P}\p{S}]/u.test(s) ? [...s].slice(0, 40).join("").trim() : "";
}
// A second phone that also calls itself "iPhone" becomes "iPhone 2".
export function freeName(name, list) {
  const taken = new Set(list.filter((p) => !p.removed).map((p) => p.name));
  if (!taken.has(name)) return name;
  for (let n = 2; ; n++) { const next = `${[...name].slice(0, 36).join("")} ${n}`; if (!taken.has(next)) return next; }
}
