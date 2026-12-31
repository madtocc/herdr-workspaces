// The two long steps of a worktree, as longs.js and longjob.js take them: brought up to date with its base (`tree-update`), and taken away
// (`tree-remove`). What the phone was shown is looked at anew here, right before the deed. The folders come from the worker, out of
// git's own lists: nothing of a path was ever on the line.
//
// Update goes by the Worktrees screen's own rule (treeupdate.js). Removal is git's own, which refuses what isn't clean; --force only for one whose
// open files were shown and signed for, while exactly these are what would be lost. The branch always stays, and nothing is
// removed after a new start.

import fs from "node:fs";
import path from "node:path";
import * as facts from "../treesfacts.js";
import { readBase, updateTree } from "../treeupdate.js";
import { loadScripts, runScript } from "../treescripts.js";
import { reachWord, refsBusy } from "../syncfacts.js";
import { same } from "./fence.js";
import { midway } from "./gitwords.js";
import { carries, inside, seenOf, sessionsIn, sessionsOf, stateOf } from "./treeread.js";
import { lockOf } from "./tools.js";

const no = (why, more) => ({ is: "no", why, ...more });
const LONG = 600000; // ms for a merge with its hooks, a script, or a big folder
const DISK = 60000; // ms for a look through all of its folders: nobody waits for it here
const SLOW = 1000, TRIES = 3; // ms after which what the disk said before the engine was asked is old, and how often both are asked

// git as treeupdate.js asks it: reading but for what's named here.
const reads = (work) => async (folder, args, within) => { const r = await work.gitRead(folder, args, { within }); return { ok: r.code === 0, out: r.stdout.trim(), err: r.stderr.trim() }; };
const does = async (work, folder, args, cap) => { const r = await work.git(folder, args, { cap }); return { ok: r.code === 0, out: r.stdout.trim(), err: r.stderr.trim(), code: r.code, late: r.late }; };
const asks = (work, at) => async (args) => { const r = await work.gitRead(at, ["--no-optional-locks", "-c", "core.fsmonitor=false", ...args], { within: 60000 }); return { code: r.code, out: r.stdout }; };
// Whether the folder is still that checkout, and not another one put in its place.
const its = async (work, at, git) => { const r = await work.gitRead(at, ["rev-parse", "--absolute-git-dir"]); return r.code === 0 && same(r.stdout.trim(), git); };

// --- up to date ---

// job: { place, tree, git, main, branch, head, seen }. tree: its folder
export const UPDATE = {
  keys: ({ git }) => [`git:${git}`],
  steps: ["fetches", "merges"], caps: { fetches: 120000, merges: LONG },
  async run(work) {
    const { place, tree: at, git: folder, main, branch, head, seen } = work.job, git = reads(work);
    if (!(await its(work, at, folder))) return no("changed");
    const b = await readBase({ git, facts }, main), now = await git(at, ["rev-parse", "HEAD"]), on = await git(at, ["symbolic-ref", "--short", "-q", "HEAD"]);
    if (!on.ok || on.out !== branch) return no("branch");
    if (seenOf({ place, branch: on.out, head: now.out, base: b.base }) !== seen || now.out !== head) return no("changed");
    let code = null, slow = false;
    const r = await updateTree({
      facts, ready: () => work.locked(folder, [at]),
      git: async (dir, args, within) => {
        if (args[0] !== "merge") return git(dir, args, within);
        work.step("merges");
        const m = await does(work, dir, args);
        if (args[1] !== "--abort") code = m.code;
        return m;
      },
      fetch: async (dir, spec) => {
        work.step("fetches");
        const args = ["fetch", "--quiet", "--no-tags", spec.remote, spec.branch];
        let f = await does(work, dir, args);
        if (!f.ok && !f.late && refsBusy(f.out)) f = await does(work, dir, args);
        slow = f.late;
        return f;
      },
    }, { path: at, branch }, { main, base: b.base, fetch: b.fetch });
    if (r.is) return r; // another git has the index
    if (r.kind === "merged" || r.kind === "current") return { is: "in", head: r.head, n: r.n ?? 0 };
    const stands = async (more) => ({ is: "unsure", stands: { ...(await standsAt(work, at, folder)), ...more } });
    if (r.why === "stuck") return stands({ midway: "merge" });
    if (r.why === "moved" || r.whole === false) return stands({});
    if (r.kind === "conflict") return no("conflict", { hand: true, files: r.files.slice(0, 20).map((f) => work.said(f)) });
    if (r.why === "dirty") return no("dirty", { open: r.dirty });
    if (r.why === "fetch") { const word = slow ? "slow" : reachWord(r.said); return word ? no(word, word === "signed_out" ? { at: "git" } : {}) : no("refused", { said: work.said(r.line) }); }
    if (r.why === "late") return no("late", { stands: await standsAt(work, at, folder) });
    if (r.why === "hook") return no("hook", { code, lines: work.lines(r.said) });
    return ["midway", "branch", "changed"].includes(r.why) ? no(r.why) : no("refused", { said: work.said(r.line) });
  },
  // It takes nothing back: somebody may be settling that merge by now.
  async look(work) {
    const { tree: at, git: folder, main, head } = work.job, git = reads(work), s = await standsAt(work, at, folder), unsure = { is: "unsure", stands: s };
    if (!(await its(work, at, folder)) || s.midway || s.lock || s.head === undefined) return unsure;
    const ref = (await readBase({ git, facts }, main)).behindRef, has = ref && (await git(at, ["merge-base", "--is-ancestor", ref, "HEAD"])).ok;
    if (has && !s.dirty) return { is: "in", head: s.head, n: s.head === head ? 0 : Number((await git(at, ["rev-list", "--count", `${head}..${ref}`])).out) || 0 };
    return s.head === head && !s.dirty ? no("late", { stands: s }) : unsure;
  },
};
async function standsAt(work, at, folder) {
  const git = reads(work), [head, on, st, mid, lock] = [await git(at, ["rev-parse", "HEAD"]), await git(at, ["symbolic-ref", "--short", "-q", "HEAD"]), await git(at, ["--no-optional-locks", "status", "--porcelain"]), await midway(folder), await lockOf(folder, [at])];
  return { ...(on.ok && { branch: on.out }), ...(head.ok && { head: head.out }), ...(st.ok && { dirty: st.out.split("\n").filter(Boolean).length }), ...(mid && { midway: mid.what }), ...(lock && { lock }) };
}

// --- taken away ---

// Why one can't be removed from a phone, or null. s: stateOf(). sessions: those in it, or null when nobody can say. busy: its disk wasn't looked through in
// time, so whether a repo lies in it isn't known; what's known for sure is said first.
export function whyKept({ main = false, carried = false, locked = null, sessions, s }) {
  if (main || carried || s.nested) return "mac";
  if (locked !== null) return "locked";
  if (s.midway) return "midway";
  if (!s.head) return "branch";
  return sessions === null ? "engine" : sessions.length ? "session" : s.late ? "busy" : null;
}
// The repo's line that runs before one is removed: { line, allowed }. Settings that can't be read may hold one: then it isn't allowed.
export async function scriptOf(io, ws, repo) {
  try {
    const all = await loadScripts(io, ws);
    return all.error ? { line: "?", allowed: false } : all.scriptOf(repo, "archive");
  } catch { return { line: "?", allowed: false }; }
}
export const scriptIo = (home) => ({ home: () => home, readTextFile: (f) => fs.promises.readFile(f, "utf8").catch((e) => { if (e.code === "ENOENT") return null; throw e; }) });

const gone = (f) => !fs.existsSync(f) && !fs.lstatSync(f, { throwIfNoEntry: false });
// As git lists that worktree now: { x, others, locked }. x: null when it has none there.
async function listed(work, { main, at }) {
  const r = await work.gitRead(main, ["-c", "core.quotePath=false", "worktree", "list", "--porcelain"]);
  if (r.code !== 0) throw new Error("git worktree list");
  const all = facts.parseList(r.stdout), x = all.find((o) => same(o.path, at)) ?? null;
  return { x, others: all.map((o) => o.path), locked: x && facts.lockedReason(r.stdout, x.path), entry: r.stdout.split("\n").some((l) => l.startsWith("worktree ") && same(l.slice(9), at)) };
}
// How it is after git was told to take it away, or was cut off in it: "gone", "whole" or "half". ignored: the names of what git ignores, as they were right before.
async function after(work, t, ignored) {
  const { x, entry } = await listed(work, t), away = gone(t.at);
  if (away && !entry) return "gone";
  if (away || !x || !(await its(work, t.at, t.git))) return "half";
  const s = await stateOf(asks(work, t.at), { at: t.at, gitDir: t.git, merged: t.merged, full: true }).catch(() => null);
  return s && s.head === t.head && s.bare === t.bare && !fresh(ignored, s.ignored).length ? "whole" : "half";
}

// Those of the names that weren't there before.
const fresh = (now, before) => { const had = new Set(before); return now.filter((p) => !had.has(p)); };

// begins(ignored): right before git is told to.
async function remove(work, t, begins) {
  const kept = (why, more) => ({ is: "kept", why, ...more }), { job } = work, git = reads(work);
  // Nothing in here waits for somebody else but the engine, and git's own word comes after that, so it's the last there is.
  const looks = async () => {
    if (!(await its(work, t.at, t.git))) return kept("changed");
    const l = await listed(work, t), base = (await readBase({ git, facts }, t.main)).base;
    if (!l.x) return kept("changed");
    let own, sessions;
    for (let n = 1, slow = true; slow; n++) {
      if (n > TRIES) return kept("engine");
      own = await inside(t.at, DISK);
      const from = performance.now();
      sessions = await sessionsOf(job.socket);
      slow = sessions !== null && performance.now() - from > SLOW;
    }
    const s = await stateOf(asks(work, t.at), { at: t.at, gitDir: t.git, merged: t.merged, own, full: true });
    const why = whyKept({ main: l.x.main, carried: carries(t.at, l.others), locked: l.locked, sessions: sessions && sessionsIn(sessions, t.at, l.others), s });
    if (why) return kept(why);
    // bare is null for one that has nothing unsaved. Without a signature it was null. What git ignores may only have become less.
    return seenOf({ place: t.place, branch: s.branch, head: s.head, base }) !== t.seen || s.bare !== t.bare || fresh(s.ignored, t.ignored).length ? kept("changed") : { s };
  };
  work.step("looks");
  const first = await looks();
  if (first.is) return first;
  const { line, allowed } = await scriptOf(scriptIo(work.home), job.ws, t.repo);
  if (line) {
    if (!allowed) return kept("script");
    work.step("script");
    const r = await runScript({ run: (file, args, { cwd }) => work.run(file, args, { cwd, cap: LONG, one: true }) }, line, { path: t.at, main: t.main, branch: t.branch, ws: job.ws }, { lines: 20 });
    if (!r.ok) return kept("script", { lines: work.lines(r.tail) });
  }
  // At the very last, once all that's waited for is over: who came meanwhile, and what was saved meanwhile. Nothing may stand between this and git.
  work.step("removes");
  if (await work.locked(t.git, [t.at])) return kept("running");
  const last = await looks();
  if (last.is) return last;
  if (fs.existsSync(`${t.git}/index.lock`)) return kept("running");
  begins(last.s.ignored);
  const r = await does(work, t.main, ["worktree", "remove", ...(t.bare && last.s.files.length ? ["--force"] : []), t.at], LONG), is = await after(work, t, last.s.ignored);
  if (is === "gone") return { is };
  return is === "whole" ? kept(r.late ? "late" : "refused", { said: work.said(facts.firstLine(r.out, r.err)) }) : { is: "half" };
}

// What a phone hears of all of them. The first why is that of the press when none went.
export function ended(trees, list) {
  const half = trees.find((t, i) => list[i].is === "half"), done = trees.map((t, i) => ({ place: t.place, branch: t.branch ?? "", ...list[i], ...(list[i].is === "half" && { is: "unsure" }) }));
  if (half) return { is: "unsure", stands: { branch: half.branch ?? "", said: "partly removed" }, done };
  const went = trees.filter((_t, i) => list[i].is === "gone"), freed = went.reduce((n, t) => n + (t.size ?? 0), 0);
  return went.length ? { is: "in", done, ...(freed > 0 && { freed }) } : no(done[0].why, { done });
}

// job: { socket, trees: [{ place, at, git, main, repo, branch, head, seen, bare, ignored, merged, size, kept? }] }. repo: its name in worktrees.json. kept: it never comes
// to this one, and why. done.json in the step's folder: { list, begun }, how those before ended,
// and when git was told to take the next one away the names of what it ignored in it.
const doneAt = (work) => path.join(work.dir, "done.json");
const notes = (work, value) => { const f = doneAt(work); fs.writeFileSync(`${f}.new`, JSON.stringify(value), { mode: 0o600 }); fs.renameSync(`${f}.new`, f); };
const noted = (work) => { try { return JSON.parse(fs.readFileSync(doneAt(work), "utf8")); } catch { return {}; } };
export const REMOVE = {
  keys: ({ trees }) => trees.filter((t) => !t.kept).map((t) => `git:${t.git}`),
  steps: ["looks", "script", "removes"], caps: { looks: 120000, script: LONG, removes: LONG },
  async run(work) {
    const list = [], { trees } = work.job;
    for (const t of trees) {
      let begun = null, r;
      try { r = t.kept ? { is: "kept", why: t.kept } : await remove(work, t, (ignored) => { notes(work, { list, begun: ignored }); begun = ignored; }); }
      catch (e) { process.stderr.write(`${String(e?.stack ?? e).slice(0, 2000)}\n`); r = begun && (await after(work, t, begun).catch(() => "half")) !== "whole" ? { is: "half" } : { is: "kept", why: "busy" }; }
      list.push(r);
      notes(work, { list, begun: null });
    }
    return ended(trees, list);
  },
  async look(work) {
    const { trees } = work.job, { list = [], begun = null } = noted(work), late = { is: "kept", why: "late" };
    if (begun && trees[list.length]) { const is = await after(work, trees[list.length], begun); list.push(is === "whole" ? late : { is }); }
    for (const t of trees.slice(list.length)) list.push(t.kept ? { is: "kept", why: t.kept } : late); // git was never told of these
    return ended(trees, list);
  },
};
