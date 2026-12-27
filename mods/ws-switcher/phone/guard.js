// Awake with no phone there, for alerts: the engine's connections and the watch on the workspaces stay open, and whoever
// asked for it hears when what waits may have changed. Specs, runs and the bell are alertawake.js'. All else that reads.js has
// sleeps until a phone comes.
//
// The engine tells of every title, and a working agent's turns each second. So of the terminals one word is made: which of
// them ask, stopped with an error, or finished unseen. The same word as before: nothing more is done.

import { passing } from "./engine.js";
import { oneLook } from "./onelook.js";

const TRIES = 20;    // how often it's looked whose a session is before it's left for a second
const LATER = 1000;

// What waits among the terminals, as a word that only counts as the same or another one. Another machine's ("name/t7") aren't
// this Mac's, and one that ended waits for nobody. Behind a gap in what was heard (era) it's another word in any case.
// One without the label herdr.seen never had anybody look. Whoever started a helper is done only once that one stopped, so whether
// a helper is at work counts, and since when it isn't.
// Where it says it is counts too: one that asks may be moved, and a new one is told of before its space is.
// So does how often one said that it asks: a second question straight behind the first changes nothing else.
// Not all of them say that they ask whether to trust their folder (engine.js how()), and Antigravity says for a moment that it has
// nobody signed in (passing()). An agent that has said nothing yet counts too, or nobody would look at its screen (sessions.js looks()).
export function wordOf(engine) {
  const { era, terminals, spaces } = engine, all = [], place = (l) => [l["ws.drawer"], l["ws.run"], l["herdr.space"], (spaces ?? []).some((s) => s.id === l["herdr.space"])];
  for (const t of terminals.values()) {
    if (!t.live || t.id.includes("/")) continue;
    const how = engine.how?.(t) ?? null;
    if (how || (t.coder && !t.status?.state)) all.push(JSON.stringify([t.id, t.made, "begins", how, ...place(t.labels)]));
    if (!t.status?.state) continue;
    const { state, kind, msg } = t.status, seen = t.labels["herdr.seen"];
    if (state === "blocked" || state === "error") all.push(JSON.stringify([t.id, t.made, state, kind, msg, t.turn, t.at, engine.questions(t.id), passing(t), ...place(t.labels)]));
    else if (state !== "working" && (/^\d+$/.test(seen ?? "") ? t.turn > Number(seen) : seen === undefined && t.turn > 0)) all.push(JSON.stringify([t.id, t.made, "finished", t.turn, ...place(t.labels)]));
    if (t.parent) all.push(JSON.stringify([t.id, t.made, "helper", state === "working" || state === "blocked" ? null : t.at]));
  }
  return `${era} ${all.sort().join("\n")}`;
}

export class Guard {
  // said: the word that was told last; null: that the engine isn't running; undefined: nothing yet. empty: the lists of
  // sessions were emptied since they were made. held: a new space waited for the window to say whose it is (places.js).
  constructor(reads) { Object.assign(this, { reads, fn: null, said: undefined, empty: true, held: false, telling: false, later: null }); }
  get on() { return this.fn !== null; }

  // fn(): what waits may have changed, and it's known whose each session is. fn(null): the engine isn't running, so nobody
  // knows what waits, which isn't "nothing". null: off, and with no phone there nothing stays open.
  set(fn) {
    if (this.fn === (fn ?? null)) return;
    const { reads } = this;
    clearTimeout(this.later);
    Object.assign(this, { fn: fn ?? null, said: undefined, empty: true, held: false });
    reads.awake.stop();
    if (!this.on) { if (!reads.on) { reads.papers.stop(); reads.shut(); reads.sessions.forget(); } return; }
    reads.open();
    reads.awake.start();
    reads.homes.look().then(() => reads.moved());
  }

  // The word now, or undefined while the engine hasn't answered yet.
  word() { const { engine } = this.reads; return engine.state === null ? undefined : engine.state === "running" ? wordOf(engine) : null; }
  // Whether nothing has to be done for what the engine just told: no phone is there, and what waits is the same.
  same() { return this.on && !this.reads.on && this.old(this.word()); }
  old(word) { return word === undefined || (word === this.said && !(word !== null && this.empty)); }

  // With no phone there: something may be different.
  heard() {
    if (!this.on || this.reads.on || this.old(this.word())) return;
    if (this.word() === null) return this.tell(null);
    if (this.telling) return; // it asks for the word again at its end
    this.telling = true;
    clearTimeout(this.later);
    this.find().catch((e) => { this.reads.log("what waits:", String(e?.stack ?? e).slice(0, 1000)); return false; }).then((done) => {
      this.telling = false;
      if (!done) this.again();
    });
  }
  // In a second once more, whatever the engine says.
  again() {
    clearTimeout(this.later);
    if (this.on) this.later = setTimeout(() => { if (this.reads.on) return this.after(); this.empty = true; this.heard(); }, LATER);
  }
  // Right after the start no session is in a workspace yet, and a new one's folder has to be looked up first.
  async find() {
    const { reads } = this, { homes, gate, sessions, engine } = reads;
    for (let i = 0; i < TRIES; i++) {
      await homes.settle(() => gate.look().all);
      await engine.known();
      await sessions.see();
      const word = this.word();
      if (!this.on || reads.on || this.old(word)) return true; // a phone that came meanwhile: moved() goes on with it
      if (word === null) { this.tell(null); return true; }
      const done = oneLook(true, () => { // no phone is there, or it had returned above
        if (!homes.known(gate.look().all) || !sessions.seen()) return false;
        reads.tellSessions(true); // nobody is there to be nudged, so it needn't be known which conversations a phone may see
        this.made(word);
        return true;
      });
      if (done) return true;
    }
    return false;
  }
  // With a phone there: reads.js moved() has just made the lists.
  after() {
    if (!this.on) return;
    const word = this.word();
    if (word === null) { if (this.said !== null) this.tell(null); } else if (word !== undefined) this.made(word);
  }
  // The lists were made: it's told when the word is another one, or when a space that waited has its workspace now.
  made(word) {
    const { held } = this;
    Object.assign(this, { empty: false, held: this.reads.sessions.held });
    if (this.held) this.again();
    if (word !== this.said || (held && !this.held)) this.tell(word);
  }
  // The last phone is gone, and the lists with it: they're filled again, and that alone is nothing to tell.
  emptied() { this.empty = true; this.heard(); }

  // The first word waits until the lists were read (alertawake.js). That the engine is gone doesn't.
  tell(word) {
    this.said = word;
    if (word === null || this.reads.awake.open()) this.call();
  }
  // Nothing before the engine has answered: its first word is told then.
  call() {
    const word = this.said;
    if (!this.on || word === undefined) return;
    const failed = (e) => this.reads.log("telling what waits:", String(e?.stack ?? e).slice(0, 1000));
    try { Promise.resolve(word === null ? this.fn(null) : this.fn()).catch(failed); } catch (e) { failed(e); }
  }
}
