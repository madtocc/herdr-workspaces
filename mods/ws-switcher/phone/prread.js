// What GitHub says, asked with gh's own sign-in: the one place that asks for a phone's lists and pages. It only reads. Four at once, and none at
// all while GitHub asks this computer to wait.
//
// An answer is { data, errors } or { trouble: { why, said?, until? } }: why is mergefacts.js ghWhy()'s word, or "refused" with what was said.

import fs from "node:fs";
import crypto from "node:crypto";
import { clean, ghWhy, saidLine } from "../mergefacts.js";
import { masked } from "./does.js";
import { gh } from "./tools.js";

const AT_ONCE = 4;
const WITHIN = 30000;     // ms one may take
const FEW = 500;          // points left of GitHub's limit from which on it's asked less
const PAUSE = 300000;     // ms without a call when GitHub says to wait and not until when
const json = (t) => { try { return JSON.parse(t); } catch { return null; } };

export class PrRead {
  // dir: ~/.herdr/phone. ask: tools.js gh.
  constructor({ home, dir, ask = gh, now = Date.now, log = () => {} }) { Object.assign(this, { home, dir, ask, now, log, runs: 0, waits: [], hosts: new Map() }); }

  // Whether little is left of what GitHub allows an hour, on any host.
  few() { const now = this.now(); return [...this.hosts.values()].some((h) => h.few && h.reset > now); }
  said(text) { return clean(masked(String(text ?? "").replaceAll(this.home, "~")), 300); }

  // vars: strings and whole numbers. The query goes along as a file and each value as a variable, so nobody's text is ever part of a query.
  async query(host, { query, vars }, { within = WITHIN } = {}) {
    const file = `${this.dir}/run/ask-${crypto.randomBytes(8).toString("hex")}.graphql`;
    const words = Object.entries(vars).flatMap(([k, v]) => [Number.isInteger(v) ? "-F" : "-f", `${k}=${v}`]);
    try {
      fs.mkdirSync(`${this.dir}/run`, { recursive: true, mode: 0o700 });
      fs.writeFileSync(file, query, { mode: 0o600, flag: "wx" });
      return await this.gh(host, ["graphql", "-F", `query=@${file}`, ...words], within, (r) => {
        // What's there counts, also when one of the repos isn't: gh ends with 1 then.
        const { data, errors = [] } = json(r.stdout) ?? {};
        if (!data || typeof data !== "object") return null;
        const { remaining, resetAt } = data.rateLimit ?? {}, h = this.hosts.get(host) ?? {};
        this.hosts.set(host, { ...h, reset: Date.parse(resetAt ?? "") || h.reset || 0, few: remaining < FEW });
        return { data, errors: Array.isArray(errors) ? errors : [] };
      });
    } finally { fs.rmSync(file, { force: true }); }
  }
  // The files of a pull request with their patches, the first 100.
  files(host, repo, number, { within = WITHIN } = {}) {
    return this.gh(host, ["--method", "GET", `repos/${repo}/pulls/${number}/files?per_page=100&page=1`], within, (r) => { const data = r.code === 0 && json(r.stdout); return Array.isArray(data) ? { data, errors: [] } : null; });
  }

  async gh(host, args, within, take) {
    const until = performance.now() + within;
    await this.turn();
    try {
      const paused = this.hosts.get(host)?.paused, left = until - performance.now();
      if (paused > this.now()) return { trouble: { why: "limit", until: paused } };
      if (left < 100) return { trouble: { why: "slow" } };
      const r = await this.ask(["api", ...(host === "github.com" ? [] : ["--hostname", host]), ...args], { home: this.home, dir: this.dir, within: left });
      return take(r) ?? { trouble: this.trouble(host, r) };
    } finally { this.runs--; this.waits.shift()?.(); }
  }
  async turn() { while (this.runs >= AT_ONCE) await new Promise((r) => this.waits.push(r)); this.runs++; }
  trouble(host, r) {
    const why = ghWhy(r), now = this.now();
    if (why === "limit") {
      const h = this.hosts.get(host) ?? {}, until = h.reset > now ? h.reset : now + PAUSE;
      this.hosts.set(host, { ...h, paused: until });
      return { why, until };
    }
    return why ? { why } : { why: "refused", said: this.said(saidLine(r)) || "gh gave no answer" };
  }
}
