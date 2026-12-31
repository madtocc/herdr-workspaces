// The one way out to a phone. Every call is registered here and says what it reads: nothing of a workspace, all that are
// on, one that is, a session in one that is, or what a kind told of with kind() finds. The gate decides what's on, hands
// the call only that, and looks once more just before the answer leaves. A workspace that's off can't be told from one that doesn't exist: the same word, found in the same way.
//
// A nudge is the other thing a phone hears: that something changed, never what. Its words are in NUDGES, some with a
// workspace that's on or a conversation it may have. watch() brings those in ALWAYS, and those of `also`. A call added with
// `follows` brings its own word for the one thing it asked for: from follow: true until follow: false, or its next one.
// "home": hello would say another home network.

import { LONGEST, message, packed } from "./line.js";
import { no } from "./homes.js";
import { inLook, oneLook } from "./onelook.js";

const KINDS = ["none", "all", "one", "session"]; // and those of kind()
// What an error may say. A sentence could hold a name, so its reason only goes to worker.log.
const WORDS = new Set(["not_there", "too_long", "unreadable", "failed", "removed", "busy", "changed", "not_asked"]);
// What each names: nothing, a workspace, or a conversation.
const NUDGES = { workspaces: null, needs: null, home: null, sessions: "ws", specs: "ws", history: null, chat: "conv", listen: "ws", files: "ws", changes: "ws", settings: "ws", alerts: null, board: "ws", boards: null, notes: "ws", code: "ws", autos: null, always: null, plans: null, buttons: "ws" };
const ALWAYS = ["workspaces", "needs", "home", "sessions", "specs"]; // with every watch
const APART = 500;        // ms between two nudges that say the same
const AGAIN = 100;        // ms until it's asked again whether a phone may hear of a conversation
const FULL = 256 * 1024;  // with more than this waiting for a phone it gets no nudge until that's through
const WAIT = 8;           // calls of one name that may wait on one line

export class Gate {
  // options(): { off: Set or null, was, loose } as the files say now (book.js). homes: homes.js. log(…): worker.log
  constructor({ options, homes, log = () => {} }) {
    Object.assign(this, { options, homes, log, by: new Map(), kinds: new Map(), watching: new Set(), changed: [], was: null, told: new Set() });
    this.sessionAt = () => null; // sessions.js and papers.js set these two
    this.paper = () => null;
    this.settle = async () => {}; // until what's on, and the engine's sessions, are known (reads.js)
    this.running = () => true;    // whether the engine is
    this.turn = (_call, _args, _line, fn) => fn(); // a call's place among all that acts on its session, by its args (live.js)
  }

  // --- what's on ---

  // Every workspace, which of them are on, and whether what belongs to none may be seen (loose), all read now. A list of
  // what's off that can't be read, or folders that can't be listed: none is on, and `sure` is false.
  // Within one, which workspace folders there are is asked once: for the switches and for the list the same.
  look() { return inLook(this, () => oneLook(true, () => this.lookNow())); }
  lookNow() {
    try {
      const { off, was, loose } = this.options(), all = this.homes.view(off, was);
      for (const id of all.lost) if (!this.told.has(id)) {
        this.told.add(id);
        this.log(`${id} is off for phones and its workspace.jsonc can't be read or is gone, so what was in its folders stays off them. To forget it, take it out of "off" in ~/.herdr/phone/options.json`);
      }
      return { all, on: off ? all.filter((d) => !all.isOff(d.id) && !d.gone) : [], isOff: all.isOff, loose: Boolean(off) && loose === true, sure: Boolean(off) && !all.unsure };
    } catch (e) {
      const why = String(e?.message ?? e);
      if (why !== this.why) this.log("the workspaces can't be read:", why);
      this.why = why;
      return { all: [], on: [], isOff: () => true, loose: false, sure: false };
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

  // One more kind, for what isn't a workspace or a session. find(args, now, line): what the call gets as `on`, or null
  // (also as a promise): not_there, and the call's own function never runs. may(args, now, found): true, false, or
  // undefined while it can't be told, then it's asked again. It's asked with a new look() right before the answer leaves,
  // and before a nudge about a conversation, with found null.
  kind(name, { find, may, gone = () => false } = {}) {
    if (KINDS.includes(name) || this.kinds.has(name)) throw new Error(`${name}: there already`);
    if (typeof find !== "function" || typeof may !== "function") throw new Error(`${name}: say how it's found and who may have it`);
    this.kinds.set(name, { find, may, gone });
    return this;
  }
  allowed(k, args, found) {
    try { const v = k.may(args, this.look(), found); return v === undefined ? undefined : v === true; }
    catch (e) { this.log("asking who may have it:", String(e?.stack ?? e).slice(0, 2000)); return false; }
  }

  // fn(phone, args, line, on, now, since): on is [] for "none", every workspace that's on for "all", and [the one] for
  // "one"; since: when its turn came, after the calls of its name that were ahead of it. For "session" on is what session()
  // says of args.session and args.made. after(line, ok, word, args, id): once the answer has left,
  // or didn't; word: "busy" when it never had its turn; id: the call's number, for what is sent after the answer. each: those to different sessions don't wait for each other.
  // follows: { what, key(args, found) }: the nudge its line hears after follow: true, and of which workspace or conversation.
  // writes: it changes something, so it's never run a second time for one call, whatever is switched off meanwhile.
  add(name, kind, fn, after = null, each = false, follows = null, writes = false) {
    if (!(KINDS.includes(kind) || this.kinds.has(kind)) || typeof fn !== "function") throw new Error(`${name}: say what it reads (none, all, one, session or a kind that was told of)`);
    if (follows && (!Object.hasOwn(NUDGES, follows.what) || (NUDGES[follows.what] !== null && typeof follows.key !== "function"))) throw new Error(`${name}: say which nudge it follows, and of what`);
    if (this.by.has(name)) throw new Error(`${name}: there already`);
    this.by.set(name, { kind, fn, after, each, follows, writes });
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
      if (c.kind === "session") await this.turn(call, args, line, async () => c.after?.(line, false, "busy", args, id));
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
      if (args.follow === false) this.unfollow(line, call);
      const b = await this.answer(phone, c, call, id, args, line, since, how);
      if (args.follow === true && !how.ok) this.unfollow(line, call);
      const sent = Boolean(b) && !line.over;
      if (sent) line.put(args.z === 1 ? packed(b) : b);
      c.after?.(line, sent && how.ok === true, null, args, id);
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
      const now = this.look(), k = this.kinds.get(c.kind);
      let ok = null, word = null, on = k ? null : [];
      try {
        if (c.kind === "one") on = [this.ws(args.ws, now)];
        else if (c.kind === "all") on = now.on;
        else if (c.kind === "session") on = this.session(args.session, args.made);
        else if (k && ((on = (await k.find(args, now, line)) ?? null) === null)) return said("not_there");
        if (c.follows && args.follow === true) this.follow(line, call, c.follows, args, on);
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
      } else if (k) {
        // As for a session: what it did isn't done again, and nobody hears more than that it isn't there.
        let may = this.allowed(k, args, on);
        for (let n = 0; n < 5 && may === undefined; n++) { await this.settle(); may = this.allowed(k, args, on); }
        if (may !== true) return said("not_there");
      } else if (c.kind !== "none") {
        // What was on when it began and isn't any more may be in it, by name.
        const then = this.look();
        if (c.kind === "one" && !then.on.some((d) => d.id === args.ws)) return said("not_there");
        if (!c.writes && (now.on.some((d) => !then.on.some((x) => x.id === d.id)) || (now.loose && !then.loose))) continue;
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

  // also: words beside those in ALWAYS, for all they name. It replaces what the last one said. A conversation is only followed.
  watch(line, also) {
    this.hear(line);
    line.words = new Set([...ALWAYS, ...(Array.isArray(also) ? also : []).filter((w) => typeof w === "string" && Object.hasOwn(NUDGES, w) && NUDGES[w] !== "conv")]);
  }
  // From before the call's function runs, so nothing is missed while it reads. One for each call's name: its next one replaces it.
  // A call that says nothing of follow (an older page, say) leaves it as it is.
  follow(line, call, { what, key }, args, found) {
    const one = NUDGES[what] === null ? null : key(args, found);
    if (NUDGES[what] !== null && typeof one !== "string") return this.unfollow(line, call);
    this.hear(line);
    line.follows.set(call, { what, key: one });
  }
  unfollow(line, call) { line.follows?.delete(call); }
  drop(line, what, key) { for (const [call, f] of line.follows) if (f.what === what && f.key === key) line.follows.delete(call); }
  hears(line, what, key) { return line.words.has(what) || [...line.follows.values()].some((f) => f.what === what && f.key === key); }
  hear(line) {
    if (this.watching.has(line)) return;
    Object.assign(line, { words: new Set(), follows: new Map(), due: new Map(), nudged: new Map() });
    this.watching.add(line);
    line.onEnd(() => { this.watching.delete(line); clearTimeout(line.nudgeLater); });
  }
  // key: the workspace or the conversation, for a word that names one, or "<id> <made>" of a session that holds none yet. one:
  // only that line hears it.
  nudge(what, key = null, one = null) {
    if (!Object.hasOwn(NUDGES, what) || (NUDGES[what] === null) !== (key === null)) throw new Error(`no such nudge: ${what}`);
    for (const line of one ? [one] : this.watching) if (this.watching.has(line) && this.hears(line, what, key)) { line.due.set(`${what} ${key ?? ""}`, { what, key }); this.send(line); }
  }
  send(line) {
    if (line.over || !line.due.size) return;
    const now = Date.now(), on = this.look().on;
    let wait = Infinity;
    for (const [one, { what, key }] of [...line.due]) {
      const left = (line.nudged.get(one) ?? 0) + APART - now, of = NUDGES[what];
      if (!this.hears(line, what, key) || (of === "ws" && !on.some((d) => d.id === key))) { line.due.delete(one); continue; }
      if (left > 0 && left <= APART) { wait = Math.min(wait, left); continue; }
      if (line.waiting > FULL) { wait = Math.min(wait, APART); continue; }
      const at = of === "conv" ? key.indexOf(" ") : -1, held = at < 0 ? null : { session: key.slice(0, at), made: Number(key.slice(at + 1)) };
      if (of === "conv") {
        const k = this.kinds.get(held ? "chat" : "conv"), may = k ? this.allowed(k, held ?? { conv: key }, null) : false;
        if (may === undefined) { wait = Math.min(wait, AGAIN); continue; }
        // One it may not have any more isn't followed any longer, and its phone hears it only when it was removed (gone()). A session
        // that holds none it may have still is.
        if (!may && !held && this.kinds.get(what)?.gone(key, line)) line.say({ event: "changed", what, conv: key });
        if (!may) { line.due.delete(one); if (!held || !this.may(held.session, held.made)) this.drop(line, what, key); continue; }
      }
      line.due.delete(one);
      line.nudged.set(one, now);
      line.say({ event: "changed", what, ...(held ? { conv: null, session: held.session } : of && { [of]: key }) });
    }
    clearTimeout(line.nudgeLater);
    if (line.due.size) line.nudgeLater = setTimeout(() => this.send(line), wait + 5);
  }

  // Called at each look of the worker: whoever holds something open for a workspace hears when one is switched off or on
  // (fn(on ids)), or what belongs to none, and so do the phones, without a name.
  onOff(fn) { this.changed.push(fn); }
  check() {
    const now = this.look(), on = now.on.map((d) => d.id), text = JSON.stringify([on, now.loose]);
    if (text === this.was) return;
    const first = this.was === null;
    this.was = text;
    if (first) return;
    for (const fn of this.changed) { try { fn(on); } catch (e) { this.log("switching a workspace:", String(e?.stack ?? e)); } }
    for (const what of ["workspaces", "needs", "history"]) this.nudge(what);
  }
}
