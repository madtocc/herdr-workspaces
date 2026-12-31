// The long step that makes a worktree for a pull request's branch (`tree-open`), as longs.js and longjob.js take it: tree_open in trouble.js asks for it.
// Made by the one rule of the window's Hand to agent (treemake.js), then the repo's setup script, when it's allowed on the Mac, once. What was
// made stays, whatever that says, and the next one who asks finds it. The folders come from the worker: nothing of a path was ever on the line,
// and what's said of one here (facts) longs.js keeps on the Mac.

import fs from "node:fs";
import { firstLine, treePath, worktreeOf } from "../prhandfacts.js";
import { reachWord } from "../syncfacts.js";
import { differs, makeTree } from "../treemake.js";
import { isSetUp, loadScripts, markSetUp, runScript } from "../treescripts.js";
import { same } from "./fence.js";
import { under } from "./homes.js";
import { scriptIo } from "./treejobs.js";

const no = (why, more) => ({ is: "no", why, ...more });
const LONG = 600000, READS = ["rev-parse", "show-ref", "merge-base"]; // ms for a fetch, a big folder or a script. git's words that only read
const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
const text = (f) => { try { return fs.readFileSync(f, "utf8").trim(); } catch { return null; } };

// How the folder is: "whole", "half" (git was stopped in it: it keeps it locked till all is there, and writes its index last), "other" (none of this
// repo's, or on another branch) or "none".
async function stateOf(work, at, { git, branch }) {
  if (!fs.existsSync(at)) return "none";
  const r = await work.gitRead(at, ["rev-parse", "--path-format=absolute", "--git-common-dir", "--absolute-git-dir", "--show-toplevel"]), [common, own, top] = r.stdout.trim().split("\n");
  if (r.code !== 0 || !same(real(common), real(git)) || !same(real(top), real(at))) return "other";
  if (text(`${own}/locked`) === "initializing" || !fs.existsSync(`${own}/index`)) return "half";
  return (await work.gitRead(at, ["symbolic-ref", "--short", "-q", "HEAD"])).stdout.trim() === branch ? "whole" : "other";
}
// The repo's setup script, when it's to run in there: its line, or null. Only in a worktree where Herdr makes them, and once.
async function setupOf(work, io, at, repo) {
  const { ws, root } = work.job, all = under(real(at), real(root)) ? await loadScripts(io, ws).catch(() => null) : null, { line, allowed } = all && !all.error ? all.scriptOf(repo, "setup") : {};
  return line && allowed && !(await isSetUp(io, at)) ? line : null;
}
const ioOf = (work) => ({ ...scriptIo(work.home), exec: (file, args) => work.read(file, args) });

// job: { main: the repo's folder, git: its common git folder, remote: the one that has the pull request, branch, root: where new ones go, mine: the folders of this workspace's checkouts of it }
export const OPEN_TREE = {
  keys: ({ git, branch }) => [`git:${git}#${branch}`],
  steps: ["fetches", "makes", "script"], caps: { fetches: LONG, makes: LONG, script: LONG },
  async run(work) {
    const { main, git: common, branch, root, mine, ws, remote } = work.job;
    let got = null, t;
    const io = {
      exists: (p) => fs.existsSync(p),
      git: async (cwd, args, ms) => {
        if (READS.includes(args[0]) || args[1] === "list") return work.gitRead(cwd, args, { within: ms });
        work.step(args[0] === "fetch" ? "fetches" : "makes");
        const r = await work.git(cwd, args, { cap: ms });
        if (args[0] === "fetch") got = r;
        return r;
      },
    };
    try { t = await makeTree(io, { folder: main, branch, root, remote }); } catch (e) {
      const word = got && got.code !== 0 ? (got.late ? "slow" : reachWord(got.stdout)) : null, { left } = await this.stands(work);
      if (left === "half") return { is: "unsure", stands: { branch, said: "partly made" } };
      return word ? no(word, word === "signed_out" ? { at: "git" } : {}) : no("refused", { said: work.said(firstLine(e?.message)) });
    }
    const at = t.path, is = await stateOf(work, at, work.job);
    // Its branch is checked out somewhere that isn't this workspace's to use.
    if (is === "whole" && !t.made && ![...mine, treePath(root, t.name, branch)].some((p) => same(real(p), real(at)))) return no("mac");
    if (is !== "whole") return no("refused", { said: work.said(is === "half" ? `git was stopped while it made ${at}, so files may be missing` : `${at} is there already, and isn't this branch's`) });
    if (t.made && t.local && t.fetched) await differs(io, at, branch, { fetched: true, ff: true, remote });
    const its = ioOf(work), line = await setupOf(work, its, at, t.name);
    if (line) {
      let code = null;
      work.step("script");
      const r = await runScript({ run: async (file, args, { cwd }) => { const r = await work.run(file, args, { cwd, cap: LONG, one: true }); code = r.code; return r; } }, line, { path: at, main: t.repo, branch, ws }, { lines: 20 });
      if (!r.ok) return no("script", { ...(code !== null && { code }), lines: work.lines(r.tail) });
      await markSetUp(its, at);
    }
    return { is: "in", facts: { at, git: common } };
  },
  // What git left: { left: stateOf()'s, at }.
  async stands(work) {
    const { main, branch, root, git } = work.job, r = await work.gitRead(main, ["worktree", "list", "--porcelain"]), there = r.code === 0 ? worktreeOf(r.stdout, branch) : null;
    const repo = String(git).replace(/\/\.git$/, "").split("/").at(-1), at = there?.path ?? treePath(root, repo, branch), left = await stateOf(work, at, work.job);
    return { at, repo, left: there && left === "none" ? "half" : left };
  },
  // It makes nothing anew. One whose setup didn't end isn't said to be ready.
  async look(work) {
    const { branch, git } = work.job, { at, repo, left } = await this.stands(work);
    if (left === "half") return { is: "unsure", stands: { branch, said: "partly made" } };
    return left === "whole" && !(await setupOf(work, ioOf(work), at, repo)) ? { is: "in", facts: { at, git } } : no("late", { stands: { branch } });
  },
};
