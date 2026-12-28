// A check by hand signed on a phone (herdr-ws-spec signed, `holds` and `fails`): what it leaves beside what Specs' own Checked and It
// doesn't write, each refusal, and once. Killed, held and at the same moment as others: phone-hand-once.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { ANN, BEN, F, ITEM, LEFT, S, TITLE, answer, cardText, day, put, specText, world } from "./phone-hand-world.mjs";

const at = (o, ...keys) => { const x = structuredClone(o); for (const k of keys) { assert.match(x[k], /^\d{4}-\d\d-\d\dT[\d:.]+Z$/, k); x[k] = "T"; } return x; };
const lone = (fn, o) => async () => { const w = world(o); try { await fn(w); } finally { w.end(); } };
const ROW = "| S2 | the mail \\| by post | app | review | feat/gifts | | | |";

test("it holds: as Checked in Specs writes it, with the number and the phone", lone((w) => {
  const before = w.left(), p = w.press(), r = w.signed(p);
  assert.deepEqual({ ...r.j, at: 0 }, { is: "in", n: p.n, at: 0, do: "holds", of: "spec", item: ITEM, title: TITLE, criterion: 3, card: "ACM-9", noted: true, told: null }, r.out + r.err);
  assert.ok(Math.abs(r.j.at - Date.now()) < 5000);
  // What Specs' press writes (ws-specs/viewfacts.js handArgs), from reading it, and after it the two fields of a phone's.
  assert.deepEqual(at(w.lines("reviews.jsonl").at(-1), "at"), { spec: ITEM, criterion: 3, verdict: "met", said: "Checked by hand on a phone.", pr: null, branch: null, card: "ACM-9", by: "you", me: true, program: null, terminal: null, seen: "run", n: p.n, from: "Ann's phone", at: "T" });
  const after = w.left();
  assert.deepEqual({ ...after, "reviews.jsonl": before["reviews.jsonl"] }, before, "no other file");
  const show = w.run(["spec", "show", ITEM]).j, c = show.criteria.find((x) => x.n === 3);
  assert.deepEqual([c.checkByHand, c.trail, c.answers[0].me, c.answers[0].from], [null, ["met"], true, "Ann's phone"]);
  assert.deepEqual(show.failures[0].checkByHand, ["the mail server"], "a failure case has a check of its own");
  assert.deepEqual(w.lines("signed.jsonl").map((l) => l.state), ["begun", "in"]);
  assert.deepEqual(w.called(), []);
}));

test("it doesn't: the note, the row, the card and the one above it moved back, its agent told", lone((w) => {
  const p = w.press({ do: "fails", phone: BEN.id }), r = w.signed(p), told = at(w.lines("told.jsonl")[0], "at");
  assert.deepEqual([r.j.is, r.j.card, r.j.criterion, r.j.told.to, r.j.told.terminal, r.j.told.tab], ["in", "ACM-9", 3, "claude", "t1", "tb1"], r.out + r.err);
  assert.deepEqual(at(w.lines("reviews.jsonl").at(-1), "at"), { spec: ITEM, criterion: 3, verdict: "differs", said: "the mail has no name in it", pr: null, branch: null, card: "ACM-9", by: "you", me: true, program: null, terminal: null, n: p.n, from: "Ben's phone", at: "T" });
  assert.match(told.key, /^acme\/gift-subscriptions\|criterion-differs\|3\|\d{4}-/);
  assert.deepEqual({ ...told, key: "K" }, { key: "K", spec: ITEM, id: ITEM, what: "criterion-differs", criterion: 3, said: "the mail has no name in it", title: TITLE, to: "claude", terminal: "t1", tab: "tb1", card: "ACM-9", slice: "S2", column: "Doing", noted: true, proposed_at: null, n: p.n, from: "Ben's phone", at: "T" });
  assert.equal(w.text(w.card), cardText().replace("status: review", "status: doing").replace(ROW, ROW.replace("review", "doing")).replace("- built\n", `- built\n- ${day()}: AC3 of ${ITEM} doesn't hold; you checked it by hand: "the mail has no name in it"\n`));
  assert.match(w.text(w.parent), /status: doing/);
  assert.deepEqual(w.run(["spec", "show", ITEM]).j.criteria.find((x) => x.n === 3).trail, ["met", "differs"]);
}));

test("any sentence: 4,000 long, over two lines, a pipe, a flag: one line on the card, and its table stays", async () => {
  for (const said of ["x".repeat(4000), "first | line\n--me | \"two\"\n## Slices\n| S2 | x |", "--seen=code", "日本 🦓\u2028- [ ] x"]) {
    const w = world(), r = w.signed(w.press({ do: "fails", said }));
    assert.equal(r.j?.is, "in", r.out + r.err);
    assert.equal(w.lines("reviews.jsonl").at(-1).said, said);
    assert.equal(w.lines("told.jsonl")[0].said, said);
    assert.equal(w.text(w.card).split("\n").length, cardText().split("\n").length + 1);
    assert.deepEqual(w.notes(), [`- ${day()}: AC3 of ${ITEM} doesn't hold; you checked it by hand: "${said.replace(/\s+/g, " ")}"`]);
    assert.ok(w.text(w.card).includes(ROW.replace("review", "doing")) && w.text(w.card).includes("## Later\n\n- more\n"));
    w.end();
  }
});

test("a criterion in no slice, a card without an agent, a slice without a card: nobody hears, and it counts", async () => {
  const run = (o, n, change = () => {}) => { const w = world(o); w.adds(answer(4, { except: ["on paper"] })); change(w); const r = w.signed(w.press({ do: "fails", n })); const x = { ...r.j, told: r.j.told, lines: w.lines("told.jsonl").length, notes: w.notes().length }; w.end(); return [x.is, x.card, x.told, x.lines, x.notes]; };
  assert.deepEqual(run({}, 4), ["in", null, null, 0, 0]);
  assert.deepEqual(run({ card: { terminal: null, tab: null } }, 3), ["in", "ACM-9", null, 0, 1]);
  assert.deepEqual(run({ card: { tab: null } }, 3), ["in", "ACM-9", null, 0, 1]);
  assert.deepEqual(run({}, 3, (w) => fs.rmSync(w.card)), ["in", null, null, 0, 0]);
  assert.deepEqual(run({ card: { status: "doing", s2: "doing" } }, 3).slice(0, 2), ["in", "ACM-9"]);
});

test("each refusal writes nothing", async () => {
  const no = async (why, change, o = {}, press = {}) => {
    const w = world(o), p = w.press(press);
    change(w);
    const before = w.left(), r = w.signed(p);
    assert.deepEqual(r.j, { is: "no", why }, `${why}: ${change} ${r.err}`);
    assert.deepEqual(w.left(), before);
    assert.equal(w.did(p).is, w.lines("signed.jsonl").at(-1)?.state === "void" ? "never" : "no");
    w.end();
  };
  const words = (w, f) => put(w.file, f(w.text(w.file)));
  // Its words, what's left, its number.
  await no("changed", (w) => words(w, (t) => t.replace("on the day that was picked", "a day later")));
  await no("changed", (w) => w.adds(answer(3, { except: ["the mail on paper"] })));
  await no("changed", (w) => w.reviews(answer(3, { except: LEFT.slice(0, 1) })));
  await no("changed", (w) => words(w, (t) => t.replace("1. Given a gift, when it's paid, then it's kept. (P1)\n", "").replace("2. Given", "1. Given").replace("3. A gift", "2. A gift").replace("4. The", "3. The")), {}, {});
  await no("changed", (w) => fs.rmSync(path.dirname(w.file), { recursive: true }));
  // Nothing waits there: somebody ran it, it differs now, the person checked it.
  await no("done", (w) => w.adds(answer(3, { seen: "run" })));
  await no("done", (w) => w.adds(answer(3, { verdict: "differs" })));
  await no("done", (w) => w.adds(answer(3, { me: true, by: "you", seen: undefined, verdict: "differs", at: new Date().toISOString() })));
  // Never reviewed, or met with nothing left.
  await no("done", () => {}, {}, { n: 2 });
  await no("done", () => {}, {}, { n: 1 });
  await no("done", () => {}, {}, { do: "fails", n: 1 });
  await no("phone", (w) => w.phones({ [ANN.id]: { removed: 5 } }));
  await no("signature", (w) => { w.keys[ANN.id] = w.keys[BEN.id]; w.phones(); });
  await no("off", (w) => put(`${w.h}/.herdr/settings.jsonc`, "{}"));
  await no("clock", () => {}, {}, { at: Date.now() - 301000 });
  await no("mac", (w) => put(`${w.phone}/hostkey`, "ssh-ed25519 AAAA\n"));
  await no("text", () => {}, {}, { ws: "blog" });
});

test("another place in the spec may change, also with a spec that's on its way to be withdrawn", lone((w) => {
  const p = w.press();
  put(w.file, w.text(w.file).replace("People wait", "People waited").replace("status: accepted", "status: declined\nwithdrawn_at: 2026-12-27"));
  assert.equal(w.signed(p).j.is, "in"); // Specs draws the two buttons there too
}));

test("on a branch of a repo", lone((w) => {
  const repo = `${w.h}/work/acme/app`, git = (...a) => execFileSync("/usr/bin/git", ["-C", repo, "-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", ...a], { env: { HOME: w.h, PATH: "/usr/bin:/bin" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  put(`${w.ws}/workspace.jsonc`, { name: "Acme", root: `${w.h}/work/acme`, folders: ["app"], decisions: {} });
  put(`${repo}/README.md`, "x\n");
  git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-qm", "a"); git("checkout", "-qb", "spec/gifts");
  const file = `${repo}/docs/specs/gifts/spec.md`, item = "app/gifts";
  put(file, specText());
  git("add", "-A"); git("commit", "-qm", "spec");
  put(w.card, cardText().replaceAll(ITEM, item));
  w.reviews(answer(3, { spec: item, except: LEFT }));
  const check = { n: 3, sum: w.waits(3).sum, ...{ sum: S.checkSum({ n: 3, text: F.parseSpec(specText()).criteria[2].text, left: LEFT }) } }, p = w.press({ do: "fails", item, check }), r = w.run(["signed", "--at", file], { input: JSON.stringify({ text: p.text, sig: p.sig }) });
  assert.deepEqual([r.j?.is, r.j?.card, r.j?.told?.terminal], ["in", "ACM-9", "t1"], r.out + r.err);
  assert.equal(git("status", "--porcelain"), "");
}));

test("once: the same press again, its number for another, another phone asks, and what never came can't come", lone((w) => {
  const p = w.press({ do: "fails" }), late = w.press({ n: 3, phone: BEN.id }), first = w.signed(p).j, after = w.left();
  for (const r of [w.signed(p).j, w.did(p)]) assert.deepEqual(r, first);
  assert.equal(w.did({ ...p, phone: BEN.id }).is, "never");
  assert.deepEqual(w.signed({ ...w.press({ check: late.check ?? { n: 3, sum: "0".repeat(64) }, n: 3 }) }).j, { is: "no", why: "done" });
  assert.equal(w.did(late).is, "never");
  assert.equal(w.signed(late).j.is, "never");
  assert.deepEqual(w.left(), after);
}));
