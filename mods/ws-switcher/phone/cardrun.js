// A phone starts an agent on a card (`do card`), or on the slices of a spec's card (`do build`, which has no worktree of its own): what start.js does besides for that kind. The card's lock before anything is read, its
// worktree and the project's setup script before the agent, and the card's own lines after it (owes.js).
//
// Git and the script run as steprun.js says it, in the person's own login shell, and live on when this program ends. Their process stands in
// the card's lock beside this one before it does anything, so the card is never free while a script runs on it. The next program
// finds it by that lock (runsOn()).
//
// A worktree is never taken away here. What a failed one said is kept for a day beside the folders of those that run, in
// ~/.herdr/phone/cardruns (<phone>-<act>.said), for a phone that asks after this program began anew.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Held } from "../cardhold.js";
import { markSetUp } from "../treescripts.js";
import { boardOf } from "../boardplan.js";
import { terminalFits } from "../slicetable.js";
import { tildeOf } from "../buildfacts.js";
import { dayOf } from "./steps.js";
import { gitPath } from "./git.js";
import { saidOf } from "./startlook.js";
import { mask } from "./secret.js";
import { StepRun, lives, nameOf } from "./steprun.js";
export { shellArgv } from "./steprun.js";

const DAY = 24 * 3600000; // how long what a failed one said is kept
const COMING = 1500;      // how long the session of another start on the same card may take to be there

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const no = (why, more) => ({ is: "no", why, ...more });
const STEPS = ["tree", "setup"];

export class CardRuns {
  // cards: cardstarts.js. owes: owes.js. shell: the person's. times: for a test.
  constructor({ reads, start, cards, owes, shell, home, log = () => {}, times = {} }) {
    Object.assign(this, { reads, start, cards, owes, shell, home, log, times: { coming: COMING, ...times } });
    this.dir = path.join(start.dir, "cardruns");
    this.steps = new StepRun({ dir: this.dir, start, shell, home, log, times });
    start.more.set("card", this).set("build", this);
  }

  // --- before anything is read ---

  // Takes the card's lock. Null: this start has it (run.lock). Else what's said. The session of a start that's just coming is waited for.
  async lock(run) {
    const { ws } = run.x, card = run.card;
    for (const until = performance.now() + this.times.coming; ; await sleep(150)) {
      // A new one each time: a try that finds an old start writes its lock anew under its own (cardhold.js), and the next would have that for its own.
      const token = crypto.randomBytes(16).toString("hex");
      try { run.lock = await this.cards.lock(ws, card, token); run.token = token; return null; } catch (e) {
        if (!(e instanceof Held)) { this.log("a card's lock:", e?.message); return no("write"); }
        const held = this.cards.saidOf(e);
        if (held.open || this.start.stopped || performance.now() > until) return no("held", { held });
      }
    }
  }
  find(def, p, phone, how) { return this.cards.find(def, p, phone, how); }
  // Whether an agent runs on the card, or on one of the slices that are to be built, by the engine's own word: { is: "no", … }, or null: nobody. Asked with the card as it is now before it's
  // compared with what was signed: whoever started one meanwhile changed it too, and then it's held. f: as it was compared.
  async holds(run, def, f = null) {
    const task = f ? f.task : await this.cards.card(def, run.card), rows = run.p.do === "build" ? await this.cards.builders(def, run.card, run.p.slices.split(",")) : [];
    for (const { terminal, tab, started } of [task ?? {}, ...rows]) {
      if (!terminal) continue;
      let on;
      try { on = await this.cards.there(terminal, tab, run.wire); } catch { return no("engine"); }
      if (on && !on.shell && terminalFits(started, on.made)) return no("held", { held: { open: this.cards.open(terminal, this.reads.engine.terminals.get(terminal)?.made), starting: null } });
    }
    return null;
  }

  // --- the worktree and its script ---

  // The next thing that's to be there before the agent, one at a time: after each all is compared once more. { made: the worktree's real path },
  // { is: "no", … }, or null when nothing has to be done any more.
  async prepare(run, f) {
    if (f.way !== "new") return null;
    const todo = (run.todo ??= { tree: !f.tree.there, script: f.script }), tree = (run.tree ??= f.tree);
    const step = async (name) => { this.start.step(run, f, name); await run.lock.step(name); };
    if (tree.half) return no("tree", { said: tree.half });
    if (todo.tree) {
      await step("tree");
      const git = await gitPath(), r = await this.runs(run, "tree", [git ?? "git", "-C", tree.folder, ...tree.args], tree.folder);
      if (r.code !== 0) return no("tree", { said: this.said(r) });
      todo.tree = false;
    } else if (todo.script) {
      const { line, main } = todo.script, not = this.start.barred(run) ?? await this.cards.barred(run.x.ws, tree.name, line);
      if (not) return not;
      await step("setup");
      run.made ??= fs.realpathSync.native(tree.path);
      const vars = { HERDR_WORKTREE: tree.path, HERDR_REPO: main, HERDR_BRANCH: f.branch ?? tree.branch, HERDR_WORKSPACE: run.x.ws };
      const r = await this.runs(run, "setup", ["env", ...Object.entries(vars).map(([k, v]) => `${k}=${v}`), "sh", "-c", line], tree.path);
      if (r.code !== 0) return no("script", { said: this.said(r), code: r.code, late: r.late });
      await markSetUp(this.cards.io, tree.path);
      todo.script = null;
    } else return null;
    // As it was right after Git: a script that put something else there is found by comparing.
    try { return { made: (run.made ??= fs.realpathSync.native(tree.path)) }; } catch { return no("tree", { said: "" }); }
  }
  said(r) { return saidOf(r.text, { home: this.home, mask }); }
  runs(run, step, cmd, cwd) { return this.steps.runs(run, step, cmd, cwd, (name, pids) => run.lock.step(name, pids)); }
  gone(at) { this.steps.gone(at); }

  // --- what outlives this program ---

  // Whether what a start began still runs, though the program that began it ended: by the card's lock, which stands on it.
  runsOn(x) {
    const { token: mine, card } = x.by ?? {};
    if (!mine || !card || !STEPS.includes(x.step)) return false;
    try {
      const [pids, , until, token] = fs.readFileSync(`${this.reads.board.locks()}/${x.ws}/${card}`, "utf8").split("\n");
      return token === mine && Number(until) * 1000 > Date.now() && pids.split(",").some((p) => /^\d+$/.test(p) && Number(p) !== process.pid && lives(Number(p)));
    } catch { return false; }
  }
  // One that ended before its agent was asked for: its lock may count for two minutes more without a process.
  lets(x) { const { token, card } = x.by ?? {}; if (token && card) this.cards.once(["card", "free", x.ws, card, token]).catch(() => null); }
  // What a failed one said, for a day.
  keeps(x, more) {
    try { fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(this.dir, `${nameOf(x)}.said`), JSON.stringify(more), { mode: 0o600 }); }
    catch (e) { this.log("what a card's start said:", e?.code ?? e?.name); }
  }
  kept(x) { try { return JSON.parse(fs.readFileSync(path.join(this.dir, `${nameOf(x)}.said`), "utf8")); } catch { return null; } }
  tidy() {
    let names = [];
    try { names = fs.readdirSync(this.dir); } catch {}
    for (const n of names) {
      const [, phone, act, what] = /^(.+)-([0-9a-f]{16})\.(tree|setup|said)$/.exec(n) ?? [], at = path.join(this.dir, n);
      if (!act) continue;
      if (what === "said") { try { if (Math.abs(Date.now() - fs.statSync(at).mtimeMs) >= DAY) this.gone(at); } catch {} continue; }
      const x = this.start.presses.of({ phone, act });
      if (!this.start.runs.has(`${phone} ${act}`) && !(x?.state === "begun" && this.runsOn(x))) this.gone(at);
    }
  }

  // --- the agent, and the card ---

  // What the card gets, on the disk before the agent is asked for.
  owe(run, f, tab) {
    const { task } = f, b = boardOf(this.reads.gate.look().on.find((d) => d.id === run.x.ws)), tree = f.way === "new" ? { worktree: tildeOf(run.tree.path, this.home), branch: f.branch } : {};
    const set = { status: b.start, terminal: null, tab, started: dayOf(Date.now()), ...tree };
    run.owed = this.owes.add({ act: run.x.act, phone: run.x.phone, ws: run.x.ws, card: run.card, token: run.token, from: task.status || null, old: task.terminal || null, set, was: {} });
  }
  // What the card says of a start that's in: in, later or gone.
  card({ act, phone, ws }, card) {
    if (this.owes.of({ act, phone })) return "later";
    const { gate, cards } = this.reads, now = gate.look(), def = now.on.find((d) => d.id === ws);
    return !def || def.error || cards.named(def, now, card) ? "in" : "gone";
  }
}
