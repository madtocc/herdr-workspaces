// The Specs view's rules (its Decisions tab): the list's groups and rows, the words of a
// decision's head, strips and lines, the off screen's, the beside pane's and the status line's,
// and the props of the Open a pull request dialog for a decision's own branch. What the view
// shows comes from herdr-ws-spec's JSON (CONTRACT: a Decision, show's reviews, told and
// notReviewed, status's repos); these functions only decide words and order.
// It imports only checkfacts.js, which imports nothing, so `node` can test it.

import { settleStrip, settleMeta, broughtWords, settleSig } from "./checkfacts.js";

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

// An answer that came from a phone says which one, and when ("today at 9:43"): what Settings' page Phone says of the same.
function phoneAt(at, now) {
  const d = new Date(at), n = new Date(now), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(n) - day(d)) / 86400000), time = `at ${d.getHours()}:${pad(d.getMinutes())}`;
  return days <= 0 ? `today ${time}` : days === 1 ? `yesterday ${time}` : `on ${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === n.getFullYear() ? "" : ` ${d.getFullYear()}`} ${time}`;
}
// "Accepted by you from Alex's iPhone, today at 9:43", or null when it was answered on this Mac.
const acceptedFromPhone = (x, now) => (x?.accepted_from?.name ? `Accepted by you from ${x.accepted_from.name}, ${phoneAt(x.accepted_from.at, now)}` : null);
// The last request or answers that came from a phone since it was proposed (show's from):
// "You asked for changes from Alex's Galaxy, yesterday at 18:20", "3 questions answered by you from …", or null.
function answeredFromPhone(from, now) {
  const x = Array.isArray(from) ? from[from.length - 1] : null;
  if (!x?.name) return null;
  const what = x.do === "answers" ? `${x.count ?? 1} question${(x.count ?? 1) === 1 ? "" : "s"} answered by you` : "You asked for changes";
  return `${what} from ${x.name}, ${phoneAt(x.at, now)}`;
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
  const asks = d.group === "unreadable" ? null : settleMeta(d.settle);
  if (asks) return { line, meta: asks, tone: d.settle.waits ? "work" : "ok" };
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

// The list's groups: [{ key, title, total, rows: [decision] }], rows every decision that matches q (title, id, meta), in
// order. How many of them are drawn is speclistfacts.js's (specsDraw), never this.
// A decision its withdrawn spec left for the person to keep or take out is listed with what waits for them; what it is
// (d.group) stays as it was.
export const listGroup = (d) => (d.settle?.waits && !["unreadable", "agent"].includes(d.group) ? "waiting" : d.group);
export function groupsOf(decisions, { q = "", ctx = {} } = {}) {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (d) => {
    if (!words.length) return true;
    const r = rowOf(d, ctx);
    const text = `${d.title ?? ""} ${d.id ?? ""} ${r.meta} ${r.line}`.toLowerCase();
    return words.every((w) => text.includes(w));
  };
  const out = [];
  for (const g of GROUPS) {
    const all = decisions.filter((d) => listGroup(d) === g.key && hit(d));
    if (!all.length) continue;
    out.push({ key: g.key, title: g.title, total: all.length, rows: all });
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
    const d = decisions.find((x) => listGroup(x) === g.key);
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
  // status' own count when it has one (the beside pane reads no list).
  const ws = Number.isFinite(status?.dirFound) ? status.dirFound : list.filter((d) => d.checkout === "workspace" && d.group !== "unreadable").length;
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
  if (/\/\.herdr\/workspaces\/[^/]+\/(decisions|specs|docs)\/?$/.test(d)) return `in ${status?.name ?? "the workspace"}`;
  const root = String(status?.root ?? "").replace(/\/+$/, "");
  if (root && d.startsWith(`${root}/`)) return d.slice(root.length + 1);
  return d.replace(/^\/(Users|home)\/[^/]+/, "~");
}

// The status line under the view: "Acme · 3 repos · 5 decisions in force · You accept decisions".
export function statusLine(status, list = [], specs = 0) {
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
    // Every decision with paths waiting, in whichever group it shows (as Accept all counts them).
    const paths = real.filter((d) => (d.proposedCovers ?? []).length).length;
    const noneCover = n > 0 && !real.some((d) => (d.covers ?? []).length);
    parts.push(`${n} decision${n === 1 ? "" : "s"} in force${noneCover && !paths ? ", none covers files yet" : ""}`);
    if (paths) parts.push(`paths waiting for ${paths}`);
    const settle = real.filter((d) => d.settle?.waits).length;
    if (settle) parts.push(`${settle} to keep or take out`);
  }
  if (specs > 0) parts.push(`${specs} spec${specs === 1 ? "" : "s"}`);
  // A workspace.jsonc that doesn't parse: who accepts isn't known until it's fixed (the gear's state 4a).
  if (status.parseError) { parts.push("workspace.jsonc has a mistake"); return parts.join(" · "); }
  if (status.configError) parts.push("the decisions block has a mistake");
  parts.push(status.accept === "agent" ? "Agents accept their own proposals" : "You accept decisions");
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
// --- The gear's panel, "Specs in <name>" (spec herdr/specs-gear, picked look C) ---

export const gearTitle = (name) => `Specs in ${name}`;
export const gearLine = (name) => `A press is saved at once, in ${name}'s workspace.jsonc or, for every workspace, in ~/.herdr/settings.jsonc.`;
// The muted line under Who accepts, for the lit chip.
export function acceptLine(accept) {
  return accept === "agent"
    ? "An agent may accept a decision it proposed itself. Anyone else's proposal, proposed paths, replacing a decision, accepting a spec, declining and reopening still wait for you."
    : "Every decision waits for you to accept it, whoever proposed it.";
}
// The style that applies, as status gives it (buildStyle: the workspace's own, else every workspace's; anything but
// "together" is one slice at a time).
export const styleOfStatus = (st) => (st?.buildStyle === "together" ? "together" : "slices");
const STYLE_SHORT = { slices: "one slice at a time", together: "together on one branch" };
const FIX_WS = "Fix workspace.jsonc first: it has a mistake";
// The muted line under Build style, for the lit chip.
export function styleLine(style) {
  return style === "together"
    ? "Build slices… builds a spec's slices in one repo in order on one branch, then has them reviewed once, together. Slices in several repos are built one branch per repo either way."
    : "Build slices… builds each slice and has it reviewed before the slices that wait for it start. Slices in several repos are built one branch per repo either way.";
}
// The Build style row, as the Agents rows (sketch B): a workspace that follows every workspace (status' buildStyleFrom
// "every") lights every workspace's style, says "For every workspace" and offers a quiet Only for <name>; one with its
// own lights it, wears the tag "Only in <name>" and offers Same as every workspace. frozen: workspace.jsonc has a
// mistake (the workspace's own can't be written: its chips, Only for and Same as are off; every workspace's chips
// still work for a following workspace). ~/.herdr/settings.jsonc that doesn't parse (buildStyleEveryError) turns a
// following workspace's chips off with its reason; Only for <name> still works. A workspace.jsonc that doesn't parse
// but holds a "buildStyle" (status' buildStyleFrom null) may have its own: the row says it can't tell until the file is
// fixed, with nothing lit and every press off.
// { own, unknown, style, every, chipsOff, again (a press on the lit chip still writes: an odd value is written
// over), tag, label, button, buttonOff, buttonTip, lines }.
export function styleRow(st, { name = "the workspace", frozen = false } = {}) {
  if (st && st.buildStyleFrom === null) {
    const every = st.buildStyleEvery === "together" ? "together" : "slices";
    return {
      own: false, unknown: true, style: null, every, chipsOff: true, again: false, tag: null,
      label: "Can't tell until workspace.jsonc is fixed", button: `Only for ${name}`, buttonOff: true, buttonTip: FIX_WS,
      lines: [{ text: `${name}'s workspace.jsonc doesn't parse, so whether ${name} has a build style of its own can't be told until it's fixed. Every workspace that hasn't builds ${STYLE_SHORT[every]}.` }],
    };
  }
  const own = st?.buildStyleFrom === "own";
  const style = styleOfStatus(st);
  const every = st?.buildStyleEvery === "together" ? "together" : "slices";
  const broken = st?.buildStyleEveryError ? String(st.buildStyleEveryError) : null;
  const chipsOff = own ? frozen : Boolean(broken);
  const lines = [{ text: `${styleLine(style)}${own && style !== every ? ` Every other workspace builds ${STYLE_SHORT[every]}.` : ""}` }];
  if (!own && broken) lines.push({ text: `${broken}${frozen ? "" : ` Only for ${name} still works.`}`, tone: "working" });
  return {
    own, unknown: false, style, every, chipsOff,
    again: own ? Boolean(st?.buildStyleOdd) : Boolean(st?.buildStyleEveryOdd),
    tag: own ? `Only in ${name}` : null, label: own ? null : "For every workspace",
    button: own ? "Same as every workspace" : `Only for ${name}`, buttonOff: frozen,
    buttonTip: frozen ? FIX_WS : own ? "Takes this workspace's own style out" : `Keeps ${STYLE_SHORT[style]} for ${name} alone`,
    lines,
  };
}
// A press on the Build style row: { args (herdr-ws-spec's, the person's: --me), status (what the row shows at once,
// put back if refused) }, or null when it changes nothing. press: { chip: "slices" | "together" } or { scope: "own"
// (Only for <name>: the shown style kept as the workspace's own) | "same" (Same as every workspace) }. A chip writes
// every workspace's style while the workspace follows it, else only the workspace's own.
export function stylePress(st, press) {
  // Whether the workspace has its own can't be told (a broken workspace.jsonc holding a "buildStyle"): nothing to press.
  if (!st || st.buildStyleFrom === null) return null;
  const own = st.buildStyleFrom === "own";
  const every = st.buildStyleEvery === "together" ? "together" : "slices";
  if (press?.chip) {
    const v = press.chip;
    if (v !== "slices" && v !== "together") return null;
    if (own) {
      if (!st.buildStyleOdd && styleOfStatus(st) === v) return null;
      return { args: ["set", "style", v, "--me"], status: { ...st, buildStyle: v, buildStyleOdd: false } };
    }
    if (!st.buildStyleEveryOdd && every === v) return null;
    return { args: ["set", "style", v, "--every", "--me"], status: { ...st, buildStyle: v, buildStyleEvery: v, buildStyleEveryOdd: false } };
  }
  if (press?.scope === "own" && !own) return { args: ["set", "style", styleOfStatus(st), "--me"], status: { ...st, buildStyleFrom: "own", buildStyleSet: true, buildStyleOdd: false } };
  if (press?.scope === "same" && own) return { args: ["set", "style", "same", "--me"], status: { ...st, buildStyle: every, buildStyleFrom: "every", buildStyleSet: false, buildStyleOdd: false } };
  return null;
}
// The status fields a Build style press changes, to put back when it's refused.
export const STYLE_FIELDS = ["buildStyle", "buildStyleFrom", "buildStyleEvery", "buildStyleEveryOdd", "buildStyleSet", "buildStyleOdd"];
// A status read's answer, with the Build style row's fields kept as shown when the read started before a Build style
// press's write ended (asked < doneAt) or while one runs (busy): its answer may be from before the write, and the
// press's own re-read follows. prev: the status shown; json: the answer.
export function styleReadTaken(prev, json, { asked = 0, doneAt = 0, busy = false } = {}) {
  if (!prev || !json || !(busy || asked < doneAt)) return json;
  return { ...json, ...Object.fromEntries([...STYLE_FIELDS, "buildStyleEveryError"].map((k) => [k, prev[k]])) };
}
// A Build style press refused, in words: one about ~/.herdr/settings.jsonc says so in herdr-ws-spec's own sentence;
// one about workspace.jsonc as setError says it.
export function styleError(json, fallback, name = "the workspace") {
  if (/(^|\/)settings\.jsonc$/.test(String(json?.file ?? ""))) return String(json?.message ?? fallback ?? "~/.herdr/settings.jsonc couldn't be changed, so nothing was written.");
  return setError(json, fallback, name);
}

// The second line under Keep new decisions, just after a press changed it: n decision files already written.
export function keepAfterLine(n) {
  const k = Number(n) || 0;
  if (!k) return "From the next one.";
  return `From the next one. The ${k} decision${k === 1 ? " already written stays where it is" : "s already written stay where they are"}.`;
}
// A press on a chip: herdr-ws-spec set <key> <value> --me (the person's, from the gear). Build style's: stylePress.
export const setArgs = (key, value) => (["keep", "accept", "review"].includes(key) ? ["set", key, String(value), "--me"] : null);
// The refusal of a press, in words (set's json: { error: "jsonc" | "block" | "off" | "changed" | "refused" }).
export function setError(json, fallback, name = "the workspace") {
  switch (json?.error) {
    case "jsonc": return `${name}'s workspace.jsonc has a mistake, so nothing was written.`;
    case "block": return `${name}'s decisions block has a mistake, so nothing was written.`;
    case "off": return `Specs is off for ${name}, so nothing was written.`;
    case "changed": return `${name}'s workspace.jsonc kept changing while it was written; nothing was written. Press again.`;
    case "unsafe": return `${name}'s workspace.jsonc couldn't be changed safely here, so nothing was written. Change it in the file: Change folders opens it.`;
    case "reviewed": return String(json.message ?? `Pull requests in ${name} are already reviewed against the decisions by another automation.`);
    case "automation": return `${name}'s decisions-review automation can't be changed here: its file has no front matter. Change it in Automations.`;
    case "busy": return `Another change to ${name}'s workspace.jsonc is being written; nothing was written. Try again.`;
    case "write": return `${name}'s workspace.jsonc can't be written (its folder or the file is read-only), so nothing was changed.`;
    case "refused": return "herdr-ws-spec refused it: only the person changes this.";
    default: return fallback ?? "herdr-ws-spec didn't answer.";
  }
}
// workspace.jsonc can't be used by the gear: null, or { kind: "parse" | "block", title, words }.
// status: herdr-ws-spec status's answer (parseError and problem for a file that doesn't parse).
export function gearBroken(status, name) {
  if (!status) return null;
  const tail = "Nothing here changes the file until it's fixed; this shows the fix as soon as it's saved.";
  const title = `${name}'s workspace.jsonc has a mistake`;
  if (status.parseError) {
    const p = status.problem;
    const raw = /doesn.?t parse: (.*)$/.exec(String(status.configError ?? ""))?.[1];
    const what = p?.what ? `${p.line ? `Line ${p.line}: ` : ""}${p.what}.` : `It doesn't parse${raw ? `: ${raw}` : ""}.`;
    return { kind: "parse", title, words: `${what.charAt(0).toUpperCase()}${what.slice(1)} ${tail}` };
  }
  if (status.configError) return { kind: "block", title, words: `In its decisions block, ${status.configError}. ${tail}` };
  return null;
}
// The review row (criterion 5), from status: its own decisions-review as its file says (review: { exists,
// enabled }), another automation that reviews (reviewedByOther), Automations on in Settings > Features.
// note: { added, automations } just after a press here added it. { label, toggle (null: no switch), on,
// lines: [{ text, tone }], open (offer Open Automations) }.
export const REVIEW_LABEL = "Review each new pull request against the decisions";
export function reviewRow(status, { name = "the workspace", note = null, broken = false } = {}) {
  const r = status?.review ?? {};
  const autoOn = status?.automations !== false;
  if (broken) return { label: REVIEW_LABEL, toggle: true, on: false, off: true, lines: [], open: false };
  if (!(r.exists && r.enabled) && status?.reviewedByOther) return { label: REVIEW_LABEL, toggle: null, on: false, lines: [{ text: `Pull requests in ${name} are already reviewed against the decisions by its automation ${status.reviewedByOther}, so no second review is added.` }], open: false };
  if (r.exists && r.enabled) {
    if (note?.added) return { label: REVIEW_LABEL, toggle: true, on: true, lines: [{ text: `Added decisions-review to ${name}'s Automations. ${autoOn ? "Its check must be allowed in Automations before it runs." : "It won't run until Automations is on in Settings > Features."}`, tone: "working" }], open: autoOn };
    return { label: REVIEW_LABEL, toggle: true, on: true, lines: [{ text: `One reviewer for each pull request that changes files a decision covers. The same switch as decisions-review in Automations.${autoOn ? "" : " Automations is off in Settings > Features, so it doesn't run."}` }], open: false };
  }
  if (r.exists) return { label: REVIEW_LABEL, toggle: true, on: false, lines: [{ text: "decisions-review is switched off in Automations; it's kept there. On switches it on again." }], open: false };
  return { label: REVIEW_LABEL, toggle: true, on: false, lines: [{ text: `On adds the automation decisions-review to ${name}'s Automations: one reviewer for each pull request that changes files a decision covers.` }], open: false };
}

// The agents still working in the workspace that Turn off doesn't stop: a spec being shaped by an agent
// whose terminal is there, a decision proposed by one whose terminal is there. live: Herdr's terminal
// addresses. [{ name, what }] ("claude", "shaping Gift subscriptions").
export function runningAgents(specs = [], decisions = [], live = []) {
  const there = new Set((live ?? []).map(String));
  const out = [];
  for (const s of specs ?? []) {
    if (s?.status !== "shaping" && s?.group !== "shaping") continue;
    const t = s?.agent?.terminal;
    if (t ? !there.has(String(t)) : s?.agent?.there !== true) continue;
    out.push({ name: s.agent?.name ? (who(s.agent.name)?.name ?? s.agent.name) : who(s.proposed_by)?.name ?? "an agent", what: `shaping ${s.title || s.id}` });
  }
  for (const d of decisions ?? []) {
    if (d?.status !== "proposed") continue;
    const w = who(d.proposed_by);
    if (!w || w.you || !w.terminal || !there.has(w.terminal)) continue;
    out.push({ name: w.name, what: `writing ${d.title || d.id}` });
  }
  return out;
}
// Turn off's question (criterion 7): { title, lead, rest }. counts: { decisions, specs, docs }.
export function offWords(name, counts = {}, running = []) {
  const n = (k, one) => { const v = Number(counts[k]) || 0; return `${v} ${one}${v === 1 ? "" : "s"}`; };
  const like = running.slice(0, 2).map((a) => `${a.name} ${a.what}`);
  const lead = `Agents started in ${name} from now get no decisions and no spec line.${like.length ? ` Ones already running, like ${like.join(" and ")}, keep what they were told.` : ""}`;
  const rest = `Nothing is deleted: its ${n("decisions", "decision")}, ${n("specs", "spec")} and ${n("docs", "document")} stay where they are, and Turn on starts again with these same choices.`;
  return { title: `Turn Specs off for ${name}?`, lead, rest };
}

// The folder rows under "Where decisions, specs and documents are read from": whereRows' (a row per
// repo, Out of the repos), then the workspace's own specs and documents folders. { name, folder, what, bad }.
export function folderRows(status, list = []) {
  const rows = whereRows(status, list);
  const own = (name, dir, found, set) => {
    const folder = dir ? shortDir(dir, status) : `in ${status?.name ?? "the workspace"}`;
    const n = Number(found);
    const what = found === null || found === undefined ? (set ? `${folder} isn't there` : "none yet") : n ? `${n} found` : "none yet";
    return { name, folder, what, bad: (found === null || found === undefined) && Boolean(set) };
  };
  rows.push(own("Specs", status?.specsDir, status?.specsFound, status?.specsDirSet));
  rows.push(own("Documents", status?.docsDir, status?.docsFound, status?.docsDirSet));
  return rows;
}

// Turn on's arguments: on [--keep out] [--review].
// --keep always: after Turn off the block keeps its Keep new decisions, and the chip says which to use.
// --me: Turn on is the person's press (over a turned-off block, and switching decisions-review back on, the
// command asks for it).
export function onArgs({ keep = "in", review = true, reviewedBy = null } = {}) {
  return ["on", "--me", "--keep", keep === "out" ? "out" : "in", ...(review && !reviewedBy ? ["--review"] : [])];
}
// The off screen's chip and box, as the block and decisions-review are, unless pressed there (picked:
// { keep?, review? }): Keep is the block's own (kept by Turn off); the box is ticked unless the workspace's
// own decisions-review is there and switched off (Turn on finds it as the person left it).
export function offChoices(status, picked = {}) {
  const keep = picked.keep ?? (status?.keep === "out" ? "out" : "in");
  const r = status?.review;
  const review = picked.review ?? !(r?.exists && !r.enabled);
  return { keep, review };
}

// The detail's sub line under the title. ctx.from: show's from (answers that came from a phone).
export function subLine(d, ctx = {}) {
  const now = ctx.now ?? Date.now();
  const phone = acceptedFromPhone(d, now), asked = answeredFromPhone(ctx.from, now);
  const from = who(d.proposed_by), by = who(d.accepted_by);
  const parts = [d.id];
  switch (d.group) {
    case "waiting": {
      const card = d.card ? ` while working on ${d.card}` : "";
      parts.push(from && !from.you ? `Proposed by ${from.name}${card}${d.proposed_at ? ` · ${ago(d.proposed_at, now)}` : ""}` : from?.you ? `Proposed by you${d.proposed_at ? ` · ${when(d.proposed_at, now)}` : ""}` : "Proposed before Herdr");
      if (d.checkout === "worktree" && d.branch) parts.push(`on ${d.branch}`);
      if (asked) parts.push(asked);
      break;
    }
    case "agent":
      parts.push(`Accepted by ${by?.name ?? "an agent"}${d.card ? ` while on ${d.card}` : ""} · ${when(d.accepted_at, now)} · you haven't looked at it`);
      break;
    case "branch":
      parts.push(`${d.status === "accepted" ? phone ?? `Accepted by ${by?.name ?? "you"}${d.accepted_at ? ` ${when(d.accepted_at, now)}` : ""}` : cap(d.status ?? "")}${from ? ` · proposed by ${from.name}` : ""}`);
      break;
    case "inForce": case "nothing": case "paths": {
      if (d.status === "proposed") { parts.push(from ? `Proposed by ${from.name}` : "Proposed before Herdr"); break; }
      const since = d.accepted_at ? `In force since ${when(d.accepted_at, now)}` : "In force";
      const w = d.origin === "before" ? "accepted before Herdr" : d.origin === "outside" ? "accepted outside Herdr" : phone ? phone.replace("A", "a") : `accepted by ${by?.name ?? "you"}`;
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

// herdr-ws-spec arguments that change something (a decision, a spec, .herdr.json, told lines, the block).
const WRITE_VERBS = new Set(["accept", "decline", "reopen", "seen", "covers", "send-back", "ask", "review", "new", "set", "on"]);
const SPEC_WRITES = new Set(["accept", "decline", "ask", "answer", "cards", "review", "propose", "new", "withdraw", "put-back", "delete", "settle", "code-check"]);
export function writeArgs(args) {
  const a = Array.isArray(args) ? args.map(String) : [];
  return a[0] === "spec" ? SPEC_WRITES.has(a[1]) : WRITE_VERBS.has(a[0]);
}
// What an answer from the CLI means for the screen: null (fine) or the words of what went wrong.
// r: exec's { code, stdout, stderr }.
// write: the command changes something (writeArgs); its "Specs is off here" answer ({ on: false }, exit 0)
// is then a refusal: nothing was done, and its message says why (a workspace.jsonc that doesn't parse
// apart from no decisions block or the experiment off).
export function cliError(r, write = false) {
  if (!r) return "herdr-ws-spec didn't answer.";
  let j = null;
  try { j = JSON.parse(String(r.stdout ?? "")); } catch {}
  if (write && j && j.on === false) return String(j.message || (j.why === "jsonc" ? "workspace.jsonc doesn't parse, so nothing was done." : "Specs is off here, so nothing was done."));
  if (r.code === 0 && j && j.ok !== false && !j.error) return null;
  // The refusal's sentence first (herdr-ws-spec adds it as "message"); else an error that is words, not a code.
  const msg = j?.message || (j?.error && typeof j.error === "string" && j.error !== "jsonc" ? j.error : j?.why ?? "");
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

// Is the switcher there to do what a button asks (show the board or Specs, start a card)?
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
  return JSON.stringify([d.id ?? d.file, d.group, d.status, a ? `${a.pr}|${a.at}` : null, last ? `${last.what}|${toldState(last)}` : null, pr?.state ?? null, Boolean(show), settleSig(d.settle)]);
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

// ---------------------------------------------------------------------------------------------
// The Specs tab (Build 2): a workspace's specs from `herdr-ws-spec spec list|show --json`, and the
// Docs tab from `herdr-ws-spec docs --json` (BRIEF "The CLI's spec commands"). Words and order only.

// The tabs inside the view (Maps: spec herdr/maps, its rules in mapviewfacts.js).
export const TABS = [{ key: "decisions", title: "Decisions" }, { key: "specs", title: "Specs" }, { key: "docs", title: "Docs" }, { key: "maps", title: "Maps" }];

// The Specs list's groups, in the order they're drawn (a Spec's group, as the CLI gives it).
export const SPEC_GROUPS = [
  { key: "unreadable", title: "Can't be read" },
  { key: "waiting", title: "Waiting for you" },
  { key: "shaping", title: "Being shaped" },
  { key: "branch", title: "Not merged yet" },
  // An accepted, merged spec's build state (spec list's sp.build), in the board's order.
  { key: "not-started", title: "Not started" },
  { key: "building", title: "Building" },
  { key: "in-review", title: "In review" },
  { key: "done", title: "Done" },
  { key: "declined", title: "Declined" },
];
// The Docs list's groups.
export const DOC_GROUPS = [
  { key: "gone", title: "A quote is gone" },
  { key: "quoted", title: "Quoted by a spec" },
  { key: "unquoted", title: "Not quoted yet" },
];

const arr = (v) => (Array.isArray(v) ? v : []);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// A spec's row key: its id, or its file for one that can't be read.
export const specKey = (s) => (s.group === "unreadable" || !s.id ? `file:${s.file}` : s.id);
// The list from spec list's JSON: its specs, plus its unreadable files as rows of their own.
export function specsOf(list) {
  const ss = Array.isArray(list?.specs) ? list.specs : [];
  const files = new Set(ss.map((s) => s.file));
  const bad = (Array.isArray(list?.unreadable) ? list.unreadable : []).filter((u) => !files.has(u.file))
    .map((u) => ({ id: null, title: specFolderName(u.file), group: "unreadable", file: u.file, home: u.home ?? null, repo: u.repo ?? null, why: u.why ?? null }));
  return [...bad, ...ss.map((s) => (s.group === "unreadable" ? { ...s, title: s.title || specFolderName(s.file) } : s))];
}
// "gift-refunds/spec.md" names its folder: "gift-refunds".
const specFolderName = (f) => { const p = String(f ?? "").split(/[\\/]/); return p[p.length - 1] === "spec.md" && p.length > 1 ? p[p.length - 2] : p[p.length - 1]; };

// How many questions wait: list gives a count, show the array.
export const openCount = (open) => (Array.isArray(open) ? open.length : Number.isFinite(Number(open)) ? Number(open) : 0);
// The agent's short name ("claude"), from the Spec's agent or its proposer.
export const specAgent = (s) => s?.agent?.name ? (who(s.agent.name)?.name ?? s.agent.name) : whoName(s?.proposed_by) ?? "the agent";
// Slices without a row on the spec's card (ADR: a spec is one board card, its slices are rows of its Slices table).
export const noCard = (s) => Math.max(0, Number(s?.slices?.total ?? 0) - Number(s?.slices?.withCard ?? 0));
// Whether the spec has its card on the board yet: one of its slices has a row there. Without it, Add to board
// (herdr-ws-spec spec cards) makes it, or writes the table into the card it was shaped from.
export const onBoard = (s) => Number(s?.slices?.withCard ?? 0) > 0;
const needsBoard = (s) => Number(s?.slices?.total ?? 0) > 0 && !onBoard(s);
// Slices done: rows in the board's last column (a merge or a drop on Done), what the head and the row count.
const doneOf = (sl) => Number(sl?.done ?? sl?.merged ?? 0);
const gone = (s) => Number(s?.quotes?.gone ?? 0);
// The groups of an accepted, merged spec: its build state (spec list's sp.build.state, specfacts.js specBuildOf).
// They share the head's buttons and strips (Open file, its card, Build N slices…, Go to the builder, Add to board).
export const BUILT = ["not-started", "building", "in-review", "done"];
export const isBuilt = (g) => BUILT.includes(g);
// Specs reads spec list again once the board's cards were quiet this long after a change (main.js's watch): at: the
// last change seen under tasks/ (0: none waiting).
export const CARDS_WAIT = 1500;
export const cardsSettled = (at, now, wait = CARDS_WAIT) => Boolean(at) && now - at >= wait;
// Where a not started, building or in review spec's slices are, read from sp.build as spec list gives it (never worked
// out again here): { pieces, head } or null (no build, done). pieces: the row's words after its warnings, joined by
// " · " ("1 of 3 slices in Doing", "1 in review", "S3 not started"); head: the head line's ("Building: 1 of 3 slices
// in Doing, 1 in review, S3 not started", "In review: 3 of 3 slices", "Not started: card in Todo"). Columns before the
// finish one are named as the board heads them (sp.build's words); rows in the finish column or after it, short of the
// last, are "in review"; rows in the last, "done".
export function buildFact(s) {
  const b = s?.build;
  if (!b || !isBuilt(s.group) || s.group === "done") return null;
  const n = Number(b.total ?? 0);
  const of = `of ${plural(n, "slice")}`;
  if (s.group === "not-started") {
    const why = b.why ?? (!n ? "no slices" : b.card?.words ? `card in ${b.card.words}` : "not on the board yet");
    return { pieces: ["Not started", why], head: `Not started: ${why}` };
  }
  const inReview = Number(b.inReview ?? 0), done = Number(b.done ?? 0);
  if (s.group === "in-review") {
    return { pieces: [`${inReview} ${of} in review`, ...(done ? [`${done} done`] : [])], head: `In review: ${inReview} ${of}${done ? `, ${done} done` : ""}` };
  }
  // Building: rows per column past the start, then in review, done, and the slices not started.
  const counts = arr(b.columns).filter((c) => c.stage === "building" && Number(c.count)).map((c) => [Number(c.count), `in ${c.words || statusWords(c.column)}`]);
  if (inReview) counts.push([inReview, "in review"]);
  if (done) counts.push([done, "done"]);
  const pieces = counts.map(([k, w], i) => (i ? `${k} ${w}` : `${k} ${of} ${w}`));
  const left = arr(b.notStarted);
  if (!Number(b.started ?? 0)) {
    // Nothing past the start column yet: the card's agent is what makes it Building.
    pieces.push("an agent is on it", b.onBoard === false ? "not on the board yet" : `no slice in ${b.startWords || "Doing"} yet`);
  } else if (left.length) pieces.push(`${listWords(left)} not started`);
  return { pieces, head: `Building: ${pieces.join(", ")}` };
}

// The answers given to the waiting agent about the spec as it is now (since it was last proposed),
// oldest first. told: show's told.
export const SPEC_TOLD = ["spec-accept", "spec-decline", "spec-changes"];
export function specToldNow(s, told) {
  const since = Date.parse(s?.proposed_at ?? "") || 0;
  return [...(told ?? [])].filter((x) => SPEC_TOLD.includes(x.what) && (Date.parse(x.at) || 0) >= since)
    .sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
}
// " from Alex's iPhone", where all that these told lines carry came from that one phone; else "".
export const fromPhone = (told) => (told?.length && told[0].from && told.every((x) => x.from === told[0].from) ? ` from ${told[0].from}` : "");
// The told line's words: { lead, asks: [the person's sentences], tail }.
export function toldWords(told, agent, status) {
  if (!told?.length) return null;
  const first = told[0], last = told[told.length - 1];
  const st = toldState(last);
  const verb = `${{ "spec-accept": "You accepted it", "spec-decline": "You declined it", "spec-changes": "You asked for changes", changes: "You asked for changes", reopen: "You reopened it", against: "You sent the change back" }[last.what] ?? "You answered"}${fromPhone(told)}`;
  const lead = st === "told" ? `${verb} at ${clock(first.at)}; ${agent} was told at ${clock(last.told_at)}.`
    : st === "noted" ? `${verb} at ${clock(first.at)}; ${agent} had ended, so it went on ${last.card}.`
    : st === "nobody" ? `${verb} at ${clock(first.at)}. Nobody was told: ${last.nobody}.`
    : `${verb} at ${clock(first.at)}; it reaches ${agent} once it's free.`;
  const changes = last.what === "spec-changes" || last.what === "changes";
  const tail = changes && status === "proposed" ? (st === "told" ? `It stays Proposed. When ${agent} proposes it again, it is yours to decide again.` : "It stays Proposed.") : "";
  return { lead, asks: told.filter((x) => (x.what === "spec-changes" || x.what === "changes") && x.said).map((x) => x.said), tail };
}

// "Merged", "In review" (the switcher's PR watch words) to "PR #31 merged".
const prPart = (pr) => (pr?.number != null ? `PR #${pr.number}${pr.words ? ` ${String(pr.words).charAt(0).toLowerCase()}${String(pr.words).slice(1)}` : ""}` : null);
// A card's status as the board heads its column (ws-board's label(): "todo" is "Todo", "in-progress" "In progress"),
// the one rule for every column Specs names; boardColumnWords adds the board's columns when they're known.
export function statusWords(status) {
  const c = String(status ?? "").trim().toLowerCase();
  return c ? c.charAt(0).toUpperCase() + c.slice(1).replace(/[-_]+/g, " ") : "";
}

// A withdrawn spec: declined after it was accepted, by Withdraw… (herdr-ws-spec spec withdraw; withdrawn_at its day).
// "Withdrawn today", "Withdrawn 4 Dec" (its row: "Withdrawn · 4 Dec").
function withdrawnWords(s, now, sep = " ") {
  const w = when(s.withdrawn_at, now);
  return `Withdrawn${w === "today" ? " today" : w ? `${sep}${w}` : ""}`;
}
// What Delete…'s dialog says of the decisions a withdrawn spec still waits with, or "": they stay, and nobody is asked again.
export function deleteWords(s) {
  const open = openOf(s);
  if (!open.length) return "";
  const reads = closesReader(s);
  return `${open.length === 1 ? `“${open[0].title}” still waits for an answer: it stays` : `${open.length} decisions still wait for an answer: they stay`} in force and won't be asked about again.${reads ? " The agent reading the code is closed." : ""}`;
}
// Whether deleting it closes an agent that still reads the code for it.
export const closesReader = (s) => openOf(s).some((d) => d.check?.terminal && !d.waits);
// Its decisions still in force that are the person's to keep or take out: those the withdrawal couldn't change, and those an
// agent reads the code for (checkfacts.js). askedOf: the ones that wait for the person now.
const openOf = (s) => (s?.withdrawn_at ? arr(s.withdrawn?.decisions).filter((d) => d.state === "ask" || d.state === "check") : []);
const askedOf = (s) => openOf(s).filter((d) => d.waits);
// "Decisions it brought" on its page: [{ id, title, words, asks }], what became of each. Without Herdr's record of the
// withdrawal, the ones the spec proposed, as they are now.
export function broughtRows(s) {
  if (!s?.withdrawn_at) return [];
  const own = arr(s.decisions).filter((d) => d.own === true).map((d) => ({ id: d.id, title: d.title, status: d.status, state: null }));
  return (s.withdrawn ? arr(s.withdrawn.decisions) : own).map((d) => {
    const asks = Boolean(d.waits);
    const words = d.state === "out" ? "Taken out" : d.status === "accepted" ? broughtWords(d) : d.unread ? "Its file can't be read" : d.status ? cap(d.status) : "Its file isn't there";
    return { id: d.id, title: d.title ?? d.id, words, asks };
  });
}
// What Put it back or Take out left to say on the spec's page: { lead, tail }, or null. json: the command's answer.
export function backWords(what, json) {
  if (json?.problem && what !== "spec-back") return { lead: json.message, tail: json.problem };
  if (what === "spec-back") {
    if (json?.norecord) return { lead: "Put back without its decisions", tail: "Herdr has no record of the ones that went with it. Reopen and accept any you want in force again." };
    const left = arr(json?.left), said = [...left.map((x) => x.message), ...arr(json?.notes), json?.problem].filter(Boolean);
    return said.length ? { lead: left.length ? `Put back, except ${plural(left.length, "decision")}` : "Put back", tail: said.join(" ") } : null;
  }
  return json?.state === "stays" || json?.again ? { lead: json.message, tail: "" } : null;
}

// A spec's row: { line, meta, tone }. ctx: { now, told (id -> specToldNow), pr (id -> {number, state}) }.
export function specRow(s, ctx = {}) {
  const r = specRow0(s, ctx);
  return s?.untracked && s.group !== "unreadable" ? { ...r, meta: `${r.meta} · not committed` } : r;
}
function specRow0(s, ctx = {}) {
  const now = ctx.now ?? Date.now();
  const line = s.repo ?? s.home ?? "";
  const agent = specAgent(s);
  const sl = s.slices ?? {};
  const slicesWords = Number(sl.total) ? `${doneOf(sl)} of ${plural(Number(sl.total), "slice")} done` : "no slices";
  switch (s.group) {
    case "unreadable": return { line, meta: s.why ?? "Can't be read", tone: "work" };
    case "waiting": {
      const told = ctx.told?.[s.id] ?? [];
      const last = told[told.length - 1];
      if (last?.what === "spec-changes") {
        const st = toldState(last), to = last.to ?? agent;
        return { line, meta: st === "told" ? `Changes asked · ${to} told ${clock(last.told_at)}` : st === "noted" ? `Changes asked · note on ${last.card}` : st === "nobody" ? "Changes asked · nobody told" : `Changes asked · waiting for ${to}`, tone: "work" };
      }
      if (gone(s)) return { line, meta: `${plural(gone(s), "quote")} gone · proposed by ${agent}`, tone: "work" };
      if (s.wasAcceptedAt) return { line, meta: `Changed after you accepted it on ${when(s.wasAcceptedAt, now)}`, tone: "work" };
      const on = s.branch ? ` on ${s.branch}` : "";
      const from = who(s.proposed_by);
      return { line, meta: from?.you ? `Proposed by you${on}` : from ? `Proposed by ${from.name}${on}` : `Proposed${on}`, tone: "work" };
    }
    case "shaping": {
      const n = openCount(s.open);
      if (s.agent && s.agent.there === false) return { line, meta: `${agent} has ended`, tone: "work" };
      return { line, meta: n ? `${agent} is asking you · ${plural(n, "question")}` : `Being shaped by ${agent}`, tone: "work" };
    }
    case "branch": {
      const pr = ctx.pr?.[s.id] ?? null;
      const tail = pr?.state === "OPEN" ? ` · PR #${pr.number} open` : pr?.state === "MERGED" ? ` · PR #${pr.number} merged` : pr?.state === "CLOSED" ? ` · PR #${pr.number} closed, not merged` : " · no pull request yet";
      return { line, meta: `${s.status === "accepted" ? "Accepted" : cap(s.status ?? "")} on ${s.branch ?? "a branch"}${tail}`, tone: gone(s) ? "work" : "ok" };
    }
    case "not-started": case "building": case "in-review": {
      const parts = [];
      if (gone(s)) parts.push(`${plural(gone(s), "quote")} gone`);
      if (s.changedAfterAccept) parts.push("changed since you accepted it");
      const differs = Number(s.criteria?.differs ?? 0);
      if (differs) parts.push(`${plural(differs, "criterion", "criteria")} differ${differs === 1 ? "s" : ""}`);
      const warned = parts.length > 0;
      const fact = buildFact(s);
      if (fact) parts.push(...fact.pieces.map((p, i) => (i === 0 && warned && p === "Not started" ? "not started" : p)));
      else {
        // A spec list without the build state (an older herdr-ws-spec): slices done, as before.
        parts.push(slicesWords);
        if (needsBoard(s) && !gone(s)) parts.push("not on the board yet");
      }
      return { line, meta: parts.join(" · "), tone: warned || s.group !== "not-started" ? "work" : "idle" };
    }
    case "done": return { line, meta: gone(s) ? `${plural(gone(s), "quote")} gone · ${slicesWords}` : slicesWords, tone: gone(s) ? "work" : "ok" };
    case "declined": if (s.withdrawn_at) return { line, meta: `${withdrawnWords(s, now, " · ")}${askedOf(s).length ? ` · ${plural(askedOf(s).length, "decision")} for you` : ""}`, tone: askedOf(s).length ? "work" : "idle" };
      return { line, meta: `Declined${s.accepted_at ? ` · ${when(s.accepted_at, now)}` : ""}`, tone: "idle" };
    default: return { line, meta: cap(s.status ?? ""), tone: "idle" };
  }
}

// Items grouped: [{ key, title, total, rows }], rows every item that matches the filter, in order (how many are drawn is
// speclistfacts.js's specsDraw). groups: SPEC_GROUPS, DOC_GROUPS or MAP_GROUPS; groupOf(item) its group's key; text(item)
// what the filter looks in.
export function groupItems(items, groups, { groupOf, text, q = "" }) {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (x) => !words.length || words.every((w) => String(text(x)).toLowerCase().includes(w));
  const out = [];
  for (const g of groups) {
    const all = items.filter((x) => groupOf(x) === g.key && hit(x));
    if (!all.length) continue;
    out.push({ key: g.key, title: g.title, total: all.length, rows: all });
  }
  return out;
}
export const specGroupsOf = (specs, o = {}) => groupItems(specs, SPEC_GROUPS, {
  groupOf: (s) => s.group, text: (s) => { const r = specRow(s, o.ctx ?? {}); return `${s.title ?? ""} ${s.id ?? ""} ${r.line} ${r.meta}`; }, ...o,
});
// The first row of the first group (or the one picked before, if it's still there).
export function firstOf(items, groups, groupOf, key, before) {
  if (before && items.some((x) => key(x) === before)) return before;
  for (const g of groups) { const x = items.find((i) => groupOf(i) === g.key); if (x) return key(x); }
  return null;
}

// The spec's head line: "acme/gift-subscriptions · Accepted by you 28 Nov · 1 of 4 slices done · in Acme's own folder".
// The spec's one card is the head's Open ACM-11 · Todo button (specActions); a not started spec's state names its
// column all the same ("Not started: card in Todo"), as its row does.
// ctx.from: show's from (answers that came from a phone).
export function specSub(s, ctx = {}) {
  const now = ctx.now ?? Date.now();
  const phone = acceptedFromPhone(s, now), asked = answeredFromPhone(ctx.from, now);
  const agent = specAgent(s);
  const parts = [s.id ?? specFolderName(s.file)];
  const sl = s.slices ?? {};
  const where = s.checkout === "workspace" ? `in ${ctx.name ?? "the workspace"}'s own folder` : s.repo ? `in ${s.repo}` : "";
  const accepted = s.origin === "before" ? "Accepted before Herdr" : s.origin === "outside" ? "Accepted outside Herdr"
    : phone ?? `Accepted by ${whoName(s.accepted_by) ?? "you"}${s.accepted_at ? ` ${when(s.accepted_at, now)}` : ""}`;
  switch (s.group) {
    case "unreadable": parts.push("Can't be read"); break;
    case "waiting":
      parts.push(`Proposed by ${agent}${s.branch ? ` on ${s.branch}` : ""}`);
      if (s.proposed_at) parts.push(ago(s.proposed_at, now));
      if (s.wasAcceptedAt) parts.push(`changed after you accepted it on ${when(s.wasAcceptedAt, now)}`);
      if (asked) parts.push(asked);
      break;
    case "shaping":
      parts.push(`Being shaped by ${agent}${s.branch ? ` on ${s.branch}` : ""}`);
      if (s.proposed_at) parts.push(`started ${/^today /.test(when(s.proposed_at, now)) ? clock(s.proposed_at) : when(s.proposed_at, now)}`);
      if (asked) parts.push(asked);
      break;
    case "branch":
      parts.push(`${accepted} on ${s.branch ?? "its branch"}`);
      if (s.proposed_by) parts.push(`proposed by ${agent}`);
      break;
    case "not-started": case "building": case "in-review": case "done": {
      parts.push(accepted);
      // The same state as its row (buildFact): "In review: 3 of 3 slices"; done, or no build state, slices done.
      const fact = buildFact(s);
      if (fact) parts.push(fact.head);
      else if (Number(sl.total)) parts.push(`${doneOf(sl)} of ${plural(Number(sl.total), "slice")} done`);
      if (Number(s.criteria?.handChecks)) parts.push(`${plural(Number(s.criteria.handChecks), "hand check")} waiting`);
      if (where) parts.push(where);
      break;
    }
    case "declined": parts.push(s.withdrawn_at ? withdrawnWords(s, now) : `Declined${s.accepted_at ? ` ${when(s.accepted_at, now)}` : ""}`); break;
    default: if (s.status) parts.push(cap(s.status));
  }
  if (s.untracked) parts.push("in main's checkout, not committed");
  const also = alsoNames(s);
  if (also.length) parts.push(`also on ${listWords(also)}`);
  return parts.join(" · ");
}
// The other worktrees holding the same new spec (spec list's alsoIn): their branches, else their folders' names.
export const alsoNames = (s) => (Array.isArray(s?.alsoIn) ? s.alsoIn : [])
  .map((x) => (typeof x === "string" ? x : x?.branch ?? (x?.worktree ? String(x.worktree).split(/[\\/]/).pop() : null) ?? x?.file ?? null))
  .filter(Boolean);

// A quote's state: "found", "gone", "unchecked" (not a text file) or "missing" (the document isn't there).
export function quoteState(q) {
  if (q?.found === true) return "found";
  if (/isn.?t there|missing|not there/i.test(String(q?.why ?? ""))) return "missing";
  if (q?.found === false && !/can.?t check|not a text/i.test(String(q?.why ?? ""))) return "gone";
  return "unchecked";
}
// A quote's line under it: "Found in checkout-prd.md", "No longer in checkout-prd.md", …
export function quoteWords(q) {
  const doc = q?.doc ?? "the document";
  switch (quoteState(q)) {
    case "found": return `Found in ${doc}`;
    case "unchecked": return `Can't check: ${doc} isn't a text file`;
    case "missing": return `${doc} isn't there`;
    default: return `No longer in ${doc}`;
  }
}
// The gone quotes of a shown spec: [{ criterion, doc, text, file, quote }].
export function goneQuotes(show) {
  const out = [];
  for (const c of arr(show?.criteria)) for (const q of c.quotes ?? []) {
    const st = quoteState(q);
    if (st === "gone" || st === "missing") out.push({ criterion: c.n, doc: q.doc, text: q.text, file: q.file ?? null, state: st, quote: q });
  }
  return out;
}

// The yellow strip of state 8: { title, body, doc, file } or null. changedAt: the document's
// modified time (docs' changed_at), when known.
export function goneStrip(show, { changedAt = null, now = Date.now() } = {}) {
  const g = goneQuotes(show);
  if (!g.length) return null;
  const docs = [...new Set(g.map((x) => x.doc))];
  const missing = g.every((x) => x.state === "missing");
  const crits = [...new Set(g.map((x) => x.criterion))];
  const all = arr(show?.criteria).flatMap((c) => c.quotes ?? []);
  const others = all.length - g.length;
  const title = missing
    ? (docs.length === 1 ? `${docs[0]} isn't there` : `${listWords(docs)} aren't there`)
    : g.length === 1 ? `A line this spec quotes is no longer in ${docs[0]}` : `${g.length} lines this spec quotes are no longer in ${listWords(docs)}`;
  const changed = changedAt && !missing ? `The document changed ${when(changedAt, now).replace(/^today /, "today at ")}. ` : "";
  const rests = `${crits.length === 1 ? `Criterion ${crits[0]} rests` : `Criteria ${listWords(crits.map(String))} rest`} on ${g.length === 1 ? "it" : "them"}`;
  const rest = others > 0 ? `; the spec's other ${others === 1 ? "quote is" : `${others} quotes are`} still there.` : ".";
  return { title, body: `${changed}${rests}${rest}`, doc: docs[0], file: g.find((x) => x.file)?.file ?? null, gone: g };
}

// Which strips and buttons a spec shows, and which one is filled (at most one): { strips: [{ key,
// tone, title, body, buttons }], head: [button] }. A button: { act, text, solid, quiet, off, tip, arg }.
// show: spec show's JSON; ctx: { name, agentThere (bool|null), changedAt, pr, made, now }.
// ctx.build (accepted, merged specs: not started, building, in review, done; main.js from boardplan.js specBuildFor): { count, label, builder: { name,
// status } | null, parentId, parentFile }: what Build slices… on the spec's one card would do, as the board counts
// it; null while the spec isn't on the board (Add to board then).
const ADD_TIP = "Puts the spec on the board as one card, with a row per slice in its Slices table";
export function specActions(s, show, ctx = {}) {
  const strips = [], head = [];
  const agent = specAgent(s);
  const B = (act, text, o = {}) => ({ act, text, solid: false, quiet: false, off: false, tip: null, ...o });
  const openFile = B("open-file", "Open file", { quiet: true });
  // Every accepted spec has it, however far its build went; off, with the reason, for one kept in a repo.
  const withdraw = () => { if (s.status === "accepted") head.push(B("withdraw", "Withdraw…", { quiet: true, ...(s.repo ? { off: true, tip: `It's kept in ${s.repo}: change its status there, on a branch with a pull request` } : { tip: "Takes it off the table: agents can't build it any more. You can put it back" }) })); };
  // The spec's one card, once it's on the board (specCardId): a jump to it there, lit; ctx.cardColumn is its column in words.
  const openCard = () => {
    const id = specCardId(s, show, ctx.build);
    if (id) head.push(B("open-card", openCardLabel(id, ctx.cardColumn ?? ""), { arg: id, tip: `Show ${id} on the board` }));
  };
  const g = s.group;
  const told = specToldNow(s, show?.told);
  const last = told[told.length - 1];
  const revising = g === "waiting" && last?.what === "spec-changes";
  const gs = g === "unreadable" ? null : goneStrip(show, { changedAt: ctx.changedAt, now: ctx.now });
  const gStrip = gs && (g === "waiting" || g === "branch" || isBuilt(g))
    ? { key: "gone", tone: "working", title: gs.title, body: gs.body, buttons: [B("open-doc", "Open document", { arg: gs.file }), B("recheck", "Recheck with an agent", { solid: true, tip: "Starts the spec preset to bring the spec in line with the document" })] }
    : null;

  // An accepted spec whose slices went (a hand edit after the accept, spec list's missing): nothing to put on the board
  // or build, so its next step is Ask for changes, as a changed spec's is.
  const noSlices = s.status === "accepted" && arr(s.missing).find((m) => m.section === "Slices");
  const noSlicesStrip = noSlices
    ? { key: "no-slices", tone: "working", title: "Accepted with no slices",
      body: `${noSlices.why} There's nothing to put on the board or build. Ask for changes tells ${agent} to add them; it proposes the spec again for you to accept.`,
      buttons: [B("ask", "Ask for changes", { solid: true })] }
    : null;

  if (g === "unreadable") {
    strips.push({ key: "bad", tone: "working", title: "This file can't be read as a spec", body: `${s.why ?? "It doesn't parse"}. Specs skips it and agents aren't pointed at it until it's fixed; every other spec still works.`, buttons: [B("open-file", "Open file", { solid: true })] });
  } else if (g === "shaping") {
    const n = openCount(show?.open ?? s.open);
    const ended = agentEnded(s, show, ctx.agentThere);
    const rvEnded = ended ? ctx.round ?? roundView(show, {}, { there: true, changing: ctx.changing }) : null;
    if (ended && !rvEnded.rows.length) {
      strips.push({ key: "ended", tone: "accent", title: s.agent ? `${agent} has ended` : "No agent is shaping it now",
        body: `The spec stays Being shaped${n ? `, with ${plural(n, "question")} open` : ""}. Carry on with an agent… starts the spec preset, told to read the spec and carry on from its Open questions.`,
        buttons: [B("carry-on", "Carry on with an agent…", { solid: true })] });
    } else if (ended) {
      // The agent ended (S2): the round is answered here all the same, and Save answers keeps the picks in the spec
      // (spec answer --save: nobody told). Once saved, Carry on with an agent… starts one that writes them into
      // Clarifications and asks only what's still open; Change answers makes the answered rows take presses again.
      const rv = rvEnded;
      const was = s.agent ? `${agent} has ended` : "No agent is shaping it now";
      const take = B("take-recs", "Take the recommendations", { off: !rv.takeable, tip: rv.takeable ? "Picks each question's recommended option; saves nothing" : "Every recommendation is picked already" });
      const save = B("save-answers", saveLabel(rv.count), { solid: true, off: !rv.count, widths: SAVE_WIDTHS, tip: "Writes them under their questions in the spec; nobody is told" });
      // Picks not saved yet would be lost to the agent: it reads only the spec.
      const carry = (solid) => B("carry-on", "Carry on with an agent…", rv.count
        ? { off: true, tip: "Save your answers first: the agent reads only what's in the spec" }
        : { solid, tip: "Starts the spec preset: it writes your answers into Clarifications and asks only what's still open" });
      const inSpec = rv.rows.filter((r) => r.inSpec);
      const left = rv.rows.filter((r) => !r.inSpec).map((r) => `Q${r.n}`);
      const leftWords = left.length ? ` ${listWords(left)} ${left.length === 1 ? "stays" : "stay"} open: pick ${left.length === 1 ? "it" : "them"} and save, or let the agent ask.` : "";
      const foot = !rv.count ? "Pick an answer first" : null;
      if (ctx.answerError) {
        strips.push({ key: "answer-error", tone: "blocked", title: "Your answers weren't saved", body: `${answerErrorWords(ctx.answerError)} Look at the questions again, then save.`,
          buttons: rv.count ? [B("save-answers", saveLabel(rv.count), { solid: true, widths: SAVE_WIDTHS })] : [] });
      } else if (ctx.changing) {
        strips.push({ key: "ended-changing", tone: "accent", title: was,
          body: "Change the picks, then save: a new Save replaces their Answer lines in the spec. Cancel keeps them as they are.",
          buttons: [B("keep-answers", "Cancel", { quiet: true }), take, save], foot });
      } else if (inSpec.length) {
        // Saved, or sent before the agent ended and never told (the tick's ended outcome, or a reboot): the same.
        const states = answerStates(show);
        const untold = inSpec.some((r) => ["pending", "nobody", "noted"].includes(states.get(Number(r.n))?.state));
        strips.push({ key: "answers-saved", tone: "accent", title: `Your ${plural(inSpec.length, "answer")} ${inSpec.length === 1 ? "is" : "are"} in the spec`,
          body: `${untold && s.agent ? `${agent} had ended before it was told ${inSpec.length === 1 ? "it" : "them"}. ` : ""}Carry on with an agent… starts the spec preset, told they're your choices: it writes them into Clarifications and asks only what's still open.${leftWords}`,
          buttons: [B("change-answers", "Change answers", { tip: "Makes the answered questions take presses again; Save replaces their lines" }), ...(rv.count ? [save] : []), carry(!rv.count)] });
      } else {
        strips.push({ key: "ended-asking", tone: "accent", title: was,
          body: "Pick an option for each question, or take the recommendations. Save answers keeps them in the spec for the agent that carries on; nobody is told now. A question you leave stays open.",
          buttons: [take, save, carry(false)], foot });
      }
    } else {
      // The agent is there: the round is answered here (S1). Take the recommendations only picks; Send answers writes
      // the picks under their questions and tells the agent when its turn ends. Go to <agent> is quiet in the head.
      const rv = ctx.round ?? roundView(show, {}, { there: true });
      const take = B("take-recs", "Take the recommendations", { off: !rv.takeable, tip: rv.takeable ? "Picks each question's recommended option; sends nothing" : "Every recommendation is picked already" });
      // Send keeps its widest label's width, so Take the recommendations never moves as the count changes.
      const send = B("send-answers", sendLabel(rv.count), { solid: true, off: !rv.count, widths: SEND_WIDTHS });
      const pickButtons = rv.pickable ? [take, send] : [];
      const foot = rv.pickable && !rv.count ? "Pick an answer first" : null;
      const left = rv.rows.filter((r) => r.pickable).map((r) => `Q${r.n}`);
      const leftWords = left.length ? `${listWords(left)} ${left.length === 1 ? "stays" : "stay"} open: pick ${left.length === 1 ? "it" : "them"} and send again, or answer later.` : "";
      // The answers in the spec, by what became of telling them (the newest spec-answers line naming each question).
      const states = answerStates(show);
      const inSpec = rv.rows.filter((r) => r.inSpec);
      const by = (st) => inSpec.filter((r) => states.get(Number(r.n))?.state === st);
      const waiting = by("pending"), toldRows = by("told"), untold = inSpec.filter((r) => ["noted", "nobody"].includes(states.get(Number(r.n))?.state));
      const qs = (rows) => listWords(rows.map((r) => `Q${r.n}`));
      if (ctx.answerError) {
        strips.push({ key: "answer-error", tone: "blocked", title: "Your answers weren't saved", body: `${answerErrorWords(ctx.answerError)} Look at the questions again, then send.`,
          buttons: rv.count ? [B("send-answers", sendLabel(rv.count), { solid: true, widths: SEND_WIDTHS })] : [] });
      } else if (waiting.length) {
        strips.push({ key: "answers-waiting", tone: "accent", title: `Your ${plural(waiting.length, "answer")} ${waiting.length === 1 ? "is" : "are"} in the spec; ${agent} hears ${waiting.length === 1 ? "it" : "them"} when its turn ends`,
          body: `${toldRows.length ? `It was told ${qs(toldRows)} already. ` : ""}${leftWords || `They're typed to ${agent} once it's neither working nor asking.`}`, buttons: pickButtons, foot });
      } else if (toldRows.length) {
        const last = toldRows.map((r) => states.get(Number(r.n)).line).sort((a, b) => (Date.parse(a.told_at) || 0) - (Date.parse(b.told_at) || 0)).pop();
        strips.push({ key: "answers-told", tone: "accent", title: `Told ${agent} your answers to ${qs(toldRows)} at ${clock(last.told_at)}`,
          body: `It's writing them into the spec.${left.length ? ` ${listWords(left)} ${left.length === 1 ? "is" : "are"} still open.` : ""}`, buttons: pickButtons, foot });
      } else if (untold.length) {
        // An older outcome: put on the card, or nobody told (an ended agent's now goes to the ended strip: agentEnded).
        const told = states.get(Number(untold[0].n)).line;
        strips.push({ key: "answers-untold", tone: "accent", title: `Your ${plural(untold.length, "answer")} ${untold.length === 1 ? "is" : "are"} in the spec; ${told.to ?? agent} wasn't told`,
          body: `${toldState(told) === "noted" ? `${told.to ?? agent} had ended, so they went on ${told.card}.` : `Nobody was told: ${told.nobody}.`}${left.length ? ` ${leftWords}` : ""}`, buttons: pickButtons, foot });
      } else if (inSpec.length) {
        // Answer lines no told line names (written by hand, or while nobody could be told).
        strips.push({ key: "answers-in-spec", tone: "accent", title: `Your ${plural(inSpec.length, "answer")} ${inSpec.length === 1 ? "is" : "are"} in the spec`,
          body: leftWords || `${agent} reads ${inSpec.length === 1 ? "it" : "them"} there.`, buttons: pickButtons, foot });
      } else if (rv.rows.length) {
        strips.push({ key: "asking", tone: "accent", title: `${agent} is waiting for your answers`,
          body: `Pick an option for each question, or take the recommendations. Send answers keeps them in the spec and types them to ${agent} when its turn ends. A question you leave stays open.`,
          buttons: pickButtons, foot });
      } else {
        strips.push({ key: "asking", tone: "accent", title: `${agent} is shaping this spec in its terminal`,
          body: "Its questions show here when it writes a round into the spec's Open questions.", buttons: [] });
      }
    }
    head.push(openFile);
    if (s.agent && !ended) head.push(B("go-to", `Go to ${agent}`, { quiet: true }));
  } else if (g === "waiting") {
    const waitIds = (s.proposes ?? []).filter(Boolean);
    const declined = (s.decisions ?? []).filter((d) => d.status === "declined").map((d) => d.id);
    // What it can't be accepted without (spec list's missing, spec check's rule): Accept stays off, the reason and Ask
    // for changes beside it.
    const missing = arr(s.missing);
    const lack = missing.length ? `${missing[0].short}: ask for changes` : null;
    if (gStrip) strips.push(gStrip);
    if (lack) {
      strips.push({ key: "missing", tone: "working", title: lack,
        body: `${missing.map((m) => m.why).join(" ")} Accepting it would leave nothing to put on the board or build. Ask for changes tells ${agent} what to add; it proposes the spec again.`,
        buttons: [B("ask", "Ask for changes", { solid: true })] });
    }
    if (waitIds.length) {
      strips.push({ key: "decisions", tone: "accent", title: `Accept or decline ${listWords(waitIds)} first: the slices build on ${waitIds.length === 1 ? "it" : "them"}`,
        body: `Accept spec waits until the decision${waitIds.length === 1 ? "" : "s"} this spec proposes ${waitIds.length === 1 ? "is" : "are"} settled.`,
        buttons: [B("open-decision", `Open ${waitIds[0]}`, { solid: true, arg: waitIds[0] })] });
    } else if (declined.length && !lack) {
      strips.push({ key: "declined", tone: "working", title: `This spec builds on ${listWords(declined)}, which ${declined.length === 1 ? "isn't" : "aren't"} in force`,
        body: `Ask ${agent} for changes, so it revises the spec without ${declined.length === 1 ? "it" : "them"}.`, buttons: [B("ask", "Ask for changes", { solid: true })] });
    }
    head.push(B("decline", "Decline", { tone: "blocked" })); // bordered, in the danger tone, so it's seen
    if (!lack && (!declined.length || waitIds.length)) head.push(B("ask", "Ask for changes", { tip: `Keeps it Proposed; ${agent} is told what to change` }));
    head.push(B("accept", "Accept spec", lack ? { off: true, tip: lack } : waitIds.length ? { off: true, tip: `Accept or decline ${listWords(waitIds)} first` } : { solid: !revising }));
  } else if (g === "branch") {
    if (gStrip) strips.push(gStrip);
    if (noSlicesStrip) strips.push(noSlicesStrip);
    const pr = ctx.pr ?? null;
    const open = pr?.state === "OPEN", merged = pr?.state === "MERGED";
    const tree = Boolean(s.worktree ?? specWorktree(s));
    const title = merged ? `PR #${pr.number} merged` : open ? `Accepted on its branch, PR #${pr.number} open` : pr?.state === "CLOSED" ? `PR #${pr.number} closed, not merged` : "Accepted on its branch, not merged";
    const body = merged ? "Pull main to give it to every agent." : open ? "Agents get it once the pull request merges."
      : tree ? `Agents on main and on other branches don't see it until a pull request brings it in, with the decisions it proposes.`
      : "Its worktree is gone, so a pull request can't be opened from here; Worktrees can make it again.";
    // A spec written by hand into main's checkout and never committed has no branch or worktree to make
    // again: it says what to do instead, with no button.
    if (s.untracked) strips.push({ key: "pr", tone: "accent", title: "In main's checkout, not committed", body: "Commit it on a spec/ branch to open its pull request. Until then only this checkout has it.", buttons: [] });
    else strips.push({ key: "pr", tone: "accent", title, body, buttons: !merged && !open && tree ? [B("open-pr", "Open a pull request…", { solid: true })] : [] });
    head.push(openFile);
    withdraw();
    if (needsBoard(s)) head.push(B("cards", "Add to board", { tip: ADD_TIP }));
    openCard();
    // Build slices waits for the merge: an agent started from main (where builders start) doesn't have the spec yet.
    if (onBoard(s) && !merged) strips.push({ key: "build-later", tone: "accent", title: "Build its slices once its branch is merged",
      body: "Builders start on main, where this spec isn't yet: Build slices shows here when the pull request has merged.", buttons: [] });
  } else if (isBuilt(g)) {
    if (gStrip) strips.push(gStrip);
    // Both say Ask for changes: the one with no slices says more.
    if (noSlicesStrip) strips.push(noSlicesStrip);
    else if (s.changedAfterAccept) strips.push({ key: "changed", tone: "working", title: "Changed since you accepted it",
      body: `The file changed${s.changed_at ? ` ${when(s.changed_at, ctx.now ?? Date.now())}` : ""} without being proposed again, so what you accepted isn't what it says now. Ask for changes to have it proposed again, or open the file to look.`,
      buttons: [B("ask", "Ask for changes", { solid: true })] });
    head.push(openFile);
    withdraw();
    if (needsBoard(s)) head.push(B("cards", "Add to board", { solid: true, tip: ADD_TIP }));
    // Build N slices… (the board's own count, boardplan.js specBuildFor), or Go to the builder while its agent runs.
    const bd = ctx.build;
    // Slices whose builder closed (specBuildFor's stalled): their strip, whose Start again… opens Build slices….
    const stalled = arr(bd?.stalled);
    if (stalled.length) strips.push(stalledStrip(stalled, bd, B, ctx.putBackError ?? null));
    // Put back's refusal once the slices aren't stalled any more (a builder came on meanwhile): its words, on their own.
    else if (ctx.putBackError) strips.push({ key: "put-back-refused", tone: "working", title: "Nothing was put back", body: ctx.putBackError, buttons: [] });
    openCard();
    if (bd?.builder) {
      head.push(B("go-builder", "Go to the builder", { dot: bd.builder.status ?? "unknown", tip: `${bd.builder.name} builds the slices as ${bd.parentId}'s agent` }));
    } else if (bd?.count && !stalled.length) {
      head.push(B("build", bd.label, { solid: true, tip: "Check the slices to build, pick who builds, then start one agent for them" }));
    }
  } else {
    // Those that wait for the person first.
    for (const d of [...askedOf(s), ...openOf(s).filter((x) => !x.waits)]) strips.push(settleStrip(d));
    head.push(openFile);
    // Every declined spec has it, withdrawn or never accepted.
    head.push(B("delete", "Delete…", { quiet: true, ...(s.repo ? { off: true, tip: `It's kept in ${s.repo}: remove it there, on a branch with a pull request` } : { tip: "Moves it to the Trash" }) }));
    if (s.withdrawn_at) head.push(B("spec-back", "Put it back", { ...(s.repo ? { off: true, tip: `It's kept in ${s.repo}: change its status there` } : { tip: "Accepted again, with the decisions that went with it" }) }));
  }
  // One filled button: the first strip's, else the head's.
  let lit = false;
  for (const st of strips) for (const b of st.buttons) { if (b.solid && !lit) lit = true; else b.solid = false; }
  for (const b of head) { if (b.solid && !lit) lit = true; else b.solid = false; }
  return { strips, head, revising };
}
// The strip for slices whose builder closed (a row in flight with no agent on its Terminal: boardplan.js
// specBuildFor's stalled): "S1's builder closed", each row's terminal and branch, and Start again…, which opens the
// spec card's Build slices… with them counted (main.js buildSpec). Off while nothing can be built, or while the
// card's own agent runs (the start dialog starts nothing then: that agent takes the rows over with spec start). Put back
// runs spec unstart for them (main.js putBack): back to the board's first column; its refusal's words (refused) are
// said in the strip, nothing changed.
// stalled: [{ slice, terminal, branch }]; bd: specBuildFor's answer.
export function stalledTitle(ids) {
  return `${listWords(ids)}'s builder${ids.length > 1 ? "s" : ""} closed`;
}
// Why Start again… is off when nothing can be built: each stalled row's own reason, as the plan left it out with it
// (buildfacts.js: "Its row names no repo: set its Repo"), with its slice when there are several.
export function stalledWhyNot(stalled) {
  const rows = arr(stalled), why = rows.filter((x) => x?.reason);
  if (!why.length) return "Nothing can be built just now";
  return `Nothing can be built. ${why.map((x) => (rows.length > 1 ? `${x.slice}: ${x.reason}` : x.reason)).join("; ")}`;
}
// A refused Put back's words are about the build state they were refused in (main.js putBackError, putBackSeen): the
// shown spec's builder, the slices whose builder closed, the card's own agent (specBuildFor's answer). When that
// changes (a builder came on or ended, the slice stalled again) they are old, and go, so they never open a later strip.
export const buildSig = (b) => `${b?.builder ? `${b.builder.terminal}|${b.builder.status}` : ""}|${arr(b?.stalled).map((x) => x.slice).join(",")}|${b?.cardAgent?.terminal ?? ""}`;
// The words to show now. seen: the state they were first drawn in, null until Put back has read the cards again.
export const refusalFor = (words, seen, sig) => (words && (seen == null || seen === sig) ? words : null);
// The tick's clean-up: the words of a spec that isn't the shown one, or whose state changed, are dropped (both maps).
export function pruneRefusals(words, seen, shown, sig) {
  for (const k of Object.keys(words)) if (k !== shown || (seen[k] != null && seen[k] !== sig)) { delete words[k]; delete seen[k]; }
}
export function stalledWho(stalled) {
  const one = stalled.length === 1;
  // Rows one builder had on one branch go together ("t4tz was building S1 and S2 on feat/x").
  const groups = [];
  for (const x of stalled) {
    const k = `${x.terminal ?? ""}|${x.branch ?? ""}`;
    const g = groups.find((y) => y.k === k);
    if (g) g.ids.push(x.slice); else groups.push({ k, terminal: x.terminal ?? null, branch: x.branch ?? null, ids: [x.slice] });
  }
  return groups.map((g) => {
    const what = one ? "it" : listWords(g.ids);
    if (!g.terminal) return `${one ? "Its row names" : `${listWords(g.ids)}'s ${g.ids.length > 1 ? "rows name" : "row names"}`} no terminal${g.branch ? `, on ${g.branch}` : ""}`;
    return `${g.terminal} was building ${what}${g.branch ? ` on ${g.branch}` : `, with no branch on ${g.ids.length > 1 ? "their rows" : "its row"}`}`;
  }).join("; ");
}
function stalledStrip(stalled, bd, B, refused = null) {
  const ids = stalled.map((x) => x.slice);
  const again = bd?.cardAgent
    ? B("start-again", "Start again…", { solid: true, off: true, tip: `${bd.cardAgent.name} in ${bd.cardAgent.terminal} is ${bd.parentId}'s builder now: its spec start takes ${ids.length > 1 ? "them" : "it"} over` })
    : !bd?.count
      ? B("start-again", "Start again…", { solid: true, off: true, tip: stalledWhyNot(stalled) })
      : B("start-again", "Start again…", { solid: true, tip: `Opens Build slices… with ${listWords(ids)} checked: pick another agent to carry on` });
  const first = bd?.firstWords || "the board's first column";
  const back = B("put-back", "Put back", { tip: `${ids.length > 1 ? "Each" : "It"} goes back to ${first}; a branch with work on it stays on its row. Nothing in git changes` });
  return { key: "stalled", tone: refused ? "working" : "accent", title: stalledTitle(ids),
    body: refused ? `Put back didn't run: ${refused}` : `${stalledWho(stalled)}. Start again… picks another agent to carry on from there; Put back returns ${ids.length > 1 ? "them" : "it"} to ${first}.`,
    buttons: [back, again] };
}

// A repo spec on a branch: its worktree, from its file (…/docs/specs/<slug>/spec.md).
export function specWorktree(s) {
  if (s?.checkout !== "worktree") return null;
  const m = /^(.*)\/docs\/specs\/[^/]+\/spec\.md$/.exec(String(s.file ?? ""));
  return m ? m[1] : null;
}

// The three columns. Documents: [{ name, words, warn }].
export function docBoxes(s, show) {
  const names = [...new Set([...(s?.documents ?? []), ...arr(show?.criteria).flatMap((c) => (c.quotes ?? []).map((q) => q.doc))].filter(Boolean))];
  return names.map((name) => {
    const qs = arr(show?.criteria).flatMap((c) => c.quotes ?? []).filter((q) => q.doc === name);
    const st = qs.map(quoteState);
    const n = qs.length, found = st.filter((x) => x === "found").length, goneN = st.filter((x) => x === "gone" || x === "missing").length;
    if (!n) return { name, words: "no quotes yet", warn: false };
    if (st.every((x) => x === "missing")) return { name, words: "isn't there", warn: true };
    if (goneN) return { name, words: `${goneN} of ${plural(n, "quote")} gone`, warn: true };
    if (st.some((x) => x === "unchecked")) return { name, words: "Can't check: not a text file", warn: false };
    return { name, words: `${plural(found, "quote")} found`, warn: false };
  });
}
// Decisions: [{ id, title, note, warn }].
export function decisionBoxes(s) {
  const proposes = new Set(s?.proposes ?? []);
  // A withdrawn spec's own ones have their section (broughtRows).
  return (s?.decisions ?? []).filter((d) => !(s.withdrawn_at && d.own === true)).map((d) => {
    const own = d.own === true || proposes.has(d.id);
    const st = d.status ?? "";
    const note = own ? (st === "accepted" ? "proposed by this spec, accepted" : st === "proposed" ? "proposed by this spec, waiting for you" : `proposed by this spec, ${st}`)
      : st === "accepted" || st === "deferred" ? (s.group === "waiting" ? "builds on it" : "")
      : d.missing || !st ? "isn't there" : `${st}, not in force`;
    return { id: d.id, title: d.title ?? d.id, note, warn: own ? st === "proposed" || st === "declined" || !st : st !== "accepted" && st !== "deferred" };
  });
}
// Slices: [{ id, title, parts: [{ text, warn }], border: "ok" | "work" | "dashed" | "plain" }]. Each slice's row on
// the spec's one card (the head names the card): its repo, status, branch and pull request, then its review answers.
// columns: the board's (boardplan.js boardOf), so a row's column is named as the board heads it; none, statusWords.
// stalled: the ids of the slices whose builder closed (specBuildFor's): "Doing · builder closed".
export function sliceBoxes(show, columns = null, stalled = []) {
  const closed = new Set(arr(stalled).map((x) => String(x).toUpperCase()));
  const colWords = (st) => boardColumnWords(st, columns);
  const card = arr(show?.slices).find((x) => x.card)?.card ?? null;
  return arr(show?.slices).map((sl) => {
    const pr = sl.pr ?? null;
    const done = sl.done === true || sl.merged === true || /^merged$/i.test(String(pr?.words ?? "")) || (!pr && /^done$/i.test(String(sl.cardStatus ?? "")));
    const parts = [];
    if (sl.repo) parts.push({ text: sl.repo });
    if (sl.card && sl.cardStatus) parts.push({ text: colWords(sl.cardStatus) });
    if (closed.has(String(sl.id).toUpperCase())) parts.push({ text: "builder closed", warn: true });
    if (sl.row?.branch) parts.push({ text: sl.row.branch });
    if (pr) parts.push({ text: prPart(pr), warn: /fail|closed/i.test(String(pr.words ?? "")) });
    if ((sl.after ?? []).length && !done) parts.push({ text: `after ${listWords(sl.after)}` });
    if (!sl.card) parts.push({ text: sl.repoWhy ? `can't be built here: ${sl.repoWhy}` : card ? `no row on ${card} yet` : "not on the board yet", warn: Boolean(sl.repoWhy) });
    // A met criterion still waiting for a check by hand (handChecks) says so, in the warn colour.
    const waits = new Set((sl.handChecks ?? []).map(Number));
    for (const [n, v] of Object.entries(sl.answers ?? {})) parts.push(v === "met" && waits.has(Number(n)) ? { text: `AC${n} waits for a check by hand`, warn: true }
      : { text: `AC${n} ${v === "unchecked" ? "not checked" : v}`, warn: v === "differs" || v === "partly" });
    const border = done ? "ok" : pr && !/closed/i.test(String(pr.words ?? "")) ? "work" : !sl.card ? "dashed" : "plain";
    return { id: sl.id, title: `${sl.id} ${sl.what ?? ""}`.trim(), parts, border };
  });
}
// Acceptance criteria: [{ n, text, quotes: [{ text, words, state }], tag, right, warn }].
export function criterionRows(s, show, columns = null) {
  const colWords = (st) => boardColumnWords(st, columns);
  const slices = arr(show?.slices);
  return arr(show?.criteria).map((c) => {
    const answers = [...(c.answers ?? [])].sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
    const a = answers[0] ?? null;
    const sl = slices.find((x) => (x.criteria ?? []).map(Number).includes(Number(c.n))) ?? null;
    let right;
    if (!sl) right = "in no slice";
    else if (s?.group === "waiting" || s?.group === "shaping") right = sl.id;
    else if (a) right = `${sl.id}${a.pr != null ? ` · PR #${a.pr}` : sl.card && sl.cardStatus ? ` · ${colWords(sl.cardStatus)}` : ""}`;
    else if (!sl.card) right = `${sl.id} · not on the board yet`;
    else if (sl.pr) right = `${sl.id} · not reviewed yet`;
    else right = `${sl.id} · ${colWords(sl.cardStatus) || sl.card}`;
    const tag = a ? VERDICT_TAG[a.verdict] ?? null : null;
    // hand: the clauses still to check by hand while the latest is met (states 35, 36), one per
    // line, or null; the view then draws no chip at the right but Checked and It doesn't.
    const clauses = exceptOf({ except: c.checkByHand });
    const hand = a?.verdict === "met" && clauses.length ? clauses : null;
    return { n: c.n, text: c.text ?? "", quotes: (c.quotes ?? []).map((q) => ({ text: q.text, words: quoteWords(q), state: quoteState(q) })),
      tag, tagTone: verdictTone(a?.verdict), said: a?.said ?? null, right, warn: !sl, hand, card: sl?.card ?? null, cardStatus: sl?.cardStatus ?? null, cardBackTo: sl?.cardBackTo ?? null, cardTells: sl?.cardTells, parentBackTo: sl?.parentBackTo ?? null };
  });
}
// A criterion's trail and answers (state 34) and what's left to check by hand (35), from spec show's
// answers (every answer, newest first), trail and checkByHand. answerWho and verdictWords copy
// ws-switcher/specfacts.js' (a mod can't import from another's folder).
const VERDICT_TAG = { met: "Met", partly: "Partly", differs: "Differs", unchecked: "Not checked" };
const verdictTone = (v) => (v === "met" ? "ok" : v === "differs" || v === "partly" ? "warn" : "idle");
// An answer's clauses left to check by hand, as a list (older answers kept one string), and whether
// an answer settles them: the person's own, or one that ran it itself. Copies of specfacts.js'.
export const exceptOf = (r) => [...new Set((Array.isArray(r?.except) ? r.except : typeof r?.except === "string" ? [r.except] : []).map((x) => String(x).replace(/\s+/g, " ").trim()).filter(Boolean))];
export const settlesHand = (r) => r?.verdict === "met" && (r?.me === true || r?.seen === "run");
export function verdictWords(r, hand = null) {
  if (!r) return "";
  const w = VERDICT_TAG[r.verdict] ?? String(r.verdict ?? "");
  const ex = hand ?? exceptOf(r);
  return r.verdict === "met" && ex.length ? `${w}; check by hand: ${ex.join("; ")}` : w;
}
export function answerWho(r) {
  if (!r) return "";
  if (r.me === true) return `you${r.seen === "code" ? ", read the code" : ""}${r.from ? `, from ${r.from}` : ""}`;
  const who = [r.preset, r.by].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(" ");
  const how = { run: "saw it run", report: "a report says it ran", code: "read the code" }[r.seen] ?? null;
  return [who, how].filter(Boolean).join(", ");
}
// What was checked out when it was answered (not the card's own commit): "at 21b0c17",
// "at 21b0c17 + uncommitted", "uncommitted", "".
export const commitWords = (r) => (r?.commit ? `at ${String(r.commit).slice(0, 7)}${r.dirty ? " + uncommitted" : ""}` : r?.dirty ? "uncommitted" : "");
// An answer's facts in a line: "today 10:40 · reviewer fe-review, saw it run · ACM-22 · 21b0c17".
const answerFacts = (r, now) => [when(r.at, now), answerWho(r), r.card, commitWords(r)].filter(Boolean).join(" · ");
// The quiet line under a criterion answered more than once, or null (one answer, or a spec show
// without trails): { key, verdicts: "Partly → Met", folded: "<the latest's facts>", open: "2 answers" }.
export function trailLine(c, specId = "", now = Date.now()) {
  const answers = Array.isArray(c?.answers) ? c.answers : [];
  if (!Array.isArray(c?.trail) || answers.length < 2) return null;
  const trail = c.trail.length ? c.trail : [answers[0].verdict];
  return { key: `${specId}|${c.n}`, verdicts: trail.map((v) => VERDICT_TAG[v] ?? String(v)).join(" → "),
    folded: [answerWho(answers[0]), answers[0].card, commitWords(answers[0]), when(answers[0].at, now)].filter(Boolean).join(" · "),
    open: `${answers.length} answers` };
}
// Unfolded, one row per answer, oldest first: [{ tag, tone, meta, hand (its clauses, or null), said }].
export function trailRows(c, now = Date.now()) {
  if (!trailLine(c)) return [];
  // Oldest first, in the order the trail reads ("Partly → Met"); spec show gives them newest first.
  return [...c.answers].reverse().map((r) => ({ tag: VERDICT_TAG[r.verdict] ?? String(r.verdict ?? ""), tone: verdictTone(r.verdict), meta: answerFacts(r, now),
    hand: r.verdict === "met" && exceptOf(r).length ? exceptOf(r) : null, said: r.said ?? null }));
}
// The criteria section's right words: "4 · 1 met in review", "3".
export function criteriaRight(s, show) {
  const rows = criterionRows(s, show);
  // A row waiting for a check by hand counts once, under "to check by hand", not also as met.
  const met = rows.filter((r) => r.tag === "Met" && !r.hand).length, differs = rows.filter((r) => r.tag === "Differs").length, hand = rows.filter((r) => r.hand).length;
  return [String(rows.length), met ? `${met} met in review` : "", differs ? `${differs} differ${differs === 1 ? "s" : ""}` : "", hand ? `${hand} to check by hand` : ""].filter(Boolean).join(" · ");
}
// The person's answers on a criterion waiting for a check by hand (state 36), through spec review
// --me: Checked (met, seen run: clears all its clauses) and It doesn't (differs, their sentence).
export const HAND_SAID = "Checked by hand in Specs.";
export function handArgs(what, s, n, said = "") {
  if (!s?.id || n == null) return null;
  const at = s.file ? ["--at", s.file] : [];
  if (what === "checked") return ["spec", "review", s.id, String(n), "met", "--me", "--seen", "run", "--said", HAND_SAID, ...at];
  if (what === "differs") return String(said).trim() ? ["spec", "review", s.id, String(n), "differs", "--me", "--said", String(said).trim(), ...at] : null;
  return null;
}
// After It doesn't (round 5): herdr-ws-spec's sent { card, moved, told } with the criterion and when,
// as the told box under the head. null when nothing was sent.
export function sentWords(sent) {
  if (!sent?.card) return null;
  const moved = sent.moved ? ` and moved back to ${sent.moved}` : "";
  const who = sent.agent || "its agent";
  if (sent.error) return { lead: `Not noted on ${sent.card}.`, body: `${sent.error.charAt(0).toUpperCase()}${sent.error.slice(1)}. Your answer is recorded; add it to the card by hand.`, warn: true };
  const parent = sent.parent?.card ? `, and ${sent.parent.card} back to ${sent.parent.moved}` : "";
  return { lead: `Sent to ${sent.card}${sent.at ? ` at ${clock(sent.at)}` : ""}.`,
    body: `${sent.criterion != null ? `AC${sent.criterion} n` : "N"}oted on the card${moved}${parent}; ${sent.told ? `${who} is told once it's free; if it has ended, the note waits on the card for its Start.` : "no agent to tell for sure, so the note waits for the card's Start."}` };
}
// Which criteria wait for a check by hand, and their clauses: their buttons come and go with it (the
// 500 ms guard after a change).
export const handSig = (show) => JSON.stringify(arr(show?.criteria).map((c) => [c.n, exceptOf({ except: c.checkByHand }).length]).filter((x) => x[1]));
// Turn on's "workspace.jsonc has a mistake" (mark: { workspace, parse }), at each read of status:
// the next mark, or null once it's gone. On refuses without saying why, so the first read after it
// notes whether the file didn't parse (parse: null until then). It goes on a read that says Specs is
// on, or, for a file that didn't parse, that it parses again (the next read after the fix).
export function jsoncStep(mark, status) {
  if (!mark || !status) return mark ?? null;
  if (status.workspace && mark.workspace && status.workspace !== mark.workspace) return mark;
  if (status.on === true) return null;
  const broken = /doesn.?t parse/.test(String(status.configError ?? ""));
  if (mark.parse == null) return { ...mark, parse: broken };
  return mark.parse && !broken ? null : mark;
}

// Clarifications as settled rows: [{ q, question, answer }] from lines like "- Q1: Does …? → The card (A)."
export function settledRows(show) {
  const out = [];
  for (const block of arr(show?.clarifications)) for (const raw of block.lines ?? []) {
    const line = String(raw).replace(/^\s*[-*+]\s*/, "").trim();
    if (!line) continue;
    const m = /^\*{0,2}(Q\d+)\*{0,2}[.:)]?\s*(.*)$/.exec(line);
    const rest = m ? m[2] : line;
    const [question, ...ans] = rest.split(/\s*(?:→|->)\s*/);
    out.push({ q: m ? m[1] : null, question: plain(question), answer: ans.length ? plain(ans.join(" → ")) : null, date: block.date ?? null });
  }
  return out;
}
// "6 questions in 2 rounds · none open".
export function shapedRight(show) {
  const n = settledRows(show).length, rounds = (arr(show?.clarifications)).length, open = openCount(show?.open);
  return [`${plural(n, "question")} in ${plural(rounds, "round")}`, open ? `${open} open` : "none open"].join(" · ");
}
// The round waiting: [{ n, text, recommended }].
// The round waiting, one row per question: the headline (question and recommendation), why it matters, and its
// options, each its text with Effect and Cost apart, the recommended one marked. An old one-line entry has no
// why and no options.
// answer: the question's Answer line from Specs ({ letter, note, date }), or null.
export const openRows = (show) => (Array.isArray(show?.open) ? show.open : []).map((q) => ({
  n: q.n, text: plain(q.text ?? ""), recommended: q.recommended ? plain(q.recommended) : null,
  why: q.why ? plain(q.why) : null,
  options: arr(q.options).filter((o) => o && o.letter).map((o) => ({ letter: o.letter, ...optionParts(plain(o.text ?? "")), recommended: Boolean(q.recommendedLetter) && o.letter === q.recommendedLetter })),
  answer: q.answer && typeof q.answer === "object" ? { letter: /^[A-D]$/.test(String(q.answer.letter ?? "")) ? q.answer.letter : null, note: q.answer.note ? String(q.answer.note) : null, date: q.answer.date ?? null } : null,
}));

// --- Answering a round in Specs (spec answer-a-spec-s-questions, S1) ---
// The person's picks, kept per spec by main.js: { [n]: { key, letter, note, noteOpen } } (note: the box's text; key:
// questionKey of the question it was made for, so a number the agent reuses for another question starts empty).

// A question's key: its number, text and options, hashed. Rewritten (another question under that number, options
// reworded or reordered), it's another key.
export function questionKey(q) {
  const s = [q?.n, q?.text ?? "", ...arr(q?.options).map((o) => `${o.letter})${o.text ?? ""}${o.more ? ` ${o.more}` : ""}`)].join("\u0001");
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${q?.n}-${h.toString(36)}`;
}
// A pick made for this question (one with no key is taken as made for it).
const pickFor = (q, p) => (p && (!p.key || p.key === questionKey(q)) ? p : {});

// The round as Specs draws it with the picks. there: the shaping agent is there (only then a row takes a press).
// { rows, count (answers Send would send), picked (questions picked or noted), pickable, answered (questions with an
// Answer line, still open), takeable (questions Take the recommendations would change) }. A row: openRows' row, and
// pick { letter, note, noteOpen }, inSpec (an Answer line is under it), pickable, noteBox (its one-line box shows: a
// question without options always), right { text, tone: "ok" | "accent" | "dim" }, edge (the recommended row's
// surface and accent edge: only while nothing is picked there), options[].picked.
export function roundView(show, picks = {}, { there = true, changing = false } = {}) {
  const rows = openRows(show).map((q) => {
    const p = pickFor(q, picks?.[q.n]);
    const letters = q.options.map((o) => o.letter);
    const inSpec = Boolean(q.answer);
    // changing (Change answers, the agent ended): an answered question takes presses again; a new Save replaces its line.
    const pickable = Boolean(there) && (!inSpec || Boolean(changing));
    const letter = pickable && letters.includes(p.letter) ? p.letter : null;
    const note = pickable ? String(p.note ?? "").replace(/\s+/g, " ").trim() : "";
    const chosen = letter ?? (inSpec && !(pickable && note) ? q.answer.letter : null);
    const right = letter ? { text: `${letter} picked`, tone: "accent" } : note ? { text: "note written", tone: "accent" }
      : inSpec ? { text: `${q.answer.letter ?? "own words"} · in the spec`, tone: "ok" } : { text: "not answered", tone: "dim" };
    const rec = q.options.find((o) => o.recommended)?.letter ?? null;
    return {
      // keeps: an answered question while changing: its Answer line can't be taken back, so a press on its picked row
      // keeps the pick (another letter changes it; Cancel puts back what was saved).
      ...q, key: questionKey(q), pick: { letter, note, noteOpen: Boolean(p.noteOpen) }, inSpec, pickable, keeps: pickable && inSpec, right,
      noteBox: pickable && (!q.options.length || Boolean(p.noteOpen) || Boolean(String(p.note ?? "").length)),
      options: q.options.map((o) => ({ ...o, picked: Boolean(chosen) && o.letter === chosen, edge: o.recommended && !chosen })),
      takes: pickable && rec && letter !== rec ? rec : null,
    };
  });
  const goes = rows.filter((r) => r.pickable && (r.pick.letter || r.pick.note));
  return { rows, count: goes.length, picked: goes.length, pickable: rows.filter((r) => r.pickable).length,
    answered: rows.filter((r) => r.inSpec).length, takeable: rows.filter((r) => r.takes).length };
}

// Take the recommendations: each pickable question's recommended option, when it is one of its options; the others,
// and every note, as they were. Sends nothing.
export function takeRecommendations(picks, view) {
  const out = { ...(picks ?? {}) };
  for (const r of view?.rows ?? []) if (r.takes) out[r.n] = { ...(out[r.n]?.key === r.key ? out[r.n] : {}), key: r.key, letter: r.takes };
  return out;
}
// A press on an option row: picks it; a press on the row already picked takes the pick back, so a question can be
// left open again (after Take the recommendations, or a press by mistake). key: the question's (questionKey).
// keep (a row's `keeps`: an answered question under Change answers): the pick stays, since its Answer line stays.
export function withPick(picks, n, letter, key = null, { keep = false } = {}) {
  const was = picks?.[n] && (!key || !picks[n].key || picks[n].key === key) ? picks[n] : {};
  return { ...(picks ?? {}), [n]: { ...was, ...(key ? { key } : {}), letter: !keep && was.letter === letter ? null : letter } };
}
// The picks kept after the spec was read again: only for questions still open, the same question (its key) and no
// Answer line under it (with one, while changing: Change answers' picks).
export function keptPicks(picks, show, { changing = false } = {}) {
  const open = new Map(openRows(show).filter((q) => !q.answer || changing).map((q) => [String(q.n), questionKey(q)]));
  return Object.fromEntries(Object.entries(picks ?? {}).filter(([n, p]) => open.has(String(n)) && (!p?.key || p.key === open.get(String(n)))));
}
// Change answers (the agent ended): each answered question's Answer line as its pick (letter and note, the note's box
// open), so a new Save sends them again and replaces their lines. Other picks are kept.
export function changePicks(picks, show) {
  const out = { ...(picks ?? {}) };
  for (const q of openRows(show)) if (q.answer) {
    const note = String(q.answer.note ?? "");
    out[q.n] = { key: questionKey(q), letter: q.answer.letter ?? null, note, noteOpen: Boolean(note) };
  }
  return out;
}
// Cancel on Change answers: the picks of answered questions go (their lines stay as they are).
export function unchangedPicks(picks, show) {
  const answered = new Set(openRows(show).filter((q) => q.answer).map((q) => String(q.n)));
  return Object.fromEntries(Object.entries(picks ?? {}).filter(([n]) => !answered.has(String(n))));
}
// Is the shaping agent still there? Its terminal among Herdr's (true/false); not known (null) while Herdr's look has no
// terminal at all (herdr-core away or restarting: nothing is gone then, nothing can be told ended); else what the CLI said.
export function agentThereFrom(agent, terms) {
  if (!agent) return null;
  if (agent.terminal) {
    const list = arr(terms);
    return list.length ? list.some((x) => x?.address === agent.terminal) : null;
  }
  return typeof agent.there === "boolean" ? agent.there : null;
}
// The shaping agent counts as ended (S2): none recorded, its terminal gone (agentThere false, from a look that shows
// terminals: agentThereFrom), or the tick found it gone before it could type the round's answers (the newest
// spec-answers line, for its terminal, ended). Not known (null) is never ended: the answer waits, as Send's does.
export function agentEnded(s, show, agentThere) {
  if (!s?.agent || agentThere === false) return true;
  const last = arr(show?.told).filter((x) => x?.what === "spec-answers").sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0)).pop();
  return Boolean(last?.ended && (!last.terminal || !s.agent.terminal || last.terminal === s.agent.terminal));
}

// Which questions' Answer lines were told, per the newest spec-answers line naming each: n -> { state, line }
// (state: toldState's pending, told, noted or nobody).
export function answerStates(show) {
  const out = new Map();
  const lines = arr(show?.told).filter((x) => x?.what === "spec-answers").sort((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0));
  for (const l of lines) for (const a of arr(l.answers)) if (Number.isInteger(Number(a?.n))) out.set(Number(a.n), { state: toldState(l), line: l });
  return out;
}
// Send answers' arguments: spec answer <id> <n>=<letter>… [--note <n>=…]… --me (--at the file). null with nothing to send.
export function answerArgs(s, view) {
  const goes = (view?.rows ?? []).filter((r) => r.pickable && (r.pick.letter || r.pick.note));
  if (!s?.id || !goes.length) return null;
  return ["spec", "answer", s.id, ...goes.filter((r) => r.pick.letter).map((r) => `${r.n}=${r.pick.letter}`),
    ...goes.filter((r) => r.pick.note).flatMap((r) => ["--note", `${r.n}=${r.pick.note}`]), "--me", ...(s.file ? ["--at", s.file] : [])];
}
// Every label Send answers can show, so the button keeps the widest from the start (AGENTS.md).
export const SEND_WIDTHS = ["Send answers", "Send 99 answers", "Send 99 answers…"];
// Send answers' label: "Send 2 answers", "Send 1 answer", "Send answers" with none.
export const sendLabel = (n) => (n > 0 ? `Send ${n} answer${n === 1 ? "" : "s"}` : "Send answers");
// Save answers (the agent ended): its labels and widths, as Send's.
export const SAVE_WIDTHS = ["Save answers", "Save 99 answers", "Save 99 answers…"];
export const saveLabel = (n) => (n > 0 ? `Save ${n} answer${n === 1 ? "" : "s"}` : "Save answers");
// Save answers' arguments: Send's, with --save (the lines alone, nobody told: nothing in told.jsonl).
export function saveArgs(s, view) {
  const a = answerArgs(s, view);
  return a ? [...a.slice(0, a.indexOf("--me")), "--save", ...a.slice(a.indexOf("--me"))] : null;
}
// The open questions with an Answer line (Carry on tells the agent they're the person's): their numbers.
export const answeredNumbers = (show) => openRows(show).filter((q) => q.answer).map((q) => Number(q.n)).filter(Number.isInteger);
// The words a refused spec answer shows in its red strip: herdr-ws-spec's own.
export const answerErrorWords = (msg) => { const m = String(msg ?? "").trim() || "it gave no answer."; return /^herdr-ws-spec\b/.test(m) ? m : `herdr-ws-spec: ${m}`; };

// An option's text and its "Effect: … Cost: …" tail (from the first of the two), or more null.
export function optionParts(text) {
  const s = String(text ?? "").trim();
  const at = s.search(/(^|\s)(Effect|Cost):/);
  if (at <= 0) return { text: s, more: null };
  return { text: s.slice(0, at).trim(), more: s.slice(at).trim() };
}

// The waiting round's label: the spec's "Round k, sent …" line, else one more than the days of Clarifications.
export const roundLabel = (show) => `round ${show?.openRound?.round ?? arr(show?.clarifications).length + 1}`;

// A section of the spec's text by its heading ("Outcome", "Problem"): its paragraphs.
export function specSection(text, title) {
  const p = textParts(text).find((x) => String(x.title ?? "").toLowerCase() === String(title).toLowerCase());
  return (p?.paras ?? []).filter((x) => !/^<.*>$/.test(String(x.text).trim()));
}

// The box after Add to board (state 30): { lead, body } or null. r: spec cards' JSON ({ card, cardMade, tableMade,
// status, slices, added }) plus at. column: the card's column in words.
export function madeWords(r, { name = "the workspace", column = "" } = {}) {
  if (!r?.card) return null;
  const slices = arr(r.slices), added = arr(r.added);
  const where = column ? ` in ${column}` : "";
  const lead = r.cardMade ? `Made ${r.card} for this spec at ${clock(r.at)}.`
    : r.tableMade ? `Put this spec on ${r.card} at ${clock(r.at)}.`
    : added.length ? `Added ${listWords(added)} to ${r.card} at ${clock(r.at)}.`
    : `${r.card} holds every slice already.`;
  const body = `${r.card} is${where} on ${name}'s board, with a row per slice in its Slices table (${listWords(slices) || "none yet"}).${slices.length ? " Build slices… on it starts one agent for the slices you check." : ""}`;
  return { lead, body: [body, r.note ?? ""].filter(Boolean).join(" ") };
}

// A card's column as the board heads it (ws-board's label() over its columnOf()): a status the board has no column for
// is in its first column. columns: the board's (boardplan.js boardOf), lower case.
export function boardColumnWords(status, columns) {
  const cols = arr(columns).map((c) => String(c).toLowerCase());
  const st = String(status ?? "").trim().toLowerCase();
  return statusWords(cols.length ? (cols.includes(st) ? st : cols[0]) : st);
}
// Open on board: the switcher's command that shows the board with the card lit, no dialog over it (ws-board
// revealfacts.js). Null for a workspace or card id the switcher would refuse.
const PLAIN_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const revealCommand = (ws, card) => (PLAIN_ID.test(String(ws ?? "")) && PLAIN_ID.test(String(card ?? "")) ? `ws-switcher.show/board/${ws}/${card}/reveal` : null);
// The spec's one card once it's on the board: the one the build reads (ctx.build.parentId), else the card spec show
// names for its slices' rows (a spec accepted on its branch, not merged, has no build). Null before Add to board.
export const specCardId = (s, show, build = null) => (onBoard(s) ? build?.parentId ?? arr(show?.slices).find((x) => x?.card)?.card ?? null : null);
// The head's button to the spec's card: "Open ACM-11 · Todo".
export const openCardLabel = (card, column) => `Open ${card}${column ? ` · ${column}` : ""}`;
// The toast after Add to board: { title, body } or null. Its title says what happened, naming the card and its column
// ("Added ACM-11 in Backlog", "Linked group-gift in Todo", "Added S3 to ACM-11 in Todo"); a click shows the card.
export function madeToast(r, column = "") {
  if (!r?.card) return null;
  const where = column ? ` in ${column}` : "";
  const added = arr(r.added);
  const title = r.cardMade ? `Added ${r.card}${where}`
    : r.tableMade ? `Linked ${r.card}${where}`
    : added.length ? `Added ${listWords(added)} to ${r.card}${where}`
    : `${r.card}${where} holds every slice already`;
  const body = r.cardMade ? "A new card for this spec, a row per slice. Click to show it on the board."
    : r.tableMade ? "This spec's slices are rows of that card now. Click to show it on the board."
    : "Click to show it on the board.";
  return { title, body };
}

// The CLI's arguments for a press on a spec (the file it shows).
export function specActionArgs(what, s) {
  const at = s?.file ? ["--at", s.file] : [];
  switch (what) {
    case "accept": return ["spec", "accept", s.id, "--me", ...at];
    case "decline": return ["spec", "decline", s.id, "--me", ...at];
    case "cards": return ["spec", "cards", s.id, "--me", ...at];
    case "spec-back": return ["spec", "put-back", s.id, "--me", ...at];
    default: return null;
  }
}
// A refused spec answer in words (spec accept's waiting, cards' not accepted).
export function specError(json, fallback) {
  if (json?.error === "waiting") {
    const ids = json.ids ?? [];
    return `Accept or decline ${listWords(ids)} first: the slices build on ${ids.length === 1 ? "it" : "them"}.`;
  }
  if (json?.error === "not accepted") return "Accept the spec first: its board card comes from an accepted spec.";
  if (json?.error === "refused") return "herdr-ws-spec refused it: only you answer a spec, from here.";
  return fallback;
}

// What the spec's strips and buttons depend on (the 500 ms guard after a late change).
export function specSig(s, show, ctx = {}) {
  if (!s) return "";
  const last = specToldNow(s, show?.told).pop();
  return JSON.stringify([s.id ?? s.file, s.group, s.status, openOf(s).map(settleSig), s.proposes ?? [], goneQuotes(show).length, noCard(s), openCount(show?.open ?? s.open),
    last ? `${last.what}|${toldState(last)}` : null, ctx.agentThere ?? null, ctx.pr?.state ?? null, Boolean(show),
    // A round answered in Specs: which questions have an Answer line, and whether the agent was told (they move the strip's buttons).
    arr(show?.open).filter((q) => q?.answer).map((q) => q.n).join(","), [...answerStates(show)].map(([n, x]) => `${n}:${x.state}`).join(","),
    agentEnded(s, show, ctx.agentThere ?? null), Boolean(ctx.changing),
    // Build slices…: its count, the builder, the line above the head (they move the head's buttons).
    ctx.build ? [ctx.build.count ?? null, Boolean(ctx.build.builder), ctx.build.parentId ?? null, arr(ctx.build.stalled).map((x) => x.slice), Boolean(ctx.build.cardAgent)] : null, ctx.putBackError ?? null]);
}

// The pull request dialog's props for a spec accepted on its own branch (as prProps for a decision).
export function specPrProps(s, show, workspace, now = Date.now()) {
  const outcome = specSection(show?.text ?? "", "Outcome").find((p) => p.kind === "p")?.text ?? "";
  const slices = arr(show?.slices).map((sl) => `- ${sl.id} ${sl.what ?? ""}${sl.repo ? ` (${sl.repo})` : ""}`.trimEnd());
  const own = (s.decisions ?? []).filter((d) => d.own === true || (s.proposes ?? []).includes(d.id)).map((d) => `${d.id} ${d.title ?? ""}`.trim());
  const from = who(s.proposed_by), by = who(s.accepted_by);
  const people = [from ? `Proposed by ${from.name}` : "", by ? `accepted by ${by.name}${s.accepted_at ? (/^today/.test(when(s.accepted_at, now)) ? " today" : ` on ${when(s.accepted_at, now)}`) : ""}` : ""].filter(Boolean).join(", ");
  const body = ["Records a spec accepted in Herdr.", plain(outcome), slices.length ? `Slices:\n${slices.join("\n")}` : "", own.length ? `Decisions it proposes: ${own.join("; ")}.` : "", people ? `${people}.` : ""].filter(Boolean).join("\n\n");
  const base = s.base ?? "main";
  return { dialog: "pr", root: s.worktree ?? specWorktree(s), on: null, branch: s.branch, base, baseRef: s.baseRef ?? `origin/${base}`, ahead: s.ahead ?? 0, dirty: s.dirty ?? 0,
    workspace, repo: s.repo, title: `Spec ${s.id}: ${s.title}`, body };
}

// --- Docs ---

export const docKey = (d) => d.file ?? `${d.home ?? ""}:${d.name}`;
const quotedOf = (d) => (Array.isArray(d?.quotedBy) ? d.quotedBy : []);
const num = (v) => (Array.isArray(v) ? v.length : Number(v) || 0);
export const docGroup = (d) => (d.missing || quotedOf(d).some((q) => num(q.gone) > 0) ? "gone" : quotedOf(d).length ? "quoted" : "unquoted");
// A document's row: { line, meta, tone }.
export function docRow(d, now = Date.now()) {
  const q = quotedOf(d);
  const titles = q.map((x) => x.title ?? x.spec);
  const n = q.reduce((a, x) => a + num(x.quotes), 0), g = q.reduce((a, x) => a + num(x.gone), 0);
  const notText = d.isText === false;
  const line = d.home ?? "";
  if (g) return { line, meta: `${plural(g, "quote")} gone · ${listWords(titles)}`, tone: "work" };
  if (d.missing) return { line, meta: `${d.why ?? "isn't there"} · quoted by ${listWords(titles)}`, tone: "work" };
  if (q.length) return { line, meta: `${listWords(titles)} · ${notText ? "can't check: not a text file" : `${plural(n, "quote")} found`}`, tone: notText ? "idle" : "ok" };
  return { line, meta: `${d.added_at ?? d.changed_at ? `added ${when(d.added_at ?? d.changed_at, now)}` : "not quoted yet"}${notText ? " · not a text file" : ""}`, tone: "idle" };
}
export const docGroupsOf = (docs, o = {}) => groupItems(docs, DOC_GROUPS, {
  groupOf: docGroup, text: (d) => { const r = docRow(d); return `${d.name} ${r.line} ${r.meta}`; }, ...o,
});
// The document's head line, { mono, rest }: "docs/checkout-prd.md" then "in Acme's own folder · changed 26 Nov".
export function docSub(d, { name = "the workspace", docsDir = null, workspace = null, now = Date.now() } = {}) {
  const folder = String(docsDir ?? "").replace(/\/+$/, "").split("/").pop() || "docs";
  const [path, where] = d.where === "repo" ? [String(d.name).replace(/^[^:]+:/, ""), `in ${d.home}`]
    : d.where === "spec" ? [d.name, "beside its spec"]
    : !d.home || d.home === workspace || d.where === "docs" ? [`${folder}/${d.name}`, `in ${name}'s own folder`] : [d.name, `in ${d.home}`];
  return { mono: path, rest: [where, d.changed_at ? `changed ${when(d.changed_at, now)}` : ""].filter(Boolean).join(" · ") };
}
// A quoting spec's section right words: "2 quotes, both found", "proposed · 1 quote, found", "1 of 2 gone".
export function quotedRight(q, status = null) {
  const n = num(q.quotes), g = num(q.gone);
  const st = status && status !== "accepted" ? `${status} · ` : "";
  if (!n) return `${st}no quotes`;
  if (g) return `${st}${g} of ${plural(n, "quote")} gone`;
  return `${st}${plural(n, "quote")}, ${n === 1 ? "found" : n === 2 ? "both found" : "all found"}`;
}
// The quotes of one document: from docs' quotedBy entry when it lists them, else from a shown spec.
// [{ text, words, state, criterion }].
const quoteLine = (st, n) => `${st === "found" ? "Found" : st === "unchecked" ? "Can't check" : st === "missing" ? "Isn't there" : "No longer in it"} · criterion ${n}`;
export function quotedQuotes(q) {
  return (Array.isArray(q?.quotes) ? q.quotes : []).map((x) => { const st = quoteState(x); return { text: x.text, criterion: x.criterion, state: st, words: quoteLine(st, x.criterion) }; });
}
export function docQuotes(show, name) {
  const out = [];
  for (const c of arr(show?.criteria)) for (const q of c.quotes ?? []) if (q.doc === name) {
    const st = quoteState(q);
    out.push({ text: q.text, criterion: c.n, state: st, words: quoteLine(st, c.n) });
  }
  return out;
}
