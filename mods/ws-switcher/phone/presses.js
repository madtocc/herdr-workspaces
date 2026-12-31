// The presses with which a phone changes a workspace's settings: each counts once or not at all, whatever ends in between,
// and the phone can ask what became of it. A press belongs to its phone and its workspace, and a phone has each number once.
//
// ~/.herdr/phone/sets.jsonl has two lines for each, on the disk before what they speak of:
//
//   { act, state: "begun", at, phone, ws, sum, what, was, to, by?, look }
//   { act, state: "in" | "no" | "void", at, phone, ws, sum?, what?, why?, same?, left?, rest? }
//
// Nothing that was typed is in it, but for a change that was signed: by has its whole message and signature (change.js), and a
// rule's sentence is in that. was and to are fingerprints of the values, sum is one of all that was asked, for telling
// the same press again from another one with its number. The number is part of each, so the same word looks different in
// every press. by: what else finding or finishing it takes, keys and ids only. look: what the page Phone may say of it
// ({ on, how, … }), never a text; the name of a project or a group in it (item) isn't written down here. void: it never came or was stopped before it wrote, and can't count any more. same: it was
// so already. own: the workspace that has the folder already (newws.js). A press with steps of its own (a card's start) has `step` in its first line, and one line more before each
// further step: { act, state: "begun", at, phone, ws, step, note? }; step is null in the last line of one that was stopped in the middle. note: what it takes to undo
// that step, a small object without anything typed; the last one counts, until the press has ended. left: something of those steps couldn't be undone. rest: what of it is still there and has to
// go, as in a note; null once it's gone (newws.js). One that was begun and has no last line is judged by the files, by
// whoever knows its kind. Lines go after 30 days, or as many as whoever makes such a list says (makes.js).

import fs from "node:fs";
import crypto from "node:crypto";
import { read, write } from "./book.js";
import { NEW } from "../startsigned.js";

const DAY = 24 * 3600000;
const ACT = /^[0-9a-f]{16}$/;
// What the page Phone hears of already when it's begun: whether it runs shows only seconds later.
const RUNS = ["start", "continue", "card", "build", ...NEW, "workspace", "auto", "read",
  "task-done", "task-away", "task-back", "task-undo", "task-place", "task-reply", "task-start", "task-answer", "task-stop", "found-handled", "found-snooze", "agent-check", "agent-pause", "agent-resume", "chat-say", "chat-cancel", "chat-again",
  "pr-merge", "pr-ready", "pr-open", "pr-text", "commit", "push", "pull", "tree-open", "tree-update", "tree-remove", "hand-over", "button", "file"];

// A value as text, for comparing: an object's keys in any order.
const canon = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? "";
export const same = (a, b) => canon(a) === canon(b);
export const sumOf = (v) => crypto.createHash("sha256").update(canon(v)).digest("hex").slice(0, 32);
const printOf = (act, v) => sumOf([act, v]);
const keyOf = ({ phone, act }) => `${phone} ${act}`;

export class Presses {
  // phones(): the list. gate.looked: what phones did, for the page Phone. ready(x): until the files can be asked for the value of one.
  constructor({ file, gate, phones = () => [], now = Date.now, log = () => {}, ready = async () => {}, days = 30 }) { Object.assign(this, { file, gate, phones, now, log, ready, days, acts: null, judges: new Map() }); }

  // fn(entry), at once: how the files say that one of this kind ended: { is: "in" | "no" | "never" | "unsure", why, now, later }, now: the
  // value as it stands, later: it's asked again, so there's nothing to note yet. The entry has only fingerprints: is(entry, "to", value) says whether that was it.
  judge(what, fn) { this.judges.set(what, fn); return this; }
  is(x, field, value) { return x[field] === printOf(x.act, value); }

  // All there are, or null while the file can't be read: then none may be made, because it may have been made before.
  known() {
    if (this.acts) return this.acts;
    let acts;
    try { acts = this.lines(); } catch (e) { this.log("the presses can't be read:", e?.code ?? e?.name); return null; }
    try { this.sift(acts); } catch (e) { this.log("the old presses:", e?.code ?? e?.name); }
    return (this.acts = acts);
  }
  // Those that are too old go, also while the program runs on. What stays is written as the file has it: what's known here
  // says more than may stand there (a project's name).
  tidy() {
    const acts = this.known();
    if (!acts) return;
    this.sift(this.lines());
    for (const [k, x] of acts) if (!x.going && this.old(x)) acts.delete(k);
  }
  old(x) { return this.now() - x.at > this.days * DAY; }
  lines() {
    const acts = new Map();
    for (const l of (read(this.file)?.toString("utf8") ?? "").split("\n")) {
      let o;
      try { o = JSON.parse(l); } catch { continue; } // half a line, from a power cut
      if (!ACT.test(o?.act) || typeof o.state !== "string") continue;
      const x = { ...acts.get(keyOf(o)), ...o };
      if (x.state !== "begun") delete x.note;
      acts.set(keyOf(o), x);
    }
    return acts;
  }
  sift(acts) {
    const old = [...acts].filter(([, x]) => this.old(x));
    for (const [k] of old) acts.delete(k);
    if (old.length) write(this.file, [...acts.values()].map((x) => `${JSON.stringify(x)}\n`).join(""));
  }
  of(id) { return this.known()?.get(keyOf(id)) ?? null; }
  // One line more, on the disk when this is through. Never behind half a one.
  write(o) {
    const { O_RDWR, O_APPEND, O_CREAT, O_NOFOLLOW } = fs.constants, h = fs.openSync(this.file, O_RDWR | O_APPEND | O_CREAT | O_NOFOLLOW, 0o600);
    try {
      const { size } = fs.fstatSync(h), end = Buffer.alloc(1);
      if (size) fs.readSync(h, end, 0, 1, size - 1);
      fs.writeSync(h, `${size && end[0] !== 10 ? "\n" : ""}${JSON.stringify(o)}\n`);
      fs.fsyncSync(h);
    } finally { fs.closeSync(h); }
  }

  // --- one press ---

  // Does it, unless it was there before: then it's the same outcome. id: { act, phone (its id), ws, what }. asked: all that was
  // asked with it. fn(entry) answers { is: "in", now, same? } or { is: "no", why }, and calls begin() before it writes
  // anything. What it throws with a word of the gate's in it: the press didn't count, and the phone hears that word.
  async once({ act, phone, ws, what }, asked, fn) {
    if (!ACT.test(act)) return no("number");
    const acts = this.known(), id = { act, phone, ws, what }, sum = printOf(act, asked);
    if (!acts) return no("write");
    const had = acts.get(keyOf(id));
    if (had) return had.ws !== ws || (had.state !== "void" && had.sum !== sum) ? no("number") : had.going ?? this.became(had);
    const x = { ...id, sum, state: "new" };
    acts.set(keyOf(id), x);
    x.going = this.make(x, fn).finally(() => { x.going = null; });
    return x.going;
  }
  async make(x, fn) {
    let r = null;
    try { r = await fn(x); }
    catch (e) {
      if (e?.word === "busy") r = no("busy");
      else if (e?.word) { this.end(x, "void", x.step ? { step: null } : {}); throw e; }
      else if (e?.syscall) r = no("write");
      else this.log("a setting:", e?.name, String(e?.stack ?? "").split("\n").find((l) => /^\s+at /.test(l))?.trim() ?? ""); // its message may hold what's in a file
    }
    if (r?.is === "in") { x.now = r.now; this.end(x, "in", r.same ? { same: true } : {}); }
    else if (r?.is === "no") this.end(x, "no", { why: r.why, ...(r.own && { own: r.own }) });
    else if (x.state === "new") { this.acts.delete(keyOf(x)); throw Object.assign(new Error("a setting"), { word: "failed" }); }
    else { this.settle(x); return this.became(x); } // the files say it, or nobody can
    return r.is === "in" ? { is: "in", at: x.at, now: r.now } : r;
  }
  // Before anything is written into the person's file. was, to: the values. by: keys and ids, never something typed. Throws
  // when it can't be kept: then nothing is.
  begin(x, { was, to, by, look, step, note }) {
    const { act, phone, ws, sum, what } = x, fields = { was: printOf(act, was), to: printOf(act, to), ...(by && { by }) }, { item: _item, ...said } = look, at = step && { step, ...(note && { note }) };
    this.write({ act, state: "begun", at: this.now(), phone, ws, sum, what, ...fields, look: said, ...at });
    Object.assign(x, { state: "begun", ...fields, look, ...at });
    if (RUNS.includes(look.what)) this.note(x, true);
  }
  // The next step of one that was begun, on the disk before it's done. Throws when it can't be kept: then it isn't done.
  step(x, step, note) {
    const { act, phone, ws } = x, its = { step, ...(note && { note }) };
    this.write({ act, state: "begun", at: this.now(), phone, ws, ...its });
    Object.assign(x, its);
  }
  // How it ended. In memory in any case: when it can't be written down, the next start asks the files again.
  end(x, state, more = {}) {
    const { act, phone, ws, sum, what } = x, begun = x.state === "begun";
    Object.assign(x, { state, at: this.now(), ...more });
    delete x.note;
    try { this.write({ act, state, at: x.at, phone, ws, ...(begun || !sum ? {} : { sum, what }), ...(x.left && { left: true }), ...(x.rest && { rest: x.rest }), ...more }); } catch (e) { x.unkept = true; this.log("a press's end:", e?.code ?? e?.name); }
    if (state === "in" || begun) this.note(x);
  }
  // What it made is still there and has to go later (rest), or it's gone (null): kept with its end, whenever that is.
  leave(x, rest) {
    x.rest = rest;
    if (x.state === "new" || x.state === "begun") return;
    try { this.write({ act: x.act, state: x.state, at: x.at, phone: x.phone, ws: x.ws, rest }); } catch (e) { this.log("what a press left:", e?.code ?? e?.name); }
  }
  // One that never came: if it's still on its way, it can't count later.
  burn({ act, phone, ws }) {
    const x = { act, phone, ws, state: "new" };
    this.acts.set(keyOf(x), x);
    this.end(x, "void");
  }
  // For the page Phone: that something was changed or started, by whom, and a choice. The same number is there only once.
  // unsure: nobody can tell whether it was. When it turns out later that it was, that note takes this one's place; a start
  // that turns out to be none takes its note out again.
  note(x, unsure = false) {
    if (x.same || !x.look || !this.gate.looked) return;
    try {
      if (x.state === "no" || x.state === "void") { if (RUNS.includes(x.look.what)) this.gate.looked.drop(x.phone, x.act, x.look.what); return; }
      this.gate.looked.note({ phone: this.phones().find((p) => p.id === x.phone) ?? { id: x.phone, name: null }, what: "setting", ws: x.ws, n: x.act, at: x.at, ...x.look, ...(unsure && { unsure }) });
    } catch (e) { this.log("a press for the page Phone:", e?.code ?? e?.name); }
  }

  // --- what became of it ---

  settle(x) {
    if (x.state !== "begun") return;
    let r;
    try { r = this.judges.get(x.what)?.(x); } catch (e) { this.log("a press that was begun:", e?.code ?? e?.name); }
    if (r?.is === "in") { x.now = r.now; this.end(x, "in"); }
    else if (r?.is === "no") this.end(x, "no", { why: r.why });
    else if (r?.is === "never") this.end(x, "void");
    else if (!r?.later) this.note(x, true);
  }
  // One that counted before the program was started again: its value is what the files say now.
  async became(x) {
    this.settle(x);
    if (x.state === "in") {
      if (!("now" in x)) { await this.ready(x); try { x.now = this.judges.get(x.what)?.(x)?.now; } catch (e) { this.log("a press that counted:", e?.code ?? e?.name); } }
      return { is: "in", at: x.at, now: x.now };
    }
    if (x.state === "no") return no(x.why);
    return { is: x.state === "void" ? "never" : "unsure" };
  }
  // settings_did
  async did(id) {
    if (!ACT.test(id.act)) return { is: "never" };
    if (!this.known()) return { is: "unsure" };
    const had = this.of(id);
    if (had && had.ws !== id.ws) return { is: "never" }; // it's another one's there, so here it can't count
    if (had?.going) { const r = await had.going.catch(() => this.became(had)); return r.is === "no" ? no(r.why) : r; }
    if (had) return this.became(had);
    this.burn(id);
    return { is: "never" };
  }

  // At the worker's start: a note of each that counted, and none of a start that was none, because the program may have
  // ended before it. Answers those that were begun and never ended.
  open() {
    const all = [...this.known()?.values() ?? []];
    for (const x of all) if (x.state !== "begun") this.note(x);
    return all.filter((x) => x.state === "begun");
  }
}
const no = (why) => ({ is: "no", why });
