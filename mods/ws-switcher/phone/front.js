// What's in front of a terminal at this very moment. The engine looks twice a second and names only the first program of
// the group in front, so right after Enter it may still name the shell, and of `caffeinate -i claude` only caffeinate.
// One `ps`, by the terminal's own number; what it says of a command line stays in here.

import { execFile } from "node:child_process";
import { agentIn } from "./engine.js";

const ask = (file, args) => new Promise((done) => execFile(file, args, { timeout: 3000, maxBuffer: 16e6, env: { LC_ALL: "C" } }, (_e, out) => done(String(out ?? ""))));

// rows: `ps`'s text of a terminal's processes. { group: the one in front, agent: a known one in it, or null }, or null.
export function readFront(rows) {
  const all = rows.split("\n").map((l) => /^\s*(\d+)\s+(\d+)\s+(-?\d+)\s+(.*)$/.exec(l)).filter(Boolean), group = Number(all[0]?.[3]);
  if (!all.length) return null;
  const words = (c) => { const [first, ...rest] = c.split(/\s+/); return [first, rest.find((w) => !w.startsWith("-")) ?? ""]; };
  return { group, agent: all.filter((m) => Number(m[2]) === group).map((m) => agentIn(words(m[4]))).find(Boolean) ?? null };
}

export class Front {
  // pid: the terminal's own program, whose terminal stays the same as long as it lives.
  constructor(pid) { Object.assign(this, { pid, tty: null }); }
  async terminal() { return (this.tty ??= /^ttys?\w+$/.exec((await ask("/bin/ps", ["-o", "tty=", "-p", String(this.pid)])).trim())?.[0] ?? null); }
  async look() { return await this.terminal() ? readFront(await ask("/bin/ps", ["-ww", "-o", "pid=,pgid=,tpgid=,command=", "-t", this.tty])) : null; }
  // The size its program really has, [cols, rows], or null: the engine may believe another one (fit.js).
  async size() {
    const m = await this.terminal() ? /^(\d+) (\d+)$/.exec((await ask("/bin/stty", ["-f", `/dev/${this.tty}`, "size"])).trim()) : null;
    return m ? [Number(m[2]), Number(m[1])] : null;
  }
}
