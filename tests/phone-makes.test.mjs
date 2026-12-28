// A new card from a phone (phone/makes.js, picks.js, put.js make()): once or not at all, whatever ends in between, and never over
// another one. Made-up homes; nothing here reaches the real ones, nor the real Trash.
//
//   PHONE_MAKES=200 node --test tests/phone-makes.test.mjs    four makers with 200 cards each (else 12)
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { home, number, until, wait, ANN, BEN } from "./phone-start-world.mjs";
import { maker, child } from "./phone-makes-child.mjs";
import { make } from "../mods/ws-switcher/phone/put.js";
import { Presses } from "../mods/ws-switcher/phone/presses.js";
import { away } from "../mods/ws-switcher/phone/trash.js";
import { cardFromText } from "../mods/ws-switcher/boardplan.js";
import { withFields } from "../mods/ws-switcher/cardfields.js";
import { writeTextFile } from "../mods/ws-switcher/runner/herdr.js";

const MANY = Number(process.env.PHONE_MAKES) || 12;
const EXAMPLE = { title: "Receipt shows the wrong day", text: "Bought at 23:50, the receipt says the next day.\n", col: "todo", priority: "high", folder: "app", runs: "reviewer" };
const homes = [], open = [];
after(async () => { for (const m of open) await m.stop(); for (const h of homes) { fs.chmodSync(h, 0o700); fs.rmSync(h, { recursive: true, force: true }); } });
function made(config = {}) {
  const h = home();
  homes.push(h);
  console.log("HOME of this test:", h);
  for (const f of ["app", "web"]) fs.mkdirSync(`${h}/work/acme/${f}`);
  fs.mkdirSync(`${h}/code/api`, { recursive: true });
  fs.writeFileSync(`${h}/.herdr/workspaces/acme/workspace.jsonc`, JSON.stringify({ name: "Acme", root: `${h}/work/acme`, ...config }));
  return h;
}
const mac = (h, o) => { const m = maker(h, o); open.push(m); return m; };
const tasks = (h) => `${h}/.herdr/workspaces/acme/tasks`, card = (h, id) => fs.readFileSync(`${tasks(h)}/${id}.md`, "utf8");
const all = (h) => { try { return fs.readdirSync(tasks(h)).sort(); } catch { return []; } }, cards = (h) => all(h).filter((n) => !n.startsWith("."));
const put = (h, id, text = `---\nid: ${id}\ntitle: ${id}\n---\n`) => { fs.mkdirSync(tasks(h), { recursive: true }); fs.writeFileSync(`${tasks(h)}/${id}.md`, text); };
const lines = (h) => { try { return fs.readFileSync(`${h}/.herdr/phone/makes.jsonl`, "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } };
const fresh = (more = {}) => ({ act: number(), ...EXAMPLE, ...more });

test("what a card may be: the dialog's own choices, and nothing else is taken", async () => {
  const h = made({ folders: ["app", "~/code/api", "."], board: { columns: ["Ideas", "in-work", "done"], agent: "codex" } }), m = mac(h);
  const r = await m.asks1("card_picks");
  assert.ok(Number.isSafeInteger(r.n));
  assert.deepEqual([r.first, r.columns, r.folders], ["ideas", [{ col: "ideas", name: "Ideas" }, { col: "in-work", name: "In work" }, { col: "done", name: "Done" }], [{ folder: null, name: "Acme" }, { folder: "app", name: "app" }, { folder: "~/code/api", name: "api" }]]);
  assert.deepEqual(r.runs, [{ runs: null, name: "codex" }, ...["other", "reviewer", "claude", "pi", "opencode"].map((x) => ({ runs: x, name: x }))]);
  const p = await m.writing.makes.picks.of(m.reads.gate.look().on.find((d) => d.id === "acme"));
  assert.deepEqual([p.has("col", null), p.has("col", "done"), p.has("folder", null), p.has("folder", "../.."), p.has("folder", "old", "old"), p.has("priority", "high"), p.has("priority", "urgent"), p.has("runs", "pi"), p.has("runs", "gone")], [false, true, true, false, true, true, false, true, false]);
  fs.writeFileSync(`${h}/.herdr/workspaces/acme/workspace.jsonc`, "{\n  \"name\": \"Acme\",\n  oh\n}\n");
  assert.deepEqual(await m.asks1("card_picks"), { state: "broken", line: 3 });
  assert.deepEqual(await m.asks1("card_new", fresh()), { state: "broken", line: 3 });
  fs.writeFileSync(`${h}/.herdr/settings.jsonc`, JSON.stringify({ features: { board: false } }));
  assert.deepEqual([await m.asks1("card_picks"), await m.asks1("card_new", fresh())], [{ off: "board" }, { off: "board" }]);
  assert.deepEqual([await m.asks1("card_picks", { ws: "kitchen" }), await m.asks1("card_new", fresh({ ws: "kitchen" }))], [{ error: "not_there" }, { error: "not_there" }]);
  assert.deepEqual([cards(h), lines(h), m.rows], [[], [], []]);
});

test("a card as the dialog writes it, once for each number", async () => {
  const h = made(), m = mac(h, { now: () => new Date(2026, 11, 27, 23, 30).getTime() }), a = fresh(), one = await m.asks1("card_new", a);
  assert.deepEqual(one, { is: "in", card: "ACM-1", id: "ACM-1", col: "todo", left: [] });
  assert.equal(card(h, "ACM-1"), "---\nid: ACM-1\ntitle: Receipt shows the wrong day\nstatus: todo\nfolder: app\npriority: high\nagent: reviewer\ncreated: 2026-12-27\n---\n\nBought at 23:50, the receipt says the next day.\n");
  assert.deepEqual([await m.asks1("card_new", a), await m.asks1("made_did", { act: a.act })], [one, { is: "in" }]);
  assert.deepEqual(await m.asks1("card_new", { ...a, title: "Another one" }), { is: "no", why: "number" });
  assert.deepEqual(await m.asks1("card_new", { ...a, ws: "shop" }), { is: "no", why: "number" });
  assert.deepEqual(await m.asks1("card_new", { act: number(), title: " Ask:\n\tabout \"it\" " }), { is: "in", card: "ACM-2", id: "ACM-2", col: "backlog", left: [] });
  assert.match(card(h, "ACM-2"), /^---\nid: ACM-2\ntitle: "Ask: about \\"it\\""\nstatus: backlog\ncreated: 2026-12-27\n---\n/);
  // A title that split() would take for the end of the front matter.
  assert.equal(cardFromText(withFields("---\n---\n", { title: "Wait---", status: "todo" }, "x"), "a.md", "").status, "todo");
  assert.deepEqual((await m.asks1("card_new", fresh({ folder: "~/code/old", runs: "gone", col: "later" }))).left, ["folder", "col", "runs"]);
  assert.match(card(h, "ACM-3"), /^---\nid: ACM-3\ntitle: .*\nstatus: backlog\npriority: high\ncreated: .*\n---\n/);
  assert.deepEqual(all(h), ["ACM-1.md", "ACM-2.md", "ACM-3.md"]); // no hidden ones
  assert.deepEqual(m.rows.map((x) => [x.what, x.card, x.on]).slice(0, 1), [["card_new", "ACM-1", "ACM-1 Receipt shows the wrong day"]]);
  assert.equal(m.rows.length, 3);
  const said = fs.readFileSync(`${h}/.herdr/phone/makes.jsonl`, "utf8");
  assert.ok(!/Receipt|Bought|reviewer/.test(said), "nothing that was typed or picked is in the list");
  assert.equal(fs.statSync(`${h}/.herdr/phone/makes.jsonl`).mode & 0o777, 0o600);
});

test("what isn't a card: no title, too long, and no words at all", async () => {
  const h = made(), m = mac(h);
  assert.deepEqual(await m.asks1("card_new", fresh({ title: " \n" })), { is: "no", why: "title" });
  assert.deepEqual(await m.asks1("card_new", fresh({ title: "é".repeat(301) })), { is: "no", why: "long" });
  assert.deepEqual(await m.asks1("card_new", fresh({ text: "é".repeat(65537) })), { is: "no", why: "long" });
  for (const x of [{ title: 1 }, { text: {} }, { priority: "urgent" }, { folder: ["app"] }]) assert.deepEqual(await m.asks1("card_new", fresh(x)), { error: "failed" });
  assert.deepEqual(await m.asks1("card_new", fresh({ act: "1" })), { is: "no", why: "number" });
  assert.deepEqual(cards(h), []);
  assert.equal((await m.asks1("card_new", fresh({ title: "é".repeat(300), text: `${"é".repeat(65535)}\r\n` }))).is, "in");
  assert.ok(!card(h, "ACM-1").includes("\r"));
});

test("its number: the board's own prefix, above all that are there, over a deleted parent's", async () => {
  const h = made({ board: { prefix: "bil" } }), m = mac(h);
  for (let i = 1; i <= 200; i++) put(h, `BIL-${i}`);
  put(h, "group-x", "---\nid: group-x\nkind: group\n---\n");
  assert.equal((await m.asks1("card_new", fresh())).id, "BIL-201");
  put(h, "BIL-7", "---\nid: BIL-7\nparent: BIL-202 # gone\n---\n");
  assert.equal((await m.asks1("card_new", fresh())).id, "BIL-203");
  // One made a moment ago, before anything was heard of the folder.
  put(h, "BIL-204");
  assert.equal((await m.asks1("card_new", fresh())).id, "BIL-205");
  fs.writeFileSync(`${h}/.herdr/workspaces/acme/workspace.jsonc`, JSON.stringify({ name: "Acme", root: `${h}/work/acme`, board: { prefix: "../../X" } }));
  assert.deepEqual(await m.asks1("card_new", fresh()), { is: "no", why: "write" });
});

test("the folder: a read-only one, a link to somewhere of the workspace, and one to somewhere else", async () => {
  const h = made(), m = mac(h), a = fresh();
  fs.mkdirSync(tasks(h));
  fs.chmodSync(tasks(h), 0o500);
  assert.deepEqual([await m.asks1("card_new", a), await m.asks1("made_did", { act: number() })], [{ is: "no", why: "write" }, { is: "never" }]);
  fs.chmodSync(tasks(h), 0o700);
  assert.equal((await m.asks1("card_new", a)).is, "in", "a no made nothing, so the same call is tried again");
  fs.rmSync(tasks(h), { recursive: true });
  fs.mkdirSync(`${h}/work/acme/cards`);
  fs.symlinkSync(`${h}/work/acme/cards`, tasks(h));
  assert.equal((await m.asks1("card_new", fresh())).is, "in");
  assert.deepEqual(fs.readdirSync(`${h}/work/acme/cards`), ["ACM-1.md"]);
  fs.rmSync(tasks(h));
  fs.mkdirSync(`${h}/elsewhere`);
  fs.symlinkSync(`${h}/elsewhere`, tasks(h));
  assert.deepEqual([await m.asks1("card_new", fresh()), fs.readdirSync(`${h}/elsewhere`)], [{ is: "no", why: "write" }, []]);
  fs.rmSync(tasks(h));
  fs.symlinkSync(`${h}/nowhere`, tasks(h));
  assert.deepEqual([await m.asks1("card_new", fresh()), fs.existsSync(`${h}/nowhere`)], [{ is: "no", why: "write" }, false]);
});

test("a full disk: nothing is made, not half a one, and later the same call makes it", async () => {
  const h = made(), m = mac(h), a = fresh(), full = () => { throw Object.assign(new Error("full"), { code: "ENOSPC", syscall: "write" }); };
  for (const [of, name] of [[fs, "writeFileSync"], [fs, "linkSync"], [m.presses, "write"]]) {
    const real = of[name];
    of[name] = full;
    const r = await m.asks1("card_new", a);
    of[name] = real;
    assert.deepEqual([r, all(h)], [{ is: "no", why: "write" }, []], name);
  }
  assert.equal((await m.asks1("card_new", a)).is, "in");
  // Made, but there's no room for the line that says so: the hidden name stays and says it after the next start.
  const b = fresh(), write = m.presses.write;
  m.presses.write = function (o) { if (o.state === "in") full(); return write.call(this, o); };
  assert.equal((await m.asks1("card_new", b)).id, "ACM-2");
  assert.equal(all(h).length, 3);
  assert.equal((await mac(h).asks1("card_new", b)).id, "ACM-2");
  assert.deepEqual(all(h), ["ACM-1.md", "ACM-2.md"]);
});

test("switched off, or the phone removed, right before the link: nothing is made, and that number never will", async () => {
  const h = made(), m = mac(h), begin = m.presses.begin;
  for (const [then, back] of [[() => fs.writeFileSync(`${h}/off.json`, "[\"acme\"]"), () => fs.writeFileSync(`${h}/off.json`, "[]")], [() => m.refused.set(ANN.id, "removed"), () => m.refused.clear()]]) {
    const a = fresh();
    m.presses.begin = function (...x) { begin.apply(this, x); then(); };
    assert.deepEqual([await m.asks1("card_new", a), all(h)], [{ error: "not_there" }, []]);
    m.presses.begin = begin;
    back();
    assert.deepEqual([await m.asks1("card_new", a), await m.asks1("made_did", { act: a.act }), all(h)], [{ is: "never" }, { is: "never" }, []]);
  }
  assert.deepEqual(m.rows, []);
});

test("made_did: before, during and after, for a workspace that's off, and never another phone's", async () => {
  const h = made(), m = mac(h), a = fresh(), b = fresh(), c = fresh();
  assert.deepEqual([await m.asks1("made_did", { act: a.act }), await m.asks1("card_new", a), cards(h)], [{ is: "never" }, { is: "never" }, []]);
  // At the same moment: whichever was first, both say the same.
  const both = await Promise.all([m.ask(m.line(), "card_new", b), m.ask(m.line(), "made_did", { act: b.act })]);
  assert.equal(both[0].is, both[1].is);
  assert.equal(cards(h).length, both[0].is === "in" ? 1 : 0);
  m.picks = m.makes.picks.of;
  m.makes.picks.of = async (...x) => { await wait(150); return m.picks.apply(m.makes.picks, x); };
  const slow = m.ask(m.line(), "card_new", c);
  await until(() => m.presses.of({ phone: ANN.id, act: c.act })?.going);
  assert.deepEqual([await m.asks1("made_did", { act: c.act }), (await slow).is], [{ is: "in" }, "in"]);
  fs.writeFileSync(`${h}/off.json`, "[\"acme\"]");
  assert.deepEqual(await m.asks1("made_did", { act: c.act }), { is: "in" }); // and nothing that names the card
  assert.deepEqual(await m.asks1("card_new", c), { error: "not_there" });
  assert.deepEqual(await m.asks1("made_did", { act: c.act }, BEN), { is: "never" });
  assert.deepEqual([await m.asks1("made_did", { act: c.act }), await m.asks1("made_did", { act: 7 })], [{ is: "in" }, { is: "never" }]);
});

test("a no is no end, but once it was asked what became of it, it is", async () => {
  const h = made(), m = mac(h), a = fresh();
  fs.mkdirSync(tasks(h));
  fs.chmodSync(tasks(h), 0o500);
  await m.asks1("card_new", a);
  fs.chmodSync(tasks(h), 0o700);
  assert.deepEqual([await m.asks1("made_did", { act: a.act }), await m.asks1("card_new", a), cards(h)], [{ is: "never" }, { is: "never" }, []]);
});

test("ended at each step, then the same call again: one card", async () => {
  await Promise.all(["before", "begun", "linked", "in"].map(async (point) => {
    const h = made(), a = fresh(), r = await child("end", h, point, "card_new", JSON.stringify(a));
    assert.ok(r.killed, `${point}: ${r.err}`);
    const there = ["linked", "in"].includes(point), hidden = all(h).filter((n) => n.startsWith("."));
    assert.deepEqual([cards(h).length, hidden.length], [there ? 1 : 0, 1], point);
    if (point === "before") fs.utimesSync(`${tasks(h)}/${hidden[0]}`, 1, 1); // nobody wrote down whose it is, so its age counts
    const m = mac(h), again = await m.asks1("card_new", a), did = await m.asks1("made_did", { act: a.act });
    assert.deepEqual([again.is, did.is, all(h)], point === "begun" ? ["never", "never", []] : ["in", "in", ["ACM-1.md"]], point);
    assert.equal(m.rows.length, point === "in" || point === "begun" ? 0 : 1, `${point}: the line for Settings`);
    if (point === "linked") assert.equal(m.rows[0].on, "ACM-1 Receipt shows the wrong day");
  }));
});

test("what herdr-ws-spec left beside a card when it was killed goes at the start, once it's old, and nothing else does", async () => {
  const h = made(), at = (n) => `${tasks(h)}/${n}`, KEPT = ["ACM-9.md", "ACM-9.md.4242x.tmp", "ACM-9.txt.4242.tmp", "ACM-9.md.77.tmp"];
  fs.mkdirSync(tasks(h));
  for (const n of [...KEPT, "ACM-9.md.4242.tmp"]) { fs.writeFileSync(at(n), "x"); if (n !== "ACM-9.md.77.tmp") fs.utimesSync(at(n), 1, 1); } // 77 may be at it now
  mac(h);
  assert.deepEqual(fs.readdirSync(tasks(h)).sort(), KEPT.sort());
});

test("ended right after the link, then somebody was at the card: never a second one", async () => {
  const over = (f, text) => { fs.writeFileSync(`${f}.x`, text); fs.renameSync(`${f}.x`, f); };
  const does = {
    "edited in place": [(f) => fs.appendFileSync(f, "- more\n"), "in"],
    "edited by a new file": [(f) => over(f, "---\nid: ACM-1\ntitle: Other\n---\n"), "unsure"],
    "moved away": [(f, h) => fs.renameSync(f, `${h}/work/acme/ACM-1.md`), "in"],
    "removed for good": [(f) => fs.unlinkSync(f), "unsure"],
    "the hidden one taken away": [(f) => { for (const n of fs.readdirSync(path.dirname(f))) if (n.startsWith(".")) fs.unlinkSync(`${path.dirname(f)}/${n}`); }, "in"],
  };
  await Promise.all(Object.entries(does).map(async ([name, [fn, is]]) => {
    const h = made(), a = fresh();
    assert.ok((await child("end", h, "linked", "card_new", JSON.stringify(a))).killed);
    fn(`${tasks(h)}/ACM-1.md`, h);
    const had = cards(h), m = mac(h);
    assert.deepEqual([(await m.asks1("card_new", a)).is, (await m.asks1("made_did", { act: a.act })).is, all(h)], [is, is, had], name);
  }));
  // Ended before the link, and somebody else took that number.
  const h = made(), a = fresh();
  await child("end", h, "begun", "card_new", JSON.stringify(a));
  put(h, "ACM-1");
  assert.deepEqual([await mac(h).asks1("card_new", a), all(h)], [{ is: "unsure" }, ["ACM-1.md"]]);
});

test("while the list can't be read nothing is made and no hidden file goes", async () => {
  const h = made(), a = fresh(), file = `${h}/.herdr/phone/makes.jsonl`;
  await child("end", h, "linked", "card_new", JSON.stringify(a));
  fs.chmodSync(file, 0);
  const m = mac(h);
  assert.deepEqual([await m.asks1("card_new", fresh()), await m.asks1("made_did", { act: a.act }), all(h).length], [{ is: "no", why: "write" }, { is: "unsure" }, 2]);
  fs.chmodSync(file, 0o600);
  assert.equal((await mac(h).asks1("card_new", a)).id, "ACM-1");
});

test(`four at once, ${MANY} cards each: every card is there, no number twice, no text lost`, { timeout: 290000 }, async (t) => {
  const h = made({ decisions: { on: true } }), specs = Array.from({ length: MANY }, (_, i) => `s-${i}`), dir = `${h}/.herdr/workspaces/acme/specs`;
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(tasks(h));
  fs.writeFileSync(`${h}/.herdr/settings.jsonc`, JSON.stringify({ experimental: { specs: true } }));
  for (const s of specs) fs.mkdirSync(`${dir}/${s}`), fs.writeFileSync(`${dir}/${s}/spec.md`, `---\ntitle: "Spec ${s}"\nstatus: accepted\n---\n\n# Spec ${s}\n\n## Slices\n\n| Slice | What it delivers | Repo | Depends on | Criteria |\n| --- | --- | --- | --- | --- |\n| S1 | One | | | 1 |\n`);
  // The demo specs as accepted ones: this made-up home's own record of it.
  fs.mkdirSync(`${h}/.herdr/workspaces/acme/decisions`);
  fs.writeFileSync(`${h}/.herdr/workspaces/acme/decisions/.specs.json`, JSON.stringify(Object.fromEntries(specs.map((s) => [`acme/${s}`, { status: "accepted", origin: "herdr", accepted_ts: "2026-12-04T09:00:00.000Z", kept: true }]))));
  // The command takes a lock of its own and is slow to begin, so four of it run at once.
  const some = [0, 1, 2, 3].map((k) => child("specs", h, ...specs.filter((_, i) => i % 4 === k).map((s) => `acme/${s}`)));
  const [phones, runner, ...spec] = await Promise.all([child("phones", h, MANY, "ann", "ben"), child("runner", h, MANY), ...some]);
  assert.ok([phones, runner, ...spec].every((r) => r.ok), [phones, runner, ...spec].map((r) => r.err.slice(-900)).join("\n"));
  const names = all(h).filter((n) => /^\.?ACM-/.test(n)), texts = names.map((n) => fs.readFileSync(`${tasks(h)}/${n}`, "utf8")), ids = names.map((n) => Number(/^ACM-(\d+)\.md$/.exec(n)?.[1]));
  const said = JSON.parse(phones.out);
  t.diagnostic(`beaten to a number: the runner's writer ${runner.out} times, the phones ${lines(h).filter((l) => l.state === "begun").length - 2 * MANY} times, and they said busy ${said.reduce((n, x) => n + x.busy, 0)} times`);
  assert.equal(names.length, 4 * MANY);
  assert.equal(new Set(ids).size, 4 * MANY);
  assert.equal(Math.max(...ids), 4 * MANY);
  names.forEach((n, i) => assert.ok(texts[i].includes(`id: ${n.slice(0, -3)}\n`), n));
  assert.equal(said.length, 2 * MANY);
  for (const x of said) assert.ok(x.is === "in" && card(h, x.card).includes(`title: ${x.who} ${x.i}\n`) && card(h, x.card).endsWith(`\n\nText of ${x.who} ${x.i}.\n\n- it stays\n`), JSON.stringify(x));
  for (let i = 0; i < MANY; i++) {
    assert.equal(texts.filter((x) => x.includes(`title: runner ${i}\n`) && x.endsWith(`Text of runner ${i}.\n\n- it stays\n`)).length, 1);
    assert.equal(texts.filter((x) => x.includes(`spec: acme/s-${i}\n`)).length, 1);
  }
});

test("a number is known for 400 days", async () => {
  const h = made(), t = Date.now(), a = fresh();
  await mac(h, { now: () => t - 399 * 86400000 }).asks1("card_new", a);
  assert.equal((await mac(h, { now: () => t }).asks1("card_new", a)).id, "ACM-1");
  assert.deepEqual([(await mac(h, { now: () => t + 2 * 86400000 }).asks1("card_new", a)).id, cards(h).length], ["ACM-2", 2]);
  // The settings' own list still goes after 30.
  const days = (x) => new Presses({ file: "/nonexistent", gate: {}, ...x }).days;
  assert.deepEqual([days(), days({ days: 400 })], [30, 400]);
});

test("make(): never over something, and done() leaves one name", () => {
  const h = made(), f = `${h}/x.md`, m = make(f, "one", { begin: (tmp) => assert.equal(fs.readFileSync(`${h}/${tmp}`, "utf8"), "one") });
  assert.deepEqual([m.is, fs.statSync(f).nlink, fs.statSync(f).mode & 0o777], ["in", 2, 0o644]);
  m.done();
  assert.equal(fs.statSync(f).nlink, 1);
  assert.equal(make(f, "two"), "taken");
  assert.equal(make(`${h}/nowhere/x.md`, "two"), "write");
  assert.equal(make(`${h}/y.md`, "two", { last: () => fs.writeFileSync(`${h}/y.md`, "theirs") }), "taken"); // right before the link
  assert.deepEqual([fs.readFileSync(f, "utf8"), fs.readFileSync(`${h}/y.md`, "utf8"), fs.readdirSync(h).filter((n) => n.endsWith(".tmp"))], ["one", "theirs", []]);
});

test("the background runner's new file never goes over one that came meanwhile, and a change does as before", async () => {
  const h = made(), f = `${h}/a/n.md`;
  // Both looked, and neither saw the other's.
  const r = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => writeTextFile(f, `${i}`, null))), won = r.findIndex((x) => x.status === "fulfilled");
  assert.deepEqual([r.filter((x) => x.status === "fulfilled").length, fs.readFileSync(f, "utf8"), fs.readdirSync(`${h}/a`)], [1, String(won), ["n.md"]]);
  assert.ok(r.every((x) => x.status === "fulfilled" || x.reason.message === `${f} changed`));
  await writeTextFile(f, "next", String(won));
  await assert.rejects(writeTextFile(f, "late", String(won)), /changed/);
  await writeTextFile(f, "whatever was there");
  assert.deepEqual([fs.readFileSync(f, "utf8"), fs.readdirSync(`${h}/a`)], ["whatever was there", ["n.md"]]);
});

test("the Trash: by the board's own script, a folder where there's none, and no when it can't", async () => {
  const h = made(), bin = `${h}/bin`, was = process.env.PATH, root = `${h}/.herdr/workspaces`, f = `${h}/ACM-1 $(x).md`, stand = (name, script) => { fs.writeFileSync(`${bin}/${name}`, `#!/bin/sh\n${script}\n`, { mode: 0o755 }); };
  const script = (file) => { const s = fs.readFileSync(new URL(`../mods/${file}`, import.meta.url), "utf8"); return s.slice(s.indexOf("\nif command -v trash"), s.indexOf("&& echo \"$2\"")); };
  assert.ok(script("ws-switcher/phone/trash.js").length > 100);
  assert.equal(script("ws-switcher/phone/trash.js"), script("ws-board/main.js"));
  fs.mkdirSync(bin);
  try {
    process.env.PATH = `${bin}:${was}`;
    stand("trash", `mv "$1" "${h}/binned"`);
    fs.writeFileSync(f, "a");
    assert.deepEqual([await away(f, root), fs.existsSync(f), fs.readFileSync(`${h}/binned`, "utf8")], [{ to: "trash" }, false, "a"]);
    for (const n of ["trash", "gio"]) stand(n, "exit 1"); // as if there were neither
    fs.writeFileSync(f, "b");
    assert.deepEqual([await away(f, root), fs.existsSync(f), fs.readdirSync(`${root}/.trash`).length], [{ to: "folder" }, false, 1]);
    assert.deepEqual(await away(f, root), { no: "write" });
    stand("trash", `/bin/sleep 0.6\nmv "$1" "${h}/late"`); // one that hangs moves nothing afterwards either
    fs.writeFileSync(f, "c");
    assert.deepEqual(await away(f, root, { longest: 200 }), { no: "write" });
    await wait(700);
    assert.deepEqual([fs.existsSync(f), fs.existsSync(`${h}/late`)], [true, false]);
  } finally { process.env.PATH = was; }
});
