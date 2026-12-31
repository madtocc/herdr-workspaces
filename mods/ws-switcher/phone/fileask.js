// The worker's side of the reader (filereader.js): starts it when it's first asked, hands calls over, and never waits longer
// than it's told to. A disk that hangs holds up the reader and nobody else: when three calls are late at once, or one for 10
// seconds, that reader is ended and a new one goes on with the others. That's counted from its first word on: on a Mac that's
// very busy a process needs seconds to begin, and a new one would begin no sooner.

import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import { no } from "./homes.js";

// All that run. Whatever ends the worker, but for a kill, takes them along: one that stands still doesn't hear that it's alone.
const running = new Set();
process.on("exit", () => { for (const r of running) { r.p.kill("SIGKILL"); endGits(r); } });
// The gits of a reader that's gone, by the numbers it told. They're in groups of their own and would go on without it.
function endGits(r) {
  for (const pid of r.gits) try { process.kill(-pid, "SIGKILL"); } catch {}
  r.gits.clear();
}

const FILE = fileURLToPath(new URL("filereader.js", import.meta.url));
const LATE = 3;        // late calls at once
const HANGS = 10000;   // ms one call may take before the reader is a new one
const BEGINS = 30000;  // ms a reader has for its first word
const AGAIN = 60000;   // ms between two times that those who were late when a reader was ended are told to ask again
const LAST = 300;      // ms an old one has to end its gits
const IDLE = 600000;   // ms without a call after which it ends by itself

export class Reader {
  // home: whose settings git reads. tell(ws): more is known than an answer said. saved(key): something changed in a watched
  // folder. opened(notes): what an answer was made from (Fence.opened()), before the answer is given out.
  constructor({ home, tell = () => {}, saved = () => {}, opened = () => {}, log = () => {}, file = FILE, idle = IDLE, hangs = HANGS, begins = BEGINS, again = AGAIN }) {
    Object.assign(this, { home, tell, saved, opened, log, file, idle, hangs, begins, again, now: null, n: 0, watched: [], stopped: false });
    Object.assign(this, { never: false, owed: new Map() }); // never: the last one didn't begin
  }

  start() {
    // Nothing of the worker's own environment goes along, and it isn't in any folder.
    const p = fork(this.file, [String(this.idle)], { env: { HOME: this.home, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }, execArgv: [], stdio: ["ignore", "ignore", "ignore", "ipc"], serialization: "advanced", cwd: "/" });
    const r = (this.now = { p, calls: new Map(), gits: new Set(), owes: new Set(), up: false, over: false });
    running.add(r);
    r.begins = setTimeout(() => { this.never = true; this.renew(r, "didn't begin"); }, this.begins);
    p.on("message", (m) => this.hear(r, m));
    p.on("error", () => { if (!p.pid) running.delete(r); this.gone(r); });
    p.on("exit", () => { r.ended = true; running.delete(r); endGits(r); this.gone(r); });
    if (this.watched.length) this.send(r, { watch: this.watched });
    return r;
  }
  send(r, m) { r.p.send(m, () => {}); } // where that fails its end is told, too

  hear(r, m) {
    if (m.git !== undefined) { // also from one that's ended: what it said last may come after its end
      if (m.runs) r.gits.add(m.git); else r.gits.delete(m.git);
      if (r.ended) endGits(r);
    }
    if (r.over) return;
    if (!r.up) this.heard(r);
    if (m.git !== undefined) return;
    if (m.tell !== undefined) { r.owes.delete(m.tell); return this.tell(m.tell); }
    if (m.saved !== undefined) return this.saved(m.saved);
    if (m.ways) this.opened(m.ways);
    const c = r.calls.get(m.n);
    if (!c) return;
    this.over(r, c);
    if (c.late) {
      if (m.ok?.h) this.send(r, { n: ++this.n, fn: "close", h: m.ok.h }); // nobody takes what it opened
      c.after?.();
    } else if (m.error) c.no(no(m.error, `the reader: ${c.m.fn} ${m.why ?? ""}`));
    else {
      const ws = c.m.ground?.ws, o = this.owed.get(ws);
      if (m.ok?.state === "reading" || m.ok?.leads?.some((l) => l.to === "reading")) r.owes.add(ws); // a nudge
      else if (o && ["files_find", "files_lead"].includes(c.m.fn)) o.told = -Infinity; // the names came through
      c.done({ ok: m.ok, at: m.at, reader: r });
    }
  }
  // Its first word, whatever that is.
  heard(r) {
    r.up = true;
    this.never = false;
    clearTimeout(r.begins);
    for (const c of r.calls.values()) this.count(r, c);
  }
  over(r, c) { clearTimeout(c.slow); clearTimeout(c.counts); clearTimeout(c.hangs); r.calls.delete(c.m.n); }

  // One call: { ok, at }: at: the real paths of what it opened. { slow: true }: there was no answer within so many ms, and
  // after() runs once it's worth asking again: an answer came later, or that reader was ended. Throws with a word of the
  // contract. reader: only this one can answer (it has the handle).
  ask(m, { within, after = null, reader = null }) {
    if (this.stopped || (reader && reader.over)) return Promise.reject(no("failed", "the reader that had it is gone"));
    return new Promise((done, fail) => this.hand(reader ?? this.now ?? this.start(), { m, within, after, held: Boolean(reader), done, no: fail, until: Date.now() + within }));
  }
  hand(r, c) {
    c.m = { ...c.m, n: ++this.n };
    r.calls.set(c.m.n, c);
    c.slow = setTimeout(() => {
      if (!r.up && this.never) { this.over(r, c); return c.no(no("failed", "the reader doesn't begin")); }
      this.late(c);
    }, Math.max(0, c.until - Date.now()));
    if (r.up) this.count(r, c);
    this.send(r, c.m);
  }
  late(c) { c.late = true; c.done({ slow: true }); }
  // From now on the reader is to blame when this call takes long.
  count(r, c) {
    c.counts = setTimeout(() => {
      this.late(c);
      c.counted = true;
      if ([...r.calls.values()].filter((x) => x.counted).length >= LATE) this.renew(r);
    }, c.late ? c.within : Math.max(0, c.until - Date.now()));
    c.hangs = setTimeout(() => this.renew(r), Math.max(this.hangs, c.within));
  }

  renew(r, why = "hangs") {
    if (r.over) return;
    this.log(`the reader of files ${why}: a new one goes on`);
    this.end(r);
    this.gone(r);
  }
  // It ends its gits itself, and what it can't any more is done when it's gone.
  end(r) {
    this.send(r, { end: true });
    setTimeout(() => { if (!r.ended) r.p.kill("SIGKILL"); }, LAST);
  }
  // Whoever wasn't late asks the next one, once. What hangs on an open file can't. Whoever was is told as if it had answered.
  gone(r) {
    if (r.over) return;
    r.over = true;
    clearTimeout(r.begins);
    if (this.now === r) this.now = null;
    // An answer said that more is being read, and what would have told of it is gone.
    for (const ws of r.owes) this.owe(() => this.tell(ws), ws);
    for (const c of [...r.calls.values()]) {
      this.over(r, c);
      if (c.late) this.owe(c.after);
      else if (c.held || c.again || this.stopped) c.no(no("failed", "the reader ended"));
      else { c.again = true; this.hand(this.now ?? this.start(), c); }
    }
  }
  // At once, but only once a minute: on a disk that's dead they'd ask, hang and be told again without an end. of: the workspace
  // whose names were being read; each has a minute of its own, which is over once they came through.
  owe(after, of = "") {
    if (!after || this.stopped) return;
    if (!this.owed.has(of)) this.owed.set(of, { list: [], told: -Infinity, later: null });
    const o = this.owed.get(of);
    o.list.push(after);
    o.later ??= setTimeout(() => {
      o.later = null;
      o.told = performance.now();
      for (const fn of o.list.splice(0)) fn();
    }, Math.max(0, o.told + this.again - performance.now()));
  }

  // The folders to hear of from now on (filereader.js).
  watch(list) { this.watched = list; if (this.now) this.send(this.now, { watch: list }); else if (list.length) this.start(); }
  drop(ws) { if (this.now) this.send(this.now, { drop: ws }); }
  // What was read of the checkouts with these git folders is from before (changesread.js).
  past(ws, gits) { if (this.now) this.send(this.now, { past: ws, gits }); }
  // The names of a workspace, before anybody searches, and no phone has it open any more (filereader.js).
  ahead(ws, ground) { if (this.now) this.send(this.now, { ahead: ws, ground }); }
  leave(ws) { if (this.now) this.send(this.now, { leave: ws }); }
  // Until it's asked again.
  stop() {
    this.watched = [];
    for (const o of this.owed.values()) clearTimeout(o.later);
    this.owed.clear();
    this.never = false;
    const r = this.now;
    if (!r) return;
    this.stopped = true;
    this.end(r);
    this.gone(r);
    this.stopped = false;
  }
}
