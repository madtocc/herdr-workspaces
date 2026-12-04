// boardplan.js: how the board reads its cards and plans a build, as rules `node` can test, so the board
// (ws-board) and Specs (ws-specs) count "Build N slices…" by one rule. ws-specs holds a byte copy, with
// copies of the files this imports (buildfacts.js, parentfacts.js, idfacts.js); the sync script checks them.
// It imports only those and slicetable.js (a spec card's Slices table); `home` is passed in where a path needs it.
//
// - cardFromText(): a card file as the board reads it (front matter `key: value` lines and a body).
// - boardOf(): a workspace's columns, prefix, agent and start and finish columns.
// - agentOf(): whether a card's agent is live, as the card shows it.
// - planOf(): the build plan for a parent card (buildfacts.js buildPlan), fed every card and the agents.
// - specBuild(): for a spec, the card its slice cards sit under, and what Build slices would do there.

import { buildPlan, buildKindOf, repoOfPlace, mainSpecOf } from "./buildfacts.js";
import { isSliceCard } from "./parentfacts.js";
import { sliceRows, terminalFits } from "./slicetable.js";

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

// --- task files: front matter (simple `key: value` lines) and a markdown body ---

export function split(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n?---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!m) return { head: [], body: text };
  return { head: m[1] ? m[1].split(/\r?\n/) : [], body: text.slice(m[0].length) };
}

export function unquote(raw) {
  const v = raw.trim();
  if (v.startsWith('"')) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
  if (v.startsWith("'")) return v.slice(1, v.endsWith("'") ? -1 : undefined).replace(/''/g, "'");
  const hash = v.search(/\s#/);
  return (hash >= 0 ? v.slice(0, hash) : v).trim();
}

export function field(head, key) {
  const line = head.find((l) => l.startsWith(`${key}:`));
  return line === undefined ? null : unquote(line.slice(key.length + 1));
}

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
    slice: field(head, "slice"),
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

// A row's agent on a spec card (its Terminal cell): live while that terminal is an agent's or a live terminal, as
// the card shows it, and made on or before the row's Started day (slicetable.js terminalFits, herdr-ws-spec's rule
// too: an address handed to another terminal later isn't the row's). { live, status, name, terminal }, or null.
export function rowAgentOf(terminal, ag, tm, started = null) {
  const t = String(terminal ?? "").trim();
  if (!t) return null;
  const rec = (tm ?? []).find((x) => x.address === t);
  if (rec && !terminalFits(started, rec.created_ms)) return { live: false, terminal: t };
  const a = (ag ?? []).find((x) => x.address === t);
  if (a) return { live: true, status: a.status, name: a.program?.name ?? "Agent", terminal: t };
  if (rec && rec.state === "live") return { live: true, status: null, name: rec.program?.name ?? "Terminal", terminal: t };
  return { live: false, terminal: t };
}

// --- the plan ---

// Build slices… (buildfacts.js): the plan for a parent card, from every card on the board and the agents
// running now. The card's button, the start dialog and Specs all read it, so their counts can't disagree.
// info: the spec as read (specInfoFrom), or null. extra: another kind and what it takes.
export function planOf(def, parent, tasks, info, ag, tm, extra = {}, home = "") {
  const b = boardOf(def);
  const folders = folderChoices(def).flatMap((f) => [f, realOf(def, f)]).filter(Boolean);
  return buildPlan({
    kind: buildKindOf(parent, tasks) ?? "", ...extra, parent, cards: tasks, columns: b.columns, finish: b.finish, info, workspace: def.name,
    // A spec card's row (buildfacts.js rowKids): its Terminal cell's agent, and its repo by name among the folders.
    agentOf: (c) => { const a = c.row ? rowAgentOf(c.terminal, ag, tm, c.started) : agentOf(c, ag, tm); return a?.live ? a.name : null; },
    repoOf: (c) => (c.row ? (c.repoName ? { name: c.repoName, ok: folders.some((f) => baseOf(f) === c.repoName) } : null) : repoOfPlace(c.folder ? folderPath(def, c.folder, home) : null, folders)),
  });
}

// `herdr-ws-spec spec show --json`'s answer as the plan reads a spec, or null when it isn't one found:
// { state: "found", id, title, file, criteria, slices: [{ id, what, criteria, repo, after, card }] }.
export function specInfoFrom(j) {
  if (!j || typeof j !== "object" || typeof j.id !== "string") return null;
  return {
    state: "found", id: j.id, title: typeof j.title === "string" ? j.title : "", file: typeof j.file === "string" ? j.file : "",
    criteria: (Array.isArray(j.criteria) ? j.criteria : []).filter((c) => c && c.n != null).map((c) => ({ n: Number(c.n), text: String(c.text ?? "").trim() })),
    // repo, after and card: for Build slices… (buildfacts.js), each slice's repo, what it waits for and its card.
    slices: (Array.isArray(j.slices) ? j.slices : []).filter((s) => s && s.id).map((s) => ({
      id: String(s.id), what: String(s.what ?? ""), criteria: (Array.isArray(s.criteria) ? s.criteria : []).map(Number),
      repo: typeof s.repo === "string" ? s.repo : null, after: (Array.isArray(s.after) ? s.after : []).map(String), card: typeof s.card === "string" && s.card ? s.card : null,
    })),
  };
}

const low = (v) => String(v ?? "").trim().toLowerCase();
const baseOf = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();

// For a spec, from `herdr-ws-spec spec cards <id> --plan --adopt --json`, which owns where a spec's slice cards
// sit (Specs and the board's dialog show what it says it would do, never a reading of their own):
// { parentId, parent, makes, adopt, elsewhere, blocked, note, cards, needsCard }, or null for no answer.
// - parentId: the card they sit under, or the id of the one it would make (makes); parent: that card on the board.
// - adopt: slice cards it would put under it; cards: every card, with those shown under parentId, so the plan
//   counts what the build would hold once that's done; needsCard: Build slices first runs spec cards --adopt.
// - blocked: why no card can hold them (the command's note); then nothing is built from Specs.
export function specBuild(answer, cards) {
  if (!answer || typeof answer !== "object" || answer.ok === false || answer.on === false) return null;
  const list = (Array.isArray(cards) ? cards : []).filter((c) => c && typeof c === "object");
  const ids = new Map(list.map((c) => [low(c.id), c]));
  const elsewhere = Array.isArray(answer.elsewhere) ? answer.elsewhere : [];
  const note = typeof answer.note === "string" && answer.note ? answer.note : null;
  if (answer.blocked) return { parentId: null, parent: null, makes: false, adopt: [], elsewhere, blocked: note ?? "No card can hold this spec's slice cards.", note, cards: list, needsCard: false };
  const parentId = answer.parent ? String(answer.parent) : null;
  const makes = Boolean(answer.parentMade);
  const parent = parentId && !makes ? ids.get(low(parentId)) ?? null : null;
  const adopt = (Array.isArray(answer.adopted) ? answer.adopted : []).map(String);
  const put = new Set(adopt.map(low));
  const shown = parentId ? list.map((c) => (put.has(low(c.id)) ? { ...c, parent: parentId } : c)) : list;
  return { parentId, parent, makes, adopt, elsewhere, blocked: null, note, cards: shown, needsCard: makes || adopt.length > 0 };
}

// Whether a parent card offers Build slices… (Build N cards… on a group): when its plan has something left to
// build, in any column. A card in the last column whose spec got a slice since offers it too, on the board and in
// Specs alike, and Start moves it back to the start column with its agent. The board's card and Specs read this.
export const offersBuild = (plan) => Boolean(plan && Number(plan.count) > 0);

// What Build slices… shows under an accepted spec's head in Specs (viewfacts specActions' ctx.build), counted
// as the board's own button counts it: the card the command says the slice cards sit under (or the one it
// would make), planOf for it, and whether its agent runs. { blocked, elsewhere: [] } when no card can hold
// them; { other: { card, spec } } when that card builds another spec (its button is that spec's); null when
// the spec has no slice card on the board or there's no answer yet. spec: { id, title }; info: specInfoFrom.
export function specBuildFor(def, spec, answer, cards, info, ag, tm, home = "") {
  const list = (Array.isArray(cards) ? cards : []).filter((c) => c && typeof c === "object");
  if (!spec?.id || !list.some((c) => isSliceCard(c) && low(c.spec) === low(spec.id))) return null;
  const sb = specBuild(answer, list);
  if (!sb) return null;
  if (sb.blocked) return { blocked: sb.blocked, elsewhere: [] };
  // No card holds them (every slice card under a card that's gone, or one that can't hold them): said, no Build.
  if (!sb.parentId) return sb.elsewhere.length ? { count: 0, builder: null, elsewhere: sb.elsewhere, note: sb.note } : null;
  const parent = sb.parent ?? { id: sb.parentId, title: String(spec.title || spec.id), file: null };
  const main = sb.parent ? mainSpecOf(parent, sb.cards) : "";
  if (main && low(main) !== low(spec.id)) return { other: { card: String(parent.id), spec: main } };
  const live = sb.parent ? agentOf(sb.parent, ag ?? [], tm ?? []) : null;
  const plan = planOf(def, parent, sb.cards, info, ag ?? [], tm ?? [], {}, home);
  return { count: offersBuild(plan) ? plan.count : 0, label: plan.label, builder: live?.live ? { name: live.name, status: live.status, terminal: sb.parent.terminal } : null,
    needsCard: sb.needsCard, makes: sb.makes, puts: sb.adopt.length, parentId: String(parent.id), parentFile: sb.parent?.file ?? null, elsewhere: sb.elsewhere };
}
