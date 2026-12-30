// An automation switched on or off in its text, by the one rule of the Automations screen and a phone: only its own line changes.
import test from "node:test";
import assert from "node:assert/strict";
import { onIn, switched } from "../mods/ws-switcher/autofacts.js";

const FILE = "---\nwhen: daily 02:00 # at night\ncheck: |\n  test -n \"$X\"\n\n  echo ok\nnote: \"a: b\"\n---\n\nLook at it\n";
test("one of the workspace's own: its enabled line, and every other line as it was", () => {
  const off = switched(FILE, { on: false });
  assert.equal(off, FILE.replace("\n---\n\nLook", "\nenabled: false\n---\n\nLook"));
  assert.deepEqual([onIn(FILE), onIn(off), switched(off, { on: true })], [true, false, FILE]);
  assert.equal(onIn("---\nenabled: \"No\"\n---\n"), false);
  const cr = FILE.replace(/\n/g, "\r\n");
  assert.equal(switched(cr, { on: false }), off.replace(/\n/g, "\r\n"));
});
test("one that every workspace has: the off line, for this workspace alone", () => {
  const all = ["acme", "blog", "shop"], every = true, off = switched(FILE, { on: false, ws: "blog", every, all });
  assert.deepEqual(all.map((ws) => onIn(off, { ws, every })), [true, false, true]);
  assert.equal(switched(off, { on: true, ws: "blog", every, all }), FILE);
  const nowhere = switched(FILE, { on: false, every }), alone = switched(nowhere, { on: true, ws: "blog", every, all });
  assert.deepEqual([all.map((ws) => onIn(nowhere, { ws, every })), all.map((ws) => onIn(alone, { ws, every }))], [[false, false, false], [false, true, false]]);
});
