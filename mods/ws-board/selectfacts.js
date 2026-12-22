// selectfacts.js: selecting cards on the board (⌘-click, Ctrl-click on Linux and Windows) and the bar
// floating at the board's bottom while some are selected, as rules `node` can test (main.js keeps the
// selection and draws). It imports only parentfacts.js, which has no imports.
//
// - A card in the last column, a card with cards under it, a GROUP card and a card an agent is running on can't be
//   selected: refusal() says why, in the bar, for 4 seconds.
// - The selection is either loose cards (no parent) or cards under one parent, never both (a card has
//   one parent): barState() says how many, and why
//   Build together… is off when it is.
// - A card hidden by the board's search stays selected and counts; the bar says how many aren't shown.

import { isSliceCard } from "./parentfacts.js";

const low = (s) => String(s ?? "").trim().toLowerCase();
// A column's name as the board writes it ("todo" → "Todo").
const colLabel = (c) => { const s = String(c ?? ""); return s.charAt(0).toUpperCase() + s.slice(1).replace(/[-_]+/g, " "); };

// How long a refusal stays in the bar, and how long the refused card's border is amber.
export const REFUSAL_MS = 4000;
export const FLASH_MS = 1000;

// Whether a click selects rather than opens: ⌘ on macOS, Ctrl elsewhere.
export const selectsOnClick = (modifiers, platform) => Boolean(platform === "macos" ? modifiers?.platform : modifiers?.control);

// Why a card can't be selected, in the design's words, or null when it can.
// columns: the board's; kids: the cards under it on the board ([] for none); agent: the name of the
// agent running on it, or null. group: it's a GROUP card (kind: group), named by its title (it has no ticket id).
// off: why no agent may start on it (nobuildfacts.js cantBuild's sentence), or null.
export function refusal(card, { columns = [], kids = [], agent = null, group = false, off = null } = {}) {
  const cols = (columns ?? []).map(low);
  const last = cols[cols.length - 1];
  const col = cols.includes(low(card?.status)) ? low(card.status) : cols[0];
  const id = group && String(card?.title ?? "").trim() ? `“${String(card.title).trim()}”` : String(card?.id ?? "");
  if (cols.length && col === last) return `${id} is in ${colLabel(last)}: there's nothing left to build.`;
  if (off) return `${id}: ${off}`;
  // A GROUP card: its cards are built with its Build cards…; a group doesn't go into another.
  if (group) return `${id} is a group: use its Build cards….`;
  // A spec card: its slices are rows of its Slices table (slicefacts.js sliceView), not cards to select.
  if ((kids ?? []).some((k) => k?.row)) return `${id} holds its slices as rows: use its Build slices….`;
  if ((kids ?? []).length) {
    // A spec's parent when a card under it is a slice card (parentfacts.js isGroup), else a group's.
    const noun = kids.some(isSliceCard) ? "slices" : "cards";
    return `${id} has cards under it: use its Build ${noun}…, or select its ${noun}.`;
  }
  if (agent) return `${agent} is running on ${id}, so it's being built already.`;
  return null;
}

// What the bar shows. selected: the selected cards in the order they were picked, [{ id, parent }]
// with `parent` the id of the card it's under on the board (null for a loose card). parents: Map of a
// parent's id, lowercased → { id, group, builder } (builder: the name of its own agent running, or
// null). hidden: how many selected cards the search doesn't show. flash: a refusal to show now, or null.
// Returns { show, count, say, warn, can, kind, parent }: count the bold words ("" with nothing
// selected), say the sentence after it, warn whether it's amber, can whether Build together… can be
// pressed, kind "loose" or "picked" for the dialog, parent the id of the card they're under.
export function barState({ selected = [], parents = new Map(), hidden = 0, flash = null } = {}) {
  const list = (selected ?? []).filter(Boolean);
  const n = list.length;
  if (!n) return { show: Boolean(flash), count: "", say: flash ?? "", warn: Boolean(flash), can: false, kind: null, parent: null };
  const under = list.filter((c) => c.parent);
  const loose = list.filter((c) => !c.parent);
  // One card per parent, the first picked of each.
  const ups = under.filter((c, i) => under.findIndex((x) => low(x.parent) === low(c.parent)) === i);
  let count = `${n} selected`, say = null, warn = false, can = false, kind = null, parent = null;
  if (under.length && loose.length) {
    const a = under[0];
    say = `${a.id} is under ${a.parent}: build it from ${a.parent}, or select only loose cards.`;
    warn = true;
  } else if (ups.length > 1) {
    const [a, b] = ups;
    say = `${a.id} is under ${a.parent} and ${b.id} is under ${b.parent}: select cards of one of them.`;
    warn = true;
  } else if (under.length) {
    const p = parents.get(low(under[0].parent)) ?? { id: under[0].parent, group: false, builder: null };
    const noun = p.group ? "card" : "slice";
    parent = String(p.id);
    kind = "picked";
    if (n > 1) count = `${n} ${noun}s of ${p.id} selected`;
    if (p.builder) { say = `${p.id}'s builder is running: go to it to change what it builds.`; warn = true; }
    else if (n === 1) say = `Select another ${noun} of ${p.id}, or use ${under[0].id}'s Start.`;
    else can = true;
  } else {
    kind = "loose";
    if (n === 1) say = "Select one more card to build them together.";
    else can = true;
  }
  // A refusal takes the sentence's place for a moment; what the sentence said comes back after it.
  if (flash) { say = flash; warn = true; }
  if (hidden > 0) {
    if (say === null) say = `${hidden} not shown`;
    else count = `${count} · ${hidden} not shown`;
  }
  return { show: true, count, say: say ?? "Esc clears", warn, can, kind, parent };
}

// The selection kept: the files still selected that are on the board and can still be selected (a card
// deleted, moved to the last column, given cards under it or an agent leaves it). canSelect(card): true
// when it can. Returns the same Set when nothing left it, so the caller can tell.
export function keptSelection(selected, cards, canSelect) {
  const byFile = new Map((cards ?? []).filter(Boolean).map((c) => [String(c.file ?? ""), c]));
  const next = new Set();
  for (const f of selected ?? []) { const c = byFile.get(String(f)); if (c && canSelect(c)) next.add(f); }
  return next.size === (selected?.size ?? 0) ? selected : next;
}
