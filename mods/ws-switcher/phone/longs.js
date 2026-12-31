// What takes longer than a phone waits, and has to go to its end whatever ends in between: a commit, a push, a merge, a worktree taken away.
// This is the worker's side: it alone starts longjob.js, knows what runs, and says of one that was cut off how it ended.
//
//   longs.kind(what, its)       what: the word a press has in Settings (presses.js RUNS). its: one object that longjob.js has under the same word:
//     { keys(args), steps, caps, run(work), look(work), tells?(end, entry), nows?(end, entry), stands?(end, entry), ended?(end, { ws, dir, entry }) }
//     keys: a list, what only one may work on at a time: git:<the git folder>, pr:<host/owner/name#n>. steps: the words a phone may hear. caps: ms each may take. run, look: in the job (longjob.js Work).
//     tells, nows, stands: fields beside those of end.json (what it has for `in`, for `no` and for `unsure`). ended: what the worker still owes, once.
//   longs.go(run, { ws, keys, job, look, by })   inside does.once(), after the last look and with nothing waited for. job: what it needs, under any
//                             names but v, what, ws, keys, phone, act, at, until and caps: { is, why }, or null: ask the judge.
//                             One of the keys taken: { is: "no", why: "running", now }, and nothing starts
//   longs.busy(key, phone id)   { what, step, since, act? } of what works on that, or null. act only to the phone whose press it is
//   longs.after(ws, keys)       set by worker.js: one has ended, so what was read of these keys is from before. Asked before anybody is told
//   longs.may(ws, place)        remotes.js: the checkout behind a place, or { why: "mac" }
//
// The keys are taken in this program's memory, for only this program starts jobs; at its start it finds those that live by their folders. One
// that was cut off is never done again: longjob.js --look reads how things stand.

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { alive } from "../listen/files.js";
import { keepAwake } from "./awake.js";
import { claim, readJson, writeJson } from "./longjob.js";
import { toolEnv } from "./tools.js";

const UNTIL = 15000;   // ms by this program's clock after which a job that hasn't begun does nothing
const TICK = 1000;     // ms between two looks at one
const AGAIN = 30000;   // ms between two looks at how things stand
const PROGRAM = fileURLToPath(new URL("longjob.js", import.meta.url));
const NAME = /^(p[0-9a-f]{10})-([0-9a-f]{16})$/;
const OURS = ["v", "is", "why", "stands", "late", "card", "facts"]; // of end.json, never beside an answer. stands goes with `unsure` and `late` alone. card, facts: cardowed.js

export class Longs {
  // dir: ~/.herdr/phone. remotes: remotes.js. program, times, keeps: for a test.
  constructor({ gate, does, remotes = null, dir, home, node = process.execPath, program = PROGRAM, times = {}, keeps = keepAwake, log = () => {} }) {
    Object.assign(this, { gate, does, remotes, dir: `${dir}/longs`, phones: dir, home, node, program, times: { until: UNTIL, tick: TICK, again: AGAIN, ...times }, keeps, log, kinds: new Map(), held: new Map(), looks: new Map(), stopped: false });
  }
  may(ws, place) { return this.remotes.may(ws, place); }
  after(_ws, _keys) {}
  kind(what, its) {
    this.kinds.set(what, its);
    const end = (x) => readJson(`${this.at(x)}/end.json`) ?? {}, open = (e) => Object.fromEntries(Object.entries(e).filter(([k]) => !OURS.includes(k)));
    this.does.kind(what, {
      judge: (x) => this.judge(x),
      tells: async (x) => { const e = end(x); return { ...open(e), ...(await its.tells?.(e, x)) }; },
      nows: async (x) => { const e = end(x); return { ...open(e), ...(e.why === "late" && e.stands && { stands: e.stands }), ...(await its.nows?.(e, x)) }; },
      stands: async (x) => { const e = end(x); return { ...(e.stands && { stands: e.stands }), ...(await its.stands?.(e, x)) }; },
    });
    return this;
  }
  at({ phone, act }) { return `${this.dir}/${phone}-${act}`; }

  // At the start, once the kinds are known and before anything is asked: what still runs holds its keys.
  start() {
    let names = [];
    try { names = fs.readdirSync(this.dir); } catch { return; }
    if (!this.does.presses.known()) return this.log("long steps: the presses can't be read, so nothing of them is looked at");
    for (const name of names) {
      const [, phone, act] = NAME.exec(name) ?? [];
      if (!phone) continue;
      const dir = `${this.dir}/${name}`, x = this.does.presses.of({ phone, act }), job = readJson(`${dir}/job.json`), end = readJson(`${dir}/end.json`);
      // Without a press on the disk nothing was started, and with an old one it has nothing to say any more.
      if (!x || !this.kinds.has(x.what)) { this.gone(dir); continue; }
      if (end) { this.owes(end, { ws: x.ws, dir, entry: x }); continue; }
      const o = { keys: job?.keys ?? x.by?.keys ?? [], phone, act, what: x.what, ws: x.ws, dir, since: job?.at ?? x.at, step: null };
      this.take(o);
      this.ends(o, null).then((e) => e && this.over(o, x, e)).catch((e) => this.log("a long step:", e?.name));
    }
  }
  stop() { this.stopped = true; }
  gone(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { this.log("what a long step left:", e?.code); } }

  busy(key, phone) {
    const o = this.held.get(key);
    if (!o) return null;
    return { what: o.what, step: this.stepOf(o.dir)?.step ?? "begins", since: o.since, ...(o.phone === phone && { act: o.act }) };
  }
  stepOf(dir) { return readJson(`${dir}/step`); }

  take(o) { for (const k of o.keys) if (!this.held.has(k)) this.held.set(k, o); }
  free(o) { for (const k of o.keys) if (this.held.get(k) === o) this.held.delete(k); }
  go(run, { ws, keys, job = {}, look, by = {} }) {
    const x = run.entry, its = this.kinds.get(x.what), had = keys.map((k) => this.busy(k, x.phone)).find(Boolean), dir = this.at(x), at = Date.now();
    if (had) return { is: "no", why: "running", now: had };
    const o = { keys, phone: x.phone, act: x.act, what: x.what, ws, dir, since: at, step: null };
    this.take(o);
    try {
      this.gone(dir);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      // until: by the clock of the program that starts it. The phone's own says nothing here.
      writeJson(`${dir}/job.json`, { ...job, v: 1, what: x.what, ws, keys, phone: x.phone, act: x.act, at, until: at + this.times.until, caps: its.caps ?? {} });
      run.begin({ look, by: { job: true, keys, ...by } });
    } catch (e) { this.free(o); this.gone(dir); throw e; }
    // From here on its folder says what became of it.
    const child = this.begins([dir], dir);
    if (child?.pid) this.keeps(child.pid);
    this.gate.nudge("code", ws);
    return this.ends(o, child, run).then((e) => {
      if (!e) return new Promise(() => {}); // this program ends: the next one says it
      this.over(o, x, e);
      return e.is === "in" || e.is === "no" ? { is: e.is, ...(e.why && { why: e.why }) } : null;
    });
  }
  // null: it can't be started at all (no more programs, a full disk). Its folder says what that comes to, so its keys are given back.
  begins(args, dir) {
    let err = null;
    try {
      err = fs.openSync(`${dir}/wrong.log`, "a", 0o600);
      const child = spawn(this.node, [this.program, ...args], { cwd: this.phones, env: toolEnv(this.home, this.phones), detached: true, stdio: ["ignore", "ignore", err] });
      child.on("error", (e) => this.log("a long step:", e?.code));
      child.unref();
      return child;
    } catch (e) { this.log("a long step can't be started:", e?.code ?? e?.name); return null; }
    finally { if (err !== null) fs.closeSync(err); }
  }

  // Until it has ended: end.json, or { is: "never" | "unsure" }. null: this program ends first.
  async ends(o, child, run = null) {
    let gone = !child, wake = () => {};
    const left = () => { gone = true; wake(); };
    child?.once("exit", left).once("error", left);
    while (!this.stopped) {
      const s = gone ? this.state(o.dir) : readJson(`${o.dir}/end.json`), step = this.stepOf(o.dir)?.step ?? null;
      if (s && !s.later) return s;
      if (step && step !== o.step) { o.step = step; run?.step(step); this.gate.nudge("code", o.ws); }
      const was = gone;
      await new Promise((r) => { const t = setTimeout(r, this.times.tick); t.unref?.(); wake = () => { clearTimeout(t); r(); }; if (gone !== was) wake(); });
    }
    return null;
  }
  over(o, x, e) {
    this.free(o);
    this.looks.delete(o.dir);
    if (!x.going && x.state === "begun") { this.does.presses.settle(x); this.does.over(x); }
    this.owes(e, { ws: o.ws, dir: o.dir, entry: x });
    try { this.after(o.ws, o.keys); } catch (err) { this.log("after a long step:", err?.name); }
    this.gate.nudge("code", o.ws);
  }
  // Once for each end, and again after a start: whoever owes something writes into end.json that it's done.
  owes(end, about) { Promise.resolve().then(() => this.kinds.get(about.entry.what)?.ended?.(end, about)).catch((e) => this.log("after a long step:", String(e?.message ?? e))); }

  // --- one that was cut off ---

  // How one stands by its folder: end.json, { is: "never" }, { is: "unsure" } or { later: true }.
  state(dir) {
    const end = readJson(`${dir}/end.json`);
    if (end) return end;
    let run = readJson(`${dir}/run.json`);
    // Nobody has it. Who has it now is this program, so a job that comes late does nothing.
    if (!run) try { if (claim(dir, "judge")) return { is: "never" }; run = readJson(`${dir}/run.json`); } catch { return { is: "unsure" }; }
    if (run?.by === "judge") return { is: "never" };
    const own = (p) => p && alive({ pid: p.pid, started: p.start });
    if (!run || own(run) || own(run.child)) return { later: true };
    // It may have ended between the two looks.
    return readJson(`${dir}/end.json`) ?? (this.look(dir), { later: true });
  }
  // The same program once more, only reading. One at a time, and each half minute while it can't tell yet.
  look(dir) {
    const l = this.looks.get(dir) ?? { first: Date.now(), last: -Infinity, runs: false }, now = Date.now();
    this.looks.set(dir, l);
    if (l.runs || this.stopped || Math.abs(now - l.last) < this.times.again) return;
    Object.assign(l, { runs: true, last: now });
    const child = this.begins([dir, "--look", String(now - l.first)], dir), over = () => { l.runs = false; };
    if (child) child.once("exit", over).once("error", over); else over();
  }
  judge(x) {
    const dir = this.at(x), s = this.state(dir);
    if (!s.later) return { is: s.is, why: s.why };
    const step = this.stepOf(dir);
    return { is: "unsure", later: true, step: step?.step ?? "begins", since: readJson(`${dir}/job.json`)?.at ?? x.at };
  }
}
