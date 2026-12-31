// syncfacts.js: ↑N ↓N, Push and Pull in Changes, as plain data: what git is asked, what its answers mean, when a
// button shows, when a press counts, a refusal in words, and what an agent handed a refused Pull is told. No Herdr imports, so `node --test` can read it.

import { NAMES, arg, nameLines, quoted } from "./handfacts.js";
import { baseName, canOpenPr, prError } from "./prcreatefacts.js";

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// --- running git where nobody can answer it ---

// A git that reaches a remote: no terminal, askpass window or ssh question to wait on (each fails at once
// instead), its words in English for the rules below. ssh is told so only where the person hasn't set their own.
export const GIT_SH = 'export GIT_TERMINAL_PROMPT=0 GIT_ASKPASS= SSH_ASKPASS_REQUIRE=never LANGUAGE=en HERDR_PULL_MERGE=--no-overwrite-ignore; '
  + 'if [ -z "${GIT_SSH_COMMAND:-}${GIT_SSH:-}" ] && ! git config core.sshCommand >/dev/null 2>&1; then export GIT_SSH_COMMAND="ssh -o BatchMode=yes"; fi; '
  + 'exec git -c credential.interactive=never "$@"';
export const SYNC_TIMEOUT = 300000; // a push or a pull (a hook may run the tests)
export const FETCH_TIMEOUT = 60000;

// Whether the checkout shown is fetched now: Refresh always, else once every 4½ minutes per repository
// (ws-worktrees/facts.js fetchDue's timing). A clock set back behind the last fetch counts as due.
export const FETCH_EVERY = 270e3; // with the fetch itself, a push elsewhere shows within 5 minutes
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

// What refsArgs printed: { branch, head, upstream, remote, ahead, behind, onOrigin, base, isDefault, sure }, or null when the
// branch has no commit yet. remote: the upstream's ("." for a local branch). onOrigin: origin has the branch, as
// fetched. base: origin's default branch, by its HEAD (sure: it has one here), else its main or master.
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
    onOrigin: refs.has(`refs/remotes/origin/${branch}`), base, sure: Boolean(originHead),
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

// One commit to origin's branch of that name, and nothing that wasn't named: no tags along with it.
export const pushCommitArgs = (branch, commit) => ["-c", "credential.interactive=never", "push", "--no-follow-tags", "origin", `${commit}:refs/heads/${branch}`];

// The default branch asks first, in the button itself: the first press turns it into "Push to main?" for ASK_MS, and
// one in that time pushes; a press within ASK_GAP of the first (a double-click) counts as neither. origin/HEAD here can
// be missing or old, so a push nobody was asked about first asks origin itself which branch that is (sync.js runPush).
export const DEFAULT_ARGS = ["ls-remote", "--symref", "origin", "HEAD"];
export const defaultOf = (out) => /^ref: refs\/heads\/(\S+)\s+HEAD$/m.exec(String(out ?? ""))?.[1] ?? null;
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
// Only git's own last words and ssh's count: a hook's output may well say "Connection refused" of something else.
const REACH = /^(remote: )?(fatal:|error: RPC failed|ssh:|kex_exchange|Host key verification failed|Connection (closed|reset|timed out)|\S+: Permission denied \()/;
// In one word: signed_out or offline.
export function reachWord(out) {
  const s = String(out ?? "").split(/\r?\n/).filter((l) => REACH.test(l.trim())).join("\n");
  if (/could not read (Username|Password)|terminal prompts disabled|Authentication failed|authentication required|Permission denied \(|Host key verification failed|unable to get password|HTTP 401|user interactivity has been disabled/i.test(s)) return "signed_out";
  if (/Could not resolve host|unable to access .*(resolve|connect|timed out|unreachable)|(Connection|Operation) (timed out|refused|reset)|Network is (unreachable|down)|No route to host/i.test(s)) return "offline";
  return null;
}
export function reachWhy(out, { verb, remote = "origin" }) {
  const word = reachWord(out);
  if (word === "signed_out") return `git needs your login for ${remote}: ${verb} once from a terminal, then try again.`;
  return word === "offline" ? `Couldn't reach ${remote}. Check the connection, then try again.` : null;
}
// A run its caller ended for taking too long (Herdr's exec says it so, and the phone's part the same way).
export const tookTooLong = (out) => /took longer than .* and was stopped/i.test(String(out ?? ""));

// Why origin refused a push: { text, behind, word }. behind: origin has commits this checkout lacks, so Pull comes first.
// word: the same for a program: "hook", "behind", "signed_out", "offline", "slow" or "refused".
export function pushWhy(out, { branch }) {
  const s = String(out ?? "");
  // Git says no more than that it failed (no fatal: line, no ref refused): a hook here stopped it, and the rest is the hook's.
  const hook = said(s).filter((l) => !/^failed to push some refs/.test(l));
  if (hook.length && /^error: failed to push some refs/m.test(s) && !/^fatal:|\[(remote )?rejected\]|^error: (RPC failed|src refspec)/m.test(s))
    return { text: `A pre-push hook stopped the push: ${hook[hook.length - 1]}`, behind: false, word: "hook" };
  const reach = reachWhy(s, { verb: "push" });
  if (reach) return { text: reach, behind: false, word: reachWord(s) };
  const no = /\[remote rejected\][^\n]*\(([^\n]*)\)/.exec(s);
  if (no) {
    // GitHub's and GitLab's own sentence, past the line that only names the rule (GH006, GH013).
    const line = said(s).map((l) => l.replace(/^(-|GitLab:|GH\d+:)\s*/, "")).find((l) => /must|not allowed|cannot|can't|denied|not permitted/i.test(l) && !/\[remote rejected\]|failed to push/.test(l));
    const guarded = /protected branch|rule violations|protected branches/i.test(s);
    return { text: `origin refused the push: ${guarded ? `${branch} is protected. ` : ""}${line ?? (guarded ? "Push a branch and open a pull request instead." : no[1])}`, behind: false, word: "refused" };
  }
  if (/\[rejected\]|non-fast-forward|fetch first|Updates were rejected/i.test(s))
    return { text: `origin has commits on ${branch} that this checkout lacks, so the push was refused. Pull first, then push again.`, behind: true, word: "behind" };
  const e = prError("push", s, { branch });
  return { text: e.text, behind: false, word: e.word };
}
// origin/<branch> moved on, but the branch follows something else (or nothing), so Pull can't bring those commits in:
// a merge for an agent. s: the counts read after the refusal.
export const pullsElsewhere = (s) => Boolean(s?.branch && s.upstream !== `origin/${s.branch}`);
export const elsewhereWhy = (s) => `origin/${s.branch} has commits this checkout lacks, so the push was refused. ${s.branch} ${s.upstream ? `follows ${s.upstream}` : "has no upstream"}, so Pull can't bring them in.`;
// Nothing pushed, nobody asked yet. known: origin named this branch its default (else it named none).
export const askFirst = (branch, known) => `${known ? `${branch} is origin's default branch` : "origin doesn't say which branch is its default"}, so nothing was pushed yet: Push asks first here.`;
export const pushedNote = (n, branch) => (n > 0 ? `Pushed ${plural(n, "commit")} to origin/${branch}` : `origin/${branch} has everything already`);

// --- Pull ---

// Pull: the upstream, on a remote, has commits this branch lacks.
export const pullOffered = (s) => Boolean(s?.branch && s.upstream && s.behind > 0 && s.remote && s.remote !== ".");
export const pullTip = (s) => `Bring in ${plural(s.behind, "commit")} from ${s.upstream} (fast-forward only)`;
// A fast-forward or nothing, whatever the person's pull.rebase and autostash settings say: no merge commit, no
// rebase, and no uncommitted change set aside. git's merge writes over a file it ignores here without a word; the
// option against it reaches a pull only as the branch's own setting (a name with "=" in it needs --config-env, GIT_SH).
export const pullArgs = (branch) => ["-c", "merge.autoStash=false", "-c", "rebase.autoStash=false", "-c", "core.quotePath=false",
  ...(branch.includes("=") ? [`--config-env=branch.${branch}.mergeOptions=HERDR_PULL_MERGE`] : ["-c", `branch.${branch}.mergeOptions=--no-overwrite-ignore`]),
  "pull", "--no-rebase", "--ff-only"];
export const pulledNote = (n, branch, upstream) => (n > 0 ? `Pulled ${plural(n, "commit")} into ${branch}` : `${branch} has everything on ${upstream} already`);

// Two pulls' worth of refs at once (another view's fetch): nothing was changed, so trying again is safe.
export const refsBusy = (out) => /cannot lock ref|unable to update local ref/i.test(String(out ?? ""));

// The files git names under "would be overwritten by merge", changed ones and new ones, and new folders.
export function overwritten(out) {
  const files = [];
  let on = false;
  for (const l of String(out ?? "").split(/\r?\n/)) {
    if (/would be overwritten by (merge|checkout)|would lose untracked files in them/i.test(l)) on = true;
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

// Why a pull was refused: { why: "diverged" | "dirty" | "failed", word, text, files }. word says "failed" closer, as pushWhy's. The first two are a merge someone has
// to make, so they offer Hand to agent. s: the counts read after it (its fetch is in them). ignored: which of the files
// git ignores here.
export function pullWhy(out, s, ignored = []) {
  const t = String(out ?? ""), branch = s?.branch ?? "this branch", upstream = s?.upstream ?? "its upstream";
  const files = overwritten(t);
  if (files.length) {
    const seen = files.filter((f) => !ignored.includes(f)), hidden = files.filter((f) => ignored.includes(f));
    const what = [seen.length ? `uncommitted changes in ${fileWords(seen)}` : "", hidden.length ? `${fileWords(hidden)}, which git ignores here` : ""].filter(Boolean);
    return { why: "dirty", word: "dirty", files, ignored: hidden, text: `Pull would overwrite ${what.join(", and ")}. Nothing was changed.` };
  }
  if (/not possible to fast-forward|can't be fast-forwarded|have diverged|divergent branches/i.test(t))
    return { why: "diverged", word: "diverged", files, text: `Not possible to fast-forward: ${branch} and ${upstream} have both moved${s?.ahead > 0 && s?.behind > 0 ? ` (${plural(s.ahead, "commit")} here, ${s.behind} there)` : ""}. Nothing was changed.` };
  const remote = s?.remote && s.remote !== "." ? s.remote : "origin";
  const reach = reachWhy(t, { verb: "pull", remote });
  if (reach) return { why: "failed", word: reachWord(t), files, text: reach };
  if (tookTooLong(t)) return { why: "failed", word: "slow", files, text: "The pull gave up after 5 minutes. Pull from a terminal to see what git is doing." };
  // git's reason, not the refs its fetch printed on the way.
  const own = t.split(/\r?\n/).filter((l) => /^(fatal|error):/.test(l));
  return { why: "failed", word: "refused", files, text: `Pull failed: ${said(own.length ? own.join("\n") : t).filter((l) => !/ -> /.test(l)).slice(0, 2).join(" ") || "no answer from git"}` };
}

// Hand to agent after a refused Pull, or a Push that Pull can't help: what the agent is told. note: runPull's or
// runPush's (sync.js).
export function pullHandMessage(note, path) {
  const { files = [], ignored = [] } = note, branch = quoted(note.branch), upstream = quoted(note.upstream), ref = arg(note.upstream);
  const start = `Bring ${upstream} into ${branch} in this checkout (${path}). ${note.kind === "push-failed" ? `Push in Changes was refused because ${upstream} has commits this checkout lacks` : "Pull in Changes tried a fast-forward and git refused it"}, so nothing is changed yet.`;
  if (note.why === "dirty") return [
    start,
    "These files have uncommitted changes here (or are new here) and the incoming commits touch them too:",
    ...nameLines(files, { max: 200, long: 300, after: (f) => (ignored.includes(f) ? " (ignored by git here)" : "") }),
    NAMES,
    `Bring the commits in and keep both: set those files aside (git stash push --include-untracked -- <the files>), run git merge ${ref}, put them back (git stash pop) and settle any conflicts, keeping what each side meant.`,
    ...(ignored.length ? ["A stash leaves ignored files out: rename each of those first, keep both versions after the merge, and say what the local one is called now."] : []),
    "The changes aren't yours to throw away: don't reset, check out or delete them, and leave them uncommitted as they were. Don't push.",
  ].join("\n");
  return [
    `${start} Both have moved${note.ahead > 0 && note.behind > 0 ? `: ${plural(note.ahead, "commit")} here, ${note.behind} on ${upstream}` : ""}.`,
    NAMES,
    `Run git merge ${ref}, settle any conflicts keeping what each side meant, and commit the merge. Uncommitted changes here aren't yours to throw away: don't reset, check out or delete them, and leave them out of the merge commit. Don't push.`,
  ].join("\n");
}

// --- the note a Push or a Pull leaves on its checkout ---

// f itself, or something in the folder f, among the paths.
export const underAny = (f, paths) => paths.some((c) => c === f || c.startsWith(`${f}/`));

// It goes once the checkout has moved on: another HEAD, or what it complained about is over. changed: the paths with
// uncommitted changes now (null: not known), which says something only of files that were among them (note.listed).
export function noteOver(note, s, changed = null) {
  if (!note || !s) return false;
  if (note.head && s.head && note.head !== s.head) return true;
  if (note.kind === "push-failed" || note.kind === "push-ask") return !(s.unpushed > 0);
  if (note.why === "dirty" && changed && note.listed && !note.files.some((f) => underAny(f, changed))) return true;
  return note.kind === "pull-failed" && (!(s.behind > 0) || (note.why === "diverged" && !(s.ahead > 0)));
}
