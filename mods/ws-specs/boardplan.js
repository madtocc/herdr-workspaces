// boardplan.js: how the board reads its cards and plans a build, as rules `node` can test, so the board
// (ws-board) and Specs (ws-specs) count "Build N slices…" by one rule. ws-specs holds a byte copy, with
// copies of the files this imports (buildfacts.js, parentfacts.js, idfacts.js); the sync script checks them.
// It imports only those, slicetable.js (a spec card's Slices table) and cardfields.js (front matter); `home` is passed in where a path needs it.
//
// - cardFromText(): a card file as the board reads it (front matter `key: value` lines and a body).
// - boardOf(): a workspace's columns, prefix, agent and start and finish columns.
// - agentOf(): whether a card's agent is live, as the card shows it.
// - planOf(): the build plan for a parent card (buildfacts.js buildPlan), fed every card and the agents.
// - specBuildFor(): for a spec in Specs, what Build slices… on its one card would do, and its stalled slices.
// - markGoneBranches(): which stalled slices' branches are gone, asked of git (the host's exec).
// - putBackWords(): what Put back says once it ran (Specs' strip and the board's card menu alike).

import { buildPlan, buildKindOf, repoOfPlace, colLabel, andList } from "./buildfacts.js";
import { sliceRows, terminalFits } from "./slicetable.js";
import { split, unquote, field } from "./cardfields.js";

export const COLUMNS = ["backlog", "todo", "doing", "review", "done"];

// --- the workspace's board settings ---

export function boardOf(def) {
  const b = def?.board && typeof def.board === "object" ? def.board : {};
  const columns = (Array.isArray(b.columns) && b.columns.length ? b.columns : COLUMNS).map((c) => String(c).toLowerCase());
  const pick = (want, fallback) => (columns.includes(String(want ?? "").toLowerCase()) ? String(want).toLowerCase() : fallback);
  return {
    columns,
    prefix: String(b.prefix || (def?.id ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 3) || "T").toUpperCase(),
    agent: String(b.agent || "claude"),
    start: pick(b.start ?? "doing", columns[Math.min(2, columns.length - 1)]),
    finish: pick(b.finish ?? "review", columns[columns.length - 1]),
  };
}

// --- task files: front matter (cardfields.js) and a markdown body ---

export { split, unquote, field };

// A card's decisions: `adrs: [api/ADR-0005, acme/ADR-0001]` (or one id, or ids apart by commas).
export function adrsOf(head) {
  const raw = field(head, "adrs");
  if (!raw) return [];
  return raw.replace(/^\[|\]$/g, "").split(/[\s,]+/).map((x) => x.replace(/^["']|["']$/g, "")).filter(Boolean);
}

// A card's shape: as the task dialog writes it ("first", "skip"), else "" (shapefacts.js normShape).
const shapeOf = (v) => { const s = String(v ?? "").trim().toLowerCase(); return s === "first" || s === "skip" ? s : ""; };

// A card file's text as the board reads it. name: its file name; file: its path. Null for no text.
export function cardFromText(text, name, file) {
  if (typeof text !== "string") return null;
  const { head, body } = split(text);
  const firstLine = body.split("\n").map((l) => l.replace(/^#+\s*/, "").trim()).find(Boolean);
  return {
    file,
    id: field(head, "id") || name.replace(/\.md$/, ""),
    title: field(head, "title") || firstLine || name.replace(/\.md$/, ""),
    status: (field(head, "status") || "").toLowerCase(),
    folder: field(head, "folder"),
    priority: (field(head, "priority") || "").toLowerCase() || null,
    agent: field(head, "agent"),
    terminal: field(head, "terminal"),
    tab: field(head, "tab"),
    worktree: field(head, "worktree"),
    branch: field(head, "branch"),
    pr: field(head, "pr"),
    github: field(head, "github"),
    github_item: field(head, "github_item"),
    adrs: adrsOf(head),
    spec: field(head, "spec"),
    // Its spec, once Delete… took it: no spec: line then, so no other spec's card (nobuildfacts.js cantBuild).
    deletedSpec: field(head, "deleted_spec"),
    slice: field(head, "slice"),
    // Started by the assistant on one of its tasks: "<workspace>/<agent>/<task>#<attempt>" (ws-switcher's assistcard.js).
    assistant: field(head, "assistant") || null,
    parent: field(head, "parent"),
    // A group card (Build together…: tasks/group-<slug>.md, no ticket id): "group"; else null.
    kind: String(field(head, "kind") ?? "").trim().toLowerCase() || null,
    shape: shapeOf(field(head, "shape")),
    // A spec card's Slices table (slicetable.js): its rows, or null with no table.
    rows: sliceRows(text),
    body: body.trim(),
  };
}

// The board's order: priority, then the id's number, then the title. A GROUP card's id has no ticket number (a
// group-small-fixes-2 isn't the second card): it goes after the numbered cards, by its title.
const PRIORITY = { high: 3, medium: 2, low: 1 };
export function sortCards(tasks) {
  const num = (t) => (t.kind === "group" ? Infinity : Number(/(\d+)$/.exec(t.id)?.[1] ?? Infinity));
  return [...tasks].sort((a, b) => (PRIORITY[b.priority] ?? 0) - (PRIORITY[a.priority] ?? 0) || num(a) - num(b) || a.title.localeCompare(b.title));
}

// --- folders and agents ---

// A path with ~ for home, without a trailing slash.
export function expandPath(p, home) {
  const s = String(p ?? "").trim();
  if (!s) return "";
  const full = s === "~" ? home : s.startsWith("~/") ? home + s.slice(1) : s;
  return full.length > 1 ? full.replace(/\/+$/, "") : full;
}
// A card's folder as a full path: the root when it has none.
export function folderPath(def, folder, home) {
  if (!folder) return def.root;
  const e = expandPath(folder, home);
  return e.startsWith("/") ? e : `${def.root}/${e}`;
}
export const folderChoices = (def) => (def.folders.length ? def.folders : def.children.map((c) => `${def.root}/${c}`));

// Where a workspace folder really is when a symlink leads there (the switcher
// resolves roots and folders; macOS's /tmp is /private/tmp). Terminals report that.
export function realOf(def, path) {
  if (def.real?.[path]) return def.real[path];
  const root = def.real?.[def.root];
  return root && path.startsWith(def.root + "/") ? root + path.slice(def.root.length) : null;
}

// What the card shows of its agent: live and its status, or gone. An agent at its
// terminal counts only in the tab Start made (an address can come back for another
// terminal later; a tab's id can't), as the pull request watcher (prs.js) checks it.
// Cards from before `tab:` was recorded go by the tab's name, which Start sets to the id.
export function agentOf(task, ag, tm) {
  if (!task.terminal) return null;
  const a = ag.find((x) => x.address === task.terminal);
  if (a) return (task.tab ? a.tab === task.tab : a.tab_name === task.id) ? { live: true, status: a.status, name: a.program?.name ?? "Agent" } : { live: false };
  const term = tm.find((x) => x.address === task.terminal);
  if (term && term.state === "live") return { live: true, status: null, name: term.program?.name ?? "Terminal" };
  return { live: false };
}

// A row's agent on a spec card (its Terminal cell): live while that terminal is an agent's or a live terminal running
// something other than a shell, as the card shows it, and made on or before the row's Started day (slicetable.js
// terminalFits, herdr-ws-spec's rule too: an address handed to another terminal later isn't the row's). A shell left
// behind can't build: not live (shell: true). { live, status, name, terminal, shell? }, or null.
export function rowAgentOf(terminal, ag, tm, started = null) {
  const t = String(terminal ?? "").trim();
  if (!t) return null;
  const rec = (tm ?? []).find((x) => x.address === t);
  if (rec && !terminalFits(started, rec.created_ms)) return { live: false, terminal: t };
  const a = (ag ?? []).find((x) => x.address === t);
  if (a) return { live: true, status: a.status, name: a.program?.name ?? "Agent", terminal: t };
  if (rec && rec.state === "live" && rec.program?.shell === true) return { live: false, shell: true, terminal: t };
  if (rec && rec.state === "live") return { live: true, status: null, name: rec.program?.name ?? "Terminal", terminal: t };
  return { live: false, terminal: t };
}

// Whether a spec card's row is stalled, as the plan asks it (buildfacts.js stalledOf): nobody on it to build, its
// Terminal empty or not live (rowAgentOf). Only once Herdr has told this view its terminals (tm not empty): before
// that, nothing is said to have closed.
export function rowStalled(row, ag, tm) {
  if (!row?.terminal) return true;
  if (!Array.isArray(tm) || !tm.length) return false;
  return !rowAgentOf(row.terminal, ag, tm, row.started)?.live;
}

// --- the plan ---

// Build slices… (buildfacts.js): the plan for a parent card, from every card on the board and the agents
// running now. The card's button, the start dialog and Specs all read it, so their counts can't disagree.
// info: the spec as read (specInfoFrom), or null. extra: another kind and what it takes.
export function planOf(def, parent, tasks, info, ag, tm, extra = {}, home = "") {
  const b = boardOf(def);
  const folders = folderChoices(def).flatMap((f) => [f, realOf(def, f)]).filter(Boolean);
  return buildPlan({
    kind: buildKindOf(parent, tasks) ?? "", ...extra, parent, cards: tasks, columns: b.columns, finish: b.finish, start: b.start, info, workspace: def.name,
    // A spec card's row (buildfacts.js rowKids): its Terminal cell's agent, and its repo by name among the folders.
    agentOf: (c) => { const a = c.row ? rowAgentOf(c.terminal, ag, tm, c.started) : agentOf(c, ag, tm); return a?.live ? a.name : null; },
    stalledOf: (c) => Boolean(c.row) && rowStalled(c, ag, tm),
    repoOf: (c) => (c.row ? (c.repoName ? { name: c.repoName, ok: folders.some((f) => baseOf(f) === c.repoName) } : null) : repoOfPlace(c.folder ? folderPath(def, c.folder, home) : null, folders)),
  });
}

// Start again…'s message names a stalled row's branch for its new builder to carry on on (buildfacts.js
// stalledWords), unless the branch is gone from the row's repo (deleted since): then the row is marked branchGone and
// it starts as a slice never started does. Looked at in the repo's folder (by its name among the workspace's
// folders), locally and on origin; a folder or a git that can't say leaves the branch named.
// exec: the host's, (cmd, args, { timeout }) -> { code }.
export async function markGoneBranches(def, plan, exec) {
  const rows = (plan?.build ?? []).filter((r) => r.stalled && r.branch && r.repo);
  if (!rows.length) return plan;
  const folders = folderChoices(def).flatMap((f) => [f, realOf(def, f)]).filter(Boolean);
  const missing = async (f, ref) => {
    const r = await exec("git", ["--no-optional-locks", "-C", f, "rev-parse", "--verify", "--quiet", ref], { timeout: 5000 }).catch(() => null);
    return r?.code === 1;
  };
  for (const r of rows) {
    const f = folders.find((x) => baseOf(x) === r.repo);
    if (f && await missing(f, `refs/heads/${r.branch}`) && await missing(f, `refs/remotes/origin/${r.branch}`)) r.branchGone = true;
  }
  return plan;
}

// `herdr-ws-spec spec show --json`'s answer as the plan reads a spec, or null when it isn't one found:
// { state: "found", id, title, file, status, withdrawn_at (nobuildfacts.js cantBuild reads those two), criteria,
// slices: [{ id, what, criteria, repo, after, card }] }.
export function specInfoFrom(j) {
  if (!j || typeof j !== "object" || typeof j.id !== "string") return null;
  return {
    state: "found", id: j.id, title: typeof j.title === "string" ? j.title : "", file: typeof j.file === "string" ? j.file : "",
    status: typeof j.status === "string" ? j.status : null, withdrawn_at: typeof j.withdrawn_at === "string" ? j.withdrawn_at : null,
    criteria: (Array.isArray(j.criteria) ? j.criteria : []).filter((c) => c && c.n != null).map((c) => ({ n: Number(c.n), text: String(c.text ?? "").trim() })),
    // The spec's failure cases (F1… as herdr-ws-spec numbers them): the build message asks the reviewer to answer each.
    failures: (Array.isArray(j.failures) ? j.failures : []).filter((f) => f && f.n != null).map((f) => ({ n: Number(f.n), text: String(f.text ?? "").trim() })),
    // repo, after and card: for Build slices… (buildfacts.js), each slice's repo, what it waits for and its card.
    slices: (Array.isArray(j.slices) ? j.slices : []).filter((s) => s && s.id).map((s) => ({
      id: String(s.id), what: String(s.what ?? ""), criteria: (Array.isArray(s.criteria) ? s.criteria : []).map(Number),
      repo: typeof s.repo === "string" ? s.repo : null, after: (Array.isArray(s.after) ? s.after : []).map(String), card: typeof s.card === "string" && s.card ? s.card : null,
    })),
  };
}

const low = (v) => String(v ?? "").trim().toLowerCase();
const baseOf = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();

// Whether a parent card offers Build slices… (Build N cards… on a group): when its plan has something left to
// build, in any column. A card in the last column whose spec got a slice since offers it too, on the board and in
// Specs alike, and Start moves it back to the start column with its agent. Not while a slice is in flight (its
// row in Doing or Review, or an agent on it: buildfacts.js busy): its builder carries on, or those merge first.
// A stalled slice (its builder closed) isn't in flight, and brings it back even beside one that is: the plan then
// builds only the stalled ones. The board's card and Specs read this.
export const offersBuild = (plan) => Boolean(plan && Number(plan.count) > 0 && (!(plan.busy ?? []).length || (plan.stalled ?? []).length));

// What Build slices… shows under an accepted spec's head in Specs (viewfacts specActions' ctx.build), counted
// as the board's own button counts it: the spec's one card (ADR: a spec is one board card), planOf for it, and
// whether its agent runs. { count, label, builder: { name, status, terminal } | null, parentId, parentFile,
// stalled: [{ slice, title, column, terminal, branch }] (buildfacts.js: rows whose builder closed), cardAgent: the
// card's own live agent { name, terminal } or null (the start dialog starts nothing while it runs), firstWords: the
// board's first column as it heads it (Put back's) }, or
// null while no card holds the spec's rows (Specs shows Add to board then) or nothing is read yet. cardFile: the
// card herdr-ws-spec spec show names for the spec's rows (specfacts.js specCardOf: one rule for which card it is).
// spec: { id, title }; info: specInfoFrom.
export function specBuildFor(def, spec, cardFile, cards, info, ag, tm, home = "") {
  const list = (Array.isArray(cards) ? cards : []).filter((c) => c && typeof c === "object");
  if (!spec?.id || !cardFile) return null;
  const card = list.find((c) => c.file === cardFile) ?? null;
  if (!card || low(card.spec) !== low(spec.id) || !Array.isArray(card.rows) || !card.rows.length) return null;
  // The builder: the card's own agent (Build slices… starts it there), else a live agent on one of its rows
  // (spec start writes the row's Terminal), the first in the table.
  const own = agentOf(card, ag ?? [], tm ?? []);
  const row = own?.live ? null : card.rows.map((r) => rowAgentOf(r?.terminal, ag, tm, r?.started)).find((a) => a?.live) ?? null;
  const builder = own?.live ? { name: own.name, status: own.status, terminal: card.terminal } : row ? { name: row.name, status: row.status, terminal: row.terminal } : null;
  const plan = planOf(def, card, list, info, ag ?? [], tm ?? [], {}, home);
  return { count: offersBuild(plan) ? plan.count : 0, label: plan.label, builder,
    stalled: plan.stalled ?? [], cardAgent: own?.live ? { name: own.name, terminal: card.terminal } : null,
    firstWords: colLabel(boardOf(def).columns[0]),
    parentId: String(card.id), parentFile: card.file ?? null };
}

// What Put back says once it ran (a toast, said once), in Specs and on the board: herdr-ws-spec spec unstart --json's
// answer. The kept branches by name ("feat/workspace-windows kept on S1: 2 commits not on main"), and the cleared
// ones, else that nothing in git changed. { title, body }, or null for no slices.
export function putBackWords(j) {
  const xs = (Array.isArray(j?.slices) ? j.slices : []).filter((x) => x && x.slice);
  if (!xs.length) return null;
  const kept = xs.filter((x) => x.kept && x.branch).map((x) => `${x.branch} kept on ${x.slice}: ${x.why}`);
  const cleared = xs.filter((x) => x.branch && !x.kept).map((x) => `${x.branch} cleared from ${x.slice}: ${x.why}`);
  const said = [...kept, ...cleared];
  return { title: `${andList(xs.map((x) => x.slice))} back to ${colLabel(xs[0].to)}`, body: said.length ? `${said.join(". ")}.` : "Nothing in git changed." };
}
