// buildfacts.js: Build slices… on a parent card, as rules `node` can test (main.js reads the cards and
// draws the button and the start dialog). It imports only parentfacts.js, idfacts.js, startfacts.js, nobuildfacts.js, knobs.js
// and pickfacts.js, which have no imports themselves, and runonfacts.js, which imports knobs.js.
//
// - buildPlan() is the one rule both the card's button ("Build 2 slices…") and the dialog's lists read,
//   so the count on the button is the number of rows the dialog shows under "Builds, in this order".
// - A card is left to build when it is in a column before the board's finish column, no agent is
//   running on it and its repo is one of the workspace's folders. Every other one is left out with its
//   reason in words ("Done already", "In Review already", "claude is running on it", …).
// - A slice that waits for one that can't be built here (left out for its repo, for having no card, or
//   its card under another parent) is left out too, and so is a chain of them. Two cards naming the same
//   slice: the second is left out, naming the first. A card file with odd lines never makes it throw.
// - The order: a slice after the slices it depends on, else the spec's order; a cycle or a slice named
//   that isn't there never hangs it.
// - buildMessage() is the builder's first message, buildSays() the one sentence the dialog shows for
//   it until Show and edit. Slices all in one repo are built the build style that applies (style: the workspace's
//   own, "buildStyle" in its decisions block, else every workspace's, ~/.herdr/settings.jsonc's "specs"): one
//   slice at a time, each reviewed before the ones that wait for it ("slices", the default), or in order on one
//   branch and reviewed together (spec review --batch, then one spec done: "together"); the How's first line names it.
//   In different repos, a branch per repo, side by side.
// - parseBuildPick() and withBuildPick() read and write who was picked, `"build"` in
//   ~/.herdr/settings.jsonc, and what it runs on in place of its own agent, model and effort (runonfacts.js: the run).
// - buildOwn(), nextRun() and overrideArgv() are the Run on picker's rules: what the pick runs by itself, the run
//   after a press, and the command line it starts with.
// - buildSourceFrom() is the one rule for who builds in a workspace and where that pick lives: the Specs
//   gear's Builds cards together row, the start dialog and its Start all ask it (ws-specs holds a byte copy,
//   with startfacts.js, which it imports).
//
// `kind` names what is built:
// - "slices": a spec's slices: the rows of a spec card's Slices table (ADR: a spec is one board card; rowKids), or
//   slice cards under their parent card, the way before it (Build N slices…).
// - "group": the cards under a group card (kind: group), or a parent with no slice card under it (parentfacts.js
//   isSliceCard: spec: and slice:) (Build N cards…). Each card is built on its own branch, side by side; no
//   order, no criteria.
// - "loose": loose cards selected on the board, before their group card exists (Build together…):
//   the group card's name comes from the dialog and its id from the name (groupIdFrom: group-<slug>, never a
//   ticket id); Start makes the card (groupCardText).
// - "picked": a few cards selected under one parent (slices or a group's cards): that parent's plan cut
//   to them, with the slices they wait for added (pickedPlan).

import { isSliceCard } from "./parentfacts.js";
import { startChoices } from "./startfacts.js";
import { cantBuild } from "./nobuildfacts.js";
import * as K from "./knobs.js";
import { presetOwn, effectivePick, nextPick } from "./pickfacts.js";
import { RUN_KEYS, RUN_NAMES, NO_RUN, hasRun, agentKey, readRun, runWords } from "./runonfacts.js";
export { NO_RUN, hasRun, runWords } from "./runonfacts.js";
export { nextIdFrom } from "./idfacts.js";

export const BUILD_KINDS = ["slices", "group", "loose", "picked"];

const low = (s) => String(s ?? "").trim().toLowerCase();
// A column's name as the board writes it ("todo" → "Todo", "in-progress" → "In progress").
export const colLabel = (c) => { const s = String(c ?? ""); return s.charAt(0).toUpperCase() + s.slice(1).replace(/[-_]+/g, " "); };
const baseName = (p) => String(p ?? "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();
export const andList = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
// Why a left-out slice is never built in this build: what waits for it is left out too.
const NEVER = new Set(["repo", "nocard", "elsewhere", "waits"]);
const byCardId = (a, b) => String(a?.id ?? "").localeCompare(String(b?.id ?? ""), undefined, { numeric: true, sensitivity: "base" });
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// "S1 2 10": a slice id's number for sorting, the id itself otherwise.
const byOrder = (a, b) => (a.order - b.order) || String(a.slice).localeCompare(String(b.slice), undefined, { numeric: true, sensitivity: "base" });

// --- What a slice card says itself (Specs off, or the spec couldn't be read) ---

// The numbers under "Criteria:" in a slice card's text (herdr-ws-spec spec cards writes "1. …" lines).
export function cardCriteria(body) {
  const lines = String(body ?? "").split(/\r?\n/);
  const at = lines.findIndex((l) => /^\s*criteria:\s*$/i.test(l));
  if (at < 0) return [];
  const out = [];
  for (const l of lines.slice(at + 1)) {
    const m = /^\s*(\d+)\.\s/.exec(l);
    if (m) out.push(Number(m[1]));
    else if (l.trim()) break;
  }
  return out;
}

// The slices a slice card's "Depends on: S1 (ACM-21), S2 (no card yet)." line names.
export function cardAfter(body) {
  const m = /^\s*depends on:\s*(.+?)\s*$/im.exec(String(body ?? ""));
  if (!m) return [];
  return m[1].replace(/\.$/, "").split(/,\s*/).map((x) => x.replace(/\s*\(.*\)\s*$/, "").trim()).filter(Boolean);
}

// --- The plan ---

// What a parent card's cards are built as: "slices" when one of them is a slice card (`spec:` and `slice:`,
// parentfacts.js isSliceCard), else "group" (a group card's, also when one of its cards was shaped into a
// spec later); null when no card is under it. parentfacts.js isGroup() is the same rule for the board's words.
export function buildKindOf(parent, cards) {
  const pid = low(parent?.id);
  if (!pid) return null;
  // A spec card (spec: and a Slices table): its slices are its table's rows.
  if (Array.isArray(parent?.rows) && parent.rows.length && String(parent.spec ?? "").trim()) return "slices";
  const kids = (cards ?? []).filter((c) => c && low(c.parent) === pid && low(c.id) !== pid);
  if (!kids.length) return null;
  // A group card (kind: group, Build together…'s): its cards, whatever they are.
  if (low(parent?.kind) === "group") return "group";
  return kids.some(isSliceCard) ? "slices" : "group";
}

// The spec a parent's build is for: the one most of the slice cards under it name (ties: the lowest card id's),
// else the one most of its cards name in spec:; "" when none names one. Slice cards count first, so a card
// shaped into another spec later (spec:, no slice:) never takes the build from the real slices. The card's
// button, the dialog and the spec read all use it.
export function mainSpecOf(parent, cards) {
  const pid = low(parent?.id);
  if (!pid) return "";
  const withSpec = (cards ?? []).filter((c) => c && low(c.parent) === pid && low(c.id) !== pid && String(c.spec ?? "").trim());
  const slices = withSpec.filter(isSliceCard);
  const named = (slices.length ? slices : withSpec).sort(byCardId);
  const count = new Map();
  for (const c of named) { const k = low(c.spec); count.set(k, (count.get(k) ?? 0) + 1); }
  let best = null;
  for (const c of named) if (!best || count.get(low(c.spec)) > count.get(low(best.spec))) best = c;
  return best ? String(best.spec).trim() : "";
}

// Everything one build needs, read: { kind, parent, spec, specFile, specTitle, fromSpec, build, out,
// count, label }. build: [{ key, slice, title, card, file, repo, after, criteria }] in the order to build;
// out: [{ key, slice, title, card, file, reason, why, code }] (`reason` for the dialog, `why` for the
// message). key: one per row (the card's id, or the slice's when it has no card), for what the dialog
// remembers about a row. count: build.length, the button's number.
//
// cards: every card on the board ({ id, file, title, status, folder, parent, spec, slice, body }).
// columns, finish, start: the board's. agentOf(card): the name of the agent running on it, or null.
// stalledOf(card): whether a spec card's row (in flight: from the start column up to the finish column) has
// nobody on it any more, its builder closed (boardplan.js planOf: no live agent on its Terminal, or none named);
// such a row isn't in flight (busy), and Build slices… counts it again. Unknown: false, the row stays in flight.
// repoOf(card): { name, ok } (its folder's name; ok: one of the workspace's folders), or null when it
// has no folder. info: the spec as read (shapefacts.js readSpecShow; state "found" to use it).
// workspace: its name, for the reasons.
//
// kind "group" and "loose" (cardsPlan): one row per card, in id order. "loose" also takes `picked` (the
// selected cards' files) and its parent is the group card to be made ({ id: the next id, title: the
// name, file }). kind "picked" takes `picked` and the parent the selected cards are under.
export function buildPlan(args = {}) {
  const { kind = "slices", parent } = args ?? {};
  if (!BUILD_KINDS.includes(kind) || !parent) return emptyPlan(kind, parent);
  if (kind === "group" || kind === "loose") return cardsPlan(args);
  if (kind === "picked") return pickedPlan(args);
  return slicesPlan(args);
}

// A spec card's slices as the plan reads cards (ADR: a spec is one board card, its slices are rows of its Slices
// table): one stand-in per row ({ row: true, id and file: the card's, slice, title, status, terminal, repoName }),
// and one per slice of the spec (info) that has no row yet, in the board's first column (spec start writes its row).
function rowKids(parent, info, columns) {
  const spec = String(parent.spec ?? "").trim();
  const kid = (r, s) => ({ row: true, id: String(parent.id), file: parent.file ?? null, parent: String(parent.id), spec, slice: String(r?.slice ?? s?.id ?? ""),
    title: String(r?.title || s?.what || r?.slice || s?.id || ""), status: low(r?.status) || String(columns[0] ?? ""), terminal: String(r?.terminal ?? "").trim() || null, started: String(r?.started ?? "").trim() || null,
    branch: String(r?.branch ?? "").trim() || null,
    repoName: String(r?.repo || s?.repo || "").trim() || null, body: "" });
  const rows = parent.rows ?? [];
  const out = rows.map((r) => kid(r, (info?.slices ?? []).find((s) => low(s.id) === low(r.slice))));
  for (const s of info?.state === "found" && (!parent.spec || low(info.id) === low(parent.spec)) ? info.slices ?? [] : []) {
    if (!rows.some((r) => low(r.slice) === low(s.id))) out.push(kid(null, s));
  }
  return out;
}

function slicesPlan({ kind = "slices", parent, cards: given = [], columns = [], finish = null, start = null, agentOf = () => null, stalledOf = () => false, repoOf = () => null, info = null, workspace = "" } = {}) {
  const cards = (given ?? []).filter((c) => c && typeof c === "object");
  const pid = low(parent.id);
  // A spec card: its rows; else the cards under it (slice cards, the way before).
  const byRows = Array.isArray(parent.rows) && parent.rows.length > 0 && Boolean(String(parent.spec ?? "").trim());
  const under = byRows ? rowKids(parent, info, columns) : cards.filter((c) => low(c.parent) === pid && low(c.id) !== pid);
  // One spec per build: the one most of the cards under the parent name. A card of another spec is
  // another spec's slice (its S1 isn't this one's S1): left out, to be built from Specs or its own Start.
  const specId = (byRows ? "" : mainSpecOf(parent, cards)) || String(parent.spec ?? "").trim();
  const kids = under.filter((k) => !String(k.spec ?? "").trim() || low(k.spec) === low(specId));
  const others = under.filter((k) => !kids.includes(k));
  const fromSpec = info?.state === "found" && (!specId || low(info.id) === low(specId));
  const cols = columns.map(low);
  const last = cols[cols.length - 1];
  const fin = cols.includes(low(finish)) ? cols.indexOf(low(finish)) : cols.length - 1;
  const colOf = (c) => (cols.includes(low(c.status)) ? low(c.status) : cols[0]);
  // In flight from the start column on (without one, from the finish column on: Review).
  const from = cols.includes(low(start)) ? cols.indexOf(low(start)) : fin;

  // One entry per slice: the spec's slices in its order (with their card when it has one), then any
  // card under the parent the spec doesn't name.
  const entries = [];
  const used = new Set();
  if (fromSpec) {
    (info.slices ?? []).forEach((s, i) => {
      // The card the spec names first, else the lowest id naming the slice (a second one is left out below).
      const named = kids.filter((k) => low(k.slice) === low(s.id)).sort(byCardId);
      // (A spec card's rows all carry its id: the row is the slice's.)
      const card = (s.card && !byRows ? kids.find((k) => low(k.id) === low(s.card)) : null) ?? named[0] ?? null;
      if (card) used.add(card);
      const elsewhere = !card && s.card && !byRows ? cards.find((c) => low(c.id) === low(s.card)) ?? null : null;
      entries.push({ slice: String(s.id), title: card ? card.title : s.what || s.id, card, elsewhere, repo: s.repo ?? null, after: (s.after ?? []).map(String), criteria: (s.criteria ?? []).map(Number), order: i });
    });
  }
  const sliceNum = (k) => Number(/(\d+)\s*$/.exec(String(k.slice ?? ""))?.[1] ?? NaN);
  const rest = kids.filter((k) => !used.has(k)).sort((a, b) => (sliceNum(a) - sliceNum(b)) || byCardId(a, b));
  for (const k of rest) {
    const own = String(k.slice ?? "").trim() || String(k.id ?? "").trim() || "?";
    entries.push({ slice: own, title: String(k.title ?? ""), card: k, elsewhere: null, repo: null, after: cardAfter(k.body), criteria: cardCriteria(k.body), order: 1000 + entries.length });
  }
  for (const k of [...others].sort(byCardId)) {
    const own = String(k.slice ?? "").trim() || String(k.id ?? "").trim() || "?";
    entries.push({ slice: own, title: String(k.title ?? ""), card: k, elsewhere: null, repo: null, after: [], criteria: cardCriteria(k.body), order: 2000 + entries.length, other: String(k.spec).trim() });
  }

  const build = [], out = [];
  const first = new Map(); // slice → the card that has it
  for (const e of entries) {
    const card = e.card;
    // A row's key: its card's file (two files can carry one id), else the slice's (a spec card's rows: the slice's).
    const base = { key: card && !card.row ? `file:${card.file ?? low(card.id)}` : `slice:${low(e.slice)}`, slice: e.slice, title: e.title, card: card ? String(card.id ?? "") : null, file: card?.file ?? null, after: e.after, criteria: e.criteria, order: e.order };
    if (e.other) {
      out.push({ ...base, code: "otherspec", reason: `A slice of ${e.other}: build it from Specs or with its own Start`, why: `it's a slice of ${e.other}, another spec` });
      continue;
    }
    if (card) {
      const had = first.get(low(e.slice));
      if (had) {
        // A copy of a card file keeps its id: then the reason names the file.
        const same = low(had.id) === low(card.id);
        const name = baseName(card.file) || String(card.id ?? "");
        out.push({ ...base, code: "same",
          reason: same ? `${name} has ${had.id}'s id and slice` : `${had.id} is ${e.slice} already: this card names the same slice`,
          why: same ? `${name} has ${had.id}'s id and slice` : `${had.id} is ${e.slice} already; this card names the same slice` });
        continue;
      }
      first.set(low(e.slice), card);
    }
    if (!card) {
      const code = e.elsewhere ? "elsewhere" : "nocard";
      out.push({ ...base, code, reason: code === "nocard" ? "No card: Create slice cards in Specs makes it" : `Its card, ${e.elsewhere.id}, isn't under ${parent.id}`, why: code === "nocard" ? "it has no card yet" : `its card, ${e.elsewhere.id}, isn't under ${parent.id}` });
      continue;
    }
    const col = colOf(card), at = cols.indexOf(col);
    const repo = repoOf(card);
    const repoName = repo?.name ?? (e.repo || null);
    const entry = { ...base, repo: repoName, column: col };
    if (cols.length && at >= fin) {
      if (col === last) { out.push({ ...entry, code: "done", reason: "Done already", why: "done already" }); continue; }
      out.push({ ...entry, code: "finished", reason: `In ${colLabel(col)} already`, why: `in ${colLabel(col)} already` });
      continue;
    }
    const agent = agentOf(card);
    if (agent) { out.push({ ...entry, code: "agent", agent, reason: `${agent} is running on it`, why: `${agent} is running on it` }); continue; }
    // A row started and short of the finish column whose builder closed: stalled, with its Terminal and Branch, so
    // Start again… names the branch to carry on on.
    if (card.row && at >= from && at < fin && stalledOf(card)) Object.assign(entry, { stalled: true, terminal: card.terminal ?? null, branch: card.branch ?? null });
    if (!repo) {
      if (card.row) { out.push({ ...entry, code: "repo", reason: "Its row names no repo: set its Repo", why: "its row names no repo" }); continue; }
      out.push({ ...entry, code: "repo", reason: "Its card has no folder: set it to the slice's repo", why: "its card has no folder, so its repo isn't known" }); continue;
    }
    if (!repo.ok) { out.push({ ...entry, code: "repo", reason: `Its repo, ${repo.name}, isn't one of ${workspace}'s folders`, why: `its repo, ${repo.name}, isn't one of ${workspace}'s folders` }); continue; }
    build.push(entry);
  }
  // A slice waiting for one that can't be built here never starts: left out too, and the slices waiting
  // for it after it (a chain), each naming the first slice it waits for that isn't built here.
  // Read from the cards alone (no spec), a slice named in a "Depends on" that no card here carries has
  // no card under the parent either: never built here. With the spec read, such a name isn't in the spec.
  const never = new Map(out.filter((o) => NEVER.has(o.code)).map((o) => [low(o.slice), "here"]));
  if (!fromSpec) {
    const carried = new Set(entries.filter((e) => !e.other).map((e) => low(e.slice)));
    for (const e of entries) for (const a of e.after) if (!carried.has(low(a))) never.set(low(a), "nocard");
  }
  for (let moved = true; moved;) {
    moved = false;
    for (let i = 0; i < build.length; i++) {
      const w = build[i].after.find((a) => never.has(low(a)));
      if (!w) continue;
      const [b] = build.splice(i--, 1);
      const words = never.get(low(w)) === "nocard" ? `${w}, which has no card under ${parent.id}` : `${w}, which isn't built here`;
      out.push({ ...b, code: "waits", waits: w, reason: `Waits for ${words}`, why: `it waits for ${words}` });
      never.set(low(b.slice), "here");
      moved = true;
    }
  }
  // The slices in flight: an agent on one, or one at or past the board's start column and not in its last (Doing,
  // Review), unless it is stalled (its builder closed). While any is, the parent offers no Build slices…
  // (boardplan.js offersBuild): its builder carries on, or the reviewed ones merge first.
  const busy = [...build, ...out].filter((x) => !x.stalled && (x.code === "agent" || (x.column && cols.indexOf(x.column) >= from && x.column !== last)))
    .sort(byOrder).map((x) => ({ slice: x.slice, column: x.column ?? null, agent: x.agent ?? null }));
  // The stalled slices: Start again… (Specs) and Build slices… (the board) build them again. With another slice
  // still in flight, only they are this build's: the rest is left to that builder, or waits for the merge.
  // A stalled slice that is left out says why (reason: "Its row names no repo: set its Repo"): Start again… says it when off.
  const stalled = [...build, ...out].filter((x) => x.stalled).sort(byOrder)
    .map((x) => ({ slice: x.slice, title: x.title, column: x.column ?? null, terminal: x.terminal ?? null, branch: x.branch ?? null, ...(x.reason ? { reason: x.reason } : {}) }));
  if (busy.length && stalled.length) {
    const names = andList(busy.map((x) => x.slice)), is = busy.length === 1 ? "is" : "are";
    for (let i = 0; i < build.length; i++) {
      if (build[i].stalled) continue;
      const [b] = build.splice(i--, 1);
      out.push({ ...b, code: "inflight", reason: `Not now: ${names} ${is} in flight`, why: `${names} ${is} still in flight, so it isn't this build's` });
    }
  }
  const ordered = buildOrder(build);
  const n = ordered.length;
  return {
    kind, parent: { id: String(parent.id), file: parent.file ?? null, title: parent.title ?? "" },
    spec: specId || (fromSpec ? info.id : ""), specFile: fromSpec ? info.file || null : null,
    specTitle: (fromSpec && info.title) || parent.title || specId,
    // How many failure cases the spec lists (0 when it wasn't read): the message's review asks for an answer to each.
    failures: fromSpec ? (Array.isArray(info.failures) ? info.failures.length : 0) : 0,
    fromSpec, rows: byRows,
    build: ordered, out: out.sort(byOrder), count: n, busy, stalled,
    label: buildLabel(kind, n),
  };
}

function emptyPlan(kind, parent) {
  return { kind, parent: parent ? { id: String(parent.id), file: parent.file ?? null, title: parent.title ?? "" } : null, spec: "", specFile: null, specTitle: parent?.title ?? "", fromSpec: false, build: [], out: [], count: 0, label: "" };
}

// --- Cards built together: a group card's cards, or loose cards selected for a new group ---

// Whether a plan's rows are cards built side by side (a group's), not a spec's slices.
export const isCardsPlan = (plan) => plan?.kind === "group" || plan?.kind === "loose" || (plan?.kind === "picked" && plan?.base === "group");

// A card's shape: line as the board keeps it ("first", "skip" or null).
const shapeFirst = (c) => low(c?.shape) === "first";

function cardsPlan({ kind, parent, cards: given = [], picked = [], columns = [], finish = null, agentOf = () => null, repoOf = () => null, workspace = "" } = {}) {
  const cards = (given ?? []).filter((c) => c && typeof c === "object");
  const pid = low(parent.id);
  const loose = kind === "loose";
  const byFile = new Map(cards.map((c) => [String(c.file ?? ""), c]));
  const ids = new Map(cards.map((c) => [low(c.id), c]));
  // The cards a parent has under it on the board (a card naming one that isn't here has none).
  const kidsOf = (c) => cards.filter((x) => low(x.parent) === low(c.id) && low(x.id) !== low(c.id));
  const list = loose
    ? (picked ?? []).filter((f) => f != null).map((f) => byFile.get(String(f)) ?? { id: baseName(f).replace(/\.md$/i, ""), file: String(f), gone: true })
    : cards.filter((c) => low(c.parent) === pid && low(c.id) !== pid);
  const cols = columns.map(low);
  const last = cols[cols.length - 1];
  const fin = cols.includes(low(finish)) ? cols.indexOf(low(finish)) : cols.length - 1;
  const colOf = (c) => (cols.includes(low(c.status)) ? low(c.status) : cols[0]);
  const build = [], out = [];
  const seen = new Set();
  [...list].sort(byCardId).forEach((c, i) => {
    const file = String(c.file ?? "");
    if (seen.has(file)) return;
    seen.add(file);
    const id = String(c.id ?? "") || baseName(file).replace(/\.md$/i, "") || "?";
    const base = { key: `file:${file || low(id)}`, slice: id, title: String(c.title ?? ""), card: id, file: file || null, after: [], criteria: [], order: i };
    const no = (code, reason, why, extra = {}) => out.push({ ...base, ...extra, code, reason, why });
    let replaces = null; // a loose card's parent: naming a card that isn't on the board
    if (c.gone) return no("gone", "Its card is gone", "its card is gone");
    // The card of a spec that was withdrawn, declined or deleted, or isn't there (c.specInfo: the spec as last read).
    const never = cantBuild(c.specInfo, c);
    if (never) return no("nospec", `${never.short}: it can't be built`, never.said);
    if (loose) {
      const up = String(c.parent ?? "").trim();
      const upCard = up && low(up) !== low(id) ? ids.get(low(up)) : null;
      if (upCard) return no("parent", `It's under ${upCard.id}: build it from ${upCard.id}`, `it's under ${upCard.id}`, { under: String(upCard.id) });
      // Start writes parent: on a card with none, or over one naming a card that isn't on the board (a group card
      // deleted, say): that card is built and its line replaced (main.js makeGroup); the dialog's row says so.
      if (up && low(up) === low(id)) return no("parentline", `Its card says parent: ${up}, its own id: take that line out to group it`, `its card says parent: ${up}, its own id`);
      if (up) replaces = up;
      // A GROUP card isn't grouped again, and a spec card (spec: and a Slices table) builds its own rows.
      if (low(c.kind) === "group") return no("haskids", "It's a group card: use its Build cards…", "it's a group card");
      if (Array.isArray(c.rows) && c.rows.length && String(c.spec ?? "").trim()) return no("haskids", "It holds its slices as rows: use its Build slices…", "it's a spec card, its slices rows of its table");
      // A slice card (spec: and slice:) belongs to its spec; a card shaped into a spec (spec: alone) is a card.
      if (isSliceCard(c)) return no("otherspec", `A slice of ${String(c.spec).trim()}: build it from Specs or with its own Start`, `it's a slice of ${String(c.spec).trim()}`);
      const kids = kidsOf(c);
      if (kids.length) {
        const noun = kids.some(isSliceCard) ? "slices" : "cards";
        return no("haskids", `It has cards under it: use its Build ${noun}…`, "it has cards under it");
      }
    }
    const col = colOf(c), at = cols.indexOf(col);
    const repo = repoOf(c);
    const entry = { ...base, repo: repo?.name ?? null, column: col, folder: c.folder ?? null, branch: taskBranch(c), ...(replaces ? { replaces } : {}) };
    if (cols.length && at >= fin) {
      if (col === last) return no("done", "Done already", "done already", entry);
      return no("finished", `In ${colLabel(col)} already`, `in ${colLabel(col)} already`, entry);
    }
    const agent = agentOf(c);
    if (agent) return no("agent", `${agent} is running on it`, `${agent} is running on it`, { ...entry, agent });
    if (shapeFirst(c)) return no("shape", "Needs a spec first (its card says Shape first)", "it needs a spec first (its card says shape: first)", entry);
    if (!repo) return no("repo", `No folder: set its folder to one of ${workspace}'s repos`, "it has no folder, so its repo isn't known", entry);
    if (!repo.ok) return no("repo", `Its folder, ${repo.name}, isn't one of ${workspace}'s folders: set its folder`, `its folder, ${repo.name}, isn't one of ${workspace}'s folders`, entry);
    build.push(entry);
  });
  const n = build.length;
  return {
    kind, group: true,
    parent: { id: String(parent.id), file: parent.file ?? null, title: String(parent.title ?? "") },
    spec: "", specFile: null, specTitle: String(parent.title ?? ""), fromSpec: false,
    build, out: out.sort(byOrder), count: n,
    // Loose cards have no button (the bar's Build together… opens their dialog); building them needs two.
    label: loose ? "" : buildLabel("group", n),
    least: loose ? 2 : 1,
  };
}

// The cards selected under one parent (kind "picked"): that parent's own plan (buildPlan with the
// parent's kind, `base`), cut to the picked cards. A slice one of them waits for that the parent's plan
// would build is added, its row saying for which ("added: S2 and S3 wait for it"); a picked card the
// parent's plan leaves out is left out with its reason. notIn: the parent's other slices left to build,
// for the hint under the list. args: buildPlan's, with `base` ("slices" or "group") and `picked` (files).
export function pickedPlan(args = {}) {
  const { parent, picked = [], base: wanted } = args;
  const base = wanted === "group" || wanted === "slices" ? wanted : buildKindOf(parent, args.cards) ?? "slices";
  const full = buildPlan({ ...args, kind: base });
  const want = new Set((picked ?? []).map((f) => `file:${f}`));
  const bySlice = new Map(full.build.map((x) => [low(x.slice), x]));
  const chosen = new Map(); // key → row
  for (const x of full.build) if (want.has(x.key)) chosen.set(x.key, { ...x, picked: true });
  // What the chosen ones wait for, as far as the parent's plan builds it: added, saying for which.
  for (let grew = true; grew;) {
    grew = false;
    for (const x of [...chosen.values()]) {
      for (const a of x.after ?? []) {
        const dep = bySlice.get(low(a));
        if (!dep) continue;
        const had = chosen.get(dep.key);
        if (had) { if (!had.picked && !had.addedFor.includes(x.slice)) had.addedFor.push(x.slice); continue; }
        chosen.set(dep.key, { ...dep, picked: false, addedFor: [x.slice] });
        grew = true;
      }
    }
  }
  const build = buildOrder([...chosen.values()]);
  for (const x of build) if (x.addedFor) x.addedFor.sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
  const out = full.out.filter((x) => want.has(x.key));
  // A picked file the parent's plan doesn't know (no longer under it): left out, saying so.
  const known = new Set([...full.build, ...full.out].map((x) => x.key));
  for (const f of picked ?? []) {
    if (known.has(`file:${f}`)) continue;
    const name = baseName(f).replace(/\.md$/i, "");
    out.push({ key: `file:${f}`, slice: name, title: "", card: name, file: f, after: [], criteria: [], order: 3000 + out.length, code: "notunder", reason: `No longer under ${full.parent?.id ?? "its card"}`, why: `it's no longer under ${full.parent?.id ?? "its card"}` });
  }
  const notIn = full.build.filter((x) => !chosen.has(x.key)).map((x) => x.slice);
  return {
    ...full, kind: "picked", base, build, out: out.sort(byOrder), count: build.length, label: "",
    // The parent's own left-outs, for what a row waits for ("after S1, done").
    known: full.out,
    picked: want.size, added: build.filter((x) => !x.picked).map((x) => x.slice), notIn,
    // The parent's own button, as the hint names it.
    fullLabel: base === "group" ? "Build cards…" : "Build slices…",
    least: 1,
  };
}

// --- Checkboxes in Build N slices… (a spec card's slices: all, some, or one) ---
//
// The dialog's state is { on, dropped }: `on`, the row keys the person has checked (every buildable row at
// first), and `dropped`, row key → the slice whose unchecking took it out. What is built is `on` and every
// slice they wait for that this plan builds (added, saying for which), in the plan's own order, so a checked
// set never starts in an order the spec forbids. Unchecking a slice another checked one waits for unchecks
// that one too (the spec's first option: the dependent goes, not the dependency back), and its row says why.

// What the rows a plan builds wait for, among themselves: key → the keys it waits for (directly).
function waitsIn(plan) {
  const bySlice = new Map((plan?.build ?? []).map((x) => [low(x.slice), x.key]));
  return new Map((plan?.build ?? []).map((x) => [x.key, (x.after ?? []).map((a) => bySlice.get(low(a))).filter((k) => k && k !== x.key)]));
}

// The state a dialog opens with: every row it builds checked.
export const checksStart = (plan) => ({ on: (plan?.build ?? []).map((x) => x.key), dropped: {} });

// The state after a press on a row's checkbox (key). A row being built (checked, or added for a checked one)
// goes, with every checked row that waits for it, each remembering which slice took it out; any other row is
// checked, and the slices it waits for come with it (checkedPlan adds them).
export function checksToggle(state, plan, key) {
  const keys = new Set((plan?.build ?? []).map((x) => x.key));
  if (!keys.has(key)) return state;
  const on = new Set((state?.on ?? []).filter((k) => keys.has(k)));
  const dropped = { ...(state?.dropped ?? {}) };
  const built = new Set(checkedPlan(plan, state).build.map((x) => x.key));
  if (!built.has(key)) {
    on.add(key);
    delete dropped[key];
  } else {
    const waits = waitsIn(plan);
    const slice = (plan.build.find((x) => x.key === key) ?? {}).slice;
    // Every row that waits for key, through any chain, goes with it.
    const gone = new Set([key]);
    for (let grew = true; grew;) {
      grew = false;
      for (const [k, ws] of waits) if (!gone.has(k) && ws.some((w) => gone.has(w))) { gone.add(k); grew = true; }
    }
    for (const k of gone) on.delete(k);
    // Every row that leaves with it says which slice took it out: one that waits for it, and one that was only
    // there because a slice that left waited for it.
    const after = new Set(checkedPlan(plan, { on: [...on] }).build.map((x) => x.key));
    for (const k of built) if (k !== key && !after.has(k)) dropped[k] = slice;
    delete dropped[key];
  }
  const next = plan.build.map((x) => x.key).filter((k) => on.has(k));
  // A row being built has no "unchecked with" word left over from before.
  for (const x of checkedPlan(plan, { on: next }).build) delete dropped[x.key];
  return { on: next, dropped };
}

// The state carried over to a plan read again (Start's look again): checks kept for the rows still built, a row
// no longer built forgotten, and a row that can be built now checked (as when the dialog opens), unless it waits,
// through any chain, for a slice the person left unchecked: then it comes unchecked, saying which ("unchecked
// with S2"), so a second Start never builds what they took out.
export function checksKept(state, before, after) {
  const was = new Set((before?.build ?? []).map((x) => x.key));
  const on = new Set(state?.on ?? []);
  const dropped = Object.fromEntries(Object.entries(state?.dropped ?? {}).filter(([k]) => (after?.build ?? []).some((x) => x.key === k)));
  // The rows the person left unchecked: in the plan before and not built by its checks.
  const builtBefore = new Set(before ? checkedPlan(before, state).build.map((x) => x.key) : []);
  const left = new Set([...was].filter((k) => !builtBefore.has(k)));
  const waits = waitsIn(after);
  const sliceOf = new Map((after?.build ?? []).map((x) => [x.key, x.slice]));
  const leftFor = (k) => {
    const seen = new Set();
    const walk = (c) => {
      for (const w of waits.get(c) ?? []) {
        if (seen.has(w)) continue;
        seen.add(w);
        if (left.has(w)) return w;
        const r = walk(w);
        if (r) return r;
      }
      return null;
    };
    return walk(k);
  };
  const keys = (after?.build ?? []).map((x) => x.key);
  const next = keys.filter((k) => {
    if (on.has(k)) return true;
    if (was.has(k)) return false;
    // Named as the press would have: the slice that took the waited-for row out, else that row's own slice.
    const by = leftFor(k);
    if (by) dropped[k] = state?.dropped?.[by] ?? sliceOf.get(by);
    return !by;
  });
  return { on: next, dropped };
}

// The plan the checks leave: { ...plan, build: the checked rows and what they wait for, in the plan's order,
// an added one with addedFor; count; notIn: the slices left unchecked, for the message; checkRows: every row the
// plan builds for the dialog's list, each { ...row, checked, addedFor, droppedBy }; all: the plan's own count;
// picked: how many are checked }. A plan of cards (a group's, loose ones) has no checks: returned as it is.
export function checkedPlan(plan, state) {
  if (!plan || isCardsPlan(plan) || plan.kind === "picked") return plan;
  const waits = waitsIn(plan);
  const want = new Set((state?.on ?? []).filter((k) => waits.has(k)));
  const addedFor = new Map(); // key → the slices that wait for it
  const sliceOf = new Map(plan.build.map((x) => [x.key, x.slice]));
  const visit = (k, forSlice) => {
    for (const w of waits.get(k) ?? []) {
      if (want.has(w)) continue;
      const had = addedFor.get(w);
      if (had) { if (!had.includes(forSlice)) had.push(forSlice); continue; }
      addedFor.set(w, [forSlice]);
      visit(w, forSlice);
    }
  };
  for (const k of want) visit(k, sliceOf.get(k));
  const inBuild = (x) => want.has(x.key) || addedFor.has(x.key);
  const sortIds = (xs) => [...xs].sort((a, b) => String(a).localeCompare(String(b), undefined, { numeric: true }));
  const checkRows = plan.build.map((x) => ({ ...x, checked: inBuild(x), addedFor: addedFor.has(x.key) ? sortIds(addedFor.get(x.key)) : undefined,
    droppedBy: !inBuild(x) ? state?.dropped?.[x.key] ?? null : null }));
  const build = checkRows.filter((x) => x.checked).map(({ checked, droppedBy, ...x }) => x);
  return { ...plan, build, count: build.length, notIn: checkRows.filter((x) => !x.checked).map((x) => x.slice), checkRows, all: plan.count, picked: want.size, checks: true };
}

// An unchecked row's word, when unchecking another slice it waits for took it out: "unchecked with S1".
export const droppedLine = (row) => (row?.droppedBy ? `unchecked with ${row.droppedBy}` : "");

// A picked plan's added row: "added: S2 and S3 wait for it", or "" for a row that was picked.
export function addedLine(row) {
  const f = row?.addedFor ?? [];
  if (!f.length) return "";
  return `added: ${andList(f)} ${f.length === 1 ? "waits" : "wait"} for it`;
}

// The branch the board's Start in worktree cuts for a card (main.js makeWorktree):
// task/<id>-<its title, cut to 40>, lower case.
export function taskBranch(card) {
  const sl = (s) => String(s).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return `task/${String(card?.id ?? "").toLowerCase()}-${sl(String(card?.title ?? "").toLowerCase()).slice(0, 40)}`.replace(/[-.]+$/, "");
}

// The board's next free id (nextIdFrom) is idfacts.js', re-exported above.

// A reason or an error as one line, for a card's notes (an error of several lines would put raw lines, even
// a heading, under the bullet).
export const oneLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

// A front matter value as main.js writes one (quote()): plain where YAML reads it back as the same
// text, else a double-quoted string.
function fmValue(v) {
  const s = String(v);
  return /^[A-Za-z0-9_./~@(][^:#"'{}\[\]\n]*$/.test(s) && !/\s$/.test(s) && !/^(true|false|null|yes|no|on|off|-?[0-9.]+)$/i.test(s)
    ? s : JSON.stringify(s);
}

// A group's name as its card's title: one line, its spaces squeezed, at most 120 characters. "" when blank.
export const groupName = (name) => String(name ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120).trim();

// A group card's id (ADR: loose-card groups have no ticket id): group-<slug>, the name's letters and digits in
// lower case (accents dropped) with - between words, cut to 40; group-cards for a name with none. taken: what the
// tasks folder holds (groupTaken); a taken one gets -2, -3, …, so a group never overwrites another, and never takes
// the id cards of a deleted group still name in parent: (they'd land in the new group).
export function groupIdFrom(name, taken = new Set()) {
  const slug = String(name ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  const base = `group-${slug || "cards"}`;
  const has = (x) => (taken instanceof Set ? taken.has(x) : (taken ?? []).map(low).includes(x));
  if (!has(base)) return base;
  let n = 2;
  while (has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

// What a group's id must step over, lower case: the tasks folder's file names (without .md), and every card's id
// and parent: line. names: the folder's file names; cards: the cards as read ({ id, parent }).
export function groupTaken(names, cards) {
  const out = new Set();
  for (const n of Array.isArray(names) ? names : []) if (/\.md$/i.test(String(n))) out.add(low(String(n).replace(/\.md$/i, "")));
  for (const c of Array.isArray(cards) ? cards : []) for (const v of [c?.id, c?.parent]) if (low(v)) out.add(low(v));
  return out;
}

// The group card Build together… makes (tasks/<id>.md): its id, kind: group, the name as its title, in the start
// column, made today, and a line naming the cards under it. cards: [{ id }]. No ticket id is used up.
export function groupCardText({ id, name, status, created, cards = [] } = {}) {
  const lines = ["---", `id: ${fmValue(id)}`, "kind: group", `title: ${fmValue(groupName(name) || id)}`, `status: ${fmValue(status)}`];
  if (created) lines.push(`created: ${fmValue(created)}`);
  lines.push("---", `Cards built together: ${cards.map((c) => String(c.id)).join(", ")}.`, "", "## Notes");
  return `${lines.join("\n")}\n`;
}

// A card's text with a line added under its "## Notes" heading (made at the end when it has none).
export function withNoteLine(text, line) {
  const s = String(text ?? "").replace(/\s+$/, "");
  const bullet = `- ${String(line).trim()}`;
  const lines = s.split("\n");
  const at = lines.findIndex((l) => /^##\s+notes\s*$/i.test(l.trim()));
  if (at < 0) return `${s}\n\n## Notes\n\n${bullet}\n`;
  // The end of the Notes section: the next heading of the same or a higher level, else the end.
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++) if (/^#{1,2}\s/.test(lines[i])) { end = i; break; }
  while (end > at + 1 && !lines[end - 1].trim()) end--;
  lines.splice(end, 0, ...(end === at + 1 ? ["", bullet] : [bullet]));
  return `${lines.join("\n")}\n`;
}

// The id the dialog showed, made into the one that was really made, in a message the person edited
// (the whole id only: ACM-41 isn't ACM-410).
export function swapId(text, shown, made) {
  if (!shown || !made || shown === made) return String(text ?? "");
  const esc = String(shown).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // A group id (group-small) must not match inside a longer one (group-small-fixes): a - after it counts as more id.
  const after = /^group-/i.test(String(shown)) ? "(?![0-9A-Za-z-])" : "(?![0-9A-Za-z])";
  return String(text ?? "").replace(new RegExp(`(?<![A-Za-z0-9-])${esc}${after}`, "g"), made);
}

// The slices to build in order: each after the ones it depends on (among those built here), else in
// the spec's order. A cycle is broken where it is met (the rest keep the spec's order), and a
// dependency that isn't in this build doesn't hold anything back.
export function buildOrder(list) {
  const items = [...(list ?? [])].sort(byOrder);
  const ids = new Set(items.map((x) => low(x.slice)));
  // Placed: the entries themselves (two entries may carry one slice id), and the slice ids placed so far.
  const placed = new Set(), done = new Set(), out = [];
  while (out.length < items.length) {
    const left = items.filter((x) => !placed.has(x));
    const next = left.find((x) => (x.after ?? []).every((a) => !ids.has(low(a)) || done.has(low(a)) || low(a) === low(x.slice)));
    // Only a cycle leaves nothing ready: take the first left, in the spec's order.
    const pick = next ?? left[0];
    placed.add(pick);
    done.add(low(pick.slice));
    out.push(pick);
  }
  return out;
}

// The button's words: "Build 2 slices…", "Build 1 slice…", "Build 3 cards…" (a group's); "" when
// nothing is left to build.
export function buildLabel(kind, n) {
  if (!(n > 0)) return "";
  return kind === "group" ? `Build ${plural(n, "card", "cards")}…` : `Build ${plural(n, "slice", "slices")}…`;
}

// A row's second line in "Builds, in this order": "ACM-22 · web · after S1, done · criteria 3, 4".
// What a slice waits for that isn't built here says where it stands.
export function buildRowLine(row, plan) {
  // A card built on its own (a group's): its repo, as the card's folder chip says it, and the stale parent: Start replaces.
  if (isCardsPlan(plan)) return [row.repo, row.replaces ? `replaces parent: ${row.replaces}, not on the board` : null].filter(Boolean).join(" · ");
  const inBuild = new Set(plan.build.map((x) => low(x.slice)));
  const after = row.after.map((a) => {
    if (inBuild.has(low(a))) return a;
    const o = (plan.known ?? plan.out).find((x) => low(x.slice) === low(a));
    // Unchecked in the dialog (checkedPlan): buildable, but not in this build.
    if (!o && (plan.notIn ?? []).some((x) => low(x) === low(a)) && plan.checks) return `${a}, unchecked`;
    if (!o) return `${a}, not in the spec`;
    const word = o.code === "done" ? "done" : o.code === "finished" ? low(o.reason).replace(/ already$/, "") : o.code === "agent" ? "being built" : o.code === "inflight" ? "not now" : "not built here";
    return `${a}, ${word}`;
  });
  // A spec card's rows all carry its id: the dialog's head names it once.
  return [plan.rows ? "" : row.card, row.repo, after.length ? `after ${after.join("; ")}` : "", row.criteria.length ? `${row.criteria.length === 1 ? "criterion" : "criteria"} ${row.criteria.join(", ")}` : ""].filter(Boolean).join(" · ");
}

// What the label at the right of "Builds, in this order" says about how they run: one after the other
// in one repo, side by side in different ones, or in steps ("S1 first; then S2 and S3 in web").
export function orderNote(plan) {
  const rows = plan.build;
  if (rows.length < 2) return "";
  if (isCardsPlan(plan)) return "side by side, each on its own branch";
  // Steps: each slice one step after the latest of the slices it waits for here.
  const step = new Map();
  for (const r of rows) step.set(low(r.slice), Math.max(0, ...r.after.map((a) => (step.has(low(a)) ? step.get(low(a)) + 1 : 0))));
  const steps = [];
  for (const r of rows) (steps[step.get(low(r.slice))] ??= []).push(r);
  const repos = (xs) => [...new Set(xs.map((x) => x.repo).filter(Boolean))];
  const part = (xs) => {
    const ids = andList(xs.map((x) => x.slice)), rs = repos(xs);
    if (xs.length === 1) return ids;
    if (rs.length === 1) return `${ids} in ${rs[0]}`;
    return `${ids} side by side`;
  };
  if (steps.length === 1) {
    const rs = repos(rows);
    if (rs.length === 1) return `${andList(rows.map((x) => x.slice))} are ${rows.length === 2 ? "both" : "all"} in ${rs[0]}, so one after the other`;
    return "side by side where their repos differ";
  }
  return steps.filter(Boolean).map((xs, i) => (i === 0 ? `${part(xs)} first` : `then ${part(xs)}`)).join("; ");
}

// --- The first message ---

export const tildeOf = (p, home) => (home && p && String(p).startsWith(home + "/") ? `~${String(p).slice(home.length)}` : p ?? "");
// A slice card's file as the message names it: tasks/ACM-22.md, the card's own folder being beside the
// parent's (always, on one board).
const shortFile = (file) => { const parts = String(file ?? "").split(/[\\/]/); return parts.length >= 2 ? parts.slice(-2).join("/") : String(file ?? ""); };

// A stalled row's words in the message's list (its builder closed): the branch its new builder carries on on, so its
// spec start from there takes the row over; with no branch on its row, or that branch gone (r.branchGone: the board
// looked when the dialog read the plan), it starts as a slice never started does.
function stalledWords(r) {
  if (!r?.stalled) return "";
  const was = r.terminal ? ` (it was in ${r.terminal})` : "";
  if (r.branch && !r.branchGone) return `. Its builder closed${was}: carry on on ${r.branch}, which holds what it did; spec start from there takes the row over.`;
  if (r.branch) return `. Its builder closed${was} and its branch ${r.branch} is gone: start it as a slice never started.`;
  return `. Its builder closed${was}, with no branch on its row: start it as a slice never started.`;
}

// The builder's first message for a plan (criterion 3), in the order of the design's SPEC_MSG: the
// card, the spec, the build list (each slice's card file, repo, what it waits for, its criteria), the
// left-outs, then how to work. specsOn false (or the spec not read): no spec file, no `spec review`.
// finish: the finish column's name as the board writes it ("Review"); workspace: its name; home: to
// write paths from ~.
export function buildMessage(plan, { finish = "Review", workspace = "", home = "", specsOn = true, worktrees = "", style = "slices" } = {}) {
  if (!plan?.parent) return "";
  if (isCardsPlan(plan)) return groupMessage(plan, { finish, workspace, home, worktrees });
  const withSpec = specsOn && plan.fromSpec;
  const p = plan.parent;
  const lines = [];
  lines.push(`Build the slices of spec ${plan.spec || plan.specTitle} together, as the agent of its card ${p.id}.`, "");
  lines.push(`Card: ${tildeOf(p.file, home)}`);
  if (withSpec && plan.specFile) lines.push(`Spec: ${tildeOf(plan.specFile, home)}`);
  // A spec card: one file; each slice is a row of its Slices table.
  if (plan.rows) lines.push("", `Each slice is a row of the card's ## Slices table (no card file of its own).`);
  lines.push("", "Build, in this order:");
  for (const r of plan.build) {
    const bits = plan.rows ? [`repo ${r.repo}`] : [`${r.card} (${shortFile(r.file)})`, `repo ${r.repo}`];
    if (r.after.length) bits.push(`after ${andList(r.after)}`);
    if (r.criteria.length) bits.push(`${r.criteria.length === 1 ? "criterion" : "criteria"} ${andList(r.criteria.map(String))}`);
    lines.push(`- ${r.slice} ${stripSlice(r.title, r.slice)}: ${bits.join(", ")}${r.addedFor?.length ? ` (added: ${andList(r.addedFor)} ${r.addedFor.length === 1 ? "waits" : "wait"} for it)` : ""}${stalledWords(r)}`);
  }
  if (!plan.build.length) lines.push("- (nothing: every slice is built, being built or left out)");
  // Slices picked on the board, or left unchecked in the dialog (checkedPlan): the others aren't this build's.
  if ((plan.kind === "picked" || plan.checks) && plan.notIn?.length) lines.push("", `Not in this build: ${andList(plan.notIn)}. Leave them as they are.`);
  if (plan.out.length) {
    lines.push("", "Left out:");
    for (const o of plan.out) lines.push(`- ${o.slice}${o.card && !plan.rows ? ` (${o.card})` : ""}: ${o.why}`);
  }
  // With the spec read, the slice's card is kept by the two commands (herdr-ws-spec spec start and spec done), in place
  // of writing branch: and moving the card by hand; from the cards alone (Specs off), as before.
  const id = plan.spec || plan.specTitle;
  // Two slices or more: the build style decides. Together: each repo's in order on one branch, reviewed together, then one
  // spec done for them. One slice at a time: the How below, as for a single slice, under a line naming the style.
  const styled = styleApplies(plan), repo = oneRepoOf(plan.build);
  if (styled && styleOf(style) === "together") {
    const o = { id, withSpec, specsOn, finish, workspace };
    return [...lines, "", "How:", STYLE_LINE.together, ...(repo ? oneRepoHow(plan, { ...o, repo }) : reposHow(plan, o))].join("\n");
  }
  const review = withSpec
    ? `Have a reviewer check each slice and record an answer for each of its criteria with herdr-ws-spec spec review. Then run herdr-ws-spec spec done ${id} <slice>: it moves ${plan.rows ? `the slice's row to ${finish} once every criterion is answered and none differs, and the card once every row is there` : `the card to ${finish} once every criterion is answered and none differs`}.`
    : plan.rows ? `Have a reviewer check each slice against what the spec asks of it (the card's Spec: line names the file). Set its row's Status to ${finish.toLowerCase()} only after that.`
    : `Have a reviewer check each slice against the criteria its card lists. Move its card to ${finish} only after that.`;
  // Specs on but the spec not read (spec show failed or timed out, its branch gone): the hand way, said as the
  // fallback, since the builder's instructions name spec start and spec done.
  const where = withSpec
    ? `Before a slice's first change, run herdr-ws-spec spec start ${id} <slice> in its worktree (or have its helper run it there): it ${plan.rows ? "moves the slice's row and writes its branch, agent and start" : "moves the card and writes its branch, agent and start"}.`
    : plan.rows ? `Write each slice's Status, Branch, Terminal and Started in its row.${specsOn ? ` (The spec couldn't be read when this was written: if herdr-ws-spec spec start refuses ${id}, keep the rows by hand as said here.)` : ""}`
    : `Write branch: on every slice card.${specsOn ? ` (The spec couldn't be read when this was written: if herdr-ws-spec spec start refuses ${id}, keep the cards by hand as said here.)` : ""}`;
  lines.push("", "How:", ...(styled ? [STYLE_LINE.slices] : []),
    `- One worktree and one branch per repo for the whole spec; if the spec has a worktree already, use it. Each slice is one commit. ${where}`,
    `- Start a slice only once the slices it waits for are built and reviewed. Slices in different repos that don't wait for each other run side by side.`,
    `- ${review}`,
    ...(styled ? reviewGate("slice", withSpec) : []),
    ...reviewChecks(plan, { id, withSpec }),
    `- If a slice can't be finished, don't start the slices that wait for it, carry on with the others, and say which and why in ${p.id}'s notes.`,
    `- Commit locally and stop with ${plan.rows ? "the rows" : "the cards"} in ${finish}. For pushing and pull requests, follow ${workspace ? `${workspace}'s` : "the workspace's"} own instructions.`);
  return lines.join("\n");
}

// The one repo every slice of a build is in (two slices or more), else null.
export function oneRepoOf(build) {
  const repos = [...new Set((build ?? []).map((r) => String(r.repo ?? "").trim()))];
  return (build ?? []).length > 1 && repos.length === 1 && repos[0] ? repos[0] : null;
}

// What every spec build's review checks besides the criteria, in both styles: each of the spec's failure cases
// answered with spec review F<n> (only when the spec was read and lists some; the done that finishes the spec waits
// for them), and every screen the change touches against the rules its repo's instructions name (the reviewer reads
// them there: no examples, since they're the repo's own). together: one reviewer for every slice; else, with a reviewer
// per slice, the last slice's answers the failure cases. perRepo: together over several repos, a reviewer for each, where
// the last repo's does.
function reviewChecks(plan, { id, withSpec, together = false, perRepo = false }) {
  const k = withSpec ? Number(plan?.failures) || 0 : 0;
  const repos = [...new Set((plan?.build ?? []).map((r) => String(r.repo ?? "").trim()).filter(Boolean))];
  const whose = repos.length === 1 ? `${repos[0]}'s instructions` : repos.length > 1 ? "each repo's instructions" : "the repo's instructions";
  const L = [];
  if (k) L.push(`- The spec lists ${k === 1 ? "one failure case" : `${k} failure cases`} to check (${k === 1 ? "F1" : `F1 to F${k}`}, its ## Failure cases to check, in order). Have ${perRepo ? "the last repo's reviewer (the review before the spec done that finishes the spec)" : together || (plan?.build ?? []).length < 2 ? "the reviewer" : "the last slice's reviewer (the review before the spec done that finishes the spec)"} record an answer to each with herdr-ws-spec spec review ${id} F<n> met|partly|differs|unchecked --said "…" (in a batch file: { "failure": n, "verdict": …, "said": … }); the spec done that finishes the spec waits for them.`);
  L.push(`- Have the reviewer check every screen the change touches against the rules ${whose} name (its AGENTS.md or CLAUDE.md and the guides they point to).`);
  return L;
}

// What a review holds up, in both styles: who reviews (per: "slice" or "repo"), which findings wait for a fix and
// another review, and where the others go, so polish doesn't start round after round.
const reviewGate = (per, withSpec) => [
  `- One independent reviewer per ${per}. Add a second, adversarial review only where the change touches permissions, privacy fences, signing, sandboxing or destructive cleanup.`,
  `- Only P0 and P1 findings block ${withSpec ? "spec done" : `the ${per}`} and need another review, of the fix alone. P2 and P3 go in LATER.md, or in one quick pass by the ${per === "repo" ? "original implementer" : "slice's own implementer"} while it's below 220K context, with no fresh review after it.`,
];

// The two build styles ("buildStyle" in a workspace's decisions block or, for every workspace without one, in
// ~/.herdr/settings.jsonc's "specs"; herdr-ws-spec set style [--every]): "slices", one slice
// at a time, each built and reviewed before the ones that wait for it (the default), and "together", each repo's in
// order on one branch, reviewed once. Anything else, or nothing, is "slices".
export const BUILD_STYLES = ["slices", "together"];
export const styleOf = (style) => (style === "together" ? "together" : "slices");
// The How's first line where the style counts, so a card's agent and a benchmark can tell which ran.
const STYLE_LINE = { slices: "Build style: one slice at a time.", together: "Build style: together on one branch." };
// Whether the style changes a plan's message: a spec's slices, two or more, in one repo or several. A single slice and
// cards built together without a spec are written as they are whatever the style, so the start dialog shows its style
// choice only where this is true.
export const styleApplies = (plan) => Boolean(plan?.parent && !isCardsPlan(plan) && (plan.build ?? []).length > 1);
// Start's read of who builds (buildSourceFrom's answer, with the workspace's style as src.style) against the style the
// dialog shows: the style to show now, or null. Only a readable answer counts, only while nobody picked one in the
// dialog (chosen) and only where the style changes the message; then Start shows it and asks again.
export function styleToShow(src, { chosen = false, shown = "slices", plan = null } = {}) {
  if (!src || src.unread || chosen || !styleApplies(plan)) return null;
  const s = styleOf(src.style);
  return s === styleOf(shown) ? null : s;
}

// buildMessage()'s How for slices all in one repo: in order on one branch, a commit each, one review of them
// together (spec review --batch), then one spec done naming them all.
function oneRepoHow(plan, { id, repo, withSpec, specsOn, finish, workspace }) {
  const ids = plan.build.map((r) => r.slice);
  const start = withSpec
    ? `Before a slice's first change, run herdr-ws-spec spec start ${id} <slice> there: it ${plan.rows ? "moves the slice's row and writes its branch, agent and start" : "moves the card and writes its branch, agent and start"}. A slice can start while the ones it waits for are still in Doing on this branch.`
    : plan.rows ? `Write each slice's Status, Branch, Terminal and Started in its row.${specsOn ? ` (The spec couldn't be read when this was written: if herdr-ws-spec spec start refuses ${id}, keep the rows by hand as said here.)` : ""}`
    : `Write branch: on every slice card.${specsOn ? ` (The spec couldn't be read when this was written: if herdr-ws-spec spec start refuses ${id}, keep the cards by hand as said here.)` : ""}`;
  const review = withSpec
    ? `Once they're all built, have one reviewer check them together and record every criterion's answer in one go with herdr-ws-spec spec review ${id} --batch <file> (a JSON list of { criterion, verdict, said }). Then run herdr-ws-spec spec done ${id} ${ids.join(" ")}: it moves ${plan.rows ? `the rows to ${finish} once every criterion is answered and none differs, and the card once every row is there` : `the cards to ${finish} once every criterion is answered and none differs`}; nothing moves while one is left.`
    : plan.rows ? `Once they're all built, have one reviewer check them together against what the spec asks of each (the card's Spec: line names the file). Set their rows' Status to ${finish.toLowerCase()} only after that.`
    : `Once they're all built, have one reviewer check them together against the criteria each card lists. Move their cards to ${finish} only after that.`;
  return [
    `- All ${plan.build.length} slices are in ${repo}: build them in this order on one branch, in one worktree (if the spec has a worktree already, use it). Each slice is one commit. ${start}`,
    `- ${review}`,
    ...reviewGate("repo", withSpec),
    ...reviewChecks(plan, { id, withSpec, together: true }),
    `- If a slice can't be finished, don't start the slices that wait for it, carry on with the others${withSpec ? ", name only the finished ones to spec done" : ""}, and say which and why in ${plan.parent.id}'s notes.`,
    `- Commit locally and stop with ${plan.rows ? "the rows" : "the cards"} in ${finish}. For pushing and pull requests, follow ${workspace ? `${workspace}'s` : "the workspace's"} own instructions.`,
  ];
}

// buildMessage()'s How for slices in several repos built together: oneRepoHow's way in each repo, a branch, a review and
// a spec done of its own. A slice that waits for one in another repo starts beside it with spec start --chain, once the
// contract the two share is settled.
function reposHow(plan, { id, withSpec, specsOn, finish, workspace }) {
  const by = new Map();
  for (const r of plan.build) { const k = r.repo || "the workspace's folder"; by.set(k, [...(by.get(k) ?? []), r]); }
  const repos = [...by.entries()];
  // Also one that isn't in this build and isn't reviewed yet (another agent is on it): it's waited for all the same.
  const repoOf = (s) => (plan.build.find((x) => low(x.slice) === low(s)) ?? (plan.known ?? plan.out ?? []).find((x) => low(x.slice) === low(s) && !["done", "finished"].includes(x.code)))?.repo ?? null;
  const across = plan.build.filter((r) => r.after.some((a) => repoOf(a) && repoOf(a) !== r.repo));
  const start = withSpec
    ? `Before a slice's first change, run herdr-ws-spec spec start ${id} <slice> in its repo's worktree: it ${plan.rows ? "moves the slice's row and writes its branch, agent and start" : "moves the card and writes its branch, agent and start"}. A slice can start while the ones it waits for in the same repo are still in Doing on this branch.`
    : plan.rows ? `Write each slice's Status, Branch, Terminal and Started in its row.${specsOn ? ` (The spec couldn't be read when this was written: if herdr-ws-spec spec start refuses ${id}, keep the rows by hand as said here.)` : ""}`
    : `Write branch: on every slice card.${specsOn ? ` (The spec couldn't be read when this was written: if herdr-ws-spec spec start refuses ${id}, keep the cards by hand as said here.)` : ""}`;
  const review = withSpec
    ? `Once a repo's slices are all built, have one reviewer check them together and record every answer to their criteria in one go with herdr-ws-spec spec review ${id} --batch <file> (a JSON list of { criterion, verdict, said }). Then run that repo's one spec done: ${repos.map(([k, rs]) => `herdr-ws-spec spec done ${id} ${rs.map((r) => r.slice).join(" ")} (${k})`).join("; ")}. It moves ${plan.rows ? `the rows to ${finish} once every criterion is answered and none differs, and the card once every row is there` : `the cards to ${finish} once every criterion is answered and none differs`}; nothing moves while one is left.`
    : plan.rows ? `Once a repo's slices are all built, have one reviewer check them together against what the spec asks of each (the card's Spec: line names the file). Set their rows' Status to ${finish.toLowerCase()} only after that.`
    : `Once a repo's slices are all built, have one reviewer check them together against the criteria each card lists. Move their cards to ${finish} only after that.`;
  return [
    `- One worktree and one branch per repo for the whole spec (if a repo has one already, use it): ${repos.map(([k, rs]) => `${andList(rs.map((r) => r.slice))} in ${k}`).join("; ")}. Build each repo's slices in this order; each slice is one commit. ${start}`,
    across.length
      ? `- Settle the contract the repos share (names, fields, edge cases) and write it down before ${andList(across.map((r) => r.slice))} ${across.length === 1 ? "starts" : "start"}: ${across.length === 1 ? "it waits for a slice" : "each waits for a slice"} in another repo. ${withSpec ? `Then start ${across.length === 1 ? "it" : "each"} with herdr-ws-spec spec start ${id} <slice> --chain once the slice it waits for has started; without --chain it's refused until that one is reviewed.` : "Then it can be built while that one still is."}`
      : `- The repos don't wait for each other: build them side by side.`,
    `- ${review}`,
    ...reviewGate("repo", withSpec),
    ...reviewChecks(plan, { id, withSpec, together: true, perRepo: true }),
    `- If a slice can't be finished, don't start the slices that wait for it, carry on with the others${withSpec ? ", name only the finished ones to spec done" : ""}, and say which and why in ${plan.parent.id}'s notes.`,
    `- Commit locally and stop with ${plan.rows ? "the rows" : "the cards"} in ${finish}. For pushing and pull requests, follow ${workspace ? `${workspace}'s` : "the workspace's"} own instructions.`,
  ];
}

// A row's title in the dialog's lists, as the message names it: "S2 Buyer checkout and email".
export const rowTitle = (row) => `${row.slice} ${stripSlice(row.title, row.slice)}`.trim();

// A slice card's title without its slice id in front ("S2 Buyer checkout" → "Buyer checkout"), so the
// message's "- S2 Buyer checkout" doesn't say S2 twice; the spec's own title in front goes too.
function stripSlice(title, slice) {
  let t = String(title ?? "").trim();
  const cut = t.lastIndexOf(" · ");
  if (cut >= 0 && new RegExp(`^${String(slice).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(t.slice(cut + 3))) t = t.slice(cut + 3);
  const m = new RegExp(`^${String(slice).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b[\\s:·-]*`, "i").exec(t);
  return m ? t.slice(m[0].length) || t : t;
}

// The one sentence the dialog shows for the message until Show and edit: [{ text, bold }] pieces,
// the way of working the list doesn't show in bold. who: the picked preset's or agent's name, null
// while nobody is picked ("the builder").
export function buildSays(plan, { who = null, finish = "Review", specsOn = true, workspace = "", style = "slices" } = {}) {
  const n = plan?.build?.length ?? 0, left = plan?.out?.length ?? 0;
  const pushes = `pushing follows ${workspace ? `${workspace}'s` : "the workspace's"} instructions.`;
  if (isCardsPlan(plan)) {
    return [
      { text: `Tells ${who || "the builder"} the group card and each card's file, and how to work: ` },
      { text: "each card its own worktree, branch and pull request", bold: true },
      { text: `, side by side, each reviewed against its own Done when, stop in ${finish}; ${pushes}` },
    ];
  }
  const withSpec = specsOn && plan?.fromSpec;
  const parts = [withSpec ? "the spec and its card" : "its card", n === 1 ? "the slice with its criteria" : `the ${n} slices in this order with their criteria`].filter((x) => n || !/slices in this order/.test(x));
  if (plan?.checks && plan.notIn?.length) parts.push(`${andList(plan.notIn)} not in this build`);
  if (left) parts.push(`the ${left} left out and why`);
  if (oneRepoOf(plan?.build) && styleOf(style) === "together") {
    return [
      { text: `Tells ${who || "the builder"} ${parts.join(", ")}, and how to work: ` },
      { text: "in order on one branch, a commit per slice", bold: true },
      { text: `, one review of them together, stop in ${finish}; ${pushes}` },
    ];
  }
  // Several repos together: each repo's batch on its own branch, reviewed once.
  if (styleApplies(plan) && styleOf(style) === "together") {
    return [
      { text: `Tells ${who || "the builder"} ${parts.join(", ")}, and how to work: ` },
      { text: "each repo's slices in order on one branch, a commit per slice", bold: true },
      { text: `, one review per repo, stop in ${finish}; ${pushes}` },
    ];
  }
  // One repo, one slice at a time: each slice reviewed before the ones that wait for it.
  if (oneRepoOf(plan?.build)) {
    return [
      { text: `Tells ${who || "the builder"} ${parts.join(", ")}, and how to work: ` },
      { text: "one slice at a time, a commit and a reviewer for each", bold: true },
      { text: `, stop in ${finish}; ${pushes}` },
    ];
  }
  return [
    { text: `Tells ${who || "the builder"} ${parts.join(", ")}, and how to work: ` },
    { text: "one branch per repo, a commit per slice", bold: true },
    { text: `, a reviewer on each slice, stop in ${finish}; pushing follows ${workspace ? `${workspace}'s` : "the workspace's"} instructions.` },
  ];
}

// The first message for cards built together (criterion 10): the group card's file, each card's file,
// repo and branch, the left-outs, then how to work: each card its own worktree, branch and pull request,
// side by side, each reviewed against its own Done when. worktrees: where Start
// in worktree puts worktrees (~/.herdr/worktrees by default).
export function groupMessage(plan, { finish = "Review", workspace = "", home = "", worktrees = "" } = {}) {
  const p = plan.parent;
  const name = String(p.title ?? "").trim();
  const lines = [`Build the cards under ${p.id}${name && name !== p.id ? ` (${name})` : ""} together, as the agent of that group card.`, ""];
  lines.push(`Card: ${tildeOf(p.file, home)}`, "", "Build:");
  for (const r of plan.build) lines.push(`- ${r.card} ${String(r.title ?? "").trim()}: ${shortFile(r.file)}, repo ${r.repo}, branch ${r.branch}`);
  if (!plan.build.length) lines.push("- (nothing: every card is built, being built or left out)");
  if (plan.kind === "picked" && plan.notIn?.length) lines.push("", `Not in this build: ${andList(plan.notIn)}. Leave them as they are.`);
  if (plan.out.length) {
    lines.push("", "Left out:");
    for (const o of plan.out) lines.push(`- ${o.card ?? o.slice}: ${o.why}`);
  }
  const trees = tildeOf(worktrees, home) || "~/.herdr/worktrees";
  lines.push("", "How:",
    `- Each card gets its own worktree, branch and pull request, cut as the board's Start in worktree cuts them: the branch named above, made from the repo's HEAD, in a worktree at ${trees}/<repo>/<the branch with / as ->. If the card has a worktree: line already, use that one. Write branch: on the card.`,
    `- Build the cards side by side.`,
    `- Have a reviewer check each card against its own Done when (what its text asks for) before its card moves to ${finish}.`,
    `- If a card can't be finished, say which and why in ${p.id}'s notes; it doesn't stop the others.`,
    `- Commit locally and stop with the cards in ${finish}. For pushing and pull requests, follow ${workspace ? `${workspace}'s` : "the workspace's"} own instructions.`);
  return lines.join("\n");
}

// --- Start pressed: the list again ---

// What changed between the plan the dialog showed and one read at Start: { same, outChanged, gone, added,
// notice }. same: the same slices to build, in the same order (Start goes on); outChanged: with `same`,
// the left-outs or their reasons differ (the dialog writes the message again unless it was edited).
// gone: [{ key, slice, card, word }] for each listed one left out now (word: what the amber row says);
// added: the slices that can be built now. notice: [{ text, bold }] pieces for the box above the footer.
// Rows are told apart by key (two cards can name one slice).
export function startCheck(shown, fresh, { edited = false } = {}) {
  const keys = (p) => (p?.build ?? []).map((x) => x.key ?? low(x.slice));
  const outSig = (p) => (p?.out ?? []).map((x) => `${x.key ?? low(x.slice)}=${x.why}`).sort().join("|");
  if (keys(shown).join(",") === keys(fresh).join(",")) return { same: true, outChanged: outSig(shown) !== outSig(fresh), gone: [], added: [], notice: [] };
  const now = new Set(keys(fresh)), was = new Set(keys(shown));
  const gone = (shown?.build ?? []).filter((x) => !now.has(x.key ?? low(x.slice))).map((x) => {
    const k = x.key ?? low(x.slice);
    const o = (fresh?.out ?? []).find((y) => (y.key ?? low(y.slice)) === k);
    const word = !o ? `${x.card ?? x.slice}'s card is gone since this opened`
      : o.code === "agent" ? `${o.agent} was started on it since this opened`
      : o.code === "done" || o.code === "finished" ? `Moved to ${colLabel(o.column)} since this opened`
      : `${o.reason} (since this opened)`;
    return { key: k, slice: x.slice, card: x.card, word, code: o?.code ?? "gone" };
  });
  // Rows new to the plan, not rows a plan with checks had listed unchecked (one coming back for a slice that waits
  // for it is said apart, below).
  const listed = new Set((shown?.checkRows ?? shown?.build ?? []).map((x) => x.key ?? low(x.slice)));
  const added = (fresh?.build ?? []).filter((x) => !listed.has(x.key ?? low(x.slice))).map((x) => x.slice);
  const back = (fresh?.build ?? []).filter((x) => listed.has(x.key ?? low(x.slice)) && !was.has(x.key ?? low(x.slice)));
  const left = (fresh?.build ?? []).map((x) => x.slice);
  // Loose cards need two to build together: fewer left, and the notice says so (Start stays off).
  if ((fresh?.least ?? 1) > 1 && left.length < fresh.least) {
    const what = gone.map((g) => g.code === "agent" ? `${g.card ?? g.slice} has an agent now`
      : g.code === "done" || g.code === "finished" ? `${g.card ?? g.slice} moved to ${colLabel((fresh.out ?? []).find((o) => o.key === g.key)?.column)}`
      : g.code === "gone" ? `${g.card ?? g.slice}'s card is gone` : `${g.card ?? g.slice} can't be built now`);
    const head = what.length ? andList(what) : "The cards changed";
    const rest = left.length ? `, so only ${left[0]} is left. Building together needs two cards.` : ", so none is left. Building together needs two cards.";
    return { same: false, outChanged: true, gone, added, notice: [{ text: head, bold: true }, { text: rest }] };
  }
  const sentences = [];
  if (gone.length) {
    const lost = gone.filter((g) => g.code === "gone"), kept = gone.filter((g) => g.code !== "gone");
    // A card whose file is gone is in neither list: it isn't "left out", it's gone.
    if (lost.length) sentences.push([{ text: `${andList(lost.map((g) => `${g.slice}'s card`))} ${lost.length === 1 ? "is" : "are"} gone`, bold: true }, { text: ", so nothing has started." }]);
    if (kept.length) {
      const k1 = kept.length === 1;
      sentences.push([{ text: `${andList(kept.map((g) => g.slice))} ${kept.every((g) => g.code === "agent") ? (k1 ? "has an agent now" : "have agents now") : "can't be built now"}`, bold: true },
        { text: `, so ${k1 ? "it's" : "they're"} left out${lost.length ? "" : " and nothing has started"}.` }]);
    }
  }
  if (added.length) {
    sentences.push([{ text: `${andList(added)} can be built now`, bold: true }, { text: `, so ${added.length === 1 ? "it's" : "they're"} added${gone.length ? "" : " and nothing has started"}.` }]);
  }
  if (back.length) {
    const fors = [...new Set(back.flatMap((x) => x.addedFor ?? []))];
    sentences.push([{ text: `${andList(back.map((x) => x.slice))} ${back.length === 1 ? "is" : "are"} added`, bold: true },
      { text: `${fors.length ? `: ${andList(fors)} ${fors.length === 1 ? "waits" : "wait"} for ${back.length === 1 ? "it" : "them"} now` : ""}${gone.length || added.length ? "." : ", so nothing has started."}` }]);
  }
  // The same slices in another order (the spec read at Start and not at open, a "Depends on" changed).
  if (!gone.length && !added.length && !back.length) sentences.push([{ text: "The order changed", bold: true }, { text: ", so nothing has started." }]);
  sentences.push([{ text: left.length ? `Press Start again to build ${left.length === 1 ? `${left[0]} alone` : andList(left)}.` : "Nothing is left to build." }]);
  if (edited && gone.length) sentences.push([{ text: `Your edits are kept, so the message still names ${andList(gone.map((g) => g.slice))}: Write it again, or take ${gone.length === 1 ? "it" : "them"} out yourself.` }]);
  const notice = sentences.flatMap((xs, i) => (i ? [{ text: " " }, ...xs] : xs));
  return { same: false, outChanged: true, gone, added, notice };
}

// --- Who builds: "build" in ~/.herdr/settings.jsonc ---
//
// { "build": { "preset": "orchestrator" } } or { "build": { "agent": "codex" } }: who was picked the
// last time a build was started, a preset by its name or an installed agent by its key. The start
// dialog writes it; the Specs gear (later) shows it. The pick's id is the dialog's ("preset:<name>",
// "agent:<key>", startfacts.js). Beside it "on", "model" and "effort" (runonfacts.js), left out or null for Default.

// A name the pick can keep: any text without control characters or a line break, at most 120 characters
// (it's written with JSON.stringify; a preset is named after its file, "code review.md" too).
const OK_NAME = /^(?=.*\S)[^\u0000-\u001f\u007f]{1,120}$/;
// Whether a pick ("preset:<name>" or "agent:<key>") can be kept at all.
export const buildPickOk = (pick) => { const m = /^(preset|agent):(.+)$/s.exec(String(pick ?? "")); return Boolean(m && OK_NAME.test(m[2])); };

// The file's pick as the dialog's id, or null (unset, not a name this takes), and its run (runonfacts.js readRun: bad
// says why one of its three can't be used, and the run is Default then). error: not JSONC.
export function parseBuildPick(text) {
  const none = { pick: null, run: { ...NO_RUN } };
  if (text == null || !String(text).trim()) return none;
  let raw;
  try { raw = JSON.parse(jsoncToJson(String(text).replace(/^﻿/, ""))); } catch (e) { return { ...none, error: String(e?.message ?? e) }; }
  const b = raw && typeof raw === "object" && raw.build && typeof raw.build === "object" && !Array.isArray(raw.build) ? raw.build : null;
  if (!b) return none;
  for (const kind of ["preset", "agent"]) if (typeof b[kind] === "string" && OK_NAME.test(b[kind])) return { pick: `${kind}:${b[kind]}`, ...readRun(b, { kind, name: b[kind] }) };
  return none;
}

// The dialog's first pick: the remembered one while it's still offered, else the orchestrator preset,
// else nobody (null: the dialog says "Pick who builds").
export function firstBuildPick(choices, remembered) {
  const list = choices ?? [];
  if (remembered && list.some((c) => c.id === remembered)) return remembered;
  return list.find((c) => c.kind === "preset" && c.name === "orchestrator")?.id ?? null;
}

const BUILD_NOTE = [
  "  // Build slices… on the board: who builds a parent card's slices together, a preset (\"preset\": its",
  "  // name) or an installed agent (\"agent\": its key). \"on\" (the agent a preset runs on instead of its own),",
  "  // \"model\" and \"effort\" are null for the pick's own. The board writes it when a build starts.",
];

// The file's text with "build" set to the pick ("preset:<name>" or "agent:<key>") and its run, its comments and
// every other key kept: an existing block's "preset" and "agent" are set (the one not picked to null), "on", "model"
// and "effort" too, but not added to a block without them while the run is Default;
// a file without one gets it at its top, no file gets a file of its own. Null when it can't be changed
// safely: not JSONC, not an object, "build" or one of its values isn't a plain value, a run that can't be kept, or
// the edit wouldn't read back as asked with everything else as it was.
export function withBuildPick(text, pick, run = NO_RUN) {
  const m = /^(preset|agent):(.+)$/s.exec(String(pick ?? ""));
  if (!m || !OK_NAME.test(m[2])) return null;
  const r = readRun(run, { kind: m[1], name: m[2] });
  if (r.bad) return null;
  const want = { preset: m[1] === "preset" ? m[2] : null, agent: m[1] === "agent" ? m[2] : null, ...r.run };
  const out = editBuild(text, want);
  if (out == null) return null;
  const was = text == null || !String(text).trim() ? {} : parsed(text), now = parsed(out);
  if (!was || typeof was !== "object" || Array.isArray(was) || !now || typeof now !== "object" || Array.isArray(now)) return null;
  const back = parseBuildPick(out);
  if (back.pick !== pick || back.bad || RUN_KEYS.some((k) => back.run[k] !== r.run[k])) return null;
  const { build: wasB, ...restWas } = was, { build: nowB, ...restNow } = now;
  if (JSON.stringify(restWas) !== JSON.stringify(restNow)) return null;
  const others = (o) => Object.fromEntries(Object.entries(o && typeof o === "object" ? o : {}).filter(([k]) => k !== "preset" && k !== "agent" && !RUN_KEYS.includes(k)));
  if (JSON.stringify(others(wasB)) !== JSON.stringify(others(nowB))) return null;
  return out;
}

function editBuild(text, want) {
  const always = ["preset", "agent"], ran = hasRun(want);
  const keys = ran ? [...always, ...RUN_KEYS] : always;
  const lines = (indent) => keys.map((k) => `${indent}"${k}": ${JSON.stringify(want[k])}`);
  const note = BUILD_NOTE.join("\n");
  if (text == null || !String(text).trim()) return `{\n${note}\n  "build": {\n${lines("    ").join(",\n")}\n  }\n}\n`;
  const s = String(text);
  if (parsed(s) === undefined) return null;
  const b = blankComments(s);
  const root = b.search(/\S/);
  if (root < 0 || b[root] !== "{") return null;
  const block = topBlock(b, "build");
  if (block === "other") return null;
  if (!block) {
    const empty = /^\s*\}/.test(b.slice(root + 1));
    return `${s.slice(0, root + 1)}\n${note}\n  "build": {\n${lines("    ").join(",\n")}\n  }${empty ? "\n" : ",\n"}${s.slice(root + 1)}`;
  }
  let out = s;
  const [open, close] = block;
  const found = [], missing = [];
  for (const k of [...always, ...RUN_KEYS]) {
    const has = directKey(b, open, close, k);
    if (!has) { if (keys.includes(k)) missing.push(k); continue; }
    if (has[2] === "{" || has[2] === "[") return null;
    found.push({ at: open + 1 + has.index, key: has[1], len: has[0].length, value: want[k] });
  }
  for (const f of found.sort((x, y) => y.at - x.at)) out = out.slice(0, f.at) + f.key + JSON.stringify(f.value) + out.slice(f.at + f.len);
  if (missing.length) {
    const empty = /^\s*\}/.test(b.slice(open + 1));
    const add = missing.map((k) => `    "${k}": ${JSON.stringify(want[k])}`).join(",\n");
    out = `${out.slice(0, open + 1)}\n${add}${empty ? "\n  " : ","}${out.slice(open + 1)}`;
  }
  return out;
}

// JSONC helpers, copied from ws-changes' prdrafter.js (itself from settingsfacts.js): comments and
// trailing commas dropped; comments blanked in place; a top-level block found; a block's direct key.
function jsoncToJson(text) {
  let out = "", i = 0, str = false;
  const s = String(text);
  while (i < s.length) {
    const c = s[i], n = s[i + 1];
    if (str) { out += c; if (c === "\\") { out += n ?? ""; i += 2; continue; } if (c === '"') str = false; i++; continue; }
    if (c === '"') { str = true; out += c; i++; continue; }
    if (c === "/" && n === "/") { while (i < s.length && s[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { const e = s.indexOf("*/", i + 2); i = e < 0 ? s.length : e + 2; continue; }
    out += c; i++;
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}
function blankComments(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j;
    } else if (c === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      const line = text[i + 1] === "/";
      const at = line ? text.indexOf("\n", i) : text.indexOf("*/", i + 2);
      const stop = at < 0 ? text.length : line ? at : at + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, " ");
      i = stop - 1;
    } else out += c;
  }
  return out;
}
function topBlock(b, name) {
  const quoted = JSON.stringify(name);
  let depth = 0;
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === '"') {
      let j = i + 1;
      while (j < b.length && b[j] !== '"') j += b[j] === "\\" ? 2 : 1;
      if (depth === 1 && b.slice(i, j + 1) === quoted) {
        const m = /^\s*:\s*/.exec(b.slice(j + 1));
        if (m) {
          const open = j + 1 + m[0].length;
          if (b[open] !== "{") return "other";
          let d = 0;
          for (let k = open; k < b.length; k++) {
            if (b[k] === '"') { k++; while (k < b.length && b[k] !== '"') k += b[k] === "\\" ? 2 : 1; }
            else if (b[k] === "{" || b[k] === "[") d++;
            else if ((b[k] === "}" || b[k] === "]") && --d === 0) return [open, k];
          }
          return "other";
        }
      }
      i = j;
    } else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") depth--;
  }
  return null;
}
function depthAt(b, at) {
  let d = 0;
  for (let i = 0; i < at; i++) {
    if (b[i] === '"') { i++; while (i < at && b[i] !== '"') i += b[i] === "\\" ? 2 : 1; }
    else if (b[i] === "{" || b[i] === "[") d++;
    else if (b[i] === "}" || b[i] === "]") d--;
  }
  return d;
}
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function directKey(b, open, close, key) {
  const re = new RegExp(`("${esc(key)}"\\s*:\\s*)(true|false|null|-?[0-9][0-9.eE+-]*|"(?:[^"\\\\]|\\\\.)*"|\\{|\\[)`, "g");
  const inner = b.slice(open + 1, close);
  for (let m; (m = re.exec(inner));) if (depthAt(inner, m.index) === 0) return m;
  return null;
}
const parsed = (text) => { try { return JSON.parse(jsoncToJson(String(text).replace(/^﻿/, ""))); } catch { return undefined; } };

// The repo a card's folder names, for buildPlan's repoOf: { name, ok }, null with no folder. place:
// the folder as a full path; folders: the workspace's folders, full paths (and where each really is).
export function repoOfPlace(place, folders) {
  if (!place) return null;
  const p = String(place).replace(/[\\/]+$/, "");
  return { name: baseName(p), ok: (folders ?? []).some((f) => String(f ?? "").replace(/[\\/]+$/, "") === p) };
}

// --- Who builds, and from where: the Specs gear's third Agents row (Builds cards together) ---
//
// Where the Specs gear is there (the experiment on and Specs on for the workspace), a workspace can keep its
// own pick: "agents": { "build": { "preset": <name>, "agent": null } } (or { "agent": <key> }), with its run beside
// it, in its decisions block, written by `herdr-ws-spec set agent build … --me`. It wins over "build" in
// ~/.herdr/settings.jsonc, the pick for every workspace. Where the gear isn't there, the dialog reads and
// saves "build" in settings.jsonc only, as before; a block's "build" left over isn't used.

// "experimental": { "specs": true } in ~/.herdr/settings.jsonc (herdr-ws-spec's masterOn, the same rule):
// a file that isn't JSONC counts as off.
export function specsExperimentOn(settingsText) {
  if (settingsText == null || !String(settingsText).trim()) return false;
  const v = parsed(settingsText);
  return Boolean(v && typeof v === "object" && v.experimental && v.experimental.specs === true);
}

// A block's or the status' { preset, agent } as the dialog's id ("preset:<name>", "agent:<key>"), or null.
export function buildPickId(v) {
  if (!v || typeof v !== "object") return null;
  if (typeof v.preset === "string" && OK_NAME.test(v.preset) && v.agent == null) return `preset:${v.preset}`;
  if (typeof v.agent === "string" && OK_NAME.test(v.agent) && v.preset == null) return `agent:${v.agent}`;
  return null;
}

// What a pick runs by itself, { agent, model, effort }: a preset's from its command, an installed agent's from how Herdr
// starts it. agent: null when it isn't one this can run something else on (a preset on OpenCode) or hand a model to
// (Cursor). pick: the dialog's id; presets, agents: as buildSourceFrom takes them.
export function buildOwn(pick, presets, agents) {
  const m = /^(preset|agent):(.+)$/s.exec(String(pick ?? ""));
  if (!m) return { agent: null, model: null, effort: null };
  if (m[1] === "preset") {
    const { argv, options } = launcherSplit(K.words(String((presets ?? []).find((p) => p?.name === m[2])?.command ?? "")));
    const own = presetOwn(argv, K);
    // The launcher's --model and --effort go in place of the agent's (herdr-ws-agent), the last of each winning.
    const said = {};
    for (let i = 0; i < options.length; i += 2) if (options[i + 1]) said[options[i]] = options[i + 1];
    return { agent: own.agent, model: said["--model"] ?? own.model, effort: said["--effort"] ?? own.effort };
  }
  const cli = agentKey(m[2]);
  const run = (agents ?? []).find((a) => a?.key === m[2])?.run;
  return { agent: K.KNOBS[cli] ? cli : null, ...K.knobsIn(Array.isArray(run) && run.length ? run : [cli]) };
}

// A command's words without env, VAR=x and the launcher in front, and without the launcher's own options (their agent's
// account, model…, in pairs; --skip-permissions, its one without a value, as noask): { argv, options, noask }.
function launcherSplit(words) {
  let i = words[0] === "env" ? 1 : 0;
  while (words[i] && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i])) i++;
  if (baseName(words[i] ?? "") === "herdr-ws-agent") i++;
  const options = [];
  let noask = false;
  for (;;) {
    if (words[i] === "--skip-permissions") { noask = true; i++; }
    else if (/^--(account|remote|model|effort|instructions|task)$/.test(words[i] ?? "")) { options.push(words[i], words[i + 1]); i += 2; }
    else break;
  }
  return { argv: words.slice(i), options, noask };
}

// A run as pickfacts.js' rules take a pick.
export const asPick = (run) => ({ agent: run?.on ?? null, model: run?.model ?? null, effort: run?.effort ?? null });
// What runs: the run over the pick's own, { agent, model, effort, ownModel, ownEffort }.
export const effectiveRun = (run, own) => effectivePick(asPick(run), own);

// The run after a press in the Run on picker ({ on }, { model } or { effort }, null for its Default): another agent
// takes the model and effort back to Default, and the pick's own agent with nothing else picked is Default again.
// kind: "agent" for a raw agent, which has no "on".
export function nextRun(run, own, change, kind = "preset") {
  const n = nextPick(asPick(run), own, "on" in change ? { agent: change.on } : change);
  if (!n.model && !n.effort && (kind === "agent" || n.agent === (own?.agent ?? null))) return { ...NO_RUN };
  return { on: kind === "agent" ? null : n.agent, model: n.model, effort: n.effort };
}

// The agent a preset's command runs, one a build can run on or not (OpenCode), null when the preset isn't known:
// whose effort levels a saved run is read by, as herdr-ws-spec reads it (ws-switcher/specfacts.js presetAgent).
function presetCli(name, presets) {
  const command = (presets ?? []).find((p) => p?.name === name)?.command;
  return command ? agentKey(K.programOf(launcherSplit(K.words(String(command))).argv)) || null : null;
}

// A command's words (env, VAR=x and the launcher already off) with a run in place of their own agent, model and effort:
// { argv, same, lead }. words: that agent's argv as Herdr starts it (knownAgents()' run), when it's known. Another agent
// takes none of the old one's: its model, its effort, the flags the new one hasn't (knobs.js swapProgram), nor the
// launcher's options for it (its account); --instructions files aren't the agent's, so they stay. same: false then, so a
// preset's account isn't handed on either. The launcher's own --model and --effort win over the agent's flags, so each
// goes when the run sets that one. lead: how many launcher options are still in front of the program.
export function overrideArgv(argv, run, words = null) {
  const { argv: plain, options, noask } = launcherSplit(argv);
  if (!hasRun(run) || !plain.length) return { argv, same: true, lead: 0 };
  const same = !run.on || run.on === agentKey(K.programOf(plain));
  const gone = (flag) => (same ? (flag === "--model" && run.model) || (flag === "--effort" && run.effort) : flag !== "--instructions");
  // --skip-permissions is the launcher's for any agent: it stays.
  const kept = [...(noask ? ["--skip-permissions"] : []), ...options.filter((_w, i) => !gone(options[i - (i % 2)]))];
  if (same) return { argv: [...kept, ...K.withKnobs(plain, run.model, run.effort)], same, lead: kept.length };
  let to = Array.isArray(words) && words.length ? [...words] : [run.on];
  if (baseName(to[0]) === "herdr-ws-agent") to = to.slice(1);
  return { argv: [...kept, ...K.withKnobs(K.swapProgram(plain, to.length ? to : [run.on]).argv, run.model, run.effort)], same, lead: kept.length };
}

// What builds in a workspace and from where. settingsText: ~/.herdr/settings.jsonc's text (null: none);
// status: `herdr-ws-spec status --workspace <id> --json`'s answer, null when it couldn't be read (only
// asked for while the experiment is on); presets: the workspace's presets as the board lists them (null: not
// known yet); agents: knownAgents() (null or empty: not known yet). Answers { start, startRun, shown, shownRun, from,
// why, gear, def, defRun, defWhy, defError, choices, name } and unread: true when the gear is on and status couldn't be
// read (never "no pick of its own": nothing is saved, a start is refused). start: the pick id that starts (null: nobody,
// the dialog says "Pick who builds") and startRun its run; shown, shownRun: what the row shows (a pick no longer offered
// still shows); from: "own" | "default"; why: null | "broken" (the workspace's own can't be read) | "missing" (its own
// names a preset that's gone or an agent not installed) | "on" (its run names an agent that isn't installed) | "bad"
// (its run has a value that can't be used: said, in words after "the pick"); the default starts in all four.
// defWhy: null | { why: "on" | "bad", said }: the same of the pick for every workspace, which then starts as Default.
export function buildSourceFrom({ settingsText = null, status = null, presets = null, agents = null } = {}) {
  const { pick: def = null, run: defRun, bad: defBad = null, error: defError = null } = parseBuildPick(settingsText);
  const agentsKnown = Array.isArray(agents) && agents.length > 0;
  const choices = startChoices(Array.isArray(presets) ? presets : [], Array.isArray(agents) ? agents : []);
  const first = firstBuildPick(choices, def);
  // Why a pick's run can't start here, or null. An effort with no "on" is checked against the preset's own agent.
  const runWhy = (id, run, bad) => {
    if (bad) return { why: "bad", said: bad };
    if (run.on && agentsKnown && !agents.some((a) => a && a.installed !== false && agentKey(a.key) === run.on)) return { why: "on", said: null };
    const [kind, name] = [id.split(":")[0], id.replace(/^(preset|agent):/, "")];
    const said = kind === "preset" ? readRun(run, { kind, name, own: presetCli(name, presets) }).bad : null;
    return said ? { why: "bad", said } : null;
  };
  const defWhy = first && first === def ? runWhy(def, defRun, defBad) : null;
  const firstRun = first && first === def && !defWhy ? defRun : { ...NO_RUN };
  const base = { def, defRun, defWhy, defError, choices, name: status?.name ?? null };
  const plain = (gear, why = null) => ({ ...base, start: first, startRun: firstRun, shown: first, shownRun: firstRun, from: "default", why, gear });
  if (!specsExperimentOn(settingsText)) return plain(false);
  if (!status || typeof status !== "object") return { ...plain(true), unread: true, start: null };
  // A workspace.jsonc that doesn't parse while it holds a decisions block that isn't turned off: the gear says so, and a
  // pick of its own (if it has one: the file doesn't say) can't be read. parse: the words then claim no pick.
  if (status.parseError) return status.blockSeen && !status.offSeen ? { ...plain(true, "broken"), parse: true } : plain(false);
  if (status.on !== true) return plain(false);
  const own = buildPickId(status.agents?.build);
  if (status.configError && (own || (Array.isArray(status.agentsUnread) && status.agentsUnread.includes("build")))) return plain(true, "broken");
  if (!own) return plain(true);
  const kind = own.split(":")[0];
  // The status' own word on its run (bad: herdr-ws-spec read it by the same rule), read again here.
  const { run: ownRun, bad } = readRun(status.agents.build, { kind, name: own.slice(kind.length + 1) });
  const known = kind === "preset" ? Array.isArray(presets) : agentsKnown;
  const gone = known && !choices.some((c) => c.id === own) ? { why: "missing", said: null } : null;
  const not = gone ?? runWhy(own, ownRun, status.agents.build.bad ?? bad ?? null);
  if (not) return { ...base, start: first, startRun: firstRun, shown: own, shownRun: ownRun, from: "own", ...not, gear: true };
  return { ...base, start: own, startRun: ownRun, shown: own, shownRun: ownRun, from: "own", why: null, gear: true };
}

// Start's one read against what the dialog showed: changed when what shows, what starts (who, and what it runs on), where
// it's from or why differs (then the dialog shows the new read and Start asks again).
// Both are readable answers (the dialog keeps its last readable one beside an unread flag).
const changeKey = (s) => JSON.stringify([s.shown, s.start, s.from, s.why ?? null, s.said ?? null, s.defWhy ?? null, ...RUN_KEYS.flatMap((k) => [s.shownRun?.[k] ?? null, s.startRun?.[k] ?? null])]);
export const buildChanged = (before, now) => !before || !now || changeKey(before) !== changeKey(now);

// A pick's words: its chip's label ("orchestrator", "Claude Code"), else the name in its id, then its run ("orchestrator ·
// Antigravity · gemini-4-neon · high").
export function buildPickWords(id, choices = [], run = null) {
  if (!id) return "";
  const c = (choices ?? []).find((x) => x.id === id);
  return [c ? c.label ?? c.name : String(id).replace(/^(preset|agent):/, ""), runWords(run)].filter(Boolean).join(" · ");
}

// The gear's Builds cards together row's lines under its picker: [{ text, tone }] (the other rows' words).
export function buildRowLines(src, name) {
  if (!src) return [{ text: "Reading…" }];
  if (src.unread) return [{ text: `Couldn't read who builds in ${name} (herdr-ws-spec status gave no answer); nothing is saved until it reads again.`, tone: "blocked" }];
  const d = firstBuildPick(src.choices ?? [], src.def);
  const dw = d ? buildPickWords(d, src.choices, d === src.def && !src.defWhy ? src.defRun : null) : "nobody yet, the start dialog asks";
  if (src.why === "broken" && src.parse) return [{ text: `workspace.jsonc has a mistake, so a pick kept for ${name} only can't be read; a build starts with the default: ${dw}.`, tone: "working" }];
  if (src.why === "broken") return [{ text: `${name}'s own pick can't be read while workspace.jsonc has a mistake; a build starts with the default: ${dw}.`, tone: "working" }];
  if (src.why === "missing") {
    const kind = String(src.shown).split(":")[0], n = String(src.shown).replace(/^(preset|agent):/, "");
    return [{ text: `${kind === "preset" ? `The ${n} preset isn't there any more` : `${n} isn't installed here`}, so a build starts with the default: ${dw}.`, tone: "working" }];
  }
  if (src.why === "on") return [{ text: `${name}'s own pick runs ${buildPickWords(src.shown, src.choices)} on ${RUN_NAMES[src.shownRun.on]}, which isn't installed here, so a build starts with the default: ${dw}.`, tone: "working" }];
  if (src.why === "bad") return [{ text: `${name}'s own pick ${src.said}, so a build starts with the default: ${dw}.`, tone: "working" }];
  if (src.from === "own") return [{ text: `For every workspace it's the default: ${dw}.` }];
  if (src.defWhy) return [{ text: `The pick for every workspace ${src.defWhy.why === "on" ? `runs ${dw} on ${RUN_NAMES[src.defRun.on]}, which isn't installed here` : src.defWhy.said}, so a build starts ${dw} with its own settings.`, tone: "working" }];
  if (!src.def) return [{ text: d ? `Nothing picked yet: ${dw} builds until a pick is made here or in the start dialog.` : "Nothing picked yet: the start dialog asks who builds." }];
  return [];
}
// The start dialog's line under Who builds: the amber one when what shows isn't what starts (the row's
// words), else "kept for <name> only" for a workspace's own; null otherwise. chosen: picked in the dialog.
// With a pick made in the dialog, where Start will keep it (buildKeep): Acme's own, also over one that wasn't offered;
// for every workspace while Acme's own can't be read.
export function buildNote(src, name, chosen = false) {
  if (!src || src.unread) return null;
  if (!chosen && (src.why || (src.from === "default" && src.defWhy))) return { text: buildRowLines(src, name)[0].text, tone: "working" };
  if (src.from === "own") return { text: `Kept for ${name} only (the Specs gear's Builds cards together).` };
  if (chosen && src.why === "broken") return { text: `Kept for every workspace until workspace.jsonc is fixed.` };
  return null;
}
// Where a start saves its pick: "own" (the workspace's, herdr-ws-spec set agent build), "default"
// (~/.herdr/settings.jsonc, as before) or "none" (the workspace's own stays: nothing was picked in the dialog,
// or its own can't start here and the default did; the same for a pick for every workspace whose run can't).
export function buildKeep(src, chosen = false) {
  if (!src || src.unread) return "none";
  if (src.from === "own") return chosen ? "own" : "none";
  return src.defWhy && !chosen ? "none" : "default";
}
// set agent build's arguments: the workspace's own (an id and its run) or taken out (null); flags (--workspace, --json) go
// before a "--", so a name starting with -- is a word. null for an id it can't take.
export function buildArgs(id, flags = [], run = null) {
  if (id == null) return ["set", "agent", "build", "every", "--me", ...flags];
  const m = /^(preset|agent):(.+)$/s.exec(String(id));
  if (!m || !OK_NAME.test(m[2])) return null;
  return ["set", "agent", "build", ...RUN_KEYS.flatMap((k) => (run?.[k] ? [`--${k}`, run[k]] : [])), "--me", ...flags, "--", m[1], m[2]];
}
