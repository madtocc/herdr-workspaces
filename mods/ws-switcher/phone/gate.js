// The one way out to a phone. Every call is registered here and says what it reads: nothing of a workspace, all that are
// on, one that is, or a session in one that is. The gate decides what's on, hands the call only that, and looks once more just before the answer
// leaves. A workspace that's off can't be told from one that doesn't exist: the same word, found in the same way.
//
// A nudge is the other thing a phone hears: that something changed, never what. Its words are "workspaces", "needs",
// "sessions" and "specs", the last two with a workspace that's on, and "home": hello would say another home network.

import { LONGEST, message } from "./line.js";
import { no } from "./homes.js";

const KINDS = ["none", "all", "one", "session"];
// What an error may say. A sentence could hold a name, so its reason only goes to worker.log.
const WORDS = new Set(["not_there", "too_long", "unreadable", "failed", "removed", "busy"]);
const NUDGES = { workspaces: false, needs: false, home: false, sessions: true, specs: true }; // whether it names a workspace
const APART = 500;        // ms between two nudges that say the same
const FULL = 256 * 1024;  // with more than this waiting for a phone it gets no nudge until that's through
const WAIT = 8;           // calls of one name that may wait on one line

export class Gate {
  // options(): { off: Set or null, was } as the files say now (book.js). homes: homes.js. log(…): worker.log
  constructor({ options, homes, log = () => {} }) {
    Object.assign(this, { options, homes, log, by: new Map(), watching: new Set(), changed: [], was: null, told: new Set() });
    this.sessionAt = () => null; // sessions.js and papers.js set these two
    this.paper = () => null;
    this.settle = async () => {}; // until what's on, and the engine's sessions, are known (reads.js)
    this.running = () => true;    // whether the engine is
    this.turn = (_call, _args, _line, fn) => fn(); // a call's place among all that acts on its session, by its args (live.js)
  }

  // --- what's on ---

  // Every workspace, and which of them are on, both read now. A list of what's off that can't be read, or folders that
  // can't be listed: none is on.
  look() {
    try {
      const { off, was } = this.options(), all = this.homes.view(off, was);
      for (const id of all.lost) if (!this.told.has(id)) {
        this.told.add(id);
        this.log(`${id} is off for phones and its workspace.jsonc can't be read or is gone, so what was in its folders stays off them. To forget it, take it out of "off" in ~/.herdr/phone/options.json`);
      }
      return { all, on: off ? all.filter((d) => !all.isOff(d.id) && !d.gone) : [], isOff: all.isOff };
    } catch (e) {
      const why = String(e?.message ?? e);
      if (why !== this.why) this.log("the workspaces can't be read:", why);
      this.why = why;
      return { all: [], on: [], isOff: () => true };
    }
  }
  // One that's on, by its id, compared as text and never used as a path. Anything else: not_there.
  ws(id, now = this.look()) {
    const d = now.on.find((x) => x.id === id);
    if (!d) throw no("not_there");
    return d;
  }
  // Where a session is at this moment, for what acts on one: { ws, … }, or not_there. made: when it was created, because
  // an address may come back.
  session(id, made) {
    const s = this.sessionAt(id, made);
    if (!s) throw no("not_there");
    return s;
  }
  // Whether a phone may have the next byte of a session: true, false, or undefined while a change to a workspace's folders
  // is being read. Then nothing may go, and it's asked again.
  may(id, made) {
    const s = this.sessionAt(id, made);
    return s === undefined ? undefined : Boolean(s);
  }
  // A spec or decision another one names: { id, title, status } while it's in a workspace that's on, else null.
  elsewhere(id) { return this.paper(id); }

  // --- calls ---

  // fn(phone, args, line, on, now, since): on is [] for "none", every workspace that's on for "all", and [the one] for
  // "one"; since: when its turn came, after the calls of its name that were ahead of it. For "session" on is what session()
  // says of args.session and args.made. after(line, ok, word, args): once the answer has left,
  // or didn't; word: "busy" when it never had its turn. each: those to different sessions don't wait for each other.
  add(name, kind, fn, after = null, each = false) {
    if (!KINDS.includes(kind) || typeof fn !== "function") throw new Error(`${name}: say what it reads (none, all, one or session)`);
    if (this.by.has(name)) throw new Error(`${name}: there already`);
    this.by.set(name, { kind, fn, after, each });
    return this;
  }
  names() { return [...this.by.keys()]; }

  // One call at a time of each name on a line (and to each session, where the call says so). The next ones wait, and one
  // too many is told so. What acts on a session takes its place there at once, before anything is looked at, so it stays in
  // the order in which it was sent.
  async run(phone, { call, id, ...args }, line) {
    const c = this.by.get(call);
    if (!c) return line.say({ re: id, error: "unknown_call" });
    const q = (line.asked ??= new Map()), key = c.each ? `${call} ${String(args.session).slice(0, 64)} ${Number(args.made)}` : call, mine = q.get(key) ?? { n: 0, last: null };
    if (mine.n > WAIT) {
      line.say({ re: id, error: "busy" });
      if (c.kind === "session") await this.turn(call, args, line, async () => c.after?.(line, false, "busy", args));
      return;
    }
    q.set(key, mine);
    mine.n++;
    const before = mine.last;
    let done;
    mine.last = new Promise((r) => { done = r; });
    const work = async () => {
      if (before) await before;
      const since = Date.now(), how = {};
      if (line.over) return;
      const b = await this.answer(phone, c, call, id, args, line, since, how);
      const sent = Boolean(b) && !line.over;
      if (sent) line.put(b);
      c.after?.(line, sent && how.ok === true, null, args);
    };
    try { await (c.kind === "session" ? this.turn(call, args, line, work) : work()); } finally { if (!--mine.n) q.delete(key); done(); }
  }

  // The answer as bytes, made from what's on when it leaves.
  async answer(phone, c, call, id, args, line, since, how = {}) {
    const said = (error) => message({ re: id, error });
    for (let i = 0; i < 3; i++) {
      if (c.kind === "session") {
        await this.settle();
        if (!this.running()) { line.cut("not-running"); return null; } // what waits of a session may be switched off by now
      }
      const now = this.look();
      let ok = null, word = null, on = [];
      try {
        if (c.kind === "one") on = [this.ws(args.ws, now)];
        else if (c.kind === "all") on = now.on;
        else if (c.kind === "session") on = this.session(args.session, args.made);
        ok = (await c.fn(phone, args, line, on, now, since)) ?? null;
      } catch (e) {
        word = WORDS.has(e?.word) ? e.word : "failed";
        if (!e?.word || word === "failed") this.log(`${call} failed:`, String(e?.stack ?? e).slice(0, 2000));
      }
      if (c.kind === "session") {
        // It may have been switched off, moved or ended meanwhile. What was done is done, and isn't done again.
        for (let n = 0; n < 5 && this.may(args.session, args.made) === undefined; n++) await this.settle();
        if (!this.running()) { line.cut("not-running"); return null; } // then the list is empty, and that isn't "not there"
        if (!this.may(args.session, args.made)) return said("not_there");
      } else if (c.kind !== "none") {
        // What was on when it began and isn't any more may be in it, by name.
        const then = this.look();
        if (c.kind === "one" && !then.on.some((d) => d.id === args.ws)) return said("not_there");
        if (now.on.some((d) => !then.on.some((x) => x.id === d.id))) continue;
      }
      if (word) return said(word);
      const b = message({ re: id, ok });
      if (b.length - 5 > LONGEST) return said("too_long");
      how.ok = true;
      return b;
    }
    return said("failed");
  }

  // --- nudges ---

  watch(line) {
    if (this.watching.has(line)) return;
    line.due = new Map();
    line.nudged = new Map();
    this.watching.add(line);
    line.onEnd(() => { this.watching.delete(line); clearTimeout(line.nudgeLater); });
  }
  nudge(what, ws = null) {
    if (!(what in NUDGES) || NUDGES[what] !== (ws !== null)) throw new Error(`no such nudge: ${what}`);
    for (const line of this.watching) { line.due.set(`${what} ${ws ?? ""}`, { what, ws }); this.send(line); }
  }
  send(line) {
    if (line.over || !line.due.size) return;
    const now = Date.now(), on = this.look().on;
    let wait = Infinity;
    for (const [key, { what, ws }] of [...line.due]) {
      const left = (line.nudged.get(key) ?? 0) + APART - now;
      if (ws !== null && !on.some((d) => d.id === ws)) { line.due.delete(key); continue; }
      if (left > 0 && left <= APART) { wait = Math.min(wait, left); continue; }
      if (line.waiting > FULL) { wait = Math.min(wait, APART); continue; }
      line.due.delete(key);
      line.nudged.set(key, now);
      line.say({ event: "changed", what, ...(ws === null ? {} : { ws }) });
    }
    clearTimeout(line.nudgeLater);
    if (line.due.size) line.nudgeLater = setTimeout(() => this.send(line), wait + 5);
  }

  // Called at each look of the worker: whoever holds something open for a workspace hears when one is switched off or on
  // (fn(on ids)), and so do the phones, without a name.
  onOff(fn) { this.changed.push(fn); }
  check() {
    const on = this.look().on.map((d) => d.id), text = JSON.stringify(on);
    if (text === this.was) return;
    const first = this.was === null;
    this.was = text;
    if (first) return;
    for (const fn of this.changed) { try { fn(on); } catch (e) { this.log("switching a workspace:", String(e?.stack ?? e)); } }
    this.nudge("workspaces");
    this.nudge("needs");
  }
}
