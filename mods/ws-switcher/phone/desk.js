// Whether someone is at the Mac: its screen is locked, or how long ago the last key or movement of the mouse was. Nothing
// about what was pressed. What can't be read counts as "someone is there".

import { execFile } from "node:child_process";

export const IDLE = 300000; // so long without a touch, and nobody is there

// ioreg's text: { locked, idle } with idle in ms, or null.
export function readDesk(root, hid) {
  const lock = /"IOConsoleLocked"\s*=\s*(Yes|No)/.exec(root)?.[1], ns = /"HIDIdleTime"\s*=\s*(\d+)/.exec(hid)?.[1];
  return lock && ns !== undefined ? { locked: lock === "Yes", idle: Number(ns) / 1e6 } : null;
}
const ask = (args) => new Promise((done) => execFile("/usr/sbin/ioreg", args, { timeout: 3000, maxBuffer: 8e6 }, (e, out) => done(e ? "" : String(out))));
// Whether its screen is locked, asked alone: true, false, or null when that can't be read.
export async function locked() { const is = /"IOConsoleLocked"\s*=\s*(Yes|No)/.exec(await ask(["-n", "Root", "-d1"]))?.[1]; return is ? is === "Yes" : null; }
export async function look() { return readDesk(...await Promise.all([ask(["-n", "Root", "-d1"]), ask(["-r", "-k", "HIDIdleTime", "-d1"])])); }

export const away = (d) => Boolean(d) && (d.locked || d.idle >= IDLE);
// Whether someone used it since a moment `ms` ago, at which it stood as `then`.
export const used = (d, then, ms) => !d || (then.locked && !d.locked) || (!d.locked && d.idle < ms);
