// A card's To try steps, and the note under one that didn't work: read, written and taken back in the card's Markdown, with
// every other byte of it as it was (inboxfacts.js), and what herdr-ws-inbox says of it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SAID_MAX, failedWords, reviewItem, saidOf, toTryOf, withFailed, wholeTryOf, withToTry, withoutFailed } from "../mods/ws-switcher/inboxfacts.js";
import { open } from "../scripts/drive.mjs";

const DAY = "2026-12-27", PIC = "~/.herdr/phone/pictures/p0123456789/0123456789abcdef.jpg";
const pic = (n) => PIC.replace("abcdef", `abcde${n}`);
const HEAD = "---\nid: ACM-12\nstatus: review\n---\n\nText.\n\n";
const list = (...lines) => `## To try\n\n${lines.join("\n")}\n`;
const failedOf = (text) => toTryOf(text).items.map((x) => x.failed);

// How a card's steps were read before a step could have a note: an older window, and every tick written by place.
function before(text) {
  const lines = String(text ?? "").split("\n");
  const items = [];
  let inside = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].replace(/\r$/, "");
    if (/^#{1,2}\s/.test(l)) { inside = /^##\s+to try\s*$/i.test(l.trim()); continue; }
    if (!inside) continue;
    const m = /^(\s*[-*+]\s+\[)([ xX])(\]\s?)(.*)$/.exec(l);
    if (m) items.push({ text: m[4].trim(), checked: m[2] !== " ", line: i });
  }
  return { items, total: items.length, unchecked: items.filter((x) => !x.checked).length };
}
// The same steps at the same places as an older reader finds, whatever else is there.
function sameSteps(text) {
  const { items, total, unchecked, failed } = toTryOf(text);
  assert.deepEqual({ items: items.map(({ text: t, checked, line }) => ({ text: t, checked, line })), total, unchecked }, before(text));
  assert.equal(failed, items.filter((x) => x.failed).length);
}

const CARD = `${HEAD}${list("- [x] Open Billing on the phone", "- [ ] Pull the list down", "- [ ] Turn the phone")}\n## Notes\n\n- 2026-12-26: built\n`;
const NOTED = CARD.replace("Pull the list down\n", `Pull the list down\n  - Didn't work (${DAY}): it stays empty until the app is started anew\n  - Picture: ${PIC}\n`);

test("a step that didn't work: written as a list item under it, read back, and taken out again to the byte", () => {
  const said = "it stays empty until the app is started anew";
  assert.equal(withFailed(CARD, 1, { day: DAY, said, pics: [PIC] }), NOTED);
  assert.deepEqual(toTryOf(NOTED), { items: [
    { text: "Open Billing on the phone", checked: true, line: 9, failed: null },
    { text: "Pull the list down", checked: false, line: 10, failed: { day: DAY, said, pics: [PIC] } },
    { text: "Turn the phone", checked: false, line: 13, failed: null },
  ], total: 3, unchecked: 2, failed: 1 });
  sameSteps(NOTED);
  assert.equal(withoutFailed(NOTED, 1), CARD);
  assert.equal(withoutFailed(CARD, 1), CARD, "no note there: nothing changes");
  assert.equal(withToTry(NOTED, 2, true), NOTED.replace("[ ] Turn", "[x] Turn"), "another step's tick leaves the note");
});

test("ticking takes the note away, and no note comes back with the tick taken off", () => {
  const ticked = withToTry(NOTED, 1, true);
  assert.equal(ticked, CARD.replace("[ ] Pull", "[x] Pull"));
  assert.equal(withToTry(ticked, 1, false), CARD);
  // An older reader ticked it and left the note: the tick counts, and the note goes with it.
  const over = NOTED.replace("[ ] Pull", "[x] Pull");
  assert.equal(toTryOf(over).items[1].failed, null);
  assert.equal(toTryOf(over).failed, 0);
  assert.equal(withToTry(over, 1, false), CARD);
  assert.equal(withToTry(over, 1, true), ticked);
  assert.equal(withoutFailed(over, 1), ticked);
  assert.equal(withFailed(over, 1, { day: DAY, said: "again" }), CARD.replace("down\n", `down\n  - Didn't work (${DAY}): again\n`), "a ticked step that doesn't work after all is open");
  assert.equal(withToTry(NOTED, 1, false), NOTED, "an open step has no tick to take off");
});

test("a second Didn't work takes the first one's place", () => {
  const twice = withFailed(NOTED, 1, { day: "2026-12-28", said: "now it's slow", pics: [pic(1), pic(2)] });
  assert.equal(twice, CARD.replace("down\n", `down\n  - Didn't work (2026-12-28): now it's slow\n  - Picture: ${pic(1)}\n  - Picture: ${pic(2)}\n`));
  // Two by hand under one step: the last one is said, and none is left behind.
  const two = CARD.replace("down\n", `down\n  - Didn't work (2026-12-20): old\n  - Picture: ${pic(1)}\n  - Didn't work (${DAY}): new\n`);
  assert.deepEqual(failedOf(two)[1], { day: DAY, said: "new", pics: [] });
  assert.equal(withoutFailed(two, 1), CARD);
  assert.equal(withoutFailed(two.slice(0, two.indexOf("- [ ] Turn") - 1), 1), CARD.slice(0, CARD.indexOf("- [ ] Turn") - 1), "also where the file ends");
});

test("no such step: null, and nothing outside To try is a step or a note", () => {
  for (const n of [3, -1, undefined]) for (const f of [(t) => withToTry(t, n, true), (t) => withFailed(t, n, { day: DAY }), (t) => withoutFailed(t, n)]) assert.equal(f(CARD), null);
  assert.equal(withFailed("", 0, { day: DAY }), null);
  assert.equal(withFailed(null, 0, { day: DAY }), null);
  const other = `## Checks\n\n- [ ] One\n  - Didn't work (${DAY}): elsewhere\n\n${list("- [ ] Two")}\n### More\n\n- Didn't work (${DAY}): nobody's\n\n## Notes\n\n- [ ] Three\n  - Didn't work (${DAY}): a note's\n`;
  assert.deepEqual(failedOf(other), [null]);
  assert.equal(withoutFailed(other, 0), other);
  assert.equal(withToTry(withFailed(other, 0, { day: DAY, said: "x" }), 0, true), other.replace("[ ] Two", "[x] Two"));
});

test("the note stands at the end of the step's own block, with its sign, two blanks deeper", () => {
  const put = (text, n = 0) => withFailed(text, n, { day: DAY, said: "no" });
  const note = `Didn't work (${DAY}): no`;
  // [the step's lines, what stands behind them, the note's line]
  for (const [step, behind, line] of [
    [["* [ ] Star"], ["* [ ] Next"], `  * ${note}`],
    [["+ [ ] Plus"], [], `  + ${note}`],
    [["-   [ ] Three blanks"], ["-   [ ] Next"], `  - ${note}`],
    [["   - [ ] Three in"], ["   - [ ] Next"], `     - ${note}`],
    [["\t- [ ] A tab in"], ["\t- [ ] Next"], `\t  - ${note}`],
    [["- [ ] A long step that", "  goes on here", "      and here"], ["- [ ] Next"], `  - ${note}`],
    [["- [ ] With a list", "  - the agent: open Billing", "    - then Bills"], ["- [ ] Next"], `  - ${note}`],
    [["- [ ] Outer"], ["  - [ ] Inner", "- [ ] Next"], `  - ${note}`],
    [["- [ ] An empty line"], ["", "  more of it", "- [ ] Next"], `  - ${note}`],
    [["- [ ] Blanks only"], ["   ", "  more of it"], `  - ${note}`],
    [["- [ ] A line beside it"], ["not deeper"], `  - ${note}`],
    [["- [ ] A heading"], ["### Later", "  - x"], `  - ${note}`],
  ]) {
    const was = list(...step, ...behind);
    const now = put(was);
    assert.equal(now, list(...step, line, ...behind));
    assert.deepEqual(failedOf(now)[0], { day: DAY, said: "no", pics: [] });
    sameSteps(now); // its line moves on for the steps below, nothing else
    assert.deepEqual(toTryOf(now).items.map((x) => [x.text, x.checked]), toTryOf(was).items.map((x) => [x.text, x.checked]));
    assert.equal(withoutFailed(now, 0), was);
  }
  const inner = list("- [ ] Outer", "  - [ ] Inner", "- [ ] Next");
  assert.equal(put(inner, 1), list("- [ ] Outer", "  - [ ] Inner", `    - ${note}`, "- [ ] Next"));
  assert.deepEqual(failedOf(put(inner, 1)).map(Boolean), [false, true, false]);
  assert.deepEqual(failedOf(put(put(inner, 1), 0)).map(Boolean), [true, true, false]);
  assert.equal(failedOf(list("- [ ] One", "", `  - ${note}`))[0], null, "behind an empty line it's no part of the step");
});

test("what others wrote under a step stays, wherever it stands", () => {
  const rest = ["- [ ] One", "  the agent: look at Billing", "  - mended in the last build", "- [ ] Two"];
  const mixed = list("- [ ] One", "  the agent: look at Billing", `  - Didn't work (${DAY}): no`, `  - Picture: ${pic(1)}`, "  - mended in the last build", "- [ ] Two");
  assert.deepEqual(failedOf(mixed)[0], { day: DAY, said: "no", pics: [pic(1)] });
  assert.equal(withoutFailed(mixed, 0), list(...rest));
  assert.equal(withToTry(mixed, 0, true), list("- [x] One", ...rest.slice(1)));
  assert.equal(withFailed(mixed, 0, { day: DAY, said: "still" }), list(...rest.slice(0, 3), `  - Didn't work (${DAY}): still`, "- [ ] Two"));
  // Between the note and a picture: that picture isn't the note's.
  const apart = list("- [ ] One", `  - Didn't work (${DAY}): no`, "  mended", `  - Picture: ${pic(1)}`);
  assert.deepEqual(failedOf(apart)[0].pics, []);
  assert.equal(withoutFailed(apart, 0), list("- [ ] One", "  mended", `  - Picture: ${pic(1)}`));
  // Under the note, a list item of its own: the agent's answer.
  const answered = list("- [ ] One", `  - Didn't work (${DAY}): no`, "    - mended, try again");
  assert.equal(withoutFailed(answered, 0), list("- [ ] One", "    - mended, try again"));
});

test("a step full of code blocks that never close is read once, not again for each", () => {
  const slow = (line, n) => { const text = `## To try\n\n- [ ] Open it\n${line.repeat(n)}`, from = performance.now(); assert.equal(toTryOf(text).total, 1); return performance.now() - from; };
  slow("  ```sh\n", 1000);
  for (const line of ["  ```sh\n", "  ~~~ x\n", "  ````sh\n  ```\n"]) assert.ok(slow(line, Math.ceil(120000 / line.length)) < 400, `${JSON.stringify(line)}: 120 KB in a moment`);
});

test("a step's block goes on over an empty line in a code block, and the note never lands among its commands", () => {
  const put = (...lines) => { const text = `${HEAD}${list(...lines)}`, noted = withFailed(text, 0, { day: DAY, said: "no" }); sameSteps(noted); assert.deepEqual(toTryOf(noted).items[0].failed, { day: DAY, said: "no", pics: [] }); assert.equal(withoutFailed(noted, 0), text); return noted.slice(HEAD.length); };
  const note = `  - Didn't work (${DAY}): no`;
  for (const [open, close] of [["  ```sh", "  ```"], ["  ~~~", "  ~~~~"], ["  - ````", "    ````"]]) {
    const code = [open, "  a", "", "  ```x", "  b", close];
    assert.equal(put("- [ ] Run", ...code, "- [ ] Next"), list("- [ ] Run", ...code, note, "- [ ] Next"), open);
    assert.equal(put("- [ ] Run", ...code, "", "  More."), list("- [ ] Run", ...code, note, "", "  More."), "closed: it ends at the next empty line");
  }
  // One that's never closed in the step's own lines ends where it always did.
  assert.equal(put("- [ ] Run", "  ```", "  a", "", "  b", "- [ ] Next"), list("- [ ] Run", "  ```", "  a", note, "", "  b", "- [ ] Next"));
  assert.equal(put("- [ ] Run", "  ```", "  a", "", "b", "  ```"), list("- [ ] Run", "  ```", "  a", note, "", "b", "  ```"));
  assert.equal(put("- [ ] Run", "  Not `one` ``` here", "", "  b"), list("- [ ] Run", "  Not `one` ``` here", note, "", "  b"));
  const whole = wholeTryOf(list("- [ ] Run", "  ```sh", "  a", "", "    b", "  ```", "- [ ] Next"));
  assert.deepEqual(whole.items.map((x) => [x.before, x.more]), [[null, "```sh\na\n\n  b\n```"], [null, null]]);
});

test("a note somebody wrapped is one line again, and goes whole", () => {
  const wrapped = list("- [ ] One", `  - Didn't work (${DAY}): it stays empty until`, "    the app is", "    started anew", `  - Picture: ${pic(1)}`, "- [ ] Two");
  assert.deepEqual(failedOf(wrapped)[0], { day: DAY, said: "it stays empty until the app is started anew", pics: [pic(1)] });
  assert.equal(withoutFailed(wrapped, 0), list("- [ ] One", "- [ ] Two"));
  assert.equal(withToTry(wrapped, 0, true), list("- [x] One", "- [ ] Two"));
});

test("how the note is written by hand: apostrophe, case, bold, its place, no words", () => {
  const read = (line) => failedOf(list("- [ ] One", line))[0];
  const no = { day: DAY, said: "no", pics: [] }, bare = { ...no, said: "" };
  for (const line of [`  - Didn't work (${DAY}): no`, `  - Didn\u2019t work (${DAY}): no`, `  - DIDN'T WORK (${DAY}):no`, `    * didn't work (${DAY}):   no  `, `\t- Didn't work (${DAY}): no`, ` - Didn't work (${DAY}): no`,
    `  - **Didn't work** (${DAY}): no`, `  - **Didn't work (${DAY})**: no`, `  - **Didn't work (${DAY}):** no`]) assert.deepEqual(read(line), no, line);
  for (const line of [`  - Didn't work (${DAY})`, `  - Didn't work (${DAY}):`, `  - Didn't work (${DAY}): `, `  - **Didn't work (${DAY})**`, `  - **Didn't work** (${DAY})`]) assert.deepEqual(read(line), bare, line);
  for (const line of [`  Didn't work (${DAY}): no`, `- Didn't work (${DAY}): no`, "  - Didn't work: no", "  - Didn't work (yesterday): no", `  - It didn't work (${DAY}): no`, `  - Didn't work (${DAY}) before, does now`]) assert.equal(read(line), null, line);
  assert.equal(read(`  - Didn't work (${DAY}): **never** opens`).said, "**never** opens");
});

test("the person's words are one line that can't become a step or a heading", () => {
  assert.equal(saidOf("  a\r\nb\tc\u2028d\u0085e   f\u0000\u001b[1mg \u0007 h\u009c "), "a b c d e f[1mg h");
  assert.equal(saidOf(null), "");
  assert.equal(saidOf("👩‍👩‍👧 naïve \u2019"), "👩‍👩‍👧 naïve \u2019");
  assert.equal(SAID_MAX, 1000);
  assert.equal(saidOf("x".repeat(1200)).length, 1200, "never cut in silence");
  for (const said of ["- [ ] a step", "- [x] a step", "# Notes", "## Notes", "x\n- [ ] a step\n## Notes\n- [ ] more", "---", ": x", "** x", "**x** y", "```", `Didn't work (${DAY}): x`, "Picture: x", "(2020-01-01): x"]) {
    const now = withFailed(CARD, 1, { day: DAY, said, pics: [PIC] });
    assert.deepEqual(toTryOf(now).items[1].failed, { day: DAY, said: saidOf(said), pics: [PIC] }, said);
    assert.equal(toTryOf(now).total, 3, said);
    sameSteps(now);
    assert.equal(withoutFailed(now, 1), CARD, said);
  }
  assert.equal(withFailed(CARD, 1, { day: DAY, said: " \n " }), CARD.replace("down\n", `down\n  - Didn't work (${DAY})\n`));
});

test("none to four pictures; a fifth isn't written, and one that's there isn't the note's", () => {
  for (let k = 0; k <= 6; k++) {
    const pics = [1, 2, 3, 4, 5, 6].slice(0, k).map(pic);
    for (const said of ["no", ""]) {
      const now = withFailed(CARD, 1, { day: DAY, said, pics });
      assert.deepEqual(toTryOf(now).items[1].failed, { day: DAY, said, pics: pics.slice(0, 4) });
      assert.equal(now.split("Picture: ").length - 1, Math.min(k, 4));
      assert.equal(withoutFailed(now, 1), CARD);
    }
  }
  const five = list("- [ ] One", `  - Didn't work (${DAY}): no`, ...[1, 2, 3, 4, 5].map((n) => `  - Picture: ${pic(n)}`));
  assert.equal(failedOf(five)[0].pics.length, 4);
  assert.equal(withoutFailed(five, 0), list("- [ ] One", `  - Picture: ${pic(5)}`));
  assert.deepEqual(failedOf(list("- [ ] One", `  - Didn't work (${DAY})`, `  - **picture:** ${pic(1)}`))[0].pics, [pic(1)]);
});

test("line ends stay: CRLF, both kinds in one file, none at the end", () => {
  const crlf = CARD.replace(/\n/g, "\r\n");
  assert.equal(withFailed(crlf, 1, { day: DAY, said: "it stays empty until the app is started anew", pics: [PIC] }), NOTED.replace(/\n/g, "\r\n"));
  assert.equal(withoutFailed(NOTED.replace(/\n/g, "\r\n"), 1), crlf);
  assert.equal(withToTry(NOTED.replace(/\n/g, "\r\n"), 1, true), CARD.replace("[ ] Pull", "[x] Pull").replace(/\n/g, "\r\n"));
  assert.equal(failedOf(NOTED.replace(/\n/g, "\r\n"))[1].pics[0], PIC, "no \\r in a path");
  for (const [text, want] of [
    ["## To try\n- [ ] Last", `## To try\n- [ ] Last\n  - Didn't work (${DAY}): no\n  - Picture: ${PIC}`],
    ["## To try\r\n- [ ] Last", `## To try\r\n- [ ] Last\r\n  - Didn't work (${DAY}): no\r\n  - Picture: ${PIC}`],
    ["## To try\r\n- [ ] Last\r", `## To try\r\n- [ ] Last\r\n  - Didn't work (${DAY}): no\r\n  - Picture: ${PIC}\r`],
    ["a\n## To try\r\n- [ ] Last\nb", `a\n## To try\r\n- [ ] Last\n  - Didn't work (${DAY}): no\n  - Picture: ${PIC}\nb`],
    ["## To try\n- [ ] Last\n", `## To try\n- [ ] Last\n  - Didn't work (${DAY}): no\n  - Picture: ${PIC}\n`],
  ]) {
    const now = withFailed(text, 0, { day: DAY, said: "no", pics: [PIC] });
    assert.equal(now, want);
    assert.equal(withoutFailed(now, 0), text);
    assert.equal(withToTry(withToTry(now, 0, true), 0, false), text);
  }
});

test("200 made-up cards: marked and taken back is the same card, and an older reader finds the same steps", () => {
  let seed = 20261227;
  const rnd = (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
  const one = (a) => a[rnd(a.length)];
  let steps = 0;
  for (let c = 0; c < 200; c++) {
    const nl = one(["\n", "\n", "\r\n"]), lines = one([["---", "id: ACM-1", "status: review", "---", ""], ["# A card", ""], []]).slice();
    if (rnd(2)) lines.push("## Checks", "", "- [ ] Not a step", "  - Didn't work (2026-01-01): not a note", "");
    lines.push(one(["## To try", "## to try", "##  To Try  "]), ...(rnd(3) ? [""] : []));
    for (let k = rnd(9); k > 0; k--) {
      const sign = one(["-", "-", "*", "+"]), deep = one(["", "", "", "  ", "    ", "\t"]);
      lines.push(`${deep}${sign}${one([" ", " ", "   "])}[${one([" ", " ", "x", "X"])}]${one([" ", ""])}${one(["Open Billing", "Turn it", "", "`a` [b](c)", "Grüße 👋"])}`);
      for (let m = rnd(4); m > 0; m--) lines.push(`${deep}${one(["  goes on", "      goes on deeper", "  - an item", "    - deeper item", "\tby tab", "  1. counted", "  > said"])}`);
      if (!rnd(4)) lines.push(...one([[""], ["", "  after a gap"], ["beside it"], ["### Later"], ["   "]]));
    }
    if (rnd(2)) lines.push("", "## Notes", "", "- [ ] Not one either", "- 2026-12-26: built");
    const card = lines.join(nl) + one([nl, nl, ""]);
    sameSteps(card);
    const was = toTryOf(card);
    assert.equal(was.failed, 0);
    let all = card;
    was.items.forEach((it, n) => {
      steps++;
      const pics = [1, 2, 3, 4].slice(0, rnd(5)).map(pic), said = one(["", "no", "it - [ ] stays", "# x"]);
      const now = withFailed(card, n, { day: DAY, said, pics });
      sameSteps(now);
      const open = it.checked ? withToTry(card, n, false) : card;
      assert.equal(withoutFailed(now, n), open, JSON.stringify(card));
      assert.equal(withToTry(now, n, true), withToTry(card, n, true), JSON.stringify(card));
      const got = toTryOf(now).items;
      assert.deepEqual(got.map((x) => x.text), was.items.map((x) => x.text));
      assert.deepEqual(got.map((x) => x.failed), was.items.map((_x, i) => (i === n ? { day: DAY, said, pics } : null)), JSON.stringify(now));
      all = withFailed(all, n, { day: DAY, said, pics });
    });
    sameSteps(all);
    assert.equal(toTryOf(all).failed, was.total);
    for (let n = was.total - 1; n >= 0; n--) all = withoutFailed(all, n);
    assert.equal(all, was.items.reduce((t, it, n) => (it.checked ? withToTry(t, n, false) : t), card));
  }
  assert.ok(steps > 400, `${steps} steps`);
});

test("a card in Review says how many didn't work, and herdr-ws-inbox prints it", () => {
  const it = reviewItem("acme", "ACM-12.md", "/x/ACM-12.md", NOTED);
  const items = [{ text: "Open Billing on the phone", checked: true, failed: null }, { text: "Pull the list down", checked: false, failed: { day: DAY, said: "it stays empty until the app is started anew", pics: [PIC] } }, { text: "Turn the phone", checked: false, failed: null }];
  assert.deepEqual([it.toTryTotal, it.toTryUnchecked, it.toTryFailed, it.toTryItems], [3, 2, 1, items]);
  assert.match(it.text, / — 2 of 3 To try unchecked, 1 didn't work$/);
  assert.match(reviewItem("acme", "ACM-12.md", "/x/ACM-12.md", CARD).text, / — 2 of 3 To try unchecked$/);
  assert.equal(reviewItem("acme", "ACM-1.md", "/x", "---\nstatus: review\n---\nx\n").toTryFailed, 0);

  // In a made-up home, with no engine and no agents.
  const home = realpathSync(mkdtempSync(join(tmpdir(), "to-try-")));
  try {
    const ws = join(home, ".herdr/workspaces/acme"), bin = join(home, "bin");
    mkdirSync(join(ws, "tasks"), { recursive: true });
    mkdirSync(bin);
    writeFileSync(join(ws, "workspace.jsonc"), '{ "name": "Acme", "root": "~/work/acme" }');
    writeFileSync(join(ws, "tasks/ACM-12.md"), NOTED);
    writeFileSync(join(bin, "hc"), "#!/bin/sh\necho '{\"terminals\":[]}'\n");
    chmodSync(join(bin, "hc"), 0o755);
    const run = (...args) => {
      const r = spawnSync(process.execPath, [fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-inbox", import.meta.url)), "--workspace", "acme", ...args], { cwd: home, encoding: "utf8", env: { HOME: home, PATH: `${bin}:/usr/bin:/bin` } });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout;
    };
    assert.match(run(), /ACM-12 .* — 2 of 3 To try unchecked, 1 didn't work/);
    const [card] = JSON.parse(run("--json")).sections.review;
    assert.deepEqual([card.toTryTotal, card.toTryUnchecked, card.toTryFailed, card.toTryItems], [3, 2, 1, items]);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("a note's words on a screen: the day as a person says it, its pictures, and a long line cut", () => {
  const now = new Date(2026, 0, 1, 0, 30).getTime(), small = (day, pics = []) => failedWords({ day, said: "no", pics }, now).small;
  assert.deepEqual([small("2026-01-01"), small("2025-12-31"), small("2025-12-30"), small("2026-01-02", ["a"]), small("2026-01-01", ["a", "b"]), small("2026-99-01")],
    ["Today", "Yesterday", "30 Dec 2025", "2 Jan · 1 picture", "Today · 2 pictures", "2026-99-01"]);
  assert.deepEqual(failedWords({ day: DAY, said: "", pics: [] }, now), { whole: "Didn't work", line: "Didn't work", small: "27 Dec" });
  const long = failedWords({ day: DAY, said: "👋".repeat(300), pics: [] }, now);
  assert.equal(long.whole, "👋".repeat(300));
  assert.equal(long.line, `${"👋".repeat(260)}…`);
});

const FILE = "~/.herdr/workspaces/acme/tasks/acm-12.md";
const STATE = { keep: true, now: new Date(2026, 11, 27, 12).getTime(), files: { [PIC]: "a picture",
  [FILE]: NOTED.replace("id: ACM-12", "id: ACM-12\ntitle: Sign-in page").replace(`  - Picture: ${PIC}\n`, `  - Picture: ${PIC}\n  - Picture: ${pic(9)}\n`) } };
const NOTE = "it stays empty until the app is started anew\nToday · 1 picture"; // the second one isn't there any more

test("Needs you: what didn't work stands under its step; a click on the step ticks it and takes that away, one on the line doesn't", async () => {
  const screen = await open("ws-inbox", { state: STATE }), row = "inbox-review-card:acme/ACM-12";
  assert.ok(screen.text.includes(NOTE), screen.text);
  assert.match(screen.text, /2 of 3 To try unchecked, +1 didn't work/);
  assert.match(screen.control(`${row}-try-1`).tip, /^Tick it, in the card's file\. This takes away what didn't work\.$/);
  assert.equal(screen.control(`${row}-try-2`).tip, "Tick it, in the card's file");
  assert.deepEqual(screen.controls.map((x) => x.id).filter((x) => x.startsWith(`${row}-try-1`)), [`${row}-try-1`], "the line is no button");
  await screen.press(`${row}-try-1`);
  assert.equal(screen.file(FILE), CARD.replace("id: ACM-12", "id: ACM-12\ntitle: Sign-in page").replace("[ ] Pull", "[x] Pull"));
  assert.ok(!screen.has("it stays empty"));
  assert.match(screen.text, /1 of 3 To try unchecked\n/);
  assert.ok(!screen.has("didn't work"));
});

test("Needs you shows what another program wrote on a card within two seconds, and looks at nothing once it isn't shown", async () => {
  const screen = await open("ws-inbox", { state: { ...STATE, files: { [FILE]: CARD } } }), { host } = screen, root = host.full("~/.herdr/workspaces");
  const writes = (file, text) => screen.step("another program writes", () => host.files.write(host.full(file), text));
  assert.ok(!screen.has("didn't work"));
  await screen.wait(3000);
  await writes(FILE, NOTED);
  await screen.wait(2000);
  assert.match(screen.text, /it stays empty until the app is started anew/);
  // Again, twice in a row, and one written while the first is being read.
  await writes(FILE, CARD); await screen.wait(20); await writes(FILE, CARD.replace("- [ ] Turn", "- [x] Turn"));
  await screen.wait(2000);
  assert.match(screen.text, /1 of 3 To try unchecked\n/);
  // A note being typed reads no card.
  const read = () => host.asks.filter((a) => /tasks/.test(`${a.text} ${a.full ?? ""}`)).length, was = read();
  await writes("~/.herdr/workspaces/acme/notes/2026-12-27-1200-x.md", "x");
  await screen.wait(2000);
  assert.equal(read(), was);
  const watched = () => [...host.watches].filter((w) => w.path === root).length;
  assert.equal(watched(), 2, "the switcher's own, and this one");
  await screen.step("another screen", () => host.module("herdr", "ws-tabs").setShared("workspaces.screen", { screen: "terminals" }));
  await screen.wait(1000);
  assert.equal(watched(), 1);
});

test("the board: a card says how many didn't work, and its dialog has them over Notes; without one neither says a word", async () => {
  const board = await open("ws-board", { state: STATE });
  assert.match(board.text, /2 to try, +1 didn't work/);
  await board.press("card-ACM-12");
  assert.match(board.text, /Didn't work\nPull the list down\nit stays empty until the app is started anew\nToday · 1 picture\nNotes/);
  const plain = await open("ws-board", { state: { ...STATE, files: { [FILE]: CARD } } });
  await plain.press("card-ACM-12");
  assert.doesNotMatch(plain.text, /didn't work|\d to try/i);
});
