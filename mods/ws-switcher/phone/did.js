// What phones did on this Mac, for the page Phone in Settings: the last 100 things, newest first, in ~/.herdr/phone/did.json.
//
//   { v: 1, list: [{ at, until, last, what, phone, name, ws, place, on, of, count, criterion, n, s, by }] }
//
// what: connected, opened, typed, message, interrupted, compacted, closed, question, accept, decline, changes, answers, holds, fails (criterion:
// the one that was checked by hand), step (how: tick, untick,
// failed, back; count: how many, on one card), back (a card's steps that didn't work, sent to its agent), put_away and brought_back
// (in Needs you; how: later or archive; all: a whole workspace), and what it wrote on a
// board and in the notes: card_new, card_set, card_move, card_drop, note_new, note_set, note_drop, note_card, and put-back (slices: which ones). name, place (the
// workspace's name) and on (the session's name, the title, or the card's number and title) are as they were then. n: a signed answer's number. s: which
// session or card, or a fingerprint of a note's name, and last: when it was last open or typed in there, for telling whether the same goes on. by: "alert", for a question
// answered from an alert and not in the app. Never in it: what was typed, written, picked or read, or a press that was
// refused. No call hands it to a phone.
//
// Within 5 minutes the same goes on: typing in the same session, and a phone that dropped its line and came back.

import fs from "node:fs";
import crypto from "node:crypto";
import * as F from "../specfacts.js";
import { read, write } from "./book.js";
import { short } from "./homes.js";

export const MOST = 100;
const SAME = 5 * 60000;
const LATER = 5000;      // ms until what was done to a session is written down. What was done to a card, a note or a spec is at once: nothing finds it again
const DAY = 24 * 3600000;
const MINUTE = 60000;
const KINDS = { open: "opened", typed: "typed", paste: "typed", message: "message", interrupt: "interrupted", compact: "compacted", close: "closed", answer: "question" };
const BOARD = ["card_new", "card_set", "card_move", "card_drop", "note_new", "note_set", "note_drop", "note_card", "put-back"];
const JOINS = { card_set: ["card_set"], card_move: ["card_move"], note_set: ["note_set", "note_new"] }; // which lines go on; each of the others is a thing of its own
const ANSWERS = ["accept", "decline", "changes", "answers", "holds", "fails"];

export class Did {
  // file: did.json. homes: homes.js, for the workspaces' names and their signed answers. sessionOf(id): { ws, name } or null.
  // cardOf(ws, name): { id, title } or null.
  constructor({ file, homes, sessionOf = () => null, cardOf = () => null, now = Date.now, log = () => {}, later = LATER }) { Object.assign(this, { file, homes, sessionOf, cardOf, now, log, later, list: [], timer: null }); }

  start() {
    fs.rmSync(`${this.file}.broken`, { force: true });
    try {
      const b = read(this.file);
      if (b !== null) {
        const o = JSON.parse(b.toString("utf8"));
        if (o?.v !== 1 || !Array.isArray(o.list) || !o.list.every((e) => e && Number.isFinite(e.at) && typeof e.what === "string")) throw new Error("not a list");
        this.list = o.list.slice(0, MOST);
      }
    } catch (e) {
      this.log("what phones did can't be read, so a new list begins:", e?.code ?? e?.name);
      try { fs.renameSync(this.file, `${this.file}.broken`); } catch {}
    }
    try { if (this.signed()) this.write(); } catch (e) { this.log("the signed answers:", e?.code ?? e?.name); }
  }
  // Answers of the last day that counted while nothing here heard of it: the program ended in between, say.
  signed() {
    const known = new Set(this.list.map((e) => e.n)), from = this.now() - DAY;
    let any = false;
    for (const d of this.homes.all()) {
      let lines;
      try { lines = F.parseJsonl(fs.readFileSync(`${this.homes.root}/${d.id}/decisions/signed.jsonl`, "utf8")); } catch { continue; }
      const by = new Map();
      for (const l of lines) by.set(l.n, { ...by.get(l.n), ...l });
      for (const r of by.values()) if (r.state === "in" && r.at >= from && !known.has(r.n) && ANSWERS.includes(r.do)) { this.put(this.answer({ ...r, ws: d.id, what: r.do, on: r.title ?? r.item })); any = true; }
    }
    return any;
  }

  place(ws) { return short(this.homes.all().find((d) => d.id === ws)?.name ?? ws, 80); }
  answer({ at, what, phone, name, ws, of, on, count, criterion, n }) { return { at, what, phone, name, ws, place: this.place(ws), on: short(on, 200), of, ...(count ? { count } : {}), ...(criterion ? { criterion } : {}), n }; }

  // --- what happens ---

  // phone: its record. back: it had another line open, or lost one just now (was: when).
  connected(phone, was, back) {
    const now = this.now();
    if ((back || near(now, was)) && this.list.some((e) => e.what === "connected" && e.phone === phone.id)) return;
    this.put({ at: now, what: "connected", phone: phone.id, name: phone.name });
    this.soon();
  }
  // Something done to a session (live.js, close.js): kind as its call is named. "left": it isn't open there any more. was: { ws, name }
  // of one that has ended by now.
  session({ phone, name, kind, session, made, is = "in", from, was = null }) {
    const what = KINDS[kind] ?? null, now = this.now(), s = `${session} ${made}`;
    if (is !== "in" && is !== "unsure") return;
    const mine = (w) => this.list.find((e) => e.what === w && e.phone === phone && e.s === s);
    if (what === "opened" || kind === "left" || what === "typed") {
      const o = mine("opened"), same = o && near(now, o.last ?? o.at);
      if (o && (same || kind === "left")) { o.last = now; if (what !== "typed") { this.soon(); return; } }
      if (kind === "left") return;
    }
    if (what === "typed") {
      const t = mine("typed");
      if (t && near(now, t.until ?? t.at)) { t.until = now; this.soon(); return; }
    }
    if (!what) return;
    const at = was ?? this.sessionOf(session);
    this.put({ at: now, what, phone, name, ws: at?.ws ?? null, place: at?.ws ? this.place(at.ws) : null, on: at?.name ?? "Terminal", s, ...(what === "question" && from === "alert" && { by: "alert" }) });
    this.soon();
  }
  // Something done to a card (steps.js, back.js), never with what was written.
  card({ phone, name, what, how, ws, card }) {
    const now = this.now(), s = `card ${ws}/${card}`, c = this.cardOf(ws, card);
    const same = what === "step" && this.list.find((e) => e.what === what && e.how === how && e.phone === phone && e.s === s);
    if (same && near(now, same.until ?? same.at)) Object.assign(same, { until: now, count: (same.count ?? 1) + 1 });
    else this.put({ at: now, what, phone, name, ws, place: this.place(ws), on: short([c?.id ?? card, c?.title].filter(Boolean).join(" "), 200), s, ...(how && { how }) });
    this.write();
  }
  // Something put away in Needs you or brought back (away.js). how: of what's put away, later or archive. all: the whole
  // workspace; else on is the row's title. phone: its record.
  away({ phone, ws, how, back = false, all = false, on = null }) {
    this.put({ at: this.now(), what: back ? "brought_back" : "put_away", phone: phone.id, name: phone.name, ws, place: this.place(ws), on: all ? "" : short(on, 200), ...(!back && { how }), ...(all && { all: true }) });
    this.write();
  }
  // Something written on a board or in the notes (writing.js). what: one of BOARD's. card, note: which one, by the name it goes by
  // here. on: the card's number and title, or the note's first line, and nothing else of what was written. phone: its record.
  // What's typed into a note goes with its making: that began with its first letters. names: those the note had before. What was made,
  // deleted or made a card is a line each time, and nothing goes on across it: a number or a name may be used anew.
  board({ phone, ws, what, card = null, note = null, names = [], slices = null, on }) {
    if (!BOARD.includes(what)) throw new Error(`${what}: no such line`);
    const of = (n) => `note ${crypto.createHash("sha256").update(`${ws}/${n}`).digest("hex").slice(0, 16)}`; // its name has its first line in it, as it was
    const now = this.now(), s = card === null ? of(note) : `card ${ws}/${card}`, all = [s, ...names.map(of)], said = card === null ? short(on, 60) : short(on, 200);
    const its = this.list.filter((e) => all.includes(e.s) && BOARD.includes(e.what)), end = its.findIndex((e) => !JOINS[e.what]), last = end < 0 ? its : its.slice(0, end + 1);
    const same = last.find((e) => JOINS[what]?.includes(e.what) && e.phone === phone.id);
    if (same && near(now, same.until ?? same.at)) Object.assign(same, { until: now, on: said, s });
    else this.put({ at: now, what, phone: phone.id, name: phone.name, ws, place: this.place(ws), on: said, s, ...(slices && { slices }) });
    this.write();
  }
  // A signed answer that counted: once, however often the phone asks what became of it. On the disk at once.
  counted({ phone, ...a }) {
    if (this.list.some((e) => e.n === a.n)) return;
    this.put(this.answer({ ...a, phone: phone.id, name: phone.name }));
    this.write();
  }

  put(e) {
    // One that comes late goes where it belongs, last when all others are newer (and off the list when it's full). What
    // happens now is first, also after the clock was put back.
    const i = this.list.findIndex((x) => x.at <= e.at), late = e.n && this.now() - e.at > MINUTE;
    this.list.splice(i > 0 && e.n ? i : i < 0 && late ? this.list.length : 0, 0, e);
    this.list.length = Math.min(this.list.length, MOST);
  }

  // --- its file ---

  soon() { this.timer ??= setTimeout(() => this.write(), this.later); }
  write() {
    clearTimeout(this.timer);
    this.timer = null;
    try { write(this.file, `${JSON.stringify({ v: 1, list: this.list })}\n`); } catch (e) { this.log("what phones did:", e?.code ?? e?.name); }
  }
  stop() { if (this.timer) this.write(); }
}
// Within 5 minutes, and not from before the clock was put back.
const near = (now, then) => Number.isFinite(then) && Math.abs(now - then) < SAME;
