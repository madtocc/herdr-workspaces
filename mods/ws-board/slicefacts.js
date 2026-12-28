// slicefacts.js: how the board draws slice cards and the card they came from (Specs, option A),
// as rules `node` can test (main.js draws).
//
// - A card with `parent: <id>` (herdr-ws-spec spec cards writes it) is a slice of that card.
// - A parent card (one that cards on the board name) shows one quiet line, slicesLine's
//   "4 slices · 1 in review · 1 done", with a fold chevron; unfolded, a slim row per slice:
//   its id, its title and the column it's in. It has no Start, Worktree or Start with…: its work is
//   its slices.
// - A slice card whose parent is on the board says "Slice of ACM-7" under its title. Slice cards
//   stay in their own columns.
// - A group card (loose cards built together, parentfacts.js isGroup) is drawn the same way, in its own
//   words: "3 cards · 1 in review", and "Part of ACM-41" under each card under it.
// - A GROUP card (kind: group, tasks/group-<slug>.md, Build together…'s; ADR: loose-card groups have no ticket id)
//   holds its cards: a card whose parent: names one on the board isn't drawn in its column (Board and List), only
//   as a row of the group's fold (boardCards). Its parent: taken out, or the group card deleted, it's back. Only a
//   plain card is held (not a GROUP or spec card, nor one with cards of its own), and not while the GROUP card sits
//   in the last column and the card doesn't.
//
// - A spec card (`spec:` and a `## Slices` table, slicetable.js; ADR: a spec is one board card) is drawn the
//   same way from its rows: "4 slices · 1 in review", and unfolded a row per slice with its id, title, column,
//   its repo when the spec's rows name more than one, and its agent (main.js reads the Terminal cell). Cards
//   whose parent: names a spec card aren't folded under it: its slices are its rows.
//
// parentfacts.js, slicetable.js and inboxfacts.js here are byte-for-byte copies of ws-switcher's (a mod can't import
// from another mod's folder); change both together.

import { toTryOf } from "./inboxfacts.js";
import { slicesOf, slicesLine, isGroup } from "./parentfacts.js";
import { rowColumn, rowsDone, slicesSection, withSlicesSection } from "./slicetable.js";

const low = (s) => String(s ?? "").trim().toLowerCase();

// A column's name as the board writes it ("todo" → "Todo", "in-progress" → "In progress").
export const columnLabel = (c) => { const s = String(c ?? ""); return s.charAt(0).toUpperCase() + s.slice(1).replace(/[-_]+/g, " "); };

// The column a card sits in: its status when that is one of the board's columns, else the first.
export function columnOf(task, columns) {
  const cols = columns ?? [];
  return cols.includes(task?.status) ? task.status : cols[0];
}

// ids in the board's order: ACM-9 before ACM-10.
const byId = (a, b) => String(a.id ?? "").localeCompare(String(b.id ?? ""), undefined, { numeric: true, sensitivity: "base" });

// tasks: every card on the board (not only the ones a search shows), columns: the board's.
// Returns { parents: Map(parent id, lowercased → { kids, line, group, nest, id, title }), parentOf: Map(slice id, lowercased
// → the parent's id as its card has it), nested: Map(a card's file → the GROUP card's id holding it) }. nest: a GROUP
// card's entry (its cards are drawn only in its fold). Only parents that are cards on this board count: a
// card naming a parent that isn't here is drawn as any other card. A slice counts with the column
// it's drawn in, so the line agrees with the columns.
export function sliceView(tasks, columns, finish = null) {
  const list = tasks ?? [];
  const cards = new Map(list.map((t) => [low(t.id), t]));
  const parents = new Map();
  const parentOf = new Map();
  const nested = new Map(); // a card's file → the GROUP card's id it's drawn under (not in its column)
  // Spec cards first: their rows, as stand-ins the line and the rows read ({ row: true, id: the slice's, … }).
  for (const t of list) {
    if (!isSpecCard(t) || parents.has(low(t.id))) continue;
    const kids = t.rows.map((r) => ({ row: true, id: r.slice, slice: r.slice, spec: String(t.spec || t.deletedSpec).trim(), title: r.title || r.slice,
      status: rowColumn(r, columns), repo: r.repo || null, terminal: r.terminal || null, started: r.started || null, branch: r.branch || null }));
    parents.set(low(t.id), { kids, line: slicesLine(kids, columns, finish), group: false, rows: true, id: String(t.id), title: String(t.title ?? "") });
  }
  const owners = slicesOf(list);
  const last = (columns ?? [])[(columns ?? []).length - 1];
  for (const [pid, kids] of owners) {
    const parent = cards.get(pid);
    if (!parent || parents.get(pid)?.rows) continue;
    const sorted = [...kids].sort(byId);
    const counted = sorted.map((k) => ({ ...k, status: columnOf(k, columns) }));
    const nest = isGroupCard(parent);
    parents.set(pid, { kids: sorted, line: slicesLine(counted, columns, finish), group: nest || isGroup(sorted), nest, id: String(parent.id), title: String(parent.title ?? "") });
    for (const k of sorted) {
      parentOf.set(low(k.id), String(parent.id));
      if (nest && heldBy(parent, k)) nested.set(String(k.file ?? ""), String(parent.id));
    }
  }
  // A GROUP card with no card under it any more: its line says so; like any group it has no Start (its work is its cards).
  for (const t of list) if (isGroupCard(t) && !parents.has(low(t.id))) parents.set(low(t.id), { kids: [], line: "No cards under it", group: true, nest: true, id: String(t.id), title: String(t.title ?? "") });
  return { parents, parentOf, nested };

  // Whether a GROUP card holds a card out of its column. Only a plain card is held: a GROUP card, a spec card or a
  // card with cards of its own under another group (a parent: written by hand) stays in its column with "Part of …",
  // so nothing is drawn twice or put out of reach. And a GROUP card dragged to the last column doesn't hide a card
  // still before it: that card is back in its column until it's done too.
  function heldBy(group, k) {
    if (isGroupCard(k) || isSpecCard(k) || owners.has(low(k.id))) return false;
    if (last && columnOf(group, columns) === last && columnOf(k, columns) !== last) return false;
    return true;
  }
}

// A GROUP card: kind: group in its front matter (Build together… writes it; the id is group-<slug>, no ticket id).
export const isGroupCard = (t) => low(t?.kind) === "group";

// The cards a column or the List draws: shown (every card, or those the search matches) without the cards held by a
// GROUP card on the board (view.nested), which are rows of its fold. A search matching a held card shows its group
// card, where the card's row is. all: every card, in the board's order (the result keeps it).
export function boardCards(shown, all, view) {
  const nested = view?.nested ?? new Map();
  const keep = new Set();
  for (const t of shown ?? []) {
    const g = nested.get(String(t.file ?? ""));
    if (g === undefined) { keep.add(String(t.file ?? "")); continue; }
    const card = (all ?? []).find((x) => low(x.id) === low(g));
    if (card) keep.add(String(card.file ?? ""));
  }
  return (all ?? []).filter((t) => keep.has(String(t.file ?? "")));
}

// The Tasks side's search: the cards holding every typed word in their id, title, folder,
// agent or notes (any case), as the GitHub side's search matches its items.
export function searchCards(tasks, text) {
  const words = String(text ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return tasks;
  return tasks.filter((x) => {
    const hay = `${x.id ?? ""} ${x.title ?? ""} ${x.folder ?? ""} ${x.agent ?? ""} ${x.body ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

// A spec card: `spec:` and a Slices table with rows (a card with a table and no spec: is drawn as any other). One whose
// spec was deleted (deleted_spec:) keeps its rows.
export const isSpecCard = (t) => Array.isArray(t?.rows) && t.rows.length > 0 && Boolean(String(t?.spec ?? "").trim() || String(t?.deletedSpec ?? "").trim());

// The parent's entry for a card, or null when it has no slices on the board.
export const slicesFor = (view, task) => view?.parents?.get(low(task?.id)) ?? null;

// The muted line under a slice card's title, or null when its parent isn't on the board: "Slice of
// ACM-7", or "Part of ACM-41" under a group card.
export function sliceOfLine(view, task) {
  const p = view?.parentOf?.get(low(task?.id));
  if (!p) return null;
  return `${view.parents?.get(low(p))?.group ? "Part of" : "Slice of"} ${p}`;
}

// That line's tooltip: the line with the parent's title ("Part of ACM-41, Small fixes before launch").
export function sliceOfTip(view, task) {
  const line = sliceOfLine(view, task);
  if (!line) return null;
  const title = view.parents?.get(low(view.parentOf.get(low(task?.id))))?.title;
  return title ? `${line}, ${title}` : line;
}

// The fold's tooltip on a parent card: "Show the slices" / "Fold the cards" (a group).
export const foldTip = (entry, unfolded) => `${unfolded ? "Fold" : "Show"} the ${entry?.group ? "cards" : "slices"}`;

// Whether a card gets Start, Worktree and Start with…: not while it has slices on the board.
export const offersStart = (view, task) => !slicesFor(view, task);

// A slice's title in its parent's rows, without the parent's title in front of it ("Gift
// subscriptions · S1 Gift schema" under Gift subscriptions reads "S1 Gift schema"): the row is
// inside the parent already. Kept whole when nothing would be left or the front differs.
export function shortTitle(title, parentTitle) {
  const t = String(title ?? "").trim(), p = String(parentTitle ?? "").trim();
  if (!p || t.length <= p.length || t.slice(0, p.length).toLowerCase() !== p.toLowerCase()) return t;
  const m = /^\s*(?:·|:|-|–|—|\|)\s*(\S.*)$/.exec(t.slice(p.length));
  return m ? m[1] : t;
}

// The unfolded rows: [{ id, title, column, repo, terminal, started }] with the title shortened under its parent's and
// the column's name as the board writes it. repo: a spec card's row's, only when its rows name more than one repo
// (else null); terminal and started: its Terminal and Started cells (main.js asks whether its agent is live).
export function sliceRows(kids, columns, parentTitle) {
  const repos = new Set((kids ?? []).filter((k) => k?.row && k.repo).map((k) => low(k.repo)));
  return (kids ?? []).map((k) => ({ id: String(k.id ?? ""), title: shortTitle(k.title, parentTitle), column: columnLabel(columnOf(k, columns) ?? ""),
    repo: k?.row && repos.size > 1 ? k.repo || null : null, terminal: k?.row ? k.terminal || null : null, started: k?.row ? k.started || null : null }));
}

// From this column width (layout px; ws-board's columnWidth) a row is one line: id, title, column.
// Narrower, the title alone has too little room, so it takes the first line and id · column the
// second. 0 (width not known yet) draws one line.
export const ONE_LINE_ROWS = 220;
export const rowLines = (colWidth) => (colWidth > 0 && colWidth < ONE_LINE_ROWS ? 2 : 1);

// A fold's key in the board's memory: per workspace and parent, so two boards don't share one.
export const foldKey = (workspace, id) => `${workspace ?? ""}\u0000${low(id)}`;

// A card's text as the board writes a move: fields set (status: …), and when that is the board's last column (Done),
// every row of its Slices table there too, in the same write (slicetable.js rowsDone): the person closing a spec
// card closes its slices. Any other move leaves the rows. text: the text with the fields set already.
export function closedRows(text, fields, columns) {
  const cols = columns ?? [];
  const last = String(cols[cols.length - 1] ?? "").toLowerCase();
  return last && String(fields?.status ?? "").toLowerCase() === last ? rowsDone(text, cols).text : text;
}

// The body the task dialog saves when its notes were edited. The dialog holds the body as it was when it opened; an
// agent's spec start or spec done may have written the card's Slices table since, a phone (or an agent) its
// ## To try steps, and either of them the rest of its text. opened: the body the dialog opened with; edited: the
// dialog's body now; current: the card's body read at the save. For each of the three, on its own:
// - The file's wins when the person left it as it opened.
// - The person's when the file's didn't change, or says the same by now.
// - Both changed: { error: "slices" }, { error: "totry" } or { error: "text" } (nothing is saved; the dialog says to reopen
//   it). But text changed in two places that don't touch is no clash: both changes are kept.
// { body } or { error }.
export function bodyToSave({ opened = "", edited = "", current = "" } = {}) {
  const both = (of) => { const [o, e, c] = [opened, edited, current].map(of); return o !== c && e !== c && e !== o; };
  if (both(slicesSection)) return { error: "slices" };
  if (both(tryText)) return { error: "totry" };
  if (both(restText)) {
    const body = apart(opened, edited, current);
    return body === null ? { error: "text" } : { body };
  }
  // Into one of the two whole texts go the sections of the other one, where they're the ones that count.
  const theirs = restText(opened) !== restText(current) && restText(edited) !== restText(current);
  let body = theirs ? current : edited;
  const counts = (of) => (of(edited) === of(opened) ? current : edited);
  const slices = slicesSection(counts(slicesSection)), steps = counts(tryText);
  if (slicesSection(body) !== slices) body = withSlicesSection(body, slices);
  if (tryText(body) !== tryText(steps)) body = withTrySections(body, steps);
  return { body };
}
// The file's text with the person's change put in, or null when the two changes touch: at least one line with something
// on it, the same in all three, has to stand between them.
function apart(opened, edited, current) {
  const [o, e, c] = [opened, edited, current].map((t) => t.trim().split("\n")), same = (x, y) => x.trimEnd() === y.trimEnd();
  // What changed from o to another one: o's lines from .. to, and how many came in their place.
  const change = (n) => {
    let from = 0, end = 0;
    while (from < o.length && from < n.length && same(o[from], n[from])) from++;
    while (end < o.length - from && end < n.length - from && same(o[o.length - 1 - end], n[n.length - 1 - end])) end++;
    return { from, to: o.length - end, count: n.length - end - from };
  };
  const mine = change(e), theirs = change(c), between = (a, b) => a.to < b.from && o.slice(a.to, b.from).some((l) => l.trim());
  const at = between(mine, theirs) ? mine.from : between(theirs, mine) ? mine.from + theirs.count - (theirs.to - theirs.from) : null;
  if (at === null) return null;
  return [...c.slice(0, at), ...e.slice(mine.from, mine.from + mine.count), ...c.slice(at + mine.to - mine.from)].join("\n");
}
// The text without those two sections, to compare: line ends and empty lines don't count.
function restText(text) {
  const lines = bare(withSlicesSection(text, null));
  for (const { from, to } of trySections(lines).reverse()) lines.splice(from, to - from);
  return lines.map((l) => l.trimEnd()).filter(Boolean).join("\n");
}

// The ## To try sections of a text: [{ from, to }], the heading's line and the line behind the last one with something
// on it. Where one begins and ends is asked of toTryOf (inboxfacts.js), so there's one rule for it.
function trySections(lines) {
  const begins = (l) => toTryOf(`${l}\n- [ ] x`).total === 1;
  const ends = (l) => toTryOf(`## To try\n${l}\n- [ ] x`).total === 0;
  const out = [];
  let from = -1;
  const close = (to) => {
    if (from < 0) return;
    while (!lines[to - 1].trim()) to--;
    out.push({ from, to });
    from = -1;
  };
  lines.forEach((l, i) => {
    if (begins(l)) { close(i); from = i; } else if (ends(l)) close(i);
  });
  close(lines.length);
  return out;
}
const bare = (text) => String(text ?? "").split("\n").map((l) => l.replace(/\r$/, ""));
// The sections as one string to compare: line ends and blanks at a section's end don't count.
function tryText(text) {
  const lines = bare(text);
  return JSON.stringify(trySections(lines).map(({ from, to }) => lines.slice(from, to).join("\n").trimEnd()));
}

// text with its To try sections as current has them, each where it stands (another number of them: all where the first
// one stands); a text with none gets them before the heading current has behind them, else at its end.
function withTrySections(text, current) {
  const theirLines = bare(current), theirs = trySections(theirLines), blocks = theirs.map((s) => theirLines.slice(s.from, s.to));
  const s = String(text), cr = /\r\n/.test(s) ? "\r" : "";
  const raw = s.split("\n"), mine = trySections(bare(s));
  if (!mine.length) {
    const all = blocks.flatMap((b) => [...b, ""]);
    let next = theirs[0].to;
    while (next < theirLines.length && !theirLines[next].trim()) next++;
    const at = next < theirLines.length ? bare(s).indexOf(theirLines[next]) : -1;
    if (at < 0) return `${s.replace(/(\r?\n)*$/, "")}${cr}\n${cr}\n${all.slice(0, -1).join(`${cr}\n`)}`;
    raw.splice(at, 0, ...all.map((l) => l + cr));
    return raw.join("\n");
  }
  for (let i = mine.length - 1; i >= 0; i--) {
    const put = blocks.length === mine.length ? blocks[i] : i === 0 ? blocks.flatMap((b, k) => (k ? ["", ...b] : b)) : [];
    let { from, to } = mine[i];
    const end = raw[to - 1].endsWith("\r") ? "\r" : "";
    // Taken out: the empty lines behind it go with it.
    if (!put.length) while (to < raw.length && !raw[to].trim()) to++;
    raw.splice(from, to - from, ...put.map((l, k) => l + (k < put.length - 1 ? cr : end)));
  }
  return raw.join("\n");
}
