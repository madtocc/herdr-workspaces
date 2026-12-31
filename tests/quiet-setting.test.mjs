// The switch for quiet helpers: Settings > Agents, and "quiet-helpers" in ~/.herdr/settings.jsonc (settingsfacts.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";
import { FEATURES, parseSettings, starter, withQuietHelpers } from "../mods/ws-switcher/settingsfacts.js";

const FILE = "~/.herdr/settings.jsonc", page = (text) => open("ws-settings", { state: { keep: true, files: text === undefined ? {} : { [FILE]: text } }, props: { section: "agents" } });

test("it's on until the file says false, also when the file can't be read", () => {
  for (const text of [null, "", "{}", '{ "quiet-helpers": true }', '{ "quiet-helpers": "no" }', "{ broken"]) assert.equal(parseSettings(text).quietHelpers, true, String(text));
  assert.equal(parseSettings('{ "quiet-helpers": false }').quietHelpers, false);
});

test("only its own value changes in the file, comments and all else stay", () => {
  const text = `{\n  // mine\n  "tabs": "all", // all of them\n  "features": { "board": false },\n}\n`, off = withQuietHelpers(text, false);
  assert.ok(off.includes("// mine") && off.includes("// all of them") && /\/\/ Quiet helpers: tells the agent/.test(off));
  assert.deepEqual([parseSettings(off).quietHelpers, parseSettings(off).tabs, parseSettings(off).features.board], [false, "all", false]);
  assert.equal(withQuietHelpers(off, true), off.replace('"quiet-helpers": false', '"quiet-helpers": true'));
  assert.equal(parseSettings(withQuietHelpers(null, false)).quietHelpers, false);
  assert.equal(withQuietHelpers("{ broken", false), null);
  assert.equal(withQuietHelpers('{ "quiet-helpers": { "a": 1 } }', false), null);
  assert.ok(FEATURES.length && !starter().includes("quiet-helpers"), "a new file has it once it's changed");
});

test("Settings > Agents has the switch, on; a press turns it off in the file, another one on again", async () => {
  const s = await page('{\n  // mine\n  "tabs": "all"\n}\n');
  assert.ok(s.has("Quiet helpers") && s.has("Tells the agent that started a helper when it has done nothing for 20 minutes, and you when that didn't help."));
  await s.press("wsx-s-quiet-switch");
  assert.equal(parseSettings(s.file(FILE)).quietHelpers, false);
  assert.ok(s.file(FILE).includes("// mine"));
  assert.equal(s.shared("workspaces.settings").quietHelpers, false);
  await s.press("wsx-s-quiet-switch");
  assert.equal(parseSettings(s.file(FILE)).quietHelpers, true);
});

test("a settings file that isn't valid isn't written, and the switch can't be pressed", async () => {
  const s = await page("{ broken");
  await assert.rejects(s.press("wsx-s-quiet-switch"));
  assert.equal(s.file(FILE), "{ broken");
});
