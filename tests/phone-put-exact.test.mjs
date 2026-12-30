// put.js, `exact`: the new text and the file change places in one step, and what comes out is looked at, so a change that somebody else
// made at that very moment is never lost. The moments that can't be hit from outside are written into the little program that swaps.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { SWAP, put, sweep } from "../mods/ws-switcher/phone/put.js";

const ME = new URL("../mods/ws-switcher/phone/put.js", import.meta.url).href, CODE = SWAP.code, PERL = SWAP.perl;
const FIRST = "# compared\n", THEN = "# swapped\n"; // right before the first swap, and right behind it
const WRITES = (t) => `{ open(my $h, ">", "$at.mac"); print $h "${t}"; close($h); rename("$at.mac", $at); }\n`;
const dir = () => { const d = fs.realpathSync(fs.mkdtempSync("/tmp/p6-exact.")); return { d, file: `${d}/a.md`, end: () => fs.rmSync(d, { recursive: true, force: true }) }; };
const text = (f) => fs.readFileSync(f, "utf8"), left = (d) => fs.readdirSync(d).filter((n) => n !== "a.md");
const on = (t) => `${t.replace(/ on$/, "")} on`;
const within = async (fn, code = CODE, perl = PERL) => { const x = dir(); Object.assign(SWAP, { code, perl }); try { fs.writeFileSync(x.file, "one", { mode: 0o640 }); await fn(x); } finally { Object.assign(SWAP, { code: CODE, perl: PERL }); x.end(); } };
const at = (mark, what) => { assert.equal(CODE.split(mark).length, 2, mark); return CODE.replace(mark, () => mark + what); };

test("the text is in, with the file's mode, through a link, and nothing is left beside it", () => within(async ({ d, file }) => {
  assert.deepEqual([await put(file, on, { exact: true }), text(file), fs.statSync(file).mode & 0o777, left(d)], [{ is: "in", text: "one on" }, "one on", 0o640, []]);
  fs.symlinkSync("a.md", `${d}/link`);
  assert.deepEqual([(await put(`${d}/link`, () => "two é", { exact: true })).is, text(file), fs.lstatSync(`${d}/link`).isSymbolicLink(), left(d)], ["in", "two é", true, ["link"]]);
}));
test("a change of the Mac's between the compare and the swap: the switch is made again on that text", async () => {
  const once = `if (!-e "$at.did") { open(my $o, ">", "$at.did"); close($o); ${WRITES("mac").trim()} }\n`, seen = [];
  await within(async ({ d, file }) => {
    const r = await put(file, (t) => { seen.push(t); return on(t); }, { exact: true });
    assert.deepEqual([r, text(file), seen, left(d)], [{ is: "in", text: "mac on" }, "mac on", ["one", "mac"], ["a.md.did"]]);
  }, at(FIRST, once));
});
test("two of the Mac's, one of them right behind the swap: the later one stays, and with changes without end it says busy", () => within(async ({ d, file }) => {
  assert.deepEqual([await put(file, on, { exact: true }), text(file), left(d)], [{ is: "no", why: "busy" }, "later", []]);
}, at(FIRST, WRITES("mac")).replace(THEN, () => WRITES("later"))));
test("the Mac took the file away at that moment: it stays away", () => within(async ({ d, file }) => {
  assert.deepEqual([await put(file, (t) => (t === null ? { no: "gone" } : on(t)), { exact: true }), left(d), fs.existsSync(file)], [{ is: "no", why: "gone" }, [], false]);
}, at(FIRST, "unlink($at);\n")));
for (const [what, code, perl] of [["no perl", CODE, "/none/perl"], ["a disk that can't swap", CODE.replace("syscall($call,", "syscall(-1,"), PERL], ["a perl that does nothing", "", PERL]]) test(`${what}: written as every other file`, () => within(async ({ d, file }) => {
  assert.deepEqual([await put(file, on, { exact: true }), text(file), left(d)], [{ is: "in", text: "one on" }, "one on", []]);
}, code, perl));

// Everything ends between the swap and the look: the program that swaps and the one that asked for it.
const killed = (file, code) => { const r = spawnSync(process.execPath, ["--input-type=module", "-e", `import { SWAP, put } from ${JSON.stringify(ME)}; SWAP.code = ${JSON.stringify(code)}; await put(${JSON.stringify(file)}, (t) => t + " on", { exact: true });`]); assert.equal(r.signal, "SIGKILL", String(r.stderr)); };
const DIE = "kill(9, getppid()); kill(9, $$);\n";
test("ended between the swap and the look: the Mac's change is put back, ours goes", () => within(async ({ d, file }) => {
  killed(file, at(THEN, DIE));
  assert.deepEqual([text(file), left(d).length], ["one on", 1]);
  assert.deepEqual([sweep(file), text(file), left(d)], [true, "one on", []]);
  fs.writeFileSync(file, "one");
  killed(file, at(FIRST, DIE)); // before it: nothing happened
  assert.deepEqual([sweep(file), text(file), left(d)], [true, "one", []]);
  killed(file, at(FIRST, WRITES("mac")).replace(THEN, () => DIE));
  assert.deepEqual([text(file), text(`${d}/${left(d)[0]}`)], ["one on", "mac"]);
  assert.deepEqual([sweep(file), text(file), left(d)], [true, "mac", []]);
}));
test("written once more since: that stays, and the change that was swapped out is kept beside it", () => within(async ({ d, file }) => {
  killed(file, at(FIRST, WRITES("mac")).replace(THEN, () => DIE));
  fs.writeFileSync(file, "later");
  const [n] = left(d);
  assert.deepEqual([sweep(file), sweep(file), text(file), text(`${d}/${n}`), left(d)], [false, false, "later", "mac", [n]]);
}));
test("one that's still at work is left alone", () => within(async ({ d, file }) => {
  const n = `.a.md.phone-01234567.${process.ppid}.000000000000.000000000000.tmp`;
  fs.writeFileSync(`${d}/${n}`, "mac");
  assert.deepEqual([sweep(file), left(d)], [false, [n]]);
}));
