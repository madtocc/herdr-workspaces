// The name a phone gave a new space: which one the window puts on (spacefacts.js), and the window doing it, with the
// switcher's own code drawn by scripts/drive.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { open } from "../scripts/drive.mjs";
import { spaceNames } from "../mods/ws-switcher/phone/spacefacts.js";

const ACT = "0123456789abcdef", OTHER = "fedcba9876543210";
const asks = (name, more = {}, { address = "t1", space = "s1", act = ACT, at = 1000 } = {}) => ({ address, state: "live", created_ms: at, labels: { "herdr.space": space, "herdr.tab": "tb1", "ws.phone": `acme/p0123456789/${act}`, "ws.phone.name": "Terminal", "ws.phone.space": name, ...more } });
const space = (id = "s1", more = {}) => ({ id, index: 1, name: "shop", named: false, machine: null, folder: "~/work/acme/shop", active: false, tabs: [{ id: "tb1", index: 1, name: "1", named: false, active: true, panes: 1 }], ...more });

test("a space that has no name of its own gets the asked one, cleaned", () => {
  assert.deepEqual(spaceNames([asks(" Front\npage ")], [space()]), [{ id: "s1", name: "Front page", terminal: "t1", act: ACT }]);
});

test("a space that has a name keeps it, and the word is still due", () => {
  assert.deepEqual(spaceNames([asks("Front page")], [space("s1", { name: "mine", named: true })]), [{ id: "s1", name: "", terminal: "t1", act: ACT }]);
});

test("a space that isn't here, one of another machine, and a terminal of another machine get nothing", () => {
  assert.deepEqual(spaceNames([asks("Front page")], [space("s2")]), []);
  assert.deepEqual(spaceNames([asks("Front page")], [space("s1", { machine: "box" })]), []);
  assert.deepEqual(spaceNames([asks("Front page", {}, { address: "box/t1" })], [space()]), []);
});

test("labels that nobody wrote right, none for a name, and one that's seen to already ask nothing", () => {
  const nothing = [
    asks("Front page", { "ws.phone": "acme" }), asks("Front page", { "ws.phone": `acme/p0123456789/nothex` }), asks("Front page", { "herdr.space": "" }),
    asks(undefined), asks("\u200b \n"), asks("Front page", { "ws.phone.space.in": ACT }), { address: "t1", labels: {} }, { address: "t2" },
  ];
  for (const t of nothing) assert.deepEqual(spaceNames([t], [space()]), [], JSON.stringify(t.labels));
});

test("a word for another start counts for nothing", () => {
  assert.equal(spaceNames([asks("Front page", { "ws.phone.space.in": OTHER })], [space()])[0].name, "Front page");
});

test("two that ask for one space: the older one names it, and both are seen to", () => {
  const two = [asks("Later", {}, { address: "t2", act: OTHER, at: 2000 }), asks("First", {}, { at: 1000 })];
  assert.deepEqual(spaceNames(two, [space()]), [{ id: "s1", name: "First", terminal: "t1", act: ACT }, { id: "s1", name: "", terminal: "t2", act: OTHER }]);
});

// The window: two workspaces with one folder between them, and Herdr's window on a space that a phone's start made.
const NOW = 1760000000000;
const window = async ({ terminals = [asks("Front page")], spaces = [space()], files = {}, more = {} } = {}) => {
  const screen = await open("ws-switcher", { state: {
    keep: true, now: NOW, panes: [], agents: [], terminals, spaces, ...more,
    files: { "~/.herdr/workspaces/acme/workspace.jsonc": JSON.stringify({ name: "Acme", root: "~/work/acme" }), ...files },
  } });
  for (let i = 0; i < 8; i++) await screen.wait(500);
  return {
    renames: screen.asked("run", /space\.rename/).map((a) => JSON.stringify(a)),
    words: screen.asked("exec", /ws\.phone\.space\.in=/).map((a) => JSON.stringify(a)),
    execs: screen.asked("exec").map((a) => JSON.stringify(a)),
  };
};

test("the window names the space once, then says it has, three times at most", async () => {
  const { renames, words, execs } = await window({ terminals: [asks("Front page $(x)")] });
  assert.equal(renames.length, 1);
  assert.match(renames[0], /space\.rename.*s1.*Front page \$\(x\)/);
  assert.equal(words.length, 3, "nobody changes the label here, so it's tried three times and no more");
  assert.ok(words[0].includes(`ws.phone.space.in=${ACT}`) && words[0].includes("t1"), words[0]);
  assert.equal(execs.some((e) => e.includes("Front")), false, "the name never goes to a program");
});

test("the window leaves a name that's there, and says it has seen to the ask", async () => {
  const { renames, words } = await window({ spaces: [space("s1", { name: "mine", named: true })] });
  assert.deepEqual([renames.length, words.length], [0, 3]);
});

test("two asks for one space: one rename, the older one's, and a word for each", async () => {
  const { renames, words } = await window({ terminals: [asks("Later", {}, { address: "t2", act: OTHER, at: 2000 }), asks("First")] });
  assert.equal(renames.length, 1);
  assert.match(renames[0], /First/);
  for (const [t, act] of [["t1", ACT], ["t2", OTHER]]) assert.equal(words.filter((w) => w.includes(t) && w.includes(act)).length, 3, t);
});

test("a window that doesn't lead names nothing and says nothing, and nor does one before this computer's layout is read", async () => {
  // The person's own window is open longer than this one, so it leads.
  const theirs = JSON.stringify({ key: "main-other", home: "/srv/other", ws: null, at: NOW + 10000, since: 1, main: true, pending: false });
  for (const x of [await window({ files: { "~/.herdr/windows/live/main-other.json": theirs } }), await window({ more: { machines: [{ name: null, layout: "loading" }] } })]) {
    assert.deepEqual([x.renames.length, x.words.length], [0, 0]);
  }
});
