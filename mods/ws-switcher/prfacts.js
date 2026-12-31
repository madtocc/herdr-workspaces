// What a pull request's state means for its board card: the facts worth keeping
// from `gh pr view --json`, the one status a card shows, what to tell the card's
// agent or the person, and the words for it. It imports one pure sibling: prs.js does the asking,
// the sending and the files. The wake rules follow Compozy's pull request monitors.

// What prs.js asks gh for.
export const FIELDS = "number,url,title,state,isDraft,mergeable,mergeStateStatus,reviewDecision,statusCheckRollup,headRefOid,headRefName,baseRefName,reviews,mergedAt,isCrossRepository,headRepository,headRepositoryOwner";
// What it asks for a merged spec card's branch (`gh pr list --head <branch> --state all`): every pull request on it, so
// a newer one holds the merge's rows back (slicetable.js syncRow).
export const BRANCH_FIELDS = "number,url,state,mergedAt,headRefOid,headRefName";

import { nameLines, quoted } from "./handfacts.js";

export const QUIET = 120e3; // new reviews wait for this much quiet, so a burst is one message
export const HOLD = 300e3;  // … but never longer than this
const SLACK = 15e3;         // GitHub's clock and this one may differ by this much
const KEEP_SEEN = 300;
const STALE = 600e3;        // a status this old isn't shown while GitHub can't be read: it may no longer be true

const FAILED = new Set(["FAILURE", "TIMED_OUT", "STARTUP_FAILURE", "ACTION_REQUIRED", "ERROR"]);
const REVIEWED = { APPROVED: "approved", CHANGES_REQUESTED: "requested changes", COMMENTED: "commented" };

// Text from GitHub (check names, logins, titles) is someone else's: one line, short.
export const clean = (s, max = 60) => {
  const t = String(s ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/[\x60<>]/g, "'").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
// A spec's id as a command takes it: <home>/<slug>.
const SPEC_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/;
const list = (names, max = 4) => (names.length > max ? `${names.slice(0, max).join(", ")} and ${names.length - max} more` : names.join(", "));

// A `pr:` line: a GitHub URL, or a number ("12", "#12") in the task folder's repo.
export function parsePr(value) {
  const v = String(value ?? "").trim();
  const m = /github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/.exec(v);
  if (m) return { repo: m[1], number: Number(m[2]) };
  const n = /^#?(\d+)$/.exec(v);
  return n ? { repo: null, number: Number(n[1]) } : null;
}

// The repo of a GitHub remote URL (https or ssh), or null.
export function repoOfRemote(url) {
  const m = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(String(url ?? "").trim());
  return m ? m[1] : null;
}

const repoName = ({ headRepositoryOwner: who, headRepository: repo }) => (who?.login && repo?.name && /^[\w.-]+\/[\w.-]+$/.test(`${who.login}/${repo.name}`) ? `${who.login}/${repo.name}` : null);
// gh's answer, cut down. Checks: each name's newest run counts (a rerun replaces
// the run it cancelled); cancelled, skipped and neutral ones neither pass nor fail.
export function facts(raw) {
  const latest = new Map();
  for (const c of raw.statusCheckRollup ?? []) {
    const name = c.__typename === "StatusContext" ? c.context : [c.workflowName, c.name].filter(Boolean).join(" / ");
    const at = Date.parse(c.startedAt ?? c.createdAt ?? "") || 0;
    const old = latest.get(name);
    if (!old || at >= old.at) latest.set(name, { at, c });
  }
  const failed = [], pending = [];
  let passed = 0;
  for (const [name, { c }] of latest) {
    const done = c.__typename === "StatusContext" ? !["PENDING", "EXPECTED"].includes(c.state) : c.status === "COMPLETED";
    const result = c.__typename === "StatusContext" ? c.state : c.conclusion;
    if (!done) pending.push(clean(name));
    else if (FAILED.has(result)) failed.push(clean(name));
    else if (result === "SUCCESS") passed++;
  }
  return {
    number: raw.number, url: raw.url, title: clean(raw.title, 100),
    state: raw.state === "MERGED" ? "merged" : raw.state === "CLOSED" ? "closed" : "open",
    draft: Boolean(raw.isDraft),
    head: raw.headRefOid ?? "", branch: clean(raw.headRefName ?? ""), base: clean(raw.baseRefName ?? ""),
    mergedAt: raw.mergedAt ?? null,
    // Its branch is in another repo (from: which one, when GitHub says it), so one of that name here is something else.
    fork: Boolean(raw.isCrossRepository), from: raw.isCrossRepository ? repoName(raw) : null,
    // null: GitHub hasn't worked it out yet.
    mergeable: raw.mergeable === "MERGEABLE" ? true : raw.mergeable === "CONFLICTING" ? false : null,
    merge: raw.mergeStateStatus ?? "",
    decision: raw.reviewDecision ?? "",
    checks: { total: latest.size, passed, failed, pending },
    // Not the drafts only their author sees.
    reviews: (raw.reviews ?? []).filter((r) => r.id && r.state !== "PENDING")
      .map((r) => ({ id: r.id, by: clean(r.author?.login ?? "someone", 40), state: r.state, at: Date.parse(r.submittedAt ?? "") || 0 })),
  };
}

// Open, not a draft, every check passed (or none), approved (or no review
// needed), and GitHub says it can merge. One fact unknown: not ready.
export function ready(f) {
  return f.state === "open" && !f.draft && f.mergeable === true && !f.checks.failed.length && !f.checks.pending.length
    && (f.decision === "" || f.decision === "APPROVED") && !["BLOCKED", "BEHIND", "DIRTY", "UNKNOWN", "DRAFT"].includes(f.merge);
}

// Why a card's pull request couldn't be read for a while, or null: until then its last status stays. e: what prs.js remembers
// of it, { at (when it was last read), err (why the last try failed) }.
export const staleOf = (e, now) => (e.err && now - (e.at ?? 0) > STALE ? e.err : null);

// The one status a card shows: { number, url, label, tone, tip, draft, state, conflicts, title, branch, base }. `tone` is a
// theme color's name; `draft`: open and a draft, whatever the label says (the board's Mark ready); `state` ("open" |
// "merged" | "closed") and `conflicts` (GitHub says it conflicts, also under another label such as Checks failing): the
// board's Merge…, whose dialog shows `title`, `branch` and `base` while it asks. `stale`: why GitHub couldn't be read for a
// while; then there's no status (and no state), because the last one may no longer be true.
export function chip(f, stale) {
  const c = f.checks;
  const checks = !c.total ? "No checks"
    : [c.failed.length && `${c.failed.length} failed`, c.pending.length && `${c.pending.length} running`, `${c.passed} passed`].filter(Boolean).join(", ");
  const review = { APPROVED: "Approved", CHANGES_REQUESTED: "Changes requested", REVIEW_REQUIRED: "Needs a review" }[f.decision];
  const tip = [`#${f.number} ${f.title}`, `${f.branch} → ${f.base}`, checks, c.failed.length && `Failed: ${list(c.failed, 6)}`, review, "Click opens it on GitHub"].filter(Boolean).join("\n");
  const as = (label, tone) => ({ number: f.number, url: f.url, label, tone, tip, draft: f.state === "open" && Boolean(f.draft),
    state: f.state, conflicts: f.state === "open" && f.mergeable === false, title: f.title, branch: f.branch, base: f.base });
  if (f.state === "merged") return as("Merged", "done");
  if (f.state === "closed") return as("Closed", "dim");
  if (stale) return { number: f.number, url: f.url, label: "", tone: "dim", tip: `#${f.number} ${f.title}\n${stale}` };
  if (c.failed.length) return as("Checks failing", "blocked");
  if (f.decision === "CHANGES_REQUESTED") return as("Changes requested", "blocked");
  if (f.mergeable === false) return as("Conflicts", "blocked");
  if (f.draft) return as("Draft", "dim");
  if (c.pending.length) return as("Checks running", "working");
  if (ready(f)) return as("Ready to merge", "done");
  if (f.decision === "REVIEW_REQUIRED") return as("Needs a review", "muted");
  return as("Open", "muted");
}

// One read of a card's pull request: what changed since the last one.
//   prev: what the last step returned as `s` (null the first time)
//   ctx:  { now, me, workSince, lastWorking }: your GitHub login, and when the
//         card's agent was last working (from, until)
// Returns { s, wakes, notes }. wakes are for the card's agent:
//   { kind: "checks" }    a check failed; once per head commit (failures already there count)
//   { kind: "conflicts" } it conflicts with its base; once per head commit
//   { kind: "reviews", items: [{ by, state }] }  new reviews, after QUIET of quiet (at most HOLD)
// notes are for the person: "opened" (the first time it's seen open, once per pull
// request: openColumn says where its card goes), "ready" (once per head commit),
// "merged", "closed".
// Not told: reviews already there the first time, a push by itself, checks that
// pass, and reviews by you sent while the agent was working (they're its own replies).
export function step(prev, f, ctx) {
  const first = !prev || prev.number !== f.number;
  const s = first
    ? { number: f.number, url: f.url, state: null, told: {}, seen: f.reviews.map((r) => r.id), wait: null }
    : { ...prev, told: { ...prev.told }, seen: [...prev.seen] };
  const wakes = [], notes = [];
  if (f.state === "open") {
    if (!s.told.open) { s.told.open = true; notes.push("opened"); }
    if (f.checks.failed.length && s.told.fail !== f.head) { s.told.fail = f.head; wakes.push({ kind: "checks" }); }
    if (f.mergeable === false && s.told.conflict !== f.head) { s.told.conflict = f.head; wakes.push({ kind: "conflicts" }); }
    const seen = new Set(s.seen);
    const fresh = f.reviews.filter((r) => !seen.has(r.id));
    s.seen = [...s.seen, ...fresh.map((r) => r.id)].slice(-KEEP_SEEN);
    const own = (r) => Boolean(ctx.me) && r.by === ctx.me && ctx.workSince != null
      && r.at >= ctx.workSince - SLACK && r.at <= (ctx.lastWorking ?? ctx.workSince) + SLACK;
    const news = fresh.filter((r) => REVIEWED[r.state] && !own(r)).map((r) => ({ by: r.by, state: r.state }));
    if (news.length) s.wait = { since: s.wait?.since ?? ctx.now, last: ctx.now, items: [...(s.wait?.items ?? []), ...news] };
    if (s.wait && (ctx.now - s.wait.last >= QUIET || ctx.now - s.wait.since >= HOLD)) {
      wakes.push({ kind: "reviews", items: s.wait.items });
      s.wait = null;
    }
    if (ready(f) && s.told.ready !== f.head) { s.told.ready = f.head; notes.push("ready"); }
  } else {
    s.wait = null;
    if (f.state === "merged" && s.state !== "merged") notes.push("merged");
    if (f.state === "closed" && s.state === "open") notes.push("closed");
  }
  s.state = f.state;
  s.url = f.url;
  return { s, wakes, notes };
}

// Where a card goes when its pull request is first seen open. Work that wasn't
// begun with the card's Start (an orchestrator's, your own) leaves it in a column
// before the board's start one, with nobody to move it: it goes to `finish`, or
// to `start` while the pull request is a draft. null: it stays (it's at the start
// column or past it, or in a column the board doesn't have).
//   board: { columns, start, finish }, as boardOf gives it.
export function openColumn(board, status, draft) {
  const at = board.columns.indexOf(status), start = board.columns.indexOf(board.start);
  if (at < 0 || start < 0 || at >= start) return null;
  const to = draft ? board.start : board.finish;
  return board.columns.indexOf(to) > at ? to : null;
}

// Wakes waiting for the agent to be free, as one: a kind once, reviews gathered.
export function mergeWakes(queue, more) {
  const out = queue.map((w) => ({ ...w }));
  for (const w of more) {
    const old = out.find((x) => x.kind === w.kind);
    if (!old) out.push({ ...w });
    else if (w.kind === "reviews") old.items = [...(old.items ?? []), ...(w.items ?? [])];
  }
  return out;
}

// Of the wakes that waited, the ones still true of the pull request as it is now.
export function stillTrue(wakes, f) {
  if (f.state !== "open") return [];
  return wakes.filter((w) => (w.kind === "checks" ? f.checks.failed.length > 0 : w.kind === "conflicts" ? f.mergeable === false : true));
}

const reviewers = (items) => {
  const by = new Map();
  for (const r of items) by.set(r.by, r.state === "COMMENTED" && by.has(r.by) ? by.get(r.by) : r.state);
  return [...by].map(([who, state]) => `${who} ${REVIEWED[state] ?? "reviewed"}`);
};

// One line per wake, for a toast.
export function wakeLines(wakes, f) {
  return wakes.map((w) => {
    if (w.kind === "checks") return `${plural(f.checks.failed.length, "check")} failed: ${list(f.checks.failed)}`;
    if (w.kind === "conflicts") return `It conflicts with ${f.base}`;
    return `New reviews: ${list(reviewers(w.items ?? []))}`;
  });
}

// What may be pushed where for a pull request from a fork: its branch is in another repo, and one of that name in this one isn't it.
export const forkWords = (repo, f) => `This pull request comes from a fork: its branch ${quoted(f.branch)} is in ${f.from ? quoted(f.from) : "another repo"}, not in ${repo}. Push nothing to ${repo}, to no branch of it, also not to one of the same name. When this checkout is on another branch, leave that as it is and bring the pull request's commits (refs/pull/${f.number}/head of ${repo}) into a worktree of their own. What you commit may go to the fork's own branch alone, and only when the fork is the person's or lets maintainers push (\`gh pr view ${f.number} --repo ${repo} --json headRepositoryOwner,headRefName,maintainerCanModify\`); else push nothing and say what has to change.`;

// What the card's agent is sent. It names where to read the rest: the facts here
// are GitHub's, so the agent reads logs and reviews itself.
export function wakeText(task, repo, f, wakes) {
  const lines = wakes.map((w) => {
    if (w.kind === "checks") {
      const running = f.checks.pending.length ? ` (${f.checks.pending.length} still running)` : "";
      return [`- ${plural(f.checks.failed.length, "check")} failed on ${f.head.slice(0, 7)}${running}. \`gh pr checks ${f.number} --repo ${repo}\` lists them with their links, and \`gh run view <run id> --repo ${repo} --log-failed\` shows why one failed. By the names they were given:`, ...nameLines(f.checks.failed)].join("\n");
    }
    if (w.kind === "conflicts") return `- It conflicts with ${quoted(f.base)}. Bring ${quoted(f.base)} in (rebase or merge, as this repo does it)${f.fork ? " and settle the conflicts" : ", settle the conflicts and push"}.`;
    return `- New reviews: ${list(reviewers(w.items ?? []), 8)}. Read them before changing anything: \`gh pr view ${f.number} --repo ${repo} --comments\` for the reviews, and \`gh api repos/${repo}/pulls/${f.number}/comments\` for the comments on lines.`;
  });
  return [
    `[Herdr] Pull request #${f.number} for ${task.id} (${f.url}) needs you:`,
    ...lines,
    `Fix what is yours to fix${f.fork ? "" : " and push to the same branch"}; say so if something needs a person. ${f.fork ? `${forkWords(repo, f)} ` : ""}Herdr tells you here again when a check fails or a review arrives, so end your turn instead of waiting on them.`,
  ].join("\n");
}

// Who is told about a spec card's pull request (prs.js): the agent at one of that pull request's rows' Terminal (a row
// before the board's last column first, then the latest Started), when the terminal is an agent's and fits the row
// (fits: slicetable.js terminalFits, given the terminal's created time, so an address handed to another terminal later
// isn't taken for it). null: nobody there, and the card's own agent is told instead.
//   rows: the pull request's rows (slicetable.js sliceRows'); ag: agents(); tm: terminals(); last: the board's last column.
export function rowAgent(rows, ag, tm, last, fits = () => true) {
  const closed = (r) => String(r?.status ?? "").trim().toLowerCase() === String(last ?? "").trim().toLowerCase();
  const order = (rows ?? []).filter((r) => String(r?.terminal ?? "").trim())
    // A row's column as the board reads it (slicetable.js rowColumn: any case; a status the board hasn't is its first column).
    .sort((a, b) => (Number(closed(a)) - Number(closed(b))) || String(b.started ?? "").localeCompare(String(a.started ?? "")));
  for (const r of order) {
    const a = (ag ?? []).find((x) => x.address === String(r.terminal).trim());
    if (!a) continue;
    const rec = (tm ?? []).find((x) => x.address === a.address);
    if (rec && !fits(r.started, rec.created_ms)) continue;
    return a;
  }
  return null;
}

// --- A spec card's merge: its rows judged by slicetable.js syncRow (rowsMergedSync), the person told what moved ---

// One of `gh pr list --json BRANCH_FIELDS`' pull requests (or facts()' answer) as syncRow takes it.
export function branchPr(raw) {
  const st = String(raw?.state ?? "").toLowerCase();
  return { number: Number(raw?.number) || 0, url: String(raw?.url ?? ""), state: st === "merged" ? "merged" : st === "closed" ? "closed" : "open",
    mergedAt: raw?.mergedAt ?? null, head: String(raw?.headRefOid ?? raw?.head ?? "") };
}

// The toast for a spec card's merged pull request: the slices it moved, the ones held back and why, and the card.
// { name (the card's id, with its repo when the rows name several), number, moved: [slice ids], held: [{ slice, held, why }],
// closes (every slice of the spec has a row in the last column now: the card moved there), done (that column's label),
// spec (the spec's id), unread (the spec's file couldn't be read, so the card can't be checked), noSync (Specs is off for the
// workspace, or the card names no spec: herdr-ws-spec spec sync refuses or has nothing to sync, so it is never offered) }.
// A slice held back because the branch's pull requests weren't read (why "unread") gets the way out: run herdr-ws-spec
// spec sync <spec>. The command is said once: an unread spec's line adds it only when no held slice has already.
export function mergedToast({ name, number, moved = [], held = [], closes = false, done = "Done", spec = "", unread = false, noSync = false, badSpec = false }) {
  const title = `${name}: pull request merged`;
  const did = moved.length ? `: ${list(moved, 8)} moved to ${done}` : "";
  const why = held.length ? ` ${held.map((h) => `${h.slice} held back: ${clean(h.held, 120)}.`).join(" ")}` : "";
  const sync = spec && SPEC_ID.test(spec) ? `herdr-ws-spec spec sync ${spec}` : "herdr-ws-spec spec sync <spec id>";
  // Rows held because the branch's pull requests weren't read: spec sync catches them up, unless it can't run here (Specs
  // off, no spec: line, or a spec: line naming no spec this workspace has); then the board is the way out.
  const unreadRows = held.filter((h) => h.why === "unread").length;
  const canSync = !noSync && !badSpec;
  const said = canSync && unreadRows > 0;
  const way = said ? ` To catch them up, run ${sync}.`
    : unreadRows ? ` Move ${unreadRows === 1 ? "it" : "them"} on the board once ${unreadRows === 1 ? "it's" : "they're"} done.` : "";
  if (closes) return { title, body: `Pull request #${number} merged${did}, and every slice is done, so its card moved to ${done}.${why}${way}` };
  const stays = badSpec
    ? `Its card stays: its spec: line names ${clean(spec, 80) || "no spec"}, which isn't a spec this workspace has, so it can't tell whether every slice is done.`
    : unread && canSync
    ? `Its card stays: the spec's slices couldn't be read, so it can't tell whether every one is done.${said ? "" : ` Run ${sync}.`}`
    : "Its card stays: some slices aren't done yet.";
  return { title, body: `Pull request #${number} merged${did}.${why}${way} ${stays}` };
}
