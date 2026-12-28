// A workspace's notes for a phone: read, written, deleted, and made a card. Which note a name means says noteread.js, never a path made
// of what a phone sent.
//
//   notes { ws, words?, from?, most?, follow? }     note { ws, note, follow? }
//   note_new { ws, act, text }                      once, by makes.js
//   note_set { ws, note, was, text, left? }         was: the sum of the text that was there
//   note_drop { ws, note, was }                     into the Trash
//   note_card { ws, note, was, act }                a card once, by makes.js, and only then the note into the Trash
//
// Nobody takes a lock for a note, and Herdr's window may have the same one open. So `was` is compared with the text in the very bytes
// that the new one then takes the place of (put.js), and the file is read once more after.

import fs from "node:fs";
import path from "node:path";
import { cardOf, compose, fileName, matches, renamed, stampOf, titleOf } from "../notesfacts.js";
import { numberOf, PAGE, MOST, WORDS } from "./boardrows.js";
import { TEXT } from "./cards.js";
import { no as stop, short } from "./homes.js";
import { bodyIn, noteEntry, noteSum, plain } from "./noteread.js";
import { put, settled } from "./put.js";
import { bin } from "./trash.js";

const AFTER = 50; // ms after a write until it's looked at once more: nobody waits for this answer while typing
const TRIES = 3;  // how often a note is looked for again because it got another name meanwhile
const LINE = 300; // of a title as it's shown
const no = (why) => ({ is: "no", why });
class Gone extends Error {}

// The file's text with this one in it: whatever front matter somebody put there stays, and its line ends. A text that begins like a front
// matter itself would be taken for one and be hidden on the Mac and here: then it gets one of its own before it.
export function written(old, text) {
  const all = compose(old, {}, text);
  return bodyIn(all) === text ? all : compose(old, { kind: "note" }, text);
}

export class Notes {
  // reads, away, refuses, did, makes, now: as writing.js has them.
  constructor({ reads, away, refuses, did, makes, now = Date.now }) {
    Object.assign(this, { reads, away, refuses, did, makes, now, kept: reads.notes, going: new Map() });
    const follows = { what: "notes", key: (_a, [w]) => w.id };
    reads.gate.add("notes", "one", (_p, a, _l, [ws]) => this.list(a, ws.id), null, false, follows)
      .add("note", "one", (_p, a, _l, [ws]) => this.note(a, ws.id), null, false, follows)
      .add("note_new", "one", (phone, a, _l, [ws]) => this.create(phone, a, ws.id), null, false, null, true)
      .add("note_set", "one", (phone, a, _l, [ws]) => this.set(phone, a, ws.id), null, false, null, true)
      .add("note_drop", "one", (phone, a, _l, [ws]) => this.drop(phone, a, ws.id), null, false, null, true)
      .add("note_card", "one", (phone, a, _l, [ws]) => this.card(phone, a, ws.id), null, false, null, true);
  }

  // --- what's read ---

  // Until it's known whose the folders are, and of each note that's a link whether it may be read. Answers { ws, now }, as of now: the
  // folder as it is, not as of when it was last heard of.
  async ready(id) {
    const { homes, gate, needs } = this.reads, here = () => { const now = gate.look(); return { now, ws: gate.ws(id, now) }; };
    await homes.settle(() => gate.look().all);
    this.kept.touch(id);
    const { ws, now } = here();
    this.kept.read(ws, now);
    await needs.told([id]);
    return here();
  }
  stamped({ state, ...o }) { return { ...(state && { state }), n: numberOf(o), at: Date.now(), ...o }; }
  // One whole, as `note` answers it.
  shown(e) {
    const text = e.size > TEXT ? new TextDecoder("utf-8", { ignoreBOM: true }).decode(Buffer.from(e.body).subarray(0, TEXT), { stream: true }) : e.body; // no half a sign at the end
    return this.stamped({ state: "here", note: e.name, title: short(e.title, LINE), text, sum: e.sum, edited: e.edited, size: e.size, whole: e.whole });
  }

  async list({ words, from, most }, id) {
    if (!this.kept.on()) return { off: "notes" };
    const { ws, now } = await this.ready(id), said = typeof words === "string" ? words.slice(0, WORDS) : "";
    const found = this.kept.sorted(ws, now).filter((r) => matches(r, r.entry.body, said)).map(({ snippet, entry: e }) => ({ note: e.name, title: short(e.title, LINE), snippet, edited: e.edited }));
    const at = Number.isSafeInteger(from) && from > 0 ? from : 0, notes = found.slice(at, at + (Number.isSafeInteger(most) ? Math.min(Math.max(most, 1), MOST) : PAGE));
    this.kept.heard(ws, now);
    return { n: numberOf([said, found]), at: Date.now(), words: said, from: at, all: at + notes.length >= found.length, count: found.length, notes };
  }
  async note({ note }, id) {
    if (!this.kept.on()) return { off: "notes" };
    const { ws, now } = await this.ready(id), e = this.kept.find(ws, now, String(note));
    this.kept.heard(ws, now);
    return e ? this.shown(e) : { state: "gone" };
  }

  // --- what's made anew ---

  async create(phone, { act, text }, id) {
    if (typeof text !== "string") throw stop("failed", "not a note");
    if (!this.kept.on()) return { off: "notes" };
    const next = plain(text), sum = noteSum(next);
    if (!next.trim()) return no("empty");
    if (Buffer.byteLength(next) > TEXT) return no("long");
    const r = await this.makes.once({ phone, ws: id, act, what: "note_new" }, ["note_new", text], async () => (names) => {
      const name = fileName(this.now(), titleOf(next), low(names));
      return { name, text: written("", next), said: { note: name.slice(0, -3) }, at: stampOf(name) };
    });
    if (r.is !== "in") return r;
    const name = r.note ?? this.makes.named({ act, ...r }, (at, taken) => renamed(`${at}-.md`, titleOf(next), taken)).slice(0, -3);
    const { ws, now } = await this.ready(id); // asked a second time it may have another name by now, and another text
    return { is: "in", note: this.kept.find(ws, now, name, [sum])?.name ?? name, sum };
  }

  async card(phone, { note, was, act }, id) {
    if (typeof note !== "string" || typeof was !== "string") throw stop("failed", "not a note");
    const board = await this.reads.board.one(id);
    if (board.instead) return board.instead;
    const r = await this.makes.once({ phone, ws: id, act, what: "note_card" }, ["note_card", note, was], async () => {
      const x = await this.with(id, note, [was], async (e) => {
        const raw = await this.now1(e.file), body = bodyIn(raw ?? "");
        if (raw === null) throw new Gone();
        if (raw === undefined) return no("write");
        if (noteSum(body) !== was) return no("changed");
        if (!body.trim()) return no("empty");
        if (e.size <= TEXT && !e.whole) return no("write"); // not UTF-8: the card wouldn't have all that's in it
        return { body };
      });
      if (x.body === undefined) return { no: x.why ?? (x.off ? "off" : "gone") };
      const { title, notes } = cardOf(x.body);
      return this.makes.cardIn({ title }, notes);
    });
    if (r.why === "off") return { off: "notes" };
    if (r.why === "gone") return { is: "gone" };
    if (r.why === "changed") { const now = await this.note({ note }, id); return now.off ? now : now.state === "gone" ? { is: "gone" } : { is: "changed", note: now }; }
    return r.is === "in" ? { is: "in", card: r.card, id: r.id, went: await this.goes(phone, id, note, was, act) } : r;
  }
  // The card is there: the note may go. Not before that is on the disk, or after an end in between nobody would know of the card. Asked a
  // second time it does what's left to do. One that only looks like it stays.
  async goes(phone, id, note, was, act) {
    if (!this.makes.kept({ phone, act })) return false;
    const r = await this.with(id, note, [was], (e) => this.trash(phone, id, e, was), true);
    if (r.is !== "gone") return r.is === "in";
    const { ws, now } = await this.ready(id);
    return this.kept.find(ws, now, note, [was]) === null;
  }

  // --- what's written ---

  // Right before anything of a note is changed: the workspace is on, the phone may come in, and the file is one it may touch.
  last(phone, id, file) {
    const now = this.reads.gate.look(), ws = now.on.find((d) => d.id === id);
    if (!ws || this.refuses(phone.id) !== null) throw stop("not_there");
    if (!this.kept.on()) throw new Off();
    let at = null;
    try { at = fs.realpathSync.native(file); } catch {}
    if (at === null || !this.reads.needs.may(at, ws, now)) throw new Gone();
  }
  // fn(entry) for the note that's meant, as it is now. When it throws Gone the note is looked for again: it may have another name by now.
  // What moves a note into the Trash and what writes into it wait for each other. sure: as find() has it. Answers fn's, { is: "gone" } or { off }.
  async with(id, name, sums, fn, sure = false) {
    for (let i = 0; i < TRIES; i++) {
      if (!this.kept.on()) return { off: "notes" };
      const { ws, now } = await this.ready(id), e = this.kept.find(ws, now, name, sums, sure);
      if (!e) break;
      const key = `${id}/${e.name}`, before = this.going.get(key);
      if (before) { await before; i--; continue; }
      let done;
      this.going.set(key, new Promise((r) => { done = r; }));
      try { return await fn(e); }
      catch (x) { if (x instanceof Off) return { off: "notes" }; if (!(x instanceof Gone)) throw x; }
      finally { this.going.delete(key); done(); this.kept.touch(id); }
    }
    return { is: "gone" };
  }
  // One out of the very text that something was compared with.
  from(e, raw) {
    let stat = { mtimeNs: BigInt(e.edited) * 1000000n };
    try { stat = fs.statSync(e.file, { bigint: true }); } catch {}
    return this.shown(noteEntry(`${e.name}.md`, e.file, Buffer.from(raw), stat));
  }
  async now1(file) {
    try { const s = await settled(file); return s.bytes === null ? null : s.text ?? s.bytes.toString("utf8"); } catch { return undefined; }
  }

  async set(phone, { note, was, text, left }, id) {
    if (typeof note !== "string" || typeof was !== "string" || typeof text !== "string") throw stop("failed", "not a note");
    const next = plain(text), sum = noteSum(next);
    if (Buffer.byteLength(next) > TEXT) return this.kept.on() ? no("long") : { off: "notes" };
    return this.with(id, note, [was, sum], async (e) => {
      let other = null, wrote = false;
      const r = await put(e.file, (raw) => {
        if (raw === null) return { no: "gone" };
        const body = bodyIn(raw);
        wrote = false;
        if (body === next) return raw;
        if (noteSum(body) !== was) { other = raw; return { no: "changed" }; }
        if (Buffer.byteLength(body) > TEXT) return { no: "long" }; // the phone never had the rest of it
        wrote = true;
        return written(raw, next);
      }, { last: () => this.last(phone, id, e.file) });
      if (r.why === "gone") throw new Gone();
      if (r.why === "changed") return { is: "changed", note: this.from(e, other) };
      if (r.is === "no") return no(r.why === "unsafe" ? "write" : r.why);
      if (wrote) {
        this.did({ phone, ws: id, what: "note_set", note: e.name, names: this.kept.before(id, e.name), on: titleOf(next) });
        // Herdr's window compares and then writes, as this does: what it compared a moment before may stand there now.
        await new Promise((r) => setTimeout(r, AFTER));
        const raw = await this.now1(e.file);
        if (raw === undefined) throw stop("not_there"); // it's written, and nobody can tell now what stands there
        if (raw === null) throw new Gone(); // under another name, or gone: looked for by this text
        if (bodyIn(raw) !== next) return { is: "changed", note: this.from(e, raw) };
      }
      return { is: "in", note: left === true ? this.name(phone, id, e, next) : e.name, sum };
    });
  }
  // The name its first line has now, or the old one when it can't have that.
  name(phone, id, e, text) {
    const dir = path.dirname(e.file), old = `${e.name}.md`;
    try {
      const next = renamed(old, titleOf(text), low(fs.readdirSync(dir)));
      if (!next) return e.name;
      this.last(phone, id, e.file);
      if (isThere(`${dir}/${next}`)) return e.name;
      fs.renameSync(e.file, `${dir}/${next}`);
      this.kept.renamed(id, old, next);
      return next.slice(0, -3);
    } catch { return e.name; }
  }

  async drop(phone, { note, was }, id) {
    if (typeof note !== "string" || typeof was !== "string") throw stop("failed", "not a note");
    return this.with(id, note, [was], async (e) => {
      const r = await this.trash(phone, id, e, was);
      if (r.other !== undefined) return { is: "changed", note: this.from(e, r.other) };
      if (r.is === "in") this.did({ phone, ws: id, what: "note_drop", note: e.name, on: e.title });
      return r;
    });
  }
  // Into the Trash, while its text is the one of `was`: { is: "in", to }: it's really gone, no("write"), or { other }: the text it has.
  async trash(phone, id, e, was) {
    const raw = await this.now1(e.file), is = (text) => noteSum(bodyIn(text)) === was;
    if (raw === undefined) return no("write");
    if (raw === null) throw new Gone();
    if (!is(raw)) return { other: raw };
    this.last(phone, id, e.file);
    const r = await bin(e.file, (b) => is(b.toString("utf8")), this.away);
    if (r.changed) throw new Gone(); // in this very moment: looked for once more, by its name and its text
    return r.no ? no(r.no) : { is: "in", to: r.to };
  }
}
class Off extends Error {}
const isThere = (file) => { try { fs.lstatSync(file); return true; } catch (e) { return e.code !== "ENOENT"; } };
// The names that are taken in a folder. A Mac's disk doesn't tell capitals apart, and a note's own name has none.
const low = (names) => names.map((n) => n.toLowerCase());
