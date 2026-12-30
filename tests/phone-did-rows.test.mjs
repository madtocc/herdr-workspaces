// Settings > Phone, "What phones did": every call of a phone that writes on a board, in the notes or about a spec, made for real
// through the Mac's parts in made-up homes, and the line that comes of it. Nothing that was written or picked may stand in one,
// nor in the two files the lines are made of. PHONE_ROWS=1 prints the lines.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ANN, MAC, StandIn, home, mac, number, sha, until } from "./phone-start-world.mjs";
import { maker } from "./phone-makes-child.mjs";
import { notesOf, trashIn } from "./phone-notes-child.mjs";
import { world as started } from "./phone-card-start-world.mjs";
import { built } from "./phone-card-build-world.mjs";
import { world as backed, CARD } from "./phone-back-world.mjs";
import { CLI, ITEM, TITLE, put, world as handed } from "./phone-hand-world.mjs";
import { Steps, triesOf } from "../mods/ws-switcher/phone/steps.js";
import { CardPut } from "../mods/ws-switcher/phone/cardput.js";
import { trySum } from "../mods/ws-switcher/phone/boardrows.js";
import { SliceBack } from "../mods/ws-switcher/phone/sliceback.js";
import { Decides } from "../mods/ws-switcher/phone/decide.js";
import { Hands } from "../mods/ws-switcher/phone/hands.js";
import { Did } from "../mods/ws-switcher/phone/did.js";
import { Looked } from "../mods/ws-switcher/phone/looked.js";
import { noteSum } from "../mods/ws-switcher/phone/noteread.js";
import { didView, kept, lookedView, thingWords } from "../mods/ws-settings/phonelists.js";
import { NEW, messageOf } from "../mods/ws-switcher/startsigned.js";

const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };
// The lines of a home, as Settings makes them of its two files, oldest first.
function lines(h, did) {
  did?.write();
  const list = did ? did.list : [], things = kept(read(`${h}/.herdr/phone/looked.json`) || null).things;
  const view = didView(list, { things, now: Date.now(), most: 100 });
  const all = view.days.flatMap((d) => d.rows).map((r) => `${r.place} | ${r.phone} | ${r.what}`);
  return all.reverse();
}
const said = (h, did) => lines(h, did).map((l) => l.split(" | ").slice(2).join(" | "));
const shown = (name, h, did) => { if (process.env.PHONE_ROWS) console.log(`ROWS ${name}\n${lines(h, did).join("\n")}`); };
// Nothing of these words in the files the lines are made of, nor a path of this home.
const clean = (h, ...words) => {
  const files = ["did.json", "looked.json"].map((n) => read(`${h}/.herdr/phone/${n}`)).join("\n");
  for (const w of [...words, h]) assert.ok(!files.includes(w), `${w} stands in a list`);
};

test("cards and notes: made, changed, moved, deleted, a note made a card", async () => {
  const h = home();
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }));
  console.log("HOME of this test:", h);
  trashIn(h);
  const m = maker(h);
  ends.push(() => m.stop());
  const tasks = `${h}/.herdr/workspaces/acme/tasks`, notes = notesOf(h), ok = async (call, args) => { const r = await m.asks1(call, args); assert.equal(r.is, "in", `${call} ${JSON.stringify(r)}`); return r; };
  const card = async () => m.asks1("card", { card: "ACM-1" }), sixOf = (c) => Object.fromEntries(["title", "col", "priority", "folder", "runs", "text"].map((k) => [k, c[k]]));
  await ok("card_new", { act: number(), title: "Receipt shows the wrong day", col: "todo", folder: null, priority: "high", runs: null, text: "CARDTEXT the receipt says tomorrow" });
  await ok("card_set", { card: "ACM-1", from: sixOf(await card()), set: { text: "CARDTEXT2 new words", priority: "low" } });
  await ok("card_set", { card: "ACM-1", from: sixOf(await card()), set: { col: "review" } });
  const was = await card();
  await ok("card_drop", { card: "ACM-1", was: was.sum, told: true });
  const n = await ok("note_new", { act: number(), text: "Bread and milk\nNOTEBODY two litres\n" });
  await ok("note_set", { note: n.note, was: n.sum, text: "Bread and milk\nNOTEBODY three\n" });
  await ok("note_drop", { note: n.note, was: noteSum("Bread and milk\nNOTEBODY three\n") });
  fs.mkdirSync(notes, { recursive: true });
  fs.writeFileSync(`${notes}/2026-12-20-1000-tickets.md`, "Buy the tickets\nNOTEBODY before friday\n");
  await ok("note_card", { act: number(), note: "2026-12-20-1000-tickets", was: noteSum("Buy the tickets\nNOTEBODY before friday\n") });
  shown("cards and notes", h, m.did);
  assert.deepEqual(said(h, m.did), [
    "Added the card “ACM-1 Receipt shows the wrong day”", "Changed the card “ACM-1 Receipt shows the wrong day”", "Moved the card “ACM-1 Receipt shows the wrong day”",
    "Deleted the card “ACM-1 Receipt shows the wrong day”", "Wrote the note “Bread and milk”", "Deleted the note “Bread and milk”",
    "Made the card “ACM-1 Buy the tickets” of a note",
  ]);
  assert.ok(fs.readdirSync(tasks).includes("ACM-1.md"));
  clean(h, "CARDTEXT", "NOTEBODY", "\"low\"", "\"high\"");
});

test("a line of a board, a note, a step or a put-back is on the disk at once, and one that goes on is written over", () => {
  const h = home(), file = `${h}/.herdr/phone/did.json`, phone = { id: ANN.id, name: ANN.name }, w = { phone: ANN.id, name: ANN.name, ws: "acme", card: "ACM-1" };
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }));
  const did = new Did({ file, homes: { root: `${h}/.herdr/workspaces`, all: () => [{ id: "acme", name: "Acme" }] }, later: 3600000 }), n = [];
  ends.push(() => did.stop());
  for (const go of [
    () => did.board({ phone, ws: "acme", what: "card_new", card: "ACM-1", on: "ACM-1 Bills" }), () => did.board({ phone, ws: "acme", what: "card_set", card: "ACM-1", on: "ACM-1 Bills" }),
    () => did.board({ phone, ws: "acme", what: "card_set", card: "ACM-1", on: "ACM-1 Bill" }), () => did.board({ phone, ws: "acme", what: "card_drop", card: "ACM-1", on: "ACM-1 Bill" }),
    () => did.board({ phone, ws: "acme", what: "note_new", note: "a", on: "Milk" }), () => did.board({ phone, ws: "acme", what: "note_set", note: "b", names: ["a"], on: "Milk and bread" }),
    () => did.board({ phone, ws: "acme", what: "put-back", card: "ACM-9", slices: ["S1"], on: "ACM-9 Gifts" }), () => did.card({ ...w, what: "step", how: "tick" }), () => did.card({ ...w, what: "step", how: "tick" }), () => did.card({ ...w, what: "back" }),
  ]) { go(); const list = JSON.parse(read(file) || '{"list":[]}').list; assert.deepEqual(list, JSON.parse(JSON.stringify(did.list)), go.toString()); n.push(list.length); }
  assert.deepEqual(n, [1, 2, 2, 3, 4, 4, 5, 6, 6, 7]);
});

test("a note changed later, a card deleted since and a workspace gone since keep their lines", async () => {
  const h = home();
  console.log("HOME of this test:", h);
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }));
  let now = new Date(2026, 11, 27, 12, 0).getTime();
  const did = new Did({ file: `${h}/.herdr/phone/did.json`, homes: { all: () => [] }, now: () => now });
  did.board({ phone: ANN, ws: "gone-ws", what: "note_set", note: "a", on: "Questions" });
  now += 1000;
  did.board({ phone: ANN, ws: "gone-ws", what: "card_drop", card: "GONE-9", on: "GONE-9 Old flow" });
  assert.deepEqual(lines(h, did), ["gone-ws | Ann's phone | Changed the note “Questions”", "gone-ws | Ann's phone | Deleted the card “GONE-9 Old flow”"]);
  did.stop();
});

test("To try: ticked, unticked, marked, taken back, and sent back to its agent", async () => {
  const w = await backed();
  ends.push(() => w.stop());
  const did = new Did({ file: `${w.h}/.herdr/phone/did.json`, homes: w.m.reads.homes, cardOf: (_ws, name) => (name === CARD ? { id: CARD, title: "Bills" } : null) });
  new Steps({ reads: w.m.reads, put: new CardPut({ reads: w.m.reads, refuses: () => null }), pictures: { get: () => null, sent() {} }, did: (x) => did.card(x) });
  w.backs.did = (x) => did.card(x);
  const steps = "- [ ] Pull the list down\n- [ ] Turn the phone\n";
  w.card({ steps });
  const step = async (args) => { const r = await w.ask("card_step", { card: CARD, was: trySum(triesOf(CARD, w.text())), ...args }); assert.ok(!r.is || r.is === "in", JSON.stringify(r)); return r; };
  await step({ n: 0, do: "tick" });
  await step({ n: 0, do: "untick" });
  await step({ n: 1, do: "failed", said: "STEPSAID it stays empty" });
  await step({ n: 1, do: "back" });
  await step({ n: 0, do: "failed", said: "STEPSAID again" });
  await w.agent();
  const r = await w.send();
  assert.equal(r.is, "in", JSON.stringify(r));
  await until(() => did.list.some((x) => x.what === "back"));
  shown("steps", w.h, did);
  const name = "“ACM-12 Bills”";
  // Two marked within five minutes are one line, at the place of the first.
  assert.deepEqual(said(w.h, did), [`Ticked a step of ${name}`, `Unticked a step of ${name}`, `Marked 2 steps of ${name} as not working`, `Took back that a step of ${name} didn't work`, `Sent what didn't work in ${name} to its agent`]);
  clean(w.h, "STEPSAID", "Pull the list", "Turn the phone");
  did.stop();
});

test("a start on a card: a new worktree, carried on, in its folder", async () => {
  for (const way of ["new", "own", "folder"]) {
    const w = await started({}, way === "own" ? (v) => v.card({ status: "review" }) : undefined);
    ends.push(() => w.stop());
    await w.begin();
    const looked = new Looked({ file: `${w.h}/.herdr/phone/looked.json`, homes: w.m.reads.homes });
    w.m.reads.gate.looked = looked;
    if (way === "own") {
      const { execFileSync } = await import("node:child_process");
      execFileSync("git", ["-C", w.app, "worktree", "add", "-q", "-b", "task/x", w.tree]);
      w.card({ worktree: w.tree.replace(w.h, "~"), branch: "task/x" });
    }
    const a = await w.asks({ way }), o = await w.send(a);
    assert.ok(["running", "in"].includes(o.is), JSON.stringify(o));
    await w.end(a.n);
    await until(() => looked.things.length === 1 && !looked.things[0].unsure);
    shown(`start ${way}`, w.h);
    const card = "“ACM-14 Sign in”";
    assert.deepEqual(said(w.h), [{ new: `Started on ${card}: reviewer, in a new worktree`, own: `Started on ${card}: reviewer, to carry on in its worktree`, folder: `Started on ${card}: reviewer` }[way]]);
    clean(w.h, "Face ID.", "task/x", "task/acm-14");
  }
});

test("a spec's slices built from a phone", async () => {
  const w = await built({ slices: [["S1"], ["S2", "app", "S1"], ["S3", "web"]] });
  ends.push(() => w.stop());
  await w.begin();
  const looked = new Looked({ file: `${w.h}/.herdr/phone/looked.json`, homes: w.m.reads.homes });
  w.m.reads.gate.looked = looked;
  const page = await w.build(), a = w.asks9(page), o = await w.send(a);
  assert.ok(["running", "in"].includes(o.is), JSON.stringify(o));
  await w.end(a.n);
  await until(() => looked.things.length === 1 && !looked.things[0].unsure);
  shown("build", w.h);
  assert.deepEqual(said(w.h), ["Started slices S1, S2, S3 of “ACM-9 Gifts”: reviewer"]);
  clean(w.h, "Part S1", "Gifts for others", "spec start");
});

test("slices put back from a phone", async () => {
  const w = await built({ slices: [["S1"], ["S2", "app", "S1"]] });
  ends.push(() => w.stop());
  w.rows({ S1: { status: "doing", terminal: "t99" }, S2: { status: "doing", terminal: "t98" } });
  await w.begin();
  const did = new Did({ file: `${w.h}/.herdr/phone/did.json`, homes: w.m.reads.homes });
  new SliceBack({ reads: w.m.reads, cards: w.m.cards, refuses: () => null, did: (x) => did.board(x) });
  const r = await w.m.ask(w.l, "slice_back", { card: "ACM-9", slices: ["S1", "S2"] });
  assert.equal(r.is, "in", JSON.stringify(r));
  shown("put back", w.h, did);
  assert.deepEqual(said(w.h, did), ["Put back slices S1, S2 of “ACM-9 Gifts”"]);
  did.stop();
});

test("a criterion checked by hand: it holds, and it doesn't", async () => {
  const w = handed({});
  console.log("HOME of this test:", w.h);
  put(`${w.h}/off.json`, []);
  put(`${w.h}/.config/herdr-app/shared.json`, { "workspaces.assigned": { s1: "acme" } });
  const e = new StandIn(`${w.h}/e.sock`);
  e.spaces = [{ id: "s1", tabs: [{ id: "tb1", name: "ACM-9" }] }];
  await e.open();
  const m = mac(w.h), { reads } = m;
  reads.papers.bin = CLI;
  const did = new Did({ file: `${w.phone}/did.json`, homes: reads.homes });
  new Hands({ reads });
  new Decides({ reads, home: w.h, bin: CLI, node: process.execPath, pathFile: `${w.phone}/path`, refuses: () => null, did: (x) => did.counted(x), log: () => {} });
  const l = m.line();
  ends.push(async () => { await m.stop(); await e.close().catch(() => {}); w.end(); });
  await until(() => reads.engine.state === "running");
  await until(() => reads.papers.isRead("acme"));
  const decide = async (more) => { const { text, sig } = w.press(more), r = await m.ask(l, "decide", { item: ITEM, text, sig }, ANN); assert.equal(r.is, "in", JSON.stringify(r)); };
  await decide({ n: 3 });
  w.reviews(...[1, 3].map((n) => ({ spec: ITEM, criterion: n, verdict: "met", said: "It holds.", except: ["a real phone"], by: "reviewer", at: "2026-12-21T10:00:00Z" })));
  await decide({ do: "fails", n: 1, said: "HANDWHY no name on it" });
  shown("hand checks", w.h, did);
  assert.deepEqual(said(w.h, did), [`Criterion 3 holds, in “${TITLE}”`, `Criterion 1 doesn't hold, in “${TITLE}”`]);
  clean(w.h, "HANDWHY", "a real phone", "a birthday");
  did.stop();
});

test("a title of 300 characters, right to left, and kinds this version doesn't know", () => {
  const h = home();
  console.log("HOME of this test:", h);
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }));
  const did = new Did({ file: `${h}/.herdr/phone/did.json`, homes: { all: () => [] } }), long = "x".repeat(300), rtl = "ACM-3 שלום עולם מהטלפון";
  did.board({ phone: ANN, ws: "acme", what: "card_new", card: "ACM-2", on: `ACM-2 ${long}` });
  did.board({ phone: ANN, ws: "acme", what: "card_set", card: "ACM-3", on: rtl });
  const [first, second] = said(h, did);
  assert.ok(first.startsWith("Added the card “ACM-2 xxx") && first.endsWith("…”") && [...first].length < 62, first);
  assert.equal(second, `Changed the card “${rtl}”`);
  const now = Date.now(), one = (what) => ({ at: now, what, phone: ANN.id, name: ANN.name, ws: "acme", place: "Acme", on: long, item: long, slices: [long, 7], criterion: "x" });
  // A kind nobody knows makes no line; a known one with its parts broken still makes one.
  const view = didView([one("zap"), one("constructor"), one("holds")], { things: kept(JSON.stringify({ v: 1, things: [one("zap"), one("toString"), one("build"), { ...one("build"), slices: "no list", on: "claude", item: null }], stretches: [] })).things, now, most: 100 });
  const rows = view.days.flatMap((d) => d.rows);
  assert.equal(rows.length, 3, JSON.stringify(rows).slice(0, 300));
  assert.ok(rows.some((r) => r.what.startsWith("A criterion holds, in “xxx")));
  assert.ok(rows.some((r) => r.what === "Started slices of a card: claude"));
  // One nobody can be sure of says so.
  const unsure = kept(JSON.stringify({ v: 1, things: [{ ...one("build"), on: "claude", item: "ACM-9 Gifts", slices: ["S1"], unsure: true }], stretches: [] })).things;
  assert.equal(didView([], { things: unsure, now }).days[0].rows[0].what, "May have started slice S1 of “ACM-9 Gifts”: claude");
  did.stop();
});

test("a card and what was done stand in the first 55 signs, and the whole line on hover", () => {
  const now = Date.now(), title = "ACM-12 Bills that were paid twice are shown once and the second is given back", one = (what, more) => ({ at: now, what, phone: ANN.id, name: ANN.name, ws: "acme", place: "Acme", on: title, ...more });
  const rows = (list, things = []) => didView(list, { things: kept(JSON.stringify({ v: 1, things, stretches: [] })).things, now, most: 100 }).days.flatMap((d) => d.rows).map((r) => [r.what, r.whole]);
  const cut = "“ACM-12 Bills that were paid twice are s…”", six = ["S1", "S2", "S3", "S4", "S5", "S6"];
  assert.deepEqual(rows([one("fails", { of: "spec", criterion: 13 }), one("step", { how: "failed", count: 2 }), one("put-back", { slices: six }), one("card_new"), one("accept", { of: "spec" })]), [
    [`Criterion 13 doesn't hold, in ${cut}`, `Criterion 13 doesn't hold, in “${title}”`], [`Marked 2 steps of ${cut} as not working`, `Marked 2 steps of “${title}” as not working`],
    [`Put back 6 slices of ${cut}: S1, S2, S3, S4, S5, S6`, `Put back 6 slices of “${title}”: S1, S2, S3, S4, S5, S6`], [`Added the card ${cut}`, `Added the card “${title}”`], [`Accepted the spec “${title}”`, `Accepted the spec “${title}”`],
  ]);
  const started = (what, more) => rows([], [one(what, { on: "implementer", item: title, ...more })])[0];
  assert.deepEqual([started("card", { how: "own" }), started("build", { slices: six }), started("build", { slices: ["S1", "S3"], unsure: true })[0]], [
    [`Started on ${cut}: implementer, to carry on in its worktree`, `Started on “${title}”: implementer, to carry on in its worktree`],
    [`Started 6 slices of ${cut}: implementer, S1, S2, S3, S4, S5, S6`, `Started 6 slices of “${title}”: implementer, S1, S2, S3, S4, S5, S6`],
    `May have started slices S1, S3 of ${cut}: implementer`,
  ]);
});

test("5,000 things and 5,000 visits: what a render does stays far under 50 ms", () => {
  const now = Date.now(), list = Array.from({ length: 100 }, (_, i) => ({ at: now - i * 60000, what: "card_set", phone: ANN.id, name: ANN.name, ws: "acme", place: "Acme", on: `ACM-${i} Some title` }));
  const things = Array.from({ length: 5000 }, (_, i) => ({ at: now - i * 30000, what: i % 2 ? "card" : "build", phone: ANN.id, name: ANN.name, ws: "acme", place: "Acme", on: "reviewer", item: `ACM-${i} Some title`, how: "new", slices: ["S1", "S3"] }));
  const stretches = Array.from({ length: 5000 }, (_, i) => ({ phone: ANN.id, name: ANN.name, ws: "acme", place: "Acme", what: "files", from: now - i * 3600000, to: now - i * 3600000 + 60000 }));
  const { things: things2, visits } = kept(JSON.stringify({ v: 1, things, stretches }));
  assert.deepEqual([things2.length, visits.length], [5000, 5000]);
  let worst = 0;
  for (const from of [0, 100, 2500, 4999]) for (let i = 0; i < 5; i++) for (const render of [() => didView(list, { things: things2, now, most: 100, from }), () => lookedView(visits, { now, most: 100, from })]) {
    const t = performance.now();
    render();
    worst = Math.max(worst, performance.now() - t);
  }
  assert.ok(worst < 25, `${worst.toFixed(1)} ms`); // Herdr's own JavaScript is slower than this one
});

// The seven other starts, each a stand-in for its kind: a sentence for each, with the agent and the folder the kind named. Nothing
// that was typed or named by the person is in it, nor a folder's path or a worktree's branch, which come from the idea.
const SEVEN = {
  spec: ["Started Claude Code to shape a spec, in shop", "Claude Code"], hand: ["Handed work to Codex, in shop", "Codex"], second: ["Asked Reviewer for a second opinion, in shop", "Reviewer"],
  fork: ["Forked a Claude Code conversation, in shop", "Claude Code"], terminal: ["Opened a terminal, in shop", "Terminal"], space: ["Made a space with Codex, in shop", "Codex"], scratch: ["Started Pi in Scratch", "Pi"],
};
test("the seven other starts: one sentence each, and nothing typed, named, or from the idea", async () => {
  const h = home(), e = await new StandIn(`${h}/e.sock`).open(), m = mac(h), l = m.line();
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close(), () => m.stop());
  console.log("HOME of this test:", h);
  const looked = new Looked({ file: `${h}/.herdr/phone/looked.json`, homes: m.reads.homes });
  m.reads.gate.looked = looked;
  const tree = `${h}/work/shop/spec-secretidea`;
  fs.mkdirSync(tree, { recursive: true });
  const given = { space: "SECRETNAME", scratch: "SECRETNAME" }, asks = { terminal: "-" };
  for (const what of NEW) {
    const [, name] = SEVEN[what], shell = name === "Terminal", task = shell || what === "fork" ? "" : "SECRETIDEA of gift cards";
    m.start.more.set(what, {
      find: async (_def, p) => ({ row: { sum: p.sum, asks: p.asks, sign: false, name, app: shell ? null : "codex", model: null, effort: null, pics: false }, place: { key: p.place, at: tree, name: "shop", own: true, branch: "spec/secretidea" }, launch: (t) => (shell ? { argv: null } : { argv: ["codex"], task: t }) }),
    });
    const n = number(), text = messageOf({ do: what, ws: "acme", who: shell ? "shell" : what === "fork" ? "claude:1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed" : "agent codex", sum: shell ? sha("shell") : sha("row"), place: "k3v0q8m2xw1a", asks: asks[what] ?? "yes", model: "-", effort: "-", task: task ? sha(task) : "-", pics: "-", from: what === "fork" ? "- 0 claude:1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed" : what === "second" || what === "hand" ? "t9 1766480000000 -" : "-", seen: what === "terminal" ? "-" : sha("seen"), in: what === "terminal" ? "sp1" : "-", name: given[what] ? sha(given[what]) : "-", mac: MAC, phone: ANN.id, at: Date.now(), n });
    const r = await m.ask(l, "start", { text: text.toString("base64"), ...(task && { task }), ...(given[what] && { name: given[what] }) });
    assert.equal(r.is, "in", `${what}: ${JSON.stringify(r)}`);
  }
  await until(() => !m.start.runs.size, 20000); // until then a start is only an unsure line
  const rows = said(h);
  assert.deepEqual(rows, NEW.map((w) => SEVEN[w][0]));
  shown("seven starts", h);
  clean(h, "SECRETIDEA", "SECRETNAME", "secretidea", "spec/", tree);
});

test("a row of the seven: unsure says so, without an agent's name none, and a word this version doesn't know gives none and breaks none", () => {
  const e = { what: "hand", on: "Codex", how: "shop" };
  assert.equal(thingWords({ ...e, unsure: true }, "Face ID"), "May have handed work to Codex, in shop");
  assert.equal(thingWords({ what: "terminal", on: "Terminal", how: "shop", unsure: true }, "Face ID"), "May have opened a terminal, in shop");
  assert.equal(thingWords({ what: "spec", on: "Claude Code" }, "Face ID"), "Started Claude Code to shape a spec, in the workspace's folder");
  for (const what of NEW) assert.equal(thingWords({ what, how: "shop" }, "Face ID"), null, what);
  for (const what of ["brew", "constructor", "toString", "__proto__"]) assert.equal(thingWords({ what, on: "Codex", how: "shop" }, "Face ID"), null, what);
  const file = JSON.stringify({ v: 1, stretches: [], things: [{ what: "brew", on: "Codex", at: 2 }, { ...e, at: 1 }] });
  assert.deepEqual(kept(file).things.map((t) => t.what), ["hand"]);
});

// Nobody can tell whether one of the seven happened: the page still has a line for it, which says so.
test("one of the seven that's unsure has its row, and it says \"May have\"", async () => {
  const h = home(), e = await new StandIn(`${h}/e.sock`).open(), m = mac(h), l = m.line();
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close(), () => m.stop());
  console.log("HOME of this test:", h);
  const looked = new Looked({ file: `${h}/.herdr/phone/looked.json`, homes: m.reads.homes });
  m.reads.gate.looked = looked;
  m.start.more.set("spec", { find: async (_def, p) => ({ row: { sum: p.sum, asks: p.asks, sign: false, name: "Claude Code", app: "claude", model: null, effort: null, pics: false }, place: { key: p.place, at: `${h}/work/shop`, name: "shop", own: true }, launch: (t) => ({ argv: ["claude"], task: t }) }) });
  e.answers = "lost";
  e.once("run", () => { for (const s of e.socks) s.destroy(); }); // the line breaks before the engine says anything
  const task = "SECRETIDEA of gift cards", n = number();
  const text = messageOf({ do: "spec", ws: "acme", who: "agent claude", sum: sha("row"), place: "k3v0q8m2xw1a", asks: "yes", model: "-", effort: "-", task: sha(task), pics: "-", from: "-", seen: sha("seen"), in: "-", name: "-", mac: MAC, phone: ANN.id, at: Date.now(), n });
  const t = setInterval(() => m.start.look(), 50);
  ends.push(() => clearInterval(t));
  const r = await m.ask(l, "start", { text: text.toString("base64"), task });
  await until(() => !m.start.runs.size, 20000);
  assert.deepEqual([r.is === "in", said(h)], [false, ["May have started Claude Code to shape a spec, in shop"]], JSON.stringify(r));
});
