// Fit: a session takes the size that fits a phone, and gets its own back. The only place that ever sends a size.
//
// What it was is written down first (fitted.json), so it comes back whatever dies: a phone that's gone ends its line,
// a program that stops gives everything back, and after a crash of this program or of the engine the note is played as
// soon as both run. Only a session that still has the phone's size gets one: any other size came from the Mac, and that
// one stays. Then Fit is over, and the next key doesn't take it back.
//
// A session no window shows has nobody left when the phone leaves, and the engine gives such a one a size of its own. It
// doesn't say which ones those are, so from the first key on a stream without a size stays at each (a hold) until its size
// changes. It has a note too, whose two sizes are the same, because it ends with this program.
//
// The one rule for all of it: while a note of a session is owed (whoever wrote it is gone, and it wasn't played), the size
// the session has now isn't the Mac's. So macs() is the only place that reads a size to write it down, it plays such a note
// first, and note() throws rather than write over one.

import fs from "node:fs";
import path from "node:path";
import { Wire } from "./wire.js";
import { Queues } from "./acts.js";
import { read, write } from "./book.js";
import * as real from "./desk.js";
import { Front } from "./front.js";

const EACH = 2000;           // ms between two looks whether someone uses the Mac, while a session is fitted by itself
const ALONE = [200, 120];    // the size the engine gives a session nobody looks at
const LEAST = [10, 4];
// An engine that has just started makes every session a row smaller and, 50 ms later, sends the size it began with, so that
// programs draw again. A size sent in between is lost on the program, though the engine reports it; and when the engine
// dies in between, the row stays off. Its socket is made when it starts, so that says how old it is.
const CALM = 500, YOUNG = 10000, ROWS = 8;
const near = (a, b) => a[0] === b[0] && b[1] - a[1] >= 0 && b[1] - a[1] <= ROWS;

const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const pair = (a) => Array.isArray(a) && a.length === 2 && a.every((n) => Number.isInteger(n) && n > 0 && n < 65536);
const keyOf = (x) => `${x.session} ${x.made}`;

export class Fits {
  // socket(): the engine's; file: fitted.json; typing(): { ok }; desk: desk.js.
  constructor({ socket, file, typing, desk = real, log = () => {} }) {
    Object.assign(this, { socket, file, typing, desk, log, by: new Map(), holds: new Map(), queues: new Queues(), wire: null, notes: null, unread: 0, stopped: false });
  }

  // --- the notes ---

  // [{ session, made, pid, was, fit, from, phone, at }]. from: the phone's size before this one, after a pinch, in case
  // this program dies before the new one is sent. While the file can't be read nothing is written over it: no Fit begins,
  // and it's read again at the next look. After three of those it's kept under another name.
  all() {
    if (this.notes) return this.notes;
    try {
      const text = read(this.file)?.toString() ?? '{"fits":[]}';
      this.notes = JSON.parse(text).fits.filter((n) => typeof n?.session === "string" && Number.isFinite(n.made) && Number.isInteger(n.pid) && pair(n.was) && pair(n.fit) && (n.from === null || n.from === undefined || pair(n.from)));
      this.unread = 0;
    } catch (e) { if (!this.unread) this.log("fitted.json can't be read:", e?.code ?? "not a list"); this.unread ||= 1; }
    return this.notes ?? [];
  }
  // Each look at which it still can't be read.
  aside() {
    if (this.all().length || this.notes || ++this.unread <= 3) return;
    const name = `fitted-unreadable-${Date.now()}.json`;
    try { fs.renameSync(this.file, `${path.dirname(this.file)}/${name}`); this.notes = []; this.unread = 0; this.log("fitted.json couldn't be read three times. It's kept as", name); } catch (e) { this.log("fitted.json:", e?.code ?? "can't be moved"); }
  }
  // The note of a session that nobody holds, or null. Whoever holds one keeps the very note it wrote.
  owed(key) {
    const n = this.all().find((x) => keyOf(x) === key);
    return n && n !== this.by.get(key)?.note && n !== this.holds.get(key)?.note ? n : null;
  }
  // Written before anything is sent. Throws when it can't be, and when it would take the place of one that's owed, except
  // the one that's being played.
  note(n, played = null) {
    this.all();
    if (!this.notes) throw new Error("fitted.json can't be read");
    const owed = this.owed(keyOf(n));
    if (owed && owed !== played) throw new Error("the note before this one wasn't played");
    const list = [...this.all().filter((x) => keyOf(x) !== keyOf(n)), n];
    write(this.file, `${JSON.stringify({ v: 1, fits: list })}\n`);
    this.notes = list;
    return n;
  }
  // This very note, not one that took its place.
  forget(n) {
    if (!n || !this.all().includes(n)) return;
    this.notes = this.notes.filter((x) => x !== n);
    try { write(this.file, `${JSON.stringify({ v: 1, fits: this.notes })}\n`); } catch (e) { this.log("fitted.json:", e?.code ?? "can't be written"); }
  }

  // --- its own connection ---

  link() {
    if (this.wire && !this.wire.over) return Promise.resolve(this.wire);
    this.linking ??= (async () => {
      const w = await new Wire(this.socket() ?? "").connect();
      w.onEnd(() => { // the engine is gone, or this connection: what's fitted is only in the notes now
        for (const f of this.by.values()) f.live?.fitOver?.("gone");
        this.by.clear();
        this.holds.clear();
        this.wire = null;
      });
      await w.events((type, session, d) => this.heard(type, session, d));
      this.linked = Date.now();
      return (this.wire = w);
    })().finally(() => { this.linking = null; });
    return this.linking;
  }
  // Waits out the first moment of an engine, from when it was there for us. Its age is asked anew each time.
  async calm() {
    let age = 0;
    try { age = Date.now() - fs.statSync(this.socket()).birthtimeMs; } catch {}
    const left = this.linked + CALM - Date.now();
    if (age < YOUNG && left > 0) await new Promise((r) => setTimeout(r, Math.min(left, CALM)));
  }
  heard(type, session, d) {
    if (type === "size") {
      const size = [d.cols, d.rows];
      for (const h of this.holds.values()) if (h.session === session && !same(size, h.size)) this.let(h);
      for (const f of this.by.values()) if (f.session === session) this.sized(f, size);
    } else if (["finished", "removed", "lost", "restarted"].includes(type)) {
      for (const h of this.holds.values()) if (h.session === session) this.let(h);
      for (const f of [...this.by.values()]) if (f.session === session) this.drop(f, "gone");
    }
  }
  let(h) {
    h.stream.close();
    this.holds.delete(keyOf(h));
    this.forget(h.note);
  }
  // Its own sizes come back in the order they were sent. Any other one is from the Mac.
  sized(f, size) {
    const i = f.sent.findIndex((s) => same(s, size));
    if (i >= 0) f.sent.splice(0, i + 1);
    else if (!same(size, f.fit) && !f.back) this.drop(f, "mac");
  }
  // Fit is over and the size isn't the phone's any more: nothing is sent.
  drop(f, why) {
    if (this.by.get(keyOf(f)) !== f) return;
    this.by.delete(keyOf(f));
    this.forget(f.note);
    f.stream?.close();
    f.live?.fitOver?.(why);
  }
  size(f, to) { f.sent.push(to); f.stream.resize(...to); }

  // --- on and off ---

  has(live) { return this.by.get(live.key)?.phone === live.phone.id; }
  // The same phone on a new line: the old one may be dead without a word, and its end mustn't take the size away.
  take(live) { if (this.has(live)) this.by.get(live.key).live = live; return this.has(live); }

  on(live, { cols, rows, auto }) {
    return this.queues.run(live.key, async () => {
      const no = (why) => ({ on: false, why });
      if (live.over || this.stopped) return no("gone");
      if (!this.typing().ok) return no("typing");
      let f = this.by.get(live.key), then = null;
      if (f && f.phone !== live.phone.id) return no("other-phone");
      if (auto && !f) { then = await this.desk.look(); if (!this.desk.away(then)) return no("used"); }
      const { w, is } = await this.macs(live);
      if (live.over || !is.live || is.pid !== live.pid || is.made !== live.made) return no("gone");
      f = this.by.get(live.key);
      if (f && !same(is.size, f.fit)) { this.drop(f, "mac"); return no("used"); } // someone there was faster
      const hand = f && !f.auto; // one that was pressed stays that
      const was = f?.was ?? is.size, to = [Math.max(LEAST[0], Math.min(cols, was[0])), Math.max(LEAST[1], rows)];
      const n = { session: live.session, made: live.made, pid: is.pid, was, fit: to, from: f?.fit ?? null, phone: live.phone.id, at: Date.now() };
      if (!f) {
        if (!live.allowed()) return no("gone");
        this.note(n);
        f = { ...n, note: n, live, sent: [], stream: null, auto: null };
        this.by.set(live.key, f);
        try { f.stream = await w.still(live.session); } catch (e) { this.drop(f, null); throw e; }
        if (this.by.get(live.key) !== f) { f.stream.close(); return no("used"); }
        if (!same(f.stream.is.size, was)) { this.drop(f, "mac"); return no("used"); } // it changed since it was asked
      } else { this.note(n); Object.assign(f, { fit: to, live, note: n }); }
      f.auto = auto && !hand ? f.auto ?? { then, since: Date.now() } : null;
      this.watch();
      if (!same(to, is.size)) this.size(f, to);
      const now = await w.get(live.session);
      if (this.by.get(live.key) !== f) return no("used");
      if (!same(now.size, to)) { this.drop(f, "mac"); return no("used"); }
      if (live.over) { await this.back(f); return no("gone"); } // its line ended meanwhile, and found nothing to give back
      return { on: true, size: to };
    });
  }
  off(live) {
    return this.queues.run(live.key, async () => {
      const f = this.by.get(live.key);
      if (f && f.phone !== live.phone.id) return { on: false, why: "other-phone" };
      if (f) await this.back(f); else if (this.owed(live.key)) await this.play(live.key);
      return { on: false };
    });
  }

  // The size a session has on the Mac, for whoever means to write it down, and the connection it was asked on. In the
  // session's queue. When the engine goes meanwhile, what was held is owed again, and it begins anew.
  async macs({ session, made }) {
    const key = keyOf({ session, made });
    for (;;) {
      const w = await this.link();
      await this.calm();
      await this.play(key);
      const is = await w.get(session);
      if (!this.owed(key)) return { w, is };
    }
  }

  // Before the first key of a phone, and as long as it can type: from then on its size stays, whatever ends.
  async hold(live) {
    const k = live.key;
    if (!(this.by.has(k) || this.holds.has(k)) || this.owed(k)) await this.queues.run(k, () => this.keep(live));
  }
  // In the session's queue. One that's fitted has a stream and a note already.
  async keep(live) {
    const k = live.key;
    if ((this.by.has(k) || this.holds.has(k)) && !this.owed(k)) return;
    const { w, is } = await this.macs(live);
    if (!is.live || is.pid !== live.pid || is.made !== live.made || this.by.has(k) || this.holds.has(k)) return;
    await this.holding(live, is, w);
  }
  // The size is the one it has when the stream begins, not the one asked for before: it may have changed in between.
  async holding({ session, made }, { pid }, w, played = null) {
    const h = { session, made, pid, size: null, stream: null, note: null };
    await w.still(session, { open: (stream) => { Object.assign(h, { stream, size: stream.is.size }); this.holds.set(keyOf(h), h); } });
    if (this.holds.get(keyOf(h)) === h) this.noted(h, played);
  }
  noted(h, played = null) {
    try { h.note = this.note({ session: h.session, made: h.made, pid: h.pid, was: h.size, fit: h.size, phone: null, at: Date.now() }, played); this.told = false; }
    catch (e) { if (!this.told) this.log("fitted.json:", e?.code ?? "can't be written"); this.told = true; }
  }

  // Gives it its size, closes the stream, and only then takes the note out. Without an engine the note stays.
  async back(f) {
    if (f.back) return;
    f.back = true;
    try { await this.give(f); } catch (e) { // then its note is owed, and played later
      f.stream?.close();
      if (this.by.get(keyOf(f)) === f) this.by.delete(keyOf(f));
      throw e;
    }
  }
  async give(f) {
    const w = await this.link(), is = await w.get(f.session).catch((e) => { if (e?.kind === "gone" || e?.kind === "late") throw e; return null; });
    if (!f.played && this.by.get(keyOf(f)) !== f) return; // its connection went, or someone on the Mac was faster: it isn't ours now
    if (is?.live && is.pid === f.pid && is.made === f.made && same(is.size, f.fit)) {
      f.stream ??= await w.still(f.session);
      if (!same(f.was, f.fit)) this.size(f, f.was);
      await this.leave(f, [f.stream], w);
    } else f.stream?.close();
    if (this.by.get(keyOf(f)) === f) this.by.delete(keyOf(f));
    this.forget(f.note);
  }

  // Closes streams of a session without its size changing. wire: the one they're on. f: whoever had it until now.
  async leave(f, streams, wire) {
    const is = await wire.get(f.session);
    const h = this.holds.get(keyOf(f));
    if (!h) await this.holding(f, is, await this.link(), f.note); else if (!this.all().includes(h.note)) this.noted(h, f.note);
    for (const s of streams) s.close();
    await wire.get(f.session); // they're closed there too now
  }

  // A phone's line is over.
  async release(live) {
    await this.queues.run(live.key, async () => {
      const f = this.by.get(live.key);
      if (f?.live === live) await this.back(f);
      const T = await live.opening?.catch(() => null) ?? live.T; // one that's still being opened counts too
      if (!T || T.over || live.wire.over || !live.pid) return;
      await this.keep(live);
      T.close();
      await live.wire.get(live.session);
    }).catch((e) => { if (!["gone", "late", "not_found", "finished"].includes(e?.kind)) this.log("giving a size back failed:", e?.code ?? e?.name ?? "?"); });
  }

  // --- after a crash, and by itself ---

  // Each second. A note nobody holds: this program or the engine was gone meanwhile.
  look() {
    if (this.stopped) return;
    this.aside();
    if (this.playing) return;
    const left = this.all().filter((n) => this.owed(keyOf(n)) === n);
    for (const h of this.holds.values()) if (!this.by.has(keyOf(h)) && !this.all().includes(h.note) && !this.owed(keyOf(h))) this.noted(h); // it couldn't be written before
    if (!left.length) {
      if (!this.by.size && !this.holds.size && !this.queues.last.size && !this.linking) this.wire?.close();
      return;
    }
    // Each for itself, so one that fails or takes long holds up no other. It stays owed until the next look.
    this.playing = Promise.allSettled(left.map((n) => this.queues.run(keyOf(n), () => this.play(keyOf(n))))).then(() => { this.playing = null; });
  }
  // The note that's owed to a session: its size comes back, if it still has the phone's. In its queue.
  async play(key) {
    const n = this.owed(key);
    if (!n) return;
    const w = await this.link(), f = { ...n, note: n, played: true, sent: [], stream: null };
    await this.calm();
    const is = await w.get(n.session).catch((e) => { if (e?.kind === "gone" || e?.kind === "late") throw e; return null; });
    const ours = (size) => !same(n.was, n.fit) && (near(size, n.fit) || Boolean(n.from && near(size, n.from)));
    if (is?.live && is.pid === n.pid && is.made === n.made) {
      // Nobody was there when this program died: then the engine has set its own size.
      if (ours(is.size) || (near(is.size, ALONE) && !same(n.was, ALONE))) f.fit = is.size;
      else if (ours(await new Front(is.pid).size() ?? is.size)) await this.again(w, f, is.size);
    }
    await this.back(f);
  }
  // The Mac has its size back as far as the engine knows, but its program still has the phone's: the same size once more.
  async again(w, f, [cols, rows]) {
    const s = await w.still(f.session);
    s.resize(cols, Math.max(1, rows - 1));
    s.resize(cols, rows);
    await this.leave(f, [s], w);
  }
  // While a session is fitted by itself: does anyone use the Mac?
  watch() {
    const any = [...this.by.values()].some((f) => f.auto);
    if (!any) { clearInterval(this.timer); this.timer = null; return; }
    this.timer ??= setInterval(async () => {
      if (this.looking) return;
      this.looking = true;
      const d = await this.desk.look().catch(() => null);
      this.looking = false;
      for (const f of [...this.by.values()]) {
        if (!f.auto) continue;
        let used = true; // what can't be told counts as "someone is there", for this one session
        try { used = this.desk.used(d, f.auto.then, Date.now() - f.auto.since); } catch (e) { this.log("whether someone uses the Mac:", e?.name ?? "?"); }
        if (!used) continue;
        f.auto = null;
        this.queues.run(keyOf(f), () => (this.by.get(keyOf(f)) === f ? this.back(f) : null)).then(() => f.live.fitOver("used"), () => {});
      }
      this.watch();
    }, EACH);
  }
  // Everything that's fitted was given back by the lines that ended.
  stop() { this.stopped = true; clearInterval(this.timer); this.wire?.close(); }
}
