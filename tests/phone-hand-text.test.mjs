// The text of a check by hand that a phone signs (signfacts.js): the bytes of `holds` and `fails`, that both sides make the same, what's
// nearly one, and that the words from before make and take the bytes they did.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { byHand, checkSum, messageOf, partsOf, questionSum, unbase64, verified } from "../mods/ws-switcher/signfacts.js";

const V = JSON.parse(fs.readFileSync(new URL("./phone-hand-vectors.json", import.meta.url), "utf8"));
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");

test("the sum of a criterion: its number, its words and what's left, each part by itself", () => {
  for (const { name, check, sum } of V.checks) assert.equal(checkSum(check), sum, name);
  assert.equal(new Set(V.checks.map((c) => c.sum)).size, V.checks.length);
  assert.equal(checkSum({ n: 3, text: "日", left: ["a", ""] }), sha("1:3\n3:日\n1:a\n0:\n"));
  // The two of the contract's example.
  assert.deepEqual(V.checks.slice(0, 2).map((c) => c.sum), ["e1dafeffa017a1c0d825845c630f3cdd6a06f90019c4862464c8d8f5bbc6a5ea", "cda697cf16aa0e2fba144e8e3afd4725885d984c1b0fb4fb0937b036aa43c33c"]);
  const one = V.checks[0].check;
  for (const o of [{ n: 4 }, { text: `${one.text} ` }, { left: [] }, { left: [...one.left, "x"] }, { text: `${one.text}${one.left[0]}`, left: [] }]) assert.notEqual(checkSum({ ...one, ...o }), V.checks[0].sum);
  assert.equal(questionSum({ text: "Q?", why: null, recommended: "B", options: [{ letter: "A", text: "日" }, { letter: "B", text: "" }] }), sha("2:Q?\n0:\n1:B\n1:A\n3:日\n1:B\n0:\n"));
});

test("holds and fails: the same bytes from the parts, and the parts from the bytes", () => {
  for (const m of V.good) {
    const b = unbase64(m.text);
    assert.equal(b.toString(), m.utf8, m.name);
    assert.ok(messageOf(m.parts).equals(b), m.name);
    assert.deepEqual(partsOf(b), m.parts, m.name);
    assert.ok(byHand(m.parts.do) && verified(b, unbase64(m.sig), V.signKey), m.name);
  }
  assert.match(V.good[2].utf8, /\nn [0-9a-f]{16}\ncheck 3 [0-9a-f]{64}\nsaid [A-Za-z0-9+/=]+\n$/);
});

test("what's nearly one is none", () => {
  for (const m of V.bad) assert.equal(partsOf(unbase64(m.text)), null, m.name);
  const [holds, , fails] = V.good.map((m) => m.parts);
  for (const [p, o] of [[holds, { check: null }], [holds, { check: undefined, text: "0".repeat(64) }], [holds, { check: { ...holds.check, n: "3" } }], [holds, { check: { ...holds.check, sum: "x" } }], [holds, { of: "decision" }], [fails, { said: undefined }], [fails, { said: " x" }], [fails, { said: "x".repeat(4001) }]]) assert.equal(messageOf({ ...p, ...o }), null, JSON.stringify(o));
  // Each byte changed, left out or put in: no message with that signature.
  for (const m of [V.good[0], V.good[2]]) {
    const b = unbase64(m.text), sig = unbase64(m.sig);
    for (let i = 0; i <= b.length; i++) for (const x of [i < b.length && Buffer.concat([b.subarray(0, i), Buffer.from([b[i] ^ 1]), b.subarray(i + 1)]), i < b.length && Buffer.concat([b.subarray(0, i), b.subarray(i + 1)]), Buffer.concat([b.subarray(0, i), Buffer.from("a"), b.subarray(i)])]) if (x && partsOf(x)) assert.ok(!verified(x, sig, V.signKey));
  }
});

test("accept, decline, changes and a round's answers: the bytes and the signatures of before", () => {
  assert.equal(V.before.good.length, 7);
  for (const m of V.before.good) {
    const b = unbase64(m.text);
    assert.ok(messageOf(m.parts).equals(b), m.name);
    assert.deepEqual(partsOf(b), m.parts, m.name);
    assert.ok(!byHand(m.parts.do) && verified(b, unbase64(m.sig), V.before.signKey), m.name);
  }
});
