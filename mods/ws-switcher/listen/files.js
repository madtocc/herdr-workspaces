// What herdr-ws-listen keeps under ~/.herdr/listen, and its locks: make.js (an episode being made) and play.js (one
// playing) use the same.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { keyOf } from "./facts.js";

export const ROOT = path.join(os.homedir(), ".herdr", "listen");
export const read = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
export function write(f, value) {
  const tmp = `${f}.${randomBytes(4).toString("hex")}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, f);
}

// --- a spec's folder ---

export const dirOf = (ws, id) => path.join(ROOT, ws, keyOf(id));
export const at = (dir) => ({ dir, begun: path.join(dir, ".begun.json"), state: path.join(dir, "state.json"), script: path.join(dir, "script.json"), sound: path.join(dir, "episode.m4a"), lock: path.join(dir, ".making"), place: path.join(dir, "place.json") });
export const soundThere = (p) => { try { return fs.statSync(p.sound).size > 0; } catch { return false; } };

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
