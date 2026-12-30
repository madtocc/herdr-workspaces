// Whoever runs the automations takes a phone's ask, starts it, and says which run came of it (phone-autos-engine-child.mjs, in a process
// of its own, because the runner's stand-in for Herdr goes by HOME).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
test("a phone's Run now: the run that came of it, held, gone, in turn, and off", () => {
  const home = fs.realpathSync(fs.mkdtempSync("/tmp/p6-engine."));
  try {
    const r = spawnSync(process.execPath, ["--no-warnings", "--import", here("../mods/ws-switcher/runner/register.js"), here("phone-autos-engine-child.mjs")], { env: { HOME: home, PATH: "/usr/bin:/bin", HERDR_APP_HOME: `${home}/.config/herdr-app` }, encoding: "utf8", timeout: 15000 });
    assert.equal(r.status, 0, `${r.stderr}${r.stdout}`);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
