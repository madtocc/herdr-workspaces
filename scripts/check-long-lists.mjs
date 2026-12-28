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
      detail: [["the selected map has 200 components", [{ key: "components", total: N }]], ["the selected map has 200 components and drills down to 200 maps", [{ key: "components", total: N }, { key: "drills", total: N }]]] },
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
  for (const v of ["ordered", "notReviewed", "componentRows(m)", "dr"]) if (!new RegExp(String.raw`drawnOf\(${v.replace(/[()]/g, "\\$&")},`).test(main)) bad.push(`the selected item's ${v} isn't drawn through drawnOf(${v}, …): it would draw whole`);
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

// Needs you (ws-inbox): inboxlistfacts.js inboxDraw over the sections and Hidden, as main.js builds them: inboxfacts.js
// scoped() keeps This workspace's rows or Everywhere's.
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
    // Hidden, opened, is a list of its own after the sections: 200 things put away.
    const secs = f.SECTIONS.map((x) => ({ key: x.key, items: shown[x.key] })).concat({ key: "hidden", items: Array.from({ length: N }, (_, i) => ({ key: `hidden:${i}` })) });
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

// main.js draws every section's rows from inboxDraw, all the sections of SECTIONS and Hidden go through it, and the open row is its pin.
function inboxGuards(main) {
  const bad = [];
  if (!/inboxDraw\(SECTIONS\.map\(/.test(main)) bad.push("no inboxDraw(SECTIONS.map(…), …) found: every section must be laid out by it (renamed? update inboxGuards)");
  if (!/\.concat\(\{ key: "hidden", items: hiddenRows \}\)/.test(main) || !/d\.rows\.forEach\(\(r\) => list\.push\(r\.w \? hiddenWorkspace\(r\) : hiddenThing\(r\)\)\)/.test(main)) bad.push("Hidden's rows aren't laid out by inboxDraw and drawn from its drawn rows: they would draw whole");
  if (!/pin: this\.open\?\.key \?\? null/.test(main)) bad.push("the row opened in place isn't passed to inboxDraw as its pin: it could be cut past the drawn rows");
  if (!/\bd\.rows\.forEach\(\(it\) => list\.push\(row\(it, s\.key\)\)\)/.test(main)) bad.push("the rows aren't drawn from the section's drawn rows (d.rows.forEach … row(it, s.key))");
  if (!/inboxDraw\([^;]*stepsOf:/.test(main)) bad.push("inboxDraw isn't given stepsOf: a card's To try steps would be drawn outside the ceiling");
  if (!/drawnOf\(steps,/.test(main)) bad.push("a card's To try steps aren't drawn through drawnOf(steps, …): they would draw whole");
  if (/children\(it\.toTryItems\.map\(/.test(main)) bad.push("a card's To try steps are drawn whole (it.toTryItems.map(…))");
  if (/shown\[[^\]]*\][^;\n]*\.forEach\(/.test(main)) bad.push("a section is drawn whole from shown[…], not from the drawn rows");
  return bad;
}

// A screen drawn as plain lists by its facts file (the sweep): draw(input, { paged, searching, pin }) gives [{ key, items,
// w, rows }]. shapes: [name, input, pinId] (pinId: a row past the drawn ones, for the pinned case; null: none). search:
// the screen has a filter (its typed case: nothing pages).
// searchOnly: the list always has a search typed (a filter's matches), so it never pages.
function plainCases(label, m, { ceiling, timed, draw, shapes, search = false, searchOnly = false, idOf = (x) => x?.id }) {
  const out = [];
  for (const [name, input, pinId] of shapes) {
    const run = (opts) => (paged) => {
      const d = draw(input, { ...opts, paged: opts.searching ? null : paged });
      return { windows: d.map((x) => x.w), count: m.drawnRows(d), pinDrawn: opts.pin == null ? undefined : d.some((x) => x.rows.some((r) => idOf(r) === opts.pin)) };
    };
    out.push({ name: `${label}: ${name}`, ceiling, timed, search: searchOnly, draw: run({}) });
    if (search) out.push({ name: `${label}: ${name}, a search typed`, ceiling, timed, search: true, draw: run({ searching: true }) });
    if (pinId != null) out.push({ name: `${label}: ${name}, the selected row past the drawn ones`, ceiling, timed, pin: true, search: searchOnly, draw: run({ pin: pinId }) });
  }
  return out;
}
// Guards shared by the sweep: each `need` must be in main.js (a regex and what it means), each `never` must not.
const guardsOf = (need, never = []) => (main) => [
  ...need.filter(([re]) => !re.test(main)).map(([, what]) => `${what} (renamed? update its guards in scripts/check-long-lists.mjs)`),
  ...never.filter(([re]) => re.test(main)).map(([, what]) => what),
];
// A name main.js may write so many times and no more (a row's maker: a second list drawn by it would be uncut).
const times = (re, n, what) => (main) => { const k = [...main.matchAll(re)].length; return k === n ? [] : [`${what}: found ${k} times, not ${n} (a second list drawn whole? else update its guards in scripts/check-long-lists.mjs)`]; };
const both = (...gs) => (main) => gs.flatMap((g) => g(main));
// Something a facts file must do besides counting: test() gives what's wrong, in words.
const must = (name, ceiling, timed, test) => ({ name, ceiling, timed, test });
const many2 = (n, prefix, extra = {}) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i}`, ...extra }));

// Changes (ws-changes): the changed files, and the checkouts' rail (repos with their worktrees).
function changesCases(m) {
  const files = (n) => Array.from({ length: n }, (_, i) => ({ path: `src/f${i}.js` }));
  const groups = (k, n) => Array.from({ length: k }, (_, g) => ({ id: `repo${g}`, worktrees: Array.from({ length: n }, (_, i) => ({ path: `/r${g}/wt${i}` })) }));
  return [
    ...plainCases("Changes, files", m, { ceiling: m.CHANGES_CEILING, timed: m.CHANGES_TIMED, idOf: (f) => f?.path, draw: (x, o) => m.filesDraw(x, o),
      shapes: [["200 changed files", files(N), "src/f199.js"], ["1,000 changed files (what it reads at most)", files(1000), "src/f999.js"], ["3 changed files", files(3), null]] }),
    ...plainCases("Changes, the checkouts' rail", m, { ceiling: m.RAIL_CEILING, timed: m.CHANGES_TIMED, search: true, idOf: (w) => w?.path, draw: (x, o) => m.railDraw(x, o),
      shapes: [["a repo with 200 worktrees", groups(1, N), "/r0/wt199"], ["40 repos with 200 worktrees each", groups(40, N), "/r39/wt199"], ["5 repos with 3 worktrees each", groups(5, 3), null]] }),
  ];
}
// Worktrees (ws-worktrees): the repos' worktree rows.
function worktreesCases(m) {
  const repos = (k, n) => Array.from({ length: k }, (_, g) => ({ main: `/r${g}`, rows: Array.from({ length: n }, (_, i) => ({ path: `/r${g}/wt${i}` })) }));
  return plainCases("Worktrees", m, { ceiling: m.TREES_CEILING, timed: m.TREES_TIMED, idOf: (x) => x?.path, draw: (x, o) => m.treesDraw(x, o),
    shapes: [["a repo with 200 worktrees", repos(1, N), null], ["8 repos with 200 worktrees each", repos(8, N), null], ["3 repos with 4 worktrees each", repos(3, 4), null]] });
}
// Notes (ws-notes): one list, the open note pinned.
function notesCases(m) {
  const notes = (n) => Array.from({ length: n }, (_, i) => ({ name: `2026-12-21-${i}-note.md` }));
  return plainCases("Notes", m, { ceiling: m.NOTES_CEILING, timed: m.NOTES_TIMED, search: true, idOf: (x) => x?.name, draw: (x, o) => m.notesDraw(x, o),
    shapes: [["200 notes", notes(N), "2026-12-21-199-note.md"], ["5 notes", notes(5), null]] });
}
// Automations (ws-automations): this workspace's and every workspace's, the open one pinned.
function autosCases(m) {
  const autos = (n, scope) => Array.from({ length: n }, (_, i) => ({ name: `auto-${i}`, scope }));
  const shapes = [["200 automations here, 200 for every workspace", [autos(N, "workspace"), autos(N, "global")], m.autoKey("global", "auto-199")],
    ["200 automations here, none for every workspace", [autos(N, "workspace"), []], m.autoKey("workspace", "auto-199")], ["3 and 2", [autos(3, "workspace"), autos(2, "global")], null]];
  return plainCases("Automations", m, { ceiling: m.AUTOS_CEILING, timed: m.AUTOS_TIMED, idOf: (a) => m.autoKey(a.scope, a.name),
    draw: ([own, all], o) => m.autosDraw(own, all, { ...o, scopeOf: (a) => a.scope }), shapes });
}
// Secrets (ws-vault): its groups, the open secret pinned.
function vaultCases(m) {
  const g = (title, n) => ({ title, rows: Array.from({ length: n }, (_, i) => ({ key: `${title}/s${i}` })) });
  return plainCases("Secrets", m, { ceiling: m.VAULT_CEILING, timed: m.VAULT_TIMED, search: true, idOf: (r) => r?.key, draw: (x, o) => m.vaultDraw(x, o),
    shapes: [["200 secrets in this workspace, 200 for every workspace", [g("acme", N), g("Every workspace", N)], "Every workspace/s199"], ["200 for every workspace", [g("Every workspace", N)], "Every workspace/s199"], ["3 and 2", [g("acme", 3), g("Every workspace", 2)], null]] });
}
// The Agents list (ws-agents): its groups (spaces, projects or priority sections), an agent's helpers as rows under it.
function agentsCases(m) {
  const grp = (id, n, kids = 0) => ({ id, rows: Array.from({ length: n }, (_, i) => [{ id: `${id}/a${i}` }, ...Array.from({ length: kids }, (_, k) => ({ id: `${id}/a${i}/k${k}` }))]).flat() });
  return [...plainCases("the Agents list", m, { ceiling: m.AGENTS_CEILING, timed: m.AGENTS_TIMED, draw: (x, o) => m.agentsDraw(x, o),
    shapes: [["200 agents in one space", [grp("sp-1", N)], "sp-1/a199"], ["200 agents in each of 4 spaces", ["sp-1", "sp-2", "sp-3", "sp-4"].map((id) => grp(id, N)), "sp-4/a199"],
      ["one agent with 200 helpers unfolded", [grp("sp-1", 1, N)], "sp-1/a0/k199"], ["200 agents, a folded space of 200", [grp("sp-1", N), { ...grp("sp-2", N), rows: [], shut: true }], null],
      ["the narrow rail: 200 agents", [grp("all", N)], "all/a199"], ["3 agents in each of 2 spaces", [grp("sp-1", 3), grp("sp-2", 3)], null]] }),
    must("the Agents list: agents past the drawn rows keep their tab", m.AGENTS_CEILING, m.AGENTS_TIMED, () => {
      const d = m.agentsDraw([grp("sp-1", N), { ...grp("sp-2", N), shut: true }], { pin: "sp-1/a150" }), on = m.listedIn(d), bad = [];
      if (on.size !== d[0].w.to - d[0].w.from) bad.push(`listedIn gives ${on.size} agents for ${d[0].w.to - d[0].w.from} rows`);
      for (const id of ["sp-1/a199", "sp-2/a0", "sp-1/a150"]) if (on.has(id)) bad.push(`${id} is past the drawn rows (or folded, or drawn only as the pin) and counts as listed: the tab bar would drop its tab`);
      const under = new Map([["sp-2/a0", "sp-2"], ["k", "sp-1/a0"], ["k2", "sp-1/a199"]]), lost = m.lostIn(d, ["sp-1/a0", "sp-1/a199", "sp-1/a150", "sp-2/a0", "k", "k2"], under).join(" ");
      if (lost !== "sp-1/a199 sp-1/a150 k2") bad.push(`lostIn gives "${lost}": the agents past the drawn rows keep their tab (and a helper folded under one), and one folded under a drawn row or a heading does not`);
      return bad;
    })];
}
// History (ws-history): its own paging (histlistfacts.js), conversations with their unfolded trees, and runs.
function historyCases(m) {
  const convs = (n, kids = 0) => Array.from({ length: n }, (_, i) => [{ depth: 0, id: `c${i}` }, ...Array.from({ length: kids }, (_, k) => ({ depth: 1, id: `c${i}/k${k}` }))]).flat();
  const out = [];
  const one = (name, draw) => out.push({ name, ceiling: m.HIST_CEILING, timed: m.HIST_TIMED, custom: true, draw });
  // History's paging isn't the rule's: walk its own "Show more" (the page grows, then slides) down to the end and "Show
  // newer" back up, by the steps main.js takes. Each draw is counted, and both ways must draw every conversation (or run).
  const walk = (label, n, at, idsOf) => {
    const go = () => {
      const counts = [], bad = [], all = (seen, way) => { if (seen.size < n) bad.push(`${n - seen.size} of ${n} are never drawn on the way ${way}`); };
      let page = { skip: 0, max: m.HIST_PAGE };
      const look = (seen) => { const w = at(page.skip, page.max); counts.push(m.drawnRows(w)); for (const id of idsOf(w)) seen.add(id); return w; };
      let seen = new Set();
      for (let k = 0; ; k++) { if (look(seen).rem <= 0) break; if (k > 4 * n) { bad.push("Show more never gets to the end"); break; } page = m.pageMore(page, at); }
      all(seen, "down"); seen = new Set();
      for (let k = 0; ; k++) { if (look(seen).skip <= 0) break; if (k > 4 * n) { bad.push("Show newer never gets back to the top"); break; } page = m.pageNewer(page, at); }
      if (page.max < m.HIST_CEILING || n <= m.HIST_CEILING) look(seen);
      all(seen, "back up");
      // One asked for by its place (a run from the bell) is on the page it's given.
      for (const i of [0, 39, 41, 79, 120, n - 1].filter((x) => x < n)) { const p = m.pageAt(i, { skip: 0, max: m.HIST_PAGE }, at), w = at(p.skip, p.max); if (![...idsOf(w)].includes(i)) bad.push(`number ${i + 1}, asked for, isn't on the page it's given`); }
      return { counts, bad };
    };
    one(label, () => go().counts);
    out.push(must(label, m.HIST_CEILING, m.HIST_TIMED, () => go().bad));
  };
  // kidsOf(i): how many helpers conversation (or run) i has unfolded.
  for (const [what, n, kidsOf] of [["200", N, () => 0], ["200, one with 60 helpers unfolded", N, (i) => (i === 3 ? 60 : 0)], ["200, one with 200 helpers unfolded", N, (i) => (i === 90 ? N : 0)],
    ["200, every fifth with 30 helpers unfolded", N, (i) => (i % 5 ? 0 : 30)], ["200, each with 200 helpers unfolded", N, () => N], ["one, with 200 helpers unfolded", 1, () => N], ["3", 3, () => 0]]) {
    const list = Array.from({ length: n }, (_, i) => [{ depth: 0, i }, ...Array.from({ length: kidsOf(i) }, () => ({ depth: 1, i }))]).flat();
    walk(`History, Conversations: ${what}`, n, (skip, max) => m.convWindow(list, { skip, max }), (w) => w.rows.filter((x) => x.depth === 0).map((x) => x.i));
    const runs = Array.from({ length: n }, (_, i) => ({ i }));
    walk(`History, Automations: ${what}`, n, (skip, max) => m.runsWindow(runs, { skip, max, kidsOf: (x) => kidsOf(x.i) }), (w) => w.runs.map((x) => x.run.i));
  }
  // A helper asked for (a wipe put back): on the page it's given, its conversation on it too, one row over the ceiling at most.
  out.push(must("History, Conversations: a helper asked for in a long tree", m.HIST_CEILING, m.HIST_TIMED, () => {
    const bad = [], list = Array.from({ length: N }, (_, i) => [{ depth: 0, i, k: -1 }, ...Array.from({ length: i === 40 ? 60 : i === 90 ? N : i % 5 ? 0 : 30 }, (_, k) => ({ depth: 1, i, k }))]).flat();
    for (const [i, k] of [[40, 0], [40, 50], [40, 59], [90, 5], [90, 78], [90, 79], [90, 150], [90, N - 1], [195, 29]]) {
      const draw = (p, pin = null) => m.convWindow(list, { skip: p.skip, max: p.max, pin }), is = (x) => x.i === i && x.k === k;
      const w = draw(m.pageAtKid(i, { skip: 0, max: m.HIST_PAGE }, (skip, max) => draw({ skip, max }, is), (p) => draw(p).rows.some(is)), is);
      const total = list.filter((x) => x.i === i).length, drawn = w.rows.filter((x) => x.i === i).length;
      if (!w.rows.some(is)) bad.push(`helper ${k + 1} of conversation ${i + 1}, asked for, isn't drawn`);
      if (!w.rows.some((x) => x.i === i && x.k === -1)) bad.push(`conversation ${i + 1}, whose helper ${k + 1} was asked for, isn't drawn`);
      if (w.rows.length > m.HIST_CEILING + 1) bad.push(`draws ${w.rows.length} rows for helper ${k + 1} of conversation ${i + 1}, over its ceiling of ${m.HIST_CEILING} plus that one`);
      if (w.cut !== total - drawn) bad.push(`says ${w.cut} more under conversation ${i + 1}, not the ${total - drawn} left out`);
    }
    return bad;
  }));
  return out;
}
// The model boxes ("Other model…") of the + menu, Agent presets, Automations and Hand off (modellistfacts.js, one file in
// all four): what knobs.js typeahead lists, with the highlight on any row (↑ ↓ walk every one).
async function modelCases(m) {
  const { typeahead } = await load("mods/ws-new-menu/knobs.js"), out = [];
  const flat = Array.from({ length: N }, (_, i) => `model-${i}`), of = (k) => Array.from({ length: N }, (_, i) => `provider-${i % k}/model-${i}`);
  for (const [name, models, typed] of [["200 models without a provider, nothing typed", flat, ""], ["200 providers, nothing typed", of(N), ""], ["10 providers, nothing typed", of(10), ""],
    ["200 matches", of(10), "model"], ["one provider's 200", of(1), "provider-0/"], ["no match", flat, "zzz"]]) {
    const list = typeahead(models, typed).rows, draw = (hi) => m.modelsDraw(list, hi, typed);
    out.push({ name: `the model box: ${name}`, ceiling: m.MODELS_CEILING, timed: m.MODELS_TIMED, custom: true, draw: () => [draw(0).rows.length] });
    out.push(must(`the model box: ${name}`, m.MODELS_CEILING, m.MODELS_TIMED, () => {
      const bad = [];
      for (let hi = 0; hi < list.length && !bad.length; hi++) {
        const d = draw(hi), left = list.length - d.rows.length, says = left ? `${left} more · ${typed ? "narrow the search" : "type to search"}` : null;
        if (d.rows.length > m.MODELS_CEILING + 1) bad.push(`draws ${d.rows.length} rows with row ${hi + 1} highlighted, over its ceiling of ${m.MODELS_CEILING} plus that one`);
        if (d.rows[d.at]?.i !== hi || d.rows[d.at].r !== list[hi]) bad.push(`row ${hi + 1}, highlighted, isn't drawn, or isn't the one it scrolls to`);
        if (d.more !== says) bad.push(`the line under it says ${JSON.stringify(d.more)}, not ${JSON.stringify(says)}`);
      }
      return bad;
    }));
  }
  return out;
}
// hi, scroll: what the mod calls its highlight and its scroll handle.
const modelGuards = (hi, scroll) => guardsOf([[new RegExp(String.raw`const d = modelsDraw\(rows, this\.${hi}, typed\), hi = d\.hi;`), "the model box's rows aren't cut by modelsDraw(rows, the highlight, typed)"],
  [new RegExp(String.raw`track_scroll\(this\.${scroll}\)(\.p\(4\))?\s*\.children\(d\.rows\.map\(\(\{ r, i \}\) => row\(r, i\)\)\)\s*\.when\(Boolean\(d\.more\),`), "the model box doesn't draw modelsDraw's rows and the line under them"],
  [new RegExp(String.raw`this\.${scroll}\.scroll_to_item\(modelsDraw\(rows, this\.${hi}\)\.at\)`), "↑ ↓ in the model box don't scroll to the highlighted row's place among the drawn ones"]],
  [[/children\(rows\.map\(row\)\)/, "the model box draws every match (rows.map(row))"]]);
const modelScreen = (screen, mod, hi, scroll) => ({ screen: `${screen}'s model box (${mod})`, mod, file: "modellistfacts.js", uses: ["modelsDraw"], cases: modelCases, guards: modelGuards(hi, scroll) });
// The Agent presets list (ws-presets): this workspace's and every workspace's, the open one pinned.
function presetsCases(m) {
  const ps = (n) => Array.from({ length: n }, (_, i) => ({ name: `preset-${i}` }));
  const same = (d) => d.map((g) => ({ ...g, rows: g.rows.map((p) => ({ id: m.presetKey(g.key, p.name) })) }));
  return plainCases("Agent presets", m, { ceiling: m.PRESETS_CEILING, timed: m.PRESETS_TIMED, draw: ([own, all], o) => same(m.presetsDraw(own, all, o)),
    shapes: [["200 here, 200 for every workspace", [ps(N), ps(N)], m.presetKey("global", "preset-199")], ["200 for every workspace", [[], ps(N)], m.presetKey("global", "preset-199")], ["3 and 2", [ps(3), ps(2)], null]] });
}
// The + menu (ws-new-menu): the installed agents, then the presets; its height adds up what it draws.
function menuCases(m) {
  const agents = (n) => Array.from({ length: n }, (_, i) => ({ key: `agent-${i}` })), presets = (n) => Array.from({ length: n }, (_, i) => ({ name: `preset-${i}` }));
  return [...plainCases("the + menu", m, { ceiling: m.MENU_CEILING, timed: m.MENU_TIMED, idOf: (x) => x?.key, draw: ([a, p], o) => m.menuDraw(a, p, o),
    shapes: [["8 agents, 200 presets", [agents(8), presets(N)], null], ["200 agents, 200 presets", [agents(N), presets(N)], "agent-199"], ["4 agents, 3 presets", [agents(4), presets(3)], null]] }),
    must("the + menu: its height", m.MENU_CEILING, m.MENU_TIMED, () => { const [a, p] = m.menuDraw(agents(8), presets(N)); return m.listPx(a) === 8 * m.ROW && m.listPx(p) === p.rows.length * m.ROW + m.LINE ? [] : ["listPx isn't the drawn rows and the line under them"]; })];
}
// Projects and Spaces (ws-spaces): the projects, and the spaces under their machines.
function spacesCases(m) {
  const projects = (n) => Array.from({ length: n }, (_, i) => ({ path: `/w/p${i}` }));
  const on = (key, n, shut = false) => ({ key, shut, rows: Array.from({ length: n }, (_, i) => ({ w: { id: `${key}/s${i}` } })) });
  return [...plainCases("Projects", m, { ceiling: m.PROJECTS_CEILING, timed: m.PROJECTS_TIMED, idOf: (r) => r?.path, draw: (x, o) => m.projectsDraw(x, o),
    shapes: [["200 projects", projects(N), "/w/p199"], ["4 projects", projects(4), null]] }),
    ...plainCases("Spaces", m, { ceiling: m.SPACES_CEILING, timed: m.SPACES_TIMED, idOf: (r) => r?.w?.id, draw: (x, o) => m.spacesDraw(x, o),
      shapes: [["200 spaces on this computer", [on("", N)], "/s199"], ["200 spaces here and on each of 2 machines", [on("", N), on("one", N), on("two", N)], "two/s199"],
        ["200 on a folded machine", [on("", N), on("one", N, true)], null], ["3 spaces", [on("", 3)], null]] })];
}
// An always-on agent's screen (ws-always): its own caps, on the conversation (setuppage.js) and a source's channels and people (main.js).
function alwaysCase(name, draw, ceiling, timed, left) {
  const list = Array.from({ length: N }, (_, i) => i);
  return [{ name, ceiling, timed, custom: true, draw: () => [draw(list).rows.length, draw(list.slice(0, 3)).rows.length] },
    must(name, ceiling, timed, () => (draw(list).rows.length + draw(list)[left] === N && draw(list.slice(0, 3))[left] === 0 ? [] : [`its "${left}" isn't the ones left out`]))];
}
const turnsCases = (m) => [...alwaysCase("the conversation, 200 messages", (x) => m.turnsDraw(x), m.TURNS_CEILING, m.TURNS_TIMED, "earlier"),
  ...alwaysCase("the conversation beside a report, 200 messages", (x) => m.turnsDraw(x, true), m.REPORT_TURNS_CEILING, m.TURNS_TIMED, "earlier")];
const pickerCases = (m) => alwaysCase("200 channels or people", m.listDraw, m.LIST_CEILING, m.LIST_TIMED, "more");
// The assistant's tasks (ws-always taskpage.js): 200 over its groups, then every "N more" pressed to its end; none is skipped.
function taskCases(m) {
  const groups = (n) => Object.fromEntries(["needs", "suggested", "working", "done"].map((k) => [k, rows(n, k)]));
  const draw = (all, opened) => { const shown = m.tasksShown(opened); return m.tasksDraw(Object.fromEntries(Object.entries(all).map(([k, l]) => [k, { count: l.length, rows: l.slice(0, shown[k] ?? m.TASKS_FIRST) }])), opened); };
  const count = (d) => Object.values(d).reduce((n, g) => n + g.rows.length, 0);
  const walk = (all, key) => { const out = [], seen = new Set(); let end = 0, d = draw(all, null); for (let i = 0; i < N && d[key].more; i++) { end = Math.min(all[key].length, end + m.TASKS_OPEN); d = draw(all, { key, end }); d[key].rows.forEach((r) => seen.add(r.id)); out.push(count(d)); } return { out, seen }; };
  const one = { ...groups(0), needs: rows(N, "needs") }, each = groups(N);
  return [{ name: "200 tasks in one group", ceiling: m.TASKS_CEILING, timed: m.TASKS_TIMED, custom: true, draw: () => [count(draw(one, null)), ...walk(one, "needs").out] },
    { name: "200 tasks in each group", ceiling: m.TASKS_CEILING, timed: m.TASKS_TIMED, custom: true, draw: () => [count(draw(each, null)), ...Object.keys(each).flatMap((k) => walk(each, k).out)] },
    must("the rest of a group", m.TASKS_CEILING, m.TASKS_TIMED, () => (draw(one, null).needs.rows.length === 10 && draw(one, null).needs.more === N - 10 && walk(one, "needs").seen.size === N ? [] : ["a group's first 10, or the way to its others, is wrong"]))];
}
// Files (ws-files): the tree (one list, depth first) and the filter's flat list of matches.
function filesCases(m) {
  const tree = (n) => Array.from({ length: n }, (_, i) => ({ path: `src/f${i}.js`, depth: 1 }));
  return [
    ...plainCases("Files, the tree", m, { ceiling: m.TREE_CEILING, timed: m.TREE_TIMED, search: true, idOf: (r) => r?.path, draw: (x, o) => m.treeDraw(x, o),
      shapes: [["a folder of 200 files open", tree(N), "src/f199.js"], ["5,000 rows (what it lists at most)", tree(5000), "src/f4999.js"], ["4 files", tree(4), null]] }),
    must("Files, the tree: the row asked for", m.TREE_CEILING, m.TREE_TIMED, () => {
      const list = tree(N), p = (i) => `src/f${i}.js`, bad = [];
      const see = (what, ask, want) => { if (!m.treeDraw(list, { pin: m.treePin(list, ask) })[0].rows.some((x) => x.path === want)) bad.push(`${what}: its row isn't drawn`); };
      see("a click on row 2, then a file opened at row 150", { reveal: p(150), asked: p(150), cursor: p(2), file: p(150) }, p(150));
      see("the same once it was scrolled to", { asked: p(150), cursor: p(2), file: p(150) }, p(150));
      see("Reveal in tree, a click elsewhere before", { reveal: p(150), asked: p(9), cursor: p(9), file: p(150) }, p(150));
      see("a rename after Duplicate or from Search", { editing: p(150), asked: p(4), cursor: p(2), file: p(4) }, p(150));
      see("a new folder past the drawn rows", { reveal: p(180), asked: p(4), cursor: p(2), file: p(4) }, p(180));
      see("a new file in a folder past the drawn rows", { editing: p(170), cursor: p(2) }, p(170));
      see("the cursor moved past the drawn rows after a reveal", { cursor: p(160), file: p(150) }, p(160));
      see("a cursor whose row is gone", { cursor: "gone/x.js", file: p(150) }, p(150));
      return bad;
    }),
    ...plainCases("Files, the filter's flat list", m, { ceiling: m.FOUND_CEILING, timed: m.FOUND_TIMED, searchOnly: true, idOf: (r) => r?.path, draw: (x, o) => m.foundDraw(x, o),
      shapes: [["200 matches", tree(N), "src/f199.js"], ["3 matches", tree(3), null]] }),
  ];
}
// The switcher (ws-switcher): the rows under Active, and a typed filter's matches.
function switcherCases(m) {
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ key: `w:ws${i}`, kind: "ws" }));
  return plainCases("the switcher", m, { ceiling: m.SWITCHER_CEILING, timed: m.SWITCHER_TIMED, search: true, idOf: (r) => r?.key, draw: (x, o) => m.switcherDraw(x, o),
    shapes: [["200 workspaces", rows(N), "w:ws199"], ["6 workspaces", rows(6), null]] });
}
// Open file (ws-open): the strip draws only the lines in sight, at any scroll and with the lit row anywhere.
function openCases(m) {
  const out = [];
  for (const [name, n] of [[`${N} matches (it keeps ${m.OPEN_SHOW})`, N], ["5 matches", 5]]) {
    const lines = [{ kind: "head", text: "Recent" }, ...Array.from({ length: n }, (_, i) => ({ kind: "file", i }))];
    out.push({ name: `Open file: ${name}`, ceiling: m.OPEN_CEILING, timed: m.OPEN_TIMED, custom: true,
      draw: () => [0, 1, 7, 40, 59, n - 1].flatMap((at) => [0, 300, 1e9].map((scroll) => m.stripOf(lines, { scroll, at }).drawn.length)) });
  }
  return out;
}

const SCREENS = [
  { screen: "the board (ws-board)", mod: "ws-board", file: "boardlistfacts.js", uses: ["boardDraw", "sectionsOf"], guards: boardGuards, cases: boardCases },
  { screen: "Specs (ws-specs)", mod: "ws-specs", file: "speclistfacts.js", uses: ["specsDraw"], guards: specsGuards, cases: specsCases },
  { screen: "the bell (ws-notifications)", mod: "ws-notifications", file: "notiflistfacts.js", uses: ["bellDraw"], guards: bellGuards, cases: bellCases },
  { screen: "Needs you (ws-inbox)", mod: "ws-inbox", file: "inboxlistfacts.js", uses: ["inboxDraw"], guards: inboxGuards, cases: inboxCases },
  // The sweep: every other screen that draws a list from data that grows.
  { screen: "Changes (ws-changes)", mod: "ws-changes", file: "changelistfacts.js", uses: ["filesDraw", "railDraw"], cases: changesCases,
    guards: guardsOf([[/filesDraw\(this\.files,[^\n]*pin: this\.open\b/, "the files aren't laid out by filesDraw(this.files, { …, pin: this.open })"],
      [/children\(drawnFiles\.rows\.map\(/, "the files aren't drawn from filesDraw's rows (drawnFiles.rows.map(…))"],
      [/for \(const g of railDraw\(filtered,/, "the rail's repos aren't laid out by railDraw(filtered, …)"], [/for \(const w of g\.rows\)/, "the rail's worktrees aren't drawn from railDraw's rows (g.rows)"]],
      [[/children\(this\.files\.map\(/, "the files are drawn whole (this.files.map(…))"], [/for \(const w of g\.worktrees\)/, "a repo's worktrees are drawn whole (g.worktrees)"]]) },
  { screen: "Worktrees (ws-worktrees)", mod: "ws-worktrees", file: "treelistfacts.js", uses: ["treesDraw"], cases: worktreesCases,
    guards: guardsOf([[/treesDraw\(this\.repos\.map\(/, "the repos aren't laid out by treesDraw(this.repos.map(…))"], [/for \(const x of d\.rows\) kids\.push\(this\.row\(/, "the worktree rows aren't drawn from treesDraw's rows (d.rows)"],
      [/if \(this\.filter !== key\) this\.paged = null; this\.filter = key;/, "another filter doesn't start at its first rows (its chip keeps this.paged)"]],
      [[/for \(const x of rows\) kids\.push\(this\.row\(/, "a repo's worktrees are drawn whole (for (const x of rows) …)"]]) },
  { screen: "Notes (ws-notes)", mod: "ws-notes", file: "notelistfacts.js", uses: ["notesDraw"], cases: notesCases,
    guards: guardsOf([[/notesDraw\(shown,[^\n]*searching:[^\n]*pin:/, "the notes aren't laid out by notesDraw(shown, { searching, pin })"], [/for \(const n of d\.rows\) rows\.push\(this\.row\(/, "the notes aren't drawn from notesDraw's rows (d.rows)"]],
      [[/for \(const n of shown\) rows\.push/, "the notes are drawn whole (for (const n of shown) …)"]]) },
  { screen: "Automations (ws-automations)", mod: "ws-automations", file: "autolistfacts.js", uses: ["autosDraw", "autoKey"], cases: autosCases,
    guards: guardsOf([[/autosDraw\(own, forAll,[^;]*pin:/, "the two groups aren't laid out by autosDraw(own, forAll, { pin, … })"], [/children\(cut\(drawn\[0\]\)\)/, "this workspace's automations aren't drawn from autosDraw's rows"], [/children\(cut\(drawn\[1\]\)\)/, "every workspace's automations aren't drawn from autosDraw's rows"]],
      [[/children\((own|forAll)\.map\(item\)\)/, "a group of automations is drawn whole (own/forAll.map(item))"]]) },
  { screen: "Secrets (ws-vault)", mod: "ws-vault", file: "vaultlistfacts.js", uses: ["vaultDraw", "childAt"], cases: vaultCases,
    guards: guardsOf([[/this\.drawGroups\(groups\)\.flatMap\(/, "the groups aren't drawn through this.drawGroups (vaultDraw)"], [/vaultDraw\(groups, \{[^}]*searching:[^}]*pin: this\.sel/, "drawGroups doesn't give vaultDraw the search and the open secret (pin: this.sel)"], [/\.\.\.g\.rows\.map\(rowEl\)/, "a group's secrets aren't drawn from vaultDraw's rows (...g.rows.map(rowEl))"]],
      [[/groups\.flatMap\(\(g\) => \[div\(\)[^\n]*g\.rows\.map\(rowEl\)\]/, "the groups are drawn whole (g.rows.map(rowEl) over the shown groups)"], [/items\.map\(rowEl\)/, "a group's secrets are drawn whole (g.items.map(rowEl))"]]) },
  { screen: "the Agents list (ws-agents)", mod: "ws-agents", file: "agentlistfacts.js", uses: ["agentsDraw", "lostIn"], cases: agentsCases,
    guards: both(times(/\bdrawRow\b/g, 3, "drawRow (its comment, its definition and the one list drawn by it)"), times(/\bwithKids\b/g, 3, "withKids (its definition, the rail's and the groups' lists given to agentsDraw)"), times(/children\((list|inWs|rest|pinned|groups)\b/g, 0, "a list of agents drawn as it is"), guardsOf([[/agentsDraw\(collapsed \?/, "the list isn't laid out by agentsDraw (both the full list and the narrow rail)"], [/pin: shown \?\? null/, "the agent shown isn't agentsDraw's pin"], [/\.\.\.d\.rows\.map\(drawRow\)/, "the rows aren't drawn from agentsDraw's rows (d.rows.map(drawRow))"],
      [/this\.undrawn = lostIn\(laid, inWs\.map\(/, "the agents past the drawn rows aren't in this.undrawn (lostIn(laid, …)): the tab bar would drop their tabs"]],
      [[/members\.flatMap\(withKids\)\)\]\)/, "a group's agents are drawn whole (g.members.flatMap(withKids))"], [/list\.flatMap\(withKids\)\s*:/, "the narrow rail's agents are drawn whole"]])) },
  { screen: "History (ws-history)", mod: "ws-history", own: true, file: "histlistfacts.js", uses: ["HIST_PAGE", "HIST_CEILING", "convWindow", "runsWindow", "pageMore", "pageNewer", "pageAt", "pageAtKid"], cases: historyCases,
    guards: guardsOf([[/const win = this\.convsPage\(shown\);/, "the Conversations page isn't this.convsPage(shown)"], [/convsPage\([^\n]*\n\s*return convWindow\(shown, \{ skip, max, pin: this\.asked \?/, "convsPage doesn't lay the conversations out by convWindow, the row asked for as its pin"],
      [/this\.asked = found\.key;[\s\S]{0,400}this\.pageTo\(pageAtKid\(/, "a conversation or helper asked for isn't kept drawn (this.asked, pageAtKid) by askedConv()"], [/for \(const x of win\.rows\)/, "the conversations aren't drawn from convWindow's rows"],
      [/const win = this\.runsPage\(rv\.shown, f\);/, "the runs page isn't this.runsPage(rv.shown, f)"], [/runsPage\([^\n]*\n\s*return runsWindow\(shown,/, "runsPage doesn't lay the runs out by runsWindow"],
      [/this\.pageTo\(pageMore\(this, this\.pager\(\)\)\)/, "Show more doesn't step by pageMore (what was drawn)"], [/this\.pageTo\(pageNewer\(this, this\.pager\(\)\)\)/, "Show newer doesn't step by pageNewer"], [/return this\.runsPage\([^\n]*\.runs\.map\(/, "Enter in the search doesn't pick among the runs drawn (picks())"], [/of win\.runs\)/, "the runs aren't drawn from runsWindow's runs"], [/tree\.slice\(0, drawnKids\)/, "a run's tree isn't cut to what runsWindow gives (tree.slice(0, drawnKids))"]],
      [[/for \(const x of shown\)/, "the conversations are drawn from the whole list (for (const x of shown))"], [/rv\.shown\.slice\(skip, skip \+ this\.max\)/, "the runs are sliced by hand, outside runsWindow"]]) },
  { screen: "Files (ws-files)", mod: "ws-files", file: "filelistfacts.js", uses: ["treeDraw", "treePin", "foundDraw"], cases: filesCases,
    guards: guardsOf([[/treeDraw\(rows, \{[^}]*searching:[^}]*\bpin \}\)/, "the tree isn't laid out by treeDraw(rows, { searching, pin })"],
      [/const pin = treePin\(rows, \{ reveal: this\.reveal, editing: [^\n]*this\.edit\.path[^\n]*asked: this\.asked, cursor: this\.cursor, file: this\.file \}\)/, "the tree's pin isn't treePin's, given the reveal, the row being named, the one asked for, the cursor and the open file"], [/this\.treeItems\(t, drawn\.rows, rows\)/, "the tree's rows aren't drawn from treeDraw's rows"],
      [/\n  show\(path, cx, opts = \{\}\) \{\n(?:(?!  \}\n).*\n)*?    this\.asked = path \?\? null;/, "show() doesn't keep the row of the file it opens (this.asked = path): it would leave a long tree after a click elsewhere"],
      [/foundDraw\(rows, \{ pin:/, "the flat list isn't laid out by foundDraw"], [/children\(d\.rows\.map\(\(r\) =>/, "the flat list isn't drawn from foundDraw's rows"]],
      [[/this\.treeItems\(t, rows\)/, "the tree is drawn whole (treeItems(t, rows))"], [/children\(rows\.map\(\(r, i\) =>/, "the flat list is drawn whole (rows.map(…))"]]) },
  { screen: "the switcher (ws-switcher)", mod: "ws-switcher", file: "switchlistfacts.js", uses: ["switcherDraw"], cases: switcherCases,
    guards: guardsOf([[/switcherDraw\(parts\.rows,[^)]*pin: this\.sel/, "the rows under Active aren't laid out by switcherDraw(parts.rows, { pin: this.sel })"], [/const rows = cut\.rows;/, "the rows under Active aren't drawn from switcherDraw's rows"],
      [/switcherDraw\(found, \{ searching: true/, "a filter's matches aren't laid out by switcherDraw(found, { searching: true, … })"], [/for \(const r of cut\.rows\)/, "a filter's matches aren't drawn from switcherDraw's rows"]],
      [[/const rows = parts\.rows;/, "the rows under Active are drawn whole (parts.rows)"], [/for \(const r of found\)/, "a filter's matches are drawn whole (for (const r of found))"]]) },
  { screen: "Agent presets (ws-presets)", mod: "ws-presets", file: "presetlistfacts.js", uses: ["presetsDraw", "presetKey"], cases: presetsCases,
    guards: both(times(/\bitem\(p, /g, 1, "item(p, …), a preset's row"), guardsOf([[/presetsDraw\(own, global, \{[^\n]*pin: this\.sel/, "the two groups aren't laid out by presetsDraw(own, global, { pin, … })"], [/\.\.\.d\.rows\.map\(\(p\) => item\(/, "the presets aren't drawn from presetsDraw's rows"], [/children\(cut\(drawn\[0\],/, "this workspace's presets aren't drawn through cut"], [/children\(cut\(drawn\[1\],/, "every workspace's presets aren't drawn through cut"]])) },
  { screen: "the + menu (ws-new-menu)", mod: "ws-new-menu", file: "menulistfacts.js", uses: ["menuDraw", "listPx"], cases: menuCases,
    guards: guardsOf([[/menuDraw\(installed, presets, \{[^\n]*pin: this\.menuFor/, "the agents and presets aren't laid out by menuDraw(installed, presets, { pin: this.menuFor })"], [/children\(cut\(da, da\.rows\.map\(/, "the agents aren't drawn from menuDraw's rows"], [/children\(cut\(dp, dp\.rows\.map\(/, "the presets aren't drawn from menuDraw's rows"],
      [/keyTarget\([^\n]*da\.rows, dp\.rows\)/, "the number keys don't go by the drawn rows"], [/listPx\(da\)[^\n]*listPx\(dp\)/, "the menu's height isn't added up over the drawn rows (listPx)"]],
      [[/children\((installed|presets)\.map\(/, "a list is drawn whole (installed/presets.map(…))"]]) },
  { screen: "Projects and Spaces (ws-spaces)", mod: "ws-spaces", file: "spacelistfacts.js", uses: ["projectsDraw", "spacesDraw", "linesPx", "linesAbove", "pressSized"], cases: spacesCases,
    guards: both(times(/\.map\(draw\)/g, 2, "the spaces drawn by draw"), times(/this\.project(Cell|Row)\(r, t/g, 2, "the projects' rows and cells"), guardsOf([[/projectsDraw\(rows, \{[^\n]*pin: lit/, "the projects aren't laid out by projectsDraw(rows, { pin: lit })"], [/this\.cutRows\(d, d\.rows\.map\(\(r\) => \(collapsed \? this\.projectCell/, "the projects aren't drawn from projectsDraw's rows"],
      [/spacesDraw\(machineNames\.map\(/, "the spaces aren't laid out by spacesDraw(machineNames.map(…))"], [/this\.cutRows\(laid\[0\], laid\[0\]\.rows\.map\(draw\)/, "this computer's spaces aren't drawn from spacesDraw's rows"], [/this\.cutRows\(d, d\.rows\.map\(draw\)/, "a machine's spaces aren't drawn from spacesDraw's rows"],
      [/this\.paging = true; this\.pressedAt = Date\.now\(\);/, "a press on Show 20 more isn't noted (this.pressedAt)"], [/on_size_change\(\(_size, cx\) => \{ if \(this\.activeAt >= 0 && !pressSized\(this\.pressedAt\)\)/, "the block growing for a press scrolls the list to the lit row (no pressSized)"],
      [/fitBlock\(d\.rows\.length,/, "the Projects block's height doesn't go by the drawn rows"]], [[/(?<![.\w])(rows|mine)\.map\(draw\)/, "the spaces are drawn whole (rows/mine.map(draw))"]])) },
  modelScreen("the + menu", "ws-new-menu", "hi", "scroll"), modelScreen("Agent presets", "ws-presets", "findHi", "findScroll"),
  modelScreen("Automations", "ws-automations", "findHi", "findScroll"), modelScreen("Hand off", "ws-agents", "hoFindHi", "hoFindScroll"),
  { screen: "an always-on agent's conversation (ws-always)", mod: "ws-always", page: "setuppage.js", own: true, file: "alwayslistfacts.js", uses: ["turnsDraw"], cases: turnsCases,
    guards: guardsOf([[/const drawn = turnsDraw\(turns, rep\)/, "the conversation isn't cut by turnsDraw(turns, rep)"], [/drawn\.rows\.forEach\(\(m, i\) =>/, "the messages aren't drawn from turnsDraw's rows"]],
      [[/\bturns\.(forEach|map)\(/, "the conversation is drawn whole"]]) },
  { screen: "an always-on agent's pickers (ws-always)", mod: "ws-always", own: true, file: "alwayslistfacts.js", uses: ["listDraw"], cases: pickerCases,
    guards: guardsOf([[/hits = listDraw\(v\.hits\)/, "a picker isn't cut by listDraw(v.hits)"], [/children\(hits\.rows\.map\(/, "a picker's rows aren't drawn from listDraw's"], [/const people = listDraw\(uhits\)/, "the people aren't cut by listDraw(uhits)"], [/children\(people\.rows\.map\(/, "the people aren't drawn from listDraw's rows"]],
      [[/\b(v\.hits|uhits)\.(forEach|map)\(/, "a picker's list is drawn whole"]]) },
  { screen: "the assistant's tasks (ws-always)", mod: "ws-always", page: "taskpage.js", own: true, file: "alwayslistfacts.js", uses: ["tasksDraw", "tasksShown", "listDraw"], cases: taskCases,
    guards: guardsOf([[/const g = tasksDraw\(all, this\.opened\)/, "the groups aren't cut by tasksDraw(all, this.opened)"], [/g\.rows\.forEach\(\(x, i\) =>/, "the tasks aren't drawn from tasksDraw's rows"]],
      [[/Object\.values\(this\.file\.tasks\)\.(forEach|map)\(/, "every task is drawn"]]) },
  { screen: "Open file (ws-open)", mod: "ws-open", own: true, file: "openlistfacts.js", uses: ["OPEN_SHOW", "stripOf"], cases: openCases,
    guards: guardsOf([[/const strip = stripOf\(lines,/, "the strip isn't stripOf(lines, …)"], [/children\(strip\.drawn\.map\(/, "the lines aren't drawn from stripOf's drawn ones"]], [[/children\(lines\.map\(/, "every line is drawn (lines.map(…))"]]) },
];

for (const s of SCREENS) {
  // A screen that keeps its own paging (History, Open file) carries no copy of the rule: its cases are custom.
  const path = `mods/${s.mod}/${s.file}`, rule = s.own ? "scripts/check-long-lists.mjs" : `mods/${s.mod}/longlistfacts.js`;
  if (!existsSync(at(path)) || !existsSync(at(rule))) { fail(`${s.screen}: ${existsSync(at(path)) ? rule : path} is missing`, "restore it, or take the screen out of scripts/check-long-lists.mjs"); continue; }
  const page = s.page ?? "main.js", main = readFileSync(at(`mods/${s.mod}/${page}`), "utf8"); // page: the file that draws it
  const imports = [...main.matchAll(new RegExp(String.raw`import\s*\{([^}]*)\}\s*from\s*["']\./${s.file.replace(/\./g, "\\.")}["']`, "g"))].flatMap((x) => x[1].split(",").map((w) => w.trim().split(/\s+as\s+/)[0]));
  for (const u of s.uses) if (!imports.includes(u)) fail(`${s.screen}: mods/${s.mod}/${page} doesn't import ${u} from ./${s.file}`, "draw its lists by that file, so this check counts what the screen draws");
  for (const g of s.guards ? s.guards(main) : []) fail(`${s.screen}: mods/${s.mod}/${page}: ${g}`, `draw each list from ${s.file}'s result`);
  let m, r;
  try { m = await load(path); r = s.own ? null : await load(rule); } catch (e) { fail(`${s.screen}: ${path} doesn't load (${String(e?.message ?? e).split("\n")[0]})`, "fix it: it must load under plain Node"); continue; }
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
    if (c.timed == null && !noted.has(s.screen)) { noted.add(s.screen); console.log(`note: ${s.screen}: ${c.name}: untimed (its *_TIMED is null), so its ceiling is held to ${REAL_CARD_ROWS} rows until it's measured`); }
    if (!(c.ceiling >= 1 && c.ceiling <= limit)) { fail(`${s.screen}: ${c.name}: its ceiling is ${c.ceiling} rows, past the ${limit} ${c.timed == null ? "held for a screen not timed yet" : "timed for it"}`, `lower it, or time the rows (30 ms or less) and raise the *_TIMED beside it`); continue; }
    if (c.test) { for (const bad of c.test()) fail(`${s.screen}: ${c.name}: ${bad}`, `check ${s.file}`); continue; }
    if (c.custom) {
      const counts = c.draw();
      const worst = Math.max(0, ...counts);
      if (!counts.length) fail(`${s.screen}: ${c.name} draws nothing`, `check ${s.file}`);
      else if (worst > c.ceiling) fail(`${s.screen}: ${c.name} draws ${worst} rows, over its ceiling of ${c.ceiling}`, `draw by ${s.file}, or lower what it gives`);
      continue;
    }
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
      while (w && w.more > 0 && n++ < 10 * N) {
        const to = w.to;
        d = c.draw(press(w, r.pressMore));
        if ((bad = over(d, ` after Show more on ${key} (${n}×)`))) break;
        w = find(d, key, fold);
        if (!w || w.to <= to) { fail(`${s.screen}: ${c.name}: Show more on ${key} doesn't move past row ${to}`, "each press must draw the next rows (longlistfacts.js pressMore)"); bad = true; break; }
      }
      if (bad || !w) continue;
      if (w.more > 0) { fail(`${s.screen}: ${c.name}: Show more on ${key} never reaches its last row`, "check longlistfacts.js pressMore"); continue; }
      n = 0;
      while (w && w.from > 0 && n++ < 10 * N) {
        d = c.draw(press(w, r.pressEarlier));
        if (over(d, ` after Show earlier on ${key}`)) break;
        w = find(d, key, fold);
      }
    }
  }
}
process.exit(failed ? 1 : 0);
