// What the bottom terminal writes into the layout file, over and over: a block whose mod fits it from the file's own height
// (the sidebar's foot, the workspace's name with the assistant under it) has to come out of it with the height it had.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileOwned, findNode } from "../mods/ws-tabs/drawerfacts.js";
import { BLOCK, ROW, blockPx, blockWant } from "../mods/ws-switcher/assistrow.js";
import { readFileSync } from "node:fs";

const shipped = JSON.parse(readFileSync(new URL("../layouts/workspaces.json", import.meta.url), "utf8"));
const copy = (tree) => JSON.parse(JSON.stringify(tree));

test("the workspace's row stays as tall as its name and the assistant, however often a terminal is shown", () => {
  let file = copy(shipped), shown = copy(shipped);
  const first = blockPx(JSON.stringify(file));
  for (let n = 0; n < 5; n++) {
    const now = findNode(shown, BLOCK).size.px;
    const want = blockWant({ filePx: blockPx(JSON.stringify(file)), now, on: true, ours: true });
    if (want) findNode(shown, BLOCK).size = { px: want }; // layout.resize: a click, on top of the file
    assert.equal(findNode(shown, BLOCK).size.px, first + ROW, `after ${n} terminals`);
    file = fileOwned(copy(shown), file); // layout.set: what's shown becomes the file
    shown = copy(file);
  }
  assert.equal(blockPx(JSON.stringify(file)), first);
});

test("a height the person dragged elsewhere is written, as before", () => {
  const shown = copy(shipped);
  findNode(shown, "sidebar").size = { px: 300 };
  assert.equal(findNode(fileOwned(shown, copy(shipped)), "sidebar").size.px, 300);
});
