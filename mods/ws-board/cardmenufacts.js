// cardmenufacts.js: what a card offers, column by column, as rules `node` can test (main.js draws them).
// It has no imports (columnName is slicefacts.js' columnLabel, written again so it stands alone).
//
// A card shows only its next step under its title, and its ⋯ (on hover, at the right of its id line) and its
// right-click open one menu with the rest:
// - before the board's start column (Backlog, Todo): Start and Worktree (Worktree left out when it has its
//   worktree already: Start runs there); the menu has Start with….
// - from the start column to before the finish column (Doing): the same while it never had an agent; once its
//   agent ended, Continue (Start again, in its worktree when it has one), Open PR… when it can open one (openPr,
//   openprfacts.js) and "Agent ended"; the menu has Start with….
// - from the finish column to before the last (Review): no "Agent ended" (its agent finished and handed it over), and
//   Open PR… its only button when it can open one; the menu has Continue with review notes… (Start with…, on its branch).
// - the last column (Done): no buttons.
// - a live agent on it: its status and Go to, as before; the menu has Go to.
// - a parent card with slices or a group card's cards: its Build button, as before (main.js), and Open PR… where a
//   card gets it (a spec card: one per repo, main.js draws them); the menu has only the moves and Open card, since
//   Start isn't offered there.
// - a spec card with stalled slices (a row in flight whose builder closed: boardplan.js planOf): "Put back S1" ("Put
//   back S1, S2"), which runs herdr-ws-spec spec unstart for them, as Specs' Put back does.
// - the card of a spec that was withdrawn or declined (off: nobuildfacts.js cantBuild's short words): its Start,
//   Continue or Build button is drawn off with those words beside it, Worktree and Put back are left out, and Start
//   with… in the menu is off with them too. Open PR… stays.
// Every menu then has a move to the column before and the one after the card's, and Open card, last.

const low = (v) => String(v ?? "").trim().toLowerCase();
export const columnName = (c) => { const s = String(c ?? ""); return s.charAt(0).toUpperCase() + s.slice(1).replace(/[-_]+/g, " "); };

// Where a column sits: "before" the start column, "doing" (start up to finish), "review" (finish up to the last),
// "done" (the last). A column the board doesn't list counts as its first. Without a start column, the board's
// third (as boardOf picks it); without a finish column, the last.
export function phaseOf(column, columns = [], start = null, finish = null) {
  const cols = (columns ?? []).map(low);
  if (!cols.length) return "before";
  const at = Math.max(0, cols.indexOf(low(column)));
  const last = cols.length - 1;
  const s = cols.includes(low(start)) ? cols.indexOf(low(start)) : Math.min(2, last);
  const f = cols.includes(low(finish)) ? cols.indexOf(low(finish)) : last;
  if (at === last) return "done";
  if (at >= f) return "review";
  if (at >= s) return "doing";
  return "before";
}

// Whether a card in this phase offers Open PR… (when it can open one): Review, and Doing once its agent ended; never
// while an agent runs on it. main.js reads git only for the cards this says yes to.
export const offersOpenPr = (phase, live, ended) => !live && (phase === "review" || (phase === "doing" && Boolean(ended)));

// What the card shows and its menu has. card: { column, live (an agent runs on it), ended (it had one, gone now),
// tree (its worktree is there), parent (it builds slices or cards instead of starting), openPr (git says it can open
// a pull request: openprfacts.js), stalled (a spec card's stalled slices' ids, asked only when the menu opens), off (why no agent may start on it, or null) }; board: { columns, start, finish }. → { phase, buttons: ["start", "worktree"] |
// ["continue", "openpr"?] | ["openpr"] | [], ended: whether "Agent ended" shows, menu: [{ id, label, column?, slices?, sep?, off? }] }.
export function cardActions(card = {}, board = {}) {
  const columns = (board.columns ?? []).map(low);
  const phase = phaseOf(card.column, columns, board.start, board.finish);
  const live = Boolean(card.live), ended = !live && Boolean(card.ended), parent = Boolean(card.parent);
  const off = card.off ? { off: String(card.off) } : {};
  const pr = Boolean(card.openPr) && offersOpenPr(phase, live, ended) ? ["openpr"] : [];
  let buttons = [];
  const menu = [];
  if (live) {
    menu.push({ id: "goto", label: "Go to its agent" });
  } else if (!parent) {
    if (phase === "before" || (phase === "doing" && !ended)) {
      buttons = card.tree || card.off ? ["start"] : ["start", "worktree"];
      menu.push({ id: "startwith", label: "Start with…", ...off });
    } else if (phase === "doing") {
      buttons = ["continue", ...pr];
      menu.push({ id: "startwith", label: "Start with…", ...off });
    } else if (phase === "review") {
      buttons = pr;
      menu.push({ id: "startwith", label: "Continue with review notes…", ...off });
    }
  } else {
    buttons = pr;
  }
  const stalled = (Array.isArray(card.stalled) ? card.stalled : []).map(String).filter(Boolean);
  if (stalled.length && !card.off) menu.push({ id: "putback", label: `Put back ${stalled.join(", ")}`, slices: stalled });
  // The neighbours: the column before the card's and the one after (none past the ends).
  const at = Math.max(0, columns.indexOf(low(card.column)));
  const moves = [at - 1, at + 1].filter((i) => i >= 0 && i < columns.length)
    .map((i) => ({ id: `move:${columns[i]}`, label: `Move to ${columnName(columns[i])}`, column: columns[i] }));
  moves.forEach((m, i) => menu.push(i === 0 && menu.length ? { ...m, sep: true } : m));
  menu.push({ id: "open", label: "Open card", sep: menu.length > 0 });
  return { phase, buttons, ended: ended && (phase === "before" || phase === "doing"), menu };
}

// Put back runs once at a time for a card (main.js putBack): its file goes in when spec unstart starts and out when it
// answers. The card still lists its slices as stalled until its file is read again, so the menu leaves Put back out
// meanwhile (hide), and a press that comes anyway is dropped (begin says no). begin(file): whether it may start now.
export function putBackGate() {
  const on = new Set();
  return {
    begin: (file) => { if (!file || on.has(file)) return false; on.add(file); return true; },
    end: (file) => { on.delete(file); },
    has: (file) => on.has(file),
    hide: (file, stalled) => (on.has(file) ? [] : stalled),
  };
}

// The menu's height in the popup (5px padding top and bottom, its title line, 31px a row, 9px a separator).
export const cardMenuHeight = (menu = []) => 10 + 25 + menu.length * 31 + menu.filter((m) => m.sep).length * 9;

// Where the ⋯'s menu goes: under the button, in window points (the press's bounds), or null (at the pointer).
export function menuAt(bounds) {
  if (!bounds) return null;
  const x = bounds.origin?.x ?? bounds.x, y = bounds.origin?.y ?? bounds.y, h = bounds.size?.height ?? bounds.height;
  return [x, y, h].every((n) => typeof n === "number" && isFinite(n)) ? { x: Math.max(0, x), y: y + h + 4 } : null;
}
