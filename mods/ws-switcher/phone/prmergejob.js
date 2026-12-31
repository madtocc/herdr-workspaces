// A merge that a phone asked for, as the job does it (longjob.js): the pull request read once more, `gh pr merge` with the commit that was shown and no
// other, then GitHub asked until it says what became of it. gh's own word never counts as a merge. prmerge.js is the worker's side.
//
// job.json has: ref { key, host, repo, number }, head, base, method (squash, merge, rebase), rows (whether a spec card names it), clones (the repo's
// folders here), of (each checkout's folder -> its clone). A merge leaves card: "owed" with facts, what prmergedfacts.js needs for the cards.

import { MERGE_TIMEOUT, clean, ghWhy, mergeArgs, viewArgs } from "../mergefacts.js";
import { mergeEnd } from "../mergeloop.js";
import { afterEach, onBranchOf } from "../prmergedfacts.js";
import { LOOK_QUERY } from "../prreadfacts.js";
import { PrRead } from "./prread.js";

const SETTLES = 120000; // ms after the press within which GitHub may still merge what it was asked for
const GIVES_UP = 600000; // ms that GitHub is asked for how it ended while it can't be reached
const no = (why, more) => ({ is: "no", why, ...more });
// What gh says when its line broke or GitHub stumbled: once it was asked for, that's no word of whether it was merged.
const BROKE = /\bHTTP 5\d\d\b|status code: 5\d\d|something went wrong while executing|\bEOF\b|broken pipe|stream error/i;
const broke = (ran) => ran.code === null || ["offline", "slow"].includes(ghWhy(ran)) || BROKE.test(ran.stderr ?? "");
// The branch it goes into, when that isn't the one that was signed for (GitHub moves a pull request by itself when the branch below it is merged and
// deleted), else null. GitHub has no "only into this one", so of a merge in the moment after the last look it's said where it went: into.
export const elsewhere = (node, base) => { const is = clean(node.baseRefName, 250); return is === base ? null : is; };

// The pull request as GitHub has it, with what `gh pr view` doesn't say: whether it's in a queue. { node }, { trouble } or { gone }.
async function now(work) {
  const { ref } = work.job, [owner, name] = ref.repo.split("/"), read = new PrRead({ home: work.home, dir: work.phones, ask: (args, { within }) => work.ghRead(args, { within }) });
  const r = await read.query(ref.host, { query: LOOK_QUERY, vars: { owner, name, number: ref.number } });
  return r.trouble ? r : r.data.repository?.pullRequest ? { node: r.data.repository.pullRequest } : { gone: true };
}
// How it ended, or null while it's open with that commit and in no queue. Merged with that commit is what was asked for, whoever did it. asked: gh was
// asked for it, so one that's still open and goes into another branch now may have been merged all the same.
async function ended(work, node, asked = false) {
  const same = node.headRefOid === work.job.head;
  if (node.state === "MERGED") return same ? merged(work, node) : no("over", { state: "merged" });
  if (node.state === "CLOSED") return no("over", { state: "closed" });
  if (!same || (!asked && elsewhere(node, work.job.base))) return no("changed");
  return node.isInMergeQueue ? { is: "in", result: "queued", ...(node.autoMergeRequest && { auto: true }) } : null;
}
const wentTo = (into) => (into ? { into } : {});
const merged = async (work, { headRefName: branch, isCrossRepository: fork, ...node }) => ({ is: "in", result: "merged", ...wentTo(elsewhere(node, work.job.base)), card: "owed", facts: await factsOf({ ...work.job, branch, fork }, (args) => work.ghRead(args), (at, args) => work.gitRead(at, args)) });
// What a merge does to its cards needs from git and GitHub: only a table's rows need more than its name. gh(args), git(folder, args): their answers.
export async function factsOf({ ref, head, rows, clones = [], of = {}, branch, fork = false }, gh, git) {
  const it = { number: ref.number, url: `https://${ref.host}/${ref.repo}/pull/${ref.number}`, state: "merged", mergedAt: null, head }, local = {};
  let onBranch;
  if (rows) {
    onBranch = await onBranchOf({ repo: viewArgs(ref)[4], branch, merged: it }, gh);
    it.mergedAt = onBranch?.find((p) => p.number === it.number)?.mergedAt ?? null;
    for (const c of clones) local[c] = await afterEach({ branch, merged: it, onBranch }, (args) => git(c, args));
  }
  return { key: ref.key, branch, ...(fork && { fork: true }), merged: it, ...(onBranch && { onBranch }), local, of };
}

export const MERGE = {
  keys: ({ item }) => [`pr:${item}`], steps: ["merges", "confirms"], caps: { merges: MERGE_TIMEOUT },

  async run(work) {
    const { ref, head, base, method } = work.job;
    work.step("merges");
    const was = await now(work);
    if (was.trouble) return no(was.trouble.why, { ...was.trouble });
    if (was.gone) return no("over", { state: "gone" });
    const before = await ended(work, was.node);
    if (before) return before.result === "merged" ? { ...before, already: true } : before;
    const ask = { method: method.toUpperCase(), head, base }, ran = await work.gh(mergeArgs(ref, ask));
    work.step("confirms");
    const { end, now: is } = await mergeEnd({ ask, ref, ran, gh: (args, within) => work.ghRead(args, { within }), sleep: work.sleep });
    if (end.result === "merged" || end.result === "already") {
      if (is.head !== head) return no("over", { state: "merged" });
      return { ...(await merged(work, { ...was.node, baseRefName: is.base })), ...(end.result === "already" && ran.code === 0 && { already: true }) };
    }
    if (end.result === "queued") return { is: "in", result: "queued", ...(end.auto && { auto: true }) };
    if (end.result === "closed") return no("over", { state: "closed" });
    if (end.result === "moved") return no("changed");
    // It was asked for, and GitHub can't be read or gh didn't come back: that nothing was merged isn't known.
    if (broke(ran) || (!is && ran.code !== 127)) return null;
    if (end.result === "refused" && is && is.base !== base) return no("changed");
    if (end.result === "refused") { const why = ghWhy(ran); return no(why ?? "refused", why ? {} : { said: work.said(end.line) }); }
    // gh went well and GitHub still says open: a base with a queue, of which gh says nothing where no one watches.
    const last = await now(work), its = last.node ? await ended(work, last.node, true) : null;
    return its ?? { is: "unsure", stands: { pr: { state: "open", head: is.head } } };
  },

  async look(work) {
    const r = await now(work), since = Math.max(work.looked, Date.now() - work.job.at);
    if (r.trouble) return work.looked < GIVES_UP ? { later: true } : { is: "unsure" };
    if (r.gone) return { is: "unsure" };
    return (await ended(work, r.node, true)) ?? (since < SETTLES ? { later: true } : elsewhere(r.node, work.job.base) ? no("changed") : no("refused", { said: "GitHub didn't merge it" }));
  },
};
