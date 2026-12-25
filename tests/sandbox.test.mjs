// What `sandbox.sh drive` does before there's a window (a window needs Herdr, which CI hasn't): it refuses without one,
// and what it puts into the sandbox's copies of the mods changes only where they import Herdr's modules from.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { bundle } from "../scripts/drive/sandbox.mjs";
import { Driver, patched } from "../scripts/drive/window.mjs";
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
// A made-up sandbox, programs that only write down what they're told, and somebody's own files beside it.
function made(f) {
  const dir = mkdtempSync("/tmp/sbx-"), box = join(dir, "box"), out = join(dir, "elsewhere"), told = join(dir, "told"), live = join(dir, "cfg/herdr-app");
  const put = (p, t) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, t); };
  try {
    for (const p of ["herdr-app", "hc"]) { put(join(dir, p), `#!/bin/sh\n[ "$1" = status ] || echo "${p} $*" >>'${told}'\n`); chmodSync(join(dir, p), 0o755); }
    put(join(live, "mods/ws-notes/main.js"), "live"); put(join(live, "keys.json"), "{}");
    const run = (args, at = box) => spawnSync("sh", [join(ROOT, "scripts/sandbox.sh"), ...args], { encoding: "utf8", timeout: 20000, env: { PATH: `${dir}:${process.env.PATH}`, HOME: join(dir, "me"), XDG_CONFIG_HOME: join(dir, "cfg"), CLAUDECODE: "1", HC_TERMINAL_ID: "t1", HERDR_WS_SANDBOX: at } });
    const files = (d) => readdirSync(d, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => { const p = join(e.parentPath ?? e.path, e.name); return `${p}: ${readFileSync(p, "utf8")}`; }).sort();
    f({ dir, box, out, told, live, put, run, files });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const COMMANDS = [["up"], ["sync"], ["drive", "ws-notes"], ["drive", "--fresh", "ws-notes"], ["long"], ["long", "--undo"], ["app", "do", "app.quit"], ["run", "true"], ["quit"], ["down"]];
test("a sandbox with a link that leads out is refused before anything is written, deleted or told to Herdr", () => made(({ box, out, told, put, run, files }) => {
  for (const f of ["shared.json", "data/a.json", "runner/switch", "x/main.js", "acme/workspace.jsonc", ".herdr/runner/switch", "live/a"]) put(join(out, f), "mine");
  const was = files(out);
  for (const at of ["home", "home/.config/herdr-app", "home/.config/herdr-app/mods", "home/.config/herdr-app/keys.json", "home/.herdr", "home/.herdr/workspaces", "home/work", "drive", "remotes"]) {
    rmSync(box, { recursive: true, force: true });
    const to = join(box, at);
    put(join(box, "owner"), "t1 in ".concat(ROOT.replace(/\/$/, ""), "\n")); put(join(box, "long.made"), `${join(box, "x")}\n`);
    mkdirSync(dirname(to), { recursive: true });
    symlinkSync(at.endsWith(".json") ? join(out, "shared.json") : out, to);
    // (every command for the app folder; for the rest, the three that delete)
    for (const args of at === "home/.config/herdr-app" ? COMMANDS : [["up"], ["drive", "--fresh", "ws-notes"], ["down"]]) {
      const r = run(args);
      assert.equal(r.status, 1, `${at}: ${args.join(" ")}`);
      assert.match(r.stderr, /leads out of the sandbox, to .*: nothing was changed/, `${at}: ${args.join(" ")}`);
      assert.deepEqual([files(out), existsSync(told)], [was, false], `${at}: ${args.join(" ")}`);
    }
  }
}));
test("a folder that isn't a sandbox is neither filled nor taken away", () => made(({ dir, out, told, put, run, files }) => {
  put(join(out, "thesis.txt"), "mine");
  symlinkSync(join(dir, "nowhere"), join(dir, "dangling"));
  for (const at of [out, `${dir}/x/../elsewhere`, "box", join(dir, "dangling"), "/"]) for (const args of [["up"], ["down"]]) assert.match(run(args, at).stderr, /nothing was changed/, `${at}: ${args[0]}`);
  assert.deepEqual([files(out).length, existsSync(told)], [1, false]);
}));
test("a link among your own mods comes into the sandbox as what it leads to", () => made(({ dir, box, live, put, run }) => {
  put(join(dir, "dev/main.js"), "dev"); symlinkSync(join(dir, "dev"), join(live, "mods/mine"));
  assert.equal(run(["sync"]).status, 0);
  const at = join(box, "home/.config/herdr-app/mods/mine");
  assert.ok(readFileSync(join(at, "main.js"), "utf8") === "dev" && !lstatSync(at).isSymbolicLink());
  assert.equal(run(["down"]).status, 0);
  assert.deepEqual([existsSync(box), existsSync(join(dir, "dev/main.js"))], [false, true]);
}));
test("in the window, a dialog an earlier run left open goes unnoted, and one a step closes is noted", async () => {
  const d = new Driver({ home: "~", real: "~", programs: {} }), closed = [], left = (id) => { d.views = [{ mod: "ws-notes", tree: {}, overlay: { id, kind: "dialog" } }]; };
  d.H = { closeOverlay: (id) => { closed.push(id); }, setShared() {}, shared: () => null, spaces: () => [], run() {} };
  left("o1");
  await d.open({ mod: "ws-notes", props: null }, { sleep: async () => {} });
  assert.deepEqual([closed, d.asks, d.views], [["o1"], [], []]);
  left("o2");
  d.closeOverlay("o2");
  assert.deepEqual([closed, d.asks.map((a) => a.text)], [["o1", "o2"], ["ws-notes (dialog)"]]);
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
