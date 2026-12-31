// Whether an answer about run buttons has the very fields that the contract's example of that name has, each of the same kind, also in what's inside.
import assert from "node:assert/strict";
import fs from "node:fs";

const EX = JSON.parse(fs.readFileSync(new URL("./phone-buttons-examples.json", import.meta.url), "utf8"));
const kind = (v) => (v === null ? "null" : Array.isArray(v) ? "list" : typeof v);
// What may be missing or empty: it depends on the moment and not on the case.
const LOOSE = new Set(["branch", "code", "where", "lines", "run", "trees", "state"]);
function same(is, ex, at) {
  if (kind(is) === "null" || kind(ex) === "null") { if (/\.(place|folder|sum|seen)$/.test(at)) return; }
  assert.equal(kind(is), kind(ex), at);
  if (kind(is) !== "object") return;
  const keys = (o) => Object.keys(o).filter((k) => !LOOSE.has(k)).sort();
  assert.deepEqual(keys(is), keys(ex), at);
  for (const k of Object.keys(is)) if (k in ex) same(is[k], ex[k], `${at}.${k}`);
}
export function fits(name, is) {
  const ex = EX[name].answer.ok;
  same(is, ex, name);
  for (const k of ["is", "why", "step"]) assert.equal(is[k], ex[k], `${name} ${k}: ${JSON.stringify(is)}`);
  if (ex.buttons) assert.ok(is.buttons.every((b) => { const all = new Set(ex.buttons.flatMap(Object.keys)); return Object.keys(b).every((k) => all.has(k)); }) || !ex.buttons.length, name);
  return is;
}
