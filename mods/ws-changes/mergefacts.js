// mergefacts.js: Merge… on a pull request, as plain data: which ones offer it, what GitHub says about one and its repo,
// the dialog's lines and button, the gh calls, what a merge came to, and the marks its copies share. No imports, so
// `node` can test it. Copied in ws-switcher (mergerun.js, which merges), ws-changes (mergedialog.js, the dialog),
// ws-worktrees (the rows) and ws-board (the cards, mergecardfacts.js); the copies are kept the same.
//
// A merge is asked for in shared MERGE_KEY, one entry per pull request (prRef's key):
//   { [key]: { id, key, url, number, title, branch, base, head, method, at,
//              state: "ask" | "merging" | "done", result?, line?, auto? } }
// The dialog writes "ask" (or, finding it merged or closed as it opens, "done"); the switcher's sidebar copy takes it ("merging"), runs gh and reads the pull request again
// until GitHub says what became of it ("done"). It isn't the dialog that merges, because a dialog's tasks end when it
// closes. result:
//   merged       GitHub says it's merged, by this press
//   already      it was merged by someone else meanwhile
//   closed       it was closed without merging
//   queued       its base takes merges through a queue, or it waits for its checks (auto): not merged yet
//   moved        its branch has other commits than the dialog showed: nothing was merged
//   refused      GitHub (or gh) said no: line
//   unconfirmed  gh ended well and GitHub doesn't say it's merged yet: line

export const MERGE_KEY = "workspaces.pr.merge";
// { [dialog id]: { key, at } }: the Merge dialogs open now, renewed every OPEN_BEAT, so a refusal is a toast only when
// no dialog is there to say it.
export const MERGE_OPEN_KEY = "workspaces.pr.merge.open";
export const ASK_KEEP = 5e3; // an ask nobody took by then is never taken: a merge doesn't start late
export const MERGE_TIMEOUT = 90e3; // gh pr merge
export const READ_TIMEOUT = 30e3;
export const MERGING_KEEP = 240e3; // longer than gh, its timeout and every read after it
export const DONE_KEEP = 600e3;
export const OPEN_BEAT = 5e3;
export const OPEN_KEEP = 15e3;
// The waits before each look at what became of a merge gh said yes to (GitHub can be a moment behind).
export const CONFIRM_WAITS = [0, 1000, 2000, 3000, 5000, 8000];

// A press within 500 ms of a button appearing or changing its words doesn't count. A clock set back never blocks one.
export const tooSoon = (at, now, ms = 500) => { const d = now - (at ?? -Infinity); return d >= 0 && d < ms; };
const within = (at, now, ms) => { const d = now - (Number(at) || 0); return d >= 0 && d < ms; };

// Text from GitHub (titles, check names, gh's errors) is someone else's: one line, short. Invisible and bidi characters
// go, as in vaultfacts.js oneLine(): a U+202E would turn a line around in the dialog that confirms the merge.
export const clean = (s, max = 60) => {
  const t = String(s ?? "").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]+/g, "").replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const list = (names, max) => (names.length > max ? `${names.slice(0, max).join(", ")} and ${names.length - max} more` : names.join(", "));
const json = (text) => { try { return JSON.parse(text); } catch { return null; } };

// --- which pull requests ---

// A pull request's address: { key, host, repo: "<owner>/<name>", number }, or null. The key is the same wherever it's
// opened from, so two screens' Merge… on one pull request is one merge.
export function prRef(url) {
  const m = /^https:\/\/([A-Za-z0-9.-]+)\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/.exec(String(url ?? "").trim());
  if (!m) return null;
  const repo = `${m[2]}/${m[3]}`, number = Number(m[4]);
  return { key: `${m[1]}/${repo}#${number}`.toLowerCase(), host: m[1].toLowerCase(), repo, number };
}

// Merge… shows: open, not a draft, not said by GitHub to conflict (still unknown counts as fine: the dialog asks again).
export const canOfferMerge = ({ state, draft = false, conflicts = false, url } = {}) =>
  String(state ?? "").toUpperCase() === "OPEN" && !draft && !conflicts && Boolean(prRef(url));

// What opens the Merge dialog, from any screen (openOverlay's): no height, so it's as tall as what it says.
//   pr: { url, number, title, branch, base }; root: a checkout of its repo on this computer, or null (then nothing is
//   said about the branch's worktree here).
export const mergeOverlay = ({ url, number, title = "", branch = "", base = "" }, root = null) =>
  ({ mod: "ws-changes", kind: "dialog", width: 440, modal: true, props: { dialog: "merge", url, number, title: clean(title, 200), branch: clean(branch, 250), base: clean(base, 250), root } });

// --- what GitHub says ---

const PR_FIELDS = "number,url,title,state,isDraft,mergeable,mergeStateStatus,reviewDecision,statusCheckRollup,headRefOid,headRefName,baseRefName,isCrossRepository,autoMergeRequest";
const REPO_FIELDS = "nameWithOwner,viewerPermission,viewerDefaultMergeMethod,squashMergeAllowed,mergeCommitAllowed,rebaseMergeAllowed,deleteBranchOnMerge";
const repoArg = (ref) => (ref.host === "github.com" ? ref.repo : `${ref.host}/${ref.repo}`);
export const viewArgs = (ref) => ["pr", "view", String(ref.number), "--repo", repoArg(ref), "--json", PR_FIELDS];
export const repoArgs = (ref) => ["repo", "view", repoArg(ref), "--json", REPO_FIELDS];

export const METHODS = [["SQUASH", "Squash", "--squash"], ["MERGE", "Merge commit", "--merge"], ["REBASE", "Rebase", "--rebase"]];
export const NOT_ALLOWED = "This repo doesn't allow it";

// The merge of the commit the dialog showed and no other. Never --admin (what GitHub refuses stays refused) nor
// --delete-branch (the repo's own setting does that); with --repo, gh looks at no checkout here.
export function mergeArgs(ref, { method, head }) {
  const flag = METHODS.find(([k]) => k === method)?.[2];
  if (!ref || !flag || !/^[0-9a-f]{40,64}$/i.test(String(head ?? ""))) return null;
  return ["pr", "merge", String(ref.number), "--repo", repoArg(ref), flag, "--match-head-commit", head];
}

// Each check's newest run, by prfacts.js facts()'s rule (check-copies.mjs compares the two): a rerun replaces the run it
// cancelled; cancelled, skipped and neutral ones neither pass nor fail.
const FAILED = new Set(["FAILURE", "TIMED_OUT", "STARTUP_FAILURE", "ACTION_REQUIRED", "ERROR"]);
const checkName = (s) => clean(String(s ?? "").replace(/[\x60<>]/g, "'"));
// Each as a row: { name, is: "failed" | "running" | "passed" | "skipped", how, secs?, url? }. how: GitHub's own word, in small letters.
export function checkRows(rollup) {
  const latest = new Map();
  for (const c of rollup ?? []) {
    const name = c.__typename === "StatusContext" ? c.context : [c.workflowName, c.name].filter(Boolean).join(" / ");
    const at = Date.parse(c.startedAt ?? c.createdAt ?? "") || 0;
    const old = latest.get(name);
    if (!old || at >= old.at) latest.set(name, { at, c });
  }
  return [...latest].map(([name, { at, c }]) => {
    const status = c.__typename === "StatusContext", result = status ? c.state : c.conclusion;
    const runs = status ? ["PENDING", "EXPECTED"].includes(c.state) : c.status !== "COMPLETED", end = Date.parse(c.completedAt ?? "") || 0, url = String(c.detailsUrl ?? c.targetUrl ?? "");
    return { name: checkName(name), is: runs ? "running" : FAILED.has(result) ? "failed" : result === "SUCCESS" ? "passed" : "skipped",
      how: String((runs && !status ? c.status : result) ?? "").toLowerCase(), ...(at > 0 && end >= at && { secs: Math.round((end - at) / 1000) }), ...(/^https?:\/\//.test(url) && { url }) };
  });
}
export function checksOf(rollup) {
  const rows = checkRows(rollup), names = (is) => rows.filter((r) => r.is === is).map((r) => r.name);
  return { total: rows.length, passed: names("passed").length, failed: names("failed"), pending: names("running") };
}

// `gh pr view`'s answer, or null when it isn't one.
export function parsePull(text) {
  const raw = json(text);
  if (!raw || typeof raw !== "object" || !Number(raw.number) || !raw.state) return null;
  return {
    number: Number(raw.number), url: String(raw.url ?? ""), title: clean(raw.title, 200),
    state: raw.state === "MERGED" ? "merged" : raw.state === "CLOSED" ? "closed" : "open",
    draft: Boolean(raw.isDraft), conflicts: raw.mergeable === "CONFLICTING", blocked: raw.mergeStateStatus === "BLOCKED",
    decision: String(raw.reviewDecision ?? ""), head: String(raw.headRefOid ?? ""),
    // ref: the branch as git has it, to find its worktree; branch, to show.
    ref: String(raw.headRefName ?? ""), branch: clean(raw.headRefName, 250), base: clean(raw.baseRefName, 250),
    fork: Boolean(raw.isCrossRepository), auto: Boolean(raw.autoMergeRequest),
    checks: checksOf(raw.statusCheckRollup),
  };
}

// `gh repo view`'s answer, or null: the methods it allows, the one GitHub gives as your default, whether you can merge.
export function parseRepo(text) {
  const raw = json(text);
  if (!raw || typeof raw !== "object" || typeof raw.squashMergeAllowed !== "boolean") return null;
  const allowed = { SQUASH: raw.squashMergeAllowed === true, MERGE: raw.mergeCommitAllowed === true, REBASE: raw.rebaseMergeAllowed === true };
  return { name: clean(raw.nameWithOwner, 140), allowed, preferred: String(raw.viewerDefaultMergeMethod ?? ""),
    canWrite: ["ADMIN", "MAINTAIN", "WRITE"].includes(raw.viewerPermission), deletes: raw.deleteBranchOnMerge === true };
}

// The method lit: the one picked in this dialog while the repo allows it, else GitHub's default for you, else the first allowed.
export function pickMethod(repo, picked = null) {
  if (!repo) return null;
  return [picked, repo.preferred, ...METHODS.map(([k]) => k)].find((k) => k && repo.allowed[k]) ?? null;
}

// --- what's on this computer ---

// Whether a folder is a checkout of the pull request's repo: one of its remotes (`git remote -v`) names the same
// owner/repo (https or ssh, with or without .git, any case; upstream when origin is your fork), or it has the pull
// request's head commit (`hasHead`: a repo renamed or moved since, its remote still the old address). Not the host, which
// an ssh config can rename. A folder only named like the repo may be another's: its branches say nothing about this one.
export function isCheckoutOf(remotes, ref, hasHead = false) {
  if (!ref) return false;
  return hasHead || String(remotes ?? "").split(/\r?\n/).some((l) => {
    const url = /^\S+\s+(.+?)(?:\s+\((?:fetch|push)\).*)?$/.exec(l.trim())?.[1] ?? "";
    return (/[:/]([^/:\s]+\/[^/\s]+?)(?:\.git)?\/*$/i.exec(url)?.[1] ?? "").toLowerCase() === ref.repo.toLowerCase();
  });
}

// The folder `git worktree list --porcelain` has that branch checked out in, or null.
export function treeOf(porcelain, branch) {
  if (!branch) return null;
  for (const block of String(porcelain ?? "").split(/\r?\n\r?\n+/)) {
    const lines = block.split(/\r?\n/);
    if (lines.includes(`branch refs/heads/${branch}`) && !lines.some((l) => l.startsWith("prunable"))) return lines.find((l) => l.startsWith("worktree "))?.slice(9) || null;
  }
  return null;
}

// Every folder it has a checkout in (workingIn's `trees`).
export const treePaths = (porcelain) => String(porcelain ?? "").split(/\r?\n/).filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9));

// The commits in a worktree that aren't on GitHub: neither in the pull request's head nor on a remote branch as fetched.
// Without the head (a commit pushed from elsewhere, not here yet), the remote branches alone.
export const unpushedArgs = (head) => ["rev-list", "--count", "HEAD", "--not", ...(head ? [head] : []), "--remotes"];

const samePlace = (p) => String(p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
const inside = (p, dir) => Boolean(p && dir) && (p === dir || p.startsWith(`${dir}/`));
// The names of the agents working in a folder of this computer. `real`: path -> real path, for a workspace folder a
// symlink leads to (git names a worktree by its real path, a terminal may not). `trees`: the repo's checkouts
// (treePaths): a terminal is in the deepest one that holds it, so an agent in a worktree nested in this one isn't here.
export function workingIn(path, { agents = [], terminals = [], real = {}, trees = [] } = {}) {
  const dir = samePlace(path);
  if (!dir) return [];
  const real1 = (cwd) => { for (const [p, r] of Object.entries(real ?? {})) if (r && inside(cwd, samePlace(p))) return samePlace(r) + cwd.slice(samePlace(p).length); return cwd; };
  const nested = (trees ?? []).map(samePlace).filter((p) => p !== dir && inside(p, dir));
  const isHere = (cwd) => inside(cwd, dir) && !nested.some((p) => inside(cwd, p));
  const here = new Set((terminals ?? []).filter((t) => t?.cwd && !String(t.address ?? "").includes("/") && isHere(real1(samePlace(t.cwd)))).map((t) => String(t.address)));
  return (agents ?? []).filter((a) => a?.status === "working" && here.has(String(a.address))).map((a) => clean(a.app || "an agent", 30));
}

// --- the dialog ---

const NAMES = 6; // check names said on a line; its tooltip has every one

// The lines between the header and the methods, top to bottom: { g: the sign before it, tone, text, tip? }.
// tone: "blocked" | "working" | "done" | "quiet". local: { unpushed, dirty, working: [names] }.
export function factLines(f, repo, local = {}, { moved = false } = {}) {
  const out = [], c = f.checks;
  if (moved) out.push({ g: "!", tone: "working", text: "New commits were pushed. Nothing was merged; these are the checks now." });
  if (c.failed.length) out.push({ g: "✕", tone: "blocked", text: `${plural(c.failed.length, "check")} failed: ${list(c.failed, NAMES)}`, tip: c.failed.join(", ") });
  if (c.pending.length) out.push({ g: "●", tone: "working", text: `${c.passed || c.failed.length ? `${c.pending.length} still running` : `${plural(c.pending.length, "check")} running`}: ${list(c.pending, NAMES)}`, tip: c.pending.join(", ") });
  if (c.passed) out.push({ g: "✓", tone: "done", text: `${plural(c.passed, "check")} passed` });
  else if (!c.failed.length && !c.pending.length) out.push({ g: "", tone: "quiet", text: c.total ? "Its checks were skipped" : "No checks" });
  if (f.decision === "APPROVED") out.push({ g: "✓", tone: "done", text: "Approved" });
  if (f.decision === "CHANGES_REQUESTED") out.push({ g: "✕", tone: "blocked", text: "A review asked for changes" });
  if (f.decision === "REVIEW_REQUIRED") out.push({ g: "!", tone: "working", text: "Waiting for an approving review" });
  if (local.unpushed > 0) out.push({ g: "!", tone: "working", text: `${plural(local.unpushed, "commit")} here ${local.unpushed === 1 ? "isn't" : "aren't"} pushed` });
  if (local.dirty > 0) out.push({ g: "!", tone: "working", text: `${plural(local.dirty, "uncommitted file")} here` });
  const names = local.working ?? [];
  for (const name of new Set(names)) {
    const n = names.filter((x) => x === name).length;
    out.push({ g: "!", tone: "working", text: n > 1 ? `${n} ${name} agents are working here` : `${name} is working here` });
  }
  // A fork's branch isn't the repo's to delete.
  if (repo?.deletes && !f.fork) out.push({ g: "", tone: "quiet", text: `GitHub will delete ${f.branch} after the merge` });
  return out;
}

// Why an open pull request can't be merged from here at all, in one line, or null.
export function whyOff(f, repo) {
  if (f.draft) return "It's a draft. Mark it ready first.";
  if (f.conflicts) return `It conflicts with ${f.base}. Settle the conflicts first.`;
  if (!repo.canWrite) return `Your account can't merge in ${repo.name || "this repo"}: it has no write access.`;
  if (!pickMethod(repo)) return `${repo.name || "This repo"} allows no way of merging.`;
  return null;
}

// Merge's words, and every word it can come to show (laid out unseen, so it never changes width).
export const mergeLabel = (f, busy) => (busy ? "Merging…" : f && (f.checks.failed.length || f.checks.pending.length) ? "Merge anyway" : "Merge");
export const MERGE_WIDTHS = ["Merge", "Merge anyway", "Merging…"];

// What the dialog says once the pull request can't be merged any more: { g, tone, text }, or null while it can.
export function overLine(result, f, { line = null, auto = false } = {}) {
  const base = f?.base || "its base";
  if (result === "merged" || result === "already") return { g: "✓", tone: "done", text: `Already merged into ${base}` };
  if (result === "closed") return { g: "✕", tone: "blocked", text: "Closed on GitHub without merging" };
  if (result === "queued") return { g: "●", tone: "working", text: queuedLine(base, auto) };
  if (result === "unconfirmed") return { g: "●", tone: "working", text: line || "GitHub hasn't said it's merged yet" };
  return null;
}
export const queuedLine = (base, auto) => (auto ? `${base} takes merges through a queue. GitHub will merge it once its checks pass.` : `Added to ${base}'s merge queue. GitHub merges it when its turn comes.`);

// --- gh's answers ---

// What exec threw, as an answer: code null when it ran out of time (gh may have done it), 127 when it never ran.
export function gaveUp(e) {
  const said = String(e?.message ?? e);
  return { code: /took longer|timed? ?out/i.test(said) ? null : 127, stdout: "", stderr: said };
}

// What stopped gh itself, in one word, or null when it's something else: no_gh, signed_out, slow, offline, or limit (GitHub
// asks it to wait). r: { code, stdout, stderr } of the call (or gaveUp() of what exec threw).
export function ghWhy(r) {
  const s = `${r?.stderr ?? ""}\n${r?.stdout ?? ""}`;
  if (/ENOENT|No such file or directory|\bgh not found|not found: gh|executable file not found|cannot find the file|couldn't start|could not start/i.test(s) || (r?.code === 127 && /not found/i.test(s))) return "no_gh";
  if (r?.code === 4 || /gh auth login|not logged in|authentication required|HTTP 401|Bad credentials/i.test(s)) return "signed_out";
  if (/took longer than|timed? ?out|deadline exceeded/i.test(s)) return "slow";
  if (/error connecting to|could not resolve host|no such host|dial tcp|connection (refused|reset)|network is unreachable|proxyconnect|TLS handshake|check your internet connection/i.test(s)) return "offline";
  return /(API|secondary) rate limit|rate limit exceeded/i.test(s) ? "limit" : null;
}
// The same as the one line that says why and what to do, or null: what GitHub says of its limit is its own sentence.
const PROBLEMS = {
  no_gh: (again) => `gh isn't installed. Install GitHub's command line, then ${again}.`,
  signed_out: (again) => `gh isn't signed in. Run gh auth login, then ${again}.`,
  slow: (again) => `GitHub gave no answer in time. Check the connection, then ${again}.`,
  offline: (again) => `Couldn't reach GitHub. Check the connection, then ${again}.`,
};
export const ghProblem = (r, again = "open this again") => PROBLEMS[ghWhy(r)]?.(again) ?? null;

// Why the dialog couldn't read the pull request or its repo: always a line.
export function readProblem(r) {
  const known = ghProblem(r);
  if (known) return known;
  if (/Could not resolve to a (PullRequest|Repository)/i.test(`${r?.stderr ?? ""}`)) return "GitHub has no such pull request, or your account can't see it.";
  return `gh couldn't read it: ${sentence(saidLine(r)) || "it gave no answer."}`;
}

// gh's first line without its sign, the pull request's name and the API's own words around GitHub's. Not its notices
// ("! The merge strategy for main is set by the merge queue" comes before any refusal there). A ruleset's answer is a
// heading, then the rules: the first rule is the line, the heading only when none follows.
const RULES_HEAD = /^Repository rule violations found[:.]?\s*/i;
export function saidLine(r) {
  const lines = `${r?.stderr ?? ""}\n${r?.stdout ?? ""}`.split(/\r?\n/).map((l) => l.trim()).filter((l) => !l.startsWith("!"))
    .map((l) => l.replace(/^[X✗✘✕]\s+/, "").replace(/^(error|GraphQL|gh):\s*/i, "").replace(/^Pull request \S+#\d+ is not mergeable:\s*/i, "")
      .replace(/\s*\((mergePullRequest|enablePullRequestAutoMerge)\)\s*$/i, "")).filter(Boolean);
  const first = lines[0] ?? "";
  return clean(RULES_HEAD.test(first) ? first.replace(RULES_HEAD, "") || lines[1] || first : first, 240);
}
const sentence = (s) => (s && !/[.!?…]$/.test(s) ? `${s}.` : s);

// What GitHub waits for, from what it says about the pull request; "" when nothing there tells.
export function waitingFor(f) {
  if (!f) return "";
  const parts = [];
  if (f.decision === "REVIEW_REQUIRED") parts.push("an approving review");
  if (f.decision === "CHANGES_REQUESTED") parts.push("the changes a review asked for");
  if (f.checks.failed.length) parts.push(`failed checks to pass (${list(f.checks.failed, NAMES)})`);
  if (f.checks.pending.length) parts.push(`checks to finish (${list(f.checks.pending, NAMES)})`);
  return parts.join(" and ");
}

// The line under the methods after a refusal: GitHub's own first line, and, when all it says is that the branch's rules
// aren't met, what they wait for.
export function refusalLine(r, f, base) {
  const known = ghProblem(r, "try again");
  if (known) return known;
  const said = sentence(saidLine(r)) || "gh gave no reason.";
  const rules = /base branch policy prohibits|^Repository rule violations found/i.test(said);
  const wait = rules ? waitingFor(f) : "";
  return `GitHub said no: ${said}${wait ? ` It's waiting for ${wait}.` : rules ? ` ${base || "The base branch"}'s rules want something more, like a required check that hasn't reported: GitHub's page says what.` : ""}`;
}

// gh's words when the base has a merge queue: it was put in it (its method is the queue's), or was in it already.
const QUEUE = /merge queue|already queued to merge/i;

// What a merge came to: { result, line?, auto? }. ran: the gh pr merge ({ code, stdout, stderr }, code null: exec gave up
// on it); now: the pull request read after it (parsePull; null: it couldn't be read); ask: the entry; resumed: looked up
// after Herdr or the switcher started again, so gh's answer is gone (ran.code null). gh ending well
// isn't a merge: off a terminal it says nothing when it merges, and a base with a merge queue only queues it.
export function outcome({ ask, ran, now, resumed = false }) {
  const text = `${ran?.stderr ?? ""}\n${ran?.stdout ?? ""}`;
  const ok = ran?.code === 0;
  if (now?.state === "merged") return { result: ok && !/was already merged/i.test(text) ? "merged" : "already" };
  if (now?.state === "closed") return { result: "closed" };
  if (ok && QUEUE.test(text)) return { result: "queued", auto: Boolean(now?.auto) };
  if (ok) return { result: "unconfirmed", line: "GitHub took the merge but doesn't say it's merged yet. Look again in a minute." };
  if (/head branch was modified|head (sha|commit|ref)[^\n]*(match|modified|changed)|expected ?head ?oid/i.test(text) || (now?.head && now.head !== ask.head)) return { result: "moved" };
  if (resumed) return { result: "unconfirmed", line: "Herdr started again while it was merging, and GitHub doesn't say it's merged. Look at it again." };
  if (ran?.code == null && !now) return { result: "unconfirmed", line: "GitHub gave no answer, so it may have merged or not. Look again in a minute." };
  return { result: "refused", line: refusalLine(ran, now, ask.base) };
}

// Whether another look is worth its wait: gh said yes (or never answered) and GitHub still says open, with no queue.
export function lookAgain({ ran, now }) {
  if (now && now.state !== "open") return false;
  if (ran?.code === 0) return !QUEUE.test(`${ran.stderr}\n${ran.stdout}`);
  return ran?.code == null;
}

// --- the marks ---

const entries = (marks) => (marks && typeof marks === "object" && !Array.isArray(marks) ? marks : {});

// A pull request's entry while it counts: "ask" until taken or ASK_KEEP, "merging" for MERGING_KEEP (a runner that went
// away can't hold the button for ever), "done" for DONE_KEEP.
export function mergeOf(marks, key, now) {
  const m = entries(marks)[key];
  if (!m || typeof m !== "object") return null;
  return within(m.at, now, m.state === "ask" ? ASK_KEEP : m.state === "merging" ? MERGING_KEEP : DONE_KEEP) ? m : null;
}
export const isMerging = (m) => m?.state === "ask" || m?.state === "merging";

// The marks with this ask in them, or null when it's being merged or was merged already (another screen's press): the
// dialog then follows that entry instead.
export function withAsk(marks, ask, now) {
  const m = mergeOf(marks, ask.key, now);
  if (isMerging(m) || (m?.state === "done" && (m.result === "merged" || m.result === "already"))) return null;
  return { ...entries(marks), [ask.key]: { ...ask, state: "ask", at: now } };
}
// The marks once a dialog's own read found it merged or closed by someone else, so the rows catch up at once; null when
// they say so already, or a merge of ours is still under way (its end says it).
export function withEnd(marks, end, now) {
  const m = mergeOf(marks, end.key, now);
  if (isMerging(m) || (m?.state === "done" && (m.result === end.result || (m.result === "merged" && end.result === "already")))) return null;
  return { ...entries(marks), [end.key]: { ...end, state: "done", at: now } };
}
// The asks to take now: fresh, and none already being merged here (`running`: their keys).
export const asksToTake = (marks, running, now) => Object.values(entries(marks)).filter((m) => m?.state === "ask" && mergeOf(marks, m.key, now) && !running.has(m.key));
// An ask of this dialog's that nobody took in time, taken back: the marks without it, or null (it isn't there, or was taken).
export function withoutAsk(marks, key, id, now) {
  const m = entries(marks)[key];
  if (m?.state !== "ask" || m.id !== id || mergeOf(marks, key, now)) return null;
  const { [key]: _gone, ...rest } = entries(marks);
  return rest;
}
// As the switcher starts (Herdr restarted, or its mod was reloaded): no ask from before is ever run, and the merges that
// were under way are looked up, never run again. { marks (null: nothing changed), resume: [entries] }
export function atStart(marks, running, now) {
  const all = entries(marks), out = {}, resume = [];
  let changed = false;
  for (const [key, m] of Object.entries(all)) {
    if (m?.state === "done" && mergeOf(all, key, now)) out[key] = m;
    else if (m?.state === "merging" && running.has(key)) out[key] = m;
    else {
      changed = true;
      if (m?.state === "merging" && prRef(m.url)?.key === key) { out[key] = { ...m, at: now }; resume.push(out[key]); }
    }
  }
  return { marks: changed ? out : null, resume };
}
// The marks without what no longer counts, or null when nothing goes.
export function pruned(marks, running, now) {
  const all = entries(marks);
  const keep = Object.entries(all).filter(([key]) => running.has(key) || mergeOf(all, key, now));
  return keep.length === Object.keys(all).length ? null : Object.fromEntries(keep);
}

// A row's pull request with what a merge here already knows: GitHub said merged, so a read that began before it (or an
// answer a moment behind) doesn't take it back. Merged is for good, so its age doesn't matter.
export function withMerged(pr, marks) {
  const key = pr?.state === "OPEN" ? prRef(pr.url)?.key : null;
  const m = key ? entries(marks)[key] : null;
  return m?.state === "done" && (m.result === "merged" || m.result === "already") ? { ...pr, state: "MERGED", head: m.head || pr.head } : pr;
}

// The id of the entry that says a row's open pull request was closed meanwhile, or null. It can be opened again, so the
// row isn't told it's closed: it reads GitHub again, once per entry.
export function closedId(pr, marks, now) {
  const key = pr?.state === "OPEN" ? prRef(pr.url)?.key : null;
  const m = key ? mergeOf(marks, key, now) : null;
  return m?.state === "done" && m.result === "closed" ? m.id : null;
}

// Whether a Merge dialog is open on that pull request (it says the refusal itself).
export const dialogOpen = (open, key, now) => Object.values(entries(open)).some((o) => o?.key === key && within(o.at, now, OPEN_KEEP));
// The open dialogs with this one's beat (key null: it closed), and those gone quiet taken out.
export function withOpen(open, id, key, now) {
  const out = Object.fromEntries(Object.entries(entries(open)).filter(([k, o]) => k !== id && within(o?.at, now, OPEN_KEEP)));
  if (key) out[id] = { key, at: now };
  return out;
}

// The toast for a merge that ended with no dialog open, or null (merged, or merged already: the row says it).
export function endToast(m) {
  if (m.result === "refused") return { title: `#${m.number} wasn't merged`, body: `${m.line}${m.title ? `\n${clean(m.title, 80)}` : ""}`, level: "error" };
  if (m.result === "moved") return { title: `#${m.number} wasn't merged`, body: `New commits were pushed to ${m.branch} meanwhile. Press Merge… again to see its checks now.`, level: "error" };
  if (m.result === "closed") return { title: `#${m.number} wasn't merged`, body: "It was closed on GitHub meanwhile.", level: "error" };
  if (m.result === "queued") return { title: `#${m.number} isn't merged yet`, body: queuedLine(m.base, m.auto), level: "info" };
  if (m.result === "unconfirmed") return { title: `#${m.number} may not be merged yet`, body: m.line, level: "warning" };
  return null;
}
