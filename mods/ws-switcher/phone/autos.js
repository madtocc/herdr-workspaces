// A phone's automations: the lists, one run with its report, that they were looked at, and Run now.
//
//   autos { ws?, follow? }                      the automations of one workspace, or of all that are on, and who runs them
//   runs { ws?, name?, before?, most?, follow? }  their runs, newest first, a page
//   run_one { ws, run, follow? }                one run: its row, what a script printed at its end, its session or conversation
//   runs_seen { ws?, upto }                     they were looked at up to then: one mark with the Automations screen's. No press: again is the same
//   run_now { ws, name, act, words?, text?, sig? }  starts one, once or not at all (does.js)
//
// On and off and Cancel are in autoset.js, one automation whole in autopage.js, allowing in autoallow.js: each is made here.
//
// Run now: whoever runs automations is asked over a file (../phoneasks.js), because an older `.run` file says nothing back and would still
// run an hour later. What came of it is the first run of that start, found by its `ask`, so this Mac's files say it also after this
// program ended in the middle. With nobody there, nothing is asked. `words` of the person's own go to an agent, so they're signed
// (../actsigned.js do run) with what would run.

import fs from "node:fs";
import crypto from "node:crypto";
import { Asker, partsOf } from "../phoneasks.js";
import { seenLines } from "../putawayfacts.js";
import { write } from "./book.js";
import { no as stop } from "./homes.js";
import { AutoSet } from "./autoset.js";
import { AutoPage } from "./autopage.js";
import { AutoAllow } from "./autoallow.js";
import { KeptTexts } from "./keptexts.js";
import { OFF, no, seenSum, told } from "./autoruns.js";
import { outOf } from "./runout.js";

const WORDS = 8 * 1024;    // bytes of a link or a text
const SHOWS = 3000;        // ms until what somebody did is in the list the runner publishes
const KINDS = ["auto-run", "auto-set", "run-cancel", "auto-allow"]; // whose asks lie in the folder
const KEPT = 200;          // answers whose number is remembered
const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const move = (from, to) => { try { fs.renameSync(from, to); return true; } catch { return false; } };

export class Autos {
  // reads: reads.js. does: does.js. wait: ms until nobody takes it any more, for a test.
  // starts: starts.js, for whom an automation starts.
  constructor({ reads, does, home, starts = null, now = Date.now, log = () => {}, wait }) {
    const { gate, autoruns } = reads, follows = { what: "autos" };
    Object.assign(this, { reads, does, home, now, log, wait, gate, runs: autoruns, said: new Map(), n: now(), dir: `${reads.homes.root}/.inbox` });
    this.asker = new Asker({ dir: () => this.dir, list: (d) => fs.readdirSync(d), read, put: (f, text) => { fs.mkdirSync(this.dir, { recursive: true }); write(f, text); }, move, drop: (f) => fs.rmSync(f, { force: true }), lives: (by) => this.lives(by), now });
    does.kind("auto-run", { off: "automations", judge: (x) => this.judge(x), tells: async (x) => ({ run: await this.rowOf(x) }), over: (x) => this.asker.clear(x) });
    const all = (fn) => async (_p, a, _l, on) => { await reads.ready(); if (a.follow === true) await this.runs.follows(); return this.runs.off() ? OFF : fn(a, this.those(a, on)); };
    gate.add("autos", "all", all((a, on) => this.list(a, on)), null, false, follows)
      .add("runs", "all", all((a, on) => this.page(a, on)), null, false, follows)
      .add("run_one", "one", all((a, on) => this.one(a, on)), null, false, follows)
      .add("runs_seen", "all", async (_p, a, _l, on) => { await reads.ready(); return this.seen(a, this.those(a, on)); })
      .add("run_now", "one", async (phone, a, _l, [d]) => { await reads.ready(); return this.now_(phone, a, d); }, null, false, null, true);
    this.texts = new KeptTexts({ dir: `${does.dir}/allowed`, log });
    this.set = new AutoSet(this);
    this.pages = new AutoPage(this, { starts });
    this.yes = new AutoAllow(this, { pages: this.pages, texts: this.texts });
  }
  // Those that are asked for: one that's on, or all of them.
  those({ ws }, on) {
    if (ws === undefined || ws === null) return on;
    const d = on.find((x) => x.id === ws);
    if (!d) throw stop("not_there");
    return [d];
  }
  // The same number as long as it says the same, whatever the time is.
  numbered(key, r) {
    const k = JSON.stringify(key), text = JSON.stringify({ ...r, ...(r.runner && { runner: { ...r.runner, at: null } }) }), had = this.said.get(k), n = had?.text === text ? had.n : ++this.n;
    this.said.delete(k);
    this.said.set(k, { text, n });
    if (this.said.size > KEPT) this.said.delete(this.said.keys().next().value);
    return n;
  }

  async list({ ws }, on) {
    const r = this.runs.autos(on, await this.runs.all(on));
    return { n: this.numbered(["autos", ws ?? null], r), at: this.now(), ...r };
  }
  async page({ ws, name, before, most }, on) {
    const r = this.runs.page(await this.runs.all(on), { name, before, most });
    return { n: this.numbered(["runs", ws ?? null, name ?? null, before ?? null, most ?? null], r), at: this.now(), ...r };
  }
  async one({ run }, [d]) {
    const all = await this.runs.all([d]), r = all.runs.find((x) => x.id === run);
    if (!r) return { state: "gone" };
    const said = {
      run: this.runs.run(r, all.of(r), this.runs.marks(all.runs), 4000), folder: r.folder ? this.reads.homes.project(r.folder, d, this.gate.look().all) : null, opens: await this.runs.opens(r), out: outOf(this.home, r),
      check: r.check && r.cmd && ["failed", "quiet"].includes(r.status) ? { line: told(r.cmd, 1000, false), said: r.status === "failed" ? told(r.what, 1000, false) : null } : null,
    };
    return { state: "here", n: this.numbered(["run", d.id, run], said), ...said };
  }
  async seen({ upto }, on) {
    if (!Number.isFinite(upto) || upto <= 0 || this.runs.off()) return true;
    const all = await this.runs.all(on), { away } = this.reads.needs, state = away.state(), lines = seenLines(state, all.runs, on.map((d) => d.id), Math.min(upto, this.now()));
    if (lines.length) { const r = await away.write(lines, state); if (!r.ok) throw stop("failed", r.why); }
    return true;
  }

  // --- Run now ---

  now_(phone, { name, act, words = null, text, sig }, d) {
    return this.does.once({ phone, ws: d.id, what: "auto-run", act, asked: [name, words, text ?? null] }, async (run) => {
      if (this.runs.off()) return no("off", OFF);
      if (words !== null) {
        if (typeof words !== "string" || !words.isWellFormed() || words.includes("\0") || !words.trim()) return no("text");
        if (Buffer.byteLength(words) > WORDS) return no("long");
      }
      // Whose it is may have to be looked up. What would run is read again right behind that, and nothing is waited for from there on.
      const { hidden } = await this.whose(d), a = this.runs.fromFile(d, name);
      if (!a || hidden.has(`${d.id}/${name}`)) return no("gone");
      if (words !== null && a.run !== "shell") {
        const { p, why } = this.does.signed(run, { text, sig }, "run");
        if (why) return no(why);
        if (p.item !== `${a.scope === "global" ? "every" : "own"} ${name}` || p.text !== sha(words)) return no("text");
        if (p.seen !== seenSum(a)) return no("changed", { now: await this.rowNow(d, name) });
      }
      if (this.runs.runner().by === "nobody") return no("nobody");
      run.begin({ look: { what: "auto", on: name, how: words === null ? "run" : "run-text" }, by: { name } });
      this.asker.send(run.entry, { do: "run", workspace: d.id, name, text: words ?? "" }, this.wait);
      return this.became(run.entry, run.step);
    });
  }
  // Which of a workspace's automations are in the folder of one that's off, as their files have them now.
  async whose(d) {
    for (let i = 0; ; i++) {
      const mine = this.runs.mine({ automations: await this.runs.fromFiles([d]), runs: [] }, [d]);
      if (!this.runs.learning.size || i === 3) return mine;
      await this.runs.learn();
    }
  }
  // One of its automations as its file has it at this moment, when a phone may know of it, else null.
  async its(d, name) {
    const { hidden } = await this.whose(d), a = this.runs.fromFile(d, name);
    return hidden.has(`${d.id}/${name}`) ? null : a;
  }
  // Its row as its file has it now, with what only the runner's list says while that speaks of the same.
  async rowNow(d, name) {
    const all = await this.runs.all([d]), files = (await this.runs.fromFiles([d]))[d.id], a = files.find((x) => x.name === name), said = all.automations[d.id].find((x) => x.name === name);
    if (!a || !this.runs.mine({ automations: { [d.id]: [a] }, runs: [] }, [d]).automations[d.id].length) return null;
    const same = said && ["scope", "enabled", "checkAllowed", "scriptAllowed", "when"].every((k) => said[k] === a[k]);
    return this.runs.autos([d], { ...all, automations: { [d.id]: [{ ...a, next: same ? said.next : null, warning: same ? said.warning : null, error: a.error ?? (same ? said.error : null) }] } }).list[0] ?? null;
  }
  async rowOn(ws, name) { const d = this.gate.look().on.find((x) => x.id === ws); return d && name ? this.rowNow(d, name) : null; }
  async runRow(ws, id) {
    const on = this.gate.look().on.filter((d) => d.id === ws), all = await this.runs.all(on), r = all.runs.find((y) => y.id === id);
    return r ? this.runs.run(r, all.of(r), this.runs.marks(all.runs)) : null;
  }
  // Until whoever runs automations has published it, but not for long: what phones follow then says it too. Whether it did.
  async shows(ws, fn, ms = SHOWS) {
    if (this.runs.runner().by === "nobody") return false;
    for (const from = Date.now(); ; await sleep(50)) { if (fn(this.reads.needs.runner())) return true; if (Date.now() - from >= ms) return false; }
  }
  // Until it ended: with its run in the list that phones get, or why there's none. null: its files are to say.
  async became(x, onStep) {
    const end = await this.asker.end(x, onStep);
    if (end.is === "back") return no("silent");
    if (end.is === "no") return no(end.why, end.why === "off" ? OFF : {});
    if (end.is !== "in") return null;
    await this.shows(x.ws, () => this.ran(x));
    return { is: "in" };
  }
  ran({ phone, act }) { return this.reads.needs.runner().runs.find((r) => r?.ask === `${phone}-${act}`) ?? null; }
  async rowOf(x) {
    const on = this.gate.look().on.filter((d) => d.id === x.ws), all = await this.runs.all(on), r = all.runs.find((y) => y.ask === `${x.phone}-${x.act}`);
    return r ? this.runs.run(r, all.of(r), this.runs.marks(all.runs)) : null;
  }
  // Whether whoever took one still has it. null: it hasn't said who it is.
  lives(by) {
    const { needs, sessions } = this.reads;
    if (by?.pid) return needs.alive() && needs.file(`${this.home}/.herdr/runner/alive`, JSON.parse)?.pid === by.pid;
    if (by?.window) return sessions.windows().some((w) => w.key === by.window);
    return needs.alive() || sessions.windows().length > 0;
  }
  // One that was begun and has no end: whoever asked for it is gone, so one that nobody took is taken back.
  judge(x) {
    return this.ran(x) ? { is: "in" } : this.stood(x);
  }
  // The same by its ask alone.
  stood(x) {
    const s = this.asker.stands(x, { over: !x.going });
    if (s.is === "none" || s.is === "back") return { is: "never" };
    if (s.is === "in") return { is: "in" };
    if (s.is === "no") return { is: "no", why: s.why };
    return { is: "unsure", later: s.is !== "lost" };
  }
  // At the worker's start, behind the presses': what the program before this left. One that still goes on is followed to its end.
  start() {
    const { presses } = this.does, of = (id) => presses.of(id);
    if (this.gate.looked?.things) this.texts.tidy(this.gate.looked.things);
    let names = [];
    try { names = fs.readdirSync(this.dir); } catch { return; }
    for (const id of new Map(names.map(partsOf).filter(Boolean).map((x) => [`${x.phone} ${x.act}`, x])).values()) {
      const x = of(id);
      if (!KINDS.includes(x?.what)) continue;
      this.does.over(x);
      if (x.state === "begun") this.asker.end(id).then(() => { presses.settle(x); this.does.over(x); }).catch((e) => this.log("a run that was asked for:", e?.code ?? e?.name));
    }
    this.asker.sweep((id) => of(id)?.state === "begun", (f) => { try { return fs.statSync(f).mtimeMs; } catch { return Infinity; } });
  }
}
