// What herdr-ws-listen keeps under ~/.herdr/listen, its locks and its run folders: make.js (an episode being made),
// play.js (one playing) and voices/brave use the same.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { keyOf } from "./facts.js";

export const rootIn = (home) => path.join(home, ".herdr", "listen");
export const ROOT = rootIn(os.homedir());
export const read = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
export function write(f, value) {
  const tmp = `${f}.${randomBytes(4).toString("hex")}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, f);
}

// --- a spec's folder ---

export const dirIn = (home, ws, id) => path.join(rootIn(home), ws, keyOf(id));
export const dirOf = (ws, id) => dirIn(os.homedir(), ws, id);
// state, script and sound are the episode that's there, replaced only once a new one is whole. job is how far the one
// being made is (or how it ended), next its script, stop the word to its job to end (herdr-ws-listen stop), asks the
// presses of phones that started or stopped one (the last ASKS), by which a phone is told what became of its press.
export const at = (dir) => ({ dir, begun: path.join(dir, ".begun.json"), state: path.join(dir, "state.json"), script: path.join(dir, "script.json"), sound: path.join(dir, "episode.m4a"), job: path.join(dir, "job.json"), next: path.join(dir, "next.json"), stop: path.join(dir, ".stop.json"), lock: path.join(dir, ".making"), place: path.join(dir, "place.json"), asks: path.join(dir, ".asks.json") });
export const soundThere = (p) => { try { return fs.statSync(p.sound).size > 0; } catch { return false; } };
// The sum of a sound's bytes, which a phone holds its copy against.
export function sumOfSound(file) {
  const b = fs.readFileSync(file);
  return { mark: createHash("sha256").update(b).digest("hex"), size: b.length };
}
export const ASKS = 20;
export const asksOf = (p) => { const a = read(p.asks); return Array.isArray(a) ? a : []; };
// Which job is at it, as a word that another one never has.
export const jobId = (o) => createHash("sha256").update(`${o.pid} ${o.started}`).digest("hex").slice(0, 16);

// --- one at a time: a lock is a folder with its owner in it, and a dead owner's is taken over ---

export const started = (pid) => { try { return execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", env: { ...process.env, LC_ALL: "C", TZ: "UTC" }, stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
export const alive = (o) => Boolean(o?.pid && o.started && started(o.pid) === o.started);
// What a job that is gone left running (its voice maker, an agent) ends before another one begins: each is the head of a
// process group of its own, noted in the lock with when it started, so a process id used again is never taken for it.
export const reap = (o) => { if (alive(o?.child)) try { process.kill(-o.child.pid, "SIGTERM"); } catch { /* it has just ended */ } };
export const ownerOf = (lock) => read(path.join(lock, "owner.json"));
export function take(lock, owner) {
  const mine = `${lock}.${randomBytes(4).toString("hex")}`;
  fs.mkdirSync(mine, { recursive: true, mode: 0o700 });
  write(path.join(mine, "owner.json"), owner);
  // A rename onto a folder with something in it fails, so the lock appears with its owner or not at all.
  for (let i = 0; i < 2; i++) {
    try { fs.renameSync(mine, lock); return true; } catch { /* somebody has it */ }
    const o = ownerOf(lock);
    if (alive(o)) break;
    const old = `${lock}.${randomBytes(4).toString("hex")}`;
    try { fs.renameSync(lock, old); } catch { continue; }
    // Somebody else took the dead one's place between the look and the move: it goes back.
    if (alive(ownerOf(old))) { try { fs.renameSync(old, lock); } catch { /* it has moved on */ } break; }
    reap(ownerOf(old));
    fs.rmSync(old, { recursive: true, force: true });
  }
  fs.rmSync(mine, { recursive: true, force: true });
  return false;
}
export const drop = (lock) => { if (ownerOf(lock)?.pid === process.pid) fs.rmSync(lock, { recursive: true, force: true }); };

// --- a run's own folder in the temp folder ---

const PREFIX = "herdr-listen-", MARK = ".herdr-listen", DAY = 24 * 3600e3;
// What Herdr writes into one: the mark, the script and the sound, the browser run's notes, and a file half written.
const OURS = /^(\.herdr-listen|episode\.json|episode\.m4a|listen\.wav|plan\.json|run\.json|run\.json\.new|busy|stop|(episode|plan)\.json\.[0-9a-f]{8})$/;
export function runFolder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), PREFIX));
  fs.writeFileSync(path.join(dir, MARK), "", { mode: 0o600 });
  return dir;
}
// A job or a voice maker that was killed outright leaves its folder. One that holds only Herdr's files, by name, and is
// older than a day goes; anything else stays.
export function sweepRunFolders(now = Date.now()) {
  let names; try { names = fs.readdirSync(os.tmpdir()); } catch { return; }
  for (const name of names) {
    if (!name.startsWith(PREFIX)) continue;
    const dir = path.join(os.tmpdir(), name);
    try {
      const st = fs.lstatSync(dir);
      if (!st.isDirectory() || now - st.mtimeMs < DAY) continue;
      const inside = fs.readdirSync(dir, { withFileTypes: true });
      if (inside.length && inside.every((f) => f.isFile() && OURS.test(f.name))) fs.rmSync(dir, { recursive: true, force: true });
    } catch { /* it went, or isn't ours to read */ }
  }
}
