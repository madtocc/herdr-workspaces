// Alerts on a phone, put together: something begins to wait -> what's new of it, and for which phone (alertfacts.js) -> its
// words, read from the screen -> sealed (alertseal.js) -> handed to Google (alertsend.js). And the three calls a phone makes
// for them: `alerts`, `alerts_here`, `alerts_off`.
//
// What's sent is made in the moment it leaves: which workspaces are on, whose a session is and whether the phone is still on the
// list are looked at right before sealing, with nothing to wait for in between. So a try that failed is never sent again; the
// next one says what stands then.
//
// The words of a question live in this memory alone, until they're sealed: not in alerts.json, not in state.json, not in a log.

import fs from "node:fs";
import { AlertBook } from "./alertbook.js";
import { mark, tidy, plan, sent, counted, rungAll, nextC, whose, isLasting, gets, joined } from "./alertfacts.js";
import { AlertItems } from "./alertitems.js";
import { AlertDesk, heldBack } from "./alertdesk.js";
import { newKey, seal, body, testBody, wordsOf, trustWords, short } from "./alertseal.js";
import { Sender, sweep } from "./alertsend.js";
import { Setup } from "./alertsetup.js";
import { onList } from "./book.js";
import { no } from "./homes.js";
import { oneLook } from "./onelook.js";
import { NOTIF_FILE } from "../notif.js";
import { LOG_FILE } from "../putawayfacts.js";

const GATHER = 2000;       // from the first change until it's planned: what comes meanwhile goes in one message
const READING = 3000;      // how long one try to read the words of a question may take
const MORE = 1500;         // words that couldn't be read are read once more after this: the screen may not have been drawn yet
const HOLD = 5000;         // how long a ring waits for its words in all, else it goes without
const LAST = 1500;         // at the end, how long a message on its way gets, so that what Google took is written down
const PATIENCE = 4000;     // how long a phone's call waits for Google's four values, or for a message on its way
const AGAIN = 5000;        // until what waits is asked for again when it couldn't be told, and between two looks at the files
const ASKS = 5000;         // how long a phone that watches gets to ask by itself, before Google brings it a state
const SWEEP = 2 * 60000;    // after the start, until it's looked once more for what a signing that was cut left
const SLEPT = 60000;       // a look that comes so much late: the Mac was asleep
const SETTLE = 15000;      // after that nothing is sent for this long: there's no network yet, and what's dealt with isn't known
const SILENT = 5 * 60000;  // Google without an answer for this long is a trouble; before that it's a hiccup
// The sender's words that a phone hears as another one.
const HEARD = { keychain: "key", project: "denied", api: "denied" };
const KINDS = ["asks", "specs", "runs", "done"];
const ALL = [...KINDS, "agents"]; // an older app sends the four, and gets none of the fifth

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const within = (promise, ms, late = null) => { let t; return Promise.race([promise, new Promise((done) => { t = setTimeout(done, ms, late); })]).finally(() => clearTimeout(t)); };
const said = (e) => e?.code ?? e?.name ?? "?"; // never an error's own text: it may quote what it was about
const isBool = (x) => typeof x === "boolean";
const keyOf = (id, made) => `agent ${id} ${made}`;
const isSession = (x) => x.what === "agent" && x.to.kind === "session"; // and not what an agent asks for in a file (readshow.js)
const asksOf = (x) => isSession(x) && x.is === "asks"; // it has words on a screen

// Not found, and its workspace's list isn't read yet: that isn't "gone".
const unreadIn = (now, x) => x.kind === "specs" && now.unread.includes(x.ws);

// What a phone may say of itself in `alerts_here`, each field by itself; anything else is no call of an app's.
function fieldsOf(a) {
  const bad = (what) => no("failed", `alerts_here: ${what}`);
  if (!(a.fid === null || (typeof a.fid === "string" && /^[\w:.-]{1,512}$/.test(a.fid)))) throw bad("the address");
  if (![a.fresh, a.quiet, a.bare, a.may].every(isBool) || !(a.held === null || isBool(a.held))) throw bad("a switch");
  if (!(a.slowed === null || (Number.isSafeInteger(a.slowed) && a.slowed >= 0))) throw bad("slowed");
  const k = a.kinds;
  if (!k || typeof k !== "object" || !Object.keys(k).every((n) => ALL.includes(n)) || !KINDS.every((n) => Object.hasOwn(k, n)) || !Object.values(k).every(isBool)) throw bad("the kinds");
  if (!Array.isArray(a.off) || a.off.length > 500 || !a.off.every((x) => typeof x === "string" && x.length <= 200)) throw bad("the workspaces");
  return { fid: a.fid, kinds: Object.fromEntries(ALL.filter((n) => Object.hasOwn(k, n)).map((n) => [n, k[n]])), off: [...new Set(a.off)], quiet: a.quiet, bare: a.bare, may: a.may, held: a.held, slowed: a.slowed };
}

export class Alerts {
  // file: alerts.json. home, own, google: what alertsend.js takes. reads, lives: reads.js and live.js. phones(): the list.
  // refuses(id): why nothing may go to that phone, or null (worker.js, bars()). linesOf(id): its open lines. list: what waits
  // (alertitems.js), and always what it asks for the always-on agents (alwaysreads.js). desk: desk.js. times: for a test.
  constructor({ file, home, own = false, google = null, reads, lives, phones, refuses, linesOf = () => [], always = null, list = null, desk, now = Date.now, log = () => {}, times = {}, sender = null }) {
    Object.assign(this, { home, reads, lives, phones, refuses, linesOf, now, log });
    this.list = list ?? new AlertItems({ reads, always });
    this.desk = new AlertDesk({ ...(desk && { desk }), now, log });
    this.times = { gather: GATHER, reading: READING, more: MORE, hold: HOLD, last: LAST, sweep: SWEEP, patience: PATIENCE, again: AGAIN, asks: ASKS, slept: SLEPT, settle: SETTLE, ...times };
    this.sender = sender ?? new Sender({ home, own, google, now, log });
    this.setup = new Setup(this);
    this.book = new AlertBook(file);
    this.s = null;            // all of alerts.json. It counts even when it couldn't be written: what rang doesn't ring twice
    this.items = [];          // what stands, each with its k and v, as mark() last said
    this.dark = [];           // whose lists those are, as in a mark
    this.held = [];           // the marks of what stood in a list that isn't read yet, which isn't "gone"
    this.left = new Set();    // the keys of what's gone since then, and the phones that watch were told
    this.words = new Map();   // an item's key -> { stamp, ask, busy, end() }
    this.answered = new Set(); // the keys of what a phone answered since the last mark()
    this.gaps = 1;            // how many times nobody looked: before the start, while it's off or nobody is listened for, the engine gone
    this.marked = 0;          // the gaps that the last mark() knew of
    this.lanes = new Map();   // phone id -> its last job: one at a time for each phone, and no phone waits for another one's
    this.queued = new Set();  // phones with a push that hasn't begun
    this.due = new Map();     // phone id -> { at, set }: when to plan once more though nothing has changed
    this.waits = new Map();   // phone id -> the same: not before that, after a try that failed
    this.asking = new Map();  // phone id -> since when it may ask by itself, in place of a state
    this.given = new Map();   // phone id -> { c, stood, again } of what its last call was answered: not known to have come through
    this.barred = new Set();  // phones something was made for while nothing may go to them: planned anew once it may
    this.guests = new Map();  // phone id -> { c, stood } of one that asks and never turned alerts on
    this.trouble = null;      // { why, since }: of the last try, until one goes through
    this.why = null;          // what ready() last said
    this.stopped = false;
    reads.gate.add("alerts", "all", (p, a, _line, on) => this.answer(p, a, on))
      .add("alerts_here", "none", (p, a) => this.here(p, a))
      .add("alerts_off", "none", (p) => this.off(p));
  }

  get on() { return !this.stopped && this.s?.on === true; }
  get ways() { return Boolean(this.sender.to); } // in a made-up home without a stand-in for Google there's no way out

  // --- its start and its end ---

  start() {
    sweep();
    this.broom = setTimeout(sweep, this.times.sweep);
    this.broom.unref();
    this.load();
    this.see();
    this.changed();
    if (this.s && !this.s.on) this.leaveAll(); // switched off, and the word didn't go through
  }
  load() {
    if (this.s) return true;
    try { this.s = this.book.get(); this.sender.worked = this.s.worked === true; return true; }
    catch (e) { if (!this.unread) this.log("alerts.json can't be read:", said(e)); this.unread = true; return false; }
  }
  save(more = {}) {
    this.s = { ...this.s, ...more };
    try { this.book.put(this.s); this.unsaved = false; } catch (e) { if (!this.unsaved) this.log("alerts.json can't be written:", said(e)); this.unsaved = true; }
  }
  put(id, phone) { this.save({ phones: { ...this.s.phones, [id]: phone } }); }
  drop(ids) { this.save({ phones: Object.fromEntries(Object.entries(this.s.phones).filter(([id]) => !ids.includes(id))) }); for (const m of [this.due, this.waits, this.asking, this.given, this.guests, this.barred]) for (const id of ids) m.delete(id); }

  // What's with Google already gets a moment to end. After that nothing here is written any more.
  // off: Phone was switched off, so what stands on the phones is taken away if that goes so quickly.
  async stop(off = false) { const last = off && this.on; this.stopped = true; clearTimeout(this.broom); this.rest(); if (last) this.leaveAll(); await within(Promise.all(this.lanes.values()), this.times.last); this.shut = true; }
  // Nothing more is looked at or sent. What has rung stays written down.
  rest() {
    this.gaps++;
    clearTimeout(this.timer);
    this.timer = null;
    this.guard(false);
    for (const w of this.words.values()) w.end();
    for (const m of [this.words, this.due, this.waits, this.asking, this.given, this.barred]) m.clear();
    this.items = [];
    this.held = [];
    this.left.clear();
    this.hushed = this.recheck = this.first = null;
    this.trouble = null;
  }
  // Switched on or off on this Mac.
  set(on) {
    if (!this.load()) return false;
    this.save({ on });
    if (!on) { this.rest(); this.leaveAll(); }
    this.see();
    this.changed();
    return true;
  }

  // Alerts are off on this Mac: each phone that has something standing gets one last state with nothing in it, and then nothing
  // more. Without a net it's tried again (look()).
  leaveAll() { for (const [id, p] of Object.entries(this.s.phones)) if (this.isOn(p) && this.ways) this.lane(id, () => this.leave(id)).catch((e) => this.log("the last alert wasn't sent:", said(e))); }
  async leave(id) {
    const p = this.s.phones[id];
    if (this.on || !this.isOn(p) || !(p.stood || p.stateDue)) return;
    let made = null;
    const r = await this.sender.send(p.fid, () => {
      made = null;
      const is = this.s?.phones[id], at = this.now();
      if (this.on || is?.fid !== p.fid || !this.isOn(is) || !this.stays(id)) return null;
      made = { at, key: is.key, plan: { send: "state", c: nextC(is, at), list: [], rungs: {} } };
      return { kind: "state", s: seal(body({ c: made.plan.c, at, bare: is.bare, list: [] }), is.key, id) };
    });
    this.after(id, p.fid, r, (is) => (made?.key === is.key ? sent(is, made.plan, made.at) : is));
    if (!this.on && !this.stopped && r.why !== "google") this.waits.delete(id); // nothing that time alone puts right
  }
  // Whether it's still on the list. Not refuses(): with Phone switched off that says "off" of every one.
  stays(id) { try { return this.phones().some((p) => p.id === id && onList(p)) && !["removed", "emptied"].includes(this.refuses(id)); } catch { return false; } }

  // Whether anything has to be sent to this phone at all.
  isOn(p) { return Boolean(p?.fid && p.key && p.may === true && !p.refused); }
  // The engine is only listened to while there's a phone it could be for.
  guard(on = this.on && Object.values(this.s.phones).some((p) => this.isOn(p))) {
    if (this.guarded === on || !this.reads.guard) return;
    this.guarded = on;
    if (!on) this.gaps++;
    this.reads.guard(on ? (x) => this.changed(x) : null);
  }

  // --- what waits ---

  // null: the engine is gone, which isn't "nothing waits", so nothing is taken away.
  changed(x) {
    if (x === null) this.gaps++;
    if (x === null || !this.on) return;
    this.guard();
    if (!Object.keys(this.s.phones).length) return;
    // The words are on their way while the rest is gathered, and a phone that's there hears at once what's gone.
    try { const now = this.found(); if (now) { for (const item of now.items) this.read(item); this.missed(now); } } catch (e) { this.log("alerts:", said(e)); }
    this.timer ??= setTimeout(() => { this.timer = null; this.round(); }, this.times.gather);
  }
  missed(now) {
    const is = new Set(now.items.map((x) => x.key)), gone = this.items.filter((x) => !is.has(x.key) && !unreadIn(now, x) && !this.left.has(x.key));
    if (!gone.length) return;
    for (const x of gone) this.left.add(x.key);
    this.nudge();
  }
  // Those that watch ask by themselves, and get this long for it.
  nudge() {
    const now = this.now();
    this.reads.gate.nudge("alerts");
    for (const [id, p] of Object.entries(this.s.phones)) if (this.isOn(p) && !this.asking.has(id) && this.hears(id)) this.asking.set(id, { at: now + this.times.asks, set: now });
  }

  // Whether the Mac was asleep a moment ago. Then nothing is sent; look() goes on once it's over, with a new look at everything.
  resting() {
    const now = this.now();
    if (this.beat !== undefined && now - this.beat > this.times.slept) { this.hushed = { at: now + this.times.settle, set: now }; this.desk.forget(); }
    this.beat = now;
    return Boolean(this.hushed) && !this.over(this.hushed);
  }

  async round() {
    try {
      if (this.resting()) return;
      if (!await this.refresh() || !this.on) return;
      for (const id of Object.keys(this.s.phones)) this.push(id);
    } catch (e) { this.log("alerts:", said(e)); this.unknown(); }
  }
  // Asked again soon. Not while the engine is gone: changed() comes once it's back.
  unknown() { if (this.on && this.reads.engine.state === "running") this.recheck = { at: this.now() + this.times.again, set: this.now() }; }

  // What stands, brought up to now, and written down: true, or false while it can't be told.
  refresh() { return this.gathering ??= this.gather().finally(() => { this.gathering = null; }); }
  async gather() {
    let found = null, gaps, agents = null;
    for (let i = 0; i < 2; i++) {
      gaps = this.gaps; // one that comes while this is at it counts for the next one, too
      await this.reads.sessionsNow();
      if (this.on) await this.list.know?.(this.reads.gate.look().on);
      found = this.on ? this.found() : null;
      agents = this.agentsNow(); // as they were for this look, with nothing to wait for in between
      if (!found) { this.unknown(); return false; }
      const busy = found.items.map((x) => this.read(x)).filter(Boolean);
      if (i || !busy.length) break;
      await Promise.all(busy);
    }
    this.recheck = null;
    this.agents = agents;
    this.first = found.again === null ? null : { at: found.again, set: this.now() };
    const keys = new Set(found.items.map((x) => x.key));
    for (const [key, w] of this.words) if (!keys.has(key)) { w.end(); this.words.delete(key); }
    const all = found.items.map((x) => { const ask = this.words.get(x.key)?.ask ?? null; return asksOf(x) ? { ...x, sign: ask?.q ?? null, ...(ask && { ask }) } : x; });
    // What's put away is marked too: brought back it isn't new, and a phone that got it new hasn't rung for it.
    const put = new Set((found.hidden ?? []).map((x) => x.key));
    // A run's or an always-on agent's mark is kept for days, but not over its workspace being switched off: on again, what waits there is new.
    const ons = new Set(this.reads.gate.look().on.map((w) => whose(w.id))), known = Object.fromEntries(Object.entries(this.s.marks).filter(([, m]) => !isLasting(m.kind) || ons.has(m.w)));
    const marked = mark(known, [...all, ...(found.hidden ?? [])], this.now(), this.answered, this.marked !== this.gaps, found.unread), { marks, held = [] } = marked, was = JSON.stringify(this.items.map((x) => [x.k, x.v]));
    const items = marked.items.filter((x) => !put.has(x.key)), away = marked.items.filter((x) => put.has(x.key));
    if (this.guarded) this.marked = gaps; // else nobody hears what comes after this look
    this.answered = new Set();
    this.items = items;
    this.held = held;
    this.left.clear();
    const dark = this.dark = found.unread.map(whose);
    const phones = Object.fromEntries(Object.entries(this.s.phones).map(([id, p]) => {
      const { later, ...rest } = tidy(p, marks), left = later === true ? dark : (later ?? []).filter((w) => dark.includes(w)); // turned on while nobody could tell what waits
      const is = later === true ? { ...rungAll(rest, items), c: rest.c ?? 0 } : later ? counted(rest, items.filter((x) => x.kind === "specs" && later.includes(whose(x.ws)) && !left.includes(whose(x.ws)))) : rest;
      const quiet = joined(counted(is, away), items, marks);
      return [id, left.length ? { ...quiet, later: left } : quiet];
    }));
    this.save({ marks, phones }); // before anything is sent (alertfacts.js says why)
    if (was !== JSON.stringify(items.map((x) => [x.k, x.v]))) this.nudge();
    return true;
  }

  // What the always-on agents' files say, in short (alertitems.js stamp()), or null while no phone gets it.
  agentsNow(now = this.reads.gate.look()) { return (Object.values(this.s.phones).some((p) => this.isOn(p) && gets(p, "agents")) && this.list.stamp?.(now.on, this.now())) || null; }

  // All that waits, as it's known at this moment: { items, unread, again } (alertitems.js), or null while it isn't.
  found() {
    return oneLook(!this.reads.on, () => {
      const { gate, engine, homes, sessions } = this.reads, now = gate.look();
      if (engine.state !== "running" || !now.sure || !homes.known(now.all) || !sessions.seen()) return null;
      return this.list.items(now.on, this.now());
    });
  }

  // --- the words ---

  // Reads what an agent asks, once for each thing the engine says of it, and once more when there were no words. Answers a
  // promise while a ring has to wait for that, else null.
  // It goes the way a phone's own `asks` goes, so its `q` is the one the app gets for that call. The line isn't one: it only
  // has an end, and without that the session would be watched for as long as an answer counts.
  read(item) {
    if (!asksOf(item)) return null;
    const had = this.words.get(item.key);
    if (had?.stamp === item.stamp) return had.busy;
    had?.end();
    if (item.trust) { this.words.set(item.key, { stamp: item.stamp, ask: trustWords(short(item.key, 8)), busy: null, end() {} }); return null; }
    const w = { stamp: item.stamp, ask: null, busy: null, over: false, line: null, end() { this.over = true; this.line?.end(); } };
    this.words.set(item.key, w);
    let phone = null;
    try { phone = this.phones().find((p) => onList(p) && !this.refuses(p.id)) ?? null; } catch {}
    if (!phone) { this.words.delete(item.key); return null; } // read once there's one
    const job = (async () => {
      await this.tryWords(w, phone, item.to);
      if (w.ask || w.over) return;
      await wait(this.times.more);
      if (!w.over) await this.tryWords(w, phone, item.to);
    })();
    w.busy = within(job, this.times.hold).finally(() => { w.busy = null; });
    job.then(() => { if (w.ask && !w.busy) this.changed(); }); // too late for the ring, but now it's known which question it is
    return w.busy;
  }
  async tryWords(w, phone, { session, made }) {
    const line = w.line = { over: false, ends: [], onEnd(fn) { if (this.over) fn(); else this.ends.push(fn); }, end() { if (this.over) return; this.over = true; for (const fn of this.ends.splice(0)) try { fn(); } catch {} } };
    try { await within((async () => { const { q, s } = await this.lives.asks(phone, { session, made }, line); if (!line.over) w.ask = wordsOf(q, s); })(), this.times.reading); } catch {} finally { line.end(); }
  }

  // --- to one phone ---

  // One job at a time for each phone. It never begins in the look that asked for it, whose answers may be from before.
  lane(id, fn) {
    const mine = (this.lanes.get(id) ?? Promise.resolve()).then(fn);
    const kept = mine.catch(() => {}).then(() => { if (this.lanes.get(id) === kept) this.lanes.delete(id); });
    this.lanes.set(id, kept);
    return mine;
  }
  push(id) {
    if (this.queued.has(id)) return;
    this.queued.add(id);
    this.lane(id, async () => { this.queued.delete(id); await this.one(id); }).catch((e) => { this.log("an alert wasn't sent:", said(e)); this.later(this.waits, id, 60000); });
  }
  later(map, id, ms) { map.set(id, { at: this.now() + ms, set: this.now() }); }
  // A clock that was set back makes no wait longer.
  over(d) { const now = this.now(); return !d || now >= d.at || now < d.set; }
  // held: something doesn't ring only because somebody is at the Mac.
  next(id, at, held = false) { if (held) at = Math.min(at ?? Infinity, this.desk.next()); if (at === null) this.due.delete(id); else this.due.set(id, { at, set: this.now() }); }

  async one(id) {
    let p = this.on ? this.s.phones[id] : null;
    if (!this.isOn(p) || !this.ways || this.resting()) return;
    // Whether somebody is at the Mac is only asked where it makes a difference.
    const quiet = this.over(this.waits.get(id)) && heldBack(p, this.items, this.now()), away = quiet && await this.desk.away(), now = this.now();
    p = this.on ? this.s.phones[id] : null;
    if (!this.isOn(p)) return;
    const first = plan(p, this.items, { now, away, held: this.stillHeld() });
    if (!first.send) { this.next(id, first.again, quiet && !away); this.asking.delete(id); if (!this.sender.ready()) this.trouble = null; return this.tell(); }
    if (!this.over(this.waits.get(id))) return;
    // Silent, and the app is there and heard that something changed: it asks by itself. One that has rung is followed by a state
    // all the same, since nobody here knows whether the app was in front.
    if (first.send === "state" && !(p.stateDue <= now && p.stateDue !== null) && this.hears(id)) {
      let since = this.asking.get(id);
      if (!since) { this.asking.set(id, since = { at: now + this.times.asks, set: now }); this.nudgeOne(id); }
      if (!this.over(since)) return this.next(id, since.at);
      // It did ask, but nobody knows whether the answer came through: told once more, its next call says so.
      const given = this.given.get(id);
      if (given?.c === p.c && !given.again) { given.again = true; this.awaits(id, now); this.nudgeOne(id); return; }
    }
    this.asking.delete(id);
    this.due.delete(id);
    let made = null;
    const r = await this.sender.send(p.fid, async () => {
      made = null;
      // Google's key may have taken a while: somebody may be at the Mac by now, or it slept.
      const is0 = this.s?.phones[id], quiet = Boolean(is0) && heldBack(is0, this.items, this.now()), away = quiet && await this.desk.away();
      const items = await this.still();
      if (this.resting()) return null;
      const is = this.s?.phones[id], at = this.now();
      if (!items) { this.unknown(); return null; }
      if (!this.on || is?.fid !== p.fid || !this.isOn(is)) return null;
      if (!this.lets(id)) { this.barred.add(id); return null; }
      const now = plan(is, items, { now: at, away, held: this.stillHeld() });
      if (!now.send) { this.next(id, now.again, quiet && !away); return null; }
      made = { plan: now, at, key: is.key, held: quiet && !away };
      return { kind: now.send, s: seal(body({ c: now.c, at, n: now.n, many: now.many, bare: is.bare, list: now.list, also: now.also, log: this.log }), is.key, id) };
    });
    this.after(id, p.fid, r, (is) => {
      if (made?.key !== is.key) return is; // turned on anew meanwhile
      this.next(id, made.plan.again, made.held);
      if (made.plan.send === "ring") this.setup.rang();
      return sent(is, made.plan, made.at);
    });
  }
  nudgeOne(id) { for (const l of this.linesOf(id) ?? []) this.reads.gate.nudge("alerts", null, l); }
  awaits(id, now) { const at = now + this.times.asks; this.asking.set(id, { at, set: now }); this.next(id, at); }
  // What became of a message. One that Google took while this was stopped counts, too, or the next worker rings for it again.
  after(id, fid, r, done) {
    if (!this.s || this.shut || (this.stopped && !r.ok)) return;
    const p = this.s.phones[id];
    if (r.ok) {
      this.trouble = null;
      this.waits.delete(id);
      this.save({ worked: true, ...(p && { phones: { ...this.s.phones, [id]: { ...done(p), refused: null } } }) });
    } else if (r.why === "address" || r.why === "size") {
      if (p?.fid === fid) this.put(id, { ...p, refused: r.why });
      this.guard();
    } else if (r.why) {
      if (this.on) this.trouble = { why: r.why, since: this.trouble?.why === r.why ? this.trouble.since : this.now() };
      this.later(this.waits, id, r.again ?? 60000);
      this.next(id, this.waits.get(id).at);
    }
    if (this.stopped) return;
    this.why = this.sender.ready();
    this.tell();
  }
  // The phones hear when the state is another one.
  tell() { const is = JSON.stringify(this.is()); if (is !== this.told && this.told !== undefined) this.reads.gate.nudge("alerts"); this.told = is; }

  // Whether something may go to this phone. "not-running" is only that it can't come in just now.
  lets(id) { const word = this.refuses(id); return word === null || word === "not-running"; }
  // Whether it's one of the phones at all. "emptied": nothing goes to any just now, but none of them is removed.
  knows(id) { return this.lets(id) || this.refuses(id) === "emptied"; }
  // Whether it has a line open that hears of alerts.
  hears(id) { const { gate } = this.reads; return [...this.linesOf(id) ?? []].some((l) => !l.over && gate.watching.has(l) && gate.hears(l, "alerts", null)); }

  // What of the items still stands, looked at now: its workspace is on, a session is there and in it, and it still waits. null:
  // that can't be told. Nothing here waits after the last look.
  async still() {
    const { gate, engine, sessions } = this.reads;
    for (let i = 0; i < 5; i++) {
      if (engine.state !== "running") return null;
      const now = this.found(), on = new Set(gate.look().on.map((w) => w.id)), at = this.items.map((x) => (isSession(x) && on.has(x.ws) ? sessions.at(x.to.session, x.to.made) : null));
      if (now && !at.includes(undefined)) {
        const is = new Map(now.items.map((x) => [x.key, x]));
        return this.items.flatMap((x, n) => {
          const y = is.get(x.key);
          if (!y && on.has(x.ws) && unreadIn(now, x)) return [x];
          if (!y || y.ws !== x.ws || y.is !== x.is || (isSession(x) && at[n]?.ws !== x.ws)) return [];
          // It asks something else by now: the words would be wrong, and the next round has the new ones.
          const { ends: _now, ...its } = y; // which turn a result came with is as it was marked: its agent may be further by now
          return [{ ...its, k: x.k, v: x.v, ...(x.ends && { ends: x.ends }), ...(x.ask && y.stamp === x.stamp && { ask: x.ask }) }];
        });
      }
      await this.reads.ready();
    }
    return null;
  }
  // Of what stood in the lists that aren't read: only what's in a workspace that's on now.
  stillHeld() { if (!this.held.length) return []; const on = new Set(this.reads.gate.look().on.map((w) => whose(w.id))); return this.held.filter((x) => on.has(x.w)); }

  // A message that changes nothing, to see that alerts come through. `why` when it didn't go: a word of the sender's, or off,
  // phone (it never turned them on), changed (it said another address meanwhile), not-on, emptied, removed, phones-off.
  async test(id) {
    const p = this.on ? this.s.phones[id] : null, no = (why) => ({ ok: false, why });
    if (!this.on) return no("off");
    if (!p) return no("phone");
    if (!p.fid || !p.key || p.may !== true) return no("not-on");
    if (!this.ways) return no("setup");
    return this.lane(id, async () => {
      let not = null;
      const r = await this.sender.send(p.fid, () => {
        const is = this.s?.phones[id], at = this.now(), word = this.lets(id) ? null : this.refuses(id);
        not = !this.on ? "off" : word ? (word === "off" ? "phones-off" : word) : !is ? "phone" : is.fid !== p.fid ? "changed" : !is.key || is.may !== true ? "not-on" : null;
        if (not) return null;
        const c = nextC(is, at);
        this.put(id, { ...is, c });
        return { kind: "ring", s: seal(testBody(c, at), is.key, id) };
      });
      this.after(id, p.fid, r, (is) => ({ ...is, last: this.now() }));
      return r.ok ? { ok: true } : no(r.why ?? not);
    });
  }

  // --- how it stands ---

  is() {
    if (this.s?.on !== true) return { state: "off", why: null };
    if (!this.ways) return { state: "setup", why: null };
    const t = this.trouble, why = this.why ?? (t && (t.why !== "google" || Math.abs(this.now() - t.since) >= SILENT) ? t.why : null);
    return why === "setup" ? { state: "setup", why: null } : why ? { state: "trouble", why } : { state: "on", why: null };
  }
  // For the page Phone. No address and no key of a phone, and nothing of what waits.
  state() {
    const phones = Object.fromEntries(Object.entries(this.s?.phones ?? {}).map(([id, p]) => [id, { on: this.isOn(p), may: p.may === true, held: p.held ?? null, last: p.last ?? null, refused: p.refused ?? null }]));
    return this.setup.state({ on: this.s?.on === true, ...this.is(), phones, ...(this.s?.broken && { broken: true }) });
  }

  // Each second, from the worker's look.
  look() {
    const rests = this.resting();
    if (!this.on) return this.lookOff();
    this.setup.look();
    this.guard();
    if (rests) return;
    if (this.hushed) { this.hushed = null; this.files = null; this.changed(); }
    for (const map of [this.due, this.waits]) for (const [id, d] of [...map]) if (this.over(d)) { map.delete(id); this.push(id); }
    if ([...this.barred].some((id) => this.lets(id))) { this.barred.clear(); this.changed(); }
    // Asked again: it couldn't be told, or an agent has been done for a minute.
    if (this.recheck && this.over(this.recheck)) { this.recheck = null; this.changed(); }
    if (this.first && this.over(this.first)) { this.first = null; this.changed(); }
    if (this.over(this.files)) {
      this.files = { at: this.now() + this.times.again, set: this.now() };
      // What no watch tells of: a workspace was switched, something was closed in the Mac's bell or put away there, an always-on agent's file is another one, a phone may have alerts again.
      const stamp = (f) => { try { const s = fs.statSync(`${this.home}/${f}`); return `${s.ino} ${s.size} ${s.mtimeMs}`; } catch { return null; } };
      const bell = [stamp(NOTIF_FILE), stamp(LOG_FILE)];
      const now = this.reads.gate.look(), text = JSON.stringify([bell, now.on.map((w) => w.id), Object.keys(this.s.phones).filter((id) => this.lets(id))]);
      // The agents are held against what was last gone by, not against the last look here: something else may have had a new result found and rung in
      // between, and once that's dealt with they are as they were at that look.
      if (now.sure && (text !== this.seen || this.agentsNow(now) !== this.agents)) { this.seen = text; this.changed(); }
    }
  }
  lookOff() {
    if (this.stopped || !this.load()) return;
    for (const [id, d] of [...this.waits]) if (this.over(d)) { this.waits.delete(id); this.lane(id, () => this.leave(id)).catch(() => {}); }
  }
  // Every 10 seconds: a phone that isn't on the list any more loses its address and its key, and it's seen whether the secrets
  // are there. One that's back counts at once.
  see() {
    if (this.stopped || !this.s) return;
    let list = null;
    try { list = this.phones(); } catch {} // it can't be read just now, which says nothing of a phone
    const gone = list ? Object.keys(this.s.phones).filter((id) => !list.some((p) => p.id === id && onList(p))) : [];
    if (gone.length) { this.drop(gone); this.guard(); }
    const why = this.on ? this.sender.ready() : null;
    if (why !== this.why) { this.why = why; this.waits.clear(); if (this.on) for (const id of Object.keys(this.s.phones)) this.push(id); }
    this.tell();
  }

  // What a phone did, as did.js hears it: a question answered there is over, and the same one again is a new one.
  did({ kind, session, made, is }) { if (this.on && kind === "answer" && is === "in") this.answered.add(keyOf(session, Number(made))); }

  // --- the calls ---

  // The four values the app's Firebase is made with, or null: they take a while, or can't be had. Late ones are told of.
  async values() {
    if (!this.ways) return null;
    let late = false;
    const mine = this.sender.project().then((v) => { if (late) this.reads.gate.nudge("alerts"); return v; }, () => null);
    const v = await within(mine, this.times.patience);
    late = v === null;
    return v;
  }
  nameOf(v) { return v && short(JSON.stringify([v.project, v.app, v.key, v.sender]), 11); }
  heard() { const { state, why } = this.is(); return { state, why: why && (HEARD[why] ?? why) }; }

  async answer(phone, { since }, on) {
    const id = phone.id, none = { n: 0, ...this.heard(), all: ALL, google: null, mine: null, last: null, refused: null, stands: null };
    if (["off", "setup"].includes(none.state)) return none;
    const google = await this.values();
    const sure = await this.refresh().catch(() => false);
    if (this.lanes.has(id)) await within(this.lanes.get(id), this.times.patience); // one on its way has the number before this
    const items = sure ? await this.still() : null, how = this.heard();
    if (["off", "setup"].includes(how.state)) return { ...none, ...how };
    // What it was answered last came through once it says that number itself. Until then nobody knows what it shows.
    const last = this.given.get(id);
    if (last && since === last.c && this.s.phones[id]?.c === last.c) { this.put(id, { ...this.s.phones[id], stood: last.stood }); this.given.delete(id); this.asking.delete(id); }
    const p = this.s.phones[id] ?? null, is = p ?? this.guests.get(id) ?? {}, now = this.now(), ids = new Set(on.map((w) => w.id));
    const { kinds, off, quiet, bare, may, held, slowed } = p ?? {}, same = !p?.project || !google || p.project === this.nameOf(google);
    const all = { ...none, ...how, google, mine: p && { on: this.isOn(p) && same, kinds, off, quiet, bare, may, held, slowed }, last: p?.last ?? null, refused: p?.refused === "address" ? "address" : null };
    if (!items) return { ...all, n: is.c ?? 0 }; // nobody can tell what stands: that says nothing of what the phone shows
    const stands = plan({ ...is, fid: "-", key: "-", may: true, quiet: false }, items.filter((x) => ids.has(x.ws)), { now, away: true, held: this.stillHeld() });
    let c = is.c ?? 0;
    const { stood } = sent({ ...is }, { ...stands, send: "state", c }, now);
    const known = stood === (is.stood ?? ""), given = this.given.get(id);
    if (!c || (!known && !(given?.c === c && given.stood === stood))) {
      c = nextC(is, now);
      if (!p) this.guests.set(id, { c, stood });
      else {
        this.put(id, { ...p, c, stood: known ? stood : "-" });
        if (!known) { this.given.set(id, { c, stood, again: false }); this.awaits(id, now); }
      }
    }
    return { ...all, n: c, stands: since === c ? null : body({ c, at: now, n: stands.n, bare: bare === true, also: stands.also, list: stands.list.map((x) => ({ ...x, ring: false })), log: this.log }) };
  }

  async here(phone, a) {
    const id = phone.id, set = fieldsOf(a), kept = (p) => (Object.hasOwn(set.kinds, "agents") || typeof p?.kinds?.agents !== "boolean" ? set : { ...set, kinds: { ...set.kinds, agents: p.kinds.agents } }), not = (is) => ({ is, key: null });
    if (!this.load()) throw no("failed", "alerts.json can't be read");
    const { state } = this.is();
    if (state === "off" || state === "setup") return not(state);
    const more = (p) => Boolean(p?.key) && (ALL.some((n) => set.kinds[n] && !gets(p, n)) || (p.off ?? []).some((w) => !set.off.includes(w)));
    const name = this.nameOf(await this.values()), known = a.fresh || more(this.s.phones[id]) ? await this.refresh().catch(() => false) : true;
    if (!this.on) return not("off");
    if (!this.knows(id)) throw no("removed");
    const was = this.s.phones[id];
    let key = null, p;
    if (a.fresh) {
      // Whatever waits counts as rung: the person has the phone in their hand.
      key = newKey();
      p = { ...rungAll({ last: null, burst: was?.burst ?? null }, this.items), ...kept(was), key, project: name, refused: null, ...(!known ? { later: true } : this.dark.length && { later: this.dark }) };
      for (const m of [this.due, this.waits, this.asking, this.given, this.guests]) m.delete(id);
    } else {
      if (!was?.key || (was.project && name && was.project !== name)) return not("fresh");
      if (was.bare !== set.bare) this.given.delete(id);
      p = { ...was, ...kept(was), project: was.project ?? name, refused: null, ...(was.bare !== set.bare && { stood: "-" }) }; // each entry looks different now
      if (more(was)) p = this.shown(was, p);
    }
    this.put(id, p);
    this.guard();
    this.changed();
    return { is: this.isOn(p) ? "on" : "off", key };
  }

  // A kind or a workspace was turned on on the phone itself: what waits there counts as rung, the person is in the app.
  shown(was, p) {
    const items = this.items.map(({ rests: _rests, ...x }) => x), all = (x) => plan({ ...x, fid: "-", key: "-", may: true }, items, { now: this.now(), away: false }).list, had = new Set(all(was).map((x) => x.k));
    return { ...counted(p, all(p).filter((x) => !had.has(x.k))), ...(p.later !== true && this.dark.length && { later: [...new Set([...(p.later ?? []), ...this.dark])] }) };
  }

  off(phone) {
    if (!this.load()) throw no("failed", "alerts.json can't be read");
    this.drop([phone.id]);
    this.guard();
    return { is: "off" };
  }
}
