// The notes of the workspaces that are on, kept as cards.js keeps cards: a file is read again when it changed, the folder when it was
// touched, and needs.js may() is asked about each. What a note is, its title and what a search finds are Notes' own rules
// (notesfacts.js). notes.js answers the calls out of it and writes.
//
// A note's file gets another name while its first line is being written, on the Mac or from a phone. Whoever goes by the old one is
// led to the note for an hour, but only when it can't be another one: two of the same minute look alike by their names.

import crypto from "node:crypto";
import { noteOf, sortNotes, stampOf, titleOf, bodyOf } from "../notesfacts.js";
import { Cards, TEXT } from "./cards.js";

const HOUR = 3600000;

// A text as it goes over the line and is compared: LF alone, and no half a sign.
export const plain = (s) => String(s).toWellFormed().replace(/\r\n?/g, "\n");
// What stands for a note's text, all of it.
export const noteSum = (body) => crypto.createHash("sha256").update(body).digest("hex").slice(0, 16);
// What the Mac's editor shows of a file, as a phone has it.
export const bodyIn = (raw) => plain(bodyOf(raw));

// A note's file as it's kept: { name (without .md), dot, file, row (notesfacts.js noteOf), title ("" for one without words), body, sum, size
// (the body's bytes), edited, whole (a phone may change it: it gets all of it, and it's UTF-8) }.
export function noteEntry(name, file, bytes, stat) {
  const raw = bytes.toString("utf8"), body = bodyIn(raw), size = Buffer.byteLength(body), edited = Number(stat.mtimeNs / 1000000n);
  return { name: name.slice(0, -3), dot: name.startsWith("."), file, row: noteOf(name, body, edited), title: titleOf(body), body, sum: noteSum(body), size, edited, whole: size <= TEXT && Buffer.from(raw).equals(bytes) };
}

// Whether a note that has a new name is the one that was there: its text below the first line is the same, or the first line went on
// (or back) from what it was. That is when the Mac names one anew. Anything else may be another note that came as this one went.
function wentOn(was, now) {
  if (!was || !now) return false;
  const rest = (e) => e.body.slice(e.body.indexOf(e.title) + e.title.length).trim(), [a, b] = [was.title, now.title];
  return was.sum === now.sum || a.startsWith(b) || b.startsWith(a) || (rest(was) !== "" && rest(was) === rest(now));
}

export class NoteRead extends Cards {
  constructor({ reads, watched, now = Date.now }) {
    super({ may: (at, ws, look) => reads.needs.may(at, ws, look), watched, folder: "notes", entry: noteEntry });
    Object.assign(this, { reads, now, said: new Map(), count: 0 });
  }
  forget() { super.forget(); this.said?.clear(); }
  on() { return this.reads.features()?.notes !== false; }

  // --- which one it is ---

  // Every note has a number of its own here for as long as a phone is there. k.ids: the numbers of the names there are, k.left: of those
  // that went, with when, k.beside: with which others of its minute each was seen.
  listed(k, names, read) {
    k.ids ??= new Map(); k.left ??= new Map(); k.beside ??= new Map();
    const there = new Set(names), of = (list) => { const by = new Map(); for (const n of list) { const s = stampOf(n); if (s) by.set(s, [...by.get(s) ?? [], n]); } return by; };
    const gone = k.names.filter((n) => !there.has(n)), fresh = names.filter((n) => !k.ids.has(n)), went = of(gone), came = of(fresh);
    for (const n of gone) {
      const s = stampOf(n), next = s && went.get(s).length === 1 && came.get(s)?.length === 1 ? came.get(s)[0] : null, id = k.ids.get(n);
      k.ids.delete(n);
      k.left.set(n, { id, at: this.now() });
      if (next && wentOn(k.files.get(n)?.entry, read(next))) k.ids.set(next, id);
    }
    for (const n of fresh) if (!k.ids.has(n)) k.ids.set(n, ++this.count);
    for (const list of of(names).values()) if (list.length > 1) for (const n of list) {
      const id = k.ids.get(n), set = k.beside.get(id) ?? new Set();
      for (const o of list) if (o !== n) set.add(k.ids.get(o));
      k.beside.set(id, set);
    }
  }
  // It got this name from here (notes.js), so there's nothing to tell.
  renamed(ws, was, name) {
    const k = this.by.get(ws), id = k?.ids?.get(was);
    if (!id) return;
    k.ids.delete(was);
    k.left.set(was, { id, at: this.now() });
    k.ids.set(name, id);
    k.names = k.names.filter((n) => n !== was).concat(name);
    k.at = null;
  }
  // The names it had before, of the last hour.
  before(ws, name) {
    const k = this.by.get(ws), id = k?.ids?.get(`${name}.md`);
    return id ? [...k.left].filter(([, l]) => l.id === id && Math.abs(this.now() - l.at) < HOUR).map(([n]) => n.slice(0, -3)) : [];
  }
  // One by the name a phone has for it, or null. sums: what its text may be, for a call that says so: of a name nobody here knows, the
  // only note of that minute with such a text, unless it was seen beside the one that's meant. sure: not that one.
  find(ws, now, name, sums = [], sure = false) {
    const all = this.of(ws, now), k = this.by.get(ws.id), exact = all.find((e) => e.name === name) ?? null, left = k.left?.get(`${name}.md`), idOf = (e) => k.ids.get(`${e.name}.md`);
    const led = left && Math.abs(this.now() - left.at) < HOUR ? all.find((e) => idOf(e) === left.id) ?? null : null;
    if (exact && led && !sums.includes(exact.sum) && sums.includes(led.sum)) return led; // the old name went to another one since
    if (exact || led || sure) return exact ?? led;
    const minute = stampOf(`${name}.md`), like = minute ? all.filter((e) => stampOf(`${e.name}.md`) === minute && sums.includes(e.sum) && !k.beside?.get(left?.id)?.has(idOf(e))) : [];
    return like.length === 1 ? like[0] : null;
  }
  // As Notes lists them.
  sorted(ws, now) { return sortNotes(this.of(ws, now).map((e) => ({ ...e.row, entry: e }))); }

  // --- who follows hears of it ---

  // The folder changed: it's looked at now and not at the next question, so that two changes aren't taken for one.
  changed(ws) {
    this.touch(ws);
    if (!this.by.has(ws)) return;
    const now = this.reads.gate.look(), def = now.on.find((d) => d.id === ws);
    if (def) this.read(def, now);
  }
  follows(ws) { return [...this.reads.gate.watching].some((l) => !l.over && this.reads.gate.hears(l, "notes", ws)); }
  word(def, now) { return this.on() ? this.of(def, now).map((e) => `${e.name} ${e.edited} ${e.sum} ${e.whole}`).join("\n") : "off"; }
  // An answer left: the next look compares with what it was made of.
  heard(def, now) { if (!this.said.has(def.id) && this.follows(def.id)) this.said.set(def.id, this.word(def, now)); }
  // Each second, and when a file changed. No folder is read that nobody follows.
  look() {
    const now = this.reads.gate.look(), was = this.said;
    this.said = new Map();
    for (const def of now.on) if (this.follows(def.id)) this.said.set(def.id, this.word(def, now));
    for (const [ws, word] of this.said) if (was.has(ws) && was.get(ws) !== word) this.reads.gate.nudge("notes", ws);
  }
}
