// What the Mac still owes a card: a phone started an agent on it, and the card has to say so. It's kept in ~/.herdr/phone/owes.json
// from right before that agent is asked for, so whatever ends in between, a card that can't be written now (its folder can't be
// written, the disk is full) names its agent as soon as it can.
//
//   { v: 1, list: [{ act, phone, ws, card, token, at, from, old, set, was, session, made, off }] }
//
// act, phone: the start it belongs to. token: whose the card's lock is (cardhold.js); it stays on the agent until the card names it,
// and is given back then. from: the column it was started from, old: the terminal it named then. set: the lines it gets; was: the same lines as they were. session:
// null while nobody knows whether one runs, then its label says it (start.js terminal()). off: that agent ended at once and was
// taken away, so the lines come off again.
//
// It's tried at once and then every 5 seconds, until it's written, the card is gone, or the agent is, whether or not its workspace is still on
// for phones and one is there: the engine is asked for it then (borrow). `status` is written only while the
// card stands where it was started from: an agent that moved it on isn't moved back. An agent that somebody else put on the
// card meanwhile and that runs stays on it.

import { read, write } from "./book.js";
import { written } from "./cardset.js";
import { saysOf, COUNTS } from "../cardhold.js";
import { split, field, boardOf } from "../boardplan.js";
import { closedRows } from "../slicefacts.js";

const EACH = 5000;    // ms between two tries
const COMES = 120000; // how long a session that nobody heard of may still turn up, as long as its lock counts

const nameOf = ({ phone, act }) => `${phone} ${act}`;
const said = (text, k) => field(split(text).head, k) || null;

export class Owes {
  // put: cardput.js. once(args): herdr-ws-once. terminal(entry): the live or ended terminal of that
  // start by its label, or null. none(entry): whether its press says that nothing was started. running(): whether the engine's list is there. borrow(fn): has it there while fn runs. live(address): whether that terminal runs.
  constructor({ file, put, once, terminal, none = () => false, running, borrow = null, live, now = Date.now, log = () => {}, each = EACH }) {
    Object.assign(this, { file, put, once, terminal, void: none, running, borrow, live, now, log, each, stopped: false, busy: new Map(), mine: new Set() });
    this.list = [];
    try { const { v, list } = JSON.parse(read(file)?.toString("utf8") ?? '{"v":1,"list":[]}'); if (v !== 1 || !Array.isArray(list)) throw new Error("not a list"); this.list = list.filter((o) => o && typeof o.act === "string" && typeof o.card === "string" && o.set && o.was); }
    catch (e) { log("what cards are owed can't be read:", e?.code ?? e?.name); }
  }
  keep() { write(this.file, `${JSON.stringify({ v: 1, list: this.list })}\n`); }
  save() { try { this.keep(); } catch (e) { this.log("what a card is owed:", e?.code ?? e?.name); } }

  of(id) { return this.list.find((o) => nameOf(o) === nameOf(id)) ?? null; }
  // The one for a card whose agent runs, or null.
  on(ws, card) { return this.list.find((o) => o.ws === ws && o.card === card && o.session && !o.off) ?? null; }

  // Right before the agent is asked for. On the disk, or it throws and nothing is owed.
  add(o) {
    const entry = { ...o, at: this.now(), session: null, made: null, off: false };
    this.list.push(entry);
    try { this.keep(); } catch (e) { this.list.pop(); throw e; }
    this.mine.add(entry); // whoever starts it says what became of it
    return entry;
  }
  // It runs. Answers what the card says then: in, later or gone.
  runs(o, { id, made }) {
    Object.assign(o, { session: id, made });
    this.save();
    return this.tries(o);
  }
  // That start is over, and whether an agent runs isn't known here any more: look() goes by its label.
  leaves(o) { this.mine.delete(o); }
  // Nothing runs. What the card says already comes off again.
  async none(o) {
    this.mine.delete(o);
    if (!this.list.includes(o) && !o.done) return;
    await this.busy.get(o);
    if (!o.tried) return this.ends(o);
    o.off = true;
    if (!this.list.includes(o)) this.list.push(o);
    this.save();
    await this.tries(o);
  }

  // One try, and never two at once.
  tries(o) {
    const going = this.busy.get(o);
    if (going) return going;
    const p = this.writes(o).catch((e) => { this.log("a card that's owed its agent:", e?.word ?? e?.code ?? e?.name); return "later"; }).finally(() => this.busy.delete(o));
    this.busy.set(o, p);
    return p;
  }
  async writes(o) {
    o.next = this.now() + this.each;
    if (!o.off) await this.holds(o);
    o.tried = true;
    const r = await this.put.owed(o.ws, o.card, (text, def) => (o.off ? this.without(o, text) : this.with(o, text, def)));
    if (r.is === "gone") { await this.ends(o); return "gone"; }
    // What stands there now, not what was written: somebody may have put an older one over it.
    if (r.is !== "in" || !this.stands(o, r.text)) return "later";
    await this.ends(o);
    return "in";
  }
  // The lines, all but those that aren't this start's to write.
  with(o, text, def) {
    if (this.other(o, text)) return text;
    if (said(text, "terminal") !== o.session) o.was = Object.fromEntries(Object.keys(o.set).map((k) => [k, said(text, k)])); // as they are right before
    const { status, ...set } = { ...o.set, terminal: o.session };
    const fields = { ...(status !== undefined && (said(text, "status") ?? "").toLowerCase() === (o.from ?? "") && { status }), ...set };
    if (Object.entries(fields).every(([k, v]) => said(text, k) === v)) return text;
    return closedRows(written(text, fields), fields, boardOf(def).columns);
  }
  // Each line as it was, where it's still the one of this start.
  without(o, text) {
    if (said(text, "terminal") !== o.session) return text;
    const set = { ...o.set, terminal: o.session }, fields = Object.fromEntries(Object.keys(set).filter((k) => said(text, k) === set[k] && set[k] !== o.was[k]).map((k) => [k, o.was[k] ?? null]));
    return written(text, fields);
  }
  // Somebody put another agent on it, and that one runs.
  other(o, text) { const t = said(text, "terminal"); return t !== null && t !== o.session && t !== o.old && this.live(t); }
  stands(o, text) { return o.off ? said(text, "terminal") !== o.session : said(text, "terminal") === o.session || this.other(o, text); }
  // The card's lock on the agent itself. One that somebody else has by now stays theirs.
  async holds(o) {
    const t = this.terminal(o);
    if (o.held || !t?.pid) return;
    const r = await this.once(["card", "keep", o.ws, o.card, o.token, String(t.pid), String(COUNTS.agent), `phone agent ${this.now()} ${o.session}`]);
    o.held = r?.code === 0;
    if (r?.code === 75) this.log("a card's lock is somebody else's:", saysOf(r.stdout)?.by ?? "?");
  }
  // Nothing is owed any more, and the card is free.
  async ends(o) {
    o.done = true;
    this.mine.delete(o);
    this.list = this.list.filter((x) => x !== o);
    this.save();
    await this.once(["card", "free", o.ws, o.card, o.token]).catch(() => null);
  }

  // Every second: who's owed for longer than 5 seconds, and those of a start that nobody watches any more.
  look() {
    if (this.stopped) return;
    if (this.running()) return this.round();
    // With no phone there nobody else keeps the engine's list.
    if (!this.borrow || !this.list.length || this.asking || Math.abs(this.now() - (this.askedAt ?? 0)) < this.each) return;
    this.askedAt = this.now();
    this.asking = this.borrow(async () => { if (this.running() && !this.stopped) { this.round(); await Promise.all(this.busy.values()); } }).catch((e) => this.log("a card that's owed its agent:", e?.word ?? e?.code ?? e?.name)).finally(() => { this.asking = null; });
  }
  round() {
    for (const o of [...this.list]) {
      if (this.mine.has(o) && !o.session) continue;
      if (this.busy.has(o) || (o.next !== undefined && Math.abs(o.next - this.now()) <= this.each && this.now() < o.next)) continue;
      if (o.off) { this.tries(o); continue; }
      const t = this.terminal(o);
      if (!t && !o.session && this.void(o)) { this.ends(o); continue; }
      if (t?.live) { if (!o.session) Object.assign(o, { session: t.id, made: t.made }); this.tries(o); } else if (o.session || Math.abs(this.now() - o.at) >= COMES) this.ends(o);
    }
  }
  stop() { this.stopped = true; }
}
