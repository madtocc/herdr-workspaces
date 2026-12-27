// What the first screens of a session say (phone/startlook.js), by the agents' own as they were saved: trust, signed out,
// missing, over. What ends a session has to be sure, whatever the task says.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { lookOf, saidOf, trusts } from "../mods/ws-switcher/phone/startlook.js";
import { mask } from "../mods/ws-switcher/phone/secret.js";

const dir = new URL("./phone-start-screens/", import.meta.url), read = (n) => fs.readFileSync(new URL(`${n}.txt`, dir), "utf8"), all = fs.readdirSync(dir).map((n) => n.slice(0, -4));
const how = (o) => { const { how, why, code } = lookOf(o); return why ? [why, code] : how; };
const idle = { state: "idle", msg: "" }, asks = (msg) => ({ state: "blocked", msg });

test("only a box that asks to trust the folder, last on the screen, is one", () => {
  const boxes = ["claude-2-trust", "codex-2-start", "agy-1-dash", "pi-trust-empty-home"];
  for (const n of all) assert.equal(trusts(read(n)), boxes.includes(n), n);
  for (const n of boxes) { assert.equal(how({ screen: read(n) }), "trust", n); assert.equal(trusts(`${read(n)}\n\n❯ next\n\n  more\n`), false, `${n}, scrolled by`); }
  assert.equal(trusts("❯ Trust this folder?\n  Yes, I trust this folder\n\n⏺ ok\n"), false);
});

test("by what it reports: nothing yet, up, asks, and what Antigravity says for a moment at each start", () => {
  const at = (report) => how({ screen: "", report });
  assert.equal(at(null), "begins");
  for (const state of ["idle", "working", "done", "error"]) assert.equal(at({ state, msg: "" }), "up", state);
  assert.equal(at(asks("Which one?")), "asks");
  assert.equal(at(asks("trust this folder")), "trust");
  assert.equal(at(asks("Sign in required")), "begins");
});

test("a model that isn't there is no end", () => {
  for (const n of ["claude", "codex", "pi"]) assert.equal(how({ screen: read(`fail-model-${n}`), report: { state: "error", msg: "" } }), "up", n);
});

test("over only with the line and the shell in front", () => {
  assert.deepEqual(how({ screen: read("fail-endsw-claude"), shellInFront: true }), ["ended", 3]);
  assert.deepEqual(how({ screen: read("fail-missingw-codex"), shellInFront: true }), ["missing", undefined]);
  assert.equal(how({ screen: read("fail-endsw-claude"), shellInFront: false }), "begins", "a task may have that line");
  assert.equal(how({ screen: "", shellInFront: true }), "begins", "the shell reads its files first");
  assert.deepEqual(how({ screen: "", live: false }), ["ended", null]);
});

test("a line of the task is no end, in a shell that's in front all along", () => {
  const task = "Why does it print this?\n[herdr-exit:1]\nLook at the runner.", at = (screen, more = {}) => how({ screen, task, shellInFront: true, ...more });
  assert.equal(at(`${task}\n\nReading.`), "begins");
  assert.equal(at(`${task}\n\nReading.`, { report: { state: "working", msg: "" } }), "up");
  assert.deepEqual(at(`${task}\n\n[herdr-exit:3]\nann@mac ~ %`), ["ended", 3]);
  assert.deepEqual(at(task, { live: false }), ["ended", 1]);
});

test("a long list as the task holds nothing up", () => {
  let task = "";
  for (let i = 0; Buffer.byteLength(task) < 60 * 1024; i++) task += `item ${i}\n`;
  const rows = Array.from({ length: 120 }, (_, r) => `  ${r} I am reading the files of this project now and will answer soon`).join("\n"), took = (f) => { const at = performance.now(); f(); return performance.now() - at; };
  const well = took(() => lookOf({ screen: rows, task }));
  assert.ok(well < 50, `a session that's well: ${well}`);
  // The words of the task are looked at here, and still count.
  const out = took(() => assert.equal(lookOf({ screen: `${rows}\n${read("fail-out-claude")}`, task }).how, "asks"));
  assert.ok(out < 400, `one where nobody is signed in: ${out}`);
  const said = took(() => assert.equal(saidOf("no such model\n- item 17,\nitem 5000000", { task }), "no such model\nitem 5000000"));
  assert.ok(said < 400, `what it said: ${said}`);
});

test("signed out: its own first screen, for two seconds, and never once it worked", () => {
  for (const n of ["claude", "codex", "agy", "pi"]) {
    const screen = read(`fail-out-${n}`), report = n === "pi" ? idle : null, first = lookOf({ screen, report, now: 1000 });
    assert.equal(first.how, "asks", n);
    assert.equal(lookOf({ screen, report, before: first.seen, now: 2900 }).how, "asks", n);
    assert.equal(lookOf({ screen, report, before: lookOf({ screen, report, before: first.seen, now: 2900 }).seen, now: 3000 }).why, "signin", n);
    assert.equal(lookOf({ screen, report, worked: true, before: first.seen, now: 9000 }).how, report ? "up" : "begins", n);
    const gone = lookOf({ screen: "", report, before: first.seen, now: 2000 });
    assert.equal(lookOf({ screen, report, before: gone.seen, now: 3500 }).how, "asks", `${n}: two seconds in a row`);
  }
  for (const n of all.filter((n) => !/^fail-out|after$/.test(n))) assert.notEqual(lookOf({ screen: read(n), before: { sign: true, at: 0 }, now: 9000 }).why, "signin", n);
});

test("a task about signing in ends nothing", () => {
  const task = "Please sign in\nNot logged in\nWelcome to Codex\n1. Sign in with ChatGPT\nError: No API key found for the selected model.\nYou are currently not signed in.";
  for (const report of [null, idle]) assert.equal(lookOf({ screen: `${task}\n\n❯ ${task.replaceAll("\n", "\n  ")}\n`, task, report, before: { sign: true, at: 0 }, now: 9000 }).how, report ? "up" : "begins");
});

test("said: the last words, without the prompt of the shell, the home and the task", () => {
  assert.equal(saidOf(read("fail-endsw-claude"), { mask }), "stand-in claude: ends with 3");
  assert.match(saidOf(read("fail-missingw-claude"), { mask }), /^herdr-ws-agent: claude isn't installed[^%]*$/);
  assert.equal(saidOf("\x1b[31mNo such file: /work/ann/shop/a\x1b[0m /work/anna /work/ann\n[herdr-exit:1]\nann@mac ~ %", { home: "/work/ann", mask }), "No such file: ~/shop/a /work/anna ~");
  assert.equal(saidOf("cannot read /work/ann. Is /work/ann there? /work/ann.old /work/ann-old", { home: "/work/ann" }), "cannot read ~. Is ~ there? /work/ann.old /work/ann-old");
  assert.equal(saidOf("a\n[herdr-exit:1]\n", {}), "a");
  // Not where it looked, also when that broke into several rows.
  assert.equal(saidOf(read("fail-missingw-claude"), { mask }), "herdr-ws-agent: claude isn't installed: not found on PATH\n  nor on your login shell's");
  assert.equal(saidOf("herdr-ws-agent: codex isn't installed: not found on PATH (/usr/bin:/work/ann/shop (old)/b\nin:/bin)\n  nor on your login shell's (/work/ann/blog/bin:/bin)\nbye (all)\n[herdr-exit:127]\n", { home: "/work/ann" }), "herdr-ws-agent: codex isn't installed: not found on PATH\n  nor on your login shell's\nbye (all)");
  assert.equal(saidOf("[herdr-exit:1]\nann@mac ~ %", {}), "");
  const key = `sk-ant-${"a1B2".repeat(12)}`;
  assert.equal(saidOf(`bad key ${key}\n`, { mask }), "bad key ••••••••");
  assert.ok(!saidOf(`${"x ".repeat(5)}${key}${" y".repeat(985)}`, { mask }).includes("B2a1"), "half a key at the cut");
  assert.equal(saidOf(Array.from({ length: 50 }, (_, i) => `line ${i}`).join("\n"), {}).split("\n").length, 20);
  assert.ok(saidOf("ö".repeat(5000), {}).length <= 2000);
});

test("the task's own words aren't in it, however the agent breaks and marks them", () => {
  const task = "- MARKC1 \"double\" 'single' $HOME `backtick` $(date)\nsecond line\n\ttabbed after a tab 🦊\nAnswer with the one word ok.";
  for (const n of ["claude-1-dash", "codex-1-dash", "claude-3-after-trust"]) {
    const said = saidOf(read(n).replaceAll("MARKC2", "MARKC1"), { task, mask });
    assert.doesNotMatch(said, /MARKC1|second line|tabbed|one word/, n);
  }
  const long = `Fix the ${"very long and winding ".repeat(20)}road to Kitchen`;
  assert.equal(saidOf(`error: no\n${long.slice(0, 190)}\n${long.slice(190, 380)}\n${long.slice(380)}\nbye`, { task: long }), "error: no\nbye");
  assert.equal(saidOf("error: unexpected argument 'run' found\nrunning late", { task: "run" }), "running late");
  assert.equal(saidOf("> hi\nthis is it", { task: "hi" }), "this is it");
});
