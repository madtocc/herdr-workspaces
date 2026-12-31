// What a card says once a pull request was opened from its checkout (prlearntfacts.js): the window's watch and a phone write it alike.
import test from "node:test";
import assert from "node:assert/strict";
import { withLearnt, withOpened } from "../mods/ws-switcher/prlearntfacts.js";

const URL1 = "https://github.com/acme/shop/pull/7", at = { url: URL1, branch: "feat/cart", trees: ["/w/cart"], home: "/h", repo: "shop", root: "/w/acme" };
const plain = (more) => `---\nid: ACM-1\nstatus: doing\n${more}---\nText.\n`;
const spec = (head, rows) => `---\nid: ACM-1\nspec: acme/cart\nstatus: doing\n${head}---\n\n## Slices\n\n| Slice | What | Repo | Status | Branch | PR | Started |\n|---|---|---|---|---|---|---|\n${rows.map((r) => `| ${r.join(" | ")} |`).join("\n")}\n`;
const cells = (text) => text.split("\n").filter((l) => /^\| S\d/.test(l)).map((l) => l.includes(URL1) || l.includes("#7"));

test("a card is this checkout's by its branch and worktree, or by being the one it was opened from", () => {
  assert.match(withOpened(plain("branch: feat/cart\nworktree: /w/cart\n"), at), /^pr: https.*\/7$/m);
  assert.equal(withOpened(plain("branch: feat/cart\nworktree: /w/other\n"), at), null);
  assert.equal(withOpened(plain("branch: feat/cart\n"), at), null, "another repo may have a branch of that name");
  assert.match(withOpened(plain("branch: feat/cart\n"), { ...at, from: true }), /^pr: /m);
  assert.equal(withOpened(plain("branch: feat/else\n"), { ...at, from: true }), null);
  assert.equal(withOpened(plain("branch: feat/cart\nworktree: /w/cart\npr: https://github.com/acme/shop/pull/3\n"), at), null, "it names another one already");
  const has = plain(`branch: feat/cart\nworktree: /w/cart\npr: ${URL1}\n`);
  assert.equal(withOpened(has, at), has, "this very one: its card, and nothing to write");
});

test("a spec's card gets it in the rows of that branch in that repo, and in pr: only while they name one repo", () => {
  const one = withOpened(spec("", [["S1", "a", "shop", "doing", "feat/cart", "", ""], ["S2", "b", "shop", "doing", "feat/more", "", ""]]), at);
  assert.deepEqual(cells(one), [true, false]);
  assert.match(one, /^pr: /m);
  const two = withOpened(spec("", [["S1", "a", "shop", "doing", "feat/cart", "", ""], ["S2", "b", "app", "doing", "feat/cart", "", ""]]), at);
  assert.deepEqual(cells(two), [true, false]);
  assert.doesNotMatch(two, /^pr: /m);
  assert.equal(withOpened(spec("", [["S1", "a", "app", "doing", "feat/cart", "", ""]]), at), null, "another repo's");
  assert.match(withOpened(spec("folder: shop\n", [["S1", "a", "", "doing", "feat/cart", "", ""]]), at), /^pr: /m, "no repo named: the card's folder");
});

test("a merged one's link stays out of the rows until the merge closes them", () => {
  const t = { repo: "shop", branch: "feat/cart", home: "", main: true, multi: false }, text = spec("", [["S1", "a", "shop", "doing", "feat/cart", "", ""]]);
  assert.deepEqual(cells(withLearnt(text, t, { url: URL1, state: "merged" })), [false]);
  assert.deepEqual(cells(withLearnt(text, t, { url: URL1, state: "open" })), [true]);
});
