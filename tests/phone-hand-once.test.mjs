// A check by hand signed on a phone, once and whole: killed at every write, held in the middle, and at the same moment as another answer.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ANN, BEN, F, ITEM, LEFT, answer, cardText, day, each, put, world } from "./phone-hand-world.mjs";
import { wait } from "./phone-start-world.mjs";

const lone = (fn, o) => async () => { const w = world(o); try { await fn(w); } finally { w.end(); } };

// --- killed ---

const STEPS = { holds: ["begun", "review", "in"], fails: ["begun", "review", "card", "parent", "told", "in"] };
for (const doing of ["holds", "fails"]) test(`${doing}, killed at every write, and what finishes it killed too: all of it once, or none`, async () => {
  let whole;
  { const w = world(); assert.equal(w.signed(w.press({ do: doing })).j.is, "in"); whole = w.left(); w.end(); }
  await each(STEPS[doing].flatMap((one, i) => [null, ...STEPS[doing].slice(i + 1)].map((two) => [one, two, i])), async ([one, two, i]) => {
    const w = world(), none = w.left(), p = w.press({ do: doing }), r = await w.signs(p, { env: { HERDR_WS_DIE_AT: one } }), name = `${one}, then ${two}`, did = ["signed", "--did", p.n, "--phone", p.phone];
    assert.equal(r.signal, "SIGKILL", name);
    if (two) await w.dies(did, two);
    const { j: o } = two === null && i % 2 ? await w.signs(p) : await w.start(did), never = one === "begun";
    assert.equal(o.is, never ? "never" : "in", name);
    if (!never && doing === "fails") assert.deepEqual([o.card, o.told?.terminal], ["ACM-9", "t1"], name);
    assert.deepEqual(w.left(), never ? none : whole, name);
    assert.deepEqual((await w.start(did)).j, o, name);
    assert.deepEqual(w.left(), never ? none : whole, name);
    assert.deepEqual(w.lines("signed.jsonl").map((l) => l.state), ["begun", never ? "void" : "in"], name);
    w.end();
  });
});

test("killed before the card, which has the same words already from this morning: they're written once more, and it's moved", lone((w) => {
  const line = `- ${day()}: AC3 of ${ITEM} doesn't hold; you checked it by hand: "the mail has no name in it"`;
  put(w.card, cardText().replace("- built\n", `- built\n${line}\n`));
  const p = w.press({ do: "fails" });
  assert.equal(w.signed(p, { env: { HERDR_WS_DIE_AT: "review" } }).signal, "SIGKILL");
  assert.equal(w.did(p).is, "in");
  assert.deepEqual([w.notes().length, F.cardField(w.text(w.card), "status"), w.lines("told.jsonl").length], [2, "doing", 1]);
}));

test("killed after the card: one that went on since isn't moved back, and a new agent, which read the note, isn't told", async () => {
  for (const [change, told] of [[(t) => t.replace("status: doing", "status: review"), 1], [(t) => t.replace("terminal: t1", "terminal: t9").replace("tab: tb1", "tab: tb9"), 0]]) {
    const w = world(), p = w.press({ do: "fails" });
    w.signed(p, { env: { HERDR_WS_DIE_AT: "card" } });
    const now = change(w.text(w.card));
    put(w.card, now);
    assert.equal(w.did(p).is, "in");
    assert.equal(w.text(w.card), now);
    assert.equal(w.lines("told.jsonl").length, told);
    w.end();
  }
});

test("a card that can't be written: it counts, and says that it isn't on its card", lone((w) => {
  fs.chmodSync(path.dirname(w.card), 0o555);
  const before = w.text(w.card), p = w.press({ do: "fails" });
  let r;
  try { r = w.signed(p); } finally { fs.chmodSync(path.dirname(w.card), 0o755); }
  assert.deepEqual([r.j.is, r.j.card, r.j.noted, r.j.told], ["in", "ACM-9", false, null]);
  assert.equal(w.text(w.card), before);
  assert.deepEqual(w.did(p), r.j);
  // Its card is gone by now: there's none to add it to.
  fs.rmSync(w.card);
  assert.deepEqual([w.did(p).card, w.did(p).noted], [null, true]);
}));

// --- held in the middle ---

const held = async (w, p, step, change) => {
  const run = w.signs(p, { env: { HERDR_WS_DIE_AT: `hold ${step}` } }), lock = `${w.ws}/decisions/.answers.lock`;
  for (let i = 0; i < 1000 && !w.lines("signed.jsonl").length; i++) await wait(10);
  const { pid } = JSON.parse(w.text(lock));
  await wait(150);
  await change(lock);
  process.kill(pid, "SIGCONT");
  return (await run).j;
};
test("between the look and the first line: the criterion, an agent's answer, the phone", async () => {
  const between = [["changed", (w) => put(w.file, w.text(w.file).replace("A gift arrives", "A gift comes"))], ["done", (w) => w.adds(answer(3, { seen: "run" }))], ["changed", (w) => w.adds(answer(3, { except: ["on paper"] }))], ["phone", (w) => w.phones({ [ANN.id]: { removed: 5 } })]];
  await each(between.flatMap(([why, change]) => ["holds", "fails"].map((doing) => [why, change, doing])), async ([why, change, doing]) => {
    const w = world(), p = w.press({ do: doing });
    let was;
    assert.deepEqual(await held(w, p, "begun", () => { change(w); was = w.left(); }), { is: "no", why });
    assert.deepEqual(w.left(), was);
    assert.deepEqual(w.did(p), { is: "no", why });
    w.end();
  });
});
test("one that stood still so long that another one finished it writes nothing more", async () => {
  await each(STEPS.fails.slice(0, 5), async (step) => {
    const w = world(), p = w.press({ do: "fails" });
    let was, said;
    const r = await held(w, p, step, (lock) => { fs.utimesSync(lock, new Date(Date.now() - 70000), new Date(Date.now() - 70000)); said = w.did(p); was = w.left(); });
    assert.equal(said.is, step === "begun" ? "never" : "in", step);
    assert.deepEqual(r, said, step);
    assert.deepEqual(w.left(), was, step);
    assert.deepEqual([w.notes().length, w.lines("told.jsonl").length], step === "begun" ? [0, 0] : [1, 1], step);
    w.end();
  });
});

// --- at the same moment ---

const ROUNDS = Number(process.env.ROUNDS ?? 30);
test(`${ROUNDS} rounds: one criterion from two phones: one counts, and the other hears that it's done`, async () => {
  const w = world(), seen = {};
  for (let i = 0; i < ROUNDS; i++) {
    w.reviews(answer(3, { except: LEFT }));
    put(w.card, cardText());
    fs.rmSync(`${w.ws}/decisions/told.jsonl`, { force: true });
    const press = [w.press({ do: "holds" }), w.press({ do: "fails", phone: BEN.id })], r = await Promise.all([w.signs(press[i % 2]), wait((i % 6) * 10).then(() => w.signs(press[1 - (i % 2)]))]);
    const won = r.findIndex((x) => x.j.is === "in"), it = press[won === 0 ? i % 2 : 1 - (i % 2)];
    assert.deepEqual(r[1 - won].j, { is: "no", why: "done" });
    assert.deepEqual([w.lines("reviews.jsonl").length, w.lines("reviews.jsonl").at(-1).n], [2, it.n]);
    assert.deepEqual([w.notes().length, w.lines("told.jsonl").length], it === press[1] ? [1, 1] : [0, 0]);
    seen[r[won].j.do] = (seen[r[won].j.do] ?? 0) + 1;
  }
  assert.equal(fs.readdirSync(`${w.ws}/decisions`).concat(fs.readdirSync(`${w.ws}/tasks`)).filter((n) => /lock|tmp/.test(n)).length, 0);
  w.end();
});
test("two criteria from two phones: both count, with both notes", async () => {
  await each(Array(8).fill(0), async () => {
    const w = world();
    w.adds(answer(2, { except: ["by eye"] }));
    const r = await Promise.all([w.signs(w.press({ do: "fails", n: 3 })), w.signs(w.press({ do: "fails", n: 2, phone: BEN.id, said: "no name" }))]);
    assert.deepEqual(r.map((x) => x.j.is), ["in", "in"]);
    assert.deepEqual([w.notes().length, w.lines("told.jsonl").length, w.lines("reviews.jsonl").filter((l) => l.n).length], [2, 2, 2]);
    assert.ok(!/\| review \|/.test(w.text(w.card)) && w.text(w.card).includes("| S1 | the gift | app | doing |"));
    w.end();
  }, 2);
});
test("an agent that ran it, in the same moment: whichever comes last stands, and nothing is half there", async () => {
  await each(Array(12).fill(0), async (_, i) => {
    const w = world(), p = w.press({ do: "fails" }), [r, a] = await Promise.all([w.signs(p), wait(i * 12).then(() => w.start(["spec", "review", ITEM, "3", "met", "--seen", "run", "--said", "I ran it."]))]);
    assert.ok(a.j.ok, JSON.stringify(a.j));
    const mine = w.lines("reviews.jsonl").filter((l) => l.n).length;
    assert.deepEqual([r.j.is, r.j.why ?? null, mine, w.notes().length, w.lines("told.jsonl").length], r.j.is === "in" ? ["in", null, 1, 1, 1] : ["no", "done", 0, 0, 0]);
    w.end();
  }, 2);
});
