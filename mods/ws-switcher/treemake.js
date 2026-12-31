// How a worktree for a pull request's branch is made: for the bell's and Needs you's Hand to agent (prhands.js) and for a phone (tree_open,
// phone/trouble.js), by one rule. Pure: the host gives io, so `node --test` can read it.
//
//   io: { git(cwd, args, ms) -> { code, stdout, stderr }, exists(path) -> whether it's there, named?(folder) -> how a message calls it }

import { firstLine, treePath, worktreeOf } from "./prhandfacts.js";

const MAKES = 600000, READS = 15000, PRUNES = 30000; // ms
const base = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
const failed = (e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) });

// Where Herdr's worktree menu puts new worktrees: `worktrees.directory` in settings.json, else ~/.herdr/worktrees
// (a copy of ws-board/main.js worktreeRoot: change both). text: that file's, or null.
export function rootFrom(text, home) {
  const userHome = String(home).replace(/\\/g, "/").replace(/\/$/, ""), fallback = `${userHome}/.herdr/worktrees`;
  let d = "~/.herdr/worktrees";
  if (text) { try { d = JSON.parse(text)?.worktrees?.directory ?? d; } catch {} }
  if (typeof d !== "string" || !d.trim()) return fallback;
  let p = d.trim().replace(/\\/g, "/");
  if (p === "~" || p.startsWith("~/")) p = userHome + p.slice(1);
  if (!p.startsWith("/") && !/^[A-Za-z]:\//.test(p)) return fallback;
  return p.replace(/\/+$/, "");
}

// The repo a folder is a checkout of: { repo: its main folder, name } (a bare repo hidden beside its worktrees,
// <project>/.bare, is named after its project), or null when it isn't one.
export async function gitRepo(io, folder) {
  const r = await io.git(folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"], READS).catch(() => null);
  if (!r || r.code !== 0) return null;
  const commonDir = r.stdout.trim().replace(/\/+$/, "");
  const repo = commonDir.endsWith("/.git") ? commonDir.slice(0, -5) : commonDir;
  return { repo, name: base(repo) === ".bare" ? base(repo.slice(0, -6)) : base(repo) };
}

// A worktree for a branch: the one git already has it checked out in (another card's, the orchestrator's, the repo folder itself)
// when its folder is there; else one where the board's Start makes them (ws-board/main.js makeWorktree), taken as it is when that
// folder is there, else made: the branch fetched from origin and checked out from there (tracking it) when it isn't local. A worktree
// git lists at a folder that's gone is cleared first (git worktree prune). Throws with git's first line (F2).
//   { path, made, fetched (origin's branch was just fetched), local (a local branch was checked out), repo, name }
export async function makeTree(io, { folder, branch, root }) {
  const git = (args, ms = MAKES) => io.git(folder, args, ms);
  const where = await gitRepo(io, folder);
  if (!where) throw new Error(`${io.named?.(folder) ?? base(folder)} isn't a git repository`);
  const { repo, name } = where;
  const got = await git(["fetch", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`]).catch(failed);
  const fetched = got.code === 0;
  const list = await git(["worktree", "list", "--porcelain"], READS).catch(() => null);
  const there = list?.code === 0 ? worktreeOf(list.stdout, branch) : null;
  if (there && !there.missing && (await io.exists(there.path))) return { path: there.path, made: false, fetched, local: false, repo, name };
  if (there) await git(["worktree", "prune"], PRUNES).catch(() => null);
  const path = treePath(root, name, branch);
  if (await io.exists(path)) return { path, made: false, fetched, local: false, repo, name };
  const local = (await git(["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], READS).catch(failed)).code === 0;
  if (!local && !fetched) throw new Error(firstLine(got.stderr, got.stdout) || `couldn't fetch ${branch} from origin`);
  const args = local ? ["worktree", "add", path, branch] : ["worktree", "add", "--track", "-b", branch, path, `origin/${branch}`];
  let r = await git(args).catch(failed);
  // Listed at this same folder, gone, and not marked prunable yet: cleared, then once more.
  if (r.code !== 0 && /missing but already registered worktree/i.test(String(r.stderr))) {
    await git(["worktree", "prune"], PRUNES).catch(() => null);
    r = await git(args).catch(failed);
  }
  if (r.code !== 0) throw new Error(firstLine(r.stderr, r.stdout) || "git worktree add failed");
  return { path, made: true, fetched, local, repo, name };
}

// Whether the worktree's branch lacks what origin's has (behind it, or both moved), so a push would be refused: its
// handText line. A local branch just checked out into a new worktree is fast-forwarded to origin's first (ff).
// fetched: origin's branch was fetched already, else it's fetched here. False whenever git can't say.
export async function differs(io, path, branch, { fetched = false, ff = false } = {}) {
  const git = (args, ms = 60000) => io.git(path, args, ms).catch(() => null);
  if ((await git(["rev-parse", "--abbrev-ref", "HEAD"], READS))?.stdout?.trim() !== branch) return false;
  if (!fetched && (await git(["fetch", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`], MAKES))?.code !== 0) return false;
  if (ff) await git(["merge", "--ff-only", `origin/${branch}`]);
  return (await git(["merge-base", "--is-ancestor", `origin/${branch}`, "HEAD"], READS))?.code === 1;
}
