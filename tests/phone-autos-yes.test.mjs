// What a phone does with an automation and its runs, with the real runner behind it: on and off, cancel, the page and the signed yes
// (phone-autos-yes-child.mjs, a process and a home for each, because the runner's stand-in for Herdr goes by HOME).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const CASES = {
  switch: "on and off: one line of its file, once, and the Mac has it within 2 s",
  both: "the Mac writes the file while it's switched, 120 times: nothing is lost",
  clash: "everything ends right behind the swap: the Mac's change is put back, and it never says that it's switched",
  cancel: "Cancel: one that waits its turn, and one that began meanwhile",
  page: "the page: what would run, whole, and nothing to allow by while something is hidden",
  allow: "a yes counts for the text that was shown, once, signed, and for nothing else",
  killed: "whatever ends in the middle, it never says that something is allowed that isn't",
};
for (const [name, what] of Object.entries(CASES)) test(what, { concurrency: true }, async () => {
  const home = fs.realpathSync(fs.mkdtempSync("/tmp/p6-yes."));
  try {
    const c = spawn(process.execPath, ["--no-warnings", "--import", here("../mods/ws-switcher/runner/register.js"), here("phone-autos-yes-child.mjs"), name], { env: { HOME: home, PATH: "/usr/bin:/bin", HERDR_APP_HOME: `${home}/.config/herdr-app` } });
    let out = "";
    for (const s of [c.stdout, c.stderr]) s.on("data", (d) => { out += d; });
    const t = setTimeout(() => c.kill(), 40000), code = await new Promise((r) => c.on("close", r));
    clearTimeout(t);
    assert.equal(code, 0, out);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
