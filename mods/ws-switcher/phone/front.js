// What's in front of a terminal at this very moment. The engine looks twice a second and names only the first program of
// the group in front, so right after Enter it may still name the shell, and of `caffeinate -i claude` only caffeinate.
// One `ps`, by the terminal's own number; what it says of a command line stays in here.

import { execFile } from "node:child_process";
import { agentIn } from "./engine.js";

const ask = (file, args) => new Promise((done) => execFile(file, args, { timeout: 3000, maxBuffer: 16e6, env: { LC_ALL: "C" } }, (_e, out) => done(String(out ?? ""))));

// Shells, by the system's own name for what runs: `ps`'s ucomm, and the engine's name of a program. EDITS are the two
// whose line editing edits() knows.
const EDITS = ["zsh", "bash"];
export const SHELLS = new Set([...EDITS, "sh", "dash", "ksh", "csh", "tcsh", "fish", "nu", "pwsh"]);
// A shell that takes a person's lines: no script and no -c among its words, only letters and long names, and the one word that
// -o, --rcfile and --init-file take.
const TAKES_LINES = /^\S+(?: (?:-[abd-zA-Z]+|[-+][abd-zA-Z]*o [^\s-]\S*|--(?:rcfile|init-file) [^\s-]\S*|--(?!command)[a-z-]+))*\s*$/;
// rows: `ps`'s text of a terminal's processes. { group: the one in front, agent: a known one in it, or null }, or null.
// pid: the terminal's own program; then also shell: whether that may be a shell at its prompt, alone in the group in front, and
// name: that of the program in front, without its folder.
// None when that program isn't among them: it has ended, and its terminal's number may be somebody else's by now.
// Something it runs in its own group (a `$(…)`, a child that hasn't got its group yet) may become an agent.
export function readFront(rows, pid = null) {
  const all = rows.split("\n").map((l) => /^\s*(\d+)\s+(\d+)\s+(-?\d+)\s+(.*)$/.exec(l)).filter(Boolean), group = Number(all[0]?.[3]);
  if (!all.length || (pid !== null && !all.some((m) => Number(m[1]) === pid))) return null;
  const words = (c) => { const [first, ...rest] = c.split(/\s+/); return [first, rest.find((w) => !w.startsWith("-")) ?? ""]; };
  const there = all.filter((m) => Number(m[2]) === group), agent = there.map((m) => agentIn(words(m[4]))).find(Boolean) ?? null;
  return { group, agent, ...(pid === null ? {} : { shell: group === pid && there.length === 1 && Number(there[0][1]) === pid && TAKES_LINES.test(there[0][4]), name: words((there.find((m) => Number(m[1]) === group) ?? there[0] ?? [])[4] ?? "")[0].split("/").at(-1).replace(/^-/, "") }) };
}

export class Front {
  // pid: the terminal's own program, whose terminal stays the same as long as it lives.
  constructor(pid) { Object.assign(this, { pid, tty: null }); }
  async terminal() { return (this.tty ??= /^ttys?\w+$/.exec((await ask("/bin/ps", ["-o", "tty=", "-p", String(this.pid)])).trim())?.[0] ?? null); }
  async look() { return await this.terminal() ? readFront(await ask("/bin/ps", ["-ww", "-o", "pid=,pgid=,tpgid=,command=", "-t", this.tty]), this.pid) : null; }
  // Whether the terminal's own program is a zsh or bash that edits a line now. Only then its terminal hands on each sign
  // and has no key for `lnext`: between two commands of one line, in a loop or a script that's read, these two set both
  // back, and what's typed there would be read by the next program. Each sign handed on isn't enough: a program or `read -q`
  // may have done that. Of other shells (fish doesn't set it back) nobody knows: no. ucomm is the system's own name for
  // what runs, so `exec` can't give another one.
  async edits() {
    if (!await this.terminal()) return false;
    const [name, modes] = await Promise.all([ask("/bin/ps", ["-o", "ucomm=", "-p", String(this.pid)]), ask("/bin/stty", ["-f", `/dev/${this.tty}`, "-a"])]);
    return EDITS.includes(name.trim()) && /(?:^|\s)-icanon\b/.test(modes) && /\blnext = <undef>;/.test(modes);
  }
  // The size its program really has, [cols, rows], or null: the engine may believe another one (fit.js).
  async size() {
    const m = await this.terminal() ? /^(\d+) (\d+)$/.exec((await ask("/bin/stty", ["-f", `/dev/${this.tty}`, "size"])).trim()) : null;
    return m ? [Number(m[2]), Number(m[1])] : null;
  }
}
