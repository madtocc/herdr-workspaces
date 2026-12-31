// What a worktree's branch is counted against, and bringing it up to date (Update on a row): one way, for the Worktrees
// screen and for a phone. The same file is in both mods (scripts/copies.txt), so nothing is imported; a caller gives, as `io`:
//   git(folder, args, timeout?)     { ok, out, err }, out and err trimmed
//   facts                           ws-worktrees/facts.js (treesfacts.js in ws-switcher)
//   fetch(main, { remote, branch }, timeout)   the same answer: `git fetch` of that branch alone, asking for nothing
//   fetched?(main)                  that one worked
//   ready?()                        asked right before the merge, and once more before it's taken back: null, or what to answer instead
//   tilde?(path)                    how a folder is said

// A repo's base branch (origin/HEAD's, else origin/main or origin/master, as Push & PR… takes it,
// else a local main or master), what its rows count "behind" against and what a fetch brings in
// for it (facts.js baseOf).
export async function readBase({ git, facts }, main) {
  const head = await git(main, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  let baseRef = head.ok ? head.out : null;
  if (!baseRef) for (const b of ["main", "master"]) {
    if ((await git(main, ["show-ref", "--verify", "--quiet", `refs/remotes/origin/${b}`])).ok) return { base: `origin/${b}`, ...facts.baseOf({ base: `origin/${b}`, originHead: true }) };
  }
  if (!baseRef) for (const b of ["main", "master"]) if ((await git(main, ["show-ref", "--verify", "--quiet", `refs/heads/${b}`])).ok) { baseRef = b; break; }
  if (!baseRef || head.ok) return { base: baseRef, ...facts.baseOf({ base: baseRef, originHead: head.ok }) };
  // A local base: the remote branch it follows, if any.
  const remote = (await git(main, ["config", "--get", `branch.${baseRef}.remote`])).out;
  const merge = (await git(main, ["config", "--get", `branch.${baseRef}.merge`])).out;
  const there = remote && remote !== "." && merge
    ? (await git(main, ["show-ref", "--verify", "--quiet", `refs/remotes/${remote}/${merge.replace(/^refs\/heads\//, "")}`])).ok : false;
  return { base: baseRef, ...facts.baseOf({ base: baseRef, remote, merge, upstreamThere: there }) };
}

// Each branch's last commit time, commits ahead of the base and behind it (facts.js parseRefs).
export async function readCounts({ git, facts }, main, baseRef, behindRef) {
  const ab = baseRef ? `%09%(ahead-behind:${baseRef})${behindRef && behindRef !== baseRef ? `%09%(ahead-behind:${behindRef})` : ""}` : "";
  let refs = await git(main, ["for-each-ref", `--format=%(refname:short)%09%(committerdate:unix)${ab}`, "refs/heads"]);
  // An older git has no ahead-behind: the dates alone (no counts, so no chips and no Update).
  if (!refs.ok) refs = await git(main, ["for-each-ref", "--format=%(refname:short)%09%(committerdate:unix)", "refs/heads"]);
  return facts.parseRefs(refs.out);
}

// The commit the base counted against stands at now (a conflict remembers it: facts.js conflictStale).
export async function shaOf({ git }, main, ref) {
  if (!ref) return null;
  const r = await git(main, ["rev-parse", "-q", "--verify", `${ref}^{commit}`]);
  return r.ok ? r.out : null;
}

// The files that merging `ref` would bring in and that are here already, ignored: null when git can't say.
async function ignoredIn(git, p, ref) {
  const added = await git(p, ["diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", `HEAD...${ref}`]), out = [];
  if (!added.ok) return null;
  const names = added.out.split("\0").filter(Boolean);
  for (let i = 0; i < names.length; i += 200) {
    const r = await git(p, ["ls-files", "-o", "-i", "--exclude-standard", "-z", "--", ...names.slice(i, i + 200).map((n) => `:(top,literal)${n}`)]);
    if (!r.ok) return null;
    out.push(...r.out.split("\0").filter(Boolean));
  }
  return out;
}

// Update on a row: the base fetched, then merged into the worktree's branch with `git merge --no-edit`,
// never a rebase, and nothing pushed. Refused when the worktree has uncommitted files now (they may have
// come since the row was drawn), a merge is already under way there, or another branch is checked out.
// A merge that stops (files in conflict, a hook) is taken back with `git merge --abort`, so HEAD is where
// it was before the press and no merge is left under way.
//   { kind: "merged", head, n } | { kind: "current" (nothing to merge), head }
//   { kind: "conflict", files, head, base, whole }
//   { kind: "failed", line, why, dirty?, said?, whole? }
// why: "dirty", "midway", "branch", "changed" (HEAD moved), "fetch" (said: all git said), "late", "hook", "refused", "stuck" (the
// merge couldn't be taken back) or "moved". whole: HEAD, index and files are as they were before the press.
export async function updateTree({ git, facts, fetch, fetched = () => {}, ready = async () => null, tilde = (p) => p }, tree, repo) {
  const p = tree.path;
  const { firstLine, baseShort } = facts;
  const fail = (line, why, extra = {}) => ({ kind: "failed", line, why, ...extra });
  const status = () => git(p, ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain"], 60000);
  // Nothing uncommitted (untracked included), no merge under way that isn't this one's to take back,
  // and the row's branch checked out. Asked at the press and again right before the merge: a fetch
  // can take a while, and an agent or a person can save a file meanwhile.
  const guard = async () => {
    const st = await status();
    if (!st.ok) return fail(firstLine(st.err) || "git status failed", "refused", { said: st.err });
    const dirty = st.out.split("\n").filter(Boolean).length;
    if (dirty) return fail(facts.DIRTY_WHY, "dirty", { dirty });
    if ((await git(p, ["rev-parse", "-q", "--verify", "MERGE_HEAD"])).ok) return fail("a merge is already under way in it", "midway");
    const on = await git(p, ["symbolic-ref", "--short", "-q", "HEAD"]);
    if (!on.ok || on.out !== tree.branch) return fail(on.ok && on.out ? `it has ${on.out} checked out now, not ${tree.branch}` : "it has no branch checked out now", "branch");
    return null;
  };
  const first = await guard();
  if (first) return first;
  const before = await git(p, ["rev-parse", "HEAD"]);
  if (!before.ok) return fail(firstLine(before.err) || "git rev-parse failed", "refused", { said: before.err });
  if (repo.fetch) {
    const f = await fetch(repo.main, repo.fetch, 120000);
    if (!f.ok) return fail(firstLine(f.err, f.out) || "git fetch failed", "fetch", { said: `${f.err}\n${f.out}` });
    fetched(repo.main);
  }
  // Read again: a repo's first fetch makes the remote branch a local base follows.
  const ref = (await readBase({ git, facts }, repo.main)).behindRef;
  if (!ref) return fail("its repo has no base branch", "refused");
  const n = await git(p, ["rev-list", "--count", `HEAD..${ref}`]);
  if (!n.ok) return fail(firstLine(n.err) || "git rev-list failed", "refused", { said: n.err });
  if (Number(n.out) === 0) return { kind: "current", head: before.out };
  const again = await guard();
  if (again) return again;
  // HEAD moved meanwhile (a commit during the fetch): the merge would be onto something not looked at.
  const still = await git(p, ["rev-parse", "HEAD"]);
  if (still.out !== before.out) return fail(`its branch moved while ${baseShort(repo.base) || "the base"} was fetched: press Update again`, "changed");
  const baseSha = await shaOf({ git }, repo.main, ref);
  // A merge writes over a file that git ignores here without a word (its own option against it only goes for a fast-forward), and
  // taking it back doesn't bring that file again.
  const over = await ignoredIn(git, p, ref);
  if (!over) return fail("git couldn't say what the merge would write over", "refused");
  if (over.length) return fail(`${baseShort(repo.base) || "the base"} brings ${over[0]}${over.length > 1 ? ` and ${over.length - 1} more` : ""}, which Git ignores here and the merge would write over`, "refused");
  const held = await ready();
  if (held) return held;
  const m = await git(p, ["merge", "--no-edit", ref], 600000);
  if (m.ok) return { kind: "merged", head: (await git(p, ["rev-parse", "HEAD"])).out, n: Number(n.out) };
  const u = await git(p, ["-c", "core.quotePath=false", "diff", "--name-only", "--diff-filter=U"]);
  const out = facts.mergeOutcome({ code: 1, unmerged: facts.unmergedOf(u.out), out: m.out, err: m.err });
  const begun = (await git(p, ["rev-parse", "-q", "--verify", "MERGE_HEAD"])).ok;
  if (begun) {
    await ready();
    const a = await git(p, ["merge", "--abort"]);
    if (!a.ok) return fail(`the merge stopped and couldn't be taken back (${firstLine(a.err) || "git merge --abort failed"}): run git merge --abort in ${tilde(p)}`, "stuck", { said: a.err });
  }
  const after = await git(p, ["rev-parse", "HEAD"]);
  if (after.out !== before.out) return fail(`its branch moved during the merge: check ${tilde(p)}`, "moved");
  const left = await status(), whole = left.ok && !left.out;
  if (out.kind === "conflict") return { ...out, head: before.out, base: baseSha, whole };
  return { ...out, why: m.late ? "late" : begun ? "hook" : "refused", said: `${m.out}\n${m.err}`.trim(), whole };
}
