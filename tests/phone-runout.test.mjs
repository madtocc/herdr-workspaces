// What a phone gets of a script's log: its end, how much is missing, and never a key.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MOST, outOf, shown } from "../mods/ws-switcher/phone/runout.js";
import { runShellScript } from "../mods/ws-switcher/check.js";

const KEY = `sk-ant-${"a1B2".repeat(8)}`, bare = "a1B2a1B2";
const lines = (n, from = 0) => Array.from({ length: n }, (_, i) => `row ${i + from} is copied`).join("\n");

test("a short one is whole, and an empty one is nothing", () => {
  assert.deepEqual(shown("one\ntwo\n"), { text: "one\ntwo\n", bytes: 8, missing: null, hidden: 0 });
  assert.equal(shown(" \n"), null);
});

test("a long one is its end from the start of a line, and says how much stands before it", () => {
  const all = `${lines(20000)}\nrsync: connection refused\n`, r = shown(all);
  assert.ok(r.text.endsWith("rsync: connection refused\n") && r.bytes <= MOST);
  assert.match(r.text, /^row \d+ is copied\n/);
  assert.deepEqual([r.missing.lines, r.missing.bytes + r.bytes], [Number(r.text.split(" ")[1]), Buffer.byteLength(all)]);
  const wide = shown("é".repeat(MOST));
  assert.ok(wide.bytes <= MOST && !wide.text.includes("\ufffd"));
});

test("no part of a key gets out: one cut in two by colours, one right at the edge, one whose beginning is gone", async () => {
  const hides = (raw, cut) => { const r = shown(raw, cut); assert.ok(!r.text.includes(bare), r.text.slice(0, 300)); return r; };
  const half = `${KEY.slice(0, 20)}\u001b[31m${KEY.slice(20)}\u001b[0m`;
  assert.equal(hides(`before ${half} after\n`).hidden, 1);
  hides(`before ${KEY.slice(0, 20)}\u0000\u001b]0;title\u0007${KEY.slice(20)} after\n`);
  hides(`before ${KEY.slice(0, 20)}\u009b1m${KEY.slice(20)} after\n`);
  // The edge at each place of the key's line, the key on a line longer than all that fits.
  for (let i = -6; i <= KEY.length + 6; i += 3) hides(`${KEY} ${"x ".repeat((MOST - i) >> 1)}`);
  const body = `${"a1B2".repeat(16)}\n`.repeat(12);
  const r = hides(`${body}-----END RSA PRIVATE KEY-----\nthe end\n`);
  assert.ok(r.text.endsWith("the end\n"));
  hides(`-----BEGIN RSA PRIVATE KEY-----\n${body}`);
  // Through the runner's own cut, which goes through the middle of a key.
  const print = `-----BEGIN RSA PRIVATE KEY-----\n${`${"a1B2".repeat(16)}\n`.repeat(6000)}-----END RSA PRIVATE KEY-----\nAPI_TOKEN=${"a1B2".repeat(6)}\nthe end\n`;
  const run = await runShellScript(async () => ({ code: 0, stdout: print, stderr: "" }), {}), end = hides(run.combined, run.logCut);
  assert.ok(end.text.endsWith("the end\n") && end.missing.bytes > 0);
});

test("only the run's own plain file is read", () => {
  const home = fs.mkdtempSync("/tmp/p6-log."), dir = `${home}/.herdr/runner/logs`, id = "1798612200000-b2m8x", run = { id, kind: "shell", logFile: `${dir}/${id}.log` };
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${home}/other`, "another file\n");
    assert.equal(outOf(home, run), null);
    fs.writeFileSync(run.logFile, "hello\n");
    assert.equal(outOf(home, run).text, "hello\n");
    assert.equal(outOf(home, { ...run, logFile: `${home}/other` }).text, "hello\n", "never the path as it's written");
    assert.equal(outOf(home, { ...run, id: "../../../other" }), null);
    assert.equal(outOf(home, run, 1), null);
    fs.rmSync(run.logFile);
    fs.symlinkSync(`${home}/other`, run.logFile);
    assert.equal(outOf(home, run), null);
    fs.rmSync(run.logFile);
    fs.linkSync(`${home}/other`, run.logFile);
    assert.equal(outOf(home, run), null);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
