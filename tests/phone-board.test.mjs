// The board on a phone (phone/cards.js, boardrows.js, board.js): the calls board, boards and card against the contract's kinds of
// value, what may be read, who works on a card, how old a pull request's state is, and who hears that something changed.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { StandIn, heard, home, mac, until, wait } from "./phone-start-world.mjs";
import * as B from "../mods/ws-switcher/phone/boardrows.js";
import { entryOf, TEXT } from "../mods/ws-switcher/phone/cards.js";
import { reviewItem, finishOf, toTryOf, wholeTryOf } from "../mods/ws-switcher/inboxfacts.js";
import { boardOf, cardFromText, sortCards } from "../mods/ws-switcher/boardplan.js";

const put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof t === "string" || Buffer.isBuffer(t) ? t : JSON.stringify(t)); };
const card = (fields, body = "") => `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}\n`).join("")}---\n${body}`;
const NOTE = "Bills load again when the list is pulled down.\n\n## To try\n\n- [x] Open Billing on the phone\n- [ ] Pull the list down\n- [ ] Turn the phone\n- [ ] Go **back** to the list\n\n## Notes\n\n- 2026-12-26: built on feat/pull-to-refresh\n";
const TABLE = "Gifts can be bought for someone else.\n\n## Slices\n\n| Slice | Title | Repo | Status | Branch | PR | Terminal | Started |\n|---|---|---|---|---|---|---|---|\n";
const facts = (number, more = {}) => ({ number, url: `https://github.com/acme/app/pull/${number}`, title: "Bills", state: "open", draft: false, branch: "feat/bills", base: "main", mergeable: true, merge: "CLEAN", decision: "APPROVED", checks: { total: 2, passed: 2, failed: [], pending: [] }, reviews: [], ...more });

const over = [];
after(async () => { for (const f of over.reverse()) await f(); });
// A home with demo workspaces, the Mac's part on it and, unless engine is false, a stand-in engine with one space per workspace.
async function world({ engine = true, shape = () => {} } = {}) {
  const h = home(), W = {
    // What's saved is told here at once. macOS tells it too, but seconds later on a busy Mac, or never; that its word comes through at all, heard() sees.
    tells: (name) => { if (W.up) W.m.reads.touch(name); }, saves: (file, what, name) => { put(file, what); W.tells(name); },
    h, tasks: (ws = "acme") => `${h}/.herdr/workspaces/${ws}/tasks`, put: (name, text, ws = "acme") => { put(`${W.tasks(ws)}/${name}.md`, text); W.tells(`${ws}/tasks/${name}.md`); },
    settings: (ws, o) => W.saves(`${h}/.herdr/workspaces/${ws}/workspace.jsonc`, typeof o === "string" ? o : { name: ws, root: `${h}/work/${ws}`, ...o }, `${ws}/workspace.jsonc`), off: (...ids) => put(`${h}/off.json`, ids),
    prs: (items) => put(`${h}/.herdr/runner/prs.json`, typeof items === "string" ? items : { items }), file: (name, ws = "acme") => `${W.tasks(ws)}/${name}.md`,
  };
  await shape(W);
  if (engine) {
    W.e = await new StandIn(`${h}/e.sock`).open();
    W.e.spaces = ["acme", "shop"].map((id) => ({ id: `s-${id}`, name: id, folder: `${h}/work/${id}`, tabs: [1, 2].map((n) => ({ id: `${id}-tab${n}`, name: `Tab ${n}`, root: {} })) }));
    put(`${h}/.config/herdr-app/shared.json`, { "workspaces.assigned": { "s-acme": "acme", "s-shop": "shop" } });
    // A session as the Mac starts one: in a space's tab.
    W.agent = (ws = "acme", tab = 1, state = "working") => { const t = W.e.add({ cwd: `${h}/work/${ws}`, argv: ["claude"], labels: { "herdr.space": `s-${ws}`, "herdr.tab": `${ws}-tab${tab}` } }); if (state) W.e.says(t, state); return t; };
  }
  W.m = mac(h);
  W.line = W.m.line();
  await heard(W.m.reads);
  W.up = true;
  W.ask = (call, args = {}, l = W.line) => W.m.ask(l, call, args);
  W.nudges = (l, what = "board") => l.said.filter((o) => o.event === "changed" && o.what === what).length;
  W.look = () => W.m.reads.look();
  const tick = setInterval(() => W.look(), 250); // the worker's own look, four times as often
  over.push(async () => { clearInterval(tick); await W.m.stop(); if (engine) await W.e.close().catch(() => {}); fs.rmSync(h, { recursive: true, force: true }); });
  return W;
}

// The kinds of value in the contract's examples (part 5, board.md): "a|b" either, [x] a list of x.
const N = "number", S = "string", Z = "null", BO = "boolean";
const AGENT = { state: `${S}|${Z}`, name: `${S}|${Z}`, session: `${S}|${Z}`, made: `${N}|${Z}` }, PR = { number: `${N}|${Z}`, url: `${S}|${Z}`, label: S, tone: S, at: `${N}|${Z}`, repo: `${S}|${Z}` };
const ROW = { card: S, id: `${S}|${Z}`, title: S, col: S, priority: `${S}|${Z}`, folder: `${S}|${Z}`, kind: S, line: `${S}|${Z}`, agent: [null, AGENT], prs: [PR], try: [null, { all: N, open: N, failed: N }] };
const BOARD = { state: S, n: N, at: N, start: S, finish: S, columns: [{ col: S, name: S, count: N }], col: S, words: S, from: N, all: BO, count: N, cards: [ROW] };
const BOARDS = { n: N, at: N, boards: [{ ws: S, start: { col: S, name: S, count: N }, finish: { col: S, name: S, count: N } }], cards: [{ ws: S, ...ROW }], count: N, all: BO };
const STEP = { n: N, text: S, is: S, said: `${S}|${Z}`, day: `${S}|${Z}`, pics: `${N}|${Z}`, sent: `${N}|${Z}`, before: `${S}|${Z}`, more: `${S}|${Z}` }, SLICE = { slice: S, title: S, col: S, name: S, repo: `${S}|${Z}`, agent: [null, AGENT], branch: `${S}|${Z}` };
const CARD = {
  state: S, n: N, at: N, ...ROW, try: [null, { sum: S, all: N, open: N, failed: N, steps: [STEP], after: `${S}|${Z}` }], columns: [{ col: S, name: S }], start: S, finish: S, text: S, cuts: { try: [null, [N]], slices: [null, [N]] }, size: N, whole: BO, sum: S,
  runs: `${S}|${Z}`, slices: [null, [SLICE]], cards: [null, [ROW]], spec: [null, { item: S, title: S, status: `${S}|${Z}`, hand: N, here: BO }], tree: [null, { name: S, branch: `${S}|${Z}`, there: BO }], back: Z, starting: [null, { step: S, since: N, by: S }], rest: `${S}|${Z}`,
};
function fits(v, k, at = "") {
  if (typeof k === "string") return assert.ok(k.split("|").includes(v === null ? "null" : typeof v), `${at}: ${JSON.stringify(v)} isn't ${k}`);
  if (Array.isArray(k) && k[0] === null) return v === null ? undefined : fits(v, k[1], at);
  if (Array.isArray(k)) { assert.ok(Array.isArray(v), `${at} is a list`); return v.forEach((x, i) => fits(x, k[0], `${at}[${i}]`)); }
  assert.deepEqual(Object.keys(v).sort(), Object.keys(k).sort(), `${at}: its keys`);
  for (const [key, kind] of Object.entries(k)) fits(v[key], kind, `${at}.${key}`);
}

describe("the rules, without a Mac", () => {
  const ws = (board, id = "acme") => ({ id, root: "/w", board }), shelf = (cards, board) => B.shelfOf(ws(board), Object.entries(cards).map(([n, t]) => entryOf(`${n}.md`, `/t/${n}.md`, Buffer.from(t))));
  const none = { home: "/h", items: {}, who: { known: true, terminals: [], session: () => null } }, ids = (r) => r.cards.map((c) => c.card);

  test("own columns, one for start and finish, and a status that's no column", () => {
    const s = shelf({ "A-1": card({ status: "waiting" }), "A-2": card({ status: "Ready-to-go" }), "A-3": card({}), "A-4": card({ status: "Now" }) }, { columns: ["Ideas", "Ready-to-go", "now"], start: "now", finish: "now" });
    const r = B.boardAnswer(s, none);
    assert.deepEqual(r.columns, [{ col: "ideas", name: "Ideas", count: 2 }, { col: "ready-to-go", name: "Ready to go", count: 1 }, { col: "now", name: "Now", count: 1 }]);
    assert.deepEqual([r.start, r.finish, r.col, ids(r)], ["now", "now", "now", ["A-4"]]);
    assert.deepEqual(ids(B.boardAnswer(s, none, { col: "ideas" })), ["A-1", "A-3"]);
    assert.equal(B.boardAnswer(s, none, { col: "gone" }).col, "now");
    const m = B.boardsAnswer([{ s, ctx: none }], []);
    assert.deepEqual([ids(m), m.count, m.boards], [["A-4"], 1, [{ ws: "acme", start: { col: "now", name: "Now", count: 1 }, finish: { col: "now", name: "Now", count: 1 } }]]);
  });

  test("without a column asked for: the start column, else the first with cards, else the first", () => {
    assert.equal(B.boardAnswer(shelf({ "A-1": card({ status: "doing" }), "A-2": card({ status: "todo" }) }), none).col, "doing");
    assert.equal(B.boardAnswer(shelf({ "A-1": card({ status: "done" }), "A-2": card({ status: "todo" }) }), none).col, "todo");
    assert.equal(B.boardAnswer(shelf({}), none).col, "backlog");
  });

  test("the board's order, pages, and n: the same on every page, another when a card comes", () => {
    const many = Object.fromEntries(Array.from({ length: 108 }, (_, i) => [`A-${i + 1}`, card({ status: "done", priority: i === 70 ? "high" : "" })])), s = shelf(many);
    const page = (sh, from, most) => B.boardAnswer(sh, none, { col: "done", from, most });
    const all = [page(s, 0), page(s, 50), page(s, 100)];
    assert.deepEqual(all.map((p) => [p.cards.length, p.all, p.count, p.from]), [[50, false, 108, 0], [50, false, 108, 50], [8, true, 108, 100]]);
    assert.deepEqual(all.flatMap(ids), sortCards(s.cards).map((c) => c.id));
    assert.equal(ids(all[0])[0], "A-71");
    assert.equal(new Set(all.map((p) => p.n)).size, 1);
    assert.notEqual(page(shelf({ ...many, "A-0": card({ status: "done" }) }), 50).n, all[0].n);
    assert.notEqual(page(shelf({ ...many, "B-1": card({ status: "todo" }) }), 50).n, all[0].n, "also one in another column");
    assert.deepEqual([page(s, 0, 500).cards.length, page(s, 0, 0).cards.length, page(s, -4, 2.5).cards.length, page(s, 900).cards.length, page(s, 900).all], [108, 1, 50, 0, true]);
  });

  test("words: number, title, folder, agent and text, each anywhere and in any case, and the counts with them", () => {
    const s = shelf({ "ACM-1": card({ title: "Pull to Refresh", folder: "app", agent: "implementer", status: "review" }, "the bills\n"), "ACM-2": card({ title: "\u0130stanbul", status: "todo" }), "ACM-3": card({ title: "Other", status: "todo" }) });
    const find = (words) => { const r = B.boardAnswer(s, none, { words }); return [r.columns.reduce((n, c) => n + c.count, 0), ids(r)]; };
    for (const w of ["refresh app", "REFRESH", "acm-1 bills", "implem", " pull   refresh "]) assert.deepEqual(find(w), [1, ["ACM-1"]], w);
    for (const w of ["\u0130STANBUL", "\u0130stanbul", "stanbul"]) assert.deepEqual(find(w), [1, ["ACM-2"]], w);
    assert.deepEqual(find("zebra"), [0, []]);
    assert.equal(B.boardAnswer(s, none, { words: "zebra" }).col, "backlog");
    assert.equal(B.boardAnswer(s, none, { words: "x".repeat(300) }).words.length, 200);
    for (const w of [undefined, null, 7, { a: 1 }]) assert.equal(B.boardAnswer(s, none, { words: w }).words, "");
  });

  test("a group card holds its cards, a spec card has its slices, and a card found in a group shows the group", () => {
    const s = shelf({
      "group-small": card({ id: "group-small", title: "Small fixes", kind: "group", status: "doing" }), "ACM-4": card({ title: "Typo", parent: "group-small", status: "review" }), "ACM-5": card({ title: "Icon", parent: "group-small", status: "doing" }),
      "ACM-9": card({ title: "Gifts", spec: "acme/gifts", status: "doing" }, `${TABLE}| S1 | Schema | api | done | | | | |\n| S2 | Checkout | app | review | | | | |\n| S3 | Mail | api | nowhere | | | | |\n`),
    });
    const r = B.boardAnswer(s, none), [spec, group] = r.cards;
    assert.deepEqual(r.columns.map((c) => c.count), [0, 0, 2, 0, 0]);
    assert.deepEqual([spec.kind, spec.line, spec.id], ["spec", "3 slices · 1 in review · 1 done", "ACM-9"]);
    assert.deepEqual([group.kind, group.line, group.id, group.card, group.agent], ["group", "2 cards · 1 in review", null, "group-small", null]);
    assert.deepEqual(ids(B.boardAnswer(s, none, { words: "typo" })), ["group-small"]);
    assert.deepEqual(B.slicesOf(s, s.cards.find((c) => c.id === "ACM-9"), none.who).map((x) => [x.slice, x.title, x.col, x.name, x.repo, x.agent]), [["S1", "Schema", "done", "Done", "api", null], ["S2", "Checkout", "review", "Review", "app", null], ["S3", "Mail", "backlog", "Backlog", "api", null]]);
    assert.equal(B.slicesOf(s, s.cards.find((c) => c.id === "ACM-4"), none.who), null);
  });

  test("a group card has the cards under it as rows, in the board's order, whatever column they're in", () => {
    const s = shelf({ "group-small": card({ id: "group-small", title: "Small fixes", kind: "group", status: "done" }), "ACM-4": card({ title: "Typo", parent: "group-small", status: "review" }), "ACM-10": card({ title: "Icon", parent: "group-small", status: "done" }), "ACM-11": card({ parent: "group-small", priority: "high" }), "ACM-5": card({}), "group-none": card({ id: "group-none", kind: "group" }) });
    const held = (id) => B.heldBy(s, s.cards.find((c) => c.id === id), none), rows = held("group-small");
    assert.deepEqual(rows.map((r) => [r.card, r.col]), [["ACM-11", "backlog"], ["ACM-4", "review"], ["ACM-10", "done"]]);
    assert.match(B.rowOf(s, s.cards.find((c) => c.id === "group-small"), none).line, /^3 cards/);
    rows.forEach((r) => fits(r, ROW, r.card));
    assert.deepEqual([held("group-none"), held("ACM-4"), held("ACM-5")], [[], null, null]);
  });

  test("where the steps and the slices stand in a card's text, as the contract's examples have it", () => {
    const cuts = (body, slices = null) => { const e = entryOf("A-1.md", "/t/A-1.md", Buffer.from(card({}, body))), c = B.cutsOf(e.text, e.tries, slices); return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v && [v[0], e.text.slice(v[0], v[0] + v[1])]])); };
    const steps = "## To try\n\n- [x] Open\n- [ ] Pull 👍\n  more\n\n";
    assert.deepEqual(cuts(`👋 First.\n\n${steps}## Notes\n\n- x\n`), { try: [11, steps], slices: null });
    assert.deepEqual(cuts(`${steps.trimEnd()}`), { try: [0, steps.trimEnd()], slices: null });
    assert.deepEqual(cuts(`a\r\n\r\n${steps.replace(/\n/g, "\r\n")}# End\r\n`).try, [3, steps]);
    assert.deepEqual(cuts("a\n\n## To try\n\nNothing yet.\n"), { try: null, slices: null }, "without a step nothing is left out of the text");
    const table = "## Slices\n\n| Slice | Title |\n|---|---|\n| S1 | Schema |\n";
    assert.deepEqual(cuts(`Gifts.\n\n${table}\n## Notes\n\nx\n`, []), { try: null, slices: [8, `${table}\n`] });
    assert.deepEqual(cuts(`Gifts.\n\n${table}`, []).slices, [8, table]);
    assert.equal(cuts(`Gifts.\n\n${table}`).slices, null, "a table that isn't a spec's stays in the text");
  });

  test("nothing of the section is hidden: each line is a step's words, its note, or stands around it", () => {
    const parts = (section) => { const t = wholeTryOf(`Words.\n\n${section}`); return [t.items.map((x) => [x.text, x.before, x.more]), t.after]; };
    assert.deepEqual(parts("## To try\n\n- [ ] a\n- [x] b\n\n## Notes\n\nno\n"), [[["a", null, null], ["b", null, null]], null]);
    assert.deepEqual(parts("## To try\nStart it first:\n\n    npm start\n\n### Phone\n- [ ] Pull the\n  list down\n  - with two fingers\n    slowly\n  - Didn't work (2026-12-27): it stays\n    empty\n  - Picture: ~/a.jpg\n  Then wait.\nLazy line\n\n  Still the first one's.\n* [x] b\n  - Didn't work (2026-12-26): old\n\nAt the end, look.\n\n| a | b |\n# Notes\n\nno\n"), [
      [["Pull the", "Start it first:\n\n    npm start\n\n### Phone", "list down\n- with two fingers\n  slowly\nThen wait."], ["b", "Lazy line\n\n  Still the first one's.", "- Didn't work (2026-12-26): old"]], "At the end, look.\n\n| a | b |"]);
    assert.deepEqual(parts("## To try\n- [ ] a\n\t- [ ] inner\n\t\tdeep\n  shallow\n"), [[["a", null, null], ["inner", null, "deep"]], "  shallow"]);
    assert.deepEqual(parts("## To try\r\n\r\nFirst\r\n- [ ] a\r\n  more\r\nlast"), [[["a", "First", "more"]], "last"]);
    assert.deepEqual(parts("## To try\n- [ ] a\n\nRest of one.\n## Other\nnot this\n## To try\nHead of two.\n- [ ] b\n"), [[["a", null, null], ["b", "Rest of one.\nHead of two.", null]], null], "two such sections");
    assert.deepEqual(parts("## To try\n\nNothing yet.\n"), [[], null]);
    // Made-up sections: every line that isn't blank is in one place, and in one only.
    const LINES = ["- [ ] step", "- [x] ticked", "  wrapped", "    deep", "  - a point", "\t- [ ] inner", "Prose", "### Part", "", "", "  - Didn't work (2026-12-27): no", "  - Picture: ~/a.jpg", "```", "1. one"];
    let seed = 7;
    const next = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
    for (let k = 0; k < 500; k++) {
      const lines = Array.from({ length: 1 + next(14) }, (_, i) => { const l = LINES[next(LINES.length)]; return l && !/Didn't|Picture|```/.test(l) ? `${l} <${i}>` : l; }), body = `## To try\n${lines.join("\n")}\n`, t = wholeTryOf(body);
      const { items } = toTryOf(body);
      assert.deepEqual(t.items.map(({ before, more, ...x }) => x), items);
      if (!items.length) continue;
      const said = [...t.items.flatMap((x) => [x.before, x.text, x.more]), t.after].filter((x) => x !== null).join("\n");
      for (const [i, l] of lines.entries()) if (l.includes("<")) {
        const inNote = t.items.some((x) => x.failed?.said.includes(`<${i}>`)); // a wrapped line of what the person said
        assert.equal(said.split(`<${i}>`).length - 1 + Number(inNote), 1, `${l} in\n${body}`);
      }
      const count = (re, s) => (s.match(re) ?? []).length, failed = t.items.filter((x) => x.failed);
      assert.equal(count(/Didn't work/g, said) + failed.length, count(/Didn't work/g, body), body);
      assert.equal(count(/Picture:/g, said) + failed.reduce((n, x) => n + x.failed.pics.length, 0), count(/Picture:/g, body), body);
    }
  });

  test("the sum of the steps: of the list alone", () => {
    const sum = (body) => B.trySum(entryOf("A-1.md", "", Buffer.from(card({}, body))).tries), was = sum(NOTE);
    assert.match(was, /^[0-9a-f]{16}$/);
    assert.equal(sum(NOTE.replace("Bills load", "Bills now load").replace("built on", "made on")), was);
// What stands around the steps counts too: "Open" under Phone isn't "Open" under Mac (F4).
    for (const [x, y] of [["## To try\n", "## To try\n\nStart it first.\n"], ["Turn the phone\n", "Turn the phone\n  twice\n"], ["## Notes", "So.\n\n## Notes"]]) assert.notEqual(sum(NOTE.replace(x, y)), was, y);
    const parts = (one, two) => sum(`## To try\n\n### ${one}\n- [ ] Open\n\n### ${two}\n- [ ] Open\n`), long = (x) => sum(`## To try\n\n- [ ] Open\n  ${"long ".repeat(TEXT / 4)}${x}\n`);
    assert.notEqual(parts("Phone", "Mac"), parts("Mac", "Phone"));
    assert.notEqual(long("on"), long("off"), "also in a part that's too long to be sent");
    for (const [a, b] of [["- [ ] Turn", "- [x] Turn"], ["Turn the phone", "Turn the phone twice"], ["- [ ] Turn the phone\n", ""]]) assert.notEqual(sum(NOTE.replace(a, b)), was, b);
    const failed = { checked: false, text: "Pull", failed: { day: "2026-12-27", said: "empty", pics: ["~/a.jpg", "~/b.jpg"] } }, list = (f) => ({ items: [{ ...failed, failed: f }], total: 1, unchecked: 1 });
    const sums = [failed.failed, null, { ...failed.failed, said: "blank" }, { ...failed.failed, day: "2026-12-28" }, { ...failed.failed, pics: ["~/a.jpg"] }].map((f) => B.trySum(list(f)));
    assert.equal(new Set(sums).size, 5);
    const { steps: [step], ...rest } = B.tryOf(list(failed.failed), { there: (p) => p === "~/a.jpg", sent: () => 7 });
    assert.deepEqual([step, rest.failed, rest.open], [{ n: 0, text: "Pull", is: "failed", said: "empty", day: "2026-12-27", pics: 1, sent: 7, before: undefined, more: undefined }, 1, 1]);
    assert.equal(B.tryOf({ items: [{ ...failed, checked: true }], total: 1, unchecked: 0 }).steps[0].is, "done");
  });
});

describe("pull requests, by what the runner last read", () => {
  const hours = Date.now() - 2 * 3600e3, one = (fields, items, body = "") => { const f = "/t/A-1.md"; return B.prsOf(cardFromText(card(fields, body), "A-1.md", f), { root: "/w/acme" }, items); }, F = "/t/A-1.md";

  test("a label stays however old it is, with when it was read", () => {
    assert.deepEqual(one({ pr: "https://github.com/acme/app/pull/41" }, { [F]: { f: facts(41), at: hours, err: null } }), [{ number: 41, url: "https://github.com/acme/app/pull/41", label: "Ready to merge", tone: "done", at: hours, repo: null }]);
    assert.equal(one({ branch: "feat/bills" }, { [F]: { f: facts(41, { state: "merged" }), at: hours } })[0].label, "Merged");
    assert.equal(one({ branch: "feat/bills" }, { [F]: { f: facts(41, { checks: { total: 1, passed: 0, failed: ["unit"], pending: [] } }), at: hours } })[0].label, "Checks failing");
  });
  test("one that can't be read keeps its last label for ten minutes, with when that was, and is empty after", () => {
    const at = 1798372800000, minutes = (m, err = "gh isn't there", f = facts(41)) => B.prsOf(cardFromText(card({ branch: "feat/bills" }), "A-1.md", F), { root: "/w/acme" }, { [F]: { f, at, err } }, at + m * 60000)[0];
    const kept = { number: 41, url: "https://github.com/acme/app/pull/41", label: "Ready to merge", tone: "done", at, repo: null };
    for (const m of [0, 2, 10]) assert.deepEqual(minutes(m), kept, `${m} minutes`);
    assert.deepEqual(minutes(10.1), { ...kept, label: "", tone: "dim" });
    assert.deepEqual(minutes(600, null), kept, "with the runner off nothing failed, and at says how old it is");
    assert.equal(minutes(600, "no", facts(41, { state: "merged" })).label, "Merged", "that stays true, as on the Mac");
  });
  test("one that never was read has its number and link", () => {
    const never = { number: 40, url: "https://github.com/acme/app/pull/40", label: "", tone: "dim", at: null, repo: null };
    assert.deepEqual(one({ pr: never.url }, {}), [never]);
    assert.deepEqual(one({ pr: never.url }, { [F]: { err: "no", at: 5 } }), [never]);
    assert.deepEqual(one({ pr: "#40" }, {}), [{ ...never, url: null }]);
    assert.deepEqual(one({ pr: "https://github.com/acme/app/pull/40/files?x=javascript" }, {})[0].url, null);
    for (const [fields, items] of [[{}, {}], [{ branch: "feat/bills" }, {}], [{ branch: "feat/bills" }, { [F]: { at: 5, err: null } }], [{ pr: "soon" }, {}], [{ branch: "x" }, { [F]: { f: "broken" } }], [{ branch: "x" }, { [F]: { f: { number: 3 } } }]]) assert.deepEqual(one(fields, items), []);
  });
  test("one read before the card named another isn't this card's", () => {
    const e = { f: facts(41), at: hours, want: "https://github.com/acme/app/pull/41|" };
    assert.equal(one({ pr: "https://github.com/acme/app/pull/41" }, { [F]: e })[0].label, "Ready to merge");
    assert.deepEqual(one({ pr: "https://github.com/acme/app/pull/52" }, { [F]: e }).map((p) => [p.number, p.label, p.at]), [[52, "", null]]);
    const failed = { ...e, want: "https://github.com/acme/app/pull/52|", err: "gh isn't there", at: Date.now() };
    assert.deepEqual(one({ pr: "https://github.com/acme/app/pull/52" }, { [F]: failed }).map((p) => [p.number, p.label, p.at]), [[52, "", null]], "also once a try to read the new one failed");
    assert.deepEqual(one({ branch: "feat/other" }, { [F]: { ...failed, want: "|feat/other" } }), []);
    assert.equal(one({ pr: "https://github.com/acme/app/pull/41" }, { [F]: { ...e, f: facts(60), follow: facts(60).url } })[0].number, 60, "a newer one on the branch, taken up by the watcher");
    assert.equal(one({ pr: "https://github.com/acme-old/app/pull/41" }, { [F]: { ...e, want: "https://github.com/acme-old/app/pull/41|" } })[0].number, 41, "a repo that was renamed");
    const long = `feat/${"long-".repeat(20)}`;
    assert.equal(one({ branch: long }, { [F]: { ...e, f: facts(41, { branch: `${long.slice(0, 59)}…` }), want: `|${long}` } })[0].number, 41, "a branch's name that the watcher keeps short");
    assert.equal(one({ pr: "https://github.com/acme/app/pull/41", branch: "feat/bills" }, { [F]: { ...e, want: "|feat/bills" } })[0].label, "Ready to merge", "its link was only written into the card since");
  });
  test("a spec card has one for each repo and branch, with the repo's name", () => {
    const body = `${TABLE}| S1 | Schema | api | done | feat/a | | | |\n| S2 | Checkout | app | doing | feat/b | | | |\n| S3 | Mail | api | doing | | | | |\n`;
    const got = one({ spec: "acme/gifts" }, { [F]: { f: facts(38, { state: "merged", branch: "feat/a" }), at: 1 }, [`${F}#app|feat/b`]: { f: facts(44, { branch: "feat/b", checks: { total: 1, passed: 0, failed: [], pending: ["unit"] } }), at: 2 } }, body);
    assert.deepEqual(got.map((p) => [p.number, p.label, p.at, p.repo]), [[38, "Merged", 1, "api"], [44, "Checks running", 2, "app"]]);
  });
  test("the watcher's at is its last good read: not a failed one, nor one that found none", () => {
    const h = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "prs-"))), mod = fileURLToPath(new URL("../mods/ws-switcher", import.meta.url)), pr = { number: 41, url: facts(41).url, title: "Bills", state: "OPEN", isDraft: false, headRefName: "feat/bills", baseRefName: "main", mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", reviewDecision: "APPROVED", statusCheckRollup: [], reviews: [] };
    over.push(() => fs.rmSync(h, { recursive: true, force: true }));
    put(`${h}/bin/gh`, `#!/bin/sh\ncat "$HOME/says"; [ ! -s "$HOME/fails" ] || { cat "$HOME/fails" >&2; exit 1; }\n`);
    fs.chmodSync(`${h}/bin/gh`, 0o755);
    const run = `const { PrWatcher } = await import(process.argv[1] + "/prs.js"); const fs = await import("node:fs");
      const w = new PrWatcher(), H = process.env.HOME, t = { key: "k", ws: "acme", pr: null, branch: "feat/bills", rows: [] }, out = [];
      w.repoOf = async () => ({ repo: "acme/app", folder: H }); w.learnt = w.note = async () => {};
      for (const [says, fails, pr] of JSON.parse(process.argv[2])) { fs.writeFileSync(H + "/says", says ? JSON.stringify(says) : ""); fs.writeFileSync(H + "/fails", fails ?? ""); t.pr = pr ?? null; const from = Date.now(); await w.read(t); const { at, err, f } = w.state.items.k; out.push([at >= from, err, f?.number ?? null]); await new Promise((r) => setTimeout(r, 5)); }
      console.log(JSON.stringify(out)); process.exit(0);`;
    const none = 'no pull requests found for branch "feat/bills"', turns = [[null, none], [pr], [null, "HTTP 502"], [pr, null, pr.url], [null, none], [{ ...pr, state: "MERGED" }]];
    const r = spawnSync(process.execPath, ["--import", `${mod}/runner/register.js`, "--input-type=module", "-e", run, mod, JSON.stringify(turns)], { cwd: h, env: { HOME: h, PATH: `${h}/bin:/usr/bin:/bin` }, encoding: "utf8", timeout: 20000 });
    assert.deepEqual(JSON.parse(r.stdout || JSON.stringify(r.stderr)), [[false, null, null], [true, null, 41], [false, "Couldn't read acme/app with gh: HTTP 502", 41], [true, null, 41], [false, null, 41], [true, null, 41]]);
  });
  test("n doesn't change when one was only read again", () => {
    const n = (at, label) => B.numberOf({ cards: [{ card: "A-1", prs: [{ number: 1, label, at }] }] });
    assert.equal(n(1, "Open"), n(2, "Open"));
    assert.notEqual(n(1, "Open"), n(1, "Merged"));
    assert.notEqual(B.numberOf({ at: 1 }), B.numberOf({ at: 2 }), "only of a pull request");
  });
});

describe("the calls, on a made-up home", () => {
  test("every answer has the contract's keys and kinds of value", async () => {
    const w = await world({ shape: (W) => {
      W.settings("shop", '{ "name": "Shop",\n "root": "~/shop"\n "board": 1 }');
      W.settings("garden", { board: { columns: ["ideas", "in-progress", "done"], start: "in-progress", finish: "done" } });
      W.settings("blog", { board: { columns: ["ideas", "in-progress", "to-check", "done"], start: "in-progress", finish: "to-check" } });
      W.put("BLO-2", card({ title: "New front page", status: "in-progress" }), "blog");
      W.put("ACM-12", card({ title: "Pull to refresh the bills", status: "review", priority: "high", folder: "app", worktree: `${W.h}/trees/app.wt-acm-12`, branch: "task/acm-12", pr: "https://github.com/acme/app/pull/41" }, NOTE));
      W.put("ACM-8", card({ title: "Coupons", status: "todo", deleted_spec: "acme/coupons", worktree: "~/trees/gone", folder: `${W.h}/code/api` }, "Coupons at checkout.\n"));
      W.put("ACM-9", card({ title: "Gifts", status: "doing", spec: "acme/gifts", agent: "implementer" }, `${TABLE}| S1 | Schema | api | done | feat/a | | | |\n| S2 | Checkout | app | doing | feat/b | | t77 | |\n`));
      W.put("ACM-20", card({ title: "All the logs", priority: "someday" }, `${"é".repeat(200000)}\n`));
      fs.mkdirSync(`${W.h}/trees/app.wt-acm-12`, { recursive: true });
      W.prs({ [W.file("ACM-12")]: { f: facts(41), at: 1000, err: null } });
    } });
    console.log(`# HOME of this test: ${w.h}`);
    const usual = await w.ask("board", { follow: true });
    fits(usual, BOARD, "board");
    assert.deepEqual([usual.col, usual.cards.map((c) => c.card), usual.columns.map((c) => c.count)], ["doing", ["ACM-9"], [1, 1, 1, 1, 0]]);
    assert.ok(Math.abs(usual.at - Date.now()) < 5000);
    const review = await w.ask("board", { col: "review" });
    fits(review, BOARD, "board");
    assert.deepEqual([review.cards[0].try, review.cards[0].prs[0].label, review.cards[0].prs[0].at, review.cards[0].agent], [{ all: 4, open: 3, failed: 0 }, "Ready to merge", 1000, null]);
    const empty = await w.ask("board", { ws: "garden" });
    fits(empty, BOARD, "board of a workspace without cards");
    assert.deepEqual([empty.col, empty.count, empty.cards, empty.all], ["ideas", 0, [], true]);
    assert.deepEqual(await w.ask("board", { ws: "shop" }), { state: "broken", line: 2 });
    assert.deepEqual(await w.ask("card", { ws: "shop", card: "SHO-1" }), { state: "broken", line: 2 });
    assert.deepEqual(await w.ask("board", { ws: "kitchen" }), { error: "not_there" });
    assert.deepEqual(await w.ask("card", { ws: "kitchen", card: "KIT-1" }), { error: "not_there" });

    const { broken, ...all } = await w.ask("boards", { ws: undefined });
    fits(all, BOARDS, "boards");
    assert.deepEqual([broken, all.count, all.cards.map((c) => `${c.ws}/${c.card}`)], [["shop"], 3, ["acme/ACM-12", "acme/ACM-9", "blog/BLO-2"]]);
    assert.deepEqual(all.boards[1], { ws: "blog", start: { col: "in-progress", name: "In progress", count: 1 }, finish: { col: "to-check", name: "To check", count: 0 } });

    const c = await w.ask("card", { card: "ACM-12" });
    fits(c, CARD, "card");
    assert.deepEqual([c.text, c.size, c.whole, c.sum], [NOTE, Buffer.byteLength(NOTE), true, crypto.createHash("sha256").update(fs.readFileSync(w.file("ACM-12"))).digest("hex")]);
    assert.deepEqual([c.try.steps.map((s) => s.is), c.tree, c.columns[3]], [["done", "open", "open", "open"], { name: "app.wt-acm-12", branch: "task/acm-12", there: true }, { col: "review", name: "Review" }]);
    assert.equal(NOTE.slice(c.cuts.try[0], c.cuts.try[0] + 9), "## To try");
    const gone = await w.ask("card", { card: "ACM-8" });
    fits(gone, CARD, "a card whose spec was deleted");
    assert.deepEqual([gone.spec, gone.tree.there, gone.folder], [{ item: "acme/coupons", title: "Coupons", status: "deleted", hand: 0, here: false }, false, "~/code/api"]);
    const spec = await w.ask("card", { card: "ACM-9" });
    fits(spec, CARD, "a spec's card");
    assert.deepEqual([spec.runs, spec.kind, spec.slices.map((s) => [s.slice, s.agent?.state ?? null]), spec.spec], ["implementer", "spec", [["S1", null], ["S2", "gone"]], { item: "acme/gifts", title: "Gifts", status: null, hand: 0, here: false }]);
    const long = await w.ask("card", { card: "ACM-20" });
    fits(long, CARD, "a long card");
    assert.deepEqual([long.whole, long.size, long.priority, long.text.replace(/é/g, "")], [false, 400001, "someday", ""]);
    assert.ok(Buffer.byteLength(long.text) <= TEXT && Buffer.byteLength(long.text) > TEXT - 4);
    assert.deepEqual(await w.ask("card", { card: "ACM-7" }), { state: "gone" });

    put(`${w.h}/.herdr/settings.jsonc`, { features: { board: false } });
    for (const [call, a] of [["board", {}], ["boards", {}], ["card", { card: "ACM-12" }]]) assert.deepEqual(await w.ask(call, a), { off: "board" }, call);
    for (const name of ["board", "boards", "card"]) assert.ok(w.m.reads.gate.names().includes(name));
  });

  test("a step that didn't work: its line, its day, and how many of its pictures are still there", async () => {
    const pic = (n) => `~/.herdr/phone/pictures/p0123456789/0123456789abcde${n}.jpg`, note = `- [ ] Pull the list down\n  - Didn't work (2026-12-27): it stays empty\n  - Picture: ${pic(1)}\n  - Picture: ${pic(2)}\n  - Picture: ~/work/acme/other.jpg\n`;
    const w = await world({ engine: false, shape: (W) => { W.put("ACM-1", card({ status: "review" }, NOTE.replace("- [ ] Pull the list down\n", note))); for (const f of [pic(1), "~/work/acme/other.jpg"]) put(f.replace("~", W.h), "x"); } });
    const c = await w.ask("card", { card: "ACM-1" });
    fits(c, CARD, "card");
    assert.deepEqual([c.try.all, c.try.open, c.try.failed, c.try.steps[1], c.cards], [4, 3, 1, { n: 1, text: "Pull the list down", is: "failed", said: "it stays empty", day: "2026-12-27", pics: 1, sent: null, before: null, more: null }, null]);
    w.put("ACM-2", card({ status: "review" }, `## To try\n\nFirst.\n- [ ] a\n  more\n${"log <\u0001>\n".repeat(200000)}`)); // too long for one answer
    const long = await until(async () => { const r = await w.ask("card", { card: "ACM-2" }); return r.state !== "gone" && r; });
    fits(long, CARD, "a long section");
    assert.deepEqual([long.whole, long.try.steps[0].before, long.try.steps[0].more, long.try.after.length < TEXT], [false, "First.", "more", true]);
    w.put("group-small", card({ id: "group-small", kind: "group", status: "doing" }));
    w.put("ACM-3", card({ parent: "group-small", status: "review", title: "Typo" }));
    const group = await until(async () => { const r = await w.ask("card", { card: "group-small" }); return r.cards?.length && r; });
    fits(group, CARD, "a group card");
    assert.deepEqual([group.cards.map((r) => r.card), (await w.ask("card", { card: "ACM-3" })).title], [["ACM-3"], "Typo"]);
    w.put("ACM-3", card({ parent: "group-small", status: "done", title: "Typo" }));
    await until(async () => (await w.ask("card", { card: "group-small" })).n !== group.n);
    assert.ok(c.text.slice(c.cuts.try[0], c.cuts.try[0] + c.cuts.try[1]).endsWith("- [ ] Go **back** to the list\n\n"));
    assert.deepEqual((await w.ask("board", { col: "review" })).cards[0].try, { all: 4, open: 3, failed: 1 });
    w.m.reads.board.backOf = (ws, name) => (ws === "acme" && name === "ACM-1" ? { back: { is: "in" }, sent: (x) => (x.failed.said === "it stays empty" ? 5 : null) } : null);
    const sent = await w.ask("card", { card: "ACM-1" });
    assert.deepEqual([sent.back, sent.try.steps.map((x) => x.sent), sent.try.sum, sent.n === c.n], [{ is: "in" }, [null, 5, null, null], c.try.sum, false]);
  });

  test("the paging: a card comes between two pages, and the second page's n says so", async () => {
    const w = await world({ engine: false, shape: (W) => { for (let i = 1; i <= 108; i++) W.put(`ACM-${i}`, card({ status: "done" })); } });
    const a = await w.ask("board", { col: "done" }), same = await w.ask("board", { col: "done", from: 50 });
    assert.deepEqual([a.cards.length, a.all, same.n === a.n, same.cards[0].card], [50, false, true, "ACM-51"]);
    w.put("ACM-0", card({ status: "done" }));
    const b = await until(async () => { const r = await w.ask("board", { col: "done", from: 50 }); return r.count === 109 && r; });
    assert.notEqual(b.n, a.n);
    const again = await w.ask("board", { col: "done", from: 0, most: 100 }), rest = await w.ask("board", { col: "done", from: 100, most: 100 });
    assert.deepEqual([again.n, rest.n, rest.all, new Set([...again.cards, ...rest.cards].map((c) => c.card)).size], [b.n, b.n, true, 109]);
  });

  test("what's no card: links that lead out, folders, pipes, dotted names, and a name that's a path", async () => {
    const w = await world({ engine: false, shape: (W) => {
      W.put("ACM-1", card({ status: "doing" }, "mine\n"));
      W.put("SHO-1", card({ status: "doing", title: "Shop's own" }), "shop");
      put(`${W.h}/elsewhere/secret.md`, card({ status: "doing", title: "Secret" }));
      put(`${W.h}/work/acme/plan.md`, card({ status: "doing", title: "In its own folder" }));
      fs.symlinkSync(`${W.h}/elsewhere/secret.md`, W.file("ACM-2"));
      fs.symlinkSync(W.file("SHO-1", "shop"), W.file("ACM-3"));
      fs.symlinkSync("ACM-1.md", W.file("ACM-4"));
      fs.symlinkSync(`${W.h}/work/acme/plan.md`, W.file("ACM-5"));
      fs.symlinkSync("nowhere.md", W.file("ACM-6"));
      fs.mkdirSync(W.file("ACM-7"));
      W.put(".ACM-8", card({ status: "doing" }));
      execFileSync("mkfifo", [W.file("ACM-9")]);
      W.put("ACM-10", Buffer.concat([Buffer.from(card({ status: "doing", title: "Odd" }, "caf")), Buffer.from([0xe9, 10])]));
      W.put("ACM-11", card({ status: "doing", title: "Big" }, "x".repeat(2 * 1024 * 1024)));
    } });
    const r = await w.ask("board");
    assert.deepEqual(r.cards.map((c) => c.card).sort(), ["ACM-1", "ACM-10", "ACM-11", "ACM-4", "ACM-5"]);
    assert.equal(r.columns.reduce((n, c) => n + c.count, 0), 5);
    for (const name of ["ACM-2", "ACM-3", "ACM-6", "ACM-7", ".ACM-8", "ACM-9", "../../shop/tasks/SHO-1", "../tasks/ACM-1", "ACM-1.md", "", null, 7, ["ACM-1"], undefined]) assert.deepEqual(await w.ask("card", { card: name }), { state: "gone" }, JSON.stringify(name));
    const big = await w.ask("card", { card: "ACM-11" });
    assert.deepEqual([big.size, big.whole, big.text.length], [2 * 1024 * 1024, false, TEXT]);
    assert.equal((await w.ask("card", { card: "ACM-10" })).text, "caf\ufffd\n");
    // The link is turned out of the workspace while its card is known.
    fs.unlinkSync(w.file("ACM-4"));
    fs.symlinkSync(`${w.h}/elsewhere/secret.md`, w.file("ACM-4"));
    assert.deepEqual(await w.ask("card", { card: "ACM-4" }), { state: "gone" });
    assert.ok(!JSON.stringify([await w.ask("board"), await w.ask("boards")]).includes("Secret"));
  });

  test("two workspaces with a card of the same name have each their own", async () => {
    const w = await world({ engine: false, shape: (W) => { for (const ws of ["acme", "shop"]) W.put("X-1", card({ status: "doing", title: `Of ${ws}` }), ws); } });
    for (const ws of ["acme", "shop", "acme"]) { assert.equal((await w.ask("board", { ws })).cards[0].title, `Of ${ws}`); assert.equal((await w.ask("card", { ws, card: "X-1" })).title, `Of ${ws}`); }
  });

  test("one that's switched off is in no answer, also when that happens between question and answer", async () => {
    const w = await world({ engine: false, shape: (W) => { W.put("ACM-1", card({ status: "doing" })); W.put("SHO-1", card({ status: "doing" }), "shop"); W.put("SHO-2", card({ status: "todo" }), "shop"); fs.symlinkSync(W.file("SHO-2", "shop"), W.file("ACM-2")); } });
    assert.deepEqual((await w.ask("boards")).cards.map((c) => c.card), ["ACM-1", "SHO-1"]);
    w.off("shop");
    const all = await w.ask("boards");
    assert.deepEqual([all.cards.map((c) => c.card), all.boards.length, all.count], [["ACM-1"], 1, 1]);
    assert.deepEqual([await w.ask("board", { ws: "shop" }), await w.ask("card", { ws: "shop", card: "SHO-1" })], [{ error: "not_there" }, { error: "not_there" }]);
    assert.deepEqual((await w.ask("board", { ws: "shop" })), await w.ask("board", { ws: "never" }), "it can't be told from one that never was");
    w.off();
    const { board } = w.m.reads, was = board.ready;
    for (const [call, args] of [["board", { ws: "shop" }], ["card", { ws: "shop", card: "SHO-1" }]]) {
      board.ready = async function (...a) { await was.apply(this, a); w.off("shop"); };
      assert.deepEqual(await w.ask(call, args), { error: "not_there" }, call);
      board.ready = was; w.off();
      const stat = board.isThere;
      board.stamped = function (o) { w.off("shop"); return Object.getPrototypeOf(board).stamped.call(this, o); };
      assert.deepEqual(await w.ask(call, args), { error: "not_there" }, `${call}, right before the answer leaves`);
      delete board.stamped; board.isThere = stat; w.off();
    }
    board.stamped = function (o) { w.off("shop"); return Object.getPrototypeOf(board).stamped.call(this, o); };
    assert.ok(!JSON.stringify(await w.ask("boards")).includes("SHO-1"));
  });

  test("the number under Needs you is the one it was", async () => {
    const status = ["review", "Review", "todo", "\"review\"", "review # soon", ""], broken = "---\nstatus: review\ntitle: No end\n\nText\n";
    const w = await world({ engine: false, shape: (W) => { status.forEach((s, i) => W.put(`ACM-${i}`, card({ status: s }, NOTE))); W.put("ACM-50", broken); W.put(".ACM-51", card({ status: "review" })); W.settings("shop", { board: { columns: ["a", "b"], finish: "b" } }); W.put("S-1", card({ status: "b" }), "shop"); W.put("S-2", "", "shop"); } });
    const { needs, gate } = w.m.reads, dir = (ws) => fs.readdirSync(w.tasks(ws)).filter((n) => n.endsWith(".md"));
    const before = (ws) => dir(ws.id).filter((n) => reviewItem(ws.id, n, "", fs.readFileSync(`${w.tasks(ws.id)}/${n}`, "utf8"), finishOf(ws.board))).length;
    await w.ask("needs");
    const now = gate.look();
    for (const ws of now.on) { needs.cards.clear(); assert.equal(needs.cardRows(ws, now).length, before(ws), ws.id); }
    assert.deepEqual((await w.ask("needs")).rest.try, { n: 7, ws: { acme: 6, shop: 1 } });
    w.put("ACM-2", card({ status: "review" }));
    await until(async () => (await w.ask("needs")).rest.try.ws.acme === 7);
  });
});

describe("who works on a card", () => {
  const agents = async (w, ...cards) => Promise.all(cards.map(async (c) => (await w.ask("card", { card: c })).agent));

  test("works, asks, finished, another tab, another terminal, its shell, one that's gone, and one in a workspace that's off", async () => {
    const w = await world(), GONE = { state: "gone", name: null, session: null, made: null }, UNKNOWN = { ...GONE, state: "unknown" };
    const a = w.agent("acme", 1), b = w.agent("acme", 2, "blocked"), c = w.agent("shop", 1), shell = w.agent("acme", 2);
    for (const [name, terminal, tab] of [["ACM-1", a.address, "acme-tab1"], ["ACM-2", b.address, "acme-tab2"], ["ACM-3", a.address, "acme-tab2"], ["ACM-4", "t99", "acme-tab1"], ["ACM-5", c.address, "shop-tab1"], ["ACM-6", shell.address, "acme-tab2"]]) w.put(name, card({ status: "doing", terminal, tab }));
    w.put("Tab 1", card({ status: "doing", terminal: a.address })); // from before a card kept its tab: by the tab's name
    w.e.ends(shell, 0);
    await until(async () => (await w.ask("card", { card: "ACM-2" })).agent?.state === "asks" && (await w.ask("card", { card: "ACM-6" })).agent.state === "gone");
    const [one, two, three, four, five, six, seven] = await agents(w, "ACM-1", "ACM-2", "ACM-3", "ACM-4", "ACM-5", "ACM-6", "Tab 1");
    const list = (await w.ask("sessions")).list, rec = list.find((s) => s.id === a.address);
    assert.deepEqual(one, { state: "works", name: rec.name, session: a.address, made: a.created_ms });
    assert.deepEqual([two.state, two.session], ["asks", b.address]);
    assert.deepEqual([three, four, six], [GONE, GONE, GONE]);
    assert.deepEqual([five.state, five.session], ["works", c.address]);
    assert.deepEqual(seven, one);
    w.off("shop");
    assert.deepEqual(await agents(w, "ACM-5"), [UNKNOWN]);
    w.e.says(a, "done"); w.e.tell("turn", a.address, { turn: 1 });
    a.labels = { ...a.labels, "herdr.seen": "0" }; w.e.tell("labels", a.address, { labels: a.labels });
    await until(async () => (await w.ask("card", { card: "ACM-1" })).agent.state === "finished");
    // Its engine goes away: nobody can say, and never that it's gone.
    await w.e.close();
    await until(async () => (await w.ask("card", { card: "ACM-1" })).agent.state === "unknown");
    assert.deepEqual(await agents(w, "ACM-1", "ACM-4", "ACM-6"), [UNKNOWN, UNKNOWN, UNKNOWN]);
    w.put("ACM-8", card({ status: "doing" }));
    assert.equal(await until(async () => { const r = await w.ask("card", { card: "ACM-8" }); return r.state === "here" && [r.agent]; }).then((r) => r[0]), null);
  });

  test("one in a workspace that's off is as it was once it has ended, also as a slice's, and after this program began anew", async () => {
    const w = await world(), a = w.agent(), c = w.agent("shop"), d = w.agent("shop"), row = (s, t) => `| ${s} | ${s} | app | doing | | | ${t} | |\n`;
    w.put("ACM-1", card({ status: "doing", terminal: c.address, tab: "shop-tab1" }));
    w.put("ACM-2", card({ status: "doing", spec: "acme/x", terminal: c.address, tab: "shop-tab1" }, TABLE + row("S1", c.address) + row("S2", a.address)));
    w.put("ACM-3", card({ status: "doing", spec: "acme/x" }, TABLE + row("S1", d.address) + row("S2", a.address)));
    w.put("ACM-4", card({ status: "doing", terminal: "t99", tab: "x" }));
    await until(async () => (await w.ask("card", { card: "ACM-1" })).agent?.state === "works");
    w.off("shop");
    const all = async () => Promise.all([1, 2, 3, 4].map(async (n) => { const { agent, slices } = await w.ask("card", { card: `ACM-${n}` }); return [agent, slices]; })), was = await all();
    assert.deepEqual(was.map(([x]) => x.state), ["unknown", "unknown", "unknown", "gone"]);
    assert.deepEqual(was[1][1].map((x) => x.agent.state), ["unknown", "works"]);
    w.e.ends(c, 0); // its shell is back in front
    await until(() => w.m.reads.engine.terminals.get(c.address).program === "zsh");
    assert.deepEqual(await all(), was);
    for (const t of [c, d]) w.e.kills(t);
    await until(() => !w.m.reads.engine.terminals.get(c.address).live);
    assert.deepEqual(await all(), was);
    for (const t of [c, d]) { w.e.terminals.delete(t.address); w.e.tell("removed", t.address); w.m.reads.engine.terminals.delete(t.address); }
    assert.deepEqual(await all(), was);
    // Anew: what's written down of who held a conversation where still says it.
    w.m.reads.board.stood.clear();
    assert.equal((await all())[0][0].state, "gone", "nothing says it");
    put(`${w.h}/.herdr/resume/origins`, [[c, 1, "acme"], [c, 2, "shop"], [d, 2, "shop"]].map(([t, at, ws]) => `${at}\tout\t${t.address}\tclaude\t${ws}-${t.address}\t${ws}\t${t.created_ms}\t-\t-\n`).join(""));
    assert.deepEqual(await all(), was);
    w.off();
    assert.equal((await w.ask("card", { card: "ACM-1" })).agent.state, "gone", "its workspace is on again: said as it is");
  });

  test("another terminal at that address isn't the session the phone is led to", async () => {
    const w = await world(), a = w.agent();
    w.put("ACM-1", card({ status: "doing", terminal: a.address, tab: "acme-tab1" }));
    await until(async () => (await w.ask("card", { card: "ACM-1" })).agent?.state === "works");
    const { reads } = w.m, was = reads.gate.sessionAt, asked = [];
    reads.gate.sessionAt = (id, made) => { asked.push([id, made]); return null; };
    assert.equal((await w.ask("card", { card: "ACM-1" })).agent.state, "unknown");
    reads.gate.sessionAt = was;
    assert.deepEqual(asked[0], [a.address, a.created_ms]);
    const real = reads.sessionsNow; // its list is of a moment ago, when another one had the address
    reads.sessionsNow = async () => { await real.call(reads); reads.engine.terminals.get(a.address).made++; };
    assert.equal((await w.ask("card", { card: "ACM-1" })).agent.state, "unknown");
  });

  test("a spec card: its own, else the first live one of its slices, else gone; a row's terminal made after its day isn't its", async () => {
    const w = await world(), a = w.agent(), row = (s, t, day = "") => `| ${s} | ${s} | app | doing | | | ${t} | ${day} |\n`;
    w.put("ACM-1", card({ status: "doing", spec: "acme/x", terminal: "t99", tab: "t" }, TABLE + row("S1", "t98") + row("S2", a.address)));
    w.put("ACM-2", card({ status: "doing", spec: "acme/x" }, TABLE + row("S1", "t98") + row("S2", a.address, "2020-01-01")));
    w.put("ACM-3", card({ status: "doing", spec: "acme/x" }, TABLE + row("S1", "")));
    await until(async () => (await w.ask("card", { card: "ACM-1" })).agent?.state === "works");
    const one = await w.ask("card", { card: "ACM-1" });
    assert.deepEqual([one.agent.session, one.slices.map((s) => s.agent.state)], [a.address, ["gone", "works"]]);
    assert.deepEqual((await agents(w, "ACM-2", "ACM-3")).map((x) => x?.state ?? null), ["gone", null]);
    await w.e.close();
    const away = await until(async () => { const c = await w.ask("card", { card: "ACM-1" }); return c.agent.state === "unknown" && c; });
    assert.deepEqual(away.slices.map((x) => x.agent.state), ["unknown", "unknown"]);
  });
});

describe("who follows hears of it", () => {
  // How long until another nudge comes, in ms.
  const hears = async (w, l, fn, what = "board") => { await wait(700); const had = w.nudges(l, what), at = Date.now(); await fn(); await until(() => w.nudges(l, what) > had, 3000); return Date.now() - at; };

  test("a card's file, a session's state, a label and the settings within a second; a new `at`, never", async () => {
    const w = await world(), a = w.agent(), read = (more = {}, at = Date.now()) => w.prs({ [w.file("ACM-1")]: { f: facts(41, more), at, err: null } });
    w.put("ACM-1", card({ status: "doing", terminal: a.address, tab: "acme-tab1", branch: "feat/bills" }, "One.\n"));
    read();
    const l = w.m.line(), other = w.m.line(), all = w.m.line(), quiet = w.m.line();
    await until(async () => (await w.ask("card", { card: "ACM-1" })).agent?.state === "works");
    await w.ask("board", { follow: true }, l); await w.ask("card", { ws: "shop", card: "x", follow: true }, other); await w.ask("boards", { follow: true }, all); await w.ask("board", {}, quiet);
    const took = {
      text: await hears(w, l, () => w.put("ACM-1", card({ status: "doing", terminal: a.address, tab: "acme-tab1", branch: "feat/bills" }, "Two.\n"))),
      state: await hears(w, l, () => w.e.says(a, "blocked")), label: await hears(w, l, () => read({ mergeable: false })), motion: await hears(w, all, () => w.put("ACM-2", card({ status: "review" })), "boards"),
      settings: await hears(w, l, () => w.settings("acme", { board: { columns: ["todo", "doing", "review"] } })), gone: await hears(w, l, () => w.e.ends(a, 0)),
    };
    for (const [what, ms] of Object.entries(took)) assert.ok(ms <= 1200, `${what}: ${ms} ms`);
    assert.equal((await w.ask("board")).cards[0].agent.state, "gone");
    await wait(700);
    const had = [w.nudges(l), w.nudges(all, "boards")];
    read({ mergeable: false }, Date.now() + 60000);
    await wait(1200);
    assert.deepEqual([w.nudges(l), w.nudges(all, "boards")], had);
    assert.deepEqual([w.nudges(other), w.nudges(quiet), w.nudges(quiet, "boards")], [0, 0, 0]);
    await w.ask("board", { follow: false }, l);
    w.put("ACM-3", card({ status: "todo" }));
    await wait(1200);
    assert.equal(w.nudges(l), had[0]);
  });

  test("a change right after the answer isn't lost", async () => {
    const w = await world({ engine: false, shape: (W) => W.put("ACM-1", card({ status: "doing" })) });
    await w.ask("board"); // all is known, so no look of the worker comes between the question and its answer
    await w.ask("board", { follow: true });
    w.put("ACM-1", card({ status: "todo" }));
    await until(() => w.nudges(w.line) === 1, 3000);
  });

  test("switched off while it's followed: no word of it any more, and nothing kept", async () => {
    const w = await world({ engine: false, shape: (W) => { W.put("ACM-1", card({ status: "doing" })); W.put("SHO-1", card({ status: "doing" }), "shop"); } }), l = w.m.line();
    await w.ask("card", { ws: "shop", card: "SHO-1", follow: true }, l);
    await w.ask("boards", { follow: true });
    assert.ok(w.m.reads.cards.by.has("shop"));
    w.off("shop");
    await until(() => w.nudges(w.line, "boards") === 1);
    w.put("SHO-1", card({ status: "review" }), "shop");
    await wait(1200);
    assert.deepEqual([w.nudges(l), w.m.reads.cards.by.has("shop"), w.m.reads.board.said.has("shop")], [0, false, false]);
  });

  test("with nobody who follows nothing is worked out, and with nobody there nothing is kept", async () => {
    const w = await world({ engine: false, shape: (W) => W.put("ACM-1", card({ status: "doing" })) }), { reads } = w.m;
    await w.ask("board");
    let n = 0;
    const was = reads.board.context;
    reads.board.context = function () { n++; return was.call(this); };
    for (let i = 0; i < 5; i++) reads.look();
    assert.equal(n, 0);
    w.line.end();
    await until(() => !reads.on);
    assert.deepEqual([reads.cards.by.size, reads.board.said.size], [0, 0]);
  });
});

test("a card's own rules are the board's: nothing here says them again", () => {
  assert.equal(boardOf({ id: "acme" }).columns.length, 5);
  for (const f of ["boardrows.js", "board.js", "cards.js"]) {
    const t = fs.readFileSync(new URL(`../mods/ws-switcher/phone/${f}`, import.meta.url), "utf8");
    assert.ok(!/state\.json|to try\\s|"backlog"|Checks failing/i.test(t.replace(/^\/\/.*$/gm, "")), f);
  }
});
