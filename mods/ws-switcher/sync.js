// sync.js: the git runs behind ↑N ↓N, Push and Pull in Changes, for one checkout: where = { root, on }, exec Herdr's
// (or a test's). They run where the checkout is, `on` its machine, as Commit does. What they mean is syncfacts.js.

import { GIT_SH, SYNC_TIMEOUT, FETCH_TIMEOUT, refsArgs, parseRefs, unpushedBy, pushCommitArgs, pushWhy, pushedNote, DEFAULT_ARGS, defaultOf, tookTooLong, pullsElsewhere, elsewhereWhy, askFirst, underAny, overwritten, pullArgs, pullWhy, pulledNote, refsBusy } from "./syncfacts.js";
import { pushArgs } from "./prcreatefacts.js";

// Reads write nothing under .git (main.js READ).
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false"];

// The checkout's counts now: parseRefs' facts with `unpushed` (0 where Push isn't for it); { branch: null } with a
// detached HEAD or no commit yet; null when git couldn't be asked (the counts it had stay).
// origin: whether the repository has a remote of that name.
export async function readSync(exec, { root, on }, origin) {
  const git = (args) => exec("git", [...READ, ...args], { cwd: root, on, timeout: 15000 }).catch(() => ({ code: -1, stdout: "" }));
  const sym = await git(["symbolic-ref", "-q", "HEAD"]);
  if (sym.code === 1) return { branch: null };
  const branch = sym.code === 0 ? sym.stdout.trim().replace(/^refs\/heads\//, "") : "";
  if (!branch) return null;
  const refs = await git(refsArgs(branch));
  if (refs.code !== 0) return null;
  const r = parseRefs(refs.stdout, branch);
  if (!r) return { branch: null };
  const by = unpushedBy(r, origin);
  if (!by?.args) return { ...r, unpushed: by?.n ?? 0 };
  const c = await git(by.args);
  return { ...r, unpushed: c.code === 0 ? Number(c.stdout.trim()) || 0 : 0 };
}

export async function hasOrigin(exec, { root, on }) {
  const r = await exec("git", [...READ, "config", "--get", "remote.origin.url"], { cwd: root, on, timeout: 15000 }).catch(() => null);
  return r?.code === 0 && Boolean(r.stdout.trim());
}

const reach = async (exec, { root, on }, args, timeout) => {
  const r = await exec("sh", ["-c", GIT_SH, "git", ...args], { cwd: root, on, timeout }).catch((e) => ({ code: -1, stdout: "", stderr: String(e?.message ?? e) }));
  return { ok: r.code === 0, out: `${r.stderr ?? ""}\n${r.stdout ?? ""}` };
};

export const runFetch = (exec, where) => reach(exec, where, ["fetch", "--quiet", "origin"], FETCH_TIMEOUT);

// Push: the branch agreed to, to origin's branch of the same name, tracked from then on (prcreatefacts.js pushArgs,
// as Push & PR… pushes; never forced). asked: the person already said yes to pushing the default branch. Otherwise
// origin is asked which one that is, and { kind: "push-ask" } comes back, nothing pushed, when it's this one or nobody
// can tell (known: origin named it). Answers the note: { kind, text, tone, head }, how many commits went (n), a refusal's word (pushWhy's, "branch",
// "diverged"), with runPull's hand-over facts where Pull can't help.
// commit: only this one goes up, and only while it's still where the branch is, looked at when origin has answered; else the word is "changed".
export async function runPush(exec, where, branch, asked = false, commit = null) {
  const failed = (text, head = null, word = "refused") => ({ kind: "push-failed", word, text, tone: null, head });
  const args = pushArgs(branch) && (commit ? pushCommitArgs(branch, commit) : pushArgs(branch));
  if (!args) return failed(`“${branch}” can't be pushed from here.`, null, "branch");
  const before = await readSync(exec, where, true);
  if (before && before.branch !== branch) return failed(`${branch} isn't checked out here any more, so nothing was pushed.`, null, "branch");
  if (!asked) {
    const d = await reach(exec, where, DEFAULT_ARGS, FETCH_TIMEOUT);
    if (!d.ok) {
      const no = tookTooLong(d.out) ? { text: "origin didn't answer within a minute, so nothing was pushed. Check the connection, then try again.", word: "slow" } : pushWhy(d.out, { branch });
      return failed(no.text, before?.head ?? null, no.word);
    }
    const name = defaultOf(d.out);
    if (name ? name === branch : !before?.sure) return { kind: "push-ask", text: askFirst(branch, Boolean(name)), known: Boolean(name), tone: "quiet", head: before?.head ?? null };
  }
  if (commit) {
    const on = await exec("git", [...READ, "for-each-ref", "--format=%(HEAD) %(objectname)", `refs/heads/${branch}`], { cwd: where.root, on: where.on, timeout: 15000 }).catch(() => null);
    if (on?.stdout?.trim() !== `* ${commit}`) return failed(`${branch} has moved on, so nothing was pushed.`, null, "changed");
  }
  const r = await reach(exec, where, args, SYNC_TIMEOUT);
  // A push of a commit can't make the branch track origin's, as pushArgs does.
  if (r.ok && commit && before?.upstream !== `origin/${branch}`) await reach(exec, where, ["branch", `--set-upstream-to=refs/remotes/origin/${branch}`, branch], 15000);
  if (r.ok) return { kind: "pushed", n: before?.unpushed ?? 0, text: pushedNote(before?.unpushed ?? 0, branch), tone: "quiet", head: before?.head ?? null };
  const why = pushWhy(r.out, { branch });
  // A refused push doesn't bring origin's commits in sight: fetched, so ↓N says how many.
  if (why.behind) {
    await runFetch(exec, where);
    const s = await readSync(exec, where, true);
    if (s?.branch === branch && pullsElsewhere(s))
      return { ...failed(elsewhereWhy(s), s.head, "diverged"), why: "diverged", files: [], hand: true, branch, upstream: `origin/${branch}`, ahead: s.unpushed, behind: 0 };
  }
  return failed(why.text, before?.head ?? null, why.word);
}

// Pull: git pull --ff-only (syncfacts.js pullArgs), so it moves the branch forward or changes nothing. Answers the
// note: { kind, text, tone, head }, and for a refusal { why, files, hand } with what a hand-over says (branch,
// upstream, ahead, behind).
export async function runPull(exec, where, branch) {
  const before = await readSync(exec, where, true);
  if (before && before.branch !== branch) return { kind: "pull-failed", why: "failed", word: "branch", text: `${branch} isn't checked out here any more, so nothing was pulled.`, tone: null, head: null };
  let r = await reach(exec, where, pullArgs(branch), SYNC_TIMEOUT);
  if (!r.ok && refsBusy(r.out)) r = await reach(exec, where, pullArgs(branch), SYNC_TIMEOUT);
  const after = await readSync(exec, where, true);
  if (r.ok) {
    let n = 0;
    if (before?.head && after?.head && before.head !== after.head) {
      const c = await exec("git", [...READ, "rev-list", "--count", `${before.head}..${after.head}`], { cwd: where.root, on: where.on, timeout: 15000 }).catch(() => null);
      n = c?.code === 0 ? Number(c.stdout.trim()) || 0 : 0;
    }
    return { kind: "pulled", n, text: pulledNote(n, branch, after?.upstream ?? before?.upstream ?? "origin"), tone: "quiet", head: after?.head ?? null };
  }
  const files = overwritten(r.out);
  const ig = files.length ? await exec("git", [...READ, "-c", "core.quotePath=false", "check-ignore", "--", ...files], { cwd: where.root, on: where.on, timeout: 15000 }).catch(() => null) : null;
  const st = files.length ? await exec("git", [...READ, "status", "--porcelain=v1", "-z", "-uall", "--no-renames", "--", ...files], { cwd: where.root, on: where.on, timeout: 15000 }).catch(() => null) : null;
  const changed = st?.code === 0 ? st.stdout.split("\0").filter(Boolean).map((l) => l.slice(3)) : [], listed = files.length > 0 && files.every((f) => underAny(f, changed));
  const s = after ?? before, no = pullWhy(r.out, s, ig?.code === 0 ? ig.stdout.split(/\r?\n/).filter(Boolean) : []);
  return { kind: "pull-failed", ...no, listed, tone: null, head: s?.head ?? null, hand: no.why !== "failed", branch, upstream: s?.upstream ?? null, ahead: s?.ahead ?? 0, behind: s?.behind ?? 0 };
}
