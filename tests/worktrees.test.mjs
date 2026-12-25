// The Worktrees screen, drawn and pressed with scripts/drive.mjs on the demo workspaces.
import { test } from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";

const SEARCH = "~/work/acme/api.wt/search"; // the demo's worktree that's 3 commits behind main

test("Update merges main into that branch, once, and the row says so", async () => {
  const screen = await open("ws-worktrees");
  assert.match(screen.text, /feat\/search .*3 behind main/);
  await screen.press(`up-${SEARCH}`);
  assert.equal(screen.asked("exec", /merge --no-edit origin\/main/).length, 1);
  assert.equal(screen.asked("toast", "Merged main into feat/search").length, 1);
  assert.doesNotMatch(screen.text, /feat\/search .*behind main/);
});

test("Remove asks first, and only its own Remove takes the worktree away", async () => {
  const screen = await open("ws-worktrees");
  await screen.press(`rm-${SEARCH}`);
  assert.equal(screen.asked("exec", "worktree remove").length, 0);
  await screen.press("wt-remove-cancel");
  assert.ok(screen.has("feat/search"));
  await screen.press("rm-~/work/acme/api.wt/totals");
  await screen.press("wt-remove-go");
  assert.equal(screen.asked("exec", /worktree remove .*api\.wt\/totals/).length, 1);
  assert.ok(!screen.has("fix/totals"));
});
