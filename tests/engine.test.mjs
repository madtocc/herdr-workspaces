// Where Herdr's engine differs from Node, the stand-in follows the engine. The answers here were read in Herdr 0.1.21: a
// mod that asked for each of them, in its window.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { open } from "../scripts/drive.mjs";
import { answer } from "../scripts/drive/programs.mjs";

// What a mod gets for each expression: its value as JSON, or "threw …".
async function asked(list) {
  const dir = mkdtempSync(join(tmpdir(), "engine-test-")), mod = join(dir, "mods/try");
  after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(mod, { recursive: true });
  writeFileSync(join(mod, "main.js"), `import { View, div, PathBuilder } from "gpui-kit";
import * as fs from "fs/promises";
import { exec, home, appHome, readTextFile, writeTextFile, watchFolder, setShared } from "herdr";
export default class Try extends View {
  init(_p, cx) { cx.spawn(async () => { const out = []; for (const f of [${list.map((x) => `async () => (${x})`).join(", ")}]) try { out.push(JSON.stringify(await f()) ?? "undefined"); } catch (e) { out.push("threw " + e.message); } setShared("out", out); }); }
  render() { return div(); }
}\n`);
  const files = { "~/seed.txt": "seed", "~/work/": null, "~/big.txt": "x".repeat(1048577) };
  const s = await open("try", { mods: join(dir, "mods"), state: { files } }), out = s.shared("out");
  s.close();
  return out;
}
const table = async (rows) => { const got = await asked(rows.map(([x]) => x)); rows.forEach(([x, want], i) => (want instanceof RegExp ? assert.match(got[i], want, x) : assert.equal(got[i], want, x))); };

test("Herdr's own two file calls know no ~, take any absolute path, and stop at 1 MiB", () => table([
  ["readTextFile(`${home()}/seed.txt`)", '"seed"'],
  ['readTextFile("~/seed.txt")', "null"],
  ['readTextFile("seed.txt")', "null"],
  ["readTextFile(`${home()}/work`)", "threw `herdr.readTextFile`: Not a regular file"],
  ["readTextFile(`${home()}/big.txt`)", "threw `herdr.readTextFile`: Text file exceeds 1 MiB"],
  ["writeTextFile(`${home()}/a/b/new.txt`, \"x\", null)", "null"],
  ['writeTextFile("~/x.txt", "x", null)', "threw `herdr.writeTextFile`: Read-only file system (os error 30)"],
  ['writeTextFile("x.txt", "x", null)', "threw `herdr.writeTextFile`: Read-only file system (os error 30)"],
  ["writeTextFile(`${home()}/over.txt`, \"x\".repeat(1048577), null)", "threw `herdr.writeTextFile`: Text file exceeds 1 MiB"],
  ["writeTextFile(`${home()}/seed.txt`, \"y\", null)", /^threw `herdr\.writeTextFile`: The file changed outside Herdr/],
]));
test("fs reads in the home and writes in the app's folder only, and makes no parents by itself", () => table([
  ['fs.exists("~/seed.txt")', "false"],
  ["fs.exists(`${home()}/seed.txt`)", "true"],
  ['fs.readdir("~/work")', "threw cannot list `~/work`: No such file or directory (os error 2)"],
  ['fs.exists("/etc/hosts")', /^threw `\/etc\/hosts` is outside every granted read root/],
  ["fs.writeFile(`${home()}/.herdr/x.txt`, \"x\")", /^threw `.*\/\.herdr\/x\.txt` is outside every granted write root/],
  ["fs.mkdir(`${home()}/.herdr/y`, { recursive: true })", /outside every granted write root/],
  ["fs.unlink(`${home()}/seed.txt`)", /outside every granted write root/],
  ["fs.writeFile(`${appHome()}/w.txt`, \"x\")", "undefined"],
  ["fs.writeFile(`${appHome()}/zz/w.txt`, \"x\")", "threw cannot write `zz/w.txt`: No such file or directory (os error 2)"],
  ["fs.mkdir(`${appHome()}/n1/n2`)", "threw cannot create `n1/n2`: No such file or directory (os error 2)"],
  ["fs.mkdir(`${appHome()}/n1/n2`, { recursive: true })", "undefined"],
  ["fs.mkdir(`${appHome()}/n1`)", "threw cannot create `n1`: File exists (os error 17)"],
]));
test("a program doesn't start in a folder that isn't there, nor in one that says ~, and a folder that isn't there isn't watched", () => table([
  ['exec("pwd", [], { cwd: "~/work" })', "threw `herdr.exec`: cannot run pwd: No such file or directory (os error 2)"],
  ['exec("pwd", [], { cwd: "/nope" })', "threw `herdr.exec`: cannot run pwd: No such file or directory (os error 2)"],
  ["exec(\"test\", [\"-d\", \"~/work\"]).then((r) => r.code)", "1"],
  ["watchFolder(`${home()}/none`)", /^threw `herdr\.watchFolder`: .*No such file or directory/],
]));
test("a program starts in /tmp and in another machine's folder, and --state's answer comes before the look at the folder", async () => {
  const dir = mkdtempSync(join(tmpdir(), "engine-test-"));
  try {
    mkdirSync(join(dir, "mods/try"), { recursive: true });
    writeFileSync(join(dir, "mods/try/main.js"), `import { View, div } from "gpui-kit"; import { exec, setShared } from "herdr";
export default class Try extends View { init(_p, cx) { cx.spawn(async () => { const out = []; for (const [c, o] of [["sh", { cwd: "/tmp" }], ["claude", { cwd: "/tmp" }], ["claude", { cwd: "/srv/app", on: "vps" }], ["claude", { cwd: "/nope" }], ["claude", { cwd: "~/x" }], ["pwd", { cwd: "/nope" }], ["pwd", { cwd: "~/x" }]]) try { out.push((await exec(c, c === "sh" ? ["-c", "pwd"] : [], o)).stdout.trim()); } catch { out.push(null); } setShared("out", out); }); } render() { return div(); } }\n`);
    const s = await open("try", { mods: join(dir, "mods"), state: { programs: { claude: "hi" } } });
    assert.deepEqual(s.shared("out"), ["/tmp", "hi", "hi", "hi", "hi", null, null]);
    assert.match(s.asked("exec", "claude").at(-1).note, /Herdr can't start it in "~\/x"/);
    s.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("no way of building code at run time is there, and Node's own is as it was for everybody else", async () => {
  const kinds = ["() => {}", "async () => {}", "function* () {}", "async function* () {}"];
  await table([...kinds.map((f) => [`(${f}).constructor("return typeof process")()`, "threw `Function` is not available in Herdr: a mod can't build code at run time"]), ["(() => {}).constructor === Function && (() => {}) instanceof Function", "true"]]);
  assert.equal((() => {}).constructor("return 7")(), 7);
});
test("numbers, dates and the order of words have no language", async () => {
  const was = [(12345).toLocaleString("en-US"), ["b", "a", "B"].sort((a, b) => a.localeCompare(b)).join("")];
  await table([
    ['(12345).toLocaleString("en-US")', '"12345"'],
    ["(1234567.891).toLocaleString()", '"1234567.891"'],
    ['new Date(2026, 0, 14, 9, 5, 7).toLocaleDateString("en-GB", { weekday: "short" })', '"01/14/2026"'],
    ['new Date(2026, 11, 3, 15, 4, 5).toLocaleString("de-DE")', '"12/03/2026, 03:04:05 PM"'],
    ["new Date(2026, 11, 3, 0, 4, 5).toLocaleTimeString()", '"12:04:05 AM"'],
    ["new Date(NaN).toLocaleDateString()", '"Invalid Date"'],
    ["/^Wed Jan 14 2026 09:05:07 GMT[+-]\\d{4}$/.test(new Date(2026, 0, 14, 9, 5, 7).toString())", "true"],
    ['["b", "a", "B", "A", "é", "e", "10", "9", "_"].sort((a, b) => a.localeCompare(b)).join("")', '"109AB_abeé"'],
  ]);
  // Only a mod's own: this test's, and the package's commands Node runs, keep Node's.
  assert.deepEqual([(12345).toLocaleString("en-US"), ["b", "a", "B"].sort((a, b) => a.localeCompare(b)).join("")], was);
});
test("what the engine doesn't have isn't there", () => table([
  ["[typeof structuredClone, typeof TextDecoder, typeof TextEncoder, typeof AbortController, typeof Intl, typeof Headers, typeof Event].join()", '"undefined,undefined,undefined,undefined,undefined,undefined,undefined"'],
  ["[typeof URL, typeof atob, typeof queueMicrotask, typeof crypto.randomUUID, typeof Blob].join()", '"function,function,function,function,function"'],
]));

// What a program answers, asked as a mod asks it.
const said = async (list, state) => {
  const s = await open("ws-notes", { state }), h = s.host, out = [];
  for (const [cmd, ...args] of list) out.push(await h.als.run({ view: h.views[0], bg: false }, () => answer(h, cmd, args, { cwd: `${h.home}/work/acme/api`, on: null, env: {} })));
  out.home = h.home;
  s.close();
  return out;
};
test("hc answers in its own shapes: a gone terminal is 3, ls has its terminals inside, options may come first", async () => {
  const [ls, gone, get, read, killed, run] = await said([["hc", "ls", "--json"], ["hc", "get", "t99", "--json"], ["hc", "get", "--json", "--", "t1"], ["hc", "read", "--lines", "0", "--", "t1"], ["hc", "kill", "t99"], ["hc", "run", "--json", "--bg", "--name", "tests", "--cwd", "/tmp", "sleep", "9"]]);
  const all = JSON.parse(ls.stdout);
  assert.deepEqual(Object.keys(all), ["hidden_finished", "terminals"]);
  assert.equal(all.terminals[0].address, "t1");
  assert.deepEqual([gone.code, gone.stdout, JSON.parse(gone.stderr).error.kind], [3, "", "not_found"]);
  const t = JSON.parse(get.stdout);
  assert.deepEqual([t.address, t.state, typeof t.created_ms, typeof t.status.state, typeof t.foreground.name], ["t1", "live", "number", "string", "string"]);
  assert.ok(read.code === 0 && read.stdout.length);
  assert.equal(killed.code, 3);
  assert.deepEqual([JSON.parse(run.stdout).name, JSON.parse(run.stdout).state], ["tests", "live"]);
});
test("gh finds a pull request by the branch it's given: its open one first, a fork's only by its owner", async () => {
  const pr = (number, headRefName, more = {}) => ({ number, headRefName, title: `#${number}`, ...more }), prs = [pr(3, "feat/a", { state: "CLOSED" }), pr(5, "feat/a"), pr(7, "feat/a", { state: "MERGED" }), pr(8, "feat/b", { state: "MERGED" }), pr(9, "feat/c", { isCrossRepository: true, headRepositoryOwner: { login: "ana" } }), pr(10, "main", { state: "MERGED" })];
  const view = (...what) => ["gh", "pr", "view", "--repo", "acme/api", "--json", "number", ...what];
  const r = await said([view("--", "feat/a"), view("feat/b"), view("--", "ana:feat/c"), view("--", "8"), view("--", "#8"), view("https://github.com/acme/api/pull/7"), view("--", "feat/c"), view("--", "nope"), view("--", "main"), view("--", "77"), ["gh", "pr", "list", "--repo", "acme/api", "--json", "number", "--", "feat/a"]], { keep: true, github: { user: "sam", repos: { "acme/api": { prs } } } });
  assert.deepEqual(r.slice(0, 6).map((x) => JSON.parse(x.stdout).number), [5, 8, 9, 8, 8, 7]);
  assert.deepEqual(r.slice(6, 9).map((x) => [x.code, x.stderr.trim()]), ["feat/c", "nope", "main"].map((b) => [1, `no pull requests found for branch "${b}"`]));
  assert.match(r[9].stderr, /Could not resolve to a PullRequest with the number of 77/);
  assert.deepEqual([r[10].code, r[10].stderr.trim()], [1, 'unknown argument "feat/a"; please quote all values that have spaces']);
});
test("a script's exec hands on what the program prints, also with a file to read", async () => {
  const r = await said([["sh", "-c", 'f=$1; shift; exec "$@" <"$f"', "sh", "/tmp/in.txt", "env", "A=1", "claude", "-p"], ["sh", "-c", 'exec cat <"$1"', "sh", "/tmp/in.txt"], ["sh", "-c", '(echo one; exit 4) >/tmp/out.txt; echo $?; cat /tmp/out.txt']], { keep: true, files: { "/tmp/in.txt": "hello\n" }, programs: { claude: { code: 2, stdout: "found it" } } });
  assert.deepEqual(r.map((x) => [x.code, x.stdout]), [[2, "found it"], [0, "hello\n"], [0, "4\none\n"]]);
});
test("origin says which branch is its default one", async () => {
  const [r] = await said([["git", "ls-remote", "--symref", "origin", "HEAD"]]);
  assert.match(r.stdout, /^ref: refs\/heads\/main\tHEAD\n[0-9a-f]{40}\tHEAD\n$/);
});
test("a package command ends where it says process.exit(), reads a file in pieces, and what the stand-in lacks is named", async () => {
  const dir = mkdtempSync(join(tmpdir(), "command-test-")), mod = join(dir, "mods/try");
  try {
    mkdirSync(mod, { recursive: true });
    writeFileSync(join(mod, "main.js"), 'import { View, div } from "gpui-kit";\nexport default class Try extends View { render() { return div(); } }\n');
    writeFileSync(join(mod, "cli.js"), `import fs from "node:fs";
const what = process.argv[2];
try {
  if (what === "exit") { console.error("refused"); process.exit(3); }
  if (what === "read") { const fd = fs.openSync(process.argv[3], "r"), b = Buffer.alloc(4), n = fs.readSync(fd, b, 0, 4, 2); console.log(n, b.toString("utf8", 0, n), fs.fstatSync(fd).size, fs.fstatSync(0).isFIFO()); fs.closeSync(fd); }
  if (what === "lacks") fs.watchFile("x");
} catch (e) { console.error("caught " + e.message); process.exit(1); } finally { if (what === "exit") fs.writeFileSync(process.argv[3], "after"); }
`);
    const s = await open("try", { mods: join(dir, "mods"), state: { files: { "~/a.txt": "abcdefgh" } } }), h = s.host;
    const run = (...a) => h.als.run({ view: h.views[0], bg: false }, () => answer(h, "node", [`${h.app}/mods/try/cli.js`, ...a], { cwd: h.home, on: null, env: {} }));
    const exit = await run("exit", `${h.home}/a.txt`), read = await run("read", `${h.home}/a.txt`), lacks = await run("lacks");
    assert.deepEqual([exit.code, exit.stdout, exit.stderr, h.files.read(`${h.home}/a.txt`)], [3, "", "refused\n", "abcdefgh"]);
    assert.equal(read.stdout, "4 cdef 8 false\n");
    assert.match(lacks.note, /the stand-in can't do fs\.watchFile for a command/);
    s.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
// (These were read in Herdr's source, not asked in its window.)
test("a drawn shape is built and refused as Herdr does it, and window is there without an import", () => table([
  ['typeof PathBuilder.fill().move_to(0, 0).line_to("100%", 4).close().build()', '"object"'],
  ['typeof window.paint_path(PathBuilder.stroke(2).add_polygon([[0, 0], [4, 4]]).dash_array([2]).build(), "#000000").size_full', '"function"'],
  ["PathBuilder.fill().line_to(1)", "threw line_to expects at least 2 argument(s)"],
  ['PathBuilder.fill().move_to("4px", 0)', /^threw move_to coordinate must be a finite pixel number or percentage string/],
  ["PathBuilder.fill().dash_array([2])", "threw dash_array is only available on stroke paths"],
  ["PathBuilder.stroke(0)", "threw stroke width must be a finite positive number"],
  ['window.paint_path({}, "#000000")', "threw window.paint_path(path, background) expects a Path built by PathBuilder"],
]));
