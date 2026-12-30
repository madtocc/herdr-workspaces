// Settings > Phone, "What phones did": what a phone did with an automation, and the very text that a yes was for.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { open } from "../scripts/drive.mjs";
import { allowedText, kept, thingWords } from "../mods/ws-settings/phonelists.js";

const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const script = "set -e\nfind old -mtime +7 -delete\necho safe\u202e", check = "test -d old";
const NOW = Date.parse("2026-12-20T10:00:00Z"), one = (n, how, more = {}) => ({ at: NOW - n * 60000, phone: "p0123456789", name: "Sam's iPhone", what: "auto", ws: "acme", place: "Acme", on: "clean-up", how, n: String(n), ...more });

test("each of them has its sentence, and one that's unsure says so", () => {
  assert.deepEqual(["on", "off", "cancel", "stop", "allow-check", "allow-script", "allow-both", "brew"].map((how) => thingWords(one(1, how), "Face ID")),
    ["Turned clean-up on", "Turned clean-up off", "Cancelled a run of clean-up", "Stopped a run of clean-up", "Allowed clean-up's check", "Allowed clean-up's script", "Allowed clean-up's check and script", null]);
  assert.equal(thingWords(one(1, "allow-both", { unsure: true }), "Face ID"), "May have allowed clean-up's check and script");
  assert.equal(thingWords(one(1, "off", { unsure: true }), "Face ID"), "May have turned clean-up off");
});
test("a sign that can't be seen stands there as its number, and a very long text says where the rest is", () => {
  assert.deepEqual(allowedText("a\u200bb\tc\n", "x"), { text: "a⟨200B⟩b\tc\n", more: null });
  const long = allowedText("y".repeat(20000), "abc");
  assert.deepEqual([long.text.length, long.more.endsWith("/allowed/abc.txt")], [12000, true]);
});
test("Show what was allowed: both texts under their line, once more hides them, and one that's gone says so", async () => {
  const dir = "~/.herdr/phone", things = [one(1, "allow-both", { kept: [sha(check), sha(script)] }), one(2, "allow-script", { kept: [sha("gone")] }), one(3, "off", { kept: [sha("x")] }), one(4, "allow-both", { kept: ["../../x", sha(script)] })];
  assert.equal(kept(JSON.stringify({ v: 1, things, stretches: [] })).things.length, 4);
  const s = await open("ws-settings", { state: { keep: true, now: NOW, shared: { "workspaces.settings": { experimental: { phone: true } } }, files: {
    "~/.herdr/settings.jsonc": '{ "experimental": { "phone": true } }',
    [`${dir}/switch`]: "on\n", [`${dir}/phones.json`]: JSON.stringify({ v: 1, phones: [{ id: "p0123456789", name: "Sam's iPhone", kind: "ios", confirmed: true, added: NOW - 9e6 }] }), [`${dir}/did.json`]: JSON.stringify({ v: 1, list: [] }),
    [`${dir}/looked.json`]: JSON.stringify({ v: 1, things, stretches: [] }), [`${dir}/allowed/${sha(check)}.txt`]: check, [`${dir}/allowed/${sha(script)}.txt`]: script,
  } } });
  await s.press("st-s-phone");
  await s.wait(1500);
  await s.press("wsx-ph-did");
  const links = () => s.controls.filter((c) => c.id.endsWith("-allowed")).map((c) => c.id);
  assert.equal(links().length, 2, "only where there is a text, and never by a path");
  assert.ok(s.has("Allowed clean-up's check and script") && !s.has("find old"));
  await s.press(links()[0]);
  assert.ok(s.has("test -d old") && s.has("find old -mtime +7 -delete") && s.has("echo safe⟨202E⟩") && s.has("Hide what was allowed"));
  await s.press(links()[1]);
  assert.ok(s.has("This text isn't there any more.") && !s.has("find old"), "one line's at a time");
  await s.press(links()[1]);
  assert.ok(!s.has("This text isn't there any more."));
});
