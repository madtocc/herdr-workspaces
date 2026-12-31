// Quiet helpers: the rules by themselves (quietfacts.js) and who looks when (quietwatch.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Q from "../mods/ws-switcher/quietfacts.js";
import { QuietWatch } from "../mods/ws-switcher/quietwatch.js";
import { hide } from "../mods/ws-switcher/phone/chatwords.js";
import { maskShort } from "../mods/ws-switcher/phone/secret.js";
import { open } from "../scripts/drive.mjs";
import { MIN, SQUEEZED } from "./quiet-world.mjs";

const RULE = "─".repeat(80), CLAUDE = (spin, foot) => `⏺ Bash(sh scripts/check.sh)\n  ⎿  Running… (12s · timeout 10m)\n\n${spin}\n  ⎿  Tip: Use /memory\n\n${RULE}\n❯ \n${RULE}\n  ${foot}`;
test("a screen says the same while only its spinner, its clocks, its tip and its footer move, and something else when tokens or words come", () => {
  const a = Q.screenWords(CLAUDE("✽ Cerebrating… (2m 15s · ↓ 14.2k tokens)", "5h 41% · 12:03"), "claude-code");
  assert.equal(a, Q.screenWords(CLAUDE("✶ Pondering… (22m 1s · ↓ 14.2k tokens · thinking)", "5h 58% · 12:23").replace("12s ·", "20m 9s ·").replace("Tip: Use /memory", "Tip: Try /fork").replace("⏺", " "), "claude-code"));
  assert.notEqual(a, Q.screenWords(CLAUDE("✽ Cerebrating… (2m 15s · ↓ 14.3k tokens)", ""), "claude-code"));
  assert.notEqual(a, Q.screenWords(`⏺ Done.\n${CLAUDE("✽ Cerebrating… (2m 15s · ↓ 14.2k tokens)", "")}`, "claude-code"));
  assert.equal(Q.screenWords("• Working (1m 22s • esc to interrupt)\n\n› Ask Codex\n\n  78% left", "codex"), Q.screenWords("• Working (21m 02s • esc to interrupt)\n\n› Ask Codex\n\n  61% left", "codex"));
});

const jsonl = (list) => list.map((o) => JSON.stringify(o)).join("\n");
test("a conversation that was only compacted while it rests got nothing new; a message, a result and a queued message are new", () => {
  assert.deepEqual(Q.talkIn(jsonl(SQUEEZED)), { said: 0, squeezed: 1 });
  assert.equal(Q.talkIn(jsonl([{ type: "assistant", message: {} }, { type: "user", message: { content: [{ type: "tool_result" }] } }, { type: "attachment", attachment: { type: "queued_command" } }])).said, 3);
  assert.deepEqual(Q.talkIn('{"type":"assi\n\nno json'), { said: 0, squeezed: 0 });
});

test("a program works from half a second of processor in a minute on; a poll loop, a hung test and ten resting servers don't", () => {
  assert.equal(Q.worked({ 1: 5, 2: 1 }, { 1: 5.02, 2: 1.02, 3: 0, 4: 0.01 }, MIN), false);
  assert.equal(Q.worked(Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i, 1])), Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i, 1.17])), MIN), false);
  assert.equal(Q.worked({ 1: 5 }, { 1: 5.5 }, MIN), true);
  assert.equal(Q.worked({}, { 9: 1.7 }, MIN), true, "a new one, as a compiler");
  assert.equal(Q.worked({ 1: 5 }, { 1: 6 }, 2.5 * MIN), false, "over a longer time it takes more");
  assert.equal(Q.worked({ 1: 5 }, { 1: 7 }, 600 * MIN), true, "but not without end");
});

test("the command it waits for is said as the agent gave it, without the line Claude Code wraps it in", () => {
  const wrapped = `/bin/zsh -c source ~/.claude/shell-snapshots/s.sh 2>/dev/null || true && { \\builtin unalias -- 'which'; } || true && eval 'until grep -q '"'"'PASSED'"'"' run.log; do sleep 5; done\\012echo it' < /dev/null && pwd -P >| /tmp/x`;
  assert.equal(Q.commandOf(wrapped), "until grep -q 'PASSED' run.log; do sleep 5; done echo it");
  assert.equal(Q.commandOf("/bin/bash -lc npm test -- --watch=false"), "npm test -- --watch=false");
  assert.equal(Q.waitsFor({ status: { state: "working" } }, Q.commandOf(wrapped), (x) => x), `a command: "until grep -q 'PASSED' run.log; do sleep 5; done echo it"`);
  assert.equal(Q.waitsFor({ status: { state: "working", msg: "Thinking" } }, Q.commandOf(undefined), (x) => x), null);
});

test("a key in a command or its title is dots, before the words are cut", () => {
  const says = (msg, titles = []) => Q.waitsFor({ status: { state: "working", msg: `Running ${msg}` }, records: Object.fromEntries(titles.map((title, i) => [i, { state: "working", title }])) }, null, (x) => hide(x, maskShort));
  const HEAD = "Authorization: Bearer sk-live-0123456789abcdef";
  assert.equal(says(`curl -N -H '${HEAD}' https://api.example.com/x`), `a command: "curl -N -H 'Authorization: Bearer •••' https://api.example.com/x"`);
  assert.equal(says("x", [`curl -H '${HEAD}'`]), `a background command: "curl -H 'Authorization: Bearer •••'"`);
  for (const [cmd, is] of [["deploy --token hunter2 --region eu", "deploy --token ••• --region eu"], ["DB_PASSWORD=hunter2 npm test", "DB_PASSWORD=••• npm test"], ["curl -u ann:hunter2 https://x.example", "curl -u ann:••• https://x.example"], ["curl -H 'X-Api-Key: abc123' x", "curl -H 'X-Api-Key: •••' x"], ["curl -H 'Authorization: Basic YW5uOmh1bnRlcjI=' x", "curl -H 'Authorization: Basic •••' x"]]) assert.equal(says(cmd), `a command: "${is}"`);
  // What only names where one comes from, and ordinary words, stay.
  for (const cmd of ["deploy --token $TOKEN --region eu", "git log --author Ann", "npm test -- --grep token", "until grep -q PASSED run.log; do sleep 5; done", "TOKEN=$(cat t) npm test"]) assert.equal(says(cmd), `a command: "${cmd}"`);
  assert.ok(!/sk-l|0123/.test(says(`${"a".repeat(60)} -H '${HEAD}'`)), "cut in the middle of it");
});

test("a close look: programs that use the processor in most steps work, all together; a loop that polls, a hang and servers at rest don't", () => {
  const steps = (each) => each.reduce((all, used) => [...all, { 1: all.at(-1)[1] + used }], [{ 1: 5 }]);
  assert.equal(Q.busy(steps(Array(12).fill(0.02))), true);
  assert.equal(Q.busy(steps([...Array(7).fill(0.24), ...Array(5).fill(0)])), true);
  assert.equal(Q.busy(steps([...Array(6).fill(0.24), ...Array(6).fill(0)])), false, "half isn't most");
  assert.equal(Q.busy(steps(Array(12).fill(0.01))), false);
  assert.equal(Q.busy(steps([3, ...Array(11).fill(0)])), false, "one burst");
  assert.equal(Q.busy(Array.from({ length: 13 }, (_, i) => ({ [i]: 0.2 }))), true, "a new program each time");
  assert.equal(Q.busy(Array.from({ length: 13 }, (_, i) => Object.fromEntries(Array.from({ length: 4 }, (_, k) => [k, i * 0.01])))), true, "four that use a little each");
  assert.equal(Q.busy(Array.from({ length: 13 }, () => ({}))), false);
});

test("an entry of the state's file that isn't as it should be is dropped, the others stay", () => {
  const good = { a: "t2", name: "a", up: [{ a: "t1", c: 1, name: "" }], since: 1, quiet: 5, ev: null }, read = (h) => Object.keys(Q.parseQuiet(JSON.stringify({ at: 7, helpers: { bad: h, good } })).helpers);
  for (const bad of [{ up: [null] }, { up: [{ a: 1, c: 1 }] }, { up: null }, { before: [null] }, { before: {} }, { quiet: "5" }, { ev: "x" }, { level: -1 }, { due: "now" }, { expected: {} }, { over: 5 }, { row: true }, { a: 3 }]) assert.deepEqual(read({ ...good, ...bad }), ["good"], JSON.stringify(bad));
  for (const bad of [null, 5, "x", []]) assert.deepEqual(read(bad), ["good"]);
  assert.deepEqual(read(good), ["bad", "good"], "a good one stays");
  assert.deepEqual(Q.parseQuiet(JSON.stringify({ at: 7, helpers: [], above: { x: [null], y: good.up } })), { at: 7, helpers: {}, above: { y: good.up } });
});

test("--for takes minutes and hours up to a day", () => {
  assert.deepEqual(["30m", "2h", "1h30m", "24h", "90m"].map((x) => Q.forOf(x) / MIN), [30, 120, 90, 1440, 90]);
  for (const x of ["", "0m", "25h", "10", "1d", "-1h", "h", null, undefined]) assert.equal(Q.forOf(x), null, String(x));
});

test("the window or the runner looks once a minute, never twice at once, and once more when it's turned off", async () => {
  let is = null, done;
  const runs = [], q = new QuietWatch({ exec: (...a) => { runs.push(a); return new Promise((r) => { done = () => r({ code: 0, stderr: "" }); }); }, cli: () => "/x/herdr-ws-quiet", on: () => is });
  const ends = async () => { done(); await new Promise((r) => setTimeout(r, 5)); };
  q.tick(0); assert.equal(runs.length, 0, "the settings aren't read yet");
  is = true; q.tick(1000); q.tick(90000); assert.equal(runs.length, 1, "one is still going on");
  assert.deepEqual(runs[0].slice(0, 2), ["/x/herdr-ws-quiet", ["look"]]);
  await ends(); q.tick(60000); assert.equal(runs.length, 1); q.tick(61000); assert.equal(runs.length, 2);
  await ends(); is = false; q.tick(62000); assert.equal(runs.length, 3); await ends(); q.tick(200000); assert.equal(runs.length, 3);
  is = true; q.tick(200500); assert.equal(runs.length, 4);
});

test("the window that runs the automations looks, unless the switch is off", async () => {
  const looks = async (settings) => {
    const s = await open("ws-switcher", { state: { keep: true, files: { "~/.herdr/settings.jsonc": settings } } });
    for (let i = 0; i < 3; i++) await s.wait(5000);
    return s.asked("exec", /herdr-ws-quiet look/).length;
  };
  assert.equal(await looks("{}"), 1);
  assert.equal(await looks('{ "quiet-helpers": false }'), 1, "once, to forget what it knew");
});
