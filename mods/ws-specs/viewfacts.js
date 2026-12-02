// The Specs view's rules (its Decisions tab): the list's groups and rows, the words of a
// decision's head, strips and lines, the off screen's, the beside pane's and the status line's,
// and the props of the Open a pull request dialog for a decision's own branch. What the view
// shows comes from herdr-ws-spec's JSON (CONTRACT: a Decision, show's reviews, told and
// notReviewed, status's repos); these functions only decide words and order.
// No imports, so `node` can test it.

// The list's groups, in the order they're drawn: what needs you first.
export const GROUPS = [
  { key: "unreadable", title: "Can't be read" },
  { key: "paths", title: "Paths proposed" },
  { key: "agent", title: "Accepted by an agent, not seen by you" },
  { key: "waiting", title: "Waiting for you" },
  { key: "branch", title: "Not merged yet" },
  { key: "inForce", title: "In force" },
  { key: "nothing", title: "Covers nothing" },
  { key: "deferred", title: "Deferred" },
  { key: "declined", title: "Declined" },
  { key: "replaced", title: "Replaced" },
];
// A group longer than LONG shows its first FIRST rows and "N more" until opened.
export const LONG = 8;
export const FIRST = 5;

// A program's short name, as the Agents list says it ("claude-code" is claude).
const APPS = { "claude-code": "claude", claude: "claude", codex: "codex", agy: "agy", antigravity: "agy", pi: "pi", gemini: "gemini" };
// Who, from a recorded "claude t2a" / "you" / null: { name, terminal, you }.
export function who(by) {
  const s = String(by ?? "").trim();
  if (!s) return null;
  if (s === "you") return { name: "you", terminal: null, you: true };
  const [app, terminal] = s.split(/\s+/);
  return { name: APPS[app.toLowerCase()] ?? app, terminal: terminal || null, you: false };
}
export const whoName = (by) => who(by)?.name ?? null;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0");
// A date as people read it: "today 12:10" (a time is known), "today", "20 Nov", "20 Nov 2025"
// (another year). A plain YYYY-MM-DD is that day where you are, not UTC's.
export function when(at, now = Date.now()) {
  if (!at) return "";
  const s = String(at);
  const dayOnly = /^\d{4}-\d{2}-\d{2}$/.test(s);
  const d = dayOnly ? new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))) : new Date(s);
  if (isNaN(d)) return s;
  const n = new Date(now);
  const same = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  if (same) return dayOnly ? "today" : `today ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === n.getFullYear() ? "" : ` ${d.getFullYear()}`}`;
}
// "11:52": a time of day only (the told line).
export function clock(at) {
  const d = new Date(at);
  return isNaN(d) ? "" : `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
// "14 min ago", "3 h ago", else when().
export function ago(at, now = Date.now()) {
  const t = new Date(at).getTime();
  if (!isFinite(t)) return "";
  const m = Math.floor((now - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 24 * 60) return `${Math.floor(m / 60)} h ago`;
  return when(at, now);
}

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
// The prose after a status's first word, without its brackets: "(until the first paid customer)"
// is "Until the first paid customer".
export function statusProse(statusText) {
  const s = String(statusText ?? "").trim().replace(/^[a-z]+\b[\s.:,;-]*/i, "").replace(/^\((.*)\)\.?$/s, "$1").trim();
  return cap(s);
}

// A decision on its own branch, made by Record (decision/…) or a starting step (decisions/…).
export const ownBranch = (branch) => /^decisions?\//.test(String(branch ?? ""));

// Reviews latest first (by their time; one without keeps its place after those with one).
export const byLatest = (reviews) => [...(reviews ?? [])].map((r, i) => [r, i])
  .sort(([a, i], [b, j]) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0) || i - j).map(([r]) => r);

// The latest review per pull request (else per branch), as reviews.jsonl counts them.
// Returns { latest: [...], earlier: Set(review) }, latest first.
export function latestReviews(reviews) {
  const seen = new Set(), latest = [], earlier = new Set();
  for (const r of byLatest(reviews)) {
    const k = r.pr != null ? `pr:${r.pr}` : `branch:${r.branch ?? ""}`;
    if (seen.has(k)) { earlier.add(r); continue; }
    seen.add(k);
    latest.push(r);
  }
  return { latest, earlier };
}
// The Goes against that still counts (the latest answer for its pull request), or null.
export const against = (reviews) => latestReviews(reviews).latest.find((r) => r.verdict === "against") ?? null;
// "1 goes against · 2 follow".
export function reviewCount(reviews) {
  const { latest } = latestReviews(reviews);
  const a = latest.filter((r) => r.verdict === "against").length, f = latest.filter((r) => r.verdict === "follows").length;
  return [a ? `${a} goes against` : "", f ? `${f} follow${f === 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ");
}

// The answers given to the waiting agent that belong to the decision as it is now: those since it was
// last proposed (Ask for changes, Reopen), oldest first. told: show's told (any order).
export function toldNow(d, told) {
  const since = Date.parse(d?.proposed_at ?? "") || 0;
  return [...(told ?? [])].filter((x) => (Date.parse(x.at) || 0) >= since && (x.what === "changes" || x.what === "reopen" || x.what === "against"))
    .sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
}
// Where one answer stands: "told", "noted" (on a card), "nobody" or "pending".
export const toldState = (x) => (x?.told_at ? "told" : x?.noted_at ? "noted" : x?.nobody ? "nobody" : "pending");

// The decision's row in the list: { line, meta, tone } (tone: the dot's color name, "ok" in force,
// "work" waits, "err" a Goes against, "idle" the rest). ctx: { now, alert (ids with a Goes against),
// told (id -> toldNow list), pr (id -> { number, state }), allUncovered (no decision covers anything
// yet: then no "Covers nothing yet" note) }.
export function rowOf(d, ctx = {}) {
  const now = ctx.now ?? Date.now();
  const by = who(d.accepted_by), from = who(d.proposed_by);
  const line = d.id;
  const told = ctx.told?.[d.id] ?? [];
  const lastTold = told[told.length - 1] ?? null;
  switch (d.group) {
    case "unreadable": return { line: d.repo ?? d.home ?? "", meta: d.why ?? "Can't be read", tone: "work" };
    case "paths": {
      const n = (d.proposedCovers ?? []).length;
      return { line, meta: `${d.status === "proposed" ? "Proposed · " : ""}${n} path${n === 1 ? "" : "s"} proposed`, tone: "work" };
    }
    case "agent": return { line, meta: `${by?.name ?? "an agent"} · ${when(d.accepted_at, now)}`, tone: "work" };
    case "waiting": {
      if (lastTold && lastTold.what === "changes") {
        const s = toldState(lastTold), to = lastTold.to ?? from?.name ?? "the agent";
        return { line, meta: s === "told" ? `Changes asked · ${to} told ${clock(lastTold.told_at)}` : s === "noted" ? `Changes asked · note on ${lastTold.card}` : s === "nobody" ? "Changes asked · nobody told" : `Changes asked · waiting for ${to}`, tone: "work" };
      }
      const on = d.checkout === "worktree" && d.branch ? ` on ${d.branch}` : "";
      return { line, meta: from && !from.you ? `Proposed by ${from.name}${on}` : from?.you ? `Proposed by you${on}` : `Proposed before Herdr${on}`, tone: "work" };
    }
    case "branch": {
      const pr = ctx.pr?.[d.id] ?? null;
      if (ownBranch(d.branch)) {
        const tail = pr?.state === "OPEN" ? ` · PR #${pr.number} open` : pr?.state === "MERGED" ? ` · PR #${pr.number} merged` : pr?.state === "CLOSED" ? ` · PR #${pr.number} closed, not merged` : " · no pull request yet";
        return { line, meta: `${d.status === "accepted" ? "Accepted" : cap(d.status)} on ${d.branch}${tail}`, tone: "ok" };
      }
      return { line, meta: `${d.status === "accepted" ? "Accepted" : cap(d.status)} on ${d.branch}, not merged`, tone: "ok" };
    }
    case "inForce": {
      const a = ctx.against?.[d.id] ?? null;
      if (a || (ctx.alert ?? []).includes(d.id)) return { line, meta: a?.pr != null ? `PR #${a.pr} goes against it` : "A review goes against it", tone: "err" };
      if (!(d.covers ?? []).length && !ctx.allUncovered) return { line, meta: "Covers nothing yet", tone: "ok" };
      return { line, meta: acceptedWords(d, now), tone: "ok" };
    }
    case "nothing": return { line, meta: "No code found for it", tone: "idle" };
    case "deferred": return { line, meta: statusProse(d.statusText) || "Deferred", tone: "idle" };
    case "declined": return { line, meta: d.checkout === "worktree" && d.branch ? `Declined on ${d.branch}, not merged` : `Declined${d.accepted_at ? ` · ${when(d.accepted_at, now)}` : ""}`, tone: "idle" };
    case "replaced": return { line, meta: d.replaced_by ? `Replaced by ${d.replaced_by}${d.replacedByMissing ? " · its file is missing" : ""}` : "Replaced", tone: "idle" };
    default: return { line, meta: cap(d.status ?? ""), tone: "idle" };
  }
}

// "Accepted by you · 20 Nov", "Accepted before Herdr", "Accepted outside Herdr".
export function acceptedWords(d, now = Date.now()) {
  if (d.origin === "before") return "Accepted before Herdr";
  if (d.origin === "outside") return "Accepted outside Herdr";
  const by = who(d.accepted_by);
  return `Accepted by ${by?.name ?? "you"}${d.accepted_at ? ` · ${when(d.accepted_at, now)}` : ""}`;
}

// The list as drawn: [{ key, title, total, rows: [decision], more }]. q: the filter (title, id,
// meta). open: the groups opened past FIRST. sel: the selected id (always shown).
export function groupsOf(decisions, { q = "", open = new Set(), sel = null, ctx = {} } = {}) {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (d) => {
    if (!words.length) return true;
    const r = rowOf(d, ctx);
    const text = `${d.title ?? ""} ${d.id ?? ""} ${r.meta} ${r.line}`.toLowerCase();
    return words.every((w) => text.includes(w));
  };
  const out = [];
  for (const g of GROUPS) {
    const all = decisions.filter((d) => d.group === g.key && hit(d));
    if (!all.length) continue;
    const cut = !words.length && !open.has(g.key) && all.length > LONG;
    let rows = cut ? all.slice(0, FIRST) : all;
    const s = sel ? all.find((d) => keyOf(d) === sel) : null;
    if (cut && s && !rows.includes(s)) rows = [...rows, s];
    out.push({ key: g.key, title: g.title, total: all.length, rows, more: cut ? all.length - rows.length : 0 });
  }
  return out;
}

// A row's key: its id, or its file for one that can't be read (no id, or two files with one id).
export const keyOf = (d) => (d.group === "unreadable" ? `file:${d.file}` : d.id);

// The list from list's JSON: its decisions, plus its unreadable files as rows of their own.
export function decisionsOf(list) {
  const ds = Array.isArray(list?.decisions) ? list.decisions : [];
  const files = new Set(ds.filter((d) => d.group === "unreadable").map((d) => d.file));
  const bad = (Array.isArray(list?.unreadable) ? list.unreadable : []).filter((u) => !files.has(u.file))
    .map((u) => ({ id: null, title: baseName(u.file), group: "unreadable", file: u.file, repo: u.repo ?? null, home: u.home ?? null, why: u.why ?? null }));
  // A decision listed as unreadable takes the reason the unreadable list gives for its file, and its
  // file's name as its title (what it says inside can't be trusted).
  const why = new Map((Array.isArray(list?.unreadable) ? list.unreadable : []).map((u) => [u.file, u.why]));
  return [...bad, ...ds.map((d) => (d.group === "unreadable" ? { ...d, title: baseName(d.file), why: d.why ?? why.get(d.file) ?? null } : d))];
}
const baseName = (p) => String(p ?? "").split(/[\\/]/).pop();

// Which row is selected first: the one before, if it's still there; else the first row of the
// first group, unless the found screen (state 19) or the first-open screen (6) shows instead.
export function firstPick(decisions, before, screen) {
  if (before && decisions.some((d) => keyOf(d) === before)) return before;
  if (screen) return null;
  for (const g of GROUPS) {
    const d = decisions.find((x) => x.group === g.key);
    if (d) return keyOf(d);
  }
  return null;
}

// The starting step the detail shows with nothing selected: "first" (no decision files anywhere,
// state 6), "found" (decisions found, most of what's in force, waiting or deferred covers nothing
// and no paths are proposed: state 19), else null.
export function startScreen(decisions) {
  const real = decisions.filter((d) => d.group !== "unreadable");
  if (!decisions.length) return "first";
  if (!real.length) return null;
  if (real.some((d) => d.group === "paths" || (d.proposedCovers ?? []).length)) return null;
  const live = real.filter((d) => ["inForce", "waiting", "deferred", "agent", "branch"].includes(d.group));
  const bare = live.filter((d) => !(d.covers ?? []).length);
  return live.length && bare.length * 2 > live.length ? "found" : null;
}

// What a status's counts say, by status, in words: "20 in force, 3 waiting for you, 1 deferred, 1 replaced".
export function countWords(c) {
  const parts = [];
  if (c?.inForce) parts.push(`${c.inForce} in force`);
  if (c?.waiting) parts.push(`${c.waiting} waiting for you`);
  if (c?.deferred) parts.push(`${c.deferred} deferred`);
  if (c?.replaced) parts.push(`${c.replaced} replaced`);
  if (c?.unreadable) parts.push(`${c.unreadable} can't be read`);
  return parts.length <= 1 ? parts[0] ?? "" : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}
export const total = (c) => (c?.inForce ?? 0) + (c?.waiting ?? 0) + (c?.deferred ?? 0) + (c?.replaced ?? 0);

// "api, web and worker".
export function listWords(names) {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

// The line under a starting step's button: where its agent writes. step: "find" | "covers".
// It says what launch.js does, case by case. Find: in the workspace's own folder where keep is "out" or
// there are no repos, else on one branch per repo (decisions/found). Work out what each covers writes
// paths beside the decisions it covers: a decisions/covers branch only in a repo that holds decisions
// (status' found), the workspace's own folder (no branch) for the decisions kept there; where keep is
// "out", every path goes in the workspace's own folder.
export function startLine(step, status, decisions = []) {
  const usable = (status?.repos ?? []).filter((r) => r.ok !== false);
  const repos = usable.map((r) => r.name);
  const name = status?.name ?? "this workspace";
  const keepOut = status?.keep === "out";
  let where;
  if (step === "find") {
    where = keepOut || !repos.length
      ? `It writes them in ${name}'s own folder, with no branch.`
      : `It writes them on one branch per repo, decisions/found, in ${listWords(repos)}.`;
  } else {
    const holding = usable.filter((r) => Number(r.found) > 0).map((r) => r.name);
    const inFolder = decisions.some((d) => d.checkout === "workspace" && d.group !== "unreadable");
    if (keepOut || !holding.length) where = `It keeps the paths in ${name}'s own folder (its .herdr.json), with no branch.`;
    else if (!inFolder) where = `It keeps the paths beside the decisions, on a branch decisions/covers in ${listWords(holding)}.`;
    else where = `It keeps the paths beside the decisions: on a branch decisions/covers in ${listWords(holding)}, and in ${name}'s own folder, with no branch, for the decisions kept there.`;
  }
  if (step === "find") {
    const of = repos.length ? `the code of ${listWords(repos)}` : `the code in ${name}`;
    return `An agent reads AGENTS.md, the rules and ${of}, and proposes each decision it finds with the files it covers. ${where} They wait for you; nothing is in force until you accept it.`;
  }
  const of = repos.length ? ` and the code of ${listWords(repos)}` : "";
  return `An agent reads each decision, the parts of the code it names${of}, and proposes paths for it. ${where} You accept them one by one or all at once. The decision files don't change.`;
}

// Where decisions are read from: a row per repo, then Out of the repos. Each { name, folder, what, bad }.
export function whereRows(status, list = []) {
  const rows = [];
  for (const r of status?.repos ?? []) {
    if (r.ok === false) { rows.push({ name: r.name, folder: r.folder ?? "docs/adr", what: r.why ? `Can't read the repo: ${r.why}` : "Can't read the repo", bad: true }); continue; }
    const parts = [];
    if (r.found) parts.push(`${r.found} found`);
    if (r.unreadable) parts.push(`${r.unreadable} can't be read`);
    if (r.onBranches) parts.push(`${r.onBranches} on ${r.onBranches === 1 ? "a branch" : "branches"}`);
    rows.push({ name: r.name, folder: r.folder ?? "docs/adr", what: parts.join(" · ") || (r.folderExists === false || r.folderExists === undefined ? "no folder yet" : "none found"), bad: false, badPart: r.unreadable ? `${r.unreadable} can't be read` : null });
  }
  const ws = list.filter((d) => d.checkout === "workspace" && d.group !== "unreadable").length;
  const wsBad = list.filter((d) => d.group === "unreadable" && d.home === status?.workspace && !d.repo).length;
  const folder = status?.dir ? shortDir(status.dir, status) : `in ${status?.name ?? "the workspace"}`;
  const what = status?.dirExists === false
    ? (status?.dirSet ? `${folder} isn't there` : "none yet")
    : [ws ? `${ws} found` : "none yet", wsBad ? `${wsBad} can't be read` : "", ws ? "not in git, applies at once" : ""].filter(Boolean).join(" · ");
  rows.push({ name: "Out of the repos", folder, what, bad: status?.dirExists === false && Boolean(status?.dirSet), badPart: wsBad ? `${wsBad} can't be read` : null });
  return rows;
}
// The workspace's folder as the row names it: relative to the root when under it, "in Acme" for the
// default (~/.herdr/workspaces/<id>/decisions), else the path with ~.
export function shortDir(dir, status) {
  const d = String(dir ?? "");
  if (/\/\.herdr\/workspaces\/[^/]+\/decisions\/?$/.test(d)) return `in ${status?.name ?? "the workspace"}`;
  const root = String(status?.root ?? "").replace(/\/+$/, "");
  if (root && d.startsWith(`${root}/`)) return d.slice(root.length + 1);
  return d.replace(/^\/(Users|home)\/[^/]+/, "~");
}

// The status line under the view: "Acme · 3 repos · 5 decisions in force · You accept decisions".
export function statusLine(status, list = []) {
  if (!status) return "";
  const name = status.name ?? status.workspace ?? "";
  const repos = status.repos ?? [];
  const bad = repos.filter((r) => r.ok === false).length;
  const r = `${repos.length} repo${repos.length === 1 ? "" : "s"}${bad ? `, ${bad} can't be read` : ""}`;
  if (!status.on) return `${name} · ${r}`;
  const n = status.counts?.inForce ?? 0;
  const real = list.filter((d) => d.group !== "unreadable");
  const parts = [name, r];
  if (!real.length) parts.push("no decisions yet");
  else {
    const paths = list.filter((d) => d.group === "paths").length;
    const noneCover = n > 0 && !real.some((d) => (d.covers ?? []).length);
    parts.push(`${n} decision${n === 1 ? "" : "s"} in force${noneCover && !paths ? ", none covers files yet" : ""}`);
    if (paths) parts.push(`paths waiting for ${paths}`);
  }
  if (status.configError) parts.push("the decisions block has a mistake");
  parts.push(status.accept === "agent" ? "Agents may accept new decisions" : "You accept decisions");
  return parts.join(" · ");
}

// The off screen (states 18, 28): the line on decision files already there, or null.
// defaultCounts: [{ repo, folder, files }].
export function alreadyLine(defaultCounts) {
  const has = (defaultCounts ?? []).filter((c) => c.files > 0);
  if (!has.length) return null;
  const n = has.reduce((a, c) => a + c.files, 0);
  const where = has.length === 1 ? `${has[0].repo}'s ${has[0].folder}` : listWords(has.map((c) => `${c.repo}'s ${c.folder}`));
  return { n, text: `${n} decision file${n === 1 ? " is" : "s are"} already in ${where}. They are read as they are; nothing in the repos changes.`, where };
}
// The muted line under the Keep new decisions chips, for the lit one.
export function keepLine(keep, name) {
  return keep === "out"
    ? `In ${name}'s own folder, outside git: in force for every agent once you accept it, no branch, no commit.`
    : "Each on a branch of its own, reaching main through a pull request; Accept commits there.";
}
// Turn on's arguments: on [--keep out] [--review].
export function onArgs({ keep = "in", review = true, reviewedBy = null } = {}) {
  return ["on", ...(keep === "out" ? ["--keep", "out"] : []), ...(review && !reviewedBy ? ["--review"] : [])];
}

// The detail's sub line under the title.
export function subLine(d, ctx = {}) {
  const now = ctx.now ?? Date.now();
  const from = who(d.proposed_by), by = who(d.accepted_by);
  const parts = [d.id];
  switch (d.group) {
    case "waiting": {
      const card = d.card ? ` while working on ${d.card}` : "";
      parts.push(from && !from.you ? `Proposed by ${from.name}${card}${d.proposed_at ? ` · ${ago(d.proposed_at, now)}` : ""}` : from?.you ? `Proposed by you${d.proposed_at ? ` · ${when(d.proposed_at, now)}` : ""}` : "Proposed before Herdr");
      if (d.checkout === "worktree" && d.branch) parts.push(`on ${d.branch}`);
      break;
    }
    case "agent":
      parts.push(`Accepted by ${by?.name ?? "an agent"}${d.card ? ` while on ${d.card}` : ""} · ${when(d.accepted_at, now)} · you haven't looked at it`);
      break;
    case "branch":
      parts.push(`${d.status === "accepted" ? `Accepted by ${by?.name ?? "you"}${d.accepted_at ? ` ${when(d.accepted_at, now)}` : ""}` : cap(d.status ?? "")}${from ? ` · proposed by ${from.name}` : ""}`);
      break;
    case "inForce": case "nothing": case "paths": {
      if (d.status === "proposed") { parts.push(from ? `Proposed by ${from.name}` : "Proposed before Herdr"); break; }
      const since = d.accepted_at ? `In force since ${when(d.accepted_at, now)}` : "In force";
      const w = d.origin === "before" ? "accepted before Herdr" : d.origin === "outside" ? "accepted outside Herdr" : `accepted by ${by?.name ?? "you"}`;
      parts.push(`${since} · ${w}`);
      break;
    }
    case "deferred": parts.push(statusProse(d.statusText) ? `Deferred: ${statusProse(d.statusText).replace(/^./, (c) => c.toLowerCase())}` : "Deferred"); break;
    case "declined": parts.push(`Declined${d.checkout === "worktree" && d.branch ? ` on ${d.branch}, not merged` : ""}`); break;
    case "replaced": parts.push(d.replaced_by ? `Replaced by ${d.replaced_by}${d.replacedByMissing ? " (its file is missing)" : ""}` : "Replaced"); break;
    default: break;
  }
  return parts.join(" · ");
}

// The covers section's title: "Covers, in api", "Would cover, in api", "Covers" (a workspace decision
// names its repo in each path).
export function coversTitle(d) {
  const verb = d.status === "proposed" ? "Would cover" : "Covers";
  return d.repo ? `${verb}, in ${d.repo}` : verb;
}

// The decision's text in parts: [{ title: null | "Why" | …, paras: [{ kind: "p" | "li", text }] }].
// The first part (before any heading) is the decision itself; a "## Why" part's first paragraph is
// drawn after it as "Why: …".
export function textParts(text) {
  const parts = [{ title: null, paras: [] }];
  let cur = parts[0], buf = [];
  const flush = () => { if (buf.length) cur.paras.push({ kind: "p", text: buf.join(" ") }); buf = []; };
  for (const raw of String(text ?? "").replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    const h = /^#{1,6}\s+(.*)$/.exec(line);
    if (h) { flush(); cur = { title: h[1].replace(/[*_`]/g, "").trim(), paras: [] }; parts.push(cur); continue; }
    if (!line) { flush(); continue; }
    const li = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (li) { flush(); cur.paras.push({ kind: "li", text: li[1] }); continue; }
    buf.push(line);
  }
  flush();
  // A file without front matter opens with its facts as bullets ("- **Status:** accepted …",
  // "- Affects layers: L1"): the head already says them, so they're not the decision's text.
  const lead = parts[0];
  while (lead.paras[0]?.kind === "li" && /^(\*\*[^*]{1,40}:\*\*|[A-Z][A-Za-z ]{0,30}:\s)/.test(lead.paras[0].text)) lead.paras.shift();
  return parts.filter((p) => p.paras.length);
}
// Inline Markdown made plain: **x**, `x`, [x](y) -> x.
export const plain = (s) => String(s ?? "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1$2").replace(/`([^`]+)`/g, "$1").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");

// The message an agent gets when Send back is pressed is the CLI's (send-back); the strip's words:
export function againstStrip(a, d) {
  const by = who(a.by)?.name ?? a.by ?? "a reviewer";
  const on = a.card ? `, reviewing ${a.card}` : a.branch ? `, reviewing ${a.branch}` : "";
  return {
    title: a.pr != null ? `PR #${a.pr} goes against this decision` : `${a.branch ?? "A change"} goes against this decision`,
    body: `${by}${on}: "${a.said ?? ""}"`,
    tail: "Settle it before the change merges.",
  };
}

// The pull request dialog's props for a decision accepted on its own branch (state 27).
// d: the Decision; text: show's text; now: for "on 2 Dec".
export function prProps(d, text, workspace, now = Date.now()) {
  const first = textParts(text).find((p) => p.title === null)?.paras.find((p) => p.kind === "p")?.text ?? "";
  const from = who(d.proposed_by), by = who(d.accepted_by);
  const covers = (d.covers ?? []).length ? `Covers${d.repo ? ` in ${d.repo}` : ""}: ${d.covers.join(", ")}` : "";
  const people = [from ? `Proposed by ${from.name}` : "", by ? `accepted by ${by.name}${d.accepted_at ? (/^today/.test(when(d.accepted_at, now)) ? " today" : ` on ${when(d.accepted_at, now)}`) : ""}` : ""].filter(Boolean).join(", ");
  const body = ["Records a decision accepted in Herdr.", plain(first), [covers, people ? `${people}.` : ""].filter(Boolean).join("\n")].filter(Boolean).join("\n\n");
  return {
    dialog: "pr", root: d.worktree, on: null, branch: d.branch, base: d.base ?? "main", baseRef: d.baseRef ?? `origin/${d.base ?? "main"}`,
    ahead: d.ahead ?? 0, dirty: d.dirty ?? 0, workspace, repo: d.repo, title: `Decision ${d.id}: ${d.title}`, body,
  };
}

// The pull request of a decision's own branch from `gh pr list --head <branch> --state all --json
// number,state,url`: the open one, else the newest (merged or closed), else null.
export function branchPr(json) {
  let list;
  try { list = JSON.parse(String(json ?? "")); } catch { return null; }
  if (!Array.isArray(list) || !list.length) return null;
  const open = list.find((p) => p.state === "OPEN");
  const p = open ?? [...list].sort((a, b) => (b.number ?? 0) - (a.number ?? 0))[0];
  return p && Number.isInteger(p.number) ? { number: p.number, state: p.state, url: p.url ?? null } : null;
}
// A number from a pull request's link (workspaces.pr.opened's url).
export const prNumber = (url) => { const m = /\/pull\/(\d+)/.exec(String(url ?? "")); return m ? Number(m[1]) : null; };

// The beside pane (state 5) from check's JSON: { changing: [decision], card: { id, title, rows } | null }.
// A decision on both lists shows once, under what the agent is changing.
export function besideRows(check) {
  const changing = Array.isArray(check?.decisions) ? check.decisions : [];
  const ids = new Set(changing.map((d) => d.id));
  const c = check?.card ?? null;
  const card = c ? { id: c.id, title: c.title ?? "", rows: (c.decisions ?? []).filter((d) => !ids.has(d.id)) } : null;
  return { changing, card };
}
// A beside row's second line: what it covers that's changing, else its state in words.
export function besideMeta(d) {
  if (d.group === "agent") return `accepted by ${whoName(d.accepted_by) ?? "an agent"}, not seen by you`;
  if (d.status === "proposed") return "proposed, not in force";
  if (d.status === "deferred") return "deferred";
  const m = d.covers?.[0] ?? d.matched?.[0];
  return m ?? "in force";
}

// A press too soon after the one before (the second half of a double-click), or after the button
// slid under the pointer: 500 ms, as everywhere in the package. A clock set back never freezes it.
export const tooSoon = (at, now = Date.now(), ms = 500) => { const d = now - (at ?? 0); return d >= 0 && d < ms; };

// The CLI's arguments for a press on a decision (the file it shows, so the right checkout changes).
export function actionArgs(what, d) {
  const at = d?.file ? ["--at", d.file] : [];
  switch (what) {
    case "accept": return ["accept", d.id, "--me", ...at];
    case "decline": return ["decline", d.id, "--me", ...at];
    case "reopen": return ["reopen", d.id, "--me", ...at];
    case "keep": return ["seen", d.id, ...at];
    case "accept-paths": return ["covers", "--accept", d.id, "--me", ...at];
    case "accept-all": return ["covers", "--accept-all", "--me"];
    case "send-back": return ["send-back", d.id, ...(d.pr != null ? ["--pr", String(d.pr)] : []), ...at];
    default: return null;
  }
}

// What an answer from the CLI means for the screen: null (fine) or the words of what went wrong.
// r: exec's { code, stdout, stderr }.
export function cliError(r) {
  if (!r) return "herdr-ws-spec didn't answer.";
  let j = null;
  try { j = JSON.parse(String(r.stdout ?? "")); } catch {}
  if (r.code === 0 && j && j.ok !== false && !j.error) return null;
  const msg = j?.error && typeof j.error === "string" && j.error !== "jsonc" ? j.error : j?.why ?? j?.message ?? "";
  return String(msg || String(r.stderr ?? "").trim().split("\n").pop() || String(r.stdout ?? "").trim().split("\n").pop() || `herdr-ws-spec stopped (exit ${r.code})`);
}

// A decision file's path as people read it: "web/docs/adr/0005-session-cookies.md" (its repo and the
// repo's decisions folder), else the path with ~ for home.
export function filePlace(file, repos = [], home = "") {
  const f = String(file ?? "");
  const name = baseName(f);
  for (const r of repos) {
    const folder = String(r.folder ?? "docs/adr").replace(/^\/+|\/+$/g, "");
    if (f.endsWith(`/${folder}/${name}`) && (r.path && (f.startsWith(`${r.path}/`) || f.includes(`/${baseName(r.path)}/${folder}/`)))) return `${r.name}/${folder}/${name}`;
  }
  return home && f.startsWith(`${home}/`) ? `~${f.slice(home.length)}` : f;
}

// Is the switcher there to do what a button asks (open a file in Files, show the board or Specs)?
// Its sidebar copy writes shared "workspaces.switcher.alive" { at } every 5 s; missing or older than
// 15 s, it isn't running (a sidebar hidden since Herdr started), and an ask would wait unseen.
// (ws-tabs' views.js has the same test and words.)
export const ALIVE_MS = 15000;
export const switcherAway = (alive, now = Date.now()) => !alive || !(now - Number(alive.at) <= ALIVE_MS);
export const AWAY = "Show the sidebar to do this";

// What the selected decision's strip and head buttons depend on: when it changes after a click (an
// answer arriving late), the buttons that slid under the pointer wait half a second.
export function detailSig(d, show, pr) {
  if (!d) return "";
  const a = against(show?.reviews);
  const told = toldNow(d, show?.told);
  const last = told[told.length - 1] ?? null;
  return JSON.stringify([d.id ?? d.file, d.group, d.status, a ? `${a.pr}|${a.at}` : null, last ? `${last.what}|${toldState(last)}` : null, pr?.state ?? null, Boolean(show)]);
}

// The pull request of a decision's own branch, in words for the strip: { title, body, button }.
// pr: { number, state } or null; noTree: its worktree is gone.
export function branchStrip(d, pr, noTree) {
  const n = pr?.number;
  if (pr?.state === "MERGED") return { title: `PR #${n} merged`, body: "Pull main to give it to every agent.", button: false };
  if (pr?.state === "OPEN") return { title: `Accepted on its branch, PR #${n} open`, body: "Agents get it once the pull request merges.", button: false };
  const head = pr?.state === "CLOSED" ? `PR #${n} closed, not merged` : "Accepted on its branch, not merged";
  if (noTree) return { title: head, body: "Its worktree is gone, so a pull request can't be opened from here; Worktrees can make it again. Agents on main and on other branches don't get it until a pull request brings it in.", button: false };
  return { title: head, body: `Agents on main and on other branches don't get it until a pull request brings it in. ${d.branch} has ${d.ahead ?? 0} commit${d.ahead === 1 ? "" : "s"}.`, button: true };
}
export const prWords = (pr) => (pr?.state === "OPEN" ? `PR #${pr.number} open` : pr?.state === "MERGED" ? `PR #${pr.number} merged` : pr?.state === "CLOSED" ? `PR #${pr.number} closed, not merged` : "None yet");

// Send back's failure in words. error: the CLI's answer; a: the Goes against review.
export function sendBackError(error, a) {
  const e = String(error ?? "");
  const what = a?.pr != null ? `PR #${a.pr}'s change` : a?.branch ? `${a.branch}'s change` : "the change";
  if (/nobody|no agent|no card/i.test(e)) return `Nobody to send it back to: no card names ${what} and no agent is in its worktree.`;
  return `Couldn't send it back: ${e}`;
}

// Leave it uncovered asks first: the armed button's words.
export const dropWords = (n) => `Drop ${n} path${n === 1 ? "" : "s"}`;
