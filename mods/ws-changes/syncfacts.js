// syncfacts.js: ↑N ↓N, Push and Pull in Changes, as plain data: what git is asked, what its answers mean, when a
// button shows, when a press counts, a refusal in words, and what an agent handed a refused Pull is told. No Herdr imports, so `node --test` can read it.

import { baseName, canOpenPr, prError } from "./prcreatefacts.js";

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// --- running git where nobody can answer it ---

// A git that reaches a remote: no terminal, askpass window or ssh question to wait on (each fails at once
// instead), its words in English for the rules below. ssh is told so only where the person hasn't set their own.
export const GIT_SH = 'export GIT_TERMINAL_PROMPT=0 GIT_ASKPASS= SSH_ASKPASS_REQUIRE=never LANGUAGE=en; '
  + 'if [ -z "${GIT_SSH_COMMAND:-}${GIT_SSH:-}" ] && ! git config core.sshCommand >/dev/null 2>&1; then export GIT_SSH_COMMAND="ssh -o BatchMode=yes"; fi; '
  + 'exec git -c credential.interactive=never "$@"';
export const SYNC_TIMEOUT = 300000; // a push or a pull (a hook may run the tests)
export const FETCH_TIMEOUT = 60000;

// Whether the checkout shown is fetched now: Refresh always, else once every 5 minutes per repository
// (ws-worktrees/facts.js fetchDue's timing). A clock set back behind the last fetch counts as due.
export const FETCH_EVERY = 300e3;
export function fetchDue({ force = false, last = 0, now }) {
  const d = now - (last || 0);
  return force || d < 0 || d >= FETCH_EVERY;
}

// --- the counts ---

const FORMAT = "%(refname)%00%(objectname)%00%(symref)%00%(upstream)%00%(upstream:remotename)%00%(upstream:track,nobracket)";
// One run for the branch, its upstream with both counts, origin's copy of it and origin's default branch.
export const refsArgs = (branch) => ["for-each-ref", `--format=${FORMAT}`, `refs/heads/${branch}`, `refs/remotes/origin/${branch}`,
  "refs/remotes/origin/HEAD", "refs/remotes/origin/main", "refs/remotes/origin/master"];

// "refs/remotes/origin/main" -> "origin/main", "refs/heads/main" -> "main".
const shortRef = (ref) => String(ref ?? "").replace(/^refs\/(remotes|heads)\//, "");

// What refsArgs printed: { branch, head, upstream, remote, ahead, behind, onOrigin, base, isDefault }, or null when the
// branch has no commit yet. remote: the upstream's ("." for a local branch). onOrigin: origin has the branch, as
// fetched. base: origin's default branch, by its HEAD, else its main or master.
export function parseRefs(text, branch) {
  const refs = new Map(String(text ?? "").split("\n").filter(Boolean).map((l) => l.split("\0")).map((f) => [f[0], f]));
  const own = refs.get(`refs/heads/${branch}`);
  if (!own) return null;
  const [, head, , upstream, remote, track = ""] = own;
  const there = Boolean(upstream) && track.trim() !== "gone";
  const n = (word) => (there ? Number(new RegExp(`${word} (\\d+)`).exec(track)?.[1]) || 0 : 0);
  const originHead = refs.get("refs/remotes/origin/HEAD")?.[2];
  const base = originHead ? baseName(originHead) : ["main", "master"].find((b) => refs.has(`refs/remotes/origin/${b}`)) ?? null;
  return { branch, head, upstream: there ? shortRef(upstream) : null, remote: remote || null, ahead: n("ahead"), behind: n("behind"),
    onOrigin: refs.has(`refs/remotes/origin/${branch}`), base,
    // A repository whose origin has no branch yet: the name says it.
    isDefault: base ? base === branch : branch === "main" || branch === "master" };
}

// How the commits origin lacks on this branch are counted (Push sends the branch to origin's branch of the same
// name): { n } when the upstream's count says it, { args } for a rev-list, null when Push isn't for this branch (it
// tracks another remote, or there's no origin).
export function unpushedBy(r, origin) {
  if (!r || !origin || (r.remote && r.remote !== "origin" && r.remote !== ".")) return null;
  if (r.onOrigin && r.upstream === `origin/${r.branch}`) return { n: r.ahead };
  return { args: r.onOrigin ? ["rev-list", "--count", `refs/remotes/origin/${r.branch}..HEAD`] : ["rev-list", "--count", "HEAD", "--not", "--remotes=origin"] };
}

// The title row's counts: a 0 is left out; nothing with no upstream.
export function countsOf(s) {
  if (!s?.branch || !s.upstream) return [];
  return [s.ahead > 0 ? { dir: "up", text: `↑${s.ahead}` } : null, s.behind > 0 ? { dir: "down", text: `↓${s.behind}` } : null].filter(Boolean);
}
export function countsTip(s) {
  const parts = [s.ahead > 0 ? `${plural(s.ahead, "commit")} not on ${s.upstream}` : "", s.behind > 0 ? `${plural(s.behind, "commit")} to bring in from it` : ""].filter(Boolean);
  return s.ahead > 0 ? parts.join(", ") : `${plural(s.behind, "commit")} to bring in from ${s.upstream}`;
}

// --- Push ---

// Push: commits origin lacks, where Push & PR… isn't offered. pr: Push & PR…'s facts for the same checkout (main.js
// prState), or null while they're being read: on a branch with commits its base lacks nothing shows until GitHub has
// answered, so Push doesn't turn into Push & PR… under the pointer. GitHub not answering (no gh) leaves Push.
export function pushOffered(s, pr) {
  if (!s?.branch || !(s.unpushed > 0)) return false;
  if (s.isDefault || !s.base) return true;
  if (!pr || pr.branch !== s.branch) return false;
  const p = pr.pr;
  if (pr.head !== s.head) return p?.state === "OPEN"; // a new commit on a branch with an open pull request
  if (canOpenPr(pr)) return false;
  if (pr.ahead > 0 && !pr.known && !pr.at) return false;
  return p?.head !== s.head; // GitHub has these commits already (a merged branch origin deleted)
}
export const pushTip = (s) => `Push ${plural(s.unpushed, "commit")} to origin/${s.branch}`;

// The default branch asks first, in the button itself: the first press turns it into "Push to main?" for ASK_MS, and
// one in that time pushes; a press within ASK_GAP of the first (a double-click) counts as neither.
export const ASK_MS = 4000, ASK_GAP = 500;
export const askStands = (ask, key, now) => Boolean(ask && ask.key === key && now - ask.at >= 0 && now - ask.at < ASK_MS);
export function pushPress(s, ask, key, now) {
  if (!s.isDefault) return "push";
  if (!askStands(ask, key, now)) return "ask";
  return now - ask.at < ASK_GAP ? "ignore" : "push";
}
// A press this soon after the buttons changed (one ended, or slid under the pointer) doesn't count.
export const tooSoon = (movedAt, now) => now - (movedAt || 0) >= 0 && now - (movedAt || 0) < ASK_GAP;

// --- refusals in words ---

const said = (out) => String(out ?? "").split(/\r?\n/).map((l) => l.trim().replace(/^remote:\s*/, "")).filter((l) => l && !/^(To |hint:|From )/.test(l))
  .map((l) => l.replace(/^(fatal|error|warning):\s*/i, ""));

// What stops any git that reaches a remote: a login, or the network. verb: "push" or "pull". null: neither.
export function reachWhy(out, { verb, remote = "origin" }) {
  const s = String(out ?? "");
  if (/could not read (Username|Password)|terminal prompts disabled|Authentication failed|authentication required|Permission denied \(|Host key verification failed|unable to get password|HTTP 401|user interactivity has been disabled/i.test(s))
    return `git needs your login for ${remote}: ${verb} once from a terminal, then try again.`;
  if (/Could not resolve host|unable to access .*(resolve|connect|timed out|unreachable)|(Connection|Operation) (timed out|refused|reset)|Network is (unreachable|down)|No route to host/i.test(s))
    return `Couldn't reach ${remote}. Check the connection, then try again.`;
  return null;
}

// Why origin refused a push: { text, behind }. behind: origin has commits this checkout lacks, so Pull comes first.
export function pushWhy(out, { branch }) {
  const s = String(out ?? ""), reach = reachWhy(s, { verb: "push" });
  if (reach) return { text: reach, behind: false };
  const no = /\[remote rejected\][^\n]*\(([^\n]*)\)/.exec(s);
  if (no) {
    // GitHub's and GitLab's own sentence, past the line that only names the rule (GH006, GH013).
    const line = said(s).map((l) => l.replace(/^(-|GitLab:|GH\d+:)\s*/, "")).find((l) => /must|not allowed|cannot|can't|denied|not permitted/i.test(l) && !/\[remote rejected\]|failed to push/.test(l));
    const guarded = /protected branch|rule violations|protected branches/i.test(s);
    return { text: `origin refused the push: ${guarded ? `${branch} is protected. ` : ""}${line ?? (guarded ? "Push a branch and open a pull request instead." : no[1])}`, behind: false };
  }
  if (/\[rejected\]|non-fast-forward|fetch first|Updates were rejected/i.test(s))
    return { text: `origin has commits on ${branch} that this checkout lacks, so the push was refused. Pull first, then push again.`, behind: true };
  return { text: prError("push", s, { branch }).text, behind: false };
}
export const pushedNote = (n, branch) => (n > 0 ? `Pushed ${plural(n, "commit")} to origin/${branch}` : `origin/${branch} has everything already`);

// --- Pull ---

// Pull: the upstream, on a remote, has commits this branch lacks.
export const pullOffered = (s) => Boolean(s?.branch && s.upstream && s.behind > 0 && s.remote && s.remote !== ".");
export const pullTip = (s) => `Bring in ${plural(s.behind, "commit")} from ${s.upstream} (fast-forward only)`;
// A fast-forward or nothing, whatever the person's pull.rebase and autostash settings say: no merge commit, no
// rebase, and no uncommitted change set aside.
export const PULL_ARGS = ["-c", "merge.autoStash=false", "-c", "rebase.autoStash=false", "-c", "core.quotePath=false", "pull", "--no-rebase", "--ff-only"];
export const pulledNote = (n, branch, upstream) => (n > 0 ? `Pulled ${plural(n, "commit")} into ${branch}` : `${branch} has everything on ${upstream} already`);

// Two pulls' worth of refs at once (another view's fetch): nothing was changed, so trying again is safe.
export const refsBusy = (out) => /cannot lock ref|unable to update local ref/i.test(String(out ?? ""));

// The files git names under "would be overwritten by merge", changed ones and new ones.
export function overwritten(out) {
  const files = [];
  let on = false;
  for (const l of String(out ?? "").split(/\r?\n/)) {
    if (/would be overwritten by (merge|checkout)/i.test(l)) on = true;
    else if (on && /^\s+\S/.test(l)) files.push(l.trim());
    else on = false;
  }
  return [...new Set(files)];
}

// "a.txt, b.txt and 3 more".
export function fileWords(files, most = 5) {
  const shown = files.slice(0, most), more = files.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}` : shown[0] ?? "";
}

// Why a pull was refused: { why: "diverged" | "dirty" | "failed", text, files }. The first two are a merge someone has
// to make, so they offer Hand to agent. s: the counts read after it (its fetch is in them).
export function pullWhy(out, s) {
  const t = String(out ?? ""), branch = s?.branch ?? "this branch", upstream = s?.upstream ?? "its upstream";
  const files = overwritten(t);
  if (files.length) return { why: "dirty", files, text: `Pull would overwrite uncommitted changes in ${fileWords(files)}. Nothing was changed.` };
  if (/not possible to fast-forward|can't be fast-forwarded|have diverged|divergent branches/i.test(t))
    return { why: "diverged", files, text: `Not possible to fast-forward: ${branch} and ${upstream} have both moved${s?.ahead > 0 && s?.behind > 0 ? ` (${plural(s.ahead, "commit")} here, ${s.behind} there)` : ""}. Nothing was changed.` };
  const remote = s?.remote && s.remote !== "." ? s.remote : "origin";
  const reach = reachWhy(t, { verb: "pull", remote });
  if (reach) return { why: "failed", files, text: reach };
  if (/took longer than .* and was stopped/i.test(t)) return { why: "failed", files, text: "The pull gave up after 5 minutes. Pull from a terminal to see what git is doing." };
  return { why: "failed", files, text: `Pull failed: ${said(t).slice(0, 2).join(" ") || "no answer from git"}` };
}

// Hand to agent after a refused Pull: what the agent is told. note: runPull's (sync.js).
export function pullHandMessage(note, path) {
  const { branch, upstream, files = [] } = note;
  const start = `Bring ${upstream} into ${branch} in this checkout (${path}). Pull in Changes tried a fast-forward and git refused it, so nothing is changed yet.`;
  if (note.why === "dirty") return [
    start,
    "These files have uncommitted changes here (or are new here) and the incoming commits touch them too:",
    ...files.map((f) => `- ${f}`),
    `Bring the commits in and keep both: set those files aside (git stash push --include-untracked -- <the files>), run git merge ${upstream}, put them back (git stash pop) and settle any conflicts, keeping what each side meant.`,
    "The changes aren't yours to throw away: don't reset, check out or delete them, and leave them uncommitted as they were. Don't push.",
  ].join("\n");
  return [
    `${start} Both have moved${note.ahead > 0 && note.behind > 0 ? `: ${plural(note.ahead, "commit")} here, ${note.behind} on ${upstream}` : ""}.`,
    `Run git merge ${upstream}, settle any conflicts keeping what each side meant, and commit the merge. Uncommitted changes here aren't yours to throw away: don't reset, check out or delete them, and leave them out of the merge commit. Don't push.`,
  ].join("\n");
}

// --- the note a Push or a Pull leaves on its checkout ---

// It goes once the checkout has moved on: another HEAD, or what it complained about is over. changed: the paths with
// uncommitted changes now (null: not known).
export function noteOver(note, s, changed = null) {
  if (!note || !s) return false;
  if (note.head && s.head && note.head !== s.head) return true;
  if (note.kind === "push-failed") return !(s.unpushed > 0);
  if (note.why === "dirty" && changed && !note.files.some((f) => changed.includes(f))) return true;
  return note.kind === "pull-failed" && (!(s.behind > 0) || (note.why === "diverged" && !(s.ahead > 0)));
}
