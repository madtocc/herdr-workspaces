// Which Agents rows say their branch, without imports so `node --test` can check it. main.js reads
// each agent's folder (its pane's live folder in panes(), else its terminal's cwd) and that folder's
// git (its common dir, so a worktree and its main checkout are one repo, and its branch) and hands
// them in; nothing here calls Herdr.

// What `git symbolic-ref -q --short HEAD` said, in a row's words: the branch; "detached" when HEAD
// isn't on one (it ends with 1 and prints nothing); null when the folder is no repo or is gone.
export function headWord(code, stdout) {
  if (code === 0) return String(stdout ?? "").replace(/\r?\n$/, "") || null;
  return code === 1 ? "detached" : null;
}

// What `git rev-parse --path-format=absolute --git-common-dir` said: the repo's own git folder,
// one for the main checkout and all of its worktrees; null when it's no repo (or git failed).
export function commonDir(code, stdout) {
  return code === 0 ? String(stdout ?? "").replace(/\r?\n$/, "") || null : null;
}

// The branch each row shows: address -> branch, only for agents whose repo has another agent on
// a different branch. `list`: [{ address, repo, branch }], every agent of the shown workspace (any
// space, helpers too); repo or branch null (no repo, another machine, not read yet) counts for
// nothing. Every agent on one branch, or alone on its repo: nothing shows.
export function shownBranches(list) {
  const byRepo = new Map();
  const seen = new Set();
  for (const a of list ?? []) {
    if (!a?.address || !a.repo || !a.branch || seen.has(a.address)) continue;
    seen.add(a.address);
    if (!byRepo.has(a.repo)) byRepo.set(a.repo, []);
    byRepo.get(a.repo).push(a);
  }
  const out = new Map();
  for (const members of byRepo.values()) {
    if (new Set(members.map((m) => m.branch)).size < 2) continue;
    for (const m of members) out.set(m.address, m.branch);
  }
  return out;
}
