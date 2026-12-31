// Which repos on GitHub a workspace has for a phone, and in which checkouts it may do something (phone/remotes.js).
import test from "node:test";
import assert from "node:assert/strict";
import { world, mac, endAll } from "./phone-code-world.mjs";

test.after(endAll);
const MAC = { skip: process.platform !== "darwin" && "git's box is the Mac's own", timeout: 60000 };

test("a workspace's repos by name, its checkouts, and what only the Mac may do", MAC, async () => {
  const w = world(), { worker: { remotes, reads } } = await mac(w);
  const { repos, none } = await remotes.of("acme");
  assert.deepEqual([repos.map((r) => [r.host, r.repo, r.name, r.places.map((p) => p.branch ?? p.name)]), none], [[["github.com", "Acme/shop", "shop", ["main", "feat/cart"]]], undefined]);
  assert.match(repos[0].key, /^r[0-9a-f]{12}$/);
  assert.equal((await remotes.find("acme", repos[0].key)).repo, "Acme/shop");
  const garden = (await remotes.of("garden")).repos[0];
  await assert.rejects(remotes.find("acme", garden.key), { word: "not_there" });
  const places = await reads.files.fence.places("acme"), key = (at) => places.find((p) => p.at === at).key;
  assert.equal((await remotes.may("acme", key(w.cart))).repo.branch, "feat/cart");
  assert.equal((await remotes.may("acme", key(`${w.h}/work/acme`))).why, "mac", "a folder that's in no repo");
  await assert.rejects(remotes.may("garden", key(w.cart)), { word: "not_there" });
  w.off("garden");
  await assert.rejects(remotes.of("garden"), { word: "not_there" });
  // A repo with a folder of a switched-off workspace in it is in no list, and which one it was isn't said.
  w.put(".herdr/workspaces/garden/workspace.jsonc", { name: "Garden", root: `${w.shop}/inner`, folders: [] });
  w.put("work/acme/shop/inner/a.txt", "a");
  const m = await mac(w), its = m.worker;
  assert.equal((await its.remotes.may("acme", key(w.shop))).why, "mac");
  assert.deepEqual((await its.remotes.of("acme")).repos, []);
});
