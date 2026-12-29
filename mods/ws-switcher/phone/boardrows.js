// The board as a phone gets it, out of cards that are read already (cards.js): rows, columns, pages and words. Pure: which column a
// card is in, their order, what a search finds, what's folded under what and who works on one are the board's own rules, loaded
// from the files the Mac's screens load. board.js reads what these need and answers the calls.

import crypto from "node:crypto";
import { boardOf, sortCards, agentOf, rowAgentOf, folderPath } from "../boardplan.js";
import { sliceView, slicesFor, sliceRows, boardCards, searchCards, columnOf, columnLabel, isGroupCard, isSpecCard } from "../slicefacts.js";
import { prUnits, prRef, samePr, slicesSection } from "../slicetable.js";
import { onlyShell } from "./engine.js";
import { chip, clean, staleOf } from "../prfacts.js";
import { short } from "./homes.js";

export const PAGE = 50, MOST = 200, WORDS = 200;
const PRIORITY = 40, LINE = 300;
const GITHUB = /^https:\/\/github\.com\/[\w.-]+\/([\w.-]+)\/pull\/\d+$/;
const low = (s) => String(s ?? "").trim().toLowerCase();
const text = (s, n = LINE) => short(s, n) || null;
const hash = (v, but) => crypto.createHash("sha256").update(JSON.stringify(v, but)).digest("hex");
// A number that stands for all of a value but when a pull request was read: that alone is nothing new.
export const numberOf = (v) => parseInt(hash(v, (k, x) => (k === "prs" && Array.isArray(x) ? x.map(({ at, ...p }) => p) : x)).slice(0, 12), 16);

// --- who works on it ---

// The engine's terminals as the board's rules take them. One whose own shell is back in front isn't live, and every other is looked
// at like an agent's, so it counts only in its card's own tab. tabs: a tab's name by its id.
export function terminalsFor(terminals, tabs) {
  return [...terminals].map((t) => {
    const live = t.live && !onlyShell(t, t.status?.state), tab = t.labels["herdr.tab"] ?? null;
    return { address: t.id, tab, tab_name: tabs.get(tab) ?? null, status: t.status?.state ?? null, program: { name: t.program }, state: live ? "live" : "finished", created_ms: t.made };
  });
}
// who: { known (the engine runs), terminals (as above), session(address) -> { state, name, id, made } or null when no phone may go there,
// away(address) -> the terminal, as above and as if it were live, when it's or was last in a workspace that's off, else null }
const UNKNOWN = { state: "unknown", name: null, session: null, made: null }, GONE = { ...UNKNOWN, state: "gone" };
const live = (who) => who.live ??= who.terminals.filter((t) => t.state === "live");
const shown = (who, address) => { const s = who.session(address); return s ? { state: s.state, name: s.name, session: s.id, made: s.made } : UNKNOWN; };
// Whether its agent stands, or stood last, in a workspace that's off, by the board's own rules: that it ended isn't told.
function isAway(terminal, who, rule) {
  const t = who.away?.(String(terminal).trim());
  return Boolean(t) && rule(t.tab === undefined ? [] : [t], [t])?.live === true;
}
export const awayOn = (r, who) => Boolean(String(r.terminal ?? "").trim()) && isAway(r.terminal, who, (ag, tm) => rowAgentOf(r.terminal, ag, tm, r.started)); // of a slice's row
function rowAgent(r, who) {
  if (!String(r.terminal ?? "").trim()) return null;
  if (!who.known || awayOn(r, who)) return UNKNOWN;
  const a = rowAgentOf(r.terminal, live(who), who.terminals, r.started);
  return a?.live ? shown(who, a.terminal) : GONE;
}
export function agentFor(card, who) {
  const rows = isSpecCard(card) ? card.rows.filter((r) => r.terminal) : [];
  if (!card.terminal && !rows.length) return null;
  if (!who.known || (card.terminal && isAway(card.terminal, who, (ag, tm) => agentOf(card, ag, tm)))) return UNKNOWN;
  if (card.terminal && agentOf(card, live(who), who.terminals)?.live) return shown(who, card.terminal);
  return rows.map((r) => rowAgent(r, who)).find((a) => a !== GONE) ?? GONE;
}

// --- its pull requests ---

// items: the watcher's own (~/.herdr/runner/prs.json), by the card's file and, of a spec card, by its repo and branch. at: when
// GitHub was really read. A label stays however old it is, because `at` says so, unless reading has failed for as long as the
// Mac takes it away for (prfacts.js staleOf).
export function prsOf(card, ws, items, now = Date.now()) {
  const out = [];
  for (const u of prUnits({ ...card, folder: card.folder || ws.root || "", rows: card.rows?.length ? card.rows : null })) {
    const e = Object.hasOwn(items, u.key) ? items[u.key] : null, repo = u.multi ? text(u.repo, 80) : null, c = chipOf(e, u, now);
    if (c) out.push({ number: Number.isInteger(c.number) ? c.number : null, url: GITHUB.test(c.url ?? "") ? c.url : null, label: short(c.label, 80), tone: c.tone, at: Number.isFinite(e.at) ? e.at : null, repo });
    else if (prRef(u.pr)) out.push({ number: Number(prRef(u.pr).split("#")[1]), url: GITHUB.test(u.pr) ? u.pr : null, label: "", tone: "dim", at: null, repo });
  }
  return out;
}
// What was read, in the Mac's words, or null: nothing yet, or it was of another one than the card names since. A try to read
// the new one that failed leaves the old one's facts there. follow: a newer one on the branch, which the watcher took up itself.
function chipOf(e, u, now) {
  if (!e?.f || typeof e.f !== "object") return null;
  const { f } = e, asked = e.want === undefined || e.want === `${u.pr ?? ""}|${u.branch ?? ""}`, number = prRef(u.pr).split("#")[1];
  const its = u.pr ? samePr(u.pr, f.url) || (e.follow && samePr(e.follow, f.url)) || (asked && Number(number) === f.number) : low(f.branch) === low(clean(u.branch));
  try { return its ? chip(f, staleOf(e, now)) : null; } catch { return null; }
}

// --- the board ---

// A workspace's cards in the board's order and its columns. list: cards.js of().
export function shelfOf(ws, list) {
  const b = boardOf(ws), columns = [...new Set(b.columns)], by = new Map(list.map((e) => [e.card, e])), cards = sortCards(list.map((e) => e.card));
  return { ws, columns, start: b.start, finish: b.finish, cards, view: sliceView(cards, columns, b.finish), entry: (c) => by.get(c) };
}
export const columnsOf = (s) => s.columns.map((col) => ({ col, name: columnLabel(col) }));
// As written, and one in full under the person's home with ~.
function folderOf(folder, home) {
  const f = String(folder ?? "").trim();
  return text(f === home ? "~" : f.startsWith(`${home}/`) ? `~${f.slice(home.length)}` : f);
}
// What a phone may change on a card (cardset.js), as `card` says it. text: null when it's too long to be sent whole. e: cards.js entryOf().
export const sixOf = (e, columns, home) => ({ title: short(e.card.title, LINE), col: columnOf(e.card, columns), priority: text(e.card.priority, PRIORITY), folder: folderOf(e.card.folder, home), runs: text(e.card.agent, 80), text: e.whole ? e.text : null });
// ctx: { who, items, home, now }
export function rowOf(s, card, { who, items, home, now }) {
  const e = s.entry(card), fold = slicesFor(s.view, card), group = isGroupCard(card), t = e.tries, { title, col, priority, folder } = sixOf(e, s.columns, home);
  return {
    card: e.name, id: group ? null : short(card.id, 80), title, col, priority, folder,
    kind: group || fold?.group ? "group" : fold ? "spec" : "card", line: fold?.line ?? null, agent: agentFor(card, who), prs: prsOf(card, s.ws, items, now),
    try: t.total ? { all: t.total, open: t.unchecked, failed: t.failed } : null,
  };
}
// Which cards these words find, one a group card holds by its group card, by column.
export function foundIn(s, words) {
  const found = boardCards(searchCards(s.cards, words), s.cards, s.view), by = new Map(s.columns.map((c) => [c, []]));
  for (const c of found) by.get(columnOf(c, s.columns)).push(c);
  return by;
}
// The answer to `board`, but for `at`. n is of the whole board with these words, so every page of one state has the same.
export function boardAnswer(s, ctx, { col, words, from, most } = {}) {
  const said = typeof words === "string" ? words.slice(0, WORDS) : "", found = foundIn(s, said), rows = new Map([...found].map(([c, list]) => [c, list.map((x) => rowOf(s, x, ctx))]));
  const columns = columnsOf(s).map((c) => ({ ...c, count: rows.get(c.col).length })), has = (c) => rows.get(c)?.length > 0;
  const one = rows.has(col) ? col : has(s.start) ? s.start : s.columns.find(has) ?? s.columns[0], all = rows.get(one);
  const at = Number.isSafeInteger(from) && from > 0 ? from : 0, cards = all.slice(at, at + (Number.isSafeInteger(most) ? Math.min(Math.max(most, 1), MOST) : PAGE));
  return { state: "here", n: numberOf([s.start, s.finish, columns, said, [...rows]]), start: s.start, finish: s.finish, columns, col: one, words: said, from: at, all: at + cards.length >= all.length, count: all.length, cards };
}
// The answer to `boards`, but for `at`. shelves: [{ s, ctx }] in the order of the workspaces; broken: ids. A shelf's `marks`
// (by card name: { key, was, how, away }) are of the finish column's cards, which can be put away in Needs you (away.js).
// away: the phone asked for them: a hidden card says so and is whole; else it has no steps (`try`), so it's not among what's left to
// try, and nothing else is told. n counts what's hidden either way, so it changes when something is hidden or brought back.
export function boardsAnswer(shelves, broken, { away = false } = {}) {
  const boards = [], rows = [];
  for (const { s, ctx } of shelves) {
    const found = foundIn(s, ""), mine = [...new Set([s.finish, s.start])].flatMap((c) => found.get(c) ?? []);
    if (!mine.length) continue;
    const named = (col) => ({ col, name: columnLabel(col), count: found.get(col)?.length ?? 0 });
    boards.push({ ws: s.ws.id, start: named(s.start), finish: named(s.finish) });
    rows.push(...mine.map((c) => ({ ws: s.ws.id, ...rowOf(s, c, ctx), ...s.marks?.get(s.entry(c).name) })));
  }
  const more = broken.length ? { broken } : {}, n = numberOf([boards, broken, rows]);
  const cards = rows.slice(0, MOST).map((r) => (away || !r.how ? r : (({ key, was, how, away: hidden, ...plain }) => (hidden ? { ...plain, try: null } : plain))(r)));
  return { n, boards, ...more, cards, count: rows.length, all: cards.length === rows.length };
}

// --- one card ---

// What stands for the section with the steps as it is, out of wholeTryOf(): each one's words, box, note, day and its pictures'
// names, and what stands around them ("Open" under Phone isn't "Open" under Mac). Not the rest of the card. sum: cards.js worked
// it out before it cut something off.
export const trySum = (tries) => tries.sum ?? hash([tries.items.map((x) => [x.text, x.checked, x.failed ? [x.failed.day, x.failed.said, x.failed.pics] : null, x.before ?? null, x.more ?? null]), tries.after ?? null]).slice(0, 16);
// The steps as a phone gets them, or null for none, out of inboxfacts.js wholeTryOf() (toTryOf() doesn't have all of it). there(path): whether that picture is still here; sent(step): when its words went
// to an agent, in ms, or null.
export function tryOf(tries, { there = () => false, sent = () => null } = {}) {
  if (!tries.total) return null;
  const steps = tries.items.map((x, n) => {
    const bad = x.checked ? null : x.failed ?? null;
    return { n, text: x.text, is: x.checked ? "done" : bad ? "failed" : "open", said: bad ? bad.said ?? "" : null, day: bad?.day ?? null, pics: bad ? (bad.pics ?? []).filter(there).length : null, sent: bad ? sent(x) : null, before: x.before, more: x.more };
  });
  return { sum: trySum(tries), all: tries.total, open: tries.unchecked, failed: steps.filter((x) => x.is === "failed").length, steps, after: tries.after };
}
// Where in a card's text its steps and its slices stand, with their headings: [from, length] or null, by the lines that toTryOf()
// took its first step from and by slicesSection().
export function cutsOf(body, tries, slices) {
  let steps = null, table = null;
  const lines = body.split("\n"), head = (l) => /^#{1,2}\s/.test(l), first = tries.items[0]?.line;
  if (first < lines.length) { // else there's none, or it's in what was cut off
    let a = first, z = a + 1;
    while (a > 0 && !head(lines[a])) a--;
    while (z < lines.length && !head(lines[z])) z++;
    const from = lines.slice(0, a).reduce((n, l) => n + l.length + 1, 0);
    steps = [from, Math.min(lines.slice(a, z).reduce((n, l) => n + l.length + 1, 0), body.length - from)];
  }
  const section = slices ? slicesSection(body) : null, at = section ? `\n${body}`.indexOf(`\n${section}`) : -1;
  if (at >= 0) table = [at, section.length + /^\s*/.exec(body.slice(at + section.length))[0].length];
  return { try: steps, slices: table };
}
// The slices of a spec card, in the table's order, or null.
export function slicesOf(s, card, who) {
  const fold = slicesFor(s.view, card);
  if (!fold?.rows) return null;
  return sliceRows(fold.kids, s.columns, card.title).map((r, i) => {
    const kid = fold.kids[i], col = columnOf(kid, s.columns);
    return { slice: short(r.id, 20), title: short(r.title, LINE), col, name: r.column, repo: text(r.repo, 80), agent: rowAgent(kid, who), branch: text(kid.branch, 200) };
  });
}
// The cards under a group card as rows, whatever column they're in, or null for any other card. All that its line counts, so also
// one that stands in its own column beside it.
export function heldBy(s, card, ctx) {
  const fold = slicesFor(s.view, card);
  return isGroupCard(card) || fold?.group ? s.cards.filter((c) => fold.kids.includes(c)).map((c) => rowOf(s, c, ctx)) : null;
}
// The folder its work lies in, by its full path, or null.
export const treeOf = (card, ws, home) => (card.worktree ? folderPath(ws, card.worktree, home) : null);
// The answer to `card`, but for `at`. starting: who's being started on it. owed: the agent that it can't name yet (owes.js), or null. spec: board.js found it; there(path): whether that worktree's folder is; back: what
// became of what was sent to its agent, { back, sent(step) }, or null.
export function cardAnswer(s, card, ctx, { spec, there, picture, back, starting = null, owed = null }) {
  const e = s.entry(card), slices = slicesOf(s, card, ctx.who), tree = treeOf(card, s.ws, ctx.home);
  const said = {
    ...rowOf(s, card, ctx), try: tryOf(e.tries, { there: picture, ...(back?.sent && { sent: back.sent }) }), columns: columnsOf(s), start: s.start, finish: s.finish,
    text: e.text, cuts: cutsOf(e.text, e.tries, slices), size: e.size, whole: e.whole, sum: e.sum, runs: sixOf(e, s.columns, ctx.home).runs, slices, cards: heldBy(s, card, ctx), spec,
    tree: tree ? { name: short(tree.split("/").at(-1), 120), branch: text(card.branch, 200), there: there(tree) } : null, back: back?.back ?? null, starting, rest: owed ? "later" : null,
  };
  if (owed) said.agent = agentFor({ ...card, terminal: owed.session, tab: owed.set.tab }, ctx.who);
  return { state: "here", n: numberOf(said), ...said };
}
// All of a workspace's board that a phone which follows it hears of: each card's file, who works on it and on its slices, and its
// pull requests' words. A word that only counts as the same or another one.
export function wordOf(s, ctx, backs = null) {
  return numberOf([s.start, s.finish, s.columns, backs, s.cards.map((c) => ({ sum: s.entry(c).sum, card: s.entry(c).name, prs: prsOf(c, s.ws, ctx.items, ctx.now), agent: agentFor(c, ctx.who), slices: (slicesOf(s, c, ctx.who) ?? []).map((x) => x.agent) }))]);
}
