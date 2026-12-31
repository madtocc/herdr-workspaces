// The Open a pull request dialog's Generate through prprompt.js: an agent's answer reaches the boxes (what the agent is told: phone-git-words.test.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";

test("Generate asks an agent, and fills the title and the text", async () => {
  const said = JSON.stringify({ structured_output: { title: "feat: search invoices", body: "Finds an invoice." }, result: "" });
  const screen = await open("ws-changes", { props: { dialog: "pr", root: "/Users/demo/work/acme/api.wt/search", branch: "feat/search", base: "main", baseRef: "origin/main", ahead: 1, workspace: "acme" },
    state: { keep: true, programs: { "claude": said, "sh": said } } });
  await screen.wait(500);
  await screen.press("pr-generate");
  await screen.wait(1000);
  assert.ok(screen.has("Drafted with"), screen.text);
  assert.match(screen.text, /feat: search invoices/);
});
