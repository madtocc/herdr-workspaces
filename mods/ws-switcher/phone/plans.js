// How much of each plan is used, for a phone: every account of Settings > Accounts with all its limits, as its program's own usage
// report says them. The call is `plans` { follow?, again? }, the nudge `plans`.
//
// The numbers are in one place, ~/.herdr/cache/accounts.json, which herdr-ws-account writes: whoever asks (this, Herdr's status bar,
// Settings), all the others see it. This only starts `herdr-ws-account usage`, one at a time, and only while a phone has the page
// open. An ask costs no turn. After one that failed the last numbers stay, with their age.
//
// No address ever leaves: an account has the name it was given in Herdr, else "Claude 2", and of the cache only the numbers are kept
// here. The program's own words are read by nobody.

import fs from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { AGENTS, normalize, nameOnly } from "../accounts/facts.js";
import { programEnv } from "./accounts.js";
import { sumOf } from "./alwaysreads.js";

const EVERY = 10 * 60000;       // an account is asked for again after this
const AWAY = 6 * 3600000;       // one that's signed out, tells no numbers or whose program isn't there
const AGAIN = 60000;            // the person asked for it: not sooner after the last try than this
const LONGEST = 75000;          // the program has 60 seconds, by herdr-ws-account's own clock
const MOST = 40;                // limits of one account
const STORE = ".herdr/accounts.json", CACHE = ".herdr/cache/accounts.json";
const OFF = { off: "usage" };

const isNum = (v) => typeof v === "number" && Number.isFinite(v), time = (v) => (isNum(v) && v > 0 ? v : null);
const rowOf = (r) => (r && isNum(r.pct) ? { label: typeof r.label === "string" && !r.label.includes("@") ? r.label.slice(0, 60) : "Limit", pct: r.pct, resets: time(r.resets) } : null);
// Of the cache only what's told: an address in it isn't kept.
export function cacheOf(text) {
  let all = null;
  try { all = JSON.parse(text); } catch {}
  const out = { bins: {}, of: {} };
  for (const [k, v] of Object.entries(all && typeof all === "object" ? all : {})) {
    if (k.startsWith("bin:")) out.bins[k.slice(4)] = v;
    else if (v && typeof v === "object") out.of[k] = { signedIn: v.signedIn ?? null, askAt: time(v.askAt), none: v.none === true, at: time(v.rowsAt), rows: time(v.rowsAt) && Array.isArray(v.rows) ? v.rows.map(rowOf).filter(Boolean).slice(0, MOST) : [],
      tried: v.rowsAt === undefined ? null : time(v.usageAt) }; // a try from before the limits were kept says nothing of them
  }
  return out;
}

export class Plans {
  // cli, every, away, again, longest: for a test.
  constructor({ reads, home, dir = `${home}/.herdr/phone`, node = process.execPath, cli = fileURLToPath(new URL("../accounts/cli.js", import.meta.url)), now = Date.now, log = () => {}, every = EVERY, away = AWAY, again = AGAIN, longest = LONGEST }) {
    Object.assign(this, { reads, home, dir, node, cli, now, log, every, away, again, longest, gate: reads.gate, run: null, tried: new Map(), wanted: new Set(), was: null, stopped: false });
    this.gate.add("plans", "none", (_p, a) => this.answer(a), null, false, { what: "plans" });
  }

  off() { return this.reads.features().usage === false; }
  followed() { return [...this.gate.watching].some((l) => this.gate.hears(l, "plans", null)); }

  // Every account as it stands: what's sent, with its key here and when it's asked again.
  all() {
    const file = (f, fn, none) => this.reads.needs.file(`${this.home}/${f}`, fn, none), cache = file(CACHE, cacheOf, cacheOf("")), found = {}, now = this.now(), followed = this.followed();
    for (const a of AGENTS) try { found[a] = fs.readdirSync(`${this.home}/.herdr/accounts/${a}`, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { found[a] = []; }
    const store = normalize(file(STORE, JSON.parse, null), found);
    return AGENTS.flatMap((agent) => {
      const { accounts, default: uses } = store[agent], missing = cache.bins[agent] === false; // its program isn't on this Mac
      return accounts.map((a, i) => {
        const key = `${agent}:${a.id}`, c = cache.of[key] ?? { signedIn: null, askAt: null, none: false, at: null, rows: [], tried: null }, mine = this.tried.get(key) ?? null;
        const tried = Math.max(c.tried ?? 0, mine ?? 0) || null, asked = this.run?.key === key || (c.askAt !== null && c.askAt > (tried ?? 0) && Math.abs(now - c.askAt) < this.longest), none = c.none && !c.rows.length;
        const is = asked || (tried === null && followed) ? "asking" : c.signedIn === false ? "signed-out" : none ? "none" : tried !== null && c.at !== null && c.at >= tried ? "here" : "failed";
        const waits = missing || none || c.signedIn === false ? this.away : this.every, age = tried === null ? Infinity : Math.abs(now - tried);
        return { key, agent, id: a.id, tried, due: !asked && (age >= waits || (this.wanted.has(key) && age >= this.again)), hidden: missing && accounts.length === 1,
          says: { key: a.id, agent, name: nameOnly(agent, a, i), uses: a.id === uses, is, at: c.at, tried, rows: c.rows } };
      });
    });
  }
  list(all = this.all()) { const plans = all.filter((x) => !x.hidden).map((x) => x.says); return { n: sumOf(plans), plans }; }

  answer({ again }) {
    if (this.off()) return OFF;
    if (again === true) for (const x of this.all()) if (x.tried === null || Math.abs(this.now() - x.tried) >= this.again) this.wanted.add(x.key);
    this.next();
    const l = this.list();
    this.was ??= l.n;
    return l;
  }

  // One after another, the one that waited longest first.
  next() {
    if (this.stopped || this.run || !this.followed() || this.off()) return;
    const [x] = this.all().filter((y) => y.due).sort((a, b) => (a.tried ?? 0) - (b.tried ?? 0));
    if (!x) return;
    this.wanted.delete(x.key);
    let child;
    const run = this.run = { key: x.key };
    const over = () => {
      if (this.run !== run) return;
      clearTimeout(run.timer);
      this.run = null;
      if (this.all().find((y) => y.key === x.key)?.tried === x.tried) this.tried.set(x.key, this.now()); // it wrote nothing down
      this.look();
    };
    try { child = spawn(this.node, [this.cli, "usage", x.agent, x.id, "--all"], { cwd: this.home, env: programEnv(this.home, this.dir), detached: true, stdio: "ignore" }); }
    catch (e) { this.log("a plan's numbers: it didn't start:", e?.code ?? "?"); return over(); }
    child.on("error", (e) => { this.log("a plan's numbers: it didn't start:", e?.code ?? "?"); over(); });
    child.on("exit", over);
    child.unref();
    run.timer = setTimeout(() => { try { process.kill(-child.pid, "SIGKILL"); } catch {} }, this.longest);
    run.timer.unref();
  }

  // Each second, from the worker's look.
  look() {
    if (this.stopped || !this.followed()) { this.was = null; this.wanted.clear(); return; }
    try {
      this.next();
      const now = this.off() ? "off" : this.list().n;
      if (this.was !== null && this.was !== now) this.gate.nudge("plans");
      this.was = now;
    } catch (e) { this.log("the plans' numbers:", String(e?.stack ?? e).slice(0, 2000)); }
  }
  // One that runs goes on without this program, and ends by its own clock.
  stop() { this.stopped = true; clearTimeout(this.run?.timer); }
}
