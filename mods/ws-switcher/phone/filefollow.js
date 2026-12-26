// What phones have open of a workspace's files, looked at while they do: a folder and where Files opens every 10 seconds and
// whenever something is saved in it, an open file every second. Where it isn't what the phone has any more, its line hears
// a nudge. Nothing is watched when nobody follows.
//
// Both are needed: a file that its writer keeps open gives no event, and letters and numbers change by what git does.

const TICK = 1000;
const EVERY = { files: 10000, files_in: 10000, file: 1000 };
const SOON = 1000;    // after a save in a folder it's asked again, because git says its letters later than the names are there
const SLOW = 60000;   // a disk that didn't answer is left alone for so long
const PAGES = 8;      // parts of one folder that are looked at
const PART = ["place", "path", "folded", "from", "most", "without", "show"];

const questionOf = (call, args) => Object.fromEntries((call === "files" ? [] : call === "file" ? ["place", "path", "show"] : PART).filter((k) => args[k] !== undefined).map((k) => [k, args[k]]));
// An answer as a word that's another one when it changed: its mark or number, else all it says but when it was.
const wordOf = (ok) => ok.mark ?? ok.n ?? JSON.stringify({ ...ok, at: 0, seen: 0 });
const above = (at) => at.slice(0, at.lastIndexOf("/")) || "/";

export class Follow {
  // look(call, ws, args): the answer as things stand, { ok, at }. nudge(ws). watch(list): what the reader watches (filereader.js).
  // may(ws, at): false for a folder that was switched off, whatever is saved in it.
  constructor({ look, nudge, watch, may = () => true, log = () => {}, now = Date.now, tick = TICK, slow = SLOW }) {
    Object.assign(this, { look, nudge, watch, may, log, now, every: tick, slow, lines: new Map(), timer: null, watched: "[]" });
  }

  // An answer left on a line. it: { ws, ok, at }. The gate knows what the line follows (gate.js follow()).
  heard(line, call, args, it) {
    if (!it || line.follows?.get(call)?.key !== it.ws) return;
    const calls = this.lines.get(line) ?? this.lines.set(line, new Map()).get(line), q = questionOf(call, args), key = JSON.stringify(q);
    let e = calls.get(call);
    if (args.follow === true) calls.set(call, (e = { call, ws: it.ws, asks: new Map(), at: null, slow: false, shut: false, next: 0 }));
    else if (!e || e.ws !== it.ws || !this.same(e, q)) return;
    e.asks.set(key, { q, word: wordOf(it.ok) });
    if (e.asks.size > PAGES) e.asks.delete([...e.asks.keys()][1]);
    this.found(e, it.at ?? e.at, it.ok.state === "slow");
    this.timer ??= setInterval(() => this.tick(), this.every);
    this.told();
  }
  same(e, q) { const [a] = e.asks.values(); return a.q.place === q.place && a.q.path === q.path; }
  found(e, at, slow = false) { Object.assign(e, { at, slow, next: this.now() + (slow ? this.slow : EVERY[e.call]) }); }

  // The folders to watch, when they're others than before. One that didn't answer isn't: it would hold up the reader. One
  // that's switched off isn't either: a phone would hear that something happens in it.
  told() {
    const all = new Map();
    for (const e of this.entries()) { e.key = null; if (e.at && !e.slow && !e.shut) { const w = e.call === "file" ? { ws: e.ws, at: above(e.at), name: e.at.slice(e.at.lastIndexOf("/") + 1) } : { ws: e.ws, at: e.at }; e.key = JSON.stringify(w); all.set(e.key, { key: e.key, ...w }); } }
    const text = JSON.stringify([...all.keys()].sort());
    if (text === this.watched) return;
    this.watched = text;
    this.watch([...all.values()]);
  }
  *entries() { for (const calls of this.lines.values()) yield* calls.values(); }

  closed(e) { e.shut = e.at !== null && this.may(e.ws, e.at) === false; return e.shut; }
  // Something was switched off or on: all that's open is looked at again.
  again() {
    for (const e of this.entries()) { this.closed(e); if (!e.slow) e.next = 0; }
    this.told();
  }

  // Something was saved in a watched folder.
  saved(key) {
    const now = this.now(), hit = [...this.entries()].filter((e) => e.key === key && !this.closed(e));
    for (const e of hit) {
      if (e.call === "file") { e.next = now; continue; }
      this.nudge(e.ws);
      e.next = Math.min(e.next, now + SOON);
    }
    if (hit.some((e) => e.call === "file")) this.tick();
  }

  tick() {
    for (const [line, calls] of this.lines) {
      for (const [call, e] of calls) if (line.over || line.follows?.get(call)?.key !== e.ws) calls.delete(call);
      if (!calls.size) this.lines.delete(line);
    }
    this.told();
    if (!this.lines.size) { clearInterval(this.timer); this.timer = null; return; }
    // What two lines have open is asked once.
    const now = this.now(), asked = new Map();
    for (const e of this.entries()) {
      if (e.busy || (e.next > now && e.next - now <= this.slow)) continue; // further away than that: the clock was put back
      e.busy = true;
      this.one(e, asked).catch((x) => this.log("following files:", x?.word ?? x?.name)).finally(() => { e.busy = false; });
    }
  }
  async one(e, asked) {
    this.found(e, e.at);
    for (const a of [...e.asks.values()]) {
      const known = typeof a.word === "number" || !/^\{/.test(a.word) ? { since: a.word } : {}, key = JSON.stringify([e.call, e.ws, a.q, known]);
      if (!asked.has(key)) asked.set(key, this.look(e.call, e.ws, { ...a.q, ...known }).catch((x) => ({ error: x?.word ?? "failed" })));
      const r = await asked.get(key), was = a.word;
      if (r === null || ["busy", "failed", "changed"].includes(r.error)) continue;
      if (r.ok?.state === "slow") { this.found(e, e.at, true); break; }
      const word = r.error ?? wordOf(r.ok);
      if (r.at) Object.assign(e, { at: r.at, shut: false }); else this.closed(e);
      if (word === was || a.word !== was) continue; // the phone asked meanwhile
      a.word = word;
      this.nudge(e.ws);
    }
    this.told();
  }

  // Switched off, or nothing is there any more.
  drop(ws) { for (const calls of this.lines.values()) for (const [call, e] of calls) if (e.ws === ws) calls.delete(call); this.told(); }
  stop() { clearInterval(this.timer); this.timer = null; this.lines.clear(); this.told(); }
}
