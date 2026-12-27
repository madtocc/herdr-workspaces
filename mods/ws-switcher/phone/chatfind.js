// Finding words in one conversation for a phone: every place they stand in, also inside folded rows, in what came back
// from a step and in the lines of its changes. It reads the conversation's file once more, and only the lines that a row
// comes from. The same for every agent.
//
//   await find(c, { words, from, who })   the call chat_find. c: as in chatopen.js, who: the phone's line
//
// An answer comes after a second at most, with what's found by then: `counted: false`, and the search goes on by itself.
// Whoever asks again with the same words gets on with the same one. A new search of the same line ends the old.
//
// What's behind a lock or under dots is not found, not counted, and nothing says so.
//
// The words are looked for as one piece, as in a file, however many spaces stand between them. Nothing is kept of what's
// found but how many places each row has, because a single letter stands in a large conversation millions of times: a page
// is looked for again in the rows it's of.

import { isStep, locksOf, marksOf, outMarks, over, writtenOf } from "./chatopen.js";
import { dotted } from "./chatwords.js";
import { mask } from "./secret.js";
import { fold } from "./words.js";

const HITS = 100;           // places in one answer
const FIRST = 900;          // ms until it's said what's known
const PAGE = 300;           // ms for the places of a page: with fewer than it could have, the next one goes on
const TURN = 12;            // ms at a time, then others get theirs
const AROUND = 120, LEAD = 40; // characters around a place, and those of them before it
const LONGEST = 200;        // characters of a search
const AHEAD = 4 << 20;      // bytes read at once
const LINES = 8;            // searches kept, one for each phone's line

// --- words in a text ---

// What's looked for, or null when there's nothing in it.
export function wanted(words) {
  const parts = fold(String(words ?? "").replace(/\0/g, "").slice(0, LONGEST)).split(" ").filter(Boolean);
  if (!parts.length) return null;
  const form = new RegExp(parts.map((p) => p.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")).join(" +"), "gu");
  // The longest run of plain letters and digits: a line of the file without it can't have the words.
  const runs = parts.flatMap((p) => p.match(/[a-z0-9]+/g) ?? []).sort((a, b) => b.length - a.length);
  return { one: parts.length === 1 ? parts[0] : null, form, plain: runs[0] ?? null, key: parts.join(" ") };
}

const HEAP = /(?<!\p{M})\p{M}{100}/u; // more accents than any letter has, which take long to put in order (words.js)
const SIGN = /[\u1100-\u1112][\u1161-\u1175][\u11a8-\u11c2]?|[^]\p{M}*/yu;
// Where the words stand in a text, [[from, length], …]. fold() can make a text longer or shorter: then each place is
// taken back to the sign it came from.
export function placesIn(text, q) {
  const f = fold(text), found = [];
  if (q.one !== null) for (let i = f.indexOf(q.one); i >= 0; i = f.indexOf(q.one, i + q.one.length)) found.push([i, q.one.length]);
  else for (const m of f.matchAll(q.form)) found.push([m.index, m[0].length]);
  if (!found.length || (f.length === text.length && !text.includes("\u0130") && !HEAP.test(text) && text.normalize("NFC") === text)) return found;
  const from = [], to = [], folded = new Map(); // how long a sign is once it's folded
  for (let at = 0; at < text.length;) {
    let n = 1;
    if (!(text.charCodeAt(at) < 128 && !(text.charCodeAt(at + 1) >= 128))) { SIGN.lastIndex = at; n = SIGN.exec(text)[0].length; }
    const sign = text.slice(at, at + n);
    if (!folded.has(sign)) folded.set(sign, fold(sign).length);
    const same = folded.get(sign);
    for (let k = 0; k < same; k++) { from.push(same === n ? at + k : at); to.push(same === n ? at + k + 1 : at + n); }
    at += n;
  }
  return found.map(([i, n]) => [from[i], (to[i + n - 1] ?? text.length) - from[i]]).filter(([i]) => i !== undefined);
}

// Up to 120 characters around a place, of its own line.
function around(text, at, len) {
  const low = (i) => { const c = text.charCodeAt(i); return c >= 0xdc00 && c < 0xe000; };
  const start = at > 0 ? text.lastIndexOf("\n", at - 1) + 1 : 0, nl = text.indexOf("\n", at + len), end = nl < 0 ? text.length : nl;
  let a = Math.max(start, at - LEAD), b = Math.min(end, a + AROUND - 2);
  if (b === end) a = Math.max(start, Math.min(a, end - AROUND + 2));
  if (low(a)) a++;
  if (low(b)) b--;
  const lead = a > start ? "…" : "";
  return { text: lead + text.slice(a, b).replace(/[\r\n]/g, " ") + (b < end ? "…" : ""), hit: [lead.length + at - a, Math.min(len, b - at)] };
}

// --- what's searched of a row ---

// One text: { part, step, line, text, marks() }. The marks are worked out only where the words stand in the whole of it.
const HOLE = "\0";
const holed = (text, marks) => { let out = "", at = 0; for (const [f, n] of marks) { out += text.slice(at, f) + HOLE.repeat(n); at = f + n; } return out + text.slice(at); };
const plain = (part, text, step = null) => ({ part, step, text, marks: () => mask(text) });
// A short line, a name: some of its dots were put there before it was cut, others are put now. All of them stay unfound.
const short = (text, step = null) => ({ part: "line", step, text, marks: () => [...over(text).matchAll(/•+/g)].map((m) => [m.index, m[0].length]) });
// The places in it, and what's shown of it: with dots, and none of the places touches one.
function look(t, q) {
  const all = placesIn(t.text, q);
  if (!all.length) return { places: all, shown: t.text };
  const marks = t.marks();
  return marks.length ? { places: placesIn(holed(t.text, marks), q), shown: dotted(t.text, marks) } : { places: all, shown: t.text };
}

async function* textsOf(c, x, hasPlain, get) {
  const { row } = x, step = isStep(x) && (!x.big || c.rows.heldBack(x)) ? x.id : null;
  if (step === null) {
    if (!row) return;
    if (x.big === "question") { yield plain("text", row.asks.flatMap((q) => [q.title, q.text, ...q.options.flatMap((o) => [o.label, o.about]), q.own, q.note]).filter(Boolean).join("\n")); return; }
    if (typeof row.text === "string") {
      if (!row.more) yield { part: "text", step: null, text: row.text, marks: () => row.masked ?? [] };
      else if (await hasPlain(x)) { const t = await writtenOf(c, x); if (t !== null) yield plain("text", t); }
      if (x.big === "plan" && row.note) yield short(row.note);
      return;
    }
    // Of an agent what it's for, of a file its name and what was said with it, of a note its line.
    if (x.big === "agent") { yield short([row.for, row.name].filter(Boolean).join("\n")); return; }
    if (x.big === "file") { yield short([row.name, row.caption].filter(Boolean).join("\n")); return; }
    if ((x.is === "note" || x.is === "command" || x.is === "told" || x.is === "stop") && row.line) yield short(row.line);
    return;
  }
  const s = x.step ?? { what: "agent", line: row?.for || x.tool, files: [] }, names = (s.files ?? []).map((f) => f.name), line = String(s.line ?? "");
  // A name once, not also as the step's line.
  if (line && !names.some((n) => n.endsWith(line))) yield short(line, step);
  for (const n of names) yield short(n, step);
  if (s.secret || !(await hasPlain(x))) return;
  const o = await get(x);
  if (locksOf(x, o).length) return;
  if (o.ran) yield plain("ran", o.ran, step);
  if (o.out) yield { ...plain("out", o.out, step), marks: () => outMarks(o.out, o.kept) };
  for (const [k, change] of o.changes.entries()) {
    let marks = null; // of all its lines together, by line
    const marksAt = (n) => { if (!marks) { marks = new Map(); for (const [m, f, len] of marksOf(change.lines)) { if (!marks.has(m)) marks.set(m, []); marks.get(m).push([f, len]); } } return marks.get(n) ?? []; };
    for (const [n, l] of change.lines.entries()) yield { part: k, step, line: n, text: l[3], marks: () => marksAt(n) };
  }
}

// --- the search ---

class Search {
  constructor(c, q) {
    Object.assign(this, { c, q, n: c.rows.n, all: [...c.rows.entries], found: [], total: 0, done: false, over: false, told: false });
    this.counting = []; // the pieces of the file it has at hand; a page has its own, for it's somewhere else in the file
    this.waits = new Set();
    this.running = this.run().catch((e) => { this.failed = e; }).finally(() => { this.done = true; this.wake(); });
  }
  wake() { for (const fn of this.waits) fn(); this.waits.clear(); }
  async run() {
    let since = performance.now();
    for (const x of this.all) {
      if (this.over) return;
      let n = 0;
      for await (const t of textsOf(this.c, x, (y) => this.may(y, this.counting), (y) => this.get(y, this.counting))) {
        n += look(t, this.q).places.length;
        if (performance.now() - since > TURN) { await new Promise((r) => setImmediate(r)); this.c.turn?.(); since = performance.now(); if (this.over) return; }
      }
      if (n) { this.found.push({ x, n, before: this.total }); this.total += n; }
      if (performance.now() - since > TURN) { this.wake(); await new Promise((r) => setImmediate(r)); this.c.turn?.(); since = performance.now(); }
    }
  }
  // Bytes of the file, a few megabytes at once: a step's two lines often lie far apart, so two pieces are kept.
  async bytes({ pos, len }, held) {
    let p = held.find((h) => h.pos <= pos && pos + len <= h.pos + h.b.length);
    if (!p) {
      p = { pos, b: await this.c.file.bytes(pos, Math.max(len, AHEAD)) };
      if (p.b.length < len) throw Object.assign(new Error("changed"), { word: "changed" });
      held.unshift(p);
      held.length = Math.min(held.length, 2);
    }
    return p.b.subarray(pos - p.pos, pos - p.pos + len);
  }
  // Whether the words can stand in a row's lines, before anything is read out of them.
  async may(x, held) {
    if (!this.q.plain) return true;
    for (const p of [x, x.res]) if (p) { const b = await this.bytes(p, held); if (b.toString("latin1").toLowerCase().includes(this.q.plain) || b.includes("\u212a") || b.includes("\u0130")) return true; }
    return false;
  }
  async get(x, held) { return this.c.agent.opened(await this.bytes(x, held), x.res ? await this.bytes(x.res, held) : null, x.i, x.res?.i ?? 0); }

  // Until so many places are known, or all, or it's late.
  async until(many, late) {
    let timer;
    const end = new Promise((r) => { timer = setTimeout(r, late, true); });
    try { while (!this.done && this.total < many && !this.over) if (await Promise.race([new Promise((r) => { this.waits.add(r); }), end])) break; } finally { clearTimeout(timer); }
  }
  async page(from) {
    const hits = [], held = [], late = performance.now() + PAGE;
    let next = from, i = this.found.findIndex((f) => f.before + f.n > from);
    for (; i >= 0 && i < this.found.length && hits.length < HITS && !(hits.length && performance.now() > late); i++) {
      const { x, n, before } = this.found[i];
      let at = before; // a row that has grown since has only the places it was counted with
      for await (const t of textsOf(this.c, x, () => true, (y) => this.get(y, held))) {
        const { places, shown } = look(t, this.q);
        for (const [f, len] of places) {
          if (at >= before + n || hits.length >= HITS) break;
          if (at++ < from) continue;
          hits.push({ ...this.rowOf(x), step: t.step, part: t.part, at: t.line === undefined ? f : [t.line, f], len, ...around(shown, f, len) });
        }
        if (at >= before + n || hits.length >= HITS) break;
      }
      next = hits.length >= HITS ? at : before + n;
    }
    return { hits, next };
  }
  // The row, what it's folded into, and when that's folded away too, the row in the chat.
  rowOf(x) {
    const w = this.c.rows.where(x.pos, x.i) ?? { in: null, outer: null };
    return { row: x.id, in: w.in, ...(w.in !== null && w.outer !== w.in && w.outer !== null ? { outer: w.outer } : {}) };
  }
}

export async function find(c, { words, from = null, who = "" }) {
  const q = wanted(words), all = (c.searches ??= new Map()), old = all.get(who);
  if (!q) { if (old) old.over = true; all.delete(who); return { total: 0, counted: true, hits: [], more: null }; }
  const start = Math.max(0, Number(/^f-(\d{1,12})$/.exec(typeof from === "string" ? from : "")?.[1] ?? 0));
  // The same search goes on. One that has said everything is begun again when the conversation has grown.
  let s = old && old.q.key === q.key && !old.failed && (start > 0 || !old.told || old.n === c.rows.n) ? old : null;
  if (!s) {
    if (old) old.over = true;
    s = new Search(c, q);
    all.delete(who);
    all.set(who, s);
    if (all.size > LINES) { const [first, x] = all.entries().next().value; x.over = true; all.delete(first); }
  }
  // The first answer waits for the count, a later page only until it's full.
  await s.until(start ? start + HITS : Infinity, FIRST);
  c.turn?.();
  if (s.failed) throw s.failed;
  const { total, done } = s, { hits, next } = await s.page(start);
  if (done) s.told = true;
  return { total, counted: done && !s.over, hits, more: done && next >= total ? null : `f-${next}` };
}
