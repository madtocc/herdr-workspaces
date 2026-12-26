// scripts/check-screens.mjs on a folder of small mods: what it presses, what it leaves, and how it says what broke.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const mod = (body) => `import { View, div } from "gpui-kit";\nimport { v_flex, Input, InputState } from "gpui-base";\nimport { openOverlay, props, agents } from "herdr";\nexport default class Small extends View {\n${body}\n}\n`;
const button = (id, doing) => `child(div().id("${id}").on_click(() => { ${doing} }).child("${id}"))`;
const MODS = {
  fine: `init() { this.name = InputState.new({}); this.name.on("change", () => {}); }\nrender() { return v_flex().child(Input.new(this.name)).${button("go", "this.n = 1;")}.child(div().id("off").disabled(true).on_click(() => { throw new Error("never"); }).child("Off")); }`,
  press: `render() { return v_flex().${button("fine", "this.n = 1;")}.${button("one", "gone();")}.${button("two", "gone();")}; }`,
  typed: `init() { this.name = InputState.new({}); this.name.on("change", () => { throw new Error("no such word"); }); }\nrender() { return Input.new(this.name); }`,
  dialog: `render() { return props()?.ask ? div().child(null) : v_flex().${button("ask", 'openOverlay({ mod: "dialog", props: { ask: true } });')}; }`,
  name: `render() { return div(); }`,
  data: `render() { return v_flex().children(agents().map((a) => div().child(a.nickname.trim()))); }`,
};

test("every folder of mods is drawn and pressed, and each thing that throws is one line", () => {
  const dir = mkdtempSync(join(tmpdir(), "screens-test-"));
  try {
    for (const [name, body] of Object.entries(MODS)) { mkdirSync(join(dir, "mods", name), { recursive: true }); writeFileSync(join(dir, "mods", name, "main.js"), mod(body).replace(/^/, name === "name" ? 'import { teleport,\n  home } from "herdr";\n' : "")); }
    const r = spawnSync(process.execPath, [fileURLToPath(new URL("../scripts/check-screens.mjs", import.meta.url)), "--mods", join(dir, "mods"), "--list"], { encoding: "utf8" });
    const said = r.stdout.split("\n").filter((l) => l.startsWith("check: "));
    assert.equal(r.status, 1, r.stderr);
    assert.deepEqual(said.map((l) => l.split(" threw")[0]), [
      "check: data, with the demo workspaces, as it opens: drawing it",
      'check: dialog, with the demo workspaces, press ask: drawing it',
      "check: name, with the demo workspaces, as it opens: loading it",
      'check: press, with the demo workspaces, press one: on_click on "one"',
      "check: typed, with the demo workspaces, press name: Input change",
    ]);
    assert.match(said[2], /mods\/name\/main\.js:1 imports teleport from "herdr", a name the stand-in doesn't have/);
    assert.match(said[3], /gone is not defined \(mods\/press\/main\.js:5\) \(and 3 more like it\) — see it: node scripts\/drive\.mjs press press one$/);
    assert.match(r.stdout, /fine \(demo\) off: switched off, not pressed/);
    assert.match(r.stdout, /fine \(empty\) go: pressed/);
  } finally { rmSync(dir, { recursive: true }); }
});
