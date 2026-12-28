// A workspace's pause as the automations' runner keeps it: what doesn't start, what doesn't run late, and what goes on.
// Each case has a process and a home of its own (pause-engine-child.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const child = (arg) => {
  const home = mkdtempSync(join(tmpdir(), "pause-engine-"));
  try {
    const { HERDR_VAULT_DIR: _v, HC_TERMINAL_ID: _t, ...env } = process.env;
    return spawnSync(process.execPath, ["--no-warnings", "--import", here("../mods/ws-switcher/runner/register.js"), here("pause-engine-child.mjs"), arg],
      { env: { ...env, HOME: home, HERDR_APP_HOME: join(home, "app"), TZ: "Europe/Berlin" }, encoding: "utf8", timeout: 60000 });
  } finally { rmSync(home, { recursive: true, force: true, maxRetries: 5 }); }
};
const list = child("--list");
assert.equal(list.status, 0, list.stderr);
for (const name of JSON.parse(list.stdout)) test(name, () => { const r = child(name); assert.ok(r.status === 0 && /done\n$/.test(r.stdout), r.stderr || r.stdout || `it ended with ${r.signal ?? r.status}`); });
