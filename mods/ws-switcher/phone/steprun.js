// One step of a start that's a program of its own: Git that makes a worktree, a project's setup script (cardrun.js, specstart.js).
//
// It runs in the person's own login shell, so it has the PATH a terminal has, without a terminal. It's the head of a group of its own and lives
// on when this program ends, so it isn't cut in the middle by an update of the Mac's part. Who keeps its process does so before it does
// anything: it waits for a word on its input, and without that word (this program ended) it ends too. So the next program finds it.
//
// Behind the shell's own files a small sh goes to the folder it was shown for, or nothing runs: those files may have gone elsewhere. What
// the command says goes to a file, not to this program, which it may outlive: a `tail` of its own keeps the last 64 KB and writes them at
// the end, <dir>/<phone>-<act>.<step>/out. The folder goes once that was read.
//
// Each has ten minutes in which the Mac is awake; then its group is ended.

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { Held } from "../cardhold.js";

const LONG = 600000;      // ms for Git, and for a script
const TICK = 1000, SLEPT = 3000; // it's counted each second, and a second that took longer than this was a Mac that slept
const RENEW = 60000;      // how often it's kept anew while one runs
const KEPT = 64 * 1024;   // bytes of what it says
const ENDS = 5000;        // from the word to end until it's ended: Git takes away what it had begun
const LAST = 1500;        // how long the end of what a failed one said may take to be written
export const TIMES = { long: LONG, tick: TICK, slept: SLEPT, renew: RENEW, ends: ENDS };

const SHELLS = ["sh", "bash", "zsh", "dash", "ksh", "fish"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const nameOf = ({ phone, act }) => `${phone}-${act}`;

// Behind the shell's files: $1 the folder, $2 where what it says goes, then the command. `begun` says that it got here. The tail has
// a group of its own (set -m), so it's still there to write when the command's is ended; where a sh can't do that without a terminal, it only
// ends with the last resort. The pipe's name goes before the tail begins: newer Linux has one (uutils) that opens its input again by that name, and
// when it went just then the tail ended, and the command with it at its first word. Its file is open before the pipe is, so before the command begins:
// the folder of a quick one goes at once, and what it left running still talks.
const INNER = `d=$1 o=$2 u=$(umask); shift 2; umask 077
command -p mkfifo "$o/pipe" && : > "$o/begun" || exit 1
set -m
sh -c 'trap "" TERM; exec > "$1/new" < "$1/pipe"; command -p rm -f "$1/pipe"; command -p tail -c ${KEPT}; command -p mv -f "$1/new" "$1/out"' sh "$o" 2> /dev/null &
set +m
exec > "$o/pipe" 2>&1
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
export const lives = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

export class StepRun {
  // dir: for what they say. shell: the person's. start: start.js, which says when this program ends. times: for a test.
  constructor({ dir, start, shell, home, log = () => {}, times = {} }) { Object.assign(this, { dir, start, shell, home, log, times: { ...TIMES, ...times } }); }

  // One command to its end: { code: null when it didn't end by itself, late, text }. keeps(step, pids): notes whose it is, before it
  // begins and now and then after. Throws when that throws (Held: it's somebody else's by then), or when this program is told to end: then the command runs on (run.left).
  async runs(run, step, cmd, cwd, keeps) {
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
    const keep = async () => keeps(step, [process.pid, child.pid]);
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
}
