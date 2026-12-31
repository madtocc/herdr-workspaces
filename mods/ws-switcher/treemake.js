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

// Which remote of a folder has a pull request's branch: { remote } (repo: where the pull request is, "owner/name"; from: the fork its branch is in, or
// null), or { why }. A fork's branch is taken only from origin when that is the fork: what a stranger wrote isn't checked out and set up unasked.
export async function remoteFor(io, folder, { repo, fork = false, from = null }) {
  const r = await io.git(folder, ["remote", "-v"], READS).catch(() => null), all = new Map(), low = (s) => String(s ?? "").toLowerCase();
  for (const l of String(r?.stdout ?? "").split("\n")) { const m = /^(\S+)\s+\S*?[:/]([^/:\s]+\/[^/\s]+?)(?:\.git)?\/?\s+\(fetch\)$/.exec(l); if (m) all.set(m[1], low(m[2])); }
  if (fork) return from && all.get("origin") === low(from) ? { remote: "origin" } : { why: "it comes from a fork. Check it out yourself and name that worktree on the card" };
  // None has that name when the repo was renamed: origin, then, for GitHub goes on answering to the old one.
  return { remote: all.get("origin") === low(repo) ? "origin" : [...all].find(([, x]) => x === low(repo))?.[0] ?? "origin" };
}

// A worktree for a branch: the one git already has it checked out in (another card's, the orchestrator's, the repo folder itself)
// when its folder is there; else one where the board's Start makes them (ws-board/main.js makeWorktree), taken as it is when that
// folder is there, else made: the branch fetched from origin (remote: the one that has the pull request, when that's another) and checked out from there (tracking it) when it isn't local. A worktree
// git lists at a folder that's gone is cleared first (git worktree prune). Throws with git's first line (F2).
//   { path, made, fetched (that remote's branch was just fetched), local (a local branch was checked out), repo, name }
export async function makeTree(io, { folder, branch, root, remote = "origin" }) {
  const git = (args, ms = MAKES) => io.git(folder, args, ms);
  const where = await gitRepo(io, folder);
  if (!where) throw new Error(`${io.named?.(folder) ?? base(folder)} isn't a git repository`);
  const { repo, name } = where;
  const got = await git(["fetch", remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`]).catch(failed);
  const fetched = got.code === 0;
  const list = await git(["worktree", "list", "--porcelain"], READS).catch(() => null);
  const there = list?.code === 0 ? worktreeOf(list.stdout, branch) : null;
  if (there && !there.missing && (await io.exists(there.path))) return { path: there.path, made: false, fetched, local: false, repo, name };
  if (there) await git(["worktree", "prune"], PRUNES).catch(() => null);
  const path = treePath(root, name, branch);
  if (await io.exists(path)) return { path, made: false, fetched, local: false, repo, name };
  const local = (await git(["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], READS).catch(failed)).code === 0;
  if (!local && !fetched) throw new Error(firstLine(got.stderr, got.stdout) || `couldn't fetch ${branch} from ${remote}`);
  const args = local ? ["worktree", "add", path, branch] : ["worktree", "add", "--track", "-b", branch, path, `${remote}/${branch}`];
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
// fetched: that remote's branch was fetched already, else it's fetched here. False whenever git can't say.
export async function differs(io, path, branch, { fetched = false, ff = false, remote = "origin" } = {}) {
  const git = (args, ms = 60000) => io.git(path, args, ms).catch(() => null);
  if ((await git(["rev-parse", "--abbrev-ref", "HEAD"], READS))?.stdout?.trim() !== branch) return false;
  if (!fetched && (await git(["fetch", remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`], MAKES))?.code !== 0) return false;
  if (ff) await git(["merge", "--ff-only", `${remote}/${branch}`]);
  return (await git(["merge-base", "--is-ancestor", `${remote}/${branch}`, "HEAD"], READS))?.code === 1;
}
