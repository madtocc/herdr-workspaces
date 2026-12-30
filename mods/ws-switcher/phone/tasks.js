// The assistant's tasks and the other always-on agents on a phone: the calls. What's in an answer is alwaysreads.js', a press
// counts by does.js, and what it may do is the Mac's own rule (assistfacts.js, alwaysacts.js).
//
//   tasks { shown?, follow? }                      the assistant, its groups and its rows
//   task { task, follow? }                         one, whole
//   task_do { task, rev, act, do, … }              done, away, back, undo; place { ws, project? }; reply { key, text, was }; take
//                                                  { key }; keep { key, text }; and seen, which is no press
//   always { ws, follow? }                         a workspace's other always-on agents, with what they found
//   always_do { ws, agent, gen, act, do, … }       handled { finding, rev }; snooze { finding, rev, until }; check; pause; resume
//                                                  { watch? }; and seen, visit { findings }, which are no presses
//
// A press is written under the workspace's lock, onto the very text that was read under it. Between the two, with nothing waited
// for, it's looked at once more whether this phone may still do it, and only then the press is on the disk (run.begin). A task that stays on
// the Mac is answered as one that never was.

import fs from "node:fs";
import { execFile } from "node:child_process";
import { AssistFiles } from "../assistfiles.js";
import { REPLY_TEXT_MAX, TASK_DOES, TASK_BACK, tasksPath, pressed, place, putRow, putAside, seenRow, replyAs, replyText } from "../assistfacts.js";
import { ROOT, agentsPath, parseAgentsFile, statePath, parseState, runsChecks, watchState } from "../alwaysfacts.js";
import { act as acts, locked, mayCheck } from "../alwaysacts.js";
import { darkOf, darkFinding } from "../alwaysphone.js";
import { Asker } from "../phoneasks.js";
import { AlwaysReads } from "./alwaysreads.js";
import { filesOf, writtenAt, lives } from "./askfiles.js";
import { sumOf } from "./presses.js";
import { write } from "./book.js";
import { no as stop } from "./homes.js";

const TRIES = 3;             // of a write whose file moved meanwhile, each with the same rev
const TAKEN = 60000;         // until then an ask has to be taken, or nobody takes it any more
const LAST = 180000;         // and until then it has to have begun
const no = (why, more) => ({ is: "no", why, ...more });
const halt = (why, text = why) => Object.assign(new Error(text), { why });
const str = (v) => (typeof v === "string" ? v : "");
const own = (o, k) => (typeof k === "string" && Object.hasOwn(o ?? {}, k) ? o[k] : null);

const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };
const exec = (cmd, args, { timeout = 20000 } = {}) => new Promise((done) => execFile(cmd, args, { timeout }, (e, stdout, stderr) => done({ code: e ? (Number.isInteger(e.code) ? e.code : 1) : 0, stdout, stderr })));

// What each press on a task does: fn({ file, row, body, ask, places, now }) → what editTasks() takes, or an error with why. made(row, by, sum):
// whether a task looks as this press leaves it.
const simple = (fn) => ({ file, row, now }) => { try { return { file: fn(file, row, now) }; } catch (e) { throw halt("state", e.message); } };
const TASK = {
  done: { what: "task-done", fn: simple(TASK_DOES["task-done"]), made: (r) => r.state === "done" },
  away: { what: "task-away", fn: ({ file, row, body, now }) => { try { return putAside(file, row, body, now); } catch (e) { throw halt("state", e.message); } }, made: (r) => r.state === "away" },
  back: { what: "task-back", fn: simple(TASK_BACK["task-back"]), made: (r) => r.state !== "done" },
  undo: { what: "task-undo", fn: simple(TASK_BACK["task-undo"]), made: (r) => r.state !== "away" },
  place: {
    what: "task-place", made: (r, b, sum) => r.ws === b.ws && sum(r.project ?? null) === b.project,
    fn: ({ file, row, ask, places, now }) => {
      const at = places.find((p) => p.ws === ask.ws), project = ask.project == null ? null : at?.projects.find((p) => p.key === ask.project);
      if (!at || project === undefined) throw halt("place");
      return simple((f, r) => putRow(f, place(r, { ws: at.ws, project: project?.folder ?? null }, now)))({ file, row, now });
    },
  },
};
const answers = (asks) => ({ what: "task-reply", reply: true, fn: ({ file, row, body, ask }) => {
  if (!body?.reply) throw halt(body ? "state" : "busy");
  const reply = replyAs(body.reply, asks(ask));
  if (!reply) throw halt("changed");
  return { file: putRow(file, { ...row, body: row.body + 1 }), bodies: { [row.id]: { ...body, reply } } };
} });
Object.assign(TASK, { reply: answers(({ key, text, was }) => ({ key, text, was })), take: answers(({ key }) => ({ take: key })), keep: answers(({ key, text }) => ({ keep: key, text })) });

const AGENT = { handled: "found-handled", snooze: "found-snooze", pause: "agent-pause", resume: "agent-resume" };

export class Tasks {
  // does: does.js. every, taken: how often an ask is looked at, and how long it may wait, for a test.
  constructor({ reads, does, home, taken = TAKEN, every = 200, log = () => {} }) {
    Object.assign(this, { reads, does, home, taken, every, log, gate: reads.gate, from: new AlwaysReads({ reads, home, log }) });
    const follows = { what: "always" };
    this.gate.add("tasks", "all", async (_p, { shown, follow }) => { await this.from.settle(); if (follow === true) this.from.begin(); return this.from.tasksNow(shown && typeof shown === "object" ? shown : {}); }, null, false, follows)
      .add("task", "all", async (_p, { task, follow }) => {
        await this.from.settle();
        if (!this.from.who().a) throw stop("not_there");
        if (follow === true) this.from.begin();
        return this.from.taskNow(task) ?? { is: "gone" };
      }, null, false, follows)
      .add("task_do", "all", (p, a) => this.task(p, a), null, false, null, true)
      .add("always", "one", async (_p, { ws, follow }) => { await this.from.settle(ws); if (follow === true) this.from.begin(); this.gate.ws(ws); return this.from.alwaysNow(ws); }, null, false, follows)
      .add("always_do", "one", (p, a) => this.agent(p, a), null, false, null, true);
    does.kind("task", { judge: (x) => this.judgeTask(x), tells: (x) => this.taskIn(x, "task"), nows: (x) => this.taskIn(x, "now") })
      .kind("agent", { judge: (x) => this.judgeAgent(x), tells: (x) => this.agentIn(x, "agent"), nows: (x) => this.agentIn(x, "now") })
      .kind("agent-check", { judge: (x) => this.judgeCheck(x), tells: (x) => this.agentIn(x, "agent"), nows: (x) => this.agentIn(x, "now"), off: "automations", over: (x) => x.by && this.asker(x).clear(x) });
  }
  look() { this.from.look(); }

  // The files, as the Mac's own rules write them. before(): right ahead of the write of this one file, with its text looked at before and after.
  io(file = null, before = () => {}) {
    const same = (f, text) => { if (read(f) !== (text ?? null)) throw halt("moved"); };
    return {
      home: () => this.home, exec, read: async (f) => read(f), readTextFile: async (f) => read(f) ?? Promise.reject(new Error("none")),
      writeTextFile: async (f, text, was) => { same(f, was); if (f === file) { before(); same(f, was); } write(f, text); },
    };
  }
  // fn() until its file didn't move under it.
  async tries(fn) {
    for (let i = 1; ; i++) try { return await fn(); } catch (e) {
      if (e?.why === "moved" && i < TRIES) continue;
      if (e?.why === "moved") return no("busy");
      if (e?.why) return no(e.why, e.why === "damaged" ? { said: str(e.message).slice(0, 300) } : {});
      throw e;
    }
  }

  // --- a task ---

  async task(phone, { task, rev, act, do: word, ws, project, key, text, was }) {
    await this.from.settle();
    const { a } = this.from.who(), id = str(task).slice(0, 200);
    if (!a) throw stop("not_there");
    if (word === "seen") return this.seen(a, id);
    const its = own(TASK, word), ask = { task: id, rev, do: word, ws, project, key, text, was };
    if (!its) return no("state");
    return this.does.once({ phone, ws: a.ws, what: "task", act, asked: ask }, (run) => {
      run.entry.of = { agent: a.id, gen: a.gen, task: id };
      if (its.reply && (typeof key !== "string" || (word !== "take" && typeof text !== "string") || (word === "reply" && typeof was !== "string"))) return no("text");
      if (its.reply && str(text).length > REPLY_TEXT_MAX) return no("long");
      return this.writes(run, a, its, ask);
    });
  }
  writes(run, a, its, ask) {
    let begun = false, begin = () => {};
    const files = new AssistFiles(this.io(tasksPath(this.home, a), () => begin())), { act } = run.entry;
    return this.tries(async () => {
      await files.editTasks(a, async (file) => {
        const row = own(file.tasks, ask.task), body = row && (its.reply || ask.do === "away") ? (await files.bodies(a, [row]))[row.id] ?? null : null;
        const w = this.still(a, row), now = Date.now();
        if (!its.reply && pressed(file, ask.task, ask.rev).stale) throw halt("changed");
        const out = its.fn({ file, row, body, ask, places: this.from.places(w), now });
        const sum = (t) => sumOf([act, t]), by = { agent: a.id, gen: a.gen, task: row.id, rev: row.rev, do: ask.do, ...(ask.do === "place" && { ws: ask.ws, project: sum(out.file.tasks[row.id].project ?? null) }), ...(its.reply && { was: sum(replyText(body.reply)), text: sum(replyText(out.bodies[row.id].reply)) }) };
        begin = () => {
          this.still(a, row);
          if (begun) return;
          run.begin({ look: { what: its.what, on: short60(row.title), ...(ask.do === "place" && { how: w.defs.find((d) => d.id === ask.ws)?.name ?? ask.ws }) }, by });
          begun = true;
        };
        return out;
      });
      return { is: "in" };
    });
  }
  // Whether the assistant's workspace is on, and the task isn't one that stays on the Mac: as it is at this moment.
  still(a, row) {
    const w = this.from.world();
    if (!w.on(a.ws)) throw stop("not_there");
    if (!row || darkOf(row, w, this.from.who(w.look).a ?? a)) throw halt("gone");
    return w;
  }
  // Looked at: no press, so it counts as often as it's said.
  seen(a, id) {
    let row = null;
    const files = new AssistFiles(this.io(tasksPath(this.home, a), () => this.still(a, row)));
    return this.tries(async () => {
      await files.editTasks(a, async (file) => { row = own(file.tasks, id); this.still(a, row); const next = seenRow(row); return next ? { file: putRow(file, next) } : null; });
      return { is: "in" };
    });
  }
  judgeTask({ act, ws, by: b }) {
    const a = { ws, id: b.agent, gen: b.gen }, file = this.from.tasks(a), r = own(file.tasks, b.task);
    if (file.corrupt || !r) return { is: "unsure" };
    if (b.text) {
      const reply = this.from.body(a, r)?.reply, is = reply ? sumOf([act, replyText(reply)]) : null;
      return { is: is === b.text ? "in" : is === b.was ? "never" : "unsure" };
    }
    return { is: r.rev === b.rev ? "never" : r.rev === b.rev + 1 && TASK[b.do]?.made(r, b, (v) => sumOf([act, v])) ? "in" : "unsure" };
  }
  // The task a press was about, as it is by now and as far as a phone may have it.
  async taskIn(x, as) {
    const b = x.by ?? x.of, none = as === "now" && x.why === "changed" ? { now: null } : {};
    if (!b || (as === "now" && x.why === "gone")) return none;
    await this.from.settle();
    const { a } = this.from.who(), t = a?.ws === x.ws && a.id === b.agent && a.gen === b.gen ? this.from.taskNow(b.task) : null;
    return t ? { [as]: t } : none;
  }

  // --- another always-on agent ---

  async agent(phone, { ws, agent, gen, act, do: word, finding, findings, rev, until, watch }) {
    await this.from.settle(ws);
    const id = str(agent).slice(0, 200), ask = { agent: id, gen, do: word, finding, rev, until, watch };
    if (word === "seen" || word === "visit") return this.looked(ws, id, gen, word, findings);
    if (word === "check") return this.does.once({ phone, ws, what: "agent-check", act, asked: ask }, (run) => { run.entry.of = { agent: id, gen }; return this.check(run, ws, id, gen); });
    if (!own(AGENT, word)) return no("state");
    return this.does.once({ phone, ws, what: "agent", act, asked: ask }, (run) => { run.entry.of = { agent: id, gen }; return this.changes(run, ws, ask); });
  }
  // The agent with this number, as its file has it now: one made anew under the name is another.
  agentAt(ws, id, gen) {
    if (!this.gate.look().on.some((d) => d.id === ws)) throw stop("not_there");
    const file = parseAgentsFile(read(agentsPath(this.home, ws)));
    if (file.corrupt) throw halt("damaged", "Its agents file is damaged; it was left as it is");
    const a = file.agents.find((x) => x.id === id && x.gen === gen);
    if (!a) throw halt("gone");
    return { ...a, ws };
  }
  changes(run, ws, ask) {
    const find = ask.do === "handled" || ask.do === "snooze", now = Date.now();
    let begun = false, name = "";
    const begin = () => {
      const a = this.agentAt(ws, ask.agent, ask.gen);
      if (find) this.finding(a, ask.finding);
      if (begun) return;
      run.begin({ look: { what: AGENT[ask.do], on: name }, by: { agent: a.id, gen: a.gen, do: ask.do, ...(find && { finding: ask.finding, now }), ...(ask.watch != null && { watch: str(ask.watch) }) } });
      begun = true;
    };
    const io = this.io(find ? statePath(this.home, { ws, id: ask.agent }) : agentsPath(this.home, ws), begin);
    return this.tries(() => locked(io, ws, async () => {
      const a = this.agentAt(ws, ask.agent, ask.gen);
      name = a.name;
      if (!runsChecks(a)) return no("setup");
      if (find) {
        this.finding(a, ask.finding);
        if (ask.rev !== null && !Number.isFinite(ask.rev)) return no("changed");
        await acts(io, { action: ask.do, ws, agent: a.id, finding: ask.finding, rev: ask.rev, until: ask.until }, now);
      } else {
        const all = a.watches ?? [], w = ask.watch == null ? null : all.find((x) => x.id === ask.watch), is = (x) => watchState(x, now);
        if (ask.do === "resume" && ((w && is(w) === "expired") || (all.length && all.every((x) => is(x) === "expired")))) return no("ended");
        if (ask.watch != null && !w) return no("gone");
        const paused = ask.do === "pause", so = Boolean(a.paused) === paused && (paused || !w || is(w) === "active");
        if (!so) await acts(io, { action: "pause", ws, agent: a.id, paused, watch: ask.watch }, now);
      }
      return { is: "in" };
    }));
  }
  finding(a, id) {
    const st = parseState(read(statePath(this.home, a))), f = st.corrupt ? null : own(st.findings, id);
    if (st.corrupt) throw halt("damaged", "Its saved report is damaged: nothing was changed");
    if (!f || st.gen !== a.gen || darkFinding(f, a, this.from.world())) throw halt("gone");
    return f;
  }
  looked(ws, id, gen, action, findings) {
    const io = this.io(statePath(this.home, { ws, id }), () => this.agentAt(ws, id, gen));
    return this.tries(() => locked(io, ws, async () => {
      this.agentAt(ws, id, gen);
      await acts(io, { action, ws, agent: id, findings: (Array.isArray(findings) ? findings : []).filter((x) => typeof x === "string").slice(0, 500) });
      return { is: "in" };
    }));
  }
  judgeAgent({ ws, by: b }) {
    const a = this.from.agents(ws).agents.find((x) => x.id === b.agent && x.gen === b.gen);
    if (!a) return { is: "unsure" };
    const f = b.finding ? own(this.from.state({ ...a, ws })?.findings, b.finding) : null, w = b.watch ? (a.watches ?? []).find((x) => x.id === b.watch) : null;
    const so = { pause: () => a.paused === true, resume: () => !a.paused && (!w || !["paused", "stopped"].includes(w.state)), handled: () => Boolean(f?.handled), snooze: () => f?.snoozed?.at === b.now }[b.do];
    return { is: so?.() ? "in" : "never" };
  }
  async agentIn(x, as) {
    const b = x.by ?? x.of, none = as === "now" && x.why === "changed" ? { now: null } : {};
    if (!b || (as === "now" && x.why === "gone")) return none;
    await this.from.settle(x.ws);
    const a = this.from.agentNow(x.ws, b.agent, b.gen);
    return a ? { [as]: a } : none;
  }

  // --- Check now, which whoever runs the checks takes ---

  asker({ ws, by }) {
    const { needs, sessions } = this.reads;
    return new Asker({ ...filesOf(`${this.home}/${ROOT}/${ws}/${by.agent}/.phone-in`), every: this.every, lives: (who) => lives(who, { needs, sessions, home: this.home }) });
  }
  async check(run, ws, id, gen) {
    if (this.reads.features().automations === false) return no("off", { off: "automations" });
    let a;
    try { a = this.agentAt(ws, id, gen); mayCheck(a); } catch (e) { if (e.why) return no(e.why, e.why === "damaged" ? { said: e.message } : {}); throw e; }
    if (this.from.runner().by === "nobody") return no("nobody");
    run.begin({ look: { what: "agent-check", on: a.name }, by: { agent: a.id, gen: a.gen, do: "check" } });
    const asker = this.asker(run.entry), its = { phone: run.entry.phone, act: run.entry.act };
    asker.sweep((x) => { const e = this.does.presses.of(x); return Boolean(e && (e.going || e.state === "begun")); }, writtenAt);
    asker.send(its, { do: "agent-check", agent: { ws, id: a.id, gen: a.gen }, last: Date.now() + LAST, asked: {} }, this.taken);
    return ended(await asker.end(its, (step) => run.step(step)));
  }
  judgeCheck(x) {
    const s = this.asker(x).stands({ phone: x.phone, act: x.act });
    return s.is === "waits" || s.is === "running" ? { is: "unsure", later: true } : s.is === "none" ? { is: "never" } : ended(s) ?? { is: "unsure" };
  }
}
const ended = (s) => (s.is === "in" ? { is: "in" } : s.is === "back" ? no("silent") : s.is === "no" ? no(str(s.why) || "busy", typeof s.said === "string" ? { said: s.said.slice(0, 300) } : {}) : null);
const short60 = (t) => { const c = [...str(t)]; return c.length > 60 ? `${c.slice(0, 59).join("")}…` : c.join(""); };
