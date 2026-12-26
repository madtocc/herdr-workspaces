// The switcher's dialogs, drawn and pressed with scripts/drive.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";

test("New space asks for its folder also with no workspace chosen", async () => {
  const screen = await open("ws-new-menu", { state: "empty" });
  await screen.press("space-in");
  assert.equal(screen.control("folderIn").kind, "text box");
  assert.ok(screen.has("Shows under All spaces."));
});
