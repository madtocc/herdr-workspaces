// syncfacts.js: ↑N ↓N and Push in Changes, as plain data: what git is asked, what its answers mean, when the
// button shows, when a press counts, and a refusal in words. No Herdr imports, so `node --test` can read it.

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

// --- the note a Push leaves on its checkout ---

// It goes once the checkout has moved on: another HEAD, or what it complained about is over.
export function noteOver(note, s) {
  if (!note || !s) return false;
  if (note.head && s.head && note.head !== s.head) return true;
  return note.kind === "push-failed" && !(s.unpushed > 0);
}
