// How a spec's slices are built: one slice at a time, or each repo's together on one branch, in one repo or several
// (mods/ws-board/buildfacts.js). The dialog is the board's own, drawn and pressed (scripts/drive.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";
import { buildMessage, buildSays, styleApplies, styleToShow } from "../mods/ws-board/buildfacts.js";
import { sliceCardLine } from "../mods/ws-board/shapefacts.js";
import { styleLine } from "../mods/ws-specs/viewfacts.js";

const ID = "acme/gift";
const row = (slice, repo, after = [], criteria = [1]) => ({ slice, repo, after, criteria, title: `${slice} Work`, card: "ACM-9", key: slice });
const planOf = (build, x = {}) => ({ parent: { id: "ACM-9", file: "/h/tasks/acm-9.md" }, spec: ID, specFile: "/h/specs/gift/spec.md", fromSpec: true, rows: true, build, out: [], notIn: [], count: build.length, failures: 2, ...x });
const TWO = planOf([row("S1", "api"), row("S2", "web", ["S1"], [2]), row("S3", "api", ["S1"], [3])]);
const ONE = planOf([row("S1", "api"), row("S2", "api", ["S1"], [2])]);
const how = (plan, style, o = {}) => buildMessage(plan, { style, workspace: "Acme", ...o }).split("\nHow:\n")[1];
const said = (plan, style) => buildSays(plan, { style }).map((x) => x.text).join("");

test("The style counts for a spec's slices, two or more, in one repo or several", () => {
  assert.equal(styleApplies(ONE), true);
  assert.equal(styleApplies(TWO), true);
  assert.equal(styleApplies(planOf([row("S1", "api")])), false);
  assert.equal(styleApplies(planOf([])), false);
  for (const kind of ["group", "loose"]) assert.equal(styleApplies({ ...TWO, kind }), false, kind);
  assert.equal(styleApplies({ ...TWO, parent: null }), false);
  assert.equal(styleToShow({ style: "together" }, { shown: "slices", plan: TWO }), "together");
});

test("Several repos, together: a branch, a review and a done per repo, and --chain once the contract is settled", () => {
  const h = how(TWO, "together");
  assert.ok(h.startsWith("Build style: together on one branch.\n"));
  assert.match(h, /One worktree and one branch per repo for the whole spec \(if a repo has one already, use it\): S1 and S3 in api; S2 in web\./);
  assert.match(h, /each slice is one commit/);
  assert.match(h, /Settle the contract the repos share .* before S2 starts: .*spec start acme\/gift <slice> --chain once the slice it waits for has started/);
  assert.match(h, /Once a repo's slices are all built, have one reviewer check them together .*spec review acme\/gift --batch <file>/);
  assert.match(h, /herdr-ws-spec spec done acme\/gift S1 S3 \(api\); herdr-ws-spec spec done acme\/gift S2 \(web\)\./);
  assert.match(h, /F1 to F2.*Have the last repo's reviewer .*the spec done that finishes the spec waits for them/);
  assert.match(said(TWO, "together"), /each repo's slices in order on one branch, a commit per slice, one review per repo, stop in Review/);
  // Repos that don't wait for each other have nothing to settle.
  const apart = how(planOf([row("S1", "api"), row("S2", "web")]), "together");
  assert.match(apart, /The repos don't wait for each other: build them side by side\./);
  assert.doesNotMatch(apart, /--chain/);
  // One that waits for a slice another agent is on, in another repo, still has a contract to settle.
  const beside = (code) => how(planOf([row("S2", "web", ["S1"]), row("S3", "web")], { out: [{ slice: "S1", repo: "api", code, why: "w" }, { slice: "S4", repo: "app", code: "agent", why: "w" }] }), "together");
  assert.match(how(planOf([row("S2", "web", ["S1"]), row("S3", "app")], { out: [{ slice: "S1", repo: "api", code: "agent", why: "w" }] }), "together"), /before S2 starts: .*--chain/);
  assert.doesNotMatch(beside("finished"), /--chain/);
  // The spec not read: the rows kept by hand, no command named that would refuse.
  const hand = how({ ...TWO, fromSpec: false }, "together");
  assert.doesNotMatch(hand, /--chain|spec done|--batch/);
  assert.match(hand, /Then it can be built while that one still is\./);
});

test("Several repos, one slice at a time: each reviewed before the ones that wait for it", () => {
  const h = how(TWO, "slices");
  assert.ok(h.startsWith("Build style: one slice at a time.\n"));
  assert.match(h, /Start a slice only once the slices it waits for are built and reviewed\./);
  assert.doesNotMatch(h, /--chain|--batch <file>/);
  assert.match(said(TWO, "slices"), /one branch per repo, a commit per slice, a reviewer on each slice/);
});

test("One repo keeps its own words in both styles", () => {
  assert.match(how(ONE, "together"), /All 2 slices are in api: build them in this order on one branch/);
  assert.doesNotMatch(how(ONE, "together"), /--chain/);
  assert.match(said(ONE, "together"), /in order on one branch, a commit per slice, one review of them together/);
  assert.match(said(ONE, "slices"), /one slice at a time, a commit and a reviewer for each/);
});

test("Both styles say what a review holds up; one slice's message has no style and no gate", () => {
  for (const plan of [ONE, TWO]) for (const [style, per] of [["slices", "slice"], ["together", "repo"]]) {
    const h = how(plan, style);
    assert.ok(h.includes(`- One independent reviewer per ${per}. Add a second, adversarial review only where the change touches permissions, privacy fences, signing, sandboxing or destructive cleanup.`));
    assert.match(h, /- Only P0 and P1 findings block spec done and need another review, of the fix alone\. P2 and P3 go in LATER\.md, or in one quick pass by the .* implementer while it's below 220K context, with no fresh review after it\./);
  }
  const single = planOf([row("S1", "api")]);
  assert.equal(how(single, "together"), how(single, "slices"));
  assert.doesNotMatch(how(single, "slices"), /Build style|LATER\.md/);
});

test("The gear's line and a card agent's line say each repo is built on one branch and reviewed once", () => {
  assert.equal(styleLine("together"), "Build slices… builds each repo's slices in order on one branch, then has each repo reviewed once.");
  assert.doesNotMatch(styleLine("slices"), /either way/);
  assert.match(sliceCardLine({ on: true, spec: ID, info: { state: "found" }, file: "x.md" }), /each repo's slices in order on one branch and reviewed once .*spec start acme\/gift <slice> --chain/);
});

// --- The dialog ---

const SPEC = (slices) => `---\ntitle: "Gift"\nstatus: accepted\nproposed_by: claude t2\naccepted_by: you\naccepted_at: 2026-01-10\ndecisions: []\ndocuments: []\n---\n\n# Gift\n\n## Problem\n\nBuyers want to give one.\n\n## Acceptance criteria\n\n1. It's bought once. (P0)\n2. It's redeemed once. (P0)\n\n## Slices\n\n| Slice | What it delivers | Repo | Depends on | Criteria |\n|---|---|---|---|---|\n${slices.map(([s, repo, after, c]) => `| ${s} | Work of ${s} | ${repo} | ${after} | ${c} |`).join("\n")}\n\n## Open questions\n\nNone.\n`;
const WS = "~/.herdr/workspaces/acme", CARD = `${WS}/tasks/acm-9.md`;
async function dialog(slices) {
  const rows = slices.map(([s, repo]) => `| ${s} | Work of ${s} | ${repo} | todo | | | | |`).join("\n");
  const state = { keep: true, files: {
    [`${WS}/specs/gift/spec.md`]: SPEC(slices),
    [`${WS}/decisions/.specs.json`]: JSON.stringify({ [ID]: { status: "accepted", origin: "herdr", accepted_ts: "2026-01-10T09:00:00.000Z", kept: true } }),
    [CARD]: `---\nid: ACM-9\ntitle: Gift\nstatus: todo\nspec: ${ID}\n---\n\n## Slices\n\n| Slice | Title | Repo | Status | Branch | PR | Terminal | Started |\n|---|---|---|---|---|---|---|---|\n${rows}\n`,
  } };
  const board = await open("ws-board", { state });
  await board.press("build-ACM-9");
  await board.wait(500);
  return board;
}
const SLICES = [["S1", "api", "", 1], ["S2", "web", "S1", 2]];

test("The dialog offers both styles for a spec over two repos, and an edited message says which one it still tells", async () => {
  const s = await dialog(SLICES);
  assert.ok(s.has("How it's built"));
  assert.ok(s.has("a reviewer on each slice"));
  await s.press("bd-style-together");
  assert.ok(s.has("one review per repo"));
  await s.press("bd-show");
  await s.type("bdText", "Mind the tests. Build style: together on one branch.");
  assert.ok(!s.has("You edited the message, so it still says"));
  await s.press("bd-style-slices");
  assert.ok(s.has("You edited the message, so it still says together on one branch."));
  assert.match(s.control("bdText").words, /^Mind the tests\./);
  await s.press("bd-rewrite");
  assert.match(s.control("bdText").words, /^Build the slices of spec acme\/gift/);
  assert.ok(!s.has("You edited the message, so it still says"));
});

test("The dialog offers no style for a spec of one slice", async () => {
  const s = await dialog(SLICES.slice(0, 1));
  assert.ok(s.has("First message"));
  assert.ok(!s.has("How it's built"));
});
