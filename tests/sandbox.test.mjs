// What `sandbox.sh drive` does before there's a window (a window needs Herdr, which CI hasn't): it refuses without one,
// and what it puts into the sandbox's copies of the mods changes only where they import Herdr's modules from.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { bundle } from "../scripts/drive/sandbox.mjs";
import { patched } from "../scripts/drive/window.mjs";
import { modsIn } from "../scripts/drive.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

test("with no sandbox up it says so, exits 1 and makes nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "sandbox-test-"));
  try {
    writeFileSync(join(dir, "herdr-app"), "#!/bin/sh\nexit 1\n");
    chmodSync(join(dir, "herdr-app"), 0o755);
    const r = spawnSync("sh", [join(ROOT, "scripts/sandbox.sh"), "drive", "ws-notes"], { encoding: "utf8", env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, HERDR_WS_SANDBOX: join(dir, "box") } });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /it isn't up, so there's no window to drive/);
    assert.equal(existsSync(join(dir, "box")), false);
  } finally { rmSync(dir, { recursive: true }); }
});
test("two agents never meet in one sandbox: each has its own name, and is refused in the other's", () => {
  const dir = mkdtempSync("/tmp/sbx-"), box = join(dir, "box");
  try {
    writeFileSync(join(dir, "herdr-app"), "#!/bin/sh\nexit 0\n"); // a window that's always there
    writeFileSync(join(dir, "hc"), "#!/bin/sh\nexit 0\n");
    for (const f of ["herdr-app", "hc"]) chmodSync(join(dir, f), 0o755);
    const run = (terminal, args, at = box) => spawnSync("sh", [join(ROOT, "scripts/sandbox.sh"), ...args], { encoding: "utf8", env: { PATH: `${dir}:${process.env.PATH}`, HOME: dir, CLAUDECODE: "1", HC_TERMINAL_ID: terminal, ...(at ? { HERDR_WS_SANDBOX: at } : {}) } });
    const where = (t) => run(t, ["run", "sh", "-c", 'echo "$HOME"'], null).stdout.trim();
    assert.match(where("t1"), /^\/tmp\/herdr-ws-sandbox-[0-9a-f]{1,8}\/home$/);
    assert.equal(where("t1"), where("t1"));
    assert.notEqual(where("t1"), where("t2"));
    const up = run("t1", ["up"]);
    assert.equal(up.status, 0, up.stderr);
    for (const cmd of [["up"], ["sync"], ["drive", "ws-notes"], ["quit"], ["long"], ["down"]]) {
      const r = run("t2", cmd);
      assert.equal(r.status, 1, cmd[0]);
      assert.match(r.stderr, /is another agent's \(t1 in /, cmd[0]);
    }
    assert.ok(existsSync(join(box, "home/.herdr/workspaces/acme/tasks/acm-1.md")));
    assert.equal(run("t1", ["down"]).status, 0);
    assert.equal(existsSync(box), false);
  } finally { rmSync(dir, { recursive: true }); }
});
test("a driven copy differs from the mod only in its imports of Herdr's modules, line for line", () => {
  let files = 0;
  for (const m of modsIn()) for (const f of readdirSync(join(ROOT, "mods", m)).filter((x) => x.endsWith(".js"))) {
    const was = readFileSync(join(ROOT, "mods", m, f), "utf8"), now = patched(was), a = was.split("\n"), b = now.split("\n");
    assert.equal(a.length, b.length, `${m}/${f}`);
    for (const [i, l] of a.entries()) if (l !== b[i]) assert.match(l, /from\s*"(gpui-kit|gpui-base|herdr|fs\/promises)"/, `${m}/${f}:${i + 1}`);
    assert.doesNotMatch(now, /^\s*(import|export)\b[^;"']*from\s*"(gpui-kit|gpui-base|herdr|fs\/promises)"/m, `${m}/${f}`);
    if (was !== now) files++;
  }
  assert.ok(files > 50, `only ${files} files import Herdr's modules`);
});
test("the driver that goes into the window is one file that parses", () => {
  new vm.Script(bundle({ home: "~", stamp: "x" }).replace(/^export /gm, ""));
});
