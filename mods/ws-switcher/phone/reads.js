// What a phone reads, put together: the workspaces, their briefs and sessions, what waits, specs and decisions, each a
// call behind the gate (gate.js). Files answer with Herdr closed; the sessions come from its engine, which is never
// started from here.
//
// Only while a phone is there: the engine's connections, the watch on ~/.herdr/workspaces and the reading of specs all
// begin with the first line and end a minute after the last. Before that and after it nothing here runs.

import fs from "node:fs";
import { Gate } from "./gate.js";
import { Homes } from "./homes.js";
import { Engine } from "./engine.js";
import { Sessions } from "./sessions.js";
import { Papers } from "./papers.js";
import { Needs } from "./needs.js";
import { Settings } from "./settings.js";
import { textFile } from "./setfacts.js";

const LINGER = 60000;  // after the last line
const QUIET = 300;     // ms without a change in a workspace's files before it's read again

export class Reads {
  // home, appHome (Herdr's folder), options(): what's switched off, socket(): the engine's, bin: herdr-ws-spec, log.
  // times: { longest (of one command), within (of an answer), pause } in ms, for a test.
  constructor({ home, appHome, options, socket, bin, node, log = () => {}, linger = LINGER, times = {} }) {
    this.homes = new Homes(home);
    this.gate = new Gate({ options, homes: this.homes, log });
    this.engine = new Engine({ socket, log, onChange: () => this.moved() });
    this.needs = new Needs({ home, appHome, reads: this });
    this.sessions = new Sessions({ engine: this.engine, homes: this.homes, gate: this.gate, home, appHome, runs: () => this.needs.runner().runs, log });
    this.papers = new Papers({ home, homes: this.homes, gate: this.gate, sessions: this.sessions, engine: this.engine, bin, node, log, ...times, onChange: (ws) => { this.gate.nudge("specs", ws); this.settings.touched(ws); this.look(); } });
    this.settings = new Settings({ homes: this.homes, gate: this.gate, papers: this.papers, log, onChange: (ws) => this.gate.nudge("settings", ws) });
    Object.assign(this, { log, linger, lines: 0, on: false, was: {}, touched: new Map() });
    this.gate.sessionAt = (id, made, was) => this.sessions.at(id, made, was);
    this.gate.settle = () => this.ready();
    this.gate.running = () => this.engine.state === "running";
    this.gate.paper = (id) => this.papers.elsewhere(id);
    this.gate.onOff(() => { this.papers.look(); this.moved(); });
    // A call's own `id` is its number on the line, so a spec or decision is asked for as `item`.
    this.gate.add("workspaces", "all", async (_p, _a, _l, on) => { await this.ready(); return this.workspaces(on); })
      .add("brief", "one", async (_p, _a, _l, [w], now) => { await this.homes.settle(() => this.gate.look().all); return this.homes.brief(w, textFile(w, "brief", { gate: this.gate, homes: this.homes, now }).may); })
      .add("sessions", "one", async (_p, a, _l, [w]) => { await this.ready(); this.tellSessions(); return this.sessions.answer(w.id, a.since); })
      .add("needs", "all", async (_p, _a, _l, on) => { await this.ready(); return this.needs.answer(on); })
      .add("specs", "one", async (_p, _a, _l, [w], now) => { await this.ready(); return this.papers.list(w, now); })
      .add("spec", "one", async (_p, a, _l, [w], _now, since) => { await this.ready(); return this.papers.spec(w, a.item, since); })
      .add("decision", "one", async (_p, a, _l, [w], _now, since) => { await this.ready(); return this.papers.decision(w, a.item, since); })
      .add("settings", "one", (p, a, _l, [w]) => this.settings.answer(w, a.since, p))
      .add("watch", "none", (_p, a, line) => { this.gate.watch(line, a.also); return true; });
  }

  // A phone's line began, or ended.
  come(line) {
    this.lines++;
    clearTimeout(this.leaving);
    line.onEnd(() => { this.lines--; if (!this.lines) { clearTimeout(this.leaving); this.leaving = setTimeout(() => this.stop(), this.linger); } });
    if (this.on) return;
    this.on = true;
    this.engine.start();
    this.homes.look().then(() => this.moved());
    try { this.watcher = fs.watch(this.homes.root, { recursive: true }, (_e, f) => this.touch(f)); this.watcher.on("error", (e) => { this.log("watching the workspaces:", String(e.message)); this.watcher = null; }); } catch (e) { this.log("the workspaces can't be watched:", String(e.message)); }
    this.papers.start();
  }
  stop() {
    clearTimeout(this.leaving);
    this.on = false;
    this.engine.stop();
    this.watcher?.close();
    this.watcher = null;
    for (const t of this.touched.values()) clearTimeout(t);
    this.touched.clear();
    clearTimeout(this.later);
    this.papers.stop();
    this.sessions.forget();
    this.needs.forget();
    this.settings.forget();
    this.was = {};
  }
  async ready() { await Promise.all([this.homes.settle(() => this.gate.look().all), this.engine.known()]); }
  // Whether every workspace's folders are read as they're written now. While they aren't, nothing is compared, so a phone
  // hears nothing of a change that's only being read; once they are, it's looked at again.
  settled() {
    if (this.homes.known(this.gate.look().all)) return true;
    this.waiting ??= this.homes.look().then(() => {
      this.waiting = null;
      if (this.homes.known(this.gate.look().all)) this.moved();
    });
    return false;
  }

  // A file of a workspace changed. herdr-ws-spec writes some of its own there, also when it only reads: those say nothing new.
  touch(f) {
    if (!f || /(^|\/)(\.(seen|specs)\.json(\.\d+\.tmp)?|\.answers\.lock[^/]*|signed\.jsonl)$/.test(f)) return;
    this.settings.file(f);
    const ws = f.split("/")[0];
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
    if (!this.on || !this.settled()) return;
    this.tellSessions();
    this.look();
  }
  tellSessions() { for (const ws of this.sessions.make()) this.gate.nudge("sessions", ws); }

  // Each second, from the worker's own look: whoever changed a file or a switch, the phones hear within a second or two.
  look() {
    if (!this.on) return;
    this.gate.check();
    if (!this.settled()) return;
    if (this.sessions.held || this.sessions.news()) this.tellSessions();
    const { on } = this.gate.look();
    for (const [what, make] of [["workspaces", () => this.workspaces(on)], ["needs", () => this.needs.answer(on)]]) {
      let text;
      try { text = JSON.stringify(make()); } catch (e) { this.log(`${what}:`, String(e?.stack ?? e)); continue; }
      if (this.was[what] !== undefined && this.was[what] !== text) this.gate.nudge(what);
      this.was[what] = text;
    }
    if (!this.homes.looking) this.homes.look();
    this.papers.look();
    this.settings.look();
  }

  workspaces(on) {
    const n = this.needs.answer(on), count = (list, ws, f = () => true) => (list ?? []).filter((x) => x.ws === ws && f(x)).length;
    return {
      herdr: this.engine.state ?? "not-running",
      list: this.homes.listed(on).map((w) => ({
        ...w, read: this.papers.isRead(w.id), needs: count(n.waits, w.id), finished: count(n.finished, w.id),
        working: (this.sessions.by.get(w.id) ?? []).filter((s) => s.state === "works" && !s.parent).length,
      })),
    };
  }
}
