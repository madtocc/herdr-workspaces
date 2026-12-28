// A card changed, moved and deleted from a phone (phone/cardset.js): what's written, what isn't because somebody else changed it, and that
// nothing an agent wrote is lost. Made-up homes, and a stand-in `trash` first on the PATH: nothing here reaches the real ones.
//
//   PHONE_CARD_ROUNDS=50 node --test tests/phone-card-set.test.mjs    so many rounds of an agent's spec start and done (else 8)
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { StandIn, home, until, wait, ANN, BEN } from "./phone-start-world.mjs";
import { maker } from "./phone-makes-child.mjs";
import { withOwnSlices, written } from "../mods/ws-switcher/phone/cardset.js";
import { CardPut } from "../mods/ws-switcher/phone/cardput.js";
import { split } from "../mods/ws-switcher/boardplan.js";
import { slicesSection, sliceRows, withSlicesSection } from "../mods/ws-switcher/slicetable.js";
import { didView } from "../mods/ws-settings/phonelists.js";

const ROUNDS = Number(process.env.PHONE_CARD_ROUNDS) || 8, BIN = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-spec", import.meta.url));
const TABLE = "## Slices\n\n| Slice | Title | Status | Branch | Terminal | Started |\n|---|---|---|---|---|---|\n| S1 | Gift schema | done | feat/a |  |  |\n| S2 | Gift checkout | doing | feat/b | t9 | 2026-12-27 |\n| S3 | Gift mail | todo |  |  |  |\n";
const HEAD = "---\nid: ACM-12\ntitle: Bills\nstatus: review\nfolder: app\npriority: high\nterminal: t4\nadrs:\n  - acme/one\n  - acme/two\nx-own: keep  me # as it is\n---\n";
const BODY = "\nBills load again.\n\n## To try\n\n- [ ] Pull\n\n## Notes\n\n- built\n", TEXT = HEAD + BODY;
const SPEC = `${HEAD.replace("status: review", "status: doing\nspec: acme/gifts")}\nGifts.\n\n${TABLE}\n## Notes\n\n- x\n`;
const SIX = ["title", "col", "priority", "folder", "runs", "text"];

let h, e, m, file, tasks, bin, PATH;
const put = (t, f = file) => fs.writeFileSync(f, t), text = (f = file) => fs.readFileSync(f, "utf8"), there = () => fs.readdirSync(tasks).sort();
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const ask = async (call, args, phone) => { const r = await m.asks1(call, { card: "ACM-12", ...args }, phone); return r; };
const six = async (card = "ACM-12") => { const c = await m.asks1("card", { card }); assert.equal(c.state, "here", JSON.stringify(c)); return Object.fromEntries(SIX.map((k) => [k, k === "text" && !c.whole ? null : c[k]])); };
const set = (from, change, more) => ask("card_set", { from, set: change, ...more });
const stand = (script) => fs.writeFileSync(`${bin}/trash`, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
const trashed = () => { try { return fs.readdirSync(`${h}/trash`); } catch { return []; } };
const agent = (state = "working") => { const t = e.add({ cwd: `${h}/work/acme`, argv: ["claude"], labels: { "herdr.space": "s-acme", "herdr.tab": "acme-tab1" } }); if (state) e.says(t, state); return t; };

before(async () => {
  h = home();
  console.log("HOME of this test:", h);
  bin = `${h}/bin`;
  tasks = `${h}/.herdr/workspaces/acme/tasks`;
  file = `${tasks}/ACM-12.md`;
  for (const d of [bin, tasks, `${h}/work/acme/app`, `${h}/work/acme/web`]) fs.mkdirSync(d, { recursive: true });
  PATH = process.env.PATH;
  process.env.PATH = `${bin}:${PATH}`;
  e = await new StandIn(`${h}/e.sock`).open();
  e.spaces = [{ id: "s-acme", name: "Acme", folder: `${h}/work/acme`, tabs: [{ id: "acme-tab1", name: "Tab 1", root: {} }] }];
  const shared = `${h}/.config/herdr-app/shared.json`;
  fs.writeFileSync(shared, JSON.stringify({ ...JSON.parse(fs.readFileSync(shared, "utf8")), "workspaces.assigned": { "s-acme": "acme" } }));
  m = maker(h);
});
after(async () => { process.env.PATH = PATH; await m.stop(); await e.close().catch(() => {}); fs.rmSync(h, { recursive: true, force: true }); });
test.beforeEach(() => {
  for (const n of fs.readdirSync(tasks)) fs.rmSync(`${tasks}/${n}`);
  put(TEXT);
  m.rows.length = 0;
  m.refused.clear();
  stand(`mkdir -p "${h}/trash" && mv "$1" "${h}/trash/"`);
  fs.rmSync(`${h}/trash`, { recursive: true, force: true });
});

test("each of the six changed: only its line, and the card whole as it is now", async () => {
  const cases = [
    [{ title: "Pull down" }, "title: Bills", "title: Pull down"], [{ col: "done" }, "status: review", "status: done"], [{ priority: "low" }, "priority: high", "priority: low"], [{ priority: null }, "priority: high\n", ""],
    [{ folder: "web" }, "folder: app", "folder: web"], [{ folder: null }, "folder: app\n", ""], [{ runs: "reviewer" }, "as it is\n", "as it is\nagent: reviewer\n"], [{ text: "Other words.\n\n## Notes\n\n- built" }, "Bills load again.\n\n## To try\n\n- [ ] Pull", "Other words."],
  ];
  for (const [change, a, b] of cases) {
    put(TEXT);
    m.rows.length = 0;
    const from = await six(), r = await set(from, change), want = TEXT.replace(a, b);
    assert.deepEqual([r.is, Object.keys(r).sort()], ["in", ["card", "is"]], JSON.stringify(r).slice(0, 300));
    assert.equal(text(), want);
    assert.deepEqual([r.card.state, r.card.sum, r.card.text, r.card.card], ["here", sha(want), split(want).body, "ACM-12"]);
    assert.deepEqual(Object.keys(r.card), Object.keys(await ask("card", {})), "the card as `card` answers it");
    for (const [k, v] of Object.entries(change)) assert.equal(k === "text" ? r.card.text.trim() : r.card[k], v);
    assert.deepEqual(m.rows.map((x) => [x.what, x.card, x.on]), [[change.col ? "card_move" : "card_set", "ACM-12", `ACM-12 ${change.title ?? "Bills"}`]]);
    // The very same call again, as after a dropped line: there already, so nothing is written, whatever else changed.
    const { ino } = fs.statSync(file);
    assert.deepEqual([(await set(from, change)).is, fs.statSync(file).ino, m.rows.length], ["in", ino, 1]);
  }
  put(TEXT);
  await set(await six(), { title: "Two", priority: "medium", col: "todo" });
  assert.equal(text(), TEXT.replace("Bills\n", "Two\n").replace("review", "todo").replace("high", "medium"));
  assert.deepEqual(there(), ["ACM-12.md"], "no lock and no half file is left");
  const said = didView(m.did.list, { now: Date.now() }).days.flatMap((d) => d.rows.map((r) => r.what));
  assert.deepEqual(said, ["Changed the card “ACM-12 Two”", "Moved the card “ACM-12 Bills”"].sort((a, b) => said.indexOf(a) - said.indexOf(b)), "several of one card within 5 minutes are one line");
});

test("one of the six changed on the Mac meanwhile, also one the person didn't touch: nothing is written, and it's said which", async () => {
  const mac = { title: ["title: Bills", "title: Invoices"], col: ["status: review", "status: doing"], priority: ["priority: high\n", ""], folder: ["folder: app", "folder: web"], runs: ["terminal: t4", "terminal: t4\nagent: pi"], text: ["Bills load", "Bills never load"] };
  const mine = { title: "Pull", col: "todo", priority: "low", folder: null, runs: "reviewer", text: "Mine." };
  for (const k of SIX) for (const other of SIX) {
    put(TEXT);
    const from = await six(), now = TEXT.replace(...mac[k]);
    put(now);
    const r = await set(from, { [other]: mine[other] });
    assert.deepEqual([r.is, r.differs, text() === now, r.card.sum], ["changed", [k], true, sha(now)], `${k} on the Mac, ${other} here`);
    // Keep mine: only what the person changed goes over it. Once more changed in between: asked again.
    const next = Object.fromEntries(SIX.map((x) => [x, r.card[x]])), again = k === "title" ? now.replace("- built", "- built twice") : now.replace(/title: .*/, "title: Once more");
    put(again);
    const two = await set(next, { [other]: mine[other] });
    assert.deepEqual([two.is, two.differs, text() === again], ["changed", [k === "title" ? "text" : "title"], true]);
    const kept = await set(Object.fromEntries(SIX.map((x) => [x, two.card[x]])), { [other]: mine[other] }), got = await six();
    assert.equal(kept.is, "in");
    for (const x of SIX) assert.equal(got[x]?.trim() ?? null, x === other ? mine[x] : two.card[x]?.trim() ?? null, x);
  }
  assert.equal(m.rows.length, 36);
  // All that's wanted is there already: that's in, though the rest isn't as it was.
  put(TEXT);
  const from = await six();
  put(TEXT.replace("Bills\n", "Pull\n").replace("high", "low"));
  assert.equal((await set(from, { title: "Pull" })).is, "in");
  assert.equal(m.rows.length, 36);
});

test("what isn't one of the six changed meanwhile: written, and theirs is kept", async () => {
  for (const [a, b] of [["terminal: t4", "terminal: t77\ntab: x-1\nstarted: 2026-12-27"], ["terminal: t4\n", ""], ["terminal: t4", "terminal: t4\nbranch: feat/x\nworktree: ~/wt/x"], ["# as it is", "# another comment"], ["  - acme/two\n", "  - acme/two\n  - acme/three\n"], ["\nBills load", "\n\n\nBills load"]]) {
    const from = await six(), now = TEXT.replace(a, b);
    put(now);
    assert.equal((await set(from, { title: "Mine", priority: null })).is, "in", b);
    assert.equal(text(), now.replace("title: Bills", "title: Mine").replace("priority: high\n", ""));
    put(TEXT);
  }
  // The slices too: an agent's row changed, and the phone's text goes in beside it.
  put(SPEC);
  const from = await six(), now = SPEC.replace("| S3 | Gift mail | todo |  |  |  |", "| S3 | Gift mail | doing | feat/c | t12 | 2026-12-28 |").replace("terminal: t4", "terminal: t12");
  put(now);
  const r = await set(from, { text: from.text.replace("Gifts.", "Gifts for all.") });
  assert.deepEqual([r.is, text()], ["in", now.replace("Gifts.", "Gifts for all.")]);
  assert.deepEqual([r.card.slices.map((s) => s.col), r.card.kind], [["done", "doing", "doing"], "spec"]);
});

test("moved to the last column: its slices close; any other move leaves them", async () => {
  put(SPEC);
  await set(await six(), { col: "review" });
  assert.equal(text(), SPEC.replace("status: doing", "status: review"));
  await set(await six(), { col: "done", title: "Over" });
  assert.deepEqual(sliceRows(text()).map((r) => [r.slice, r.status, r.branch]), [["S1", "done", "feat/a"], ["S2", "done", "feat/b"], ["S3", "done", ""]]);
  assert.equal(text(), SPEC.replace("status: doing", "status: done").replace("title: Bills", "title: Over").replace("| doing |", "| done |").replace("| todo |", "| done |"));
  put(TEXT);
  await set(await six(), { col: "done" });
  assert.equal(text(), TEXT.replace("status: review", "status: done"));
});

test("a status that's no column: shown in the first, and a move there writes it", async () => {
  put(TEXT.replace("status: review", "status: waiting"));
  const from = await six();
  assert.equal(from.col, "backlog");
  assert.equal((await set(from, { title: "One" })).is, "in");
  assert.ok(text().includes("status: waiting"), "nobody asked for a move");
  assert.equal((await set({ ...from, title: "One" }, { col: "backlog" })).is, "in");
  assert.ok(text().includes("status: backlog\n") && !text().includes("waiting"));
  const { ino } = fs.statSync(file);
  assert.deepEqual([(await set({ ...from, title: "One" }, { col: "backlog" })).is, fs.statSync(file).ino], ["in", ino]);
});

test("odd titles and texts are read back as they were typed", async () => {
  for (const [title, want = title] of [["a: b"], ["# one #two"], ["\"quoted\" 'too'"], ["two\nlines\tof   it ", "two lines of it"], ["İstanbul ıİ"], ["Wait---"], ["---"], ["null"], ["-1"], ["[x]: {y}"], ["\\n \\"], ["العربية מימין"], ["a\u2028b", "a b"], ["é".repeat(300)], ["🌍".repeat(300)]]) {
    put(TEXT);
    const r = await set(await six(), { title });
    assert.deepEqual([r.is, r.card?.title], ["in", want], title);
    assert.deepEqual(split(text()).head.filter((l) => !l.startsWith("title:")), split(TEXT).head.filter((l) => !l.startsWith("title:")), title);
    assert.equal(split(text()).body, BODY);
  }
  for (const t of ["---\ntitle: x\n---\nwords", "~~~\n---", "a\u2028b", "x".repeat(131072), "", "  indented"]) {
    put(TEXT);
    const r = await set(await six(), { text: t });
    assert.deepEqual([r.is, split(text()).head.join("\n"), split(text()).body.trim()], ["in", split(TEXT).head.join("\n"), t.trim()], t.slice(0, 20));
    assert.equal((await six()).title, "Bills");
  }
});

test("what can't be, and nothing is written", async () => {
  const from = await six(), no = async (change, want) => { assert.deepEqual(await set(from, change), want, JSON.stringify(change).slice(0, 80)); assert.equal(text(), TEXT); };
  await no({ title: "" }, { is: "no", why: "title" });
  await no({ title: " \n\t" }, { is: "no", why: "title" });
  await no({ title: "x".repeat(301) }, { is: "no", why: "long" });
  await no({ text: "x".repeat(131073) }, { is: "no", why: "long" });
  await no({ title: "Fine", folder: "../../etc" }, { is: "no", why: "value", field: "folder" });
  await no({ col: "later" }, { is: "no", why: "value", field: "col" });
  await no({ priority: "urgent" }, { is: "no", why: "value", field: "priority" });
  await no({ runs: "pi; rm\nx: y" }, { is: "no", why: "value", field: "runs" });
  for (const bad of [{}, { title: null }, { col: null }, { text: null }, { terminal: "t1" }, { title: 3 }, { title: "x", terminal: "t1" }]) assert.equal((await set(from, bad)).error, "failed", JSON.stringify(bad));
  assert.equal((await set({ ...from, text: undefined }, { title: "x" })).error, "failed");
  assert.equal((await set({ ...from, text: null }, { text: "x" })).error, "failed", "nobody can say over what");
  assert.deepEqual([await ask("card_set", { card: "../ACM-12", from, set: { title: "x" } }), await ask("card_set", { card: "ACM-13", from, set: { title: "x" } })], [{ is: "gone" }, { is: "gone" }]);
  // What the card had already is fine, whatever it is.
  put(TEXT.replace("folder: app", "folder: ~/old/place").replace("high", "urgent"));
  assert.equal((await set(await six(), { title: "Kept", folder: "~/old/place", priority: "urgent" })).is, "in");
  assert.ok(text().includes("folder: ~/old/place\npriority: urgent\n"));
  put(TEXT);
  fs.chmodSync(file, 0o444);
  await no({ title: "x" }, { is: "no", why: "write" });
  fs.rmSync(file, { force: true });
  put(TEXT);
  fs.writeFileSync(`${h}/off.json`, "[\"acme\"]");
  await no({ title: "x" }, { error: "not_there" });
  fs.writeFileSync(`${h}/off.json`, "[]");
  m.refused.set(ANN.id, "removed");
  await no({ title: "x" }, { error: "not_there" });
  assert.equal((await ask("card_drop", { was: sha(TEXT), told: true })).error, "not_there");
  m.refused.clear();
  const conf = `${h}/.herdr/workspaces/acme/workspace.jsonc`, was = text(conf);
  put("{\n oh\n", conf);
  await no({ title: "x" }, { state: "broken", line: 2 });
  put(was, conf);
  assert.deepEqual([there(), m.rows.length, trashed()], [["ACM-12.md"], 1, []]);
});

test("line ends, a byte order mark, no front matter, and a card too long to be sent whole", async () => {
  const crlf = SPEC.replace(/\n/g, "\r\n");
  put(crlf);
  let from = await six();
  assert.ok(!from.text.includes("\r"));
  await set(from, { title: "One", priority: null, runs: "reviewer" });
  assert.equal(text(), crlf.replace("title: Bills", "title: One").replace("priority: high\r\n", "").replace("as it is\r\n", "as it is\r\nagent: reviewer\r\n"));
  from = await six();
  await set(from, { text: from.text.replace("Gifts.", "Gifts\nfor all.") });
  assert.ok(text().includes("\r\nGifts\r\nfor all.\r\n") && !/[^\r]\n/.test(text()), JSON.stringify(text()));
  assert.equal(slicesSection(text()), slicesSection(SPEC));
  // Both kinds in one file: each line that stays keeps its own.
  put(TEXT.replace("folder: app\n", "folder: app\r\n"));
  await set(await six(), { title: "One" });
  assert.equal(text(), TEXT.replace("folder: app\n", "folder: app\r\n").replace("Bills\n", "One\n"));
  for (const t of [`\ufeff${TEXT}`, BODY.trimStart(), "Just words", "---\n---\nWords\n", "---\ntitle: No end", "---\nid: ACM-12\nstatus: todo\n---"]) {
    put(t);
    const r = await set(await six(), { col: "doing", title: "New" });
    assert.deepEqual([r.is, r.card?.col, r.card?.title], ["in", "doing", "New"], JSON.stringify(t));
    if (!t.endsWith("---")) assert.ok(text().endsWith(split(t).body), "all of what was below is there");
    const next = await set(await six(), { text: "Only this." });
    assert.deepEqual([next.is, next.card.text.trim(), next.card.col], ["in", "Only this.", "doing"], JSON.stringify(t));
  }
  put("Just words\n");
  await set(await six(), { text: "Other words" });
  assert.equal(text(), "\nOther words\n", "no front matter is made for nothing");
  const long = `${TEXT}${"A line of it.\n".repeat(30000)}`;
  put(long);
  from = await six();
  assert.equal(from.text, null);
  const at = performance.now(), r = await set(from, { col: "done" });
  assert.deepEqual([r.is, r.card.whole, r.card.col, text() === long.replace("status: review", "status: done")], ["in", false, "done", true]);
  assert.ok(performance.now() - at < 2000);
});

// --- the slices ---

test("whatever a text holds of the slices, the card's own go back to where they stood", () => {
  const A = "Gifts.\n\n", S = `${TABLE}\n`, N = "## Notes\n\n- x\n", P = "## Phone\n\nWords.\n\n", body = A + P + S + N, other = "## Slices\n\n| Slice | Status |\n|---|---|\n| S9 | gone |\n\n";
  const same = (typed, want, own = body) => assert.equal(withOwnSlices(own, typed).trim(), want.trim()); // cardset.js written() ends it as the Mac does
  same(body, body);
  same(A + P + N, body); // left out, as the app does it
  same(A + P + other + N, body); // another one
  same(A + other + P + N, body); // in another place
  same(A + P + other + N + other, body); // two
  same(A + "More.\n\n" + P + N, A + "More.\n\n" + P + S + N); // before no other heading changed
  same(A + "## New\n\nx\n\n" + P + N, A + "## New\n\nx\n\n" + P + S + N); // one more heading: before the one it stood before
  same(A + "## Telephone\n\nWords.\n\n" + N, A + "## Telephone\n\nWords.\n\n" + S + N);
  same(A + P + "## Diary\n\n- x\n", A + P + "## Diary\n\n- x\n\n" + S); // that one's renamed: the Mac's place, here the end
  same(A + P + N, A + S + P + N, A + S + P + N);
  same("", S);
  same(A + P + N + "## Slices of bread\n", A + P + S + N, body); // a heading that the Mac takes for it
  const last = A + N + S.trimEnd() + "\n"; // it stood at the end, behind the notes
  same(`${A}Mine.\n\n${N}`, `${A}Mine.\n\n${N}\n${S.trimEnd()}\n`, last);
  // Two headings of the same words: before the second, where it stood.
  const twice = A + P + S.replace("## S", "## S") + P + N;
  same(A + P + P + N, twice, twice);
  // In a fence it's no heading, neither way.
  const code = "```\n## Slices\n\n| Slice |\n## Notes\n```\n\n";
  same(A + code + P + N, A + code + P + S + N);
  assert.equal(withOwnSlices(A + code + N, A + code + "x"), A + code + "x", "a card without slices gets none");
  assert.equal(withOwnSlices(A + N, A + other + N), A + other + N, "and keeps what's typed under such a heading");
  // A fence that's typed and not closed yet: the slices stay readable, and the person's words are all there.
  for (const typed of ["Gifts.\n\n```\nnpm run x", "Gifts.\n\n~~~~js\n## Notes\n\n- x"]) {
    const r = withOwnSlices(body, typed);
    assert.ok(r.startsWith(typed), r);
    assert.equal(slicesSection(r), slicesSection(body));
  }
  assert.match(withOwnSlices(body, "~~~~js\nx"), /^~~~~js\nx\n+~~~~\n\n## Slices/);
  // The Mac's own rule says where, when nothing else does.
  assert.equal(withOwnSlices(A + S, A + N).trim(), withSlicesSection(A + N, slicesSection(S)).trim());
});

test("5,000 odd texts on odd cards: every cell of the slices and every other word is there", () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n, L = ["## Notes", "## Phone", "## Phone", "### Sub", "# Big", "```", "~~~", "words", "- [ ] step", "", "", "| a | b |", "---", "## Slices", "  ```js"];
  const some = (n) => Array.from({ length: rnd(n) }, () => L[rnd(L.length)]);
  const parts = (t) => { const all = []; for (let s; (s = slicesSection(`---\n---\n${t}`)) !== null; t = withSlicesSection(`---\n---\n${t}`, null).slice(8)) all.push(s); return { all, rest: t.split("\n").filter((l) => l.trim()) }; };
  for (let i = 0; i < 5000; i++) {
    const own = [...some(8), ...(rnd(4) ? TABLE.split("\n") : []), ...some(8)].join("\n"), typed = [...some(10), ...(rnd(3) ? [] : ["## Slices", "", "| Slice |", "|---|", "| S7 |", ""]), ...some(6)].join("\n");
    if (!parts(own).all.length) { assert.equal(withOwnSlices(own, typed), typed); continue; }
    const was = parts(own), came = parts(typed), r = parts(withOwnSlices(own, typed)), say = JSON.stringify({ own, typed });
    assert.deepEqual(r.all, was.all, say);
    // Nothing more than the end of a fence that was left open.
    const left = [...r.rest];
    for (const l of came.rest) { const at = left.indexOf(l); assert.ok(at >= 0, say); left.splice(at, 1); }
    assert.ok(left.length === 0 || (left.length === 1 && /^(```|~~~)$/.test(left[0])), `${say} ${left}`);
    assert.deepEqual(parts(withOwnSlices(own, withOwnSlices(own, typed))), r, "and once more is the same");
  }
});

test("front matter: a line that isn't asked for keeps its every byte", () => {
  for (const [t, f, want] of [
    ["---\nstatus: a\nstatus: b\n---\nx", { status: "c" }, "---\nstatus: c\nstatus: b\n---\nx"], ["---\r\na: 1 \r\nb:2\n---\t\nx", { a: "one" }, "---\r\na: one\r\nb:2\n---\t\nx"], ["---\na: 1\n---", { b: "two" }, "---\na: 1\nb: two\n---"],
    ["---\n---\n", { b: "two" }, "---\nb: two\n---\n"], ["x", {}, "x"], ["---\r\na: 1\r\nb: 2\r\nc: 3\r\n---\r\nx\r\n", { b: null, d: "four" }, "---\r\na: 1\r\nc: 3\r\nd: four\r\n---\r\nx\r\n"],
  ]) assert.equal(written(t, f), want);
});

// --- others at the same card ---

test("another program puts an older text over it right after: it's written again, or said to be changed, never in for nothing", async (t) => {
  const real = fs.renameSync, from = await six();
  for (const [older, is] of [[TEXT, "in"], [TEXT.replace("high", "low"), "changed"]]) {
    put(TEXT);
    m.rows.length = 0;
    let n = 0;
    t.mock.method(fs, "renameSync", (a, b) => { real(a, b); if (b === file && !n++) setTimeout(() => fs.writeFileSync(file, older), 5); });
    let r;
    try { r = await set(from, { title: "Mine" }); } finally { t.mock.restoreAll(); }
    assert.deepEqual([r.is, r.differs, text().includes("title: Mine"), m.rows.length], [is, is === "in" ? undefined : ["priority"], is === "in", is === "in" ? 1 : 0]);
    assert.equal(r.card.sum, sha(text()));
  }
});

test("changed between the look and the write: the look is at the text it goes into", async (t) => {
  const from = await six(), real = fs.openSync;
  let n = 0;
  t.mock.method(fs, "openSync", (f, ...a) => { if (String(f).includes(".phone-") && !n++) fs.writeFileSync(file, TEXT.replace("Bills\n", "Theirs\n")); return real(f, ...a); });
  let r;
  try { r = await set(from, { priority: "low" }); } finally { t.mock.restoreAll(); }
  assert.deepEqual([n, r.is, r.differs, text()], [1, "changed", ["title"], TEXT.replace("Bills\n", "Theirs\n")]);
});

test(`${ROUNDS} rounds of an agent's spec start and done on a card whose text a phone changes: no cell and no word is lost`, { timeout: 170000 }, async (t) => {
  const ws = `${h}/.herdr/workspaces/acme`, write = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); }, env = { HOME: h, PATH: `${bin}:/usr/bin:/bin`, HC_TERMINAL_ID: "t9" };
  write(`${h}/.herdr/settings.jsonc`, "{ \"experimental\": { \"specs\": true } }\n");
  write(`${bin}/hc`, "#!/bin/sh\nexit 3\n");
  fs.chmodSync(`${bin}/hc`, 0o755);
  const conf = text(`${ws}/workspace.jsonc`);
  put(JSON.stringify({ ...JSON.parse(conf), decisions: {} }), `${ws}/workspace.jsonc`);
  write(`${ws}/specs/gifts/spec.md`, "---\ntitle: Gifts\nstatus: accepted\nproposed_by: claude t2a\naccepted_by: you\naccepted_at: 2026-12-04\ndecisions: []\ndocuments: []\n---\n\n# Gifts\n\n## Problem\n\nBuyers want it.\n\n## Outcome\n\nOne pays once.\n\n## Scope\n\n- In: buying.\n\n## Decisions\n\n- Builds on: None.\n- Proposes: None.\n\n## Acceptance criteria\n\n1. The card is charged once. (P0)\n2. The mail comes. (P0)\n3. A code works once. (P0)\n\n## Failure cases to check\n\n- The payment fails.\n\n## Slices\n\n| Slice | What it delivers | Repo | Depends on | Criteria | Card |\n|---|---|---|---|---|---|\n| S1 | Gift schema | app | | 1 | |\n| S2 | Gift checkout | app | | 2 | |\n| S3 | Gift mail | app | | 3 | |\n\n## Clarifications\n\nNone.\n\n## Open questions\n\nNone.\n");
  write(`${ws}/decisions/.specs.json`, JSON.stringify({ "acme/gifts": { status: "accepted", origin: "herdr", accepted_ts: "2026-12-04T09:00:00.000Z", kept: true } }));
  const run = (...a) => new Promise((done) => execFile(process.execPath, [BIN, "--workspace", "acme", "spec", ...a], { env, cwd: `${h}/work/acme` }, (x, out, err) => done({ ok: !x, said: `${out}${err}` })));
  put(SPEC.replace("| doing | feat/b | t9 | 2026-12-27 |", "| todo |  |  |  |").replace("| done | feat/a |", "| todo |  |"));
  const one = await run("review", "acme/gifts", "1", "met", "--said", "It ran."), first = await run("start", "acme/gifts", "S1", "--branch", "feat/first");
  assert.ok(one.ok && first.ok, `${one.said}\n${first.said}`);
  let over = false, writes = 0, asked = 0;
  const phone = (async () => {
    let from = await six();
    while (!over) {
      const words = `Gifts, version ${++asked}.`, r = await set(from, { text: from.text.replace(/Gifts.*\./, words) });
      assert.ok(["in", "changed"].includes(r.is), JSON.stringify(r).slice(0, 200));
      if (r.is === "in") { writes++; assert.ok(r.card.text.includes(words)); }
      from = Object.fromEntries(SIX.map((k) => [k, r.card[k]]));
    }
  })();
  const at = Date.now();
  let last = null;
  for (let i = 1; i <= ROUNDS; i++) {
    const s = await run("start", "acme/gifts", "S1", "--branch", `feat/r${i}`);
    assert.ok(s.ok, s.said);
    let row = sliceRows(text())[0];
    assert.deepEqual([row.status, row.branch, row.terminal], ["doing", `feat/r${i}`, "t9"], `round ${i}`);
    const d = await run("done", "acme/gifts", "S1");
    assert.ok(d.ok, d.said);
    row = last = sliceRows(text())[0];
    assert.deepEqual([row.status, row.branch], ["review", `feat/r${i}`], `round ${i}`);
  }
  over = true;
  await phone;
  t.diagnostic(`${ROUNDS} rounds in ${Date.now() - at} ms, the phone wrote ${writes} of ${asked}`);
  assert.deepEqual(sliceRows(text())[0], last);
  assert.deepEqual(sliceRows(text()).slice(1).map((r) => [r.slice, r.title, r.status]), [["S2", "Gift checkout", "todo"], ["S3", "Gift mail", "todo"]]);
  assert.ok(writes >= ROUNDS && text().includes("Gifts, version") && text().includes("## Notes\n\n- x\n"), text());
  assert.ok(["  - acme/one\n  - acme/two\n", "x-own: keep  me # as it is\n"].every((l) => text().includes(l)));
  put(conf, `${ws}/workspace.jsonc`);
  fs.rmSync(`${h}/.herdr/settings.jsonc`);
});

// --- away with it ---

test("deleted: into the Trash, and only what the person looked at", async () => {
  const drop = (more = {}) => ask("card_drop", { was: sha(text()), told: false, ...more });
  put(TEXT.replace("terminal: t4\n", ""));
  const now = text();
  let r = await drop({ was: sha(TEXT) });
  assert.deepEqual([r.is, r.card.sum, text(), trashed()], ["changed", sha(now), now, []]);
  assert.deepEqual(await drop(), { is: "in", to: "trash" });
  assert.deepEqual([there(), text(`${h}/trash/ACM-12.md`)], [[], now]);
  assert.deepEqual(m.rows.map((x) => [x.what, x.on, x.phone.id]), [["card_drop", "ACM-12 Bills", ANN.id]]);
  assert.deepEqual(await ask("card_drop", { was: sha(now), told: false }), { is: "gone" });
  // The number was made anew meanwhile: another card, and it stays.
  put(now.replace("Bills\n", "Something else\n"));
  r = await ask("card_drop", { was: sha(now), told: true });
  assert.deepEqual([r.is, r.card.title, there()], ["changed", "Something else", ["ACM-12.md"]]);
  assert.equal((await ask("card_drop", { was: sha(now), told: "yes" })).error, "failed");
  assert.deepEqual([await drop({ card: "../ACM-12" }), await drop({ card: "ACM-1" })], [{ is: "gone" }, { is: "gone" }]);
});

test("deleted, but not when the Trash didn't take it; and gone is gone, whatever the command said", async () => {
  const card = TEXT.replace("terminal: t4\n", ""), drop = () => ask("card_drop", { was: sha(card), told: false });
  put(card);
  stand("exit 0"); // says so and does nothing
  assert.deepEqual([await drop(), text(), m.rows], [{ is: "no", why: "write" }, card, []]);
  // No command that can: beside the workspaces.
  stand("exit 1");
  fs.writeFileSync(`${bin}/gio`, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  assert.deepEqual(await drop(), { is: "in", to: "folder" });
  const kept = `${h}/.herdr/workspaces/.trash`;
  assert.deepEqual(fs.readdirSync(kept).map((n) => text(`${kept}/${n}`)), [card]);
  // Not even there.
  put(card);
  fs.rmSync(kept, { recursive: true });
  fs.writeFileSync(kept, "");
  assert.deepEqual([await drop(), text()], [{ is: "no", why: "write" }, card]);
  // Moved, and then it failed.
  stand(`mkdir -p "${h}/trash" && mv "$1" "${h}/trash/"; exit 1`);
  assert.deepEqual([await drop(), there()], [{ is: "in", to: "trash" }, []]);
  // A new one with its name stands there by then.
  put(card);
  stand(`mkdir -p "${h}/trash" && mv "$1" "${h}/trash/" && echo new > "$1"`);
  assert.deepEqual([await drop(), text()], [{ is: "in", to: "trash" }, "new\n"]);
  fs.rmSync(kept);
  fs.rmSync(`${bin}/gio`);
});

test("a card that's a link: the link goes, and not what it leads to", async () => {
  const real = `${h}/.herdr/workspaces/acme/kept.md`;
  put(TEXT.replace("terminal: t4\n", ""), real);
  fs.rmSync(file);
  fs.symlinkSync(real, file);
  assert.deepEqual(await ask("card_drop", { was: sha(text(real)), told: false }), { is: "in", to: "trash" });
  assert.deepEqual([there(), fs.existsSync(real), fs.lstatSync(`${h}/trash/ACM-12.md`).isSymbolicLink()], [[], true, true]);
  // Out of the workspace, to a file no phone may read.
  const out = `${h}/outside.md`;
  put(TEXT, out);
  fs.symlinkSync(out, file);
  assert.deepEqual(await ask("card_drop", { was: sha(TEXT), told: true }), { is: "gone" });
  assert.deepEqual([there(), text(out)], [["ACM-12.md"], TEXT]);
  fs.rmSync(real);
});

test("an agent works on it, or nobody can tell: asked first, and what's true at the press counts", async () => {
  const drop = (told = false) => ask("card_drop", { was: sha(text()), told }), on = (t) => put(TEXT.replace("terminal: t4", `terminal: ${t.address}\ntab: acme-tab1`));
  const a = agent();
  on(a);
  const seen = await until(async () => { const c = await ask("card", {}); return c.agent?.state === "works" && c; });
  let r = await drop();
  assert.deepEqual([r, there(), trashed()], [{ is: "asks", agent: seen.agent }, ["ACM-12.md"], []]);
  // It finished its turn, and lives.
  e.says(a, "done");
  await until(async () => (await ask("card", {})).agent.state !== "works");
  assert.equal((await drop()).is, "asks");
  // It ends right before the press: no question, and nobody ends one.
  e.kills(a);
  await until(() => m.reads.engine.terminals.get(a.address)?.live !== true);
  assert.deepEqual(await drop(), { is: "in", to: "trash" });
  // One starts between the question and the press.
  const b = agent();
  on(b);
  await until(() => m.reads.engine.terminals.get(b.address)?.live);
  assert.equal((await drop()).is, "asks");
  assert.deepEqual([await drop(true), b.state], [{ is: "in", to: "trash" }, "live"]);
  // A slice's builder, while the card's own is gone.
  put(SPEC.replace("terminal: t4", `terminal: ${a.address}\ntab: acme-tab1`).replace("| t9 | 2026-12-27 |", `| ${b.address} | 2030-01-01 |`));
  r = await drop();
  assert.deepEqual([r.is, r.agent?.session, there()], ["asks", b.address, ["ACM-12.md"]]);
  // While somebody has its lock another one starts: that counts.
  put(TEXT.replace("terminal: t4\n", ""));
  const lock = `${tasks}/.ACM-12.md.lock`, sum = sha(text());
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, token: "x" }));
  const waits = ask("card_drop", { was: sum, told: false });
  await wait(150);
  on(b);
  fs.rmSync(lock);
  r = await waits;
  assert.deepEqual([r.is, r.card?.agent?.session, there()], ["changed", b.address, ["ACM-12.md"]]);
  // The same file, whose agent came back to life by its own terminal in between.
  const c = agent(null);
  on(c);
  c.foreground = { pid: c.pid, name: "zsh", cwd: c.cwd };
  e.tell("foreground", c.address, c.foreground);
  await until(async () => (await ask("card", {})).agent?.state === "gone");
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, token: "x" }));
  const again = drop();
  await wait(150);
  c.foreground = { pid: 9999, name: "claude", cwd: c.cwd };
  e.tell("foreground", c.address, c.foreground);
  await until(() => m.reads.engine.terminals.get(c.address)?.front === 9999);
  fs.rmSync(lock);
  assert.equal((await again).is, "asks");
  assert.deepEqual(there(), ["ACM-12.md"]);
});

test("the engine is away: nobody can tell, so it's asked", async () => {
  await e.close();
  await until(async () => (await ask("card", {})).agent?.state === "unknown", 8000);
  const r = await ask("card_drop", { was: sha(TEXT), told: false });
  assert.deepEqual([r.is, r.agent?.state], ["asks", "unknown"]);
  assert.deepEqual(await ask("card_drop", { was: sha(TEXT), told: true }, BEN), { is: "in", to: "trash" });
});

// --- what's said after a write ---

test("switched off, removed or unreadable right after the write: the line for Settings is there, and nothing false is said", async (t) => {
  const real = fs.renameSync, conf = `${h}/.herdr/workspaces/acme/workspace.jsonc`, was = fs.readFileSync(conf), off = `${h}/off.json`;
  const cases = {
    "switched off": [() => fs.writeFileSync(off, '["acme"]'), () => fs.writeFileSync(off, "[]")],
    "the phone removed": [() => m.refused.set(ANN.id, "removed"), () => m.refused.clear()],
    "settings that can't be read": [() => fs.writeFileSync(conf, "{ oops"), () => fs.writeFileSync(conf, was)],
  };
  try {
    for (const [name, [on, back]] of Object.entries(cases)) for (const late of [0, 10, 22]) {
      put(TEXT);
      m.rows.length = 0;
      const from = await six();
      t.mock.method(fs, "renameSync", (a, b) => { real(a, b); if (b === fs.realpathSync(tasks) + "/ACM-12.md") { if (late) setTimeout(on, late); else on(); } });
      const r = await set(from, { title: "New" });
      t.mock.restoreAll();
      await wait(30);
      back();
      await wait(20);
      assert.deepEqual([text(), m.rows.map((x) => [x.what, x.on])], [TEXT.replace("Bills\n", "New\n"), [["card_set", "ACM-12 New"]]], `${name}, ${late} ms after`);
      assert.ok(r.error === "not_there" || (late === 22 && r.is === "in"), `${name}, ${late} ms after: ${JSON.stringify(r).slice(0, 200)}`);
    }
  } finally { t.mock.restoreAll(); fs.writeFileSync(conf, was); fs.writeFileSync(off, "[]"); m.refused.clear(); }
  // Deleted right after: it's gone, and it was changed.
  put(TEXT);
  m.rows.length = 0;
  const from = await six();
  t.mock.method(fs, "renameSync", (a, b) => { real(a, b); if (b.endsWith("/ACM-12.md")) fs.rmSync(b); });
  assert.deepEqual([await set(from, { title: "New" }), m.rows.map((x) => x.on)], [{ is: "gone" }, ["ACM-12 New"]]);
});

test("a card without slices keeps a heading ## Slices as it was typed", async () => {
  const typedIn = "Cake.\n\n## Slices\n\nas many as there are guests\n\n# After\n\nclean up";
  put(TEXT);
  let from = await six(), r = await set(from, { text: typedIn });
  assert.deepEqual([r.is, split(text()).body.trim()], ["in", typedIn]);
  assert.equal((await set(from, { text: typedIn })).is, "in"); // the same call once more
  // Only that section is new.
  put(`${HEAD}\nCake.\n`);
  from = await six();
  r = await set(from, { text: "Cake.\n\n## Slices\n\neight" });
  assert.deepEqual([r.is, split(text()).body.trim()], ["in", "Cake.\n\n## Slices\n\neight"]);
});

test("a card that's no spec's: its ## Slices are the person's words, shown, compared and written as such", async () => {
  const own = `Cake.\n\n${TABLE.trim()}`;
  put(`${HEAD}\n${own}\n`);
  const card = await m.asks1("card", { card: "ACM-12" });
  assert.deepEqual([card.slices, card.cuts.slices], [null, null]);
  let from = await six(), r = await set(from, { text: `${own}\n\nMore below it.` });
  assert.deepEqual([r.is, split(text()).body.trim()], ["in", `${own}\n\nMore below it.`]);
  from = await six();
  r = await set(from, { text: "Cake." });
  assert.deepEqual([r.is, split(text()).body.trim()], ["in", "Cake."]);
  // Somebody changed that section meanwhile: it's a change like any other.
  put(`${HEAD}\n${own}\n`);
  from = await six();
  const theirs = `${HEAD}\n${own}\n\nTheirs.\n`;
  put(theirs);
  r = await set(from, { text: `${own}\n\nMine.` });
  assert.deepEqual([r.is, r.differs, text()], ["changed", ["text"], theirs]);
});

test("what can be saved can be changed again: just 128 KB, and slices that make it longer", async () => {
  const LONG = 128 * 1024;
  put(TEXT);
  let r = await set(await six(), { text: "x".repeat(LONG) });
  assert.deepEqual([r.is, r.card.whole], ["in", true]);
  assert.equal((await set(await six(), { text: "short" })).is, "in");
  put(SPEC);
  const from = await six();
  r = await set(from, { text: "x".repeat(LONG - 10) });
  assert.deepEqual([r, text()], [{ is: "no", why: "long" }, SPEC]);
  r = await m.asks1("card_new", { act: "00000000000000aa", title: "Long", text: "x".repeat(LONG) });
  assert.equal((await m.asks1("card", { card: r.card })).whole, true);
});

test("into the Trash from its own place, and only as it is right before the command starts", async (t) => {
  const card = TEXT.replace("terminal: t4\n", ""), other = card.replace("Bills load", "Bills never load"), real = fs.readFileSync, drop = () => ask("card_drop", { was: sha(card), told: false });
  put(card);
  let once = false;
  t.mock.method(fs, "readFileSync", (f, ...a) => { if (!once && f === file) { once = true; put(other); } return real(f, ...a); }); // the last look reads it by its name
  const r = await drop();
  t.mock.restoreAll();
  assert.deepEqual([once, r.is, r.card.sum, text(), trashed(), there(), m.rows], [true, "changed", sha(other), other, [], ["ACM-12.md"], []]);
  // What an editor saves while the command runs lies in the Trash with it.
  put(card);
  stand(`echo "$1" > "${h}/going"; mkdir -p "${h}/trash" && sleep 0.3 && mv "$1" "${h}/trash/"`);
  const going = drop();
  await until(() => fs.existsSync(`${h}/going`) && text(`${h}/going`));
  assert.equal(text(`${h}/going`).trim(), file);
  put(other);
  assert.deepEqual([await going, there(), text(`${h}/trash/ACM-12.md`)], [{ is: "in", to: "trash" }, [], other]);
});
