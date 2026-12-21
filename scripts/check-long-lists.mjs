#!/usr/bin/env node
// Long lists stay drawn: for lists of 200, counts what each screen would draw in one render against that screen's
// ceiling, with the code the screen draws by (its own facts file, which its main.js imports), never a copy of its
// numbers. Herdr cuts a render off after 50 ms and a screen drawn whole past that stays on "This view could not be
// re-rendered". Run by scripts/check.sh; offline, reads only this repo.
//
//   node scripts/check-long-lists.mjs
//
// One line per failure, `check: <what> — <fix>`, naming the screen, and exit 1 when any failed. For each case it
// counts the first draw, then presses "Show 20 more" on every list until its end (and "Show 20 earlier" back to its
// start), counting each draw: the screen may draw its ceiling, plus one pinned row (a card that just landed) at most.
//
// A screen that draws a list from data that grows gets an entry in SCREENS: the mod, the facts file its main.js
// draws by, the names main.js must import from it, guards(main) (what in main.js must draw from that file's result,
// so a render path that goes back to the whole list fails here), and its cases. A case: a name, the ceiling, and
// draw(paged) giving { windows, count }: every list's window (longlistfacts.js windowOf's shape) and how many rows that
// draw holds; search: a search is typed, so nothing pages; pin: one row is pinned.
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const at = (p) => join(root, p);
const load = (p) => import(pathToFileURL(at(p)).href);
let failed = 0;
const fail = (what, fix) => { failed++; console.log(`check: ${what} — ${fix}`); };

const N = 200;
// n rows with ids <prefix>-0 …
const rows = (n, prefix) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i}` }));
// The board's columns as a workspace with no board settings has them (boardplan.js), and a narrower one of three.
const { boardOf } = await load("mods/ws-board/boardplan.js");
// The board's columns holding these many cards (by name; the rest empty), as cards with a status.
const cardsOf = (counts) => Object.entries(counts).flatMap(([key, n]) => rows(n, key).map((x) => ({ ...x, status: key })));
// n column names (wide GitHub projects and boards with many columns).
const many = (n) => Array.from({ length: n }, (_, i) => `col${i + 1}`);

// The board's Tasks side (Board and List views) and its GitHub view (as a board and as a list): boardlistfacts.js
// boardDraw, with the sections built by its sectionsOf as main.js builds them.
function boardCases(m) {
  const out = [];
  const shapes = [
    ["200 cards in Todo", { todo: N }],
    ["200 cards over Todo, Doing and Review, 66 in Done", { todo: 67, doing: 67, review: 66, done: 66 }],
    ["200 cards in each column", { backlog: N, todo: N, doing: N, review: N, done: N }],
    ["200 in Todo, a few elsewhere", { todo: N, doing: 2, review: 3, done: 1 }],
  ];
  const wide = (n) => [`200 cards in each of ${n} columns`, Object.fromEntries(many(n).map((c) => [c, N])), many(n)];
  const sets = [["", boardOf({}).columns, shapes], [" (3 columns)", ["todo", "doing", "done"], shapes],
    ...[7, 10, 12].map((n) => { const [name, counts, cols] = wide(n); return [` (${n} columns)`, cols, [[name, counts]]]; })];
  // A board's draw for a case: paged { key, end, fold? } goes to the columns' paging or the folds' (fold: true).
  const drawOf = (view, secs, opts = {}) => (paged) => {
    const d = m.boardDraw(view, secs, { ...opts, paged: paged && !paged.fold ? paged : null, foldPaged: paged?.fold ? paged : null });
    return { windows: [...d.sections.map((x) => x.w), ...[...d.folds.values()].map((w) => ({ ...w, fold: true }))], count: m.drawnRows(d) };
  };
  for (const [cname, cols, shps] of sets) for (const [view, vlabel, shut] of [["board", "Board view", []], ["list", "List view (Done folded)", ["done"]], ["list", "List view (all open)", []]]) {
    const label = vlabel + cname;
    for (const [name, counts] of shps) {
      const secs = m.sectionsOf(cols, cardsOf(counts), (x) => x.status, (c) => shut.includes(c));
      const ceiling = m.ceilingOf(view);
      out.push({ name: `Board, ${label}: ${name}`, ceiling, draw: drawOf(view, secs) });
      out.push({ name: `Board, ${label}: ${name}, a search typed`, ceiling, search: true, draw: drawOf(view, secs, { searching: true }) });
      out.push({ name: `Board, ${label}: ${name}, a card landed past the drawn ones`, ceiling, pin: true, draw: drawOf(view, secs, { pin: `${cols[0]}-150` }) });
      // Every drawn card a GROUP card unfolded on 200 slice rows.
      out.push({ name: `Board, ${label}: ${name}, every card's fold open on 200 rows`, ceiling, draw: drawOf(view, secs, { foldsOf: () => N }) });
    }
  }
  for (const [label, names, shut] of [["GitHub view", ["Todo", "In Progress", "Done"], ["Done"]], ["GitHub view, Done open", ["Todo", "In Progress", "Done"], []],
    ...[7, 10, 12].map((n) => [`GitHub view (${n} columns)`, many(n), []])]) {
    const secs = names.map((key) => ({ key, items: rows(N, key), shut: shut.includes(key) }));
    out.push({ name: `Board, ${label}: 200 items in each column`, ceiling: m.ceilingOf("github"), draw: drawOf("github", secs) });
    out.push({ name: `Board, ${label}: 200 items in each column, a search typed`, ceiling: m.ceilingOf("github"), search: true, draw: drawOf("github", secs, { searching: true }) });
  }
  return out;
}

// main.js draws every card, row and item from boardDraw's rows, and every fold's rows through its window.
function boardGuards(main) {
  const bad = [];
  const seen = new Set();
  for (const x of main.matchAll(/([\w.$]+)\.map\(\(\w+\) => this\.(card|row|ghCard|ghRow)\(/g)) {
    seen.add(x[2]);
    if (!/(^|\.)rows$/.test(x[1])) bad.push(`this.${x[2]}() is drawn from ${x[1]}, not boardDraw's rows`);
  }
  for (const k of ["card", "row", "ghCard", "ghRow"]) if (!seen.has(k)) bad.push(`no "<…>.rows.map((x) => this.${k}(" found (renamed? update boardGuards)`);
  const folds = [...main.matchAll(/const (\w+) = [^;\n]*sliceRows\(/g)].map((x) => x[1]);
  if (!folds.length) bad.push("no sliceRows( found (renamed? update boardGuards)");
  for (const v of folds) if (!new RegExp(String.raw`drawnOf\(${v},`).test(main)) bad.push(`a fold's rows (${v}) aren't drawn through drawnOf(${v}, …)`);
  return bad;
}

const SCREENS = [
  { screen: "the board (ws-board)", mod: "ws-board", file: "boardlistfacts.js", uses: ["boardDraw", "sectionsOf"], guards: boardGuards, cases: boardCases },
];

for (const s of SCREENS) {
  const path = `mods/${s.mod}/${s.file}`, rule = `mods/${s.mod}/longlistfacts.js`;
  if (!existsSync(at(path)) || !existsSync(at(rule))) { fail(`${s.screen}: ${existsSync(at(path)) ? rule : path} is missing`, "restore it, or take the screen out of scripts/check-long-lists.mjs"); continue; }
  const main = readFileSync(at(`mods/${s.mod}/main.js`), "utf8");
  const imports = [...main.matchAll(new RegExp(String.raw`import\s*\{([^}]*)\}\s*from\s*["']\./${s.file.replace(/\./g, "\\.")}["']`, "g"))].flatMap((x) => x[1].split(",").map((w) => w.trim().split(/\s+as\s+/)[0]));
  for (const u of s.uses) if (!imports.includes(u)) fail(`${s.screen}: mods/${s.mod}/main.js doesn't import ${u} from ./${s.file}`, "draw its lists by that file, so this check counts what the screen draws");
  for (const g of s.guards ? s.guards(main) : []) fail(`${s.screen}: mods/${s.mod}/main.js: ${g}`, `draw each list from ${s.file}'s result`);
  let m, r;
  try { m = await load(path); r = await load(rule); } catch (e) { fail(`${s.screen}: ${path} doesn't load (${String(e?.message ?? e).split("\n")[0]})`, "fix it: it must load under plain Node"); continue; }
  const cases = s.cases(m);
  if (!cases.length) fail(`${s.screen}: no cases`, "give it at least one list of 200 in scripts/check-long-lists.mjs");
  for (const c of cases) {
    const most = c.ceiling + (c.pin ? 1 : 0);
    const over = (d, how) => {
      if (d.count > most) { fail(`${s.screen}: ${c.name}${how} draws ${d.count} rows, over its ceiling of ${c.ceiling}${c.pin ? " plus the pinned one" : ""}`, `draw by ${s.file}, or lower what it gives`); return true; }
      return false;
    };
    const first = c.draw(null);
    if (over(first, "")) continue;
    if (!first.windows.some((w) => w.to > w.from) && first.windows.some((w) => w.total > 0)) fail(`${s.screen}: ${c.name} draws no rows`, `give each list at least its first rows in ${s.file}`);
    // Every list pressed to its end and back, one at a time, every draw counted (with a search typed, nothing pages).
    const press = (w, f) => ({ ...f(w), ...(w.fold ? { fold: true } : {}) });
    const find = (d, key, fold) => d.windows.find((w) => w.key === key && Boolean(w.fold) === Boolean(fold));
    // Which lists get walked: all of them, or with many (wide boards, open folds) the first and the last, and the first
    // fold, to keep the check to a few seconds.
    const lists = first.windows.filter((w) => !w.fold), folds = first.windows.filter((w) => w.fold);
    const walk = c.search ? [] : [...(lists.length > 5 ? [lists[0], lists[lists.length - 1]] : lists), ...folds.slice(0, 1)];
    for (const start of walk) {
      const key = start.key, fold = start.fold;
      let d = first, w = start, n = 0, bad = false;
      while (w && w.more > 0 && n++ < N) {
        const to = w.to;
        d = c.draw(press(w, r.pressMore));
        if ((bad = over(d, ` after Show more on ${key} (${n}×)`))) break;
        w = find(d, key, fold);
        if (!w || w.to <= to) { fail(`${s.screen}: ${c.name}: Show more on ${key} doesn't move past row ${to}`, "each press must draw the next rows (longlistfacts.js pressMore)"); bad = true; break; }
      }
      if (bad || !w) continue;
      if (w.more > 0) { fail(`${s.screen}: ${c.name}: Show more on ${key} never reaches its last row`, "check longlistfacts.js pressMore"); continue; }
      n = 0;
      while (w && w.from > 0 && n++ < N) {
        d = c.draw(press(w, r.pressEarlier));
        if (over(d, ` after Show earlier on ${key}`)) break;
        w = find(d, key, fold);
      }
    }
  }
}
process.exit(failed ? 1 : 0);
