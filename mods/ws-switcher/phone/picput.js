// Pictures from a phone: they come up in parts and lie here until an agent has read them, for 30 days, in
// ~/.herdr/phone/pictures/<phone> (0700, its files 0600), never in a project.
//
//   picture_put { ws, pic, kind, size, sum, at, data }   one part: { have, whole }, or { no: why } and nothing is left of it
//   picture_has { ws, pics }                             how much of up to four is here: { pics: [{ pic, have, whole }] }
//
//   <pic>.part            on its way
//   <pic>.png | .jpg      whole: named by what it is, whatever the phone called it
//   <pic>.json            { v: 1, ws, sum, size, kind, at, w?, h? }; <pic>.json.part while it's written
//
// pic: 16 hex digits, the only thing of a phone's that gets into a name. at: milliseconds, when it began to come, once
// it's whole when it was, and once it went to an agent when it last did: its 30 days count from there. A picture is whole when
// the file with its own name is there: it gets that name last, after its size, its sum, what it is and what macOS says of it
// were looked at. How much is here is what the disk says, never the call.
//
// What a phone has here is changed by one thing at a time, so two lines can't write the same one. Of two programs only this
// one writes; `herdr-ws-phone --tidy` takes away what's too old, by the same rule as here.

import fs from "node:fs";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { execFile } from "node:child_process";
import { about } from "./pictures.js";
import { no as stop } from "./homes.js";

const MB = 1024 * 1024, HOUR = 3600000, DAY = 24 * HOUR;
export const KEPT = 30 * DAY;
const HALF = DAY;                 // how long one that isn't whole stays
const LARGEST = 6 * MB, PART = 192 * 1024, LONGEST = 2000; // bytes, bytes, pixels
const COMING = 40, ALL = 500 * MB; // of one phone
const ROOM = 500 * MB;            // stays free beside the picture
const LIMIT = 10_000;             // ms for sips, as in pictures.js
const { O_RDONLY, O_WRONLY, O_CREAT, O_EXCL, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
const io = fs.promises;

const PIC = /^[0-9a-f]{16}$/, PHONE = /^p[0-9a-f]{10}$/, OURS = /^([0-9a-f]{16})\.(png|jpg|part|json|json\.part)$/;
const none = (e) => e?.code === "ENOENT";
const full = (e) => ["ENOSPC", "EDQUOT"].includes(e?.code);
const is = (test, v) => typeof v === "string" && test.test(v);

const isRecord = (j) => j?.v === 1 && typeof j.ws === "string" && is(/^[0-9a-f]{64}$/, j.sum) && Number.isSafeInteger(j.size) && ["png", "jpg"].includes(j.kind) && Number.isFinite(j.at);
function record(file) {
  let fd;
  try {
    fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    const s = fs.fstatSync(fd);
    if (!s.isFile() || s.size > 4096) return null;
    const j = JSON.parse(fs.readFileSync(fd, "utf8"));
    return isRecord(j) ? j : null;
  } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
}
// The bytes of a file itself, a link is none: its size, or null.
function sizeOf(file) { try { const s = fs.lstatSync(file); return s.isFile() ? s.size : null; } catch { return null; } }
// A folder itself: true, false when nothing is there. Anything else in its place isn't ours, and nothing is done in it.
function isFolder(dir) {
  let s;
  try { s = fs.lstatSync(dir); } catch (e) { if (none(e)) return false; throw e; }
  if (!s.isDirectory()) throw stop("failed", "something else is in the place of a folder for pictures");
  return true;
}
async function settle(dir) { const h = await io.open(dir, O_RDONLY); try { await h.sync(); } finally { await h.close(); } }

// --- what it is ---

// Whether its end is there: sips says the size of one that was broken off, too. What stands behind the end is nobody's matter.
function ends(b, kind) {
  if (kind === "png") {
    for (let at = 8; at + 12 <= b.length; at += 12 + b.readUInt32BE(at)) if (b.toString("latin1", at + 4, at + 8) === "IEND") return true;
    return false;
  }
  for (let at = 2; at + 4 <= b.length;) { // to the picture itself: a small one in the EXIF part has an end of its own
    if (b[at] !== 0xff) return false;
    const mark = b[at + 1];
    if (mark === 0xda) return b.indexOf(Buffer.from([0xff, 0xd9]), at) > 0;
    at += mark === 0xff ? 1 : mark === 0x01 || (mark >= 0xd0 && mark <= 0xd8) ? 2 : 2 + b.readUInt16BE(at + 2);
  }
  return false;
}
// Whether a PNG's points are all there: its parts unpack to as many bytes as a picture of its size and kind has. What's
// packed has a sum of its own at its end, so a changed byte is noticed too.
const POINT = { 0: [1, 1, 2, 4, 8, 16], 2: [3, 8, 16], 3: [1, 1, 2, 4, 8], 4: [2, 8, 16], 6: [4, 8, 16] }; // by the kind of color: numbers a point, then how many bits each may have
const TURNS = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]; // of an interlaced one: from which column and row, and every how many
async function unpacks(b) {
  if (b.toString("latin1", 12, 16) !== "IHDR" || b.length < 33) return false;
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), bits = b[24], [each, ...may] = POINT[b[25]] ?? [], parts = [];
  if (!may.includes(bits) || b[28] > 1 || Math.max(w, h) > LONGEST) return false;
  const bytes = (x, y) => (x > 0 && y > 0 ? (Math.ceil((x * each * bits) / 8) + 1) * y : 0);
  const size = b[28] ? TURNS.reduce((n, [x, y, dx, dy]) => n + bytes(Math.ceil((w - x) / dx), Math.ceil((h - y) / dy)), 0) : bytes(w, h);
  for (let at = 8; at + 12 <= b.length; at += 12 + b.readUInt32BE(at)) if (b.toString("latin1", at + 4, at + 8) === "IDAT") parts.push(b.subarray(at + 8, at + 8 + b.readUInt32BE(at)));
  return new Promise((ok) => zlib.inflate(Buffer.concat(parts), { maxOutputLength: size + PART }, (e, out) => ok(!e && out.length >= size))); // a few programs write some bytes too many
}
const sizeBy = ({ sips, limit }, file) => new Promise((ok) => execFile(sips, ["-g", "pixelWidth", "-g", "pixelHeight", file], { timeout: limit, killSignal: "SIGKILL" }, (e, out) => {
  const n = (what) => Number(new RegExp(`${what}: (\\d+)`).exec(out)?.[1]);
  ok(e ? null : [n("pixelWidth"), n("pixelHeight")]);
}));
// { kind, w, h } as a person sees it, or { no }.
async function judge(file, b, tool) {
  const kind = b.subarray(0, 8).equals(Buffer.from("\x89PNG\r\n\x1a\n", "latin1")) ? "png" : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? "jpg" : null;
  if (!kind) return { no: "kind" };
  const seen = await about(() => b).catch(() => null);
  if (!seen?.width) return { no: "broken" };
  const { width: w, height: h } = seen;
  if (Math.max(w, h) > LONGEST) return { no: "large" }; // sips never sees it
  if (!ends(b, kind) || (kind === "png" && !await unpacks(b))) return { no: "broken" };
  const [x, y] = await sizeBy(tool, file) ?? [];
  return (x === w && y === h) || (x === h && y === w) ? { kind, w, h } : { no: "broken" }; // a photo's turn isn't in what sips says
}

export class PicPut {
  // dir: ~/.herdr/phone/pictures. gate: none for the command, which only tidies. room, sips, limit: for a test.
  constructor({ gate = null, dir, now = Date.now, log = () => {}, room = ROOM, sips = "/usr/bin/sips", limit = LIMIT }) {
    Object.assign(this, { dir, now, log, room, sips, limit, turns: new Map(), tidied: null });
    gate?.add("picture_put", "one", (phone, a, _line, [ws]) => this.put(phone.id, ws.id, a)).add("picture_has", "one", (phone, a, _line, [ws]) => this.has(phone.id, ws.id, a));
  }

  // One that's whole, this phone's and this workspace's: { file, sum, kind, w, h }, else null. Looked up right now, without
  // waiting for anything. phone, ws: their ids.
  get(phone, ws, pic) {
    if (!is(PHONE, phone) || !is(PIC, pic)) return null;
    try { if (!isFolder(this.dir) || !isFolder(`${this.dir}/${phone}`)) return null; } catch { return null; }
    const at = this.at(phone, pic), r = record(at.json);
    return r?.ws === ws && this.now() - r.at < KEPT && this.isWhole(at, r) ? { file: at[r.kind], sum: r.sum, kind: r.kind, w: r.w, h: r.h } : null;
  }

  // Whether the bytes of one that get() gave are still those of its sum, read right now and without waiting, for whoever hands
  // it on at once. One that isn't goes, so that the phone can send it again.
  same(phone, pic, { file, sum }) {
    let fd;
    try {
      fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
      if (crypto.createHash("sha256").update(fs.readFileSync(fd)).digest("hex") === sum) return true;
      this.drop(this.at(phone, pic));
    } catch (e) { this.log("a picture can't be read:", e?.code ?? e?.name); } finally { if (fd !== undefined) fs.closeSync(fd); }
    return false;
  }
  // They went to an agent: they stay for 30 days from now on.
  sent(phone, ws, pics) {
    for (const pic of pics) try {
      const f = this.at(phone, pic);
      if (this.get(phone, ws, pic)) this.note(f, { ...record(f.json), at: this.now() });
    } catch (e) { this.log("a picture's day can't be written:", e?.code ?? e?.name); }
  }

  // --- the calls ---

  async put(phone, ws, { pic, kind, size, sum, at, data }) {
    const bytes = typeof data === "string" && data.length <= Math.ceil(PART / 3) * 4 && data.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(data) ? Buffer.from(data, "base64") : null;
    if (!is(PHONE, phone) || !is(PIC, pic) || !["png", "jpg"].includes(kind) || !Number.isSafeInteger(size) || size < 0 || !is(/^[0-9a-f]{64}$/, sum) || !Number.isSafeInteger(at) || at < 0 || !bytes) throw stop("failed", "not a part of a picture");
    return this.turn(phone, async () => {
      const f = this.at(phone, pic), was = this.here(f);
      if (was.record && was.record.ws !== ws) return { have: 0, whole: false }; // another workspace's: not told, and left alone
      if (was.whole) return was.record.sum === sum ? { have: was.record.size, whole: true } : { no: "sum" };
      if (size > LARGEST) return this.gone(f, "large");
      if (was.record && (was.record.sum !== sum || was.record.size !== size)) return this.gone(f, "sum");
      let { have } = was;
      // A program that ended between the last part and its look at the whole left all of it here.
      if (have !== at && !(was.record && have >= size)) return { have, whole: false };
      if (have === at && (bytes.length || !was.record)) {
        if (at + bytes.length > size) return this.gone(f, "sum");
        if (!was.record) { const why = this.begin(phone, f, { v: 1, ws, sum, size, kind, at: this.now() }); if (why) return { no: why }; }
        if (!await this.write(f.part, bytes, have)) return this.gone(f, "full");
        have += bytes.length;
      }
      return have < size ? { have, whole: false } : this.finish(phone, f);
    });
  }

  async has(phone, ws, { pics }) {
    if (!is(PHONE, phone) || !Array.isArray(pics) || pics.length > 4 || !pics.every((p) => is(PIC, p))) throw stop("failed", "not a list of pictures");
    return this.turn(phone, async () => {
      const out = [];
      for (const pic of pics) {
        const f = this.at(phone, pic), { record: r, whole, have } = this.here(f);
        let now = { have: 0, whole: false };
        if (r?.ws === ws) now = whole ? { have: r.size, whole } : have < r.size ? { have, whole } : await this.finish(phone, f);
        out.push({ pic, have: now.have ?? 0, whole: now.whole === true });
      }
      return { pics: out };
    });
  }

  // --- one picture ---

  at(phone, pic) { const f = `${this.dir}/${phone}/${pic}`; return { png: `${f}.png`, jpg: `${f}.jpg`, part: `${f}.part`, json: `${f}.json`, next: `${f}.json.part` }; }
  isWhole(f, r) { return r.w > 0 && sizeOf(f[r.kind]) === r.size; }
  // What the disk has of it. One that's too old counts as gone, though nobody has taken it away yet.
  here(f) {
    const r = record(f.json), whole = Boolean(r) && this.isWhole(f, r);
    if (!r || this.now() - r.at >= (whole ? KEPT : HALF)) return { record: null, whole: false, have: 0 };
    return { record: r, whole, have: sizeOf(f.part) ?? 0 };
  }
  // The first part: why it can't begin, or null once its folder and its record are there, and nothing from before.
  begin(phone, f, r) {
    const dir = `${this.dir}/${phone}`;
    for (const d of [this.dir, dir]) {
      if (!isFolder(d)) try { fs.mkdirSync(d, { recursive: true, mode: 0o700 }); } catch (e) { if (full(e)) return "full"; throw e; }
      if ((fs.lstatSync(d).mode & 0o777) !== 0o700) fs.chmodSync(d, 0o700);
    }
    let coming = 0, all = r.size;
    for (const [pic, names] of this.names(dir)) {
      const o = this.at(phone, pic), x = names.has("png") || names.has("jpg") ? null : this.here(o).record;
      if (x) { coming++; all += x.size; } else all += (sizeOf(o.png) ?? 0) + (sizeOf(o.jpg) ?? 0);
    }
    if (coming >= COMING || all > ALL) return "many";
    const { bavail, bsize } = fs.statfsSync(dir);
    if (bavail * bsize < r.size + this.room) return "full";
    this.drop(f);
    try { this.note(f, r); } catch (e) { this.drop(f); if (full(e)) return "full"; throw e; }
    return null;
  }
  note(f, r) {
    fs.rmSync(f.next, { force: true });
    fs.writeFileSync(f.next, `${JSON.stringify(r)}\n`, { flag: O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW, mode: 0o600 });
    fs.renameSync(f.next, f.json);
  }
  // Behind what's there, and down to the disk itself. False when the disk doesn't take it.
  async write(file, bytes, at) {
    const h = await io.open(file, O_WRONLY | O_NOFOLLOW | O_NONBLOCK | (at ? 0 : O_CREAT), 0o600).catch((e) => { if (full(e)) return null; throw e; });
    if (!h) return false;
    try {
      if (!(await h.stat()).isFile()) throw stop("failed", "something else is in the place of a picture");
      for (let n = 0; n < bytes.length;) n += (await h.write(bytes, n, bytes.length - n, at + n)).bytesWritten;
      await h.sync();
      return true;
    } catch (e) { if (e.word) throw e; this.log("a part of a picture can't be written:", e?.code ?? e?.name); return false; }
    finally { await h.close().catch(() => {}); }
  }
  // All of it is here: it gets its name when it's what it said, else nothing of it stays.
  async finish(phone, f) {
    const r = record(f.json), h = await io.open(f.part, O_RDONLY | O_NOFOLLOW | O_NONBLOCK).catch((e) => { if (none(e)) return null; throw e; });
    if (!r) throw stop("failed", "its record went meanwhile");
    let b = Buffer.alloc(0);
    if (h) try { if ((await h.stat()).size === r.size) b = await h.readFile(); } finally { await h.close(); }
    if (b.length !== r.size || crypto.createHash("sha256").update(b).digest("hex") !== r.sum) return this.gone(f, "sum");
    const seen = await judge(f.part, b, this);
    if (seen.no) return this.gone(f, seen.no);
    try {
      this.note(f, { ...r, ...seen, at: this.now() });
      await io.rename(f.part, f[seen.kind]);
      await settle(`${this.dir}/${phone}`);
    } catch (e) { if (full(e)) return this.gone(f, "full"); throw e; }
    return { have: r.size, whole: true };
  }
  gone(f, why) { this.drop(f); return { no: why }; }
  // The record last: what's left without one is taken away as an orphan.
  drop(f) { for (const k of ["part", "png", "jpg", "next", "json"]) fs.rmSync(f[k], { force: true }); }

  // What's done with one phone's pictures, one after another.
  async turn(phone, fn) {
    const before = this.turns.get(phone), mine = (async () => { await before?.catch(() => {}); return fn(); })();
    this.turns.set(phone, mine);
    try { return await mine; } finally { if (this.turns.get(phone) === mine) this.turns.delete(phone); }
  }

  // --- what goes ---

  // Which of ours are in a folder: pic -> the endings that are there. Any other name isn't ours and is never touched.
  names(dir) {
    const by = new Map();
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const [, pic, end] = (!d.isDirectory() && OURS.exec(d.name)) || [];
      if (pic) by.set(pic, (by.get(pic) ?? new Set()).add(end));
    }
    return by;
  }
  phones() {
    try { return isFolder(this.dir) ? fs.readdirSync(this.dir, { withFileTypes: true }).filter((d) => d.isDirectory() && PHONE.test(d.name)).map((d) => d.name) : []; }
    catch (e) { this.log("the pictures of phones can't be looked at:", e?.code ?? e?.message); return []; }
  }

  // Whether anything of ours is in a phone's folder. One with only a file of somebody else's stays, and nobody has to come again.
  holds(phone) { try { return this.names(`${this.dir}/${phone}`).size > 0; } catch { return false; } }

  // At each look of the worker: a removed phone's pictures go, and once an hour what's too old. list: the phones, also the
  // removed ones. One that isn't in it at all keeps its own until their day, the list may only be gone for a moment.
  look(list) {
    const removed = list.filter((p) => p.removed).map((p) => p.id), now = this.now(), due = this.tidied === null || Math.abs(now - this.tidied) >= HOUR;
    if (due) this.tidied = now;
    if (due || (removed.length && this.phones().some((id) => removed.includes(id) && this.holds(id)))) this.tidy(removed).catch((e) => this.log("tidying the pictures:", e?.code ?? e?.message));
  }

  // Takes away whole ones after 30 days, half ones and orphans after a day, and all of the phones in `removed`. By the time
  // in the record: a copy, or a restore, gives a file another time. Only an orphan has none but its file's.
  async tidy(removed = []) {
    for (const phone of this.phones()) await this.turn(phone, async () => {
      const dir = `${this.dir}/${phone}`, now = this.now(), off = removed.includes(phone);
      if (!isFolder(dir)) return;
      for (const [pic, names] of this.names(dir)) try {
        const f = this.at(phone, pic), r = record(f.json), whole = Boolean(r) && this.isWhole(f, r);
        if (off) this.drop(f);
        // From before the clock was put back. Written down now, or it would stay until that clock is reached again.
        else if (r && r.at > now) this.note(f, { ...r, at: now });
        else if (r) { if (now - r.at >= (whole ? KEPT : HALF)) this.drop(f); }
        else {
          const times = [...names].map((end) => { try { return fs.lstatSync(`${dir}/${pic}.${end}`).mtimeMs; } catch { return 0; } });
          if (Math.abs(now - Math.max(...times)) >= HALF) this.drop(f);
        }
      } catch (e) { this.log("a picture can't be tidied:", e?.code ?? e?.message); }
      try { fs.rmdirSync(dir); } catch {} // only an empty one
    }).catch((e) => this.log(`${phone}: its pictures can't be tidied:`, e?.code ?? e?.message));
  }
}
