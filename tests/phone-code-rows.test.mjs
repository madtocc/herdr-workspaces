// Settings > Phone lists what a phone did with a repo, a pull request, a worktree or a file. A press's word has to be in three lists (presses.js RUNS,
// looked.js THINGS, ws-settings/phonelists.js), and one that's missing in any of them is dropped without a word. So each goes the whole way here.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { Presses } from "../mods/ws-switcher/phone/presses.js";
import { Looked } from "../mods/ws-switcher/phone/looked.js";
import { DID_ABOUT, didView, kept } from "../mods/ws-settings/phonelists.js";

const S = "Shop · feat/cart", P = "Shop #12 · feat/cart";
const ROWS = [
  ["pr-merge", P, "squash", `Merged ${P} (squash)`], ["pr-merge", P, "queue", `Put ${P} into the merge queue`], ["pr-ready", P, undefined, `Marked ${P} ready`],
  ["pr-open", S, "draft", `Opened a draft pull request: ${S}`], ["pr-open", S, "ready", `Opened a pull request: ${S}`], ["pr-text", S, undefined, `Had a pull request's text written: ${S}`],
  ["commit", S, "4 files", `Committed 4 files in ${S}`], ["commit", S, "1 file", `Committed 1 file in ${S}`], ["push", S, undefined, `Pushed ${S}`], ["pull", S, undefined, `Pulled ${S}`],
  ["tree-open", S, undefined, `Made a worktree: ${S}`], ["tree-update", S, undefined, `Updated the worktree ${S}`], ["tree-remove", S, "lost", `Removed the worktree ${S}, with what was unsaved`],
  ["hand-over", P, "checks+conflicts", `Handed failing checks and conflicts of ${P} to an agent`],
  ["file", `${S}: docs/plan.md`, "save", `Changed docs/plan.md in ${S}`], ["file", `${S}: docs/plan.md`, "back", `Put docs/plan.md in ${S} back`], ["file", `${S}: AGENTS.md`, "save-steers", `Changed AGENTS.md in ${S}, which agents follow`],
  ["file", `${S}: AGENTS.md`, "back-steers", `Put AGENTS.md in ${S} back, which agents follow`], ["file", "docs/a · b: c.md", "save", "Changed docs/a · b: c.md in Shop", "Shop"],
  ["button", "Web", "start", "Started Web in Shop · feat/cart", S], ["button", "Web", "stop", "Stopped Web"], ["button", "Web", "again", "Started again: Web in Shop", "Shop"], ["button", "Web", "allow", "Allowed and started Web"],
];
test("each press is a row while it runs, says what it did, and is none when nothing was done", () => {
  const d = fs.mkdtempSync(`${os.tmpdir()}/code-rows.`), file = `${d}/looked.json`, now = Date.now();
  try {
    const looked = new Looked({ file, homes: { all: () => [{ id: "acme", name: "Acme" }] } }), phones = () => [{ id: "p0123456789", name: "Ann's phone" }];
    const presses = new Presses({ file: `${d}/sets.jsonl`, gate: { looked }, phones }), row = () => { looked.write(); return didView([], { things: kept(fs.readFileSync(file, "utf8")).things, now: now + 1000, most: 100 }).days.flatMap((x) => x.rows); };
    for (const [i, [what, on, how, words, item]] of ROWS.entries()) for (const end of ["in", "no"]) {
      const x = { act: `${i}`.padStart(15, "0") + (end === "in" ? "a" : "b"), phone: "p0123456789", ws: "acme", what: "x", sum: "0", state: "new" }, before = row().length;
      presses.known(); presses.begin(x, { was: null, to: 1, look: { what, on, ...(how && { how }), ...(item && { item }) } });
      assert.match(row()[0]?.what ?? `${what}: no row`, /^May have /);
      presses.end(x, end);
      const all = row(); assert.equal(all.length, before + (end === "in" ? 1 : 0), `${what} ${end}`);
      if (end === "in") assert.deepEqual([all[0].whole, all[0].phone, all[0].place], [words, "Ann's phone", "Acme"]);
    }
    assert.match(DID_ABOUT, /every commit, merge, run button and changed file/);
    looked.stop();
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});
