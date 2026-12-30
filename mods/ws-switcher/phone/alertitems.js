// Everything a phone may ring for, as items (alertfacts.js says what one is): agents that ask or stopped with an error, specs and
// decisions to answer, runs that failed or need the person, and agents that have been done for a minute while nobody looked.
// One rule with Needs you: it's all taken from needs.js, so what's in a workspace that's off or was closed in the bell isn't here.
// Only when an agent counts as done is told apart here, because Needs you shows that at once and a phone rings for it later.
// What's put away in Needs you is apart too (hidden): it's sent to no phone, but what rang for it is kept, so that one the person
// brings back stands again without ringing. `anew`: when a Not now on it ended because it changed, then it rings once more.
// What an always-on agent or the assistant marks as needing the person (kind "agents") isn't in Needs you's rows: it comes from
// alwaysreads.js, by the fence and the rules of the pages that show it. `rests`: it's outside the agent's hours. A question of a task's
// agent is one thing with what that agent's own terminal asks: `with` has the keys that one has (alertfacts.js rings for one of them).
// What came of its run is one thing with that agent being done: `ends` says which turn of it that is.
//
// It's asked right before each message is sealed, so nothing in it is waited for. The only things remembered are who started whom
// and which helpers were at work at the last look, because an ended terminal says neither.

import * as F from "../specfacts.js";
import { short } from "./alertseal.js";
import { startOf } from "../phonestartfacts.js";
import { taskLabel } from "../assistfacts.js";
import { endOf } from "./alertfacts.js";

const MINUTE = 60000;  // done for this long, and nobody looked
const EARLY = 10000;   // one that a phone started may be taken away again for so long (start.js): that phone hears of it by itself
const STEPS = 20;      // up from a helper to those that started it
const QUESTIONS = 50;  // of one spec
const FAILED = ["failed", "check_failed", "timed_out", "no_outcome"], ASKS = ["needs_you", "needs_auth", "waiting"]; // "missed": nothing ran and nothing failed

const isAgent = (t) => Boolean(t.status?.state || t.coder);
const atWork = (t) => t.live && ["working", "blocked"].includes(t.status?.state);
const nameOf = (id, made) => `${id} ${made}`;
// The questions of a spec that nobody has answered yet, each by its own words. Their number and the options aren't in it.
const questionsOf = (text) => F.parseSpec(text).open.filter((q) => !q.answer).slice(0, QUESTIONS).map((q) => short(q.text, 8));

export class AlertItems {
  // always: alwaysreads.js, or null where there's none.
  constructor({ reads, always = null }) { Object.assign(this, { reads, always, up: new Map(), busy: new Map() }); }

  // on: the workspaces that are on, as gate.look() says at this moment; now: ms. Answers { items, hidden, unread, again }. unread: the
  // workspaces whose specs and decisions aren't known now. again: when the next agent will have been done for a minute, or
  // is no longer one that has just started, or null.
  items(on, now) {
    const { needs, papers, sessions } = this.reads, { waits, finished, off } = needs.waiting(on), { ran, runs, off: offBell } = needs.bell(on, waits);
    const names = new Map(on.map((w) => [w.id, w.name])), records = new Map(on.flatMap((w) => (sessions.by.get(w.id) ?? []).map((r) => [nameOf(r.id, r.made), r])));
    const item = (kind, what, is, x, more) => ({ key: `${what} ${x.ws}/${x.id}`, kind, what, is, ws: x.ws, place: names.get(x.ws), name: x.title, since: x.since ?? null, turn: 0, sign: null, ...more });
    const items = [], hidden = [];
    let early = null;
    const anew = (ws, key) => { const at = needs.away.anew(ws, key); return at === null ? {} : { anew: at }; };
    const paper = (x) => {
      const more = anew(x.ws, `${x.kind === "decision" ? "decision" : "spec"}:${x.id}`);
      if (x.kind === "questions") return item("specs", "spec", "questions", x, { count: x.n, to: { kind: "round", ws: x.ws, item: x.id }, qs: this.questions(on, x), ...more });
      return item("specs", x.kind, "accept", x, { to: { kind: "item", of: x.kind, ws: x.ws, item: x.id }, sign: x.since == null ? null : String(x.since), ...more });
    };
    const run = (x) => {
      const is = FAILED.includes(x.status) ? "failed" : ASKS.includes(x.status) ? "asks" : null;
      return is ? item("runs", "run", is, { ...x, title: x.name }, { ...this.ofRun(x), to: x.status === "waiting" ? { kind: "allow", ws: x.ws, name: x.name } : x.runId ? { kind: "run", ws: x.ws, run: x.runId } : { kind: "needs" }, ...(x.thing && anew(x.ws, x.thing)) }) : null;
    };
    for (const x of waits) {
      if (x.kind === "agent" && this.isEarly(x, now)) early = Math.min(early ?? Infinity, x.made + EARLY);
      else if (x.kind === "agent") { const r = records.get(nameOf(x.id, x.made)), is = r?.state === "error" ? "failed" : r?.state === "asks" || x.ask ? "asks" : null; if (is && r) items.push(this.agent(item, "asks", is, x, r, is === "failed" ? String(r.since) : null, r.ask === "trust")); }
      else items.push(paper(x));
    }
    // An agent's one-time read, under the switch for questions. No word of what it would read is in it.
    for (const r of this.reads.shows?.list(on) ?? []) if (r.state === "pending") items.push(item("asks", "agent", "asks", { ws: r.ws, id: r.id, title: this.reads.shows.who(r), since: r.at }, { key: `read ${r.ws}/${r.id}`, to: { kind: "read", ws: r.ws, read: r.id } }));
    for (const x of off) hidden.push(paper(x));
    for (const x of ran) { const one = run(x); if (one) items.push(one); }
    for (const x of offBell.ran) { const one = run(x); if (one) hidden.push(one); }
    const { done, again } = this.done(on, now, finished, ran, runs);
    for (const [x, r] of done) items.push(this.agent(item, "done", "done", x, r, String(r.turn)));
    items.push(...this.agents(on, now));
    return { items, hidden, unread: on.filter((w) => !papers.isRead(w.id)).map((w) => w.id), again: early === null ? again : Math.min(early, again ?? Infinity) };
  }
  // Its place is the workspace where the agent is kept, also for a task of another one: a locked phone shows that and the agent's name.
  // The sign has the agent's own name of a thing in it, so it's kept as a hash.
  agents(on, now) {
    const names = new Map(on.map((w) => [w.id, w.name]));
    return (this.always?.rings(on, now) ?? []).map((x) => ({ x, by: x.asks ? this.asker(x, now) : null, ends: x.ends ? this.ender(x) : null })).filter(({ by }) => !by?.over).map(({ x: { a, what, id, title, sign, since, rests }, by, ends }) => ({
      key: `${what === "task" ? "task" : "always"} ${a.ws}/${a.id}/${a.gen}/${id}`, kind: "agents", what, is: "needs", ws: a.ws, place: names.get(a.ws), name: a.name, title, since, turn: 0, sign: short(sign, 11),
      to: what === "task" ? { kind: "task", id } : { kind: "finding", ws: a.ws, agent: a.id, id }, ...(rests && { rests }), ...(by && { with: by.keys }), ...(ends && { ends }),
    }));
  }
  // The terminal of a task's agent, or null: it isn't there, or its address is another one's by now.
  taskAt({ a, id }, address) {
    const t = this.reads.engine.terminals.get(address), its = t?.labels?.["ws.task"];
    return !t || (its && its !== taskLabel(a, id)) ? null : t;
  }
  // Whose question a task has: { keys } of what its terminal asks, or { over }: it asks nothing any more, so it was answered, and the
  // task says so in a moment, or a phone just started it and hears by itself. null: that terminal isn't there.
  asker({ a, id, asks }, now) {
    const t = this.taskAt({ a, id }, asks);
    if (!t) return null;
    const over = t.live && ((t.status?.state && t.status.state !== "blocked") || this.isEarly(t, now));
    return over ? { over } : { keys: ["agent", "trust"].map((k) => `${k} ${nameOf(t.id, t.made)}`) };
  }
  // The turn a task's run came to the person with. Its agent may still be at work in it (its card is in Review before it stops), and the
  // engine counts a turn when it ends. null: it isn't there, or went on since, and then nobody can say.
  ender({ a, id, ends, since }) {
    const t = this.taskAt({ a, id }, ends);
    return !t?.live || (t.at ?? t.made) > (since ?? 0) ? null : endOf(`agent ${nameOf(t.id, t.made)}`, t.turn + (atWork(t) ? 1 : 0));
  }
  // What no watch tells of: any of it is another one, its hours began or a snooze ended, or a folder has to be looked at (know()).
  stamp(on, now) { return this.always ? short(JSON.stringify([this.agents(on, now).map((x) => [x.key, x.sign, x.rests === true]), this.always.unknown(on)]), 16) : ""; }
  // Until it's known whose the folders are that a task or a source names.
  async know(on) { await this.always?.know(on); }
  isEarly(x, now) { return Boolean(startOf(this.reads.engine.terminals.get(x.id)?.labels)) && now >= x.made && now - x.made < EARLY; }

  // trust: it asks whether to trust its folder. That's a thing of its own, or a phone would keep its words under the next question.
  // stamp: all the engine says of its question, and how often it said that one is asked. The same again: there's nothing new to read on its screen (alerts.js).
  agent(item, kind, is, x, r, sign, trust = false) {
    return item(kind, "agent", is, { ...x, since: x.since ?? r.since }, { key: `${trust ? "trust" : "agent"} ${nameOf(x.id, x.made)}`, ...(trust && { trust }), to: { kind: "session", ws: x.ws, session: x.id, made: x.made }, turn: r.turn, sign, stamp: JSON.stringify([r.state, r.ask, r.line, r.since, r.turn, this.reads.engine.questions(x.id)]) });
  }
  // A run that's kept from starting by the same thing as the time before (its check fails again, nobody allowed it yet) is logged
  // anew each time, with `times` one higher, and it's one alert: its key is the automation's, and its sign is when the first of them
  // was (none when an older runner didn't write that down): after it was well for a while it's another one, whoever saw that.
  // What waits to be allowed counts from when it was asked about, so coming due later doesn't ring again. Any other run
  // has an id of its own.
  ofRun(x) {
    return x.times === null ? { key: `run ${x.key}`, sign: x.status } : { key: `run ${x.ws}/${x.name}`, sign: x.first == null ? null : `${x.status} ${x.first}` };
  }
  // null: its file can't be read now, which says nothing of what's asked in it.
  questions(on, x) {
    const s = this.reads.papers.of(on.find((w) => w.id === x.ws)).specs.find((s) => s.r.id === x.id);
    return s?.file ? this.reads.needs.file(s.file, questionsOf) : null;
  }

  // --- agents that are done ---

  // The finished ones, and those that never had anybody look: with the window closed no session gets the label herdr.seen, and
  // without it one reads as idle. Not one that a run's row stands for, nor one that an agent started.
  done(on, now, finished, ran, runs) {
    const { needs, sessions, engine } = this.reads, { dismissed } = needs.store(), told = new Set(finished.map((x) => nameOf(x.id, x.made))), all = this.family(engine.terminals);
    const busy = new Map(), done = [];
    let again = null;
    for (const w of on) for (const r of sessions.by.get(w.id) ?? []) {
      const t = engine.terminals.get(r.id);
      if (!t?.live || t.made !== r.made) continue;
      if (!told.has(nameOf(r.id, r.made)) && !(r.state === "idle" && r.turn > 0 && r.seen === null && t.labels["herdr.seen"] === undefined && !this.closed(dismissed, `agent:${r.id}`, ":done", r.since))) continue;
      const mine = runs.filter((x) => x.terminal === r.id);
      if (ran.some((x) => x.terminal === r.id) || mine.some((x) => this.closed(dismissed, `run:${x.id}`, "", r.since))) continue;
      if (!mine.length && this.isHelper(t)) continue;
      const from = this.since(r, all.get(r.id) ?? [], busy, now);
      if (from === null) continue;
      const due = Math.min(from, now) + MINUTE; // a time to come is from before the clock went back
      if (due <= now) done.push([{ ws: w.id, id: r.id, made: r.made, title: r.name, since: from }, r]); else again = Math.min(again ?? due, due);
    }
    this.busy = busy;
    return { done, again };
  }
  // Closed in the bell since then, under a key with this beginning and end.
  closed(dismissed, from, end, since) { return Object.entries(dismissed).some(([k, at]) => (k === from || k.startsWith(`${from}:`)) && k.endsWith(end) && at >= (since ?? 0)); }

  // Whether an agent started it. A shell that's still there is the person's own; one that's gone was somebody's who isn't known.
  isHelper(t) { const from = t.parent ? this.reads.engine.terminals.get(t.parent) : null; return Boolean(t.parent) && (!from?.live || isAgent(from)); }

  // Whom each terminal started, and whom those did, also through one that's gone. Another machine's ("name/t7") aren't this Mac's.
  family(terminals) {
    const mine = [...terminals.values()].filter((t) => !t.id.includes("/")), up = new Map(), all = new Map();
    for (const t of mine) this.up.set(t.id, t.parent);
    for (const t of mine) {
      const over = new Set([t.id]);
      for (let id = t.id; this.up.has(id) && over.size <= STEPS; ) {
        const from = this.up.get(id);
        up.set(id, from);
        if (!from || over.has(from)) break;
        over.add(from);
        all.set(from, [...(all.get(from) ?? []), t]);
        id = from;
      }
    }
    this.up = up; // what no terminal that's there leads to is forgotten
    return all;
  }
  // Since when it's done: since it stopped, or since the last of its helpers did. null: one is still at work, or asks.
  since(r, helpers, busy, now) {
    const key = nameOf(r.id, r.made), at = helpers.filter(atWork).map((t) => nameOf(t.id, t.made));
    if (at.length) { busy.set(key, { at }); return null; }
    const last = this.busy.get(key), here = new Map(helpers.filter((t) => t.live).map((t) => [nameOf(t.id, t.made), t.at ?? 0]));
    // One that ended at its work doesn't say when: that was between the last look and this one.
    const ended = last?.at?.some((k) => !here.has(k)) ? now : last?.ended ?? 0;
    if (ended) busy.set(key, { ended });
    return Math.max(r.since ?? 0, ended, ...here.values());
  }
}
