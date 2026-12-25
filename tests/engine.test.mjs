// Where Herdr's engine differs from Node, the stand-in follows the engine. The answers here were read in Herdr 0.1.21: a
// mod that asked for each of them, in its window.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { open } from "../scripts/drive.mjs";

// What a mod gets for each expression: its value as JSON, or "threw …".
async function asked(list) {
  const dir = mkdtempSync(join(tmpdir(), "engine-test-")), mod = join(dir, "mods/try");
  after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(mod, { recursive: true });
  writeFileSync(join(mod, "main.js"), `import { View, div } from "gpui-kit";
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
