// One long step that a phone asked for: a commit, a push, a merge. A program of its own that longs.js starts, so it goes to its end when the
// part for phones ends or is updated. What it does stands with each kind (JOBS); here is that it's done once or not at all, and what it leaves:
//
//   <phone>-<act>/job.json   all it needs, written before it begins. Gone at its end
//                 run.json   whose the job is: { pid, start, by, child? }. It's there whole or not at all, and only one can make it
//                 step       { step, at }
//                 out        the last 64 KB of what git, gh or a hook said
//                 end.json   how it ended: { v: 1, is, why?, … }, what a phone hears of it, and what only the Mac needs (OURS in longs.js)
//
//   longjob.js <folder>                 does it
//   longjob.js <folder> --look <ms>     it was cut off: only reads how things stand, and says so. ms: since the first such look
//
// Each git or gh that does something has a group of its own, which run.json names before it's told to go. So it lives on when this is
// ended, and whoever looks next knows of it. Everything is imported here at the top: an update may take this folder away meanwhile.

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { started } from "../listen/files.js";
import { clean } from "../mergefacts.js";
import { GIT_SH } from "../syncfacts.js";
import { masked } from "./does.js";
import { REMOVE, UPDATE } from "./treejobs.js";
import { OPEN_TREE } from "./treeopen.js";
import { MERGE } from "./prmergejob.js";
import { GIT } from "./gitsteps.js";
import { OPEN } from "./opensteps.js";
import { end, ghBin, lockOf, read, sleep, toolEnv } from "./tools.js";

const KEPT = 64 * 1024, MOST = 8e6; // bytes of what one says that are kept, and that it may say
const TICK = 250, SLEPT = 3000;     // a look that comes later than that: the Mac slept, and it doesn't count
const LOCKED = 5000;                // ms that another git's lock is waited for
const COLOURS = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\))/g; // of a terminal. One in a key's middle would hide it
const GO = 'IFS= read -r go && [ "$go" = go ] || exit 125; exec "$@" < /dev/null';

export const JOBS = {
  "tree-update": UPDATE,
  "tree-remove": REMOVE,
  "tree-open": OPEN_TREE,
  "pr-merge": MERGE,
  ...GIT,
  ...OPEN,
};

export const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
export function writeJson(f, value) {
  const tmp = `${f}.${process.pid}.new`, h = fs.openSync(tmp, "w", 0o600);
  try { fs.writeSync(h, JSON.stringify(value)); fs.fsyncSync(h); } finally { fs.closeSync(h); }
  fs.renameSync(tmp, f);
}
// Who makes run.json has the job: true, or false when somebody has it. Throws when the folder isn't there.
export function claim(dir, by) {
  const f = path.join(dir, "run.json"), tmp = `${f}.${process.pid}.mine`;
  fs.writeFileSync(tmp, JSON.stringify({ pid: process.pid, start: started(process.pid), by }), { mode: 0o600 });
  try { fs.linkSync(tmp, f); return true; } catch (e) { if (e.code !== "EEXIST") throw e; return false; } finally { fs.rmSync(tmp, { force: true }); }
}
// The end of a file, up to `most` bytes of it.
function tail(f, most) {
  try {
    const h = fs.openSync(f, "r");
    try { const { size } = fs.fstatSync(h), n = Math.min(size, most), b = Buffer.alloc(n); fs.readSync(h, b, 0, n, size - n); return b.toString("utf8"); } finally { fs.closeSync(h); }
  } catch { return ""; }
}

// What a job works with. job: job.json. looked: only in a look, ms since the first one.
export class Work {
  constructor(dir, job, looked = null) {
    const home = process.env.HOME, phones = path.resolve(dir, "../..");
    Object.assign(this, { dir, job, looked, home, phones, env: toolEnv(home, phones), did: false, sleep });
  }
  step(word) { this.at = word; writeJson(path.join(this.dir, "step"), { step: word, at: Date.now() }); }
  // Someone else's words for a phone: one line of 300 characters. And the last 20 lines of what one said.
  said(text) { return clean(masked(this.homeless(text)), 300); }
  lines(text) { return this.homeless(text).split(/\r?\n/).map((l) => clean(masked(l), 300)).filter(Boolean).slice(-20); }
  homeless(text) { return String(text ?? "").replace(COLOURS, "").replaceAll(this.home, "~"); }

  // One that only reads: { code, stdout, stderr }, in memory. It ends with this program.
  read(file, args, { cwd = this.phones, within } = {}) { return read(file, args, { env: this.env, cwd, within }); }
  ghRead(args, opts) { const bin = ghBin(this.env); return bin ? this.read(bin, args, opts) : { code: 127, stdout: "", stderr: "gh not found" }; }
  gitRead(cwd, args, opts) { return this.read("/bin/sh", ["-c", GIT_SH, "git", ...args], { cwd, ...opts }); }

  // One that does something: { code, stdout, stderr, late }. cap: ms it may take while the Mac is awake; then it's told to end, which git does tidily, and
  // code is null. one: both of what it says in one, in the order it was said (stdout).
  gh(args, opts) { const bin = ghBin(this.env); return bin ? this.run(bin, args, opts) : { code: 127, stdout: "", stderr: "gh not found", late: false }; }
  git(cwd, args, opts) { return this.run("/bin/sh", ["-c", GIT_SH, "git", ...args], { cwd, one: true, ...opts }); }
  async run(file, args, { cwd = this.phones, cap = this.job.caps?.[this.at] ?? 60000, one = false } = {}) {
    if (this.looked !== null) throw new Error("a look does nothing");
    const files = ["said", "wrong"].map((n) => path.join(this.dir, n)), open = (f) => fs.openSync(f, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | fs.constants.O_APPEND, 0o600);
    const out = open(files[0]), err = one ? out : open(files[1]);
    let over = null, late = false, child;
    try { child = spawn("/bin/sh", ["-c", GO, "sh", file, ...args], { cwd, env: this.env, detached: true, stdio: ["pipe", out, err] }); } finally { fs.closeSync(out); if (!one) fs.closeSync(err); }
    child.stdin.on("error", () => {});
    child.once("error", (e) => { over ??= { code: 127, why: `${e.code}: not found` }; });
    child.once("exit", (code) => { over ??= { code }; });
    if (child.pid) {
      this.own({ pid: child.pid, start: started(child.pid) });
      this.did = true;
      child.stdin.end("go\n");
    }
    for (let awake = 0, was = performance.now(); !over; ) {
      await sleep(TICK / 5);
      const now = performance.now();
      awake += Math.min(now - was, SLEPT);
      was = now;
      if (awake >= cap) { late = true; await end(child.pid); break; }
      for (const f of files) try { if (fs.statSync(f).size > MOST) { fs.writeFileSync(path.join(this.dir, "out"), tail(f, KEPT), { mode: 0o600 }); fs.truncateSync(f, 0); } } catch {}
    }
    this.own(null);
    const [stdout, stderr] = files.map((f) => tail(f, MOST));
    fs.writeFileSync(path.join(this.dir, "out"), Buffer.from(`${stderr}${stdout}`).subarray(-KEPT), { mode: 0o600 });
    for (const f of files) fs.rmSync(f, { force: true });
    return { code: late ? null : over.code, stdout, stderr: late ? `${stderr}\nit took longer than ${cap} ms` : over.why ?? stderr, late };
  }
  own(child) { const f = path.join(this.dir, "run.json"), { child: _was, ...run } = readJson(f) ?? {}; writeJson(f, { ...run, ...(child && { child }) }); }

  // Before anything is written into a repo: null once no other git has its index, else { is: "no", why: "locked", lock }.
  async locked(git, folders) {
    for (const until = performance.now() + LOCKED; ; await sleep(100)) {
      if (!fs.existsSync(`${git}/index.lock`)) return null;
      if (performance.now() >= until) { const lock = await lockOf(git, folders); if (lock) return { is: "no", why: "locked", lock }; }
    }
  }
}

export async function main(jobs, [dir, word, ms]) {
  const at = (n) => path.join(dir, n), job = readJson(at("job.json")), it = jobs[job?.what];
  if (!it || readJson(at("end.json"))) return;
  const done = (r) => { writeJson(at("end.json"), { v: 1, ...r }); fs.rmSync(at("job.json"), { force: true }); };
  if (word === "--look") {
    const r = await it.look(new Work(dir, job, Number(ms) || 0));
    if (r && !r.later) done(r);
    return;
  }
  if (!(Date.now() <= job.until) || !claim(dir, "job")) return;
  const work = new Work(dir, job);
  let r;
  try { r = await it.run(work); }
  catch (e) {
    process.stderr.write(`${String(e?.stack ?? e).slice(0, 2000)}\n`);
    if (work.did) return; // how things stand is for a look to say
    r = { is: "no", why: "busy" };
  }
  if (r) done(r); // null: how it ended is for a look to say
}
const real = (f) => { try { return fs.realpathSync(f); } catch { return null; } };
if (process.argv[1] && real(process.argv[1]) === fileURLToPath(import.meta.url)) await main(JOBS, process.argv.slice(2));
