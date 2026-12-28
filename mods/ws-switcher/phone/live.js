// A session that's open on a phone. One line carries one: `open` makes the line live, and closing the line is how a phone
// leaves. Each live line has an engine connection of its own (wire.js) with a stream that watches and, from the first key
// on, one at 0 by 0 that types. Neither ever has a size; only fit.js sends one.
//
// To the phone, beside calls and their answers (all numbers with the smallest byte first):
//   2 SIZE     cols u16, rows u16        the Mac's size changed, the picture goes on
//   3 PICTURE  what the program printed, at most 16 KB
//   4 MARK     number u32, whole u8      1: the picture up to here is whole, so keys may be pressed on it
//   5 TYPED    press u32                 the engine has it
//   6 REFUSED  press u32, why u8         acts.js WHY
//   8 START    cols u16, rows u16, history u8   empty the screen, a new picture begins
// From the phone:
//   65 SEEN    mark u32                  everything before it is on the glass
//   66 PRESS   press u32, mark u32, then 1 to 4096 bytes
//   67 SHOWN   press u32                 the refusal was shown
//
// Before anything of a session is sent, the gate is asked again whether its workspace is on. The first no ends the line,
// and what still waited for the phone is thrown away.

import fs from "node:fs";
import { Wire } from "./wire.js";
import { no } from "./homes.js";
import { Queues, Numbers, Talk, LONGEST_PASTE, AGE, WHY, press, paste, notIn, whyNot, barred } from "./acts.js";
import { Asked, Pressed, Shares } from "./asked.js";
import { answer, message, interrupt } from "./tell.js";
import { cuts } from "./asks.js";
import { Askings } from "./asking.js";
import { Pace, FULL } from "./pace.js";
import { Front, SHELLS } from "./front.js";
import { sameAgent } from "./engine.js";
import { isLauncher } from "./sessions.js";

const SIZE = 2, PICTURE = 3, MARK = 4, TYPED = 5, REFUSED = 6, START = 8;
const SEEN = 65, PRESS = 66, SHOWN = 67;
const PIECE = 16 * 1024;
const MARK_BYTES = 32 * 1024; // never more picture than this between two marks
const MARK_QUIET = 50;        // ms without a new byte
const MARK_EVERY = 3000;      // also with nothing new: the phone sees that the Mac is there
const DRAWN = 100, DRAWN_BY = 500; // after a new size the program draws again: whole once it's quiet, or by then
const STALE = 5000;           // no end of a picture for so long, with room to send: this engine marks it some other way
const OLDER = 2000;           // lines
const KNOWN = 5000;           // how long it may stay unknown whether a workspace is on
const LAST = 2000;            // for a finished session's last screen
const YOUNG = 15000;          // ms: so long after its start a session's agent may still be on its way
const COMES = 5000;           // and so long whoever opens it waits for that
const MARKS = 4096;
const WATCH = 100;            // between two looks at a session that isn't open but has a mark
const WATCHED = 8;            // sessions of one line that are looked at like that
const KEPT = 60000;           // ms: how long a chat's mark is known. It takes keys for AGE only

// A full picture begins with one sign and has the other one right behind its last cell. A piece may end in the middle of either.
const BEGINS = Buffer.from("\x18\x1b[!p", "latin1"), ENDS = [Buffer.from("\x1b[?9001h"), Buffer.from("\x1b[?9001l")];
const LONG = 8;
export class Signs {
  constructor() { this.rest = Buffer.alloc(0); this.whole = false; }
  feed(bytes) {
    const b = this.rest.length ? Buffer.concat([this.rest, bytes]) : bytes;
    const from = b.lastIndexOf(BEGINS), to = Math.max(b.lastIndexOf(ENDS[0]), b.lastIndexOf(ENDS[1]));
    if (from >= 0 || to >= 0) this.whole = to > from;
    // Only the beginning of a sign may stay, never a whole one, or it would count twice.
    let n = Math.min(LONG - 1, b.length);
    for (; n > 0; n--) { const t = b.subarray(b.length - n); if ([BEGINS, ...ENDS].some((s) => n < s.length && s.subarray(0, n).equals(t))) break; }
    this.rest = Buffer.from(b.subarray(b.length - n));
    return this.whole;
  }
}

// Numbered marks behind the picture: which bytes each one follows, when it went, and whether the picture was whole there.
// One count for a line, and so is that of its pictures (start): what was pressed on one session's picture and comes when
// another one is open is on no mark of that one.
export class Marks {
  constructor() { Object.assign(this, { last: 0, pictures: 0, by: new Map(), passed: 0, credited: 0, seen: 0 }); }
  get ahead() { return this.passed - this.credited; } // on its way to the phone
  begin() { this.passed = this.credited = 0; } // a new stream: its bytes are counted from here
  // asked: what the session's agent asked there (asked.js). ran: the process that was in front of it.
  next(at, start, whole, turn, asked = null, ran = null) {
    this.last++;
    this.by.set(this.last, { at, start, whole, turn, asked, ran, passed: this.passed, ahead: this.ahead, sent: Date.now() });
    for (const [n, m] of this.by) { if (this.by.size <= MARKS && !(n < this.seen && at - m.at > 60000)) break; this.by.delete(n); }
    return this.last;
  }
  get(n) { return this.by.get(n) ?? null; }
  old(n) { return n > 0 && n <= this.last && !this.by.has(n); } // sent once, and long gone
  // The phone has everything up to this one: how much of it the engine doesn't know yet.
  back(n, start) {
    const m = this.by.get(n);
    if (!m) return 0;
    this.seen = Math.max(this.seen, n);
    if (m.start !== start) return 0;
    const more = Math.max(0, m.passed - this.credited);
    this.credited += more;
    return more;
  }
}

const u16s = (...n) => { const b = Buffer.alloc(2 * n.length); n.forEach((x, i) => b.writeUInt16LE(x, 2 * i)); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const keyOf = (a) => (typeof a.session === "string" && a.session.length <= 64 ? `${a.session} ${Number(a.made)}` : "none");
const cells = (n, most) => (Number.isInteger(n) && n > 0 && n <= most ? n : null);

// alone: for one call, on a line where this session isn't open. It has no picture, tells the phone nothing by itself, and
// its end isn't the line's. One of these that stays (Lives.stand()) says what happens to `hears`.
class Live {
  constructor(all, phone, line, session, made, alone = false) {
    Object.assign(this, { all, phone, line, session, made, alone, over: false, start: 0, marks: (line.marks ??= new Marks()), refused: null, deaf: 0, held: [], looked: null, early: [], waits: [], owed: 0, W: null, T: null, opening: null, asked: null, talk: null, hears: null, got: 0, given: 0, gotAt: 0, fullAt: 0, most: FULL, enter: null, proof: null });
    if (!all.paces.has(phone.id)) all.paces.set(phone.id, new Pace());
    this.pace = all.paces.get(phone.id);
    all.every.add(this);
  }
  // early: what came before the answer to `open` has left; null from then on. Until then nothing else is said.
  get key() { return `${this.session} ${this.made}`; }

  async connect() {
    if (this.wire) return;
    const w = await new Wire(this.all.socket() ?? "").connect();
    if (this.over) { w.close(); throw no("not_there"); } // the phone left meanwhile
    this.wire = w;
    this.wire.onEnd(() => this.leave("not-running"));
    await this.all.trial?.ready(this.wire.version);
    await this.wire.events((type) => { if (["finished", "removed", "lost", "restarted", "missed"].includes(type)) this.ended(type); else if (type === "status") { this.asked?.stir(); this.hears?.({ event: "status" }); } }, this.session);
  }
  // In its first moments a started session has the shell or the launcher in front, and whatever is in front as it's opened counts
  // for its agent: the agent itself would be another one then, and the phone would be told that the one before has ended. Who comes
  // that early waits for it. A script that stays behind its shell is waited for in vain, and taken as it is.
  async comes(is) {
    const until = performance.now() + COMES, early = (t) => t.live && t.made === this.made && t.starts !== null && t.report === null && Date.now() - t.made < YOUNG && (t.agent === null || isLauncher(t.agent) || SHELLS.has(t.program));
    while (early(is) && !this.over && performance.now() < until) { await new Promise((r) => setTimeout(r, 100)); is = await this.wire.get(this.session); }
    return is;
  }
  // What a call needs to know of it. is: the engine's word. named: the agent as the engine has it. One behind a wrapper, or
  // that began just now, only `ps` tells.
  async facts(is) {
    is = await this.comes(is);
    if (!is.live || is.made !== this.made || is.pid === null) throw no("not_there");
    if (this.front?.pid !== is.pid) this.front = new Front(is.pid);
    const seen = is.agent === null || is.front === null ? await this.front.look() : null, agent = is.agent ?? seen?.agent ?? null;
    if (this.over) throw no("not_there");
    Object.assign(this, { changed: false, pid: is.pid, agent, named: is.agent, size: is.size, told: is.agent, ran: is.front ?? seen?.group ?? null, others: 0, refused: null });
    const was = this.asked;
    this.asked = agent === null ? null : new Asked(this);
    was?.stop(); // behind the new one, so what they share stays
    this.typing = this.mayType();
  }
  // For one call, without a picture.
  async begins() {
    await this.connect();
    await this.facts(await this.wire.get(this.session));
    this.early = null;
    this.start = `${this.key} ${this.pid}`; // so a mark of this session's holds for the next call too
  }
  // A new picture: the answer to `open`. begin() lets it out, once that answer has left.
  async open({ cols, rows, history }) {
    await this.connect();
    clearTimeout(this.timer);
    this.W?.close();
    this.early = [];
    this.start = ++this.marks.pictures;
    const start = this.start, mine = (fn) => (...a) => { if (this.over || this.start !== start) return; if (this.early) this.early.push(() => fn(...a)); else fn(...a); };
    const W = await this.wire.watch(this.session, [cols, rows], { data: mine((b) => this.picture(b)), size: mine((c, r) => this.then(() => this.sized(c, r))), over: mine(() => this.then(() => this.leave("finished"))) }, { history: history ? OLDER : 0 });
    if (!W.is.live || W.is.made !== this.made || W.is.pid === null) { W.close(); throw no("not_there"); }
    // Another program than before: what types belongs to that one, and goes.
    if (this.pid !== undefined && this.pid !== W.is.pid) { this.T?.close(); this.T = null; }
    clearTimeout(this.last); // the one before had ended, and this one runs in its place
    await this.facts(W.is);
    const colors = this.all.colors();
    Object.assign(this, { W, last: null, history: Boolean(history), colored: JSON.stringify(colors) });
    return { size: this.size, app: this.agent, typing: this.typing, colors, fit: this.all.fits.take(this) };
  }
  begin() {
    if (this.over || !this.early) return;
    const now = Date.now();
    Object.assign(this, { signs: new Signs(), fresh: 0, dataAt: now, markAt: now, sizeAt: 0, markedWhole: false, said: this.size, waits: [], owed: 0, got: 0, given: 0, gotAt: now, fullAt: 0 });
    this.marks.begin();
    const wait = this.early;
    this.early = null;
    this.out(START, u16s(...this.size, this.history ? 1 : 0).subarray(0, 5));
    for (const fn of wait) fn();
    this.arm();
    this.asked?.stir();
  }

  // --- to the phone ---

  // Whether the next byte may go. false: this just ended the line. undefined: not known at this moment. With the engine gone
  // its list is empty, which says nothing of the session: still not a byte more goes, and what waits is thrown away as for a
  // no, but the word is the one after which the phone comes back by itself.
  allowed() {
    if (this.over) return false;
    const at = this.all.gate.sessionAt(this.session, this.made, this.at), may = at === undefined ? undefined : Boolean(at); // also the end of one that's over
    if (at) this.at = at;
    if (may === false) this.leave(this.all.gate.running() ? "not-there" : "not-running", true);
    return may;
  }
  out(kind, payload) { this.pass(() => this.line.send(kind, payload)); }
  say(o) { if (this.hears) this.hears(o); else if (!this.alone) this.pass(() => this.line.say({ ...o, session: this.session, made: this.made })); }
  pass(fn) {
    if (this.over || this.line.over) return;
    const may = this.held.length ? undefined : this.allowed();
    if (may) return fn();
    if (may === false) return;
    this.held.push(fn);
    if (this.held.length === 1) this.let();
  }
  // What came while it wasn't known whether the workspace is on, in its order, as soon as it is.
  async let() {
    if (!await this.sure()) return this.leave("not-there", true);
    while (this.held.length && !this.over) {
      const may = this.allowed();
      if (may === undefined) return this.let();
      if (may) this.held.shift()();
    }
  }
  async sure() {
    for (const by = Date.now() + KNOWN; !this.over && Date.now() < by;) {
      if (this.all.gate.may(this.session, this.made) !== undefined) return true;
      await Promise.race([this.all.gate.settle(), new Promise((r) => setTimeout(r, 100))]);
      await new Promise((r) => setTimeout(r, 10));
    }
    return false;
  }

  // The picture waits here while enough of it is on its way (pace.js), and whatever comes behind it too.
  picture(b) {
    this.got += b.length;
    this.gotAt = Date.now();
    if (this.got - this.given >= FULL) this.fullAt = this.gotAt; // the engine has stopped, and later sends a new one
    for (let i = 0; i < b.length; i += PIECE) this.waits.push(b.subarray(i, i + PIECE));
    this.go();
    this.asked?.stir();
  }
  then(fn) { if (this.waits.length) this.waits.push(fn); else fn(); }
  go(all = false) {
    while (this.waits.length && !this.over) {
      const x = this.waits[0];
      if (typeof x !== "function" && !all && this.marks.ahead > 0 && this.marks.ahead + x.length > this.pace.room()) break;
      this.waits.shift();
      if (typeof x === "function") { x(); continue; }
      const piece = x;
      this.signs.feed(piece);
      this.marks.passed += piece.length;
      this.fresh += piece.length;
      this.dataAt = Date.now();
      this.out(PICTURE, piece);
      if (this.fresh >= MARK_BYTES) this.mark();
    }
    this.arm();
  }
  sized(cols, rows) {
    if (this.said[0] === cols && this.said[1] === rows) return; // the first one only repeats START
    this.size = this.said = [cols, rows];
    this.sizeAt = this.dataAt = Date.now();
    this.markedWhole = false;
    this.out(SIZE, u16s(cols, rows));
    this.arm();
  }

  // --- marks ---

  whole(now = Date.now()) {
    if (this.asked && !this.asked.is) return false; // nothing may be pressed before it's known what's asked
    if (!this.signs.whole) {
      if (now - this.dataAt < STALE || this.waits.length || this.marks.ahead + this.owed >= FULL) return false;
      this.signs.whole = true;
    }
    if (this.sizeAt && now - this.dataAt < DRAWN && now - this.sizeAt < DRAWN_BY) return false;
    this.sizeAt = 0;
    return true;
  }
  mark() {
    const now = Date.now(), whole = this.alone || this.whole(now), n = this.marks.next(this.all.now(), this.start, whole, this.program()?.turn ?? null, this.asked?.is ?? null, this.ran);
    this.fresh = 0;
    this.markAt = now;
    this.markedWhole = whole;
    // One of a session that isn't open here goes into the call's answer: as a frame it would count for the picture that is.
    if (!this.alone) this.out(MARK, Buffer.concat([u32(n), Buffer.from([whole ? 1 : 0])]));
    return n;
  }
  // For one that stands without a picture: a mark that counts for this reading (asked.js), or 0 once it's over.
  markOf({ text: _text, pic: _pic, rows, ...now }) {
    if (this.over || !this.asked) return 0;
    this.asked.is = { ...now, rows: now.name === "unknown" ? rows : null };
    const n = this.mark(), at = this.all.now();
    (this.sent ??= []).push([n, at]);
    while (at - this.sent[0][1] > KEPT) this.marks.by.delete(this.sent.shift()[0]);
    return n;
  }
  // The next moment at which a mark may be due.
  arm() {
    clearTimeout(this.timer);
    if (this.over || this.early || this.alone) return;
    const now = Date.now(), at = [this.markAt + MARK_EVERY];
    if (this.fresh) at.push(this.dataAt + MARK_QUIET);
    if (!this.markedWhole && (!this.asked || this.asked.is)) at.push(this.signs.whole ? (this.sizeAt ? Math.min(this.dataAt + DRAWN, this.sizeAt + DRAWN_BY) : now) : this.dataAt + STALE);
    this.timer = setTimeout(() => {
      const t = Date.now();
      if (t - this.markAt >= MARK_EVERY || (this.fresh && t - this.dataAt >= MARK_QUIET) || (!this.markedWhole && (!this.fresh || this.sizeAt) && this.whole(t))) this.mark();
      this.arm();
    }, Math.max(1, Math.min(...at) - now));
  }

  // --- from the phone ---

  frame(kind, payload) {
    if (this.over) return;
    if (kind === SEEN && payload.length === 4) return this.seen(payload.readUInt32LE(0));
    if (kind === SHOWN && payload.length === 4 && this.refused !== null && payload.readUInt32LE(0) >= this.refused) this.refused = null;
  }
  seen(n) {
    const m = this.marks.get(n), first = n > this.marks.seen, more = this.marks.back(n, this.start);
    if (first && m?.start === this.start) this.pace.heard(m.ahead, Date.now() - m.sent);
    // The engine hears of it, but for what it could send too much of.
    this.owed += more;
    const give = this.owed - (FULL - this.pace.room());
    if (give > 0) { this.W?.credit(give); this.owed -= give; this.given += give; }
    if (more) this.go();
    // A finished turn that's on the glass was looked at, as in the Mac's own window: once for each turn, and only ever up.
    if (!m?.whole || m.start !== this.start || !this.agent || this.looked === m.turn || m.turn === null) return;
    this.looked = m.turn;
    const now = this.all.gate.sessionAt(this.session, this.made);
    if (now && (now.seen === null || now.seen < m.turn)) this.wire.call("terminal.label", { terminal: this.session, labels: { "herdr.seen": String(m.turn) } }, () => null).catch(() => {});
  }

  // --- typing ---

  mayType() {
    const t = this.all.typing();
    return t.ok ? { ok: true, why: null } : { ok: false, why: t.why ?? "engine" };
  }
  async typist() {
    if (this.over) throw no("not_there"); // or it would come after the line gave everything back
    await this.all.fits.hold(this);
    if (this.over) throw no("not_there");
    if (this.T && !this.T.over) return this.T;
    this.opening ??= this.wire.still(this.session).finally(() => { this.opening = null; });
    this.T = await this.opening;
    return this.T;
  }
  // turns: only the wheel was turned. That goes in like a key, but nobody typed (did.js).
  typed(n, turns = false) { this.out(TYPED, u32(n)); if (!turns) this.all.tell(this.phone, "typed", this); }
  refuse(n, why) { this.refused = n; this.out(REFUSED, Buffer.concat([u32(n), Buffer.from([why])])); }
  // `ps` saw an agent in what the engine calls a plain terminal.
  began(agent) { this.changed = true; this.say({ event: "program", app: agent }); }
  barred() { return barred(this); }
  whyNot(mark, is, front, agent) { return whyNot(this, mark, is, front, agent); }
  // Something other than a press was refused: what was pressed before the phone could know that is behind it.
  deafen() { this.deaf = this.marks.last; }
  // How it stands at this moment, for whoever is about to type: the engine's word, what's in front, and what its agent
  // asks (null for a plain terminal). That last, because it may change at any time.
  // prompt: also whether a plain terminal's shell stands at its prompt, when the engine still names another program: it
  // stands there alone twice, and edits a line at the second look, which is the one that counts.
  async stand(prompt = false) {
    if (this.talk) return this.talk.stand(this);
    if (!this.asked) {
      const ask = () => Promise.all([this.wire.get(this.session), this.front.look()]);
      let [is, front] = await ask();
      if (prompt && front?.shell && is.front !== null && is.front !== front.group) {
        const [now, edits] = await Promise.all([ask(), this.front.edits()]);
        [is, front] = now;
        if (front) front.prompt = front.shell && edits;
      }
      return { is, front, now: null };
    }
    const front = await this.front.look(), now = await this.asked.look();
    return { is: now.is, front, now };
  }
  // A whole picture of its own, as bytes: the one that goes to the phone waits for the phone.
  async snapshot(size = this.size) {
    const got = [], signs = new Signs();
    let st, done;
    const all = new Promise((r) => { done = r; }), late = setTimeout(() => done(false), 3000);
    st = await this.wire.watch(this.session, size, { data: (b) => { got.push(b); if (signs.feed(b)) done(true); else st?.credit(b.length); }, over: () => done(false) }, { sizes: false });
    if (!signs.whole) st.credit(got.reduce((n, b) => n + b.length, 0));
    const whole = await all;
    clearTimeout(late);
    st.close();
    if (!whole) throw new Error("no whole picture");
    return Buffer.concat(got);
  }

  // Fit ended, and not because this phone said so.
  fitOver(why) { if (why && !this.over && !this.early) this.say({ event: "fit", on: false, why }); }

  // --- its end ---

  // The session ended, or its program did and a new one took the place. Its last screen still comes, up to a point.
  ended(type) {
    if (type === "missed") return this.all.queues.run(this.key, async () => { const is = await this.wire.get(this.session); if (!is.live || is.pid !== this.pid) this.ended("finished"); }).catch(() => this.leave("finished"));
    if (this.over || this.last) return;
    this.pid = null; // nothing is typed any more
    if (this.allowed() === false) return; // where it is now: its space may close with it, and be forgotten before the next look
    this.last = setTimeout(() => this.leave("finished"), LAST);
  }
  // Whether the engine's word for the agent (is) still means the one that was opened. The other key of its pair does while
  // the same process is in front, and from then on that's the one that's known. Not behind a shell: a script that stays in
  // front may start the agent anew.
  still(is, was) {
    if (is.agent === was) return true;
    if (is.front === null || is.front !== this.ran || SHELLS.has(is.program) || !sameAgent(is.agent, was)) return false;
    this.named = this.told = is.agent;
    return true;
  }
  // Whether another process is in front of the agent than when it was opened. With none named, nobody knows: no.
  anew(front) { return this.agent !== null && this.ran !== null && front !== null && front !== this.ran; }
  changedTo(app) { this.told = app; this.changed = true; this.say({ event: "program", app }); }
  // The list may be behind the engine, so that's asked before the phone hears of another process. No call waits for this.
  async confirm() {
    const ran = this.ran, is = await this.wire.get(this.session);
    // Not twice, not once the line is over, and not of a session that was opened again meanwhile.
    if (!this.over && !this.early && !this.last && !this.changed && this.ran === ran && is.pid === this.pid && this.anew(is.front)) this.changedTo(is.agent);
  }
  // Whether an agent runs in it, and which. Once that's another one than at `open` the phone is told, and nothing is typed
  // until it opens the session again: also not when the old one is back, because the phone may still show the other.
  program() {
    const is = this.all.gate.sessionAt(this.session, this.made);
    // The other key of its pair with no front named, or another process there, refuses at once (acts.js), but one look may
    // be wrong about that: look() says it. With no process to compare, or a shell there, it's said here.
    if (is && !this.still(is, this.told) && !(sameAgent(is.agent, this.told) && this.ran !== null && is.front !== this.ran)) this.changedTo(is.agent);
    return is && is.agent ? is : null;
  }
  // Each second, and when a workspace is switched.
  look(second = true) {
    if (this.over) return;
    if (this.line.over) return this.leave(null);
    if (this.early || this.allowed() !== true || this.last) return;
    this.program();
    if (!second || (this.alone && !this.hears)) return;
    // Also the same agent started anew takes no key (acts.js), and the engine may still name it by the old one's report.
    // Once two looks in a row saw another process (in one it may be there for a moment only), confirm() says it.
    const there = this.all.gate.sessionAt(this.session, this.made);
    this.others = there && this.anew(there.front) ? this.others + 1 : 0;
    if (this.others >= 2 && !this.changed) this.confirm().catch(() => {});
    if (this.asked?.is && this.asked.is.reports !== this.all.reports(this.session)) this.asked.stir();
    if (this.T && !this.T.over) this.all.fits.hold(this).catch(() => {}); // the Mac may have given it another size since
    const t = this.mayType();
    if (t.ok !== this.typing.ok || t.why !== this.typing.why) { this.typing = t; this.say({ event: "typing", ...t }); }
    const c = this.alone ? null : this.all.colors(), text = JSON.stringify(c);
    if (c && this.colored !== text) this.say({ event: "colors", ...c });
    this.colored = text;
    // One the engine doesn't know of: only `ps` sees it end.
    if (this.agent !== null && this.named === null && !this.changed) this.front.look().then((f) => { if (f && !f.agent && !this.over && !this.changed) { this.changed = true; this.say({ event: "program", app: null }); } }, () => {});
  }
  // word: what the phone hears, null when its line is over already. cut: nothing that still waits for it may go. Its size is
  // given back before the connection goes.
  leave(word, cut = false) {
    if (this.over) return this.left;
    if (word && !cut && !this.early && !this.alone) this.go(true); // its last screen
    if (this.over) return this.left; // it was switched off just now
    this.over = true;
    if (this.listed) this.all.tell(this.phone, "left", this);
    clearTimeout(this.timer);
    clearTimeout(this.last);
    this.asked?.stop();
    this.held = [];
    this.waits = [];
    this.early = null;
    this.all.every.delete(this);
    if (this.all.by.get(this.line) === this) this.all.by.delete(this.line);
    this.unhook?.();
    this.hears?.({ event: "over", word });
    if (!word || this.alone) {} else if (cut) this.line.cut(word); else this.line.end(word);
    // A message that's behind its text is finished first, and it's seen how it, an answer or Interrupt ended (tell.js).
    this.left = (async () => { try { await this.enter; await this.all.fits.release(this); await this.proof; } finally { this.wire?.close(); } })().catch(() => {});
    this.all.leaving.add(this.left);
    this.left.finally(() => this.all.leaving.delete(this.left));
    return this.left;
  }
}

// The Mac's theme until the window has said its own: the colors Herdr comes with.
const THEME = { fg: "#abb2bf", bg: "#21252b", cursor: "#abb2bf", ansi: ["#454c59", "#e06c75", "#98c379", "#e5c07b", "#61afef", "#c678dd", "#56b6c2", "#abb2bf", "#767676", "#e06c75", "#98c379", "#e5c07b", "#61afef", "#c678dd", "#56b6c2", "#abb2bf"] };
const isColor = (c) => typeof c === "string" && /^#[0-9a-f]{6}$/i.test(c);
export function colorsOf(text) {
  let j = null;
  try { j = JSON.parse(text); } catch {}
  const good = j && [j.fg, j.bg, j.cursor].every(isColor) && Array.isArray(j.ansi) && j.ansi.length === 16 && j.ansi.every(isColor);
  return good ? { fg: j.fg, bg: j.bg, cursor: j.cursor, ansi: [...j.ansi] } : THEME;
}

// All of them, and the calls that act on one.
export class Lives {
  // gate; socket(): the engine's; refuses(phone id): the word for a phone that may not come in any more, or null; typing():
  // { ok, why }; colorsFile; fits: fit.js; trial: trial.js.
  // chat: chatlive.js, which conversation a session holds and what it asks as a chat shows it; null without chats.
  // pictures: picput.js, put there by the worker.
  // reports(session), questions(session): engine.js. did({ phone, name, kind, session, made, is, from }): something a phone did, never with a text.
  constructor({ gate, socket, refuses, typing, colorsFile, fits, trial = null, reports = () => "", questions = () => 0, chat = null, did = () => {}, now = Date.now, log = () => {} }) {
    Object.assign(this, { gate, socket, refuses, typing, colorsFile, fits, trial, reports, questions, chat, did, now, log, pressed: new Pressed(), turned: new Pressed(), shares: new Shares(), askings: new Askings(), by: new Map(), every: new Set(), paces: new Map(), leaving: new Set(), queues: new Queues(), places: new WeakMap(), loose: new WeakSet(), numbers: new Numbers(now), firsts: new Map(), pictures: null });
    gate.add("open", "session", (phone, a, line) => this.open(phone, a, line), (line, ok, word) => { const v = this.by.get(line); if (ok) { v?.begin(); if (v && !v.listed) { v.listed = true; this.tell(v.phone, "open", v); } } else if (v?.early && word !== "busy") v.leave(null); })
      .add("outcome", "none", (phone, a) => { if (!Numbers.good(a.n)) throw no("failed", "not a number of ours"); return this.numbers.ask(phone.id, a.n); });
    gate.add("fit", "session", (phone, a, line) => this.fit(phone, a, line));
    this.act("paste", (v, a) => paste(v, { mark: a.mark, text: a.text, lines: a.lines === true }), { open: true, check: (a) => {
      if (typeof a.text !== "string" || !Number.isInteger(a.mark)) throw no("failed", "not a paste");
      if (Buffer.byteLength(a.text) > LONGEST_PASTE) throw no("too_long");
    } });
    gate.add("asks", "session", (phone, a, line) => this.asks(phone, a, line), null, true).add("pin", "session", (phone, a, line) => this.pin(phone, a, line));
    const marked = (a) => { if (!Number.isInteger(a.mark)) throw no("failed", "no mark"); }, words = (t) => { if (typeof t !== "string") throw no("failed", "no words"); if (Buffer.byteLength(t) > LONGEST_PASTE) throw no("too_long"); };
    this.act("answer", answer, { talks: true, check: (a) => {
      marked(a);
      if (typeof a.q !== "string" || !a.q) throw no("failed", "no question");
      if (a.own !== undefined) words(a.own);
      if (a.submit !== true && a.own === undefined && !Number.isInteger(a.option)) throw no("failed", "no answer");
    } });
    const brought = (p) => { if (p != null && !(Array.isArray(p) && p.length <= 4 && new Set(p).size === p.length && p.every((x) => typeof x === "string" && /^[0-9a-f]{16}$/.test(x)))) throw no("failed", "not a list of pictures"); };
    this.act("message", async (v, a, how) => {
      let ws = null;
      const said = await message(v, a, { ...how, get: (pic) => this.pictures?.get(v.phone.id, ws = gate.sessionAt(a.session, a.made)?.ws, pic) ?? null });
      if (a.pics?.length && said.is !== "not-in") this.pictures?.sent(v.phone.id, ws, a.pics);
      return said;
    }, { talks: true, check: (a) => { marked(a); words(a.text); brought(a.pics); if (![undefined, null, "both", "aside"].includes(a.onto)) throw no("failed", "onto what"); } });
    this.act("interrupt", interrupt, { talks: true, check: marked });
    gate.turn = (call, a, line, fn) => this.turn(call, a, line, fn);
    gate.onOff(() => { for (const v of [...this.every]) v.look(false); });
  }

  // --- the order ---

  // A call's place among everything that acts on the session it names, taken when its frame arrives, as a press takes its
  // own, and whatever is open on its line. So what comes on a line is done in the order it was pressed in, however long the
  // gate looks. It's over with the call, or as soon as that says that it types nothing more (done, below).
  turn(call, a, line, fn) {
    const asked = keyOf(a), v = this.by.get(line);
    if (call !== "open" || !v || v.key === asked) return this.place(asked, a, fn);
    // Another session is asked for: what was pressed on this one before that still goes in, and then it's let go, also
    // when the other one isn't there.
    this.by.delete(line);
    const gone = this.queues.run(v.key, () => { v.leave(null); });
    return this.place(asked, a, async () => { await gone; return fn(); });
  }
  place(key, a, fn) {
    return new Promise((ok, fail) => {
      this.queues.run(key, () => new Promise((free) => { this.places.set(a, free); fn().then(ok, fail).finally(free); }));
    });
  }
  // Something with a number that goes into a session, as a call: fn(live, args, { why, done }) says what became of it
  // ({ is }). It's done once, whatever line it comes on, and whether the session is open there or not; open: only if it is.
  // check(args) throws at what isn't one. When it isn't in, what was pressed on this session behind it, before the phone
  // could know, is refused, unless the queue was let go before: that went in rightly.
  //   why(mark, is, front): acts.js whyNot(). agent(live, mark, is): this call's own check for an agent's session.
  //   done(): nothing more will be typed, so the next in the queue may go, though what became of it isn't known yet. That's
  //   so at once for a number that was here before and whose end is still awaited.
  // talks: it may come out of a chat, and then says which conversation (conv, null for none yet). It goes into the one that
  // stands for that chat on its line, whose marks these are, and nowhere else (acts.js Talk).
  act(name, fn, { check = () => {}, open = false, agent = null, talks = false } = {}) {
    this.gate.add(name, "session", async (phone, a, line) => {
      if (!Numbers.good(a.n)) throw no("failed", "not a number of ours");
      check(a);
      const talk = talks && a.conv !== undefined ? new Talk(this, line, name, a) : null, at = this.now();
      if (talk && a.conv !== null && (typeof a.conv !== "string" || !a.conv || a.conv.length > 200)) throw no("failed", "not a conversation");
      const done = () => { this.loose.add(a); this.places.get(a)?.(); };
      if (this.numbers.awaited(phone.id, a.n)) done();
      let first = false;
      const said = await this.numbers.take(phone.id, a.n, () => { first = true; const how = (v, over = done) => fn(v, a, { why: (mark, is, front) => whyNot(v, mark, is, front, agent), done: over }); return talk ? this.talked(phone, a, line, talk, done, how) : this.with(phone, a, line, open, (v) => how(v)); });
      if (first) this.tell(phone, name, a, said.is, a.from);
      if (first && talk && name === "message" && said.is === "in") try { this.chat.went({ id: phone.id, name: phone.name }, talk.session, { n: a.n, text: a.text, at, pics: a.pics ?? [] }); } catch (e) { this.log("a message that went in:", e?.name ?? "?"); }
      if (talk) return said;
      if (said.is !== "in" && !this.loose.has(a)) this.shown(line, a)?.deafen();
      return said;
    }, (line, ok, _word, a) => { if (talks && a.conv !== undefined) return line.stood?.get(keyOf(a))?.hears({ event: "acted" }); const v = this.shown(line, a); if (!v || v.over || v.early) return; if (!ok && !this.loose.has(a)) v.deafen(); v.mark(); }, true);
  }
  // Such an act has that session to itself until it types nothing more: only so long does what it asks count there.
  async talked(phone, a, line, talk, done, how) {
    const v = line.stood?.get(keyOf(a));
    if (!this.chat || !v || v.over || line.over || this.refuses(phone.id)) return notIn("late");
    const free = () => { if (v.talk === talk) v.talk = null; };
    talk.live = v;
    v.talk = talk;
    try { return await how(v, () => { free(); done(); }); } finally { free(); }
  }
  // One that stands for a session a line follows as a chat: nobody draws it, and it's looked at by whoever had it made. It
  // ends with the line, a switch, its session and unstand(). reads: its own reader (asked.js). hears(event): the engine's
  // word (status), an act that ended (acted), another program, typing, and its end (over); nothing of it goes to the phone.
  // A second one for the same session takes the first one's place.
  async stand(line, phone, { session, made }, { reads = null, hears = () => {} } = {}) {
    if (line.over || this.refuses(phone.id)) throw no("not_there");
    const v = new Live(this, phone, line, session, made, true), end = () => v.leave(null);
    Object.assign(v, { reads, hears: (e) => { try { hears(e); } catch (x) { this.log("a chat's session:", x?.name ?? "?"); } } });
    v.unhook = () => { line.ends = line.ends.filter((x) => x !== end); if (line.stood?.get(v.key) === v) line.stood.delete(v.key); };
    line.onEnd(end);
    try { await v.begins(); if (v.over || !v.asked) throw no("not_there"); } catch (e) { end(); throw e; }
    const all = (line.stood ??= new Map()), was = all.get(v.key);
    all.set(v.key, v);
    if (was) this.unstand(was);
    return { live: v }; // not bare: a Live has a then() of its own, which an await would call
  }
  // What was sent before that still goes in.
  unstand(v) { return this.queues.run(v.key, () => { v.leave(null); }); }
  tell(phone, kind, { session, made }, is = "in", from) { try { this.did({ phone: phone.id, name: phone.name, kind, session, made, is, from }); } catch (e) { this.log("what a phone did:", e?.name ?? "?"); } }
  // A key went in while something was asked: what was seen before it is old for everyone who has the session open.
  // turns: of the wheel, which are counted apart, because an answer that names its row needn't wait for them.
  went(key, text, turns = false) { (turns ? this.turned : this.pressed).add(key, text); for (const v of this.every) if (v.key === key) v.asked?.stir(); }
  // What a session's agent asks, once it stands there twice, a mark of it, and which asking it is: { mark, s, q }. It types nothing, so it holds
  // up nobody. Of sessions that aren't open here, for so many at a time: each has a connection and is looked at (watch).
  async asks(phone, a, line) {
    this.places.get(a)?.();
    if (this.shown(line, a)) return this.askedOf(phone, a, line);
    const key = keyOf(a), on = (line.asking ??= new Map()), others = new Set([...on.keys(), ...(line.watched?.keys() ?? [])]);
    if (!others.has(key) && others.size >= WATCHED) throw no("busy");
    on.set(key, (on.get(key) ?? 0) + 1);
    try { return await this.askedOf(phone, a, line); } finally { if (on.get(key) > 1) on.set(key, on.get(key) - 1); else on.delete(key); }
  }
  async askedOf(phone, a, line) {
    const r = await this.with(phone, a, line, false, async (v) => {
      if (!v.asked) return { mark: v.mark(), s: null, q: null };
      const now = await v.asked.settle();
      if (!now) throw no("failed", "the screen didn't hold still");
      const mark = await new Promise((ok) => { if (v.alone) v.asked.is = now; else v.asked.stands(now); v.then(() => ok(v.over ? 0 : v.mark())); setTimeout(ok, 5000, 0); });
      if (!mark) throw no("failed", "the picture didn't get so far");
      return { mark, s: now.q && this.askings.of(v.session, now.is, now.came), q: now.q };
    }, true);
    if (r.is) throw no("failed", "it can't be asked now");
    return r;
  }
  async pin(phone, a, line) {
    if (typeof a.on !== "boolean") throw no("failed", "on or off");
    const r = await this.with(phone, a, line, false, (v) => v.wire.call("terminal.label", { terminal: v.session, labels: { "herdr.pinned": a.on ? "1" : "" } }, () => true));
    if (r !== true) throw no("failed", "it can't be pinned now");
    this.tell(phone, a.on ? "pin" : "unpin", a);
    return true;
  }
  // The session a call names, if it's the one that's open on its line.
  shown(line, a) { const v = this.by.get(line); return v?.key === keyOf(a) ? v : null; }
  // watch: what gave a mark looks on afterwards (below).
  async with(phone, a, line, open, fn, watch = false) {
    if (line.over || this.refuses(phone.id)) return notIn("late");
    const v = this.shown(line, a);
    if (v && !v.over) return fn(v);
    if (open) return notIn("late");
    const alone = new Live(this, phone, line, a.session, a.made, true), end = () => alone.leave(null);
    const over = () => { line.ends = line.ends.filter((x) => x !== end); end(); };
    let stays = false;
    line.onEnd(end);
    try {
      try { await alone.begins(); } catch { return notIn("late"); } // nothing was typed yet
      const r = await fn(alone);
      if (watch && alone.asked && !alone.over) { stays = true; this.watch(alone, line, over); }
      return r;
    } finally { if (!stays) over(); }
  }
  // A session that isn't open is read by nobody between two calls. Its question could be answered on the Mac meanwhile and
  // another one come with the same words. So as long as the mark of a call counts, it's looked at, by the last call only.
  watch(v, line, over) {
    const all = (line.watched ??= new Map()), from = this.now(), before = all.get(v.key);
    all.set(v.key, over);
    before?.();
    (async () => {
      while (all.get(v.key) === over && !v.over && !line.over && v.allowed() !== false && this.now() - from <= AGE) { await new Promise((r) => setTimeout(r, WATCH)); await v.asked.look(); }
    })().catch(() => {}).finally(() => { if (all.get(v.key) === over) all.delete(v.key); over(); });
  }
  // A frame that's no call. A press always has an answer, or the line ends.
  frame(line, { kind, payload }) {
    const v = this.by.get(line);
    if (kind !== PRESS) return v?.frame(kind, payload);
    if (payload.length < 9 || payload.length > 8 + 4096) return line.close(); // not a press at all
    const n = payload.readUInt32LE(0), mark = payload.readUInt32LE(4), bytes = Buffer.from(payload.subarray(8));
    const nothing = () => { line.send(REFUSED, Buffer.concat([u32(n), Buffer.from([WHY.unwhole])])); }; // nothing is open here
    if (!v) return nothing();
    // While it waits it counts as waiting (line.js).
    return this.queues.run(v.key, () => (v.over ? nothing() : press(v, n, mark, bytes)))
      .catch((e) => { if (!e?.kind) this.log("a press failed:", e?.name ?? "?"); v.leave(e?.kind === "not_found" || e?.kind === "finished" ? "finished" : "not-running"); }); // whether it went in can't be told
  }

  async open(phone, a, line) {
    const how = { cols: cells(a.cols, 1000) ?? 80, rows: cells(a.rows, 1000) ?? 24, history: a.history === true };
    let v = this.by.get(line);
    if (v && (v.session !== a.session || v.made !== a.made)) { v.leave(null); v = null; }
    if (!v) {
      v = new Live(this, phone, line, a.session, a.made);
      this.by.set(line, v);
      line.onEnd(() => v.leave(null));
    }
    try { return await v.open(how); }
    catch (e) {
      if (v.over) throw no("not_there"); // the line ended meanwhile, and whatever ended it said so
      if (e?.kind === "gone" || e?.kind === "late") { v.leave("not-running"); throw no("failed", "the engine is gone"); }
      v.leave(null);
      throw e?.kind === "finished" || e?.kind === "not_found" ? no("not_there") : e;
    }
  }
  async fit(phone, a, line) {
    const v = this.by.get(line), cols = cells(a.cols, 1000), rows = cells(a.rows, 1000);
    if (!v || v.over || v.session !== a.session || v.made !== a.made) return { on: false, why: "gone" };
    if (a.on !== true) return this.fits.off(v);
    if (!cols || !rows) throw no("failed", "not a size");
    // Pi's own two question tools lose words when they get narrower. By hand it may still be done.
    if (a.auto === true && v.asked && !this.fits.has(v)) { const now = await v.asked.look().catch(() => null); if (!now || cuts(v.agent, now.q)) return { on: false, why: now ? "question" : "gone" }; }
    return this.fits.on(v, { cols, rows, auto: a.auto === true });
  }

  colors() {
    let at = null;
    try { const st = fs.statSync(this.colorsFile); at = `${st.mtimeMs} ${st.size}`; } catch {}
    if (!this.colored || this.colored.at !== at) { let text = null; try { text = fs.readFileSync(this.colorsFile, "utf8"); } catch {} this.colored = { at, is: colorsOf(text) }; }
    return this.colored.is;
  }
  look() { this.fits.look(); if (this.every.size) this.trial?.look(); for (const v of [...this.every]) v.look(); }
  // Everything given back, before the program ends.
  async stop() { for (const v of [...this.every]) v.leave(null); await Promise.allSettled([...this.leaving]); this.fits.stop(); }
}
