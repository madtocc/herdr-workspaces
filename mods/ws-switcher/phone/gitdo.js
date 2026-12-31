// Commit, Push and Pull from a phone: how a checkout stands, and the three presses.
//
//   git_look { ws, place, follow?, fresh? }       fresh: "Check again", so origin and GitHub are asked unless that was 5 seconds ago. How it stands: gitlook.js reads it, here come who works in it, what runs, its pull request
//   git_commit { ws, place, act, seen, message }  all that was shown, and only that
//   git_push { ws, place, act, seen, sure? }      sure: the person said yes to the main branch
//   git_pull { ws, place, act, seen }
//
// The deeds are gitsteps.js', each a long step (longs.js) with the checkout's own git folder as its key, so a phone has one of them at a time there.
// What a phone was shown comes back as `seen`; another state by now is `changed`, with how it stands in `now`.

import { fetchDue, reachWord, tookTooLong } from "../syncfacts.js";
import { runFetch } from "../sync.js";
import { workingIn } from "../mergefacts.js";
import { GIT, MESSAGE } from "./gitsteps.js";
import { canOf } from "./gitlook.js";
import { NAMES } from "./sessions.js";
import { read, toolEnv } from "./tools.js";

const WITHIN = 20000, FRESH = 5000;
const no = (why, more) => ({ is: "no", why, ...more });
const SEEN = /^[0-9a-f]{64}$/;
export const gitKey = (git) => `git:${git}`;

export class GitDo {
  // hand(ws, phone, { pr?, at }): who has what's wrong there in hand, or null (trouble.js).
  // pullOf(ws, place, branch, ask, fresh): what's known of the branch's pull request, without waiting: { pr: newestPr's or null, repo, item, items: all it's called (prs.js) } or { none: true }: origin isn't
  // on GitHub. null: nothing yet. ask: GitHub is asked when that's old, fresh: when it isn't of the last 5 seconds. propen.js sets it.
  constructor({ reads, does, longs, dir, home, hand = async () => null, now = Date.now, log = () => {} }) {
    Object.assign(this, { reads, gate: reads.gate, does, longs, dir, home, hand, now, log, heard: new Map(), fetching: new Map(), pullOf: async () => null });
    this.gate.add("git_look", "place", (phone, a, _l, on) => this.look(phone, on.ws, a), null, false, { what: "code", key: (_a, on) => on.ws });
    for (const what of ["commit", "push", "pull"]) {
      this.gate.add(`git_${what}`, "place", (phone, a, _l, on) => this.press(what, phone, on.ws, a), null, false, null, true);
      const its = GIT[what];
      longs.kind(what, { ...its, keys: ({ git }) => [gitKey(git)], tells: (e) => (e.late ? { late: true } : {}), nows: async (e, x) => ((e.why ?? x.why) === "changed" ? { now: await this.again(x) } : {}) });
    }
  }

  // What gitlook.js says of a checkout, read now: { state } or its facts.
  async raw(ws, place, fn = "git_look", more = {}) {
    const ground = await this.reads.files.fence.ground(ws), r = await this.reads.changes.ask(fn, { place, ...more }, ground, { within: WITHIN });
    if (!r) throw Object.assign(new Error("git took too long"), { word: "failed" });
    return r.ok;
  }
  // The agents at work in a checkout: { agents: [{ session?, name }], unsure? }. session: only of one that a phone may see.
  agents(top) {
    const e = this.reads.engine;
    if (e.state !== "running") return { agents: [], unsure: true };
    const all = [...e.terminals.values()].filter((t) => t.status?.state === "working"), agents = [];
    for (const t of all) {
      const [app] = workingIn(top, { agents: [{ address: "t", status: "working", app: t.status.app }], terminals: [{ address: "t", cwd: t.folder }] });
      if (app) agents.push({ ...(this.gate.sessionAt(t.id, t.made) && { session: t.id }), name: NAMES[app] ?? app });
    }
    return { agents };
  }
  async look(phone, ws, args) {
    await this.reads.ready(); // who works there
    const r = await this.raw(ws, args.place);
    return this.says(phone, ws, args.place, r, args.follow === true || args.fresh === true, args.fresh === true);
  }
  // r in a phone's words. No folder, no address: only names.
  async says(phone, ws, place, r, fetch = false, fresh = false) {
    if (r.state) return { state: r.state };
    const { s } = r, known = r.mac || !s.branch ? null : await this.pullOf(ws, place, s.branch, fetch, fresh).catch(() => null), busy = r.git && this.longs.busy(gitKey(r.git), phone.id);
    if (fetch && !r.mac && r.origin) this.fetch(ws, r, fresh);
    const hand = r.mac ? null : await this.hand(ws, phone, { at: r.top, ...(known?.pr?.state === "OPEN" && { pr: known.items }) }).catch(() => null);
    const trouble = r.common && this.heard.get(r.common)?.trouble;
    return { at: this.now(), place, repo: r.name, ...(s.branch && { branch: s.branch }), ...(s.head && { head: s.head }), ...(s.branch && s.isDefault && { main: true }), ...(s.base && { base: s.base }), ...(s.upstream && { upstream: s.upstream }),
      ahead: s.ahead ?? 0, behind: s.behind ?? 0, unpushed: s.unpushed ?? 0, ...(r.fetched && { fetched: r.fetched }), ...(trouble && { trouble }), files: r.files, count: r.count, ...(r.count > r.files.length && { more: true }),
      ...(r.mac ? { agents: [] } : this.agents(r.top)), ...(r.midway && { midway: r.midway }), ...(r.seen && { seen: r.seen }), ...(busy && { busy }), ...(known?.pr?.state === "OPEN" && { pr: { repo: known.repo, number: known.pr.number } }), ...(hand && { hand }), ...canOf(r, known?.pr ?? null, !known?.none) };
  }

  // Origin, asked at most every 4½ minutes for a repo, however that ended, or every 5 seconds by somebody who presses for it. Nobody waits for it: a nudge says that it's in.
  fetch(ws, r, fresh = false) {
    const had = this.heard.get(r.common), last = Math.max(r.fetched ?? 0, had?.at ?? 0);
    if (this.fetching.has(r.common) || !(fresh ? Math.abs(this.now() - last) >= FRESH : fetchDue({ last, now: this.now() }))) return;
    const env = toolEnv(this.home, this.dir);
    const exec = async (file, args, { cwd, timeout }) => { const x = await read(file === "sh" ? "/bin/sh" : file, args, { env, cwd, within: timeout }); return x.code === null ? { ...x, code: -1, stderr: `git took longer than ${timeout / 1000} seconds and was stopped` } : x; };
    this.fetching.set(r.common, runFetch(exec, { root: r.top }).then(({ ok, out }) => {
      const why = ok ? null : reachWord(out) ?? (tookTooLong(out) ? "slow" : "refused");
      this.heard.set(r.common, { at: this.now(), trouble: why && { why, ...(why === "signed_out" && { at: "git" }) } });
      if (this.heard.size > 500) this.heard.delete(this.heard.keys().next().value);
    }).catch((e) => this.log("fetching:", e?.name)).finally(() => { this.fetching.delete(r.common); this.gate.nudge("code", ws); }));
  }

  // --- the presses ---

  press(what, phone, ws, { place, act, seen, message, sure }) {
    const text = typeof message === "string" ? message.trim() : "";
    return this.does.once({ phone, ws, what, act, asked: [place, seen ?? null, ...(what === "commit" ? [text] : what === "push" ? [sure === true] : [])] }, async (run) => {
      Object.assign(run.entry, { place, of: phone }); // for again(), never on the disk
      if (what === "commit" && (!text || text.length > MESSAGE || text.includes("\0"))) return no(text.length > MESSAGE ? "long" : "text");
      if (typeof seen !== "string" || !SEEN.test(seen)) return no("changed");
      const m = await this.longs.may(ws, place);
      if (m.why) return no(m.why);
      const r = await this.raw(ws, place);
      if (r.state) return no("folder");
      const busy = this.longs.busy(gitKey(r.git), phone.id); // before `changed`: a commit that runs has changed it already
      if (busy) return no("running", { now: busy });
      if (r.mac) return no("mac");
      if (r.midway && (what === "pull" || (what === "commit" && r.midway !== "merge"))) return no("midway");
      if (!r.s.branch) return no("branch");
      if (r.seen[what === "commit" ? "commit" : "push"] !== seen) return no("changed");
      if (what === "commit" && r.conflicts) return no("conflicts");
      if (what === "commit" && !r.count && r.midway !== "merge") return no("none");
      const { s, top, git, common } = r, main = what !== "commit" && s.isDefault;
      return this.longs.go(run, { ws, keys: [gitKey(git)], look: { what, on: `${r.name} · ${s.branch}`.slice(0, 120), ...(what === "commit" ? { how: `${r.count} ${r.count === 1 ? "file" : "files"}` } : main ? { how: "main" } : {}) },
        job: { top, git, common, branch: s.branch, head: s.head, seen, n: what === "commit" ? r.count : s.unpushed, ...(what === "commit" && { message: text }), ...(what === "push" && { sure: sure === true }) } });
    });
  }
  // How it stands by now, beside `changed`. After a start of this program the place isn't known any more, and the app looks by itself.
  async again(x) {
    if (!x.place || !x.of) return null;
    try { return await this.says(x.of, x.ws, x.place, await this.raw(x.ws, x.place)); } catch { return null; }
  }
}
