// What a phone's line leaves on the Mac when the phone froze: iOS stops an app in the middle of output, `nc` hangs on what
// it can't pass on, and with it the script `line`, its `cat` and the sshd-session above them. The worker let the line go
// long before, so nothing of it reaches anything, but each one stays until its old connection dies.
//
// Only processes that are proven to be ours are ended, by number: what `ps` said of them while the line was open has to be
// what it says again right before, the time they started too, because macOS gives a number out again.

import { execFile } from "node:child_process";

const FIRST = 3000;  // after a line is over: its script, with nc and cat
const THEN = 5000;   // after that: the sshd-session above it

// One row for each number that's there, or for each process of a group: Map pid -> { pid, ppid, pgid, uid, started, command }.
export const rows = (pids, by = "-p") => new Promise((done) => {
  execFile("/bin/ps", ["-ww", "-o", "pid=,ppid=,pgid=,uid=,lstart=,command=", by, pids.join(",")], { timeout: 5000, maxBuffer: 16e6, env: { LC_ALL: "C" } }, (_e, out) => {
    const all = new Map();
    for (const l of String(out ?? "").split("\n")) {
      const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\S+\s+\S+\s+\S+\s+\S+\s+\S+)\s+(.*)$/.exec(l);
      if (m) all.set(Number(m[1]), { pid: Number(m[1]), ppid: Number(m[2]), pgid: Number(m[3]), uid: Number(m[4]), started: m[5], command: m[6] });
    }
    done(all);
  });
});
const same = (a, b) => Boolean(a && b && a.pid === b.pid && a.started === b.started && a.command === b.command && a.uid === b.uid);

export class Left {
  // dir: ~/.herdr/phone, where the script is. first, then: ms, for a test.
  constructor({ dir, log = () => {}, me = process.getuid(), first = FIRST, then = THEN }) { Object.assign(this, { dir, log, me, first, then, open: new Map(), stopped: false }); }

  // The script's own first frame: its number, eight digits, and behind it where the phone came from. A phone can't put one in front of it, and one that says a
  // number anyway names a process that isn't this phone's script, or is.
  async heard(line, id, payload) {
    const pid = /^(\d{8})(?: |$)/.exec(payload.toString("latin1"))?.[1];
    if (!pid) return;
    const found = this.find(Number(pid), id).then((x) => { if (x) this.open.set(line, x); }, () => {});
    line.onEnd(() => found.then(() => this.after(line)));
    await found;
  }
  async find(pid, id) {
    const all = await rows([pid]), script = all.get(pid);
    if (!script || script.uid !== this.me || script.command !== `/bin/sh ${this.dir}/line ${id}`) return null;
    // sshd starts the person's shell for it. Most shells become the script; one that doesn't leads the group instead.
    const more = await rows([script.pgid, script.ppid]);
    const leader = script.pgid === pid ? script : more.get(script.pgid);
    if (!leader || (leader !== script && (leader.pid !== script.ppid || !leader.command.endsWith(`/bin/sh '${this.dir}/line' ${id}`)))) return null;
    const up = (await rows([leader.ppid])).get(leader.ppid);
    return { id, script, up: up?.uid === this.me && up.command.startsWith("sshd-session: ") ? up : null };
  }

  after(line) {
    setTimeout(async () => {
      const x = this.open.get(line);
      this.open.delete(line);
      if (!x || this.stopped) return;
      const mine = this.parts(x, await rows([x.script.pgid], "-g")), stuck = mine.length > 0;
      for (const p of mine) this.end(p.pid);
      if (stuck) this.log("a line a phone left behind was cleared");
      if (!x.up || (!stuck && !line.dropped)) return; // the phone closed it itself: its connection is its own
      setTimeout(async () => {
        if (this.stopped || [...this.open].some(([l, o]) => !l.done && o.up?.pid === x.up.pid)) return;
        if (same((await rows([x.up.pid])).get(x.up.pid), x.up) && ![...this.open].some(([l, o]) => !l.done && o.up?.pid === x.up.pid)) this.end(x.up.pid, "a connection a phone left behind was closed");
      }, this.then).unref();
    }, this.first).unref();
  }
  // The script and what it started itself: `cat`, its second half, and that one's `nc`. Never the whole group: something
  // the person's shell began for every SSH command may be in it.
  parts({ id, script }, now) {
    if (!same(now.get(script.pid), script)) return [];
    const of = (parent, command) => (parent ? [...now.values()].filter((p) => p.uid === this.me && p.ppid === parent.pid && p.command === command) : []);
    const [half] = of(script, script.command);
    return [script, half, ...of(half, `/usr/bin/nc -U ${this.dir}/run/${id}.sock`), ...of(script, "/bin/cat")].filter(Boolean);
  }
  end(pid, what = null) { try { process.kill(pid, "SIGTERM"); if (what) this.log(what); } catch {} }
  stop() { this.stopped = true; }
}
