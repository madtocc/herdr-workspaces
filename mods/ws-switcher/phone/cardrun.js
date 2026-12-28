// A phone starts an agent on a card (`do card`), or on the slices of a spec's card (`do build`, which has no worktree of its own): what start.js does besides for that kind. The card's lock before anything is read, its
// worktree and the project's setup script before the agent, and the card's own lines after it (owes.js).
//
// Git and the script run in the person's own login shell, so they have the PATH a terminal has, without a terminal. Each is the
// head of a group of its own and lives on when this program ends, so the script isn't cut in the middle by an update of the
// Mac's part. Its process stands in the card's lock beside this one before it does anything: it waits for a word on its input, and
// without that word (this program ended) it ends too. So the card is never free while a script runs on it. The next program
// finds it by that lock (runsOn()).
//
// Behind the shell's own files a small sh goes to the folder it was shown for, or nothing runs: those files may have gone elsewhere. What
// the command says goes to a file, not to this program, which it may outlive: a `tail` of its own keeps the last 64 KB and writes them at
// the end, ~/.herdr/phone/cardruns/<phone>-<act>.<step>/out. The folder goes once that was read.
//
// Each has ten minutes in which the Mac is awake; then its group is ended. A worktree is never taken away here. What a failed one said is
// kept for a day beside those folders (<phone>-<act>.said), for a phone that asks after this program began anew.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { Held } from "../cardhold.js";
import { markSetUp } from "../treescripts.js";
import { boardOf } from "../boardplan.js";
import { terminalFits } from "../slicetable.js";
import { tildeOf } from "../buildfacts.js";
import { dayOf } from "./steps.js";
import { gitPath } from "./git.js";
import { saidOf } from "./startlook.js";
import { mask } from "./secret.js";

const LONG = 600000;      // ms for Git, and for a script
const TICK = 1000, SLEPT = 3000; // it's counted each second, and a second that took longer than this was a Mac that slept
const RENEW = 60000;      // how often the lock's time begins anew while one runs
const KEPT = 64 * 1024;   // bytes of what it says
const DAY = 24 * 3600000; // how long what a failed one said is kept
const ENDS = 5000;        // from the word to end until it's ended: Git takes away what it had begun
const LAST = 1500;        // how long the end of what a failed one said may take to be written
const COMING = 1500;      // how long the session of another start on the same card may take to be there

const SHELLS = ["sh", "bash", "zsh", "dash", "ksh", "fish"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const no = (why, more) => ({ is: "no", why, ...more });
const nameOf = ({ phone, act }) => `${phone}-${act}`;
const STEPS = ["tree", "setup"];

// Behind the shell's files: $1 the folder, $2 where what it says goes, then the command. `begun` says that it got here. The tail has
// a group of its own (set -m), so it's still there to write when the command's is ended; where a sh can't do that without a terminal, it only
// ends with the last resort.
const INNER = `d=$1 o=$2 u=$(umask); shift 2; umask 077
command -p mkfifo "$o/pipe" && : > "$o/begun" || exit 1
set -m
sh -c 'trap "" TERM; command -p tail -c ${KEPT} < "$1/pipe" > "$1/new"; command -p mv -f "$1/new" "$1/out"' sh "$o" 2> /dev/null &
set +m
exec > "$o/pipe" 2>&1
command -p rm -f "$o/pipe"
umask "$u"
cd -- "$d" || exit 1
exec "$@"`;
// A command in the person's login shell, once it's told to go: argv. dir: the folder it runs in, out: for what it says. The exit behind it
// keeps the shell there: a shell takes its last command's place, and then a script that ends its parent would end this program. set +m:
// bash has job control here, which would give the command a group that nobody ends.
export function shellArgv(cmd, { shell, dir, out }) {
  const name = String(shell ?? "").split("/").pop(), it = ["/bin/sh", "-c", INNER, "sh", dir, out, ...cmd];
  const run = !SHELLS.includes(name) ? it : name === "fish" ? [shell, "-lic", "command $argv; exit $status", ...it] : [shell, "-lic", 'set +m; "$@"; exit $?', shell, ...it];
  return ["/bin/sh", "-c", 'IFS= read -r go && [ "$go" = go ] || exit 125; exec "$@" < /dev/null', "sh", ...run];
}
// A program that lives.
const lives = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

export class CardRuns {
  // cards: cardstarts.js. owes: owes.js. shell: the person's. times: for a test.
  constructor({ reads, start, cards, owes, shell, home, log = () => {}, times = {} }) {
    Object.assign(this, { reads, start, cards, owes, shell, home, log, times: { long: LONG, tick: TICK, slept: SLEPT, renew: RENEW, ends: ENDS, coming: COMING, ...times } });
    this.dir = path.join(start.dir, "cardruns");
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
  // One command to its end: { code: null when it didn't end by itself, late, text }. Throws when the lock is somebody else's by
  // then, or this program is told to end: then the command runs on, and the lock stands on it (run.left).
  async runs(run, step, cmd, cwd) {
    const { long, tick, slept, renew, ends } = this.times, dir = path.join(this.dir, `${nameOf(run.x)}.${step}`);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const [file, ...args] = shellArgv(cmd, { shell: this.shell, dir: cwd, out: dir });
    const child = spawn(file, args, { cwd, env: { ...process.env, HOME: this.home, TERM: "dumb" }, detached: true, stdio: ["pipe", "ignore", "ignore"] });
    let over = null, wake = () => {};
    child.stdin.on("error", () => {});
    child.once("error", (e) => { this.log("a program for a card's start:", e?.code ?? e?.name); over ??= { code: null }; wake(); });
    child.once("exit", (code) => { over ??= { code }; wake(); });
    const pause = (ms) => (over ? null : new Promise((r) => { const t = setTimeout(r, ms); wake = () => { clearTimeout(t); r(); }; }));
    const group = (signal) => { try { process.kill(-child.pid, signal); return true; } catch { return false; } };
    const end = async () => { group("SIGTERM"); for (const until = performance.now() + ends; performance.now() < until && group(0); ) await sleep(50); group("SIGKILL"); };
    const keep = () => run.lock.step(step, [process.pid, child.pid]);
    let late = false;
    try {
      if (child.pid) { await keep(); child.stdin.end("go\n"); }
      for (let awake = 0, was = performance.now(), kept = Date.now(); !over; ) {
        await pause(tick);
        const now = performance.now();
        awake += Math.min(now - was, slept);
        was = now;
        if (over) break;
        if (this.start.stopped) { run.left = true; child.unref(); throw new Error("the Mac's part ends"); }
        if (awake >= long) { late = true; break; }
        if (Math.abs(Date.now() - kept) >= renew) { kept = Date.now(); await keep().catch((e) => { if (e instanceof Held) throw e; }); }
      }
    } catch (e) { if (!run.left) { await end(); this.gone(dir); } throw e; }
    // One that failed may have left others behind: the next try would run beside them. What it said is there once all of them ended.
    const began = fs.existsSync(`${dir}/begun`), good = !late && over.code === 0 && began;
    let text = "";
    if (!good) {
      await end();
      if (began) for (const until = performance.now() + LAST; !fs.existsSync(`${dir}/out`) && performance.now() < until; ) await sleep(20);
      try { text = fs.readFileSync(`${dir}/out`, "utf8"); } catch {}
    }
    this.gone(dir);
    return { code: late || !(good || over.code !== 0) ? null : over.code, late, text };
  }
  // Again when it isn't empty after all: a tail may put its file there in between, and not every Node looks into the folder anew by itself.
  gone(at) {
    for (let more = 5; ; more--) {
      try { return fs.rmSync(at, { recursive: true, force: true, maxRetries: 5, retryDelay: 10 }); } catch (e) { if (!more) return this.log("what a card's start left:", e?.code ?? e?.name); }
    }
  }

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
