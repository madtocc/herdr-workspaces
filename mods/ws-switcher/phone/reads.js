// What a phone reads, put together: the workspaces, their briefs and sessions, what waits, specs and decisions, each a
// call behind the gate (gate.js). Files answer with Herdr closed; the sessions come from its engine, which is never
// started from here.
//
// Only while a phone is there: the engine's connections and the reading of specs begin with the first line and end a minute after
// the last. The watch on ~/.herdr/workspaces begins with it too, and on macOS it stays (shut()). Before that and after it one thing here runs: once a minute the
// engine is asked for a moment which session holds which conversation, so that it's written down (holds.js). And the first
// time Phone is on, all conversations are read (histread.js), so a phone finds them there. While alerts are on (guard()) the
// engine's connections stay open with no phone there too (guard.js), and the watch counts, and specs are read when what waits in
// them changed (alertawake.js). Nothing else is.

import fs from "node:fs";
import { Gate } from "./gate.js";
import { oneLook } from "./onelook.js";
import { Homes } from "./homes.js";
import { Engine } from "./engine.js";
import { Sessions } from "./sessions.js";
import { Guard } from "./guard.js";
import { Awake } from "./alertawake.js";
import { Holds } from "./holds.js";
import { Ties } from "./ties.js";
import { Papers } from "./papers.js";
import { Needs } from "./needs.js";
import { ReadShow } from "./readshow.js";
import { Cards } from "./cards.js";
import { AutoRuns } from "./autoruns.js";
import { Board } from "./board.js";
import { NoteRead } from "./noteread.js";
import { Files } from "./files.js";
import { Changes } from "./changes.js";
import { Strays } from "./strays.js";
import { HistRead } from "./histread.js";
import { History } from "./history.js";
import { Names } from "./names.js";
import { Chats } from "./chats.js";
import { ChatLives } from "./chatlive.js";
import { Settings } from "./settings.js";
import { briefOf } from "./setfacts.js";
import { parseJsonc } from "../specfacts.js";
import { mayOpen } from "./neverfacts.js";

const LINGER = 60000;  // after the last line
const QUIET = 300;     // ms without a change in a workspace's files before it's read again
const CLOSES = process.platform !== "darwin"; // whether a watch is closed that nobody needs (shut())
const MINUTE = 60000;  // how often it's looked who holds what, with no phone there

export class Reads {
  // home, appHome (Herdr's folder), options(): what's switched off, socket(): the engine's, bin: herdr-ws-spec, log.
  // times: { longest (of one command), within (of an answer), pause } in ms, and reading: what histread.js takes, chats: what chats.js hands to chatread.js, for a test.
  constructor({ home, appHome, options, socket, bin, node, log = () => {}, linger = LINGER, minute = MINUTE, times = {}, reading = {}, chats = {}, shows = {} }) {
    this.homes = new Homes(home);
    this.gate = new Gate({ options, homes: this.homes, log });
    this.engine = new Engine({ socket, home, mayRead: (t) => this.lines > 0 && this.sessions.stands(t.id) === "on", opens: (t, at, above) => mayOpen(this.files.fence, this.sessions.place?.(t.id), at, above), log, titles: () => this.on, onChange: () => { if (this.guards.same()) return; this.holds.moved(); this.moved(); } });
    this.guards = new Guard(this);
    this.awake = new Awake(this);
    this.needs = new Needs({ home, appHome, reads: this });
    this.autoruns = new AutoRuns({ reads: this, home });
    this.shows = new ReadShow({ reads: this, home, node, log, ...shows });
    this.cards = new Cards({ may: (at, ws, now) => this.needs.may(at, ws, now), watched: () => Boolean(this.watcher) });
    const runs = () => this.needs.runner().runs;
    this.holds = new Holds({ engine: this.engine, home, stand: () => this.sessions.stand(this.gate.look()), isRead: (c) => this.ties.isRead(c), readTo: (c, f) => this.ties.readTo(c, f), seen: (c) => this.ties.seen(c), root: (c) => this.ties.root(c), began: (c) => this.ties.by.get(c)?.began, onChange: () => this.moved(), log });
    this.ties = new Ties({ gate: this.gate, homes: this.homes, holds: this.holds, stand: (now) => this.sessions.stand(now), runs });
    this.sessions = new Sessions({ engine: this.engine, homes: this.homes, gate: this.gate, home, appHome, runs, holds: this.holds, ties: this.ties, autos: this.autoruns, log });
    this.papers = new Papers({ home, homes: this.homes, gate: this.gate, sessions: this.sessions, engine: this.engine, bin, node, log, ...times, onChange: (ws) => { if (!this.on) return this.awake.compare(); this.gate.nudge("specs", ws); this.settings.touched(ws); this.look(); } });
    this.papers.watching = this.awake;
    this.settings = new Settings({ homes: this.homes, gate: this.gate, papers: this.papers, log, onChange: (ws) => this.gate.nudge("settings", ws) });
    this.histread = new HistRead({ home, node, ties: this.ties, on: () => this.history.on(), followed: () => this.history.followed(), onChange: () => this.history.look(), onDoubt: (codex) => { this.holds.again(codex); setImmediate(() => this.moved()); }, log, ...reading });
    this.history = new History({ gate: this.gate, homes: this.homes, ties: this.ties, sessions: this.sessions, reading: this.histread, features: () => this.features(), ready: () => this.ready(), mistake: (def) => this.settings.mistake(def), log });
    this.board = new Board({ reads: this, home });
    this.notes = new NoteRead({ reads: this, watched: () => Boolean(this.watcher) });
    this.names = new Names({ sessions: this.sessions, papers: this.papers });
    this.chats = new Chats({ gate: this.gate, homes: this.homes, ties: this.ties, holds: this.holds, sessions: this.sessions, engine: this.engine, history: this.history, ready: () => this.ready(), home, node, log, reading: chats });
    this.chatlive = this.chats.lives = new ChatLives({ gate: this.gate, ties: this.ties, holds: this.holds, sessions: this.sessions, engine: this.engine, chats: this.chats, home, log });
    this.sessions.isNew = (t) => this.chatlive.isNew(t);
    this.ties.unread = (conv) => this.histread.want(conv);
    this.ties.onAsked = () => this.moved();
    Object.assign(this, { home, log, linger, minute, minuteAt: 0, lines: 0, borrowed: 0, on: false, was: {}, touched: new Map() });
    this.gate.sessionAt = (id, made, was) => this.sessions.at(id, made, was);
    this.gate.settle = () => this.ready();
    this.gate.running = () => this.engine.state === "running";
    this.gate.paper = (id) => this.papers.elsewhere(id);
    this.gate.onOff((on) => { this.cards.only(on); this.notes.only(on); this.papers.look(); this.moved(); if (!this.on) this.awake.compare(); });
    this.files = new Files({ home, appHome, homes: this.homes, gate: this.gate, engine: this.engine, sessions: this.sessions, papers: this.papers, chats: this.chats, mistake: (def) => this.settings.mistake(def), log });
    this.changes = new Changes({ home, gate: this.gate, files: this.files, log });
    this.files.bytes.from("chat", (args, on, phone) => this.chats.picture(args, on, phone));
    this.homes.strays = new Strays({ homes: this.homes, fence: this.files.fence, onOther: () => setImmediate(() => this.moved()) });
    this.gate.kind("conv", { find: async (a) => (await this.chats.find({ conv: a.conv }))?.c ?? null, may: (a, now, found) => { const c = this.ties.may(a.conv, now); return c === undefined || (!c && !found && this.chats.doubted(a.conv, now)) ? undefined : Boolean(c); } });
    const seen = (_line, ok, _word, args) => this.history.after(ok, args), listed = (a) => (a.ws == null ? { all: true } : { ws: a.ws }), its = (c) => ({ ws: c.ws[0] ?? null });
    // A call's own `id` is its number on the line, so a spec or decision is asked for as `item`.
    this.gate.add("workspaces", "all", async (_p, _a, _l, on) => { await this.ready(); return this.workspaces(on); })
      .add("brief", "one", async (_p, _a, _l, [w], now) => { await this.homes.settle(() => this.gate.look().all); return briefOf(w, { gate: this.gate, homes: this.homes, now }); })
      .add("sessions", "one", async (_p, a, _l, [w]) => { await this.sessionsNow(); return this.sessions.answer(w.id, a.since); })
      .add("needs", "all", async (_p, _a, _l, on) => { await this.ready(); await this.autoruns.known(on); return this.needs.answer(on); })
      .add("specs", "one", async (_p, _a, _l, [w], now) => { await this.ready(); return this.papers.list(w, now); })
      .add("spec", "one", async (_p, a, _l, [w], _now, since) => { await this.ready(); return this.papers.spec(w, a.item, since); })
      .add("decision", "one", async (_p, a, _l, [w], _now, since) => { await this.ready(); return this.papers.decision(w, a.item, since); })
      .add("history", "all", async (p, a, _l, on) => { await this.ready(); return this.history.looks(p, a, await this.history.list(a, on), listed(a)); }, seen, false, { what: "history" })
      .add("history_find", "all", async (p, a, _l, on) => { await this.ready(); return this.history.looks(p, a, await this.history.find(a, on), listed(a)); }, seen)
      .add("history_under", "conv", async (p, a, _l, c) => this.history.looks(p, a, await this.history.under(a, c), its(c)), seen)
      .add("history_one", "conv", async (p, a, _l, c) => this.history.looks(p, a, await this.history.details(c), its(c)), seen)
      .add("history_still", "all", async (_p, a) => { await this.ready(); return this.history.still(a); })
      .add("names", "all", async (_p, a) => { await this.sessionsNow(); return this.names.answer(this.gate.look(), a.since); })
      .add("settings", "one", (p, a, _l, [w]) => this.settings.answer(w, a.since, p))
      .add("board", "one", (_p, a, _l, [w]) => this.board.board(w.id, a), null, false, { what: "board", key: (_a, [w]) => w.id })
      .add("boards", "all", (_p, a) => this.board.boards(a), null, false, { what: "boards" })
      .add("card", "one", (_p, a, _l, [w]) => this.board.card(w.id, a), null, false, { what: "board", key: (_a, [w]) => w.id })
      .add("watch", "none", (_p, a, line) => { this.gate.watch(line, a.also); return true; });
  }

  // A phone's line began, or ended.
  come(line) {
    this.lines++;
    clearTimeout(this.leaving);
    line.onEnd(() => { this.lines--; if (!this.lines) { clearTimeout(this.leaving); this.leaving = setTimeout(() => this.rest(), this.linger); } });
    this.histread.come();
    if (this.holds.calm) { this.holds.calm = false; this.holds.again(); } // also of one that's being looked at now
    if (this.on) return;
    // What was open all along knows a conversation as of the last minute, and lists the sessions as of the last one that asked.
    if (this.guards.on) { this.holds.again(); this.adrift(); if (this.settled()) this.tellSessions(); }
    this.on = true;
    this.open();
    this.homes.look().then(() => this.moved());
    this.awake.came();
  }
  // From now on, with no phone there too, fn() is called when what waits may have changed, and fn(null) when the engine isn't
  // running. null: no more.
  guard(fn) { this.guards.set(fn); }
  // What a phone needs and alerts do: the engine and the watch. What's open already stays as it is.
  open() {
    this.engine.start();
    let at = null;
    try { at = fs.realpathSync(this.homes.root); } catch {}
    if (this.eye && at && at !== this.eyeAt) { if (CLOSES) this.eye.close(); this.eye = null; } // ~/.herdr leads to another folder by now: nobody hears the old one
    if (!this.eye) try {
      const eye = fs.watch(this.homes.root, { recursive: true }, (_e, f) => { if (this.eye === eye) this.touch(f); });
      Object.assign(this, { eye, eyeAt: at });
      eye.unref();
      eye.on("error", (e) => { if (this.eye !== eye) return; this.log("watching the workspaces:", String(e.message)); this.eye = null; });
    } catch (e) { this.log("the workspaces can't be watched:", String(e.message)); }
  }
  // On macOS the watch isn't closed, here or at the end: close() waits for the system's file events (fseventsd), for seconds or for good, and nobody is
  // answered as long. So there's one from the first phone on. With nobody there it only wakes touch(), and what's kept isn't trusted by it. The program ends
  // by process.exit(), which closes nothing; one that ends because nothing is left to do would wait for it. Every other system closes it: nothing waits
  // there, and an open one keeps the program going, whatever unref() says (Linux, Node 22).
  get watcher() { return this.on || this.guards.on ? this.eye ?? null : null; }
  shut() {
    if (CLOSES) { this.eye?.close(); this.eye = null; }
    this.letGo();
  }
  letGo() { if (!this.on && !this.guards.on && !this.borrowed) this.engine.stop(); }
  // For one thing that's done with no phone there too (back.js): the engine and whose each session is, as glance() has them, and let go
  // right after. Nothing else wakes up for it.
  async borrow(fn) {
    this.borrowed++;
    try { this.engine.start(); await this.sessionsNow(); return await fn(); }
    finally { this.borrowed--; this.letGo(); if (!this.on && !this.guards.on && !this.borrowed) { this.sessions.forget(); this.cards.forget(); this.needs.forget(); } }
  }
  // The worker ends: nothing stays.
  stop() { this.guards.set(null); this.rest(); this.engine.stop(); }
  // The last phone is gone: all sleeps but what alerts need.
  rest() {
    clearTimeout(this.leaving);
    this.on = false;
    this.minuteAt = Date.now();
    if (!this.guards.on) this.shut();
    for (const t of this.touched.values()) clearTimeout(t);
    this.touched.clear();
    clearTimeout(this.later);
    if (!this.guards.on) this.papers.stop();
    this.files.stop(); this.changes.stop();
    this.sessions.forget();
    this.needs.forget();
    this.cards.forget();
    this.board.forget();
    this.notes.forget();
    this.histread.stop();
    this.history.forget();
    this.chats.stop();
    this.names.forget();
    this.settings.forget();
    this.was = {};
    this.guards.emptied();
    if (this.guards.on) this.awake.left();
  }
  async ready() { await Promise.all([this.homes.settle(() => this.gate.look().all), this.engine.known(), this.histread.looked()]); await this.sessions.see(); await this.holds.ready(); await this.ties.asked(); }
  // With no phone there: the engine is asked once, what's known of its sessions is written down, and it's let go. A phone
  // that comes meanwhile keeps the connection, and so do alerts: then the one that's open is used.
  async glance() {
    this.minuteAt = Date.now();
    this.holds.calm = !this.on;
    if (this.guards.on) { this.open(); this.holds.again(); } else this.engine.start();
    try { if (await this.engine.known() === "running") { if (!this.homes.known(this.gate.look().all)) await this.homes.settle(() => this.gate.look().all); await this.sessions.see(); await this.holds.ready(); } }
    finally { this.letGo(); }
  }
  // Whether every workspace's folders are read as they're written now, and it's known whose the sessions' folders are. While they aren't, nothing is compared, so a phone
  // hears nothing of a change that's only being read; once they are, it's looked at again.
  settled() {
    const known = () => this.homes.known(this.gate.look().all) && this.sessions.seen();
    if (known()) return true;
    this.waiting ??= Promise.all([this.homes.look(), this.sessions.see()]).then(() => {
      this.waiting = null;
      if (known()) this.moved();
    });
    return false;
  }

  // A file of a workspace changed. herdr-ws-spec writes some of its own there, also when it only reads: those say nothing new.
  touch(f) {
    this.awake.touch(f);
    if (!f || /(^|\/)(\.(seen|specs)\.json(\.\d+\.tmp)?|\.answers\.lock[^/]*|signed\.jsonl)$/.test(f)) return;
    const ws = f.split("/")[0];
    this.cards.touch(ws);
    if (!this.on) return void this.needs.cards.delete(ws); // kept open for alerts: what else they need awake.touch() knows
    this.settings.file(f);
    if (/^[^/]+\/notes(\/[^/]*\.md)?$/.test(f)) this.notes.changed(ws);
    clearTimeout(this.touched.get(ws));
    this.touched.set(ws, setTimeout(() => {
      this.touched.delete(ws);
      this.look();
      const one = this.gate.look().on.find((d) => d.id === ws);
      if (!one) return;
      this.needs.cards.delete(ws);
      if (/\/BRIEF\.md$/.test(f)) this.gate.nudge("specs", ws);
      this.papers.read(ws);
    }, QUIET));
  }
  // Something about the sessions changed.
  moved() {
    if (!this.on) return this.guards.heard();
    if (!this.settled()) return;
    this.tellSessions();
    this.guards.after();
    this.look();
  }
  // Whether it's known which conversations a phone may see. For a moment it isn't while a folder is looked up or whether
  // something went on. Compared then, a session's conversation would be unknown and be back right after, and phones would hear
  // of what only a workspace that's off did. So nothing is, and moved() comes once it's known (onAsked, onDoubt).
  knows() { return this.ties.all() !== undefined; }
  // Where each stood counts only while a phone is there: without one nobody looks each second whether it was moved.
  adrift() { for (const m of Object.values(this.sessions.stood)) m.clear(); }
  tellSessions(all = this.knows()) { if (all && !this.on) this.adrift(); if (all) for (const ws of this.sessions.make()) this.gate.nudge("sessions", ws); }
  // For a call: the sessions as they are now.
  async sessionsNow() {
    const made = (last) => { if (!last && !(this.knows() && this.sessions.seen())) return false; this.tellSessions(true); return true; };
    for (let i = 1; ; i++) { await this.ready(); if (oneLook(!this.on, () => made(i >= 20))) return; }
  }

  // Each second, from the worker's own look: whoever changed a file or a switch, the phones hear within a second or two.
  // rest: nobody is there, and it was looked a moment ago whose the folders are.
  look(rest = false) {
    this.histread.look();
    if (this.on || this.guards.on) this.shows.look();
    if (!this.on) {
      if (!rest) this.settled(); // the page Phone says how many belong to no workspace
      this.awake.look(Date.now(), rest);
      if (this.guards.on) this.sessions.looks();
      if (Math.abs(Date.now() - this.minuteAt) >= this.minute) this.glance().catch((e) => this.log("who holds what:", String(e?.stack ?? e)));
      return;
    }
    this.gate.check();
    this.ties.freshen();
    this.sessions.see();
    this.holds.look();
    this.sessions.looks();
    if (!this.settled()) return;
    if (this.sessions.held || this.sessions.news()) this.tellSessions();
    this.history.look();
    this.chats.look();
    const { on } = this.gate.look();
    for (const [what, make] of [["workspaces", () => this.workspaces(on)], ["needs", () => { const a = this.needs.answer(on); this.awake.compare(a); return a; }]]) {
      let text;
      try { text = JSON.stringify(make()); } catch (e) { this.log(`${what}:`, String(e?.stack ?? e)); continue; }
      if (this.was[what] !== undefined && this.was[what] !== text) this.gate.nudge(what);
      this.was[what] = text;
    }
    this.autoruns.look();
    const asked = this.shows.heard(on);
    if (this.was.asked !== undefined && this.was.asked !== asked) this.gate.nudge("needs");
    this.was.asked = asked;
    this.board.look();
    this.notes.look();
    if (!this.homes.looking) this.homes.look();
    this.papers.look();
    this.settings.look();
  }

  // What's switched off in the Mac's Settings, Features.
  features() { return this.needs.file(`${this.home}/.herdr/settings.jsonc`, (t) => parseJsonc(t)?.features, {}); }
  workspaces(on) {
    const features = this.features();
    const n = this.needs.answer(on), count = (list, ws, f = () => true) => (list ?? []).filter((x) => x.ws === ws && f(x)).length;
    return {
      herdr: this.engine.state ?? "not-running", history: features.history !== false, numbers: features.numbers !== false, loose: this.gate.look().loose,
      list: this.homes.listed(on).map((w) => ({
        ...w, read: this.papers.isRead(w.id), needs: count(n.waits, w.id), finished: count(n.finished, w.id),
        working: (this.sessions.by.get(w.id) ?? []).filter((s) => s.state === "works" && !s.parent).length,
        asks: count(n.waits, w.id, (x) => x.kind === "agent"), reads: this.shows.list([w]).filter((r) => r.state === "pending").length, ...(this.papers.isRead(w.id) && { specs: this.papers.kept.get(w.id).on }),
      })),
    };
  }
}
