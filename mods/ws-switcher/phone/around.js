// What a phone needs around the worker: Tailscale, Remote Login, whether this account may use it, and power. The worker
// looks every 10 seconds while somebody needs the answer, else each minute (worker.js needed()). It only reads.
// And what follows: one notification when something went off, and keeping the Mac awake.
// Which network it's in is looked at by itself (network), because Tailscale's command hangs just when that changes.

import fs from "node:fs";
import os from "node:os";
import { execFile, spawn } from "node:child_process";

const run = (cmd, args, env) => new Promise((done) => {
  execFile(cmd, args, { timeout: 5000, maxBuffer: 8e6, env: env ? { ...process.env, ...env } : process.env }, (e, out) => done({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, late: Boolean(e?.killed), out: String(out ?? "") }));
});

// Homebrew's, the installer's, or the app's own program, which answers as the command too.
const TAILSCALE = ["/usr/local/bin/tailscale", "/opt/homebrew/bin/tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale"];

// { state: "on" | "off" | "missing", ends: when this Mac's sign-in there ends (ms, null: never or unknown), address }
export function readTailscale(out) {
  let j = null;
  try { j = JSON.parse(out); } catch {}
  const address = j?.Self?.TailscaleIPs?.find((a) => /^100\.\d+\.\d+\.\d+$/.test(a)) ?? null;
  const ends = Date.parse(j?.Self?.KeyExpiry ?? "");
  return { state: j?.BackendState === "Running" && address ? "on" : "off", ends: Number.isFinite(ends) && ends > 0 ? ends : null, address };
}
export const readListening = (out, port = 22) => new RegExp(`^tcp\\S*\\s+\\d+\\s+\\d+\\s+(\\*|[\\d.:a-f]+)\\.${port}\\s+\\S+\\s+LISTEN`, "m").test(out);
// Whether Remote Login is on, or null when nobody says. launchd has its job only while it's on (113 is "no such job"), and
// tells it to any program. netstat is asked too, for an sshd that somebody runs themselves, but its silence means nothing:
// macOS 27 hands it no connection at all when Homebrew's Node 26 starts it, with no error.
export const readLogin = (job, net) => (job.code === 0 || readListening(net.out) ? true : job.code === 113 || /^tcp/m.test(net.out) ? false : null);

// A look that took too long says nothing: null, and the last answer stays. all: false asks for power alone.
export async function lookAround(user, all = true) {
  const power = async () => { const r = await run("/usr/bin/pmset", ["-g", "batt"]); return r.late || !r.out ? null : /'AC Power'/.test(r.out); };
  if (!all) return { plugged: await power() };
  const cli = TAILSCALE.find((f) => fs.existsSync(f));
  const [ts, job, net, may, plugged] = await Promise.all([
    cli ? run(cli, ["status", "--json", "--peers=false"], { TAILSCALE_BE_CLI: "1" }) : null,
    run("/bin/launchctl", ["print", "system/com.openssh.sshd"]),
    run("/usr/sbin/netstat", ["-an", "-p", "tcp"]),
    // Without this group every account may use Remote Login: 64 is "no such group", 67 "not in it".
    run("/usr/sbin/dseditgroup", ["-o", "checkmember", "-m", user, "com.apple.access_ssh"]),
    power(),
  ]);
  const on = readLogin(job, net);
  return {
    tailscale: !cli ? { state: "missing", ends: null, address: null } : ts.late ? null : readTailscale(ts.out),
    remoteLogin: on === null || may.late ? null : { on, allowed: may.code !== 67 },
    plugged,
  };
}

// The networks this Mac is in, for homenet.js. key(): another text as soon as an address here changed, asked each second.
// look(): what scutil says of them ({ text, name }: the Mac's own .local name, or null), or null for no answer.
// watch(changed): one scutil that stays and says when any of that changed, also where the address stays the same. Its `on` is
// true once it said that it listens, and `over` once it ended. It ends with this process, whose end of its input closes then.
const KEYS = ["State:/Network/(Global/IPv4|Service/[^/]+/IPv[46])", "Setup:/Network/(Global/IPv4|HostNames)"], NETWORKS = `show (${KEYS.join("|")}) pattern\n`;
export const network = {
  key() { try { return JSON.stringify(os.networkInterfaces()); } catch { return ""; } },
  look: () => new Promise((done) => {
    const c = execFile("/usr/sbin/scutil", [], { timeout: 2000, killSignal: "SIGKILL", maxBuffer: 4e6 }, (e, out) => {
      const name = /^ {4}LocalHostName : ([A-Za-z0-9-]{1,63})$/m.exec(out)?.[1];
      done(e ? null : { text: String(out), name: name ? `${name}.local` : null });
    });
    c.stdin.on("error", () => {});
    c.stdin.end(NETWORKS);
  }),
  watch(changed, start = () => spawn("/usr/sbin/scutil", [], { stdio: ["pipe", "pipe", "ignore"] })) {
    const c = start(), w = { on: false, over: false, end() { over(); c.kill(); } }, over = () => { w.on = false; w.over = true; };
    let said = "";
    c.on("exit", over).on("error", over);
    c.stdin.on("error", () => {});
    c.stdout.on("data", (d) => {
      if (w.over) return;
      if (!w.on) { said = (said + d).slice(-4000); w.on = KEYS.every((k) => said.includes(`= ${k}\n`)); } // it lists what it listens for
      if (w.on) changed(); // the first time, too: something may have changed since the last look
    });
    c.stdin.write(`${KEYS.map((k) => `n.add ${k} pattern\n`).join("")}n.list pattern\nn.watch\n`);
    return w;
  },
};

export const EVERY = 10000;
const SETTLE = 30000; // after waking up, and after the start: Tailscale takes a moment to come back
const LOOKS = 3;

// When to say that Tailscale or Remote Login went off: off in three looks in a row, once, and again only after it was on.
// told: what was said before this worker started ({ tailscale, login }), so an update of ours doesn't say it twice.
export class Outages {
  constructor(now, told = {}) { this.told = { tailscale: told.tailscale === true, login: told.login === true }; this.count = { tailscale: 0, login: 0 }; this.at = now; this.from = now + SETTLE; }
  // At each turn of the timer, also one that asks for nothing: whether the Mac slept since the last one.
  tick(now) {
    const slept = now - this.at > 2 * EVERY + 5000;
    if (slept) { this.from = now + SETTLE; this.count = { tailscale: 0, login: 0 }; }
    this.at = now;
    return slept;
  }
  // Whether something is off that nothing was said of yet.
  open(on) { return ["tailscale", "login"].some((k) => !on[k] && !this.told[k]); }
  // on: { tailscale, login } as this look found them; phones: whether anyone is on the list. Answers what to say now.
  look(now, on, phones) {
    this.tick(now);
    const say = [];
    for (const k of ["tailscale", "login"]) {
      if (on[k]) { this.count[k] = 0; this.told[k] = false; continue; }
      if (now < this.from) continue;
      this.count[k]++;
      if (this.count[k] >= LOOKS && !this.told[k] && phones) { this.told[k] = true; say.push(k); }
    }
    return say;
  }
}

// Keeps the Mac from falling asleep by itself while wanted. The screen still goes off, a closed lid still sleeps it, and
// it ends with this process even when that's killed (-w).
export class Awake {
  constructor(start = () => spawn("/usr/bin/caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore" })) { this.start = start; this.child = null; }
  set(want) {
    if (want && !this.child) {
      const c = this.child = this.start(), gone = () => { if (this.child === c) this.child = null; };
      c.on("exit", gone);
      c.on("error", gone);
    } else if (!want && this.child) {
      const c = this.child;
      this.child = null;
      c.kill();
    }
  }
}
