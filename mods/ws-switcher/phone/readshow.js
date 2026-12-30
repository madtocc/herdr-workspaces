// One-time reads that agents asked for (connectors/request.js), as phones and their alerts have them. Herdr's window shows a request
// and ends one whose time or agent is gone; with no window open this does it, with the same command (connectors/cli.js sweep), so
// a request waits for a phone too. Nothing is read of any account here.
//
// A request is in no list before somebody looked whether it really comes from the terminal it names, in the workspace it was
// asked in: the window for its own, the sweep for the others. Where the terminal is now is asked of the sessions each time. Whose window closed, or whose
// part for phones ended, is taken over by the next sweep of either; the ten minutes never begin anew.
//
// While a window is open it alone sweeps, and only what it leaves for 5 seconds is looked at here.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DIR, plainWs, parseRequests, parseConnections, askWords } from "../connfacts.js";
import { startOf } from "../connectors/lookup.js";
import { short } from "./homes.js";
import { read } from "./book.js";

const LEFT = 5000;       // a window that's open didn't stamp it for so long
const EVERY = 10000;     // between two sweeps while one waits
const PLACED = 5000;     // a new terminal's space is told of after the terminal: until then nothing is said of where it is
const LONGEST = 60000;   // of a sweep
const MAIN = "the main calendar";

export const requestsFile = (home, ws) => `${home}/${DIR}/${ws}/requests.json`;
// What cli.js needs to find claude and gh, and claude its own sign-in: nothing of who runs this. launchd's PATH is bare, so it's the person's.
export function envOf(home) {
  let own = "";
  try { own = read(`${home}/.herdr/phone/path`)?.toString("utf8").trim() ?? ""; } catch {}
  const env = { HOME: home, PATH: `${own || `/opt/homebrew/bin:/usr/local/bin:${home}/.local/bin`}:/usr/bin:/bin:/usr/sbin:/sbin` };
  for (const k of ["USER", "LOGNAME", "SHELL", "TMPDIR", "LANG"]) if (process.env[k]) env[k] = process.env[k];
  return env;
}
const lives = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e?.code === "EPERM"; } };
const pidIn = (boot) => Number(/^(\d+)@/.exec(boot ?? "")?.[1] ?? 0);

export class ReadShow {
  // cli: for a test, which runs under an agent, where connectors/cli.js refuses.
  constructor({ reads, home, node = process.execPath, cli = fileURLToPath(new URL("../connectors/cli.js", import.meta.url)), now = Date.now, log = () => {} }) {
    Object.assign(this, { reads, home, node, cli, now, log, swept: new Map(), busy: new Set(), boot: null });
  }
  // All that a workspace's file has, as it is now.
  all(ws) { return plainWs(ws) ? this.reads.needs.file(requestsFile(this.home, ws), (t) => parseRequests(t).file?.requests, []) : []; }
  of(ws, id) { return this.all(ws).find((r) => r.id === id) ?? null; }

  // The request as a phone is told of it, never what's compared or read by. Google names an account's main calendar by the account's address, which
  // no phone gets: it's said as what it is. Whose main one: of the account that's picked, and before that of any here. Another person's keeps
  // its address, or nobody would know what they allow.
  told(r) {
    if (r?.service !== "googlecalendar") return r;
    const mine = this.reads.needs.file(`${this.home}/${DIR}/${r.ws}/connections.json`, (t) => parseConnections(t).file?.connections, []).filter((c) => c.service === r.service && (!r.connection || c.id === r.connection)).map((c) => String(c.identity?.user ?? "").toLowerCase());
    const is = (id) => mine.includes(String(id ?? "").trim().toLowerCase()), name = (x) => (x && is(x.id) ? { ...x, name: MAIN, main: true } : x);
    return { ...r, in: is(r.in) || /^\s*primary\s*$/i.test(r.in) ? MAIN : r.in, resource: name(r.resource), ...(Array.isArray(r.found) && { found: r.found.map(name) }) };
  }

  // Where each terminal is by all that's known at this moment: fn(id) → { ws, pid, made }, ws null for none, or undefined while it can't be told.
  places() {
    const { reads } = this, { engine, homes, gate, sessions } = reads, now = gate.look();
    if (engine.state !== "running" || !engine.spaces || !now.sure || !homes.known(now.all)) return () => undefined;
    const { mine, p, unseen } = sessions.placing(now);
    return (id) => {
      const t = mine.get(id), ws = t?.live ? p.of(id) : null;
      return unseen() ? undefined : { ws: ws ?? null, pid: t?.live ? t.pid : null, made: t?.live ? t.made : null };
    };
  }
  // Whether a phone may have it: it was looked at, and its terminal is in this workspace now.
  mine(r, at) { return Boolean(r.shownBy) && r.ws && at(r.terminal)?.ws === r.ws; }
  // The same of one that may be over, for its page: its terminal may be gone then, but it's in no other workspace.
  shares(r, at) { const t = at(r.terminal); return Boolean(r.shownBy) && t !== undefined && (t.ws === r.ws || (t.ws === null && t.made === null)); }
  runs(boot) { const pid = pidIn(boot); return pid > 1 && lives(pid); }
  isWaiting(r) { return r.state === "pending" && this.now() < r.expiresAt && lives(r.pid); }
  // Those that wait or are being read, newest first, in the workspaces that are on.
  list(on) {
    const some = on.map((w) => [w, this.all(w.id).filter((r) => r.ws === w.id && (r.state === "reading" || this.isWaiting(r)))]).filter(([, l]) => l.length);
    if (!some.length) return [];
    const at = this.places();
    return some.flatMap(([, l]) => l.filter((r) => this.mine(r, at))).sort((a, b) => b.at - a.at);
  }
  // The asking session as a phone has it, or null: then what the request itself says.
  session(r) { return (this.reads.sessions.by.get(r.ws) ?? []).find((s) => s.id === r.terminal) ?? null; }
  who(r) { return this.session(r)?.name ?? (short(r.who || r.agent || "", 120) || "An agent"); }
  rows(on) { return this.list(on).map((r) => ({ ws: r.ws, read: r.id, since: r.at, until: r.expiresAt, who: this.who(r), words: askWords(this.told(r)) })); }
  // All that a page says of any of them may have changed when this has: also of those that are over, and of no other one.
  heard(on) { const at = this.places(); return JSON.stringify(on.map((w) => this.all(w.id).filter((r) => this.shares(r, at)))); }
  // What an alert goes by.
  word(on) { return this.list(on).map((r) => [r.ws, r.id, r.state]); }

  // --- with no window ---

  // Each second, while a phone is there or alerts are on.
  look() {
    const { gate, sessions } = this.reads, now = this.now();
    let open = null, at = null;
    for (const { id: ws } of gate.look().on) {
      const all = this.all(ws), waits = all.filter((r) => r.state === "pending"), results = all.some((r) => r.state === "reading" || (r.state === "done" && now - (r.endedAt ?? 0) < 90000));
      if (this.busy.has(ws) || (!waits.length && !results)) continue;
      open ??= sessions.windows(now).length > 0;
      const left = waits.filter((r) => now >= r.expiresAt || !lives(r.pid) || !r.shownBy || (r.shownBy !== this.boot && !lives(pidIn(r.shownBy))));
      if (open ? !left.some((r) => now - Math.max(r.at, this.openAt ?? 0) >= LEFT) : !left.length && now - (this.swept.get(ws) ?? 0) < EVERY) continue;
      if (left.length && now - (this.swept.get(ws) ?? 0) < 900) continue;
      this.sweep(ws, waits, (at ??= this.places()), now);
    }
    if (open === true) this.openAt ??= now; else if (open === false) this.openAt = null;
  }
  sweep(ws, waits, at, now) {
    this.boot ??= `${process.pid}@${startOf(process.pid)}`;
    const away = [], roots = [];
    for (const r of waits) {
      const t = at(r.terminal);
      if (t === undefined) continue;
      if (t.ws === ws) roots.push(`${r.id}=${t.pid ?? "?"}`);
      else if (now - r.at >= PLACED) away.push(`${r.id}=${t.ws ?? "?"}`); // else it's asked again
    }
    this.busy.add(ws);
    this.swept.set(ws, now);
    this.run(["sweep", "--ws", ws, "--boot", this.boot, ...(away.length ? ["--elsewhere", away.join()] : []), "--roots", roots.join() || "none"], LONGEST)
      .then((o) => { if (!o?.ok) this.log("one-time reads that wait:", o?.outcome ?? "no answer"); })
      .finally(() => { this.busy.delete(ws); this.reads.awake?.compare(); this.reads.on && this.reads.look(); });
  }
  // The command's one line, or null. What it says may name things, so only its word goes to the log. In a group of its own: what's
  // begun goes on without this program.
  // begun(stop): it can be stopped, with all that it started.
  run(args, longest, begun = null) {
    return new Promise((done) => {
      let out = "", child;
      try { child = spawn(this.node, [this.cli, ...args], { cwd: this.home, env: envOf(this.home), detached: true, stdio: ["ignore", "pipe", "ignore"] }); } catch { return done(null); }
      const stop = () => { try { process.kill(-child.pid, "SIGKILL"); } catch {} }, late = longest && setTimeout(stop, longest);
      begun?.(stop);
      child.stdout.setEncoding("utf8").on("data", (d) => { out = (out + d).slice(-65536); });
      child.on("error", () => { clearTimeout(late); done(null); });
      child.on("close", () => { clearTimeout(late); try { done(JSON.parse(out.trim().split("\n").pop())); } catch { done(null); } });
    });
  }
}
