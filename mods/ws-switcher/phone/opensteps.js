// A pull request that a phone opens or marks ready, and its title and text written by an agent: the steps of each as longjob.js does them, and how
// one that was cut off is read. The push is that of Push (gitsteps.js), and what gh is told and what its answers mean is the window's (prcreatefacts.js, mergefacts.js).
//
// GitHub is asked for an open pull request of the branch before anything is done, and once more right before one is made, so trying again after a
// broken line finds the first one and makes no second. Origin's branch is looked at last of all: what's opened has the commit that was shown on top, and no other.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createArgs, newestPr, parsePrUrl, prError } from "../prcreatefacts.js";
import { CONFIRM_WAITS, ghWhy, parsePull, viewArgs } from "../mergefacts.js";
import { PR_DRAFTER_NAMES, PR_DRAFT_TIMEOUT, allFailed } from "../prdrafter.js";
import { askDrafter, prPrompt, readBranch } from "../prprompt.js";
import { execOf, isIn, late, moved, no, pushed, pushes, stands, sum, theirs as onOrigin, unsure } from "./gitsteps.js";
import { programIn } from "./tools.js";

const MIN = 60000, AWAY = 10 * MIN; // ms after which nobody waits for a GitHub that doesn't answer
const MADE = [1000, 5000, 9000];    // ms between the looks for one that may have been made
const GH = 30000;

export const TITLE = 256, BODY = 60000; // characters, bytes
export const seenOpen = ({ item, branch, head }) => sum("open", [item, branch, head]);
export const textSum = (text) => crypto.createHash("sha256").update(text).digest("hex");
// GitHub's address of a repo as gh takes it, and as it's signed.
export const repoArg = ({ host, repo }) => (host === "github.com" ? repo : `${host}/${repo}`);
export const repoItem = ({ host, repo }) => `${host}/${repo}`.toLowerCase();

// The pull requests of a branch in its own repo: the args of the call, and { open, newest } of its answer, each newestPr()'s with `draft`, or null.
export const listArgs = (at, branch) => ["pr", "list", "--repo", repoArg(at), "--head", branch, "--state", "all", "--json", "number,url,state,headRefOid,isCrossRepository,isDraft", "--limit", "100"]; // forks may have a branch of that name, too
export function listed(text) {
  let all;
  try { all = JSON.parse(text); } catch { return null; }
  if (!Array.isArray(all)) return null;
  const one = (list) => { const p = newestPr(JSON.stringify(list)); return p && { ...p, draft: all.find((x) => x.number === p.number)?.isDraft === true }; };
  return { open: one(all.filter((p) => p?.state === "OPEN")), newest: one(all) };
}

// { open, newest }, or { why, r }: GitHub didn't say.
async function theirs(w) {
  const r = await w.ghRead(listArgs(w.job.repo, w.job.branch), { within: GH }), l = r.code === 0 ? listed(r.stdout) : null;
  return l ?? { why: ghWhy(r) ?? "refused", r };
}
const stepOf = (w) => { try { return JSON.parse(fs.readFileSync(path.join(w.dir, "step"), "utf8")); } catch { return null; } };
// gh never got through to GitHub, so nothing was done there.
const never = (r) => !r.late && r.code !== 0 && (["no_gh", "signed_out"].includes(ghWhy(r)) || /error connecting to|could not resolve host|no such host/i.test(r.stderr));
// A refusal of gh's in a phone's words. what gh itself said only where no word of ours says it.
const refused = (w, r, why = ghWhy(r)) => no(why ?? "refused", why ? {} : { said: w.said(prError("create", `${r.stderr}\n${r.stdout}`, { branch: w.job.branch, base: w.job.into }).text) });
const its = (w, p, more) => ({ is: "in", repo: w.job.key, number: p.number, url: p.url, draft: p.draft, ...more, card: "owed", facts: { ...w.job.facts, url: p.url } });

const open = {
  steps: ["looks", "pushes", "opens"],
  caps: { opens: MIN },
  async run(w) {
    const { branch, head, into, title, body, draft, repo } = w.job;
    w.step("looks");
    const other = await moved(w);
    if (other) return other;
    const had = await theirs(w);
    if (had.why) return refused(w, had.r, had.why === "refused" ? null : had.why);
    if (had.open) return its(w, had.open, { existed: true, pushed: false });
    let did = false;
    const at = await onOrigin(w);
    if (at && at !== head && (await isIn(w, head, at))) return no("changed", { pushed: true }); // somebody else's on top
    if (at !== head) {
      w.step("pushes");
      // The main branch is none that a pull request is opened from. Origin is asked which one that is; when even it doesn't know, the page has said which branch goes up.
      let p = await pushes(w, false);
      if (p.why === "asks") { if (p.known) return no("main", { pushed: false }); p = await pushes(w, true); }
      if (p.is !== "in") return p.is === "no" ? { ...p, pushed: false } : p;
      did = true;
    }
    w.step("opens");
    const again = await theirs(w);
    if (again.open) return its(w, again.open, { existed: true, pushed: did });
    if (again.why) return { ...refused(w, again.r, again.why === "refused" ? null : again.why), pushed: true };
    const there = await onOrigin(w);
    if (there !== head) return no(there === null ? "offline" : "changed", { pushed: there !== "" });
    const r = await w.gh([...createArgs({ base: into, branch, title, body, draft }), "--repo", repoArg(repo)]), url = r.code === 0 ? parsePrUrl(r.stdout) : null;
    if (url) return its(w, { ...url, draft }, { pushed: did });
    if (never(r)) return { ...refused(w, r), pushed: true };
    // Not clear: gh was stopped, or the line broke after GitHub had it. Then it's looked for before anything is said.
    const why = r.late ? "slow" : ghWhy(r), exists = prError("create", `${r.stderr}\n${r.stdout}`).exists, dim = r.code === 0 || r.code === null || Boolean(exists) || ["slow", "offline"].includes(why);
    let now = await theirs(w);
    for (const ms of dim ? MADE : []) { if (now.open) break; await w.sleep(ms); now = await theirs(w); }
    if (now.open) return its(w, now.open, { ...(exists && { existed: true }), pushed: did });
    if (now.why && dim) return { ...(await unsure(w)), pushed: true };
    return { ...refused(w, r, why), pushed: true };
  },
  // One that's open for that branch: in. None: it may still come for a minute, then it won't.
  async look(w) {
    const l = await theirs(w), up = await pushed(w), at = stepOf(w);
    if (l.open) return its(w, l.open, { pushed: up === true });
    if (l.why) return w.looked < AWAY ? { later: true } : unsure(w);
    if (at?.step === "opens" && Date.now() - at.at < MIN && w.looked < MIN) return { later: true };
    if (up === null && w.looked < AWAY) return { later: true };
    return { ...(await late(w)), pushed: up === true };
  },
};

// Title and text, by the first of the agents that can. Nothing is written but the prompt's way to it, and nobody is asked twice by itself.
const text = {
  steps: ["reads", "writes"],
  caps: { writes: PR_DRAFT_TIMEOUT },
  async run(w) {
    const { top, branch, into, base, ws, drafters, model, effort } = w.job, git = execOf(w), home = w.home;
    w.step("reads");
    const other = await moved(w);
    if (other) return other;
    // A template that's a link out of the repo isn't the repo's.
    const read = async (f) => { try { const at = fs.realpathSync(f); return f.startsWith(`${top}/`) && !at.startsWith(`${fs.realpathSync(top)}/`) ? null : fs.readFileSync(at, "utf8"); } catch { return null; } };
    const ref = base ? `refs/remotes/origin/${base}` : null, b = await readBranch({ exec: git, read }, { root: top, baseRef: ref, workspace: ws, home });
    let prompt;
    try { ({ prompt } = await prPrompt({ exec: git, read }, { root: top, branch, base: into, was: { base, ref, commits: b.commits }, cc: b.cc, decisionsOut: b.decisionsOut, workspace: ws, home, platform: "macos" })); }
    catch (e) { return e.none ? no("none") : no("into", { said: w.said(e.message) }); }
    w.step("writes");
    const exec = async (file, args, { cwd, timeout }) => {
      const opts = { cwd: cwd ?? w.phones }, bin = file === "sh" ? "/bin/sh" : file;
      if (!cwd) { const r = await w.read(bin, args, { ...opts, within: timeout }); return { ...r, code: r.code ?? -1 }; } // codex's own file for the answer's shape
      const r = await w.run(bin, args, { ...opts, cap: timeout });
      return { ...r, code: r.code ?? -1 };
    };
    const failed = [];
    for (const cli of drafters) {
      try {
        const bin = programIn(w.env, cli);
        if (!bin) throw new Error(`${cli} isn't installed`);
        const { title, body } = await askDrafter(exec, cli, { prompt, bin, model, effort });
        return { is: "in", title, text: body, by: PR_DRAFTER_NAMES[cli] };
      } catch (error) { failed.push({ cli, error }); }
    }
    return no("agent", { said: w.said(allFailed(failed)) });
  },
  async look() { return no("late"); },
};

// The pull request as GitHub has it now: parsePull()'s, or { why, r }.
async function view(w) {
  const r = await w.ghRead(viewArgs(w.job.ref), { within: GH }), p = r.code === 0 ? parsePull(r.stdout) : null;
  return p ?? { why: ghWhy(r) ?? "refused", r };
}
const ready = {
  steps: ["looks", "marks", "confirms"],
  caps: { marks: MIN },
  async run(w) {
    const { ref, head } = w.job;
    w.step("looks");
    const p = await view(w);
    if (p.why) return refused(w, p.r, p.why === "refused" ? null : p.why);
    if (p.state !== "open") return no("over", { state: p.state });
    if (p.head !== head) return no("changed");
    if (!p.draft) return { is: "in", already: true };
    w.step("marks");
    const r = await w.gh(["pr", "ready", String(ref.number), "--repo", repoArg(ref)]);
    if (never(r)) return refused(w, r);
    w.step("confirms");
    // gh's word alone doesn't count: ready is what GitHub says is no draft any more.
    let now = null;
    for (const ms of CONFIRM_WAITS) {
      if (ms) await w.sleep(ms);
      const x = await view(w);
      now = x.why ? now : x;
      if (now && !now.draft) return { is: "in" };
      if (now && r.code !== 0 && !r.late && !["slow", "offline"].includes(ghWhy(r))) return refused(w, r);
    }
    return { is: "unsure", stands: { pr: now ? { state: now.state, head: now.head, draft: now.draft } : null } };
  },
  async look(w) {
    const p = await view(w);
    if (p.why) return w.looked < AWAY ? { later: true } : { is: "unsure" };
    if (!p.draft && p.state !== "closed") return { is: "in" };
    if (p.state !== "open") return no("over", { state: p.state });
    return Date.now() - w.job.at < MIN && w.looked < MIN ? { later: true } : no("late");
  },
};

export const OPEN = { "pr-text": text, "pr-open": open, "pr-ready": ready };
