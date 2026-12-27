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

// Two workspaces with the same repo: by its folder alone a new space there is Acme's.
const start = (space, tab, who, name = "reviewer") => ({ address: `t-${tab}`, state: "live", labels: { "herdr.space": space, "herdr.tab": tab, "ws.phone": who, "ws.phone.name": name } });
const BY = "p0123456789/0123456789abcdef";
const shop = (id, tabs = [{ id: `tb-${id}`, index: 1, name: "1", named: false, active: true, panes: 1 }]) => ({ id, index: 1, name: "shop", named: false, folder: "/srv/shared/shop", machine: null, active: false, tabs });
const both = (more) => ({
  keep: true, panes: [], agents: [],
  files: Object.fromEntries([["acme", "Acme"], ["blog", "Blog"]].map(([id, name]) => [`~/.herdr/workspaces/${id}/workspace.jsonc`, JSON.stringify({ name, root: `~/work/${id}`, folders: ["/srv/shared/shop"] })])),
  ...more,
});

test("A session that a phone started: its space joins the workspace that was chosen, its tab gets its name, the space keeps its own", async () => {
  const screen = await open("ws-switcher", { state: both({ spaces: [shop("s-phone"), shop("s-plain"), shop("s-gone")], terminals: [start("s-phone", "tb-s-phone", `blog/${BY}`), start("s-gone", "tb-s-gone", `nowhere/${BY}`), start("s-plain", "tb-s-plain", "blog")] }) });
  for (let i = 0; i < 4; i++) await screen.wait(5000);
  const assigned = screen.shared("workspaces.assigned");
  assert.equal(assigned["s-phone"], "blog");
  assert.equal(assigned["s-plain"], "acme", "a label that isn't exactly so is none");
  assert.equal(assigned["s-gone"], "acme", "a workspace that isn't there");
  assert.equal(screen.asked("run", /tab\.rename.*tb-s-phone.*reviewer/).length, 1);
  assert.equal(screen.asked("run", /space\.rename/).length, 0);
});

test("A phone's session in a space that has a workspace, or is kept out of all, moves nothing, and a tab's own name stays", async () => {
  const named = [{ id: "tb-a", index: 1, name: "mine", named: true, active: true, panes: 1 }];
  const screen = await open("ws-switcher", { state: both({ spaces: [shop("s-a", named), shop("s-out"), shop("s-new")], terminals: [start("s-a", "tb-a", `blog/${BY}`), start("s-out", "tb-s-out", `blog/${BY}`)], shared: { "workspaces.assigned": { "s-a": "acme", "s-out": false } } }) });
  for (let i = 0; i < 4; i++) await screen.wait(5000);
  assert.deepEqual({ ...screen.shared("workspaces.assigned") }, { "s-a": "acme", "s-out": false, "s-new": "acme" });
  assert.equal(screen.asked("run", /tab\.rename.*tb-a/).length, 0);
});

test("Pictures from a phone: once a day the command that takes away old ones is asked, also with the phone's part off", async () => {
  const files = { "~/.herdr/phone/switch": "off\n", "~/.herdr/phone/pictures/p0123456789/0123456789abcdef.json": "{}" };
  const tidied = async (more) => { const screen = await open("ws-switcher", { state: { keep: true, ...more } }); for (let i = 0; i < 4; i++) await screen.wait(5000); return screen.asked("exec", /herdr-ws-phone.*--tidy/).length; };
  assert.equal(await tidied({ files }), 1);
  assert.equal(await tidied({ files: { "~/.herdr/phone/switch": "on\n" } }), 0, "no pictures, nothing to ask");
});
