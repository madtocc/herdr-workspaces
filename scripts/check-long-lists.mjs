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
const noted = new Set();
const fail = (what, fix) => { failed++; console.log(`check: ${what} — ${fix}`); };

const N = 200;
// What an untimed screen's ceiling is held to: the board's real-card 30 (a real card with an agent costs about 1 ms).
const REAL_CARD_ROWS = 30;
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
      const ceiling = m.ceilingOf(view), timed = m.timedOf(view);
      out.push({ name: `Board, ${label}: ${name}`, ceiling, timed, draw: drawOf(view, secs) });
      out.push({ name: `Board, ${label}: ${name}, a search typed`, ceiling, timed, search: true, draw: drawOf(view, secs, { searching: true }) });
      out.push({ name: `Board, ${label}: ${name}, a card landed past the drawn ones`, ceiling, timed, pin: true, draw: drawOf(view, secs, { pin: `${cols[0]}-150` }) });
      // Every drawn card a GROUP card unfolded on 200 slice rows.
      out.push({ name: `Board, ${label}: ${name}, every card's fold open on 200 rows`, ceiling, timed, draw: drawOf(view, secs, { foldsOf: () => N }) });
    }
  }
  for (const [label, names, shut] of [["GitHub view", ["Todo", "In Progress", "Done"], ["Done"]], ["GitHub view, Done open", ["Todo", "In Progress", "Done"], []],
    ...[7, 10, 12].map((n) => [`GitHub view (${n} columns)`, many(n), []])]) {
    const secs = names.map((key) => ({ key, items: rows(N, key), shut: shut.includes(key) }));
    out.push({ name: `Board, ${label}: 200 items in each column`, ceiling: m.ceilingOf("github"), timed: m.timedOf("github"), draw: drawOf("github", secs) });
    out.push({ name: `Board, ${label}: 200 items in each column, a search typed`, ceiling: m.ceilingOf("github"), timed: m.timedOf("github"), search: true, draw: drawOf("github", secs, { searching: true }) });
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

// Specs' four tabs (Decisions, Specs, Docs, Maps): speclistfacts.js specsDraw, with the groups built by viewfacts.js
// groupsOf / groupItems as main.js builds them.
async function specsCases(m) {
  const v = await load("mods/ws-specs/viewfacts.js"), mv = await load("mods/ws-specs/mapviewfacts.js");
  const tabs = [
    { tab: "Decisions", keys: v.GROUPS.map((g) => g.key), item: (g, i) => ({ id: `d-${g}-${i}`, title: `Decision ${g} ${i}`, group: g, status: "accepted" }),
      groups: (items, q) => v.groupsOf(items, { q }), keyOf: v.keyOf,
      detail: [["the selected decision has 200 reviews and 200 unreviewed branches", [{ key: "reviews", total: N }, { key: "notReviewed", total: N }]], ["the selected decision has 3 reviews", [{ key: "reviews", total: 3 }]]] },
    { tab: "Specs", keys: v.SPEC_GROUPS.map((g) => g.key), item: (g, i) => ({ id: `s-${g}-${i}`, title: `Spec ${g} ${i}`, group: g, status: "accepted", file: `s-${g}-${i}/spec.md`, slices: [] }),
      groups: (items, q) => v.specGroupsOf(items, { q, ctx: {} }), keyOf: v.specKey },
    { tab: "Docs", keys: v.DOC_GROUPS.map((g) => g.key), item: (g, i) => ({ name: `doc-${g}-${i}.md`, group: g, home: "acme", where: "docs", quoted: [] }),
      groups: (items, q) => v.docGroupsOf(items, { q }), keyOf: v.docKey },
    { tab: "Maps", keys: mv.MAP_GROUPS.map((g) => g.key), item: (g, i) => ({ id: `m-${g}-${i}`, title: `Map ${g} ${i}`, group: g, repo: g === "repo" ? "api" : null, home: "acme", file: `m-${g}-${i}.architecture.json`, components: [] }),
      groups: (items, q) => mv.mapGroupsOf(items, { q }), keyOf: mv.mapKey,
      detail: [["the selected map has 200 components", [{ key: "components", total: N }]]] },
  ];
  const out = [];
  for (const t of tabs) {
    const shapes = [
      [`200 rows in ${t.keys[1]}`, [[t.keys[1], N]]],
      ["200 rows in every group", t.keys.map((g) => [g, N])],
      ["8 rows in every group (none cut by LONG)", t.keys.map((g) => [g, 8])],
      ["9 rows in every group (all cut to their first rows)", t.keys.map((g) => [g, 9])],
      [`200 rows in ${t.keys[1]}, a few in the others`, t.keys.map((g, i) => [g, i === 1 ? N : 3])],
    ];
    // The selected item's own long lists (a decision's reviews and unreviewed branches, a map's components) share
    // DETAIL_ROWS of the tab's ceiling: speclistfacts.js detailDraw, its windows counted beside the list's.
    const details = [[], ...(t.detail ?? [])];
    for (const [name, counts] of shapes) for (const [dname, dlists] of details) {
      const items = counts.flatMap(([g, n]) => Array.from({ length: n }, (_, i) => t.item(g, i)));
      const draw = (q, sel) => (paged) => {
        const dd = m.detailDraw(dlists, { paged: paged?.fold ? paged : null });
        const d = m.specsDraw(t.groups(items, q), { paged: paged && !paged.fold ? paged : null, q, ceiling: m.SPECS_CEILING - dd.room, sel, keyOf: t.keyOf });
        const drawn = [...dd.windows.values()].reduce((a, w) => a + (w.to - w.from), 0);
        return { windows: [...d.map((g) => g.w), ...[...dd.windows.values()].map((w) => ({ ...w, fold: true }))], count: m.drawnRows(d) + drawn };
      };
      const last = items[items.length - 1];
      const label = `Specs, ${t.tab} tab: ${name}${dname ? `, ${dname}` : ""}`;
      out.push({ name: label, ceiling: m.SPECS_CEILING, timed: m.SPECS_TIMED, draw: draw("", null) });
      out.push({ name: `${label}, a filter typed`, ceiling: m.SPECS_CEILING, timed: m.SPECS_TIMED, search: true, draw: draw("e", null) });
      out.push({ name: `${label}, the selected row is past the drawn ones`, ceiling: m.SPECS_CEILING, timed: m.SPECS_TIMED, pin: true, draw: draw("", t.keyOf(last)) });
    }
  }
  return out;
}

// main.js draws every group of every tab through specsDraw, and from its rows.
function specsGuards(main) {
  const bad = [];
  const cut = /const cut = \(groups, sel, keyOf\) => specsDraw\(groups, \{([^}]*)\}\)/.exec(main);
  if (!cut) bad.push("no `const cut = (groups, sel, keyOf) => specsDraw(groups, { … })` found (renamed? update specsGuards)");
  else {
    if (!/\bq\b/.test(cut[1])) bad.push("specsDraw isn't given the typed filter (q): a filtered tab would page instead of saying \"narrow the search\"");
    if (!/ceiling/.test(cut[1]) || !/SPECS_CEILING - this\.detailDrawn\(\)\.room/.test(main)) bad.push("the list isn't drawn within SPECS_CEILING less detailDrawn().room: the selected item's lists would add to it");
  }
  if (!/detailDraw\(lists,/.test(main)) bad.push("no detailDraw(lists, …) found (renamed? update specsGuards)");
  for (const v of ["ordered", "notReviewed", "componentRows(m)"]) if (!new RegExp(String.raw`drawnOf\(${v.replace(/[()]/g, "\\$&")},`).test(main)) bad.push(`the selected item's ${v} isn't drawn through drawnOf(${v}, …): it would draw whole`);
  for (const f of ["groupsOf", "specGroupsOf", "docGroupsOf", "mapGroupsOf"]) {
    const calls = [...main.matchAll(new RegExp(String.raw`(^|[^\w.])${f}\(`, "g"))];
    if (!calls.length) bad.push(`no ${f}( call found (renamed? update specsGuards)`);
    for (const c of calls) if (!main.slice(0, c.index + c[1].length).endsWith("cut(")) bad.push(`${f}( isn't drawn through cut( (specsDraw): the tab would draw its whole list`);
  }
  const loops = [...main.matchAll(/for \(const \w+ of (\w+)\.rows\)/g)].filter((x) => x[1] === "g");
  if (loops.length < 4) bad.push(`${loops.length} of the 4 tabs' rows are drawn from the groups' rows (for (const … of g.rows)): a tab draws from somewhere else`);
  if (/\bg\.more\b/.test(main)) bad.push("a group's `.more` is drawn: the old \"N more\" that opened the whole group");
  return bad;
}

// The bell (ws-notifications): notiflistfacts.js bellDraw over its two sections, as main.js builds them (the rows of
// buildItems split by group). Rows are { id, group }; pin is the row opened in place or the one the keyboard is on.
function bellCases(m) {
  const out = [];
  const shapes = [
    ["200 Needs you rows and 200 read updates", { needs: N, updates: N }],
    ["200 Needs you rows, 3 updates", { needs: N, updates: 3 }],
    ["3 Needs you rows, 200 updates", { needs: 3, updates: N }],
    ["200 updates, no Needs you rows", { needs: 0, updates: N }],
    ["25 Needs you rows and 25 updates", { needs: 25, updates: 25 }],
  ];
  for (const [name, counts] of shapes) {
    const secs = ["needs", "updates"].map((key) => ({ key, items: rows(counts[key], key) }));
    const draw = (pin) => (paged) => {
      const d = m.bellDraw(secs, { paged, pin });
      return { windows: d.map((x) => x.w), count: m.drawnRows(d), pinDrawn: pin == null ? undefined : d.some((x) => x.rows.some((r) => r.id === pin)) };
    };
    out.push({ name: `Bell: ${name}`, ceiling: m.BELL_CEILING, timed: m.BELL_TIMED, draw: draw(null) });
    // A Reply panel open on the last Needs you row, or the keyboard on the last update, past the drawn rows.
    if (counts.needs > 30) out.push({ name: `Bell: ${name}, a Reply open on a Needs you row past the drawn ones`, ceiling: m.BELL_CEILING, timed: m.BELL_TIMED, pin: true, draw: draw(`needs-${counts.needs - 1}`) });
    if (counts.updates > 30) out.push({ name: `Bell: ${name}, the keyboard on an update past the drawn ones`, ceiling: m.BELL_CEILING, timed: m.BELL_TIMED, pin: true, draw: draw(`updates-${counts.updates - 1}`) });
  }
  return out;
}

// main.js draws every row from bellDraw's rows, walks only those with ↑ ↓, and its height adds up what it draws.
function bellGuards(main) {
  const bad = [];
  if (!/bellDraw\(\[[^\]]*needs[^\]]*updates[^\]]*\]/.test(main)) bad.push("no bellDraw([needs, updates], …) found (renamed? update bellGuards)");
  if (!/pin: this\.open\?\.id \?\? this\.sel/.test(main)) bad.push("the row opened in place (and the one ↑ ↓ is on) isn't passed to bellDraw as its pin: it could be cut past the drawn rows");
  if (!/this\.rows = drawn\.flatMap\(\(\w+\) => \w+\.rows\)/.test(main)) bad.push("this.rows (what ↑ ↓ walk) isn't the drawn rows");
  if (!/for \(const it of s\.rows\) list\.push\(row\(it,/.test(main)) bad.push("the rows aren't drawn from the section's drawn rows (for (const it of s.rows) … row(it, …))");
  for (const v of ["needs", "updates", "shown"]) if (new RegExp(String.raw`for \(const it of ${v}\)|${v}\.(forEach|map)\(\(?it\b[^)]*\)? => [^;]*row\(`).test(main)) bad.push(`a section is drawn from ${v}, not the drawn rows`);
  if (!/drawn\.reduce\(\(a, s\) => a \+ \(s\.items\.length \? SIZES\.section \+ s\.rows\.reduce/.test(main)) bad.push("the list's height isn't added up over the drawn rows");
  return bad;
}

// Needs you (ws-inbox): inboxlistfacts.js inboxDraw over the six sections, as main.js builds them: inboxfacts.js scoped()
// keeps This workspace's rows or Everywhere's.
async function inboxCases(m) {
  const f = await load("mods/ws-inbox/inboxfacts.js");
  const out = [];
  const wss = ["acme", "blog", "cora"];
  const item = (key, ws, i, steps = 0) => ({ key: `${key}:${ws}:${i}`, workspace: ws, ...(steps ? { toTryItems: Array.from({ length: steps }, (_, n) => ({ text: `step ${n}`, checked: false })) } : {}) });
  // Every section of this many rows (200 in Review: with that many To try steps each).
  const withSteps = (steps) => Object.fromEntries(f.SECTIONS.map((x) => [x.key, wss.flatMap((w) => Array.from({ length: x.key === "review" ? N : 3 }, (_, i) => item(x.key, w, i, x.key === "review" ? steps : 0)))]));
  const shapes = [
    ["200 cards in Review in every workspace (600)", Object.fromEntries(f.SECTIONS.map((x) => [x.key, x.key === "review" ? wss.flatMap((w) => Array.from({ length: N }, (_, i) => item(x.key, w, i))) : []]))],
    ["200 rows in every section, in every workspace", Object.fromEntries(f.SECTIONS.map((x) => [x.key, wss.flatMap((w) => Array.from({ length: N }, (_, i) => item(x.key, w, i)))]))],
    ["200 cards in Review across workspaces and 200 blocked agents", Object.fromEntries(f.SECTIONS.map((x) => [x.key, x.key === "review" ? wss.flatMap((w) => Array.from({ length: Math.ceil(N / 3) }, (_, i) => item(x.key, w, i))) : x.key === "blocked" ? Array.from({ length: N }, (_, i) => item(x.key, "acme", i)) : []]))],
    ["200 cards in Review in every workspace with 10 To try steps each", withSteps(10)],
    ["200 cards in Review in every workspace with 3 To try steps each", withSteps(3)],
    ["a few rows in every section", Object.fromEntries(f.SECTIONS.map((x) => [x.key, Array.from({ length: 3 }, (_, i) => item(x.key, "acme", i))]))],
  ];
  for (const [name, all] of shapes) for (const [where, ids, everywhere] of [["This workspace", ["acme"], false], ["Everywhere", wss, true]]) {
    const shown = f.scoped(all, ids, everywhere);
    const secs = f.SECTIONS.map((x) => ({ key: x.key, items: shown[x.key] }));
    const draw = (pin) => (paged) => {
      // A To try step's own "Show N more" pages that card's steps (paged.fold), a section's the section.
      const d = m.inboxDraw(secs, { paged: paged && !paged.fold ? paged : null, pin, stepsOf: (x) => x?.toTryItems?.length ?? 0, stepPaged: paged?.fold ? paged : null });
      return { windows: [...d.sections.map((x) => x.w), ...[...d.steps.values()].map((w) => ({ ...w, fold: true }))], count: m.drawnRows(d), pinDrawn: pin == null ? undefined : d.sections.some((x) => x.rows.some((r) => r.key === pin)) };
    };
    out.push({ name: `Needs you, ${where}: ${name}`, ceiling: m.INBOX_CEILING, timed: m.INBOX_TIMED, draw: draw(null) });
    // A Reply or a Show open on the last row of the longest section, past the drawn rows.
    const long = secs.reduce((a, x) => (x.items.length > a.items.length ? x : a), secs[0]);
    if (long.items.length > m.INBOX_CEILING) out.push({ name: `Needs you, ${where}: ${name}, a row opened in place past the drawn ones`, ceiling: m.INBOX_CEILING, timed: m.INBOX_TIMED, pin: true, draw: draw(long.items[long.items.length - 1].key) });
  }
  return out;
}

// main.js draws every section's rows from inboxDraw, all six sections of SECTIONS go through it, and the open row is its pin.
function inboxGuards(main) {
  const bad = [];
  if (!/inboxDraw\(SECTIONS\.map\(/.test(main)) bad.push("no inboxDraw(SECTIONS.map(…), …) found: every section must be laid out by it (renamed? update inboxGuards)");
  if (!/pin: this\.open\?\.key \?\? null/.test(main)) bad.push("the row opened in place isn't passed to inboxDraw as its pin: it could be cut past the drawn rows");
  if (!/\bd\.rows\.forEach\(\(it\) => list\.push\(row\(it, s\.key\)\)\)/.test(main)) bad.push("the rows aren't drawn from the section's drawn rows (d.rows.forEach … row(it, s.key))");
  if (!/inboxDraw\([^;]*stepsOf:/.test(main)) bad.push("inboxDraw isn't given stepsOf: a card's To try steps would be drawn outside the ceiling");
  if (!/drawnOf\(steps,/.test(main)) bad.push("a card's To try steps aren't drawn through drawnOf(steps, …): they would draw whole");
  if (/children\(it\.toTryItems\.map\(/.test(main)) bad.push("a card's To try steps are drawn whole (it.toTryItems.map(…))");
  if (/shown\[[^\]]*\][^;\n]*\.forEach\(/.test(main)) bad.push("a section is drawn whole from shown[…], not from the drawn rows");
  return bad;
}

const SCREENS = [
  { screen: "the board (ws-board)", mod: "ws-board", file: "boardlistfacts.js", uses: ["boardDraw", "sectionsOf"], guards: boardGuards, cases: boardCases },
  { screen: "Specs (ws-specs)", mod: "ws-specs", file: "speclistfacts.js", uses: ["specsDraw"], guards: specsGuards, cases: specsCases },
  { screen: "the bell (ws-notifications)", mod: "ws-notifications", file: "notiflistfacts.js", uses: ["bellDraw"], guards: bellGuards, cases: bellCases },
  { screen: "Needs you (ws-inbox)", mod: "ws-inbox", file: "inboxlistfacts.js", uses: ["inboxDraw"], guards: inboxGuards, cases: inboxCases },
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
  const cases = await s.cases(m);
  if (!cases.length) fail(`${s.screen}: no cases`, "give it at least one list of 200 in scripts/check-long-lists.mjs");
  for (const c of cases) {
    const most = c.ceiling + (c.pin ? 1 : 0);
    const over = (d, how) => {
      if (c.pin && d.pinDrawn === false) { fail(`${s.screen}: ${c.name}${how} doesn't draw the pinned row`, `keep the row opened in place or selected drawn (longlistfacts.js layout's pin)`); return true; }
      if (d.count > most) { fail(`${s.screen}: ${c.name}${how} draws ${d.count} rows, over its ceiling of ${c.ceiling}${c.pin ? " plus the pinned one" : ""}`, `draw by ${s.file}, or lower what it gives`); return true; }
      return false;
    };
    // A ceiling past the rows really timed for the screen has no timing behind it; an untimed screen is held to the real-card 30.
    const limit = c.timed ?? REAL_CARD_ROWS;
    if (c.timed == null && !noted.has(s.screen)) { noted.add(s.screen); console.log(`note: ${s.screen} is untimed (its facts file's *_TIMED is null): its ceiling is held to ${REAL_CARD_ROWS} rows until it's measured`); }
    if (!(c.ceiling >= 1 && c.ceiling <= limit)) { fail(`${s.screen}: ${c.name}: its ceiling is ${c.ceiling} rows, past the ${limit} ${c.timed == null ? "held for a screen not timed yet" : "timed for it"}`, `lower it, or time the rows (30 ms or less) and raise the *_TIMED beside it`); continue; }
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
