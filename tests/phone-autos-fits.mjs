// Whether an answer about automations has the very fields that the contract's examples have, with values of a kind one of them has there.
import assert from "node:assert/strict";
import fs from "node:fs";

const EX = JSON.parse(fs.readFileSync(new URL("./phone-autos-examples.json", import.meta.url), "utf8"));
const kind = (v) => (v === null ? "null" : Array.isArray(v) ? "list" : typeof v);
const EITHER = /\.(next|model|effort|app|account|last|trouble|said|note|took|first|code|folder|opens|out|check|script|who|told|limit|added|seen|stop|ends|missing|at)$/; // null, or what an example has
export function fits(is, examples, at = "answer") {
  if (EITHER.test(at) && (is === null || examples.every((e) => e === null))) return;
  const kinds = new Set(examples.map(kind));
  assert.ok(kinds.has(kind(is)), `${at} is ${kind(is)}, the examples say ${[...kinds]}`);
  const same = examples.filter((e) => kind(e) === kind(is));
  if (kind(is) === "list") { const all = same.flat(); if (all.length) for (const [i, x] of is.entries()) fits(x, all, `${at}[${i}]`); }
  if (kind(is) === "object") { const keys = new Set(same.flatMap(Object.keys)); assert.deepEqual(Object.keys(is).filter((k) => !keys.has(k)), [], `${at}: a field nobody knows`); for (const k of same.map(Object.keys).reduce((a, b) => a.filter((x) => b.includes(x)))) assert.ok(k in is, `${at}.${k} is missing`); for (const k of Object.keys(is)) fits(is[k], same.filter((e) => k in e).map((e) => e[k]), `${at}.${k}`); }
}
export const like = (call, not = /-off|\.off/) => Object.entries(EX).filter(([n, x]) => n.startsWith(`${call}.`) && !not.test(n) && x.answer?.ok && typeof x.answer.ok === "object").map(([, x]) => x.answer.ok);
