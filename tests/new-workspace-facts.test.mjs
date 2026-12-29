// How a workspace is made (phone/newwsfacts.js): the window's New workspace and a phone's write by it.
// The expected texts are what main.js's own functions answered before they moved there.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { open } from "../scripts/drive.mjs";
import { configText, freeColor, idFor, indexLines, indexText, instructionsStarter, withIndex, withoutIndex } from "../mods/ws-switcher/phone/newwsfacts.js";

const HEADER = "# Written by the ws-switcher mod for herdr-ws-agent. Don't edit: it's rewritten.\n";
const config = (name, color, root, folders) => `// A Herdr workspace. The switcher above the spaces list reads this file;
// edits apply at once. Comments and trailing commas are fine.
{
  // Shown in the switcher.
  "name": ${name},
  // Its mark: ansi1..ansi6 (theme colors) or "#rrggbb".
  "color": ${color},
  // The folder the work lives in. A space whose terminal is under it joins
  // this workspace, and so does a space made while this workspace is shown.
  "root": ${root},
  // The repos and folders used here: relative to root, or absolute (~ works)
  // for one that lives elsewhere. The switcher lists them to open as spaces.
  // Empty: the root itself when it's a project (a git repo, or files of its own
  // and no repo inside), else the folders in root, read as the menu opens.
  "folders": [
${folders}
  ],
  // What every agent started here is told (Claude, Codex, Antigravity, Pi), on top of each
  // repo's own CLAUDE.md / AGENTS.md. Default: AGENTS.md next to this file.
  // "instructions": "AGENTS.md",
  // The task board (ws-board). All optional; these are the defaults.
  // "board": { "columns": ["backlog", "todo", "doing", "review", "done"],
  //            "agent": "claude", "start": "doing", "finish": "review" },
}
`;

const def = (id, more = {}) => ({ id, root: `/h/work/${id}`, instructions: `/h/.herdr/workspaces/${id}/AGENTS.md`, folders: [], children: [], ...more });
const ACME = def("acme", { root: "/h/work/Acme", folders: ["/h/work/Acme/api", "/h/else/docs"], children: ["api", "web"] });
const BLOG = def("blog", { folders: ["/h/work/blog", "/h/a\tb"] });

test("workspace.jsonc reads as main.js wrote it", () => {
  const name = 'Say "hi" \\ there\u2028now';
  assert.equal(configText(name, "ansi6", `~/work/${name}`, []),
    config('"Say \\"hi\\" \\\\ there\u2028now"', '"ansi6"', '"~/work/Say \\"hi\\" \\\\ there\u2028now"', ""));
  assert.equal(configText("Acme", "#112233", "~/work/acme", ["api", "/x/docs"]),
    config('"Acme"', '"#112233"', '"~/work/acme"', '    "api",\n    "/x/docs",'));
});

test(".index reads as main.js wrote it: worktree lines, a path with a tab left out", () => {
  const tabbed = def("bad", { root: "/h/wo\trk", folders: ["/h/x"], children: ["x"] });
  assert.equal(indexText([ACME, tabbed, BLOG, def("broken", { error: "nope" })]), HEADER + [
    "ws\tacme\t/h/work/Acme\t/h/.herdr/workspaces/acme/AGENTS.md",
    "dir\tacme\t/h/work/Acme\troot",
    "dir\tacme\t/h/work/Acme/api",
    "dir\tacme\t/h/else/docs",
    "repo\tacme\tapi",
    "repo\tacme\tweb",
    "repo\tacme\tdocs",
    "ws\tblog\t/h/work/blog\t/h/.herdr/workspaces/blog/AGENTS.md",
    "dir\tblog\t/h/work/blog\troot",
    "dir\tblog\t/h/work/blog\troot",
    "repo\tblog\tblog",
  ].join("\n") + "\n");
  assert.equal(indexText([]), HEADER);
  assert.deepEqual(indexLines(tabbed), []);
});

test("an id comes of the folder's name, and skips the taken ones", () => {
  const free = () => false, has = (...ids) => (id) => ids.includes(id);
  assert.equal(idFor("My Shop 2", free), "my-shop-2");
  assert.equal(idFor("Café Zoë", free), "caf-zo");
  assert.equal(idFor("!!!", free), "workspace");
  assert.equal(idFor("!!!", has("workspace")), "workspace-2");
  assert.equal(idFor("Shop", has("shop")), "shop-2");
  assert.equal(idFor("Shop", has("shop", "shop-2")), "shop-3");
});

test("the colour is the first nobody has, then goes round by how many there are", () => {
  assert.equal(freeColor([], 0), "ansi6");
  assert.equal(freeColor(["ansi6", "ansi3", "#fff000", null], 4), "ansi4");
  assert.equal(freeColor(new Set(["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"]), 7), "ansi3");
});

test("a workspace's lines are added to .index and taken out again", () => {
  const before = indexText([ACME, BLOG]), made = def("garden");
  const after = withIndex(before, made);
  assert.equal(after, indexText([ACME, BLOG, made]));
  assert.equal(withIndex(after, made), after);
  assert.equal(withoutIndex(after, "garden"), before);
  // No file yet: a header first.
  assert.equal(withIndex(null, made), indexText([made]));
  assert.equal(withIndex("", made), indexText([made]));
  assert.equal(withoutIndex(indexText([made]), "garden"), HEADER);
  // Nothing to say of it: the text stays.
  assert.equal(withIndex(before, def("nowhere", { root: "" })), before);
  // Lines of a workspace that's gone, under the same id, don't stay in front.
  const stale = indexText([def("garden", { root: "/h/old" }), ACME]);
  assert.equal(withIndex(stale, made), indexText([ACME, made]));
  // Only that id: not one that begins with it, nor a path that is it.
  const two = indexText([def("acme-2"), def("x", { folders: ["acme"] })]);
  assert.equal(withoutIndex(two, "acme"), two);
});

const press = async (state) => {
  const screen = await open("ws-switcher", { state: { keep: true, ...state } });
  await screen.press("ws-current");
  await screen.press("ws-new");
  await screen.wait(1000);
  return screen;
};

test("New workspace in the window writes the folder's workspace and shows it", async () => {
  // A folder under that id that's no workspace (no workspace.jsonc) stands in the way too.
  const shop = JSON.stringify({ name: "Shop", color: "ansi6", root: "~/work/shop" });
  const screen = await press({ pickFolder: "~/work/Garden", files: { "~/work/Garden/notes.md": "x", "~/.herdr/workspaces/garden/": null, "~/.herdr/workspaces/shop/workspace.jsonc": shop } });
  assert.equal(screen.file("~/.herdr/workspaces/garden-2/workspace.jsonc"), configText("Garden", "ansi3", "~/work/Garden", []));
  assert.equal(screen.file("~/.herdr/workspaces/garden-2/AGENTS.md"), instructionsStarter("Garden"));
  assert.equal(screen.shared("workspaces.active"), "garden-2");
  assert.ok(screen.file("~/.herdr/workspaces/.index").includes("\nws\tgarden-2\t"));
});

test("New workspace on a folder a workspace has shows that one and writes none", async () => {
  const screen = await press({ pickFolder: "~/work/blog" });
  assert.equal(screen.shared("workspaces.active"), "blog");
  assert.equal(screen.file("~/.herdr/workspaces/blog-2/workspace.jsonc"), null);
  assert.ok(screen.asked("toast", /already uses that folder/).length);
});

test("New workspace while a phone makes one of that folder: at whatever moment, there's one", async () => {
  const theirs = { workspace: configText("Garden", "ansi3", "~/work/Garden", []), agents: instructionsStarter("Garden") }, at = "~/.herdr/workspaces/garden";
  let moments = 0, shown = 0;
  for (let k = 0; ; k++) {
    const screen = await open("ws-switcher", { state: { keep: true, pickFolder: "~/work/Garden", files: { "~/work/Garden/notes.md": "x" } } }), { host } = screen, soon = host.soon.bind(host);
    await screen.press("ws-current");
    // The phone's is there right before the k-th of what the window asks for that has to do with it, until it has written its own.
    let i = 0, lists = 0, there = false, late = false;
    host.soon = (what, make, ms) => soon(what, (...a) => {
      const all = /^listing .*\/workspaces$/.test(what);
      if (host.files.has(host.full(`${at}/workspace.jsonc`)) || !(all || /folder picker|\/garden|needs-you/.test(what))) return make(...a);
      if (all) lists++;
      if (i++ === k) { there = true; late = lists > 2 || (lists === 2 && !all); host.files.write(host.full(`${at}/workspace.jsonc`), theirs.workspace); host.files.write(host.full(`${at}/AGENTS.md`), theirs.agents); }
      return make(...a);
    }, ms);
    await screen.press("ws-new");
    await screen.wait(1000);
    if (!there) break;
    moments++;
    assert.deepEqual(screen.shared("workspaces.defs").filter((d) => d.root.endsWith("/work/Garden")).map((d) => d.id), ["garden"], String(k));
    // After its last look the window can only find the name taken as it writes.
    if (!late) { shown++; assert.equal(screen.shared("workspaces.active"), "garden", String(k)); }
  }
  assert.ok(moments > 4 && shown > 3, `${moments} ${shown}`);
});

test("the real launcher reads the lines", (t) => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "newws-facts-")));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  console.log("HOME", home);
  const put = (at, text, mode) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, text, { mode }); };
  for (const name of ["trash", "gio"]) put(`${home}/stand-ins/${name}`, "#!/bin/sh\nexit 1\n", 0o755);
  const root = `${home}/work/garden`, dir = `${home}/.herdr/workspaces/garden`;
  fs.mkdirSync(root, { recursive: true });
  put(`${dir}/AGENTS.md`, `${instructionsStarter("Garden")}GARDEN-RULES: water at dawn.\n`);
  const told = (index) => {
    put(`${home}/.herdr/workspaces/.index`, index);
    const r = spawnSync(path.resolve(import.meta.dirname, "../mods/ws-switcher/bin/herdr-ws-agent"), ["--print-instructions"],
      { cwd: root, env: { HOME: home, PATH: `${home}/stand-ins:/usr/bin:/bin`, HERDR_WS_AGENT_DRY: "1" }, encoding: "utf8", timeout: 20000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const made = def("garden", { root, instructions: `${dir}/AGENTS.md` });
  // Another workspace lists the folder, and comes first: its root's line is what wins the tie.
  const other = indexText([def("acme", { root: `${home}/work/acme`, instructions: `${home}/none.md`, folders: [root] })]);
  assert.doesNotMatch(told(other), /GARDEN-RULES/);
  const got = told(withIndex(other, made));
  assert.match(got, /GARDEN-RULES: water at dawn\./);
  assert.doesNotMatch(got, /What every agent \(Claude/); // the starter's comment isn't sent
});
