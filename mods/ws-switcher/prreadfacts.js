// prreadfacts.js: pull requests as GitHub's GraphQL gives them, for a phone: what is asked, and its answers in the shape of `gh pr view --json` and
// `gh repo view --json`. So what counts as a failed check, what can be merged and how is said by mergefacts.js alone, for the window and the
// phone. No Herdr imports. Every value goes along as a variable, never in a query's text. Nothing here writes.

import { checkRows, checksOf, clean, parsePull, parseRepo } from "./mergefacts.js";

export const LIST = 30, LISTED_CHECKS = 60, CHECKS = 100, LAST = 50, FILES = 100; // how much of each is asked for
export const TEXT = 20000, BODY = 4000, ALL = 400 * 1024;                          // characters of the text and of each other body; bytes of a page
const HUNK = 12, NOTES = 20;

// --- the queries ---

const CHECK = `fragment C on StatusCheckRollupContext { __typename ... on CheckRun { name status conclusion startedAt completedAt detailsUrl checkSuite { workflowRun { workflow { name } } } } ... on StatusContext { context state createdAt targetUrl } }`;
const HEAD = `number url title state isDraft mergeable reviewDecision headRefOid headRefName baseRefName isCrossRepository isInMergeQueue updatedAt author { login } reviewRequests { totalCount }`;
const checks = (n, more = "") => `last: commits(last: 1) { nodes { commit { ${more}statusCheckRollup { contexts(first: ${n}) { totalCount nodes { ...C } } } } } }`;
const REPO = `nameWithOwner viewerPermission viewerDefaultMergeMethod squashMergeAllowed mergeCommitAllowed rebaseMergeAllowed deleteBranchOnMerge`;
const FULL = `${HEAD} mergeStateStatus autoMergeRequest { enabledAt } isMergeQueueEnabled mergeQueueEntry { position } ${checks(CHECKS, "oid messageHeadline committedDate ")}`;
const LIMIT = `viewer { login } rateLimit { remaining resetAt }`;

// Of up to 20 repos at once: r0, r1, … in the answer. vars: { o0, n0, … }.
export function listQuery(repos) {
  const vars = Object.fromEntries(repos.flatMap(({ repo }, i) => { const [o, n] = repo.split("/"); return [[`o${i}`, o], [`n${i}`, n]]; }));
  return { vars, query: `query Lists(${Object.keys(vars).map((k) => `$${k}: String!`).join(", ")}) { ${LIMIT} ${repos.map((_r, i) => `r${i}: repository(owner: $o${i}, name: $n${i}) { ...R }`).join(" ")} }
fragment R on Repository { nameWithOwner parent { nameWithOwner } pullRequests(states: OPEN, first: ${LIST}, orderBy: { field: UPDATED_AT, direction: DESC }) { totalCount nodes { ${HEAD} ${checks(LISTED_CHECKS)} } } }
${CHECK}` };
}
const one = (name, more = "") => `query ${name}($owner: String!, $name: String!, $number: Int!) { ${LIMIT} repository(owner: $owner, name: $name) { ${REPO} pullRequest(number: $number) { ${FULL} ${more} } } }
${CHECK}`;
export const LOOK_QUERY = one("Look");
export const PAGE_QUERY = one("Page", `body createdAt mergedAt additions deletions changedFiles commits { totalCount }
 reviews(last: ${LAST}) { totalCount nodes { author { login } state body submittedAt } } comments(last: ${LAST}) { totalCount nodes { author { login } body createdAt } }
 reviewThreads(last: ${LAST}) { totalCount nodes { isResolved isOutdated path line startLine diffSide comments(first: ${NOTES}) { totalCount nodes { author { login } body createdAt diffHunk } } } }
 files(first: ${FILES}) { totalCount nodes { path additions deletions changeType } }`);

// --- the same shape as gh's own ---

const contexts = (node) => node?.last?.nodes?.[0]?.commit?.statusCheckRollup?.contexts ?? { totalCount: 0, nodes: [] };
const rollup = (node) => contexts(node).nodes.map((c) => ({ ...c, workflowName: c.checkSuite?.workflowRun?.workflow?.name }));
export const asView = (node) => JSON.stringify({ ...node, last: undefined, statusCheckRollup: rollup(node) });
export const asRepo = (node) => JSON.stringify({ ...node, pullRequest: undefined, pullRequests: undefined });
export const pullOf = (node) => (node ? parsePull(asView(node)) : null);
export const repoOf = (node) => (node ? parseRepo(asRepo(node)) : null);

// --- as a phone gets it ---

const time = (t) => Date.parse(t ?? "") || 0;
// A link that a phone may open: https, and to the very host the repo's remote names. Else none.
export function linkOf(url, host) { try { const u = new URL(url); return u.protocol === "https:" && u.host === String(host).toLowerCase() && !u.username && !u.password ? { url: u.href } : {}; } catch { return {}; } }
// The commit that would be merged: its first line and when it was made. None when GitHub's last one isn't the head yet.
export const lastOf = (node) => { const c = node?.last?.nodes?.[0]?.commit; return c?.oid && c.oid === node.headRefOid ? { last: { subject: clean(c.messageHeadline, 200), at: time(c.committedDate) } } : {}; };
const by = (n) => clean(n?.author?.login ?? "ghost", 60);
// Someone else's text over several lines: what would turn a line around or can't be seen goes, its lines and tabs stay.
export function words(s, max) {
  const t = String(s ?? "").replace(/\r\n?/g, "\n").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]+/g, "").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim();
  return t.length > max ? { text: t.slice(0, max).replace(/[\ud800-\udbff]$/, ""), cut: true } : { text: t };
}
const REVIEW = { APPROVED: "approved", CHANGES_REQUESTED: "changes", REVIEW_REQUIRED: "waiting" };
export const reviewOf = (node) => REVIEW[node.reviewDecision] ?? (node.reviewRequests?.totalCount > 0 ? "waiting" : null);
// What both a row and a page say.
function common(node, login) {
  const p = pullOf(node), review = reviewOf(node);
  return { number: p.number, title: p.title, by: by(node), draft: p.draft, state: p.state, ...(review && { review }), ...(p.conflicts && { conflicts: true }), branch: p.branch, into: p.base, ...(p.fork && { fork: true }), updated: time(node.updatedAt), ...(login && node.author?.login === login && { mine: true }) };
}
export function rowOf(node, login) {
  const c = checksOf(rollup(node)), more = contexts(node).totalCount > LISTED_CHECKS;
  const is = c.failed.length ? "failed" : c.pending.length || (more && c.total) ? "running" : c.passed ? "passed" : "none";
  return { ...common(node, login), checks: { is, failed: c.failed.length, running: c.pending.length, passed: c.passed, ...(more && { more }) }, ...(node.isInMergeQueue && { queued: true }) };
}
export const listOf = (node, login) => ({ rows: (node.pullRequests?.nodes ?? []).filter(Boolean).map((n) => rowOf(n, login)), ...(node.pullRequests?.totalCount > LIST && { more: true }) });

const SAID = { APPROVED: "approved", CHANGES_REQUESTED: "changes", COMMENTED: "comment", DISMISSED: "dismissed" };
const LETTER = { ADDED: "A", DELETED: "D", RENAMED: "R", COPIED: "A" }, ORDER = ["failed", "running", "passed", "skipped"];
const more = (key, list, had) => (list?.totalCount > had ? { [`${key}_more`]: true } : {});
const noteOf = (n) => ({ by: by(n), ...words(n.body, BODY), at: time(n.createdAt) });
// A page's pull request: contract "pr". key, full: how its repo is called. host: where it is.
export function pageOf(node, { key, full, host }) {
  const { mine: _mine, ...its } = common(node), rows = checkRows(rollup(node)), text = words(node.body, TEXT);
  const reviews = (node.reviews?.nodes ?? []).filter((r) => r && SAID[r.state] && (r.state !== "COMMENTED" || r.body)).map((r) => ({ by: by(r), is: SAID[r.state], ...words(r.body, BODY), at: time(r.submittedAt) }));
  const comments = (node.comments?.nodes ?? []).filter(Boolean).map(noteOf);
  const threads = (node.reviewThreads?.nodes ?? []).filter(Boolean).map((t) => {
    const notes = t.comments?.nodes ?? [];
    return { path: String(t.path), ...(t.line && { line: t.line }), ...(t.startLine && t.startLine !== t.line && { from: t.startLine }), side: t.diffSide === "LEFT" ? "old" : "new", ...(t.isOutdated && { old: true }), ...(t.isResolved && { done: true }),
      hunk: words(String(notes[0]?.diffHunk ?? "").split("\n").slice(-HUNK).join("\n"), BODY).text, notes: notes.map(noteOf), ...more("notes", t.comments, notes.length) };
  }).sort((a, b) => Number(Boolean(a.done)) - Number(Boolean(b.done)));
  const files = (node.files?.nodes ?? []).filter(Boolean).map((f) => ({ path: String(f.path), letter: LETTER[f.changeType] ?? "M", add: f.additions, del: f.deletions }));
  const pr = { repo: key, full, ...linkOf(node.url, host), ...its, head: String(node.headRefOid), created: time(node.createdAt), ...(node.mergedAt && { merged: time(node.mergedAt) }), text: text.text, ...(text.cut && { cut: true }),
    checks: ORDER.flatMap((is) => rows.filter((r) => r.is === is)), ...more("checks", contexts(node), CHECKS), reviews, ...more("reviews", node.reviews, node.reviews?.nodes.length), comments, ...more("comments", node.comments, comments.length),
    threads, ...more("threads", node.reviewThreads, threads.length), files, ...more("files", node.files, files.length), add: node.additions, del: node.deletions, count: node.changedFiles, commits: node.commits?.totalCount ?? 0,
    ...(node.isInMergeQueue && { queued: node.mergeQueueEntry?.position ? { place: node.mergeQueueEntry.position } : {} }), ...(node.autoMergeRequest && { auto: true }) };
  return smaller(pr);
}
// No larger than a line may carry: the oldest comments go first, then reviews, then threads that are done.
function smaller(pr) {
  const size = () => Buffer.byteLength(JSON.stringify(pr));
  for (const [key, may] of [["comments", () => true], ["reviews", () => true], ["threads", (t) => t.done], ["threads", () => true]]) while (size() > ALL) {
    const i = key === "threads" ? pr.threads.findLastIndex(may) : pr[key].findIndex(may);
    if (i < 0) break;
    pr[key].splice(i, 1); pr[`${key}_more`] = true;
  }
  return pr;
}

// --- whether it can be merged ---

// Why not, in one word, by the rule of mergefacts.js whyOff(): over, draft, conflicts, write (no right to) or method (none allowed). null: it can.
export function whyNot(p, repo) {
  if (p.state !== "open") return "over";
  if (p.draft) return "draft";
  if (p.conflicts) return "conflicts";
  if (!repo?.canWrite) return "write";
  return Object.values(repo.allowed).some(Boolean) ? null : "method";
}
