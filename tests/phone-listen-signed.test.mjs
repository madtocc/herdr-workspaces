// What a phone signs to make a spec's episode, against the examples that the app has too.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { messageOf, partsOf, otherVersion } from "../mods/ws-switcher/actsigned.js";
import { verified, unbase64 } from "../mods/ws-switcher/signfacts.js";

const V = JSON.parse(fs.readFileSync(new URL("./listen-vectors.json", import.meta.url), "utf8"));

test("each good one is made, read back and verified, byte for byte", () => {
  for (const g of V.good) {
    const b = unbase64(g.text);
    assert.equal(b.toString("utf8"), g.utf8, g.name);
    assert.ok(messageOf(g.parts)?.equals(b), g.name);
    assert.deepEqual(partsOf(b), g.parts, g.name);
    assert.ok(verified(b, unbase64(g.sig), V.signKey), g.name);
  }
});
test("whatever isn't written exactly so is no message", () => {
  for (const b of V.bad) assert.equal(partsOf(unbase64(b.text)), null, b.name);
  assert.ok(otherVersion(unbase64(V.bad.find((b) => b.name === "another version").text)));
});
