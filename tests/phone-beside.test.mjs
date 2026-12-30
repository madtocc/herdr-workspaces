// Which folders a phone may make a workspace of (phone/beside.js), and the message it signs for one (phone/newwssigned.js).
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { mac, sha, until } from "./phone-start-world.mjs";
import { Beside } from "../mods/ws-switcher/phone/beside.js";
import { Worker } from "../mods/ws-switcher/phone/worker.js";
import { placeKey } from "../mods/ws-switcher/phone/fence.js";
import { messageOf, otherVersion, partsOf } from "../mods/ws-switcher/phone/newwssigned.js";
import { unbase64, verified } from "../mods/ws-switcher/signfacts.js";

const VECTORS = JSON.parse(fs.readFileSync(new URL("./phone-newws-vectors.json", import.meta.url), "utf8"));
const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
const git = (at, ...a) => execFileSync("git", ["-c", "user.name=Ann", "-c", "user.email=ann@example.com", "-C", at, ...a], { stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });
const repo = (at) => { fs.mkdirSync(at, { recursive: true }); git(at, "init", "-q"); git(at, "commit", "-q", "--allow-empty", "-m", "one"); };

// workspaces: { id: { name, root, folders, … } }, `~` the home. folders: those that are there, below it. at: where the home lies in its temp folder.
function world({ workspaces, folders = [], off = [], at = "", before = () => {} }) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "beside-"))), h = path.join(top, at), w = {
    top, h, dir: (...n) => { for (const x of n) fs.mkdirSync(path.join(h, x), { recursive: true }); }, off: (...ids) => fs.writeFileSync(`${h}/off.json`, JSON.stringify(ids)),
    set: (id, c) => { fs.mkdirSync(`${h}/.herdr/workspaces/${id}`, { recursive: true }); fs.writeFileSync(`${h}/.herdr/workspaces/${id}/workspace.jsonc`, typeof c === "string" ? c : JSON.stringify(c)); },
    // The Mac's part anew, so nothing is known from before.
    begin() {
      const m = (w.m = mac(h)), l = m.line(), b = (w.b = new Beside({ reads: m.reads, long: 3000 })); ends.push(() => m.stop());
      w.ask = () => m.ask(l, "ws_picks");
      w.picks = () => until(async () => { const r = await w.ask(); return r.state !== "reading" && r; }, 15000);
      w.may = async (p) => { await b.see([p]); return b.mayUse(p, m.reads.gate.look()); };
      w.key = (p) => placeKey("/beside", p);
      return w;
    },
  };
  console.log("the HOME of this test:", h);
  ends.push(() => fs.rmSync(top, { recursive: true, force: true }));
  w.dir(".herdr/phone", ".config/herdr-app", ...folders);
  fs.writeFileSync(`${h}/.config/herdr-app/shared.json`, "{}");
  for (const [id, c] of Object.entries(workspaces)) w.set(id, c);
  w.off(...off);
  before(w);
  return w.begin();
}
const names = (g) => g.folders.map((f) => f.name);
const ACME = { name: "Acme", root: "~/work/acme" }, BLOG = { name: "Blog", root: "~/work/blog" };

describe("the folders beside a workspace's own", { concurrency: 4 }, () => {
test("only what lies beside one that's on, and nothing tells of those that are off", async () => {
  const w = world({
    workspaces: { acme: ACME, blog: BLOG, shop: { name: "Shop", root: "~/work/shop", folders: [".", "~/work/lists", "~/work/bundle/api"] }, garden: { name: "Garden", root: "~/priv/garden" } }, off: ["shop", "garden"],
    folders: ["work/acme", "work/blog", "work/tools", "work/Notes", "work/note 10", "work/note 9", "work/.hidden", "work/lists/in", "work/bundle/api", "priv/garden", "priv/seeds"],
    before: ({ h }) => {
      repo(`${h}/work/shop`); git(`${h}/work/shop`, "worktree", "add", "-q", `${h}/work/side`); fs.mkdirSync(`${h}/work/holder`); git(`${h}/work/shop`, "worktree", "add", "-q", "--detach", `${h}/work/holder/side`);
      fs.symlinkSync("tools", `${h}/work/link`); fs.symlinkSync("read.me", `${h}/work/link-file`); fs.symlinkSync("../priv/garden", `${h}/work/link-off`); fs.writeFileSync(`${h}/work/read.me`, "x");
    },
  }), { h } = w, r = await w.picks();
  assert.deepEqual([r.state, r.groups.length], ["ready", 1]);
  const [g] = r.groups, key = (n) => w.key(`${h}/work/${n}`);
  assert.deepEqual(g, { ws: "acme", beside: ["Acme", "Blog"], place: w.key(`${h}/work`), folders: [{ place: key("acme"), name: "acme", ws: "acme" }, { place: key("blog"), name: "blog", ws: "blog" }, { place: key("note 9"), name: "note 9" }, { place: key("note 10"), name: "note 10" }, { place: key("Notes"), name: "Notes" }, { place: key("tools"), name: "tools" }] });
  assert.ok(!/shop|garden|priv|seeds|holder|lists|bundle|hidden|link|"side|read\.me/i.test(JSON.stringify(r)) && !JSON.stringify(r).includes(h));
  // Each of them by its key: the same word as a key somebody made up.
  const no = await w.b.find("acme", "k3v0q8m2xw1a");
  assert.deepEqual(no, { why: "folder" });
  for (const n of ["shop", ".hidden", "link", "link-file", "link-off", "read.me", "lists", "lists/in", "bundle", "bundle/api", "side", "holder", "holder/side", "shop/app", "../priv", "../priv/garden", "../priv/seeds", "../.herdr", "../work", "nothing"]) {
    const at = path.join(h, "work", n);
    if (n !== "../work") assert.deepEqual(await w.b.find("acme", w.key(at)), no, n);
    if (!["../work", "nothing", "../priv/seeds"].includes(n)) assert.equal(await w.may(at), "folder", n);
  }
  for (const ws of ["acme", "beside"]) assert.deepEqual(await w.b.find("acme", placeKey(ws, `${h}/work/tools`)), no, "a key of a workspace's own places");
  assert.deepEqual(await w.b.find("shop", w.key(`${h}/work/tools`)), no);
  // The very same answer as if those that are off had never been, their number and their order with it.
  for (const n of ["work/shop", "work/side", "work/holder", "work/lists", "work/bundle", "priv", ".herdr/workspaces/shop", ".herdr/workspaces/garden"]) fs.rmSync(`${h}/${n}`, { recursive: true });
  w.off();
  assert.deepEqual(await w.begin().picks(), r);
});

test("no group and no folder: right in what holds the home folder, Library, what Herdr and the agents keep, a hidden one", async () => {
  const w = world({ at: "homes/ann", workspaces: { up: { name: "Up", root: "~/../acme" }, home: { name: "Home", root: "~" }, disk: { name: "Disk", root: "/kitchen" }, users: { name: "Users", root: `/${"Users"}/kitchen` }, volume: { name: "Volume", root: "/Volumes/kitchen" }, gone: { name: "Gone", root: "~/nowhere/acme" }, none: { name: "None" }, broken: "{ \"name\": \"Broken\", \"root\": \"~/work/x", scratch: { name: "Scratch", scratch: true, root: "~/work/scratch" }, own: { name: "Own", root: "~/.herdr/workspaces/own" } }, folders: ["../acme", "../ben", "work/scratch", "work/x"] }), { h } = w, r = await w.picks();
  assert.deepEqual([r.state, r.groups], ["none", []]);
  assert.deepEqual(await w.b.find("up", w.key(path.dirname(h))), { why: "folder" });
  // The home folder itself may be one.
  process.env.CLAUDE_CONFIG_DIR = `${h}/agents/claude`; // where Claude Code was told to keep its conversations
  w.dir("acme", "Documents", "Library/Mail", ".ssh", ".claude/projects", "agents/claude/projects", ".herdr/worktrees/app/one");
  w.set("acme", { name: "Acme", root: "~/acme" });
  const then = await w.begin().picks();
  delete process.env.CLAUDE_CONFIG_DIR;
  assert.deepEqual(then.groups.map((g) => [g.beside, names(g)]), [[["Acme"], ["acme", "Documents", "work"]]]);
  for (const n of ["Library", ".herdr", ".herdr/workspaces", ".herdr/workspaces/own", ".ssh", ".claude", ".claude/projects/x"]) assert.equal(await w.may(`${h}/${n}`), "folder", n);
  assert.equal(await w.may(path.dirname(h)), "folder");
});

test("a group is where the own folder is written, by its real path: a link, another disk, other capitals and accents", async () => {
  const e = "\u00e9", o = "e\u0301", w = world({
    workspaces: { acme: ACME, blog: { name: "Blog", root: "~/WORK/blog" }, far: { name: "Far", root: "~/way/far" }, cafe: { name: "Cafe", root: `~/Caf${e}/one` }, bar: { name: "Bar", root: `~/CAF${o}/two` } },
    folders: ["work/blog", "work/tools", "elsewhere/acme", "elsewhere/other", "../disk/far", "../disk/near", `Caf${o}/one`, `Caf${o}/two`, `Caf${o}/three`], at: "ann",
    before: ({ h }) => { fs.symlinkSync("../elsewhere/acme", `${h}/work/acme`); fs.symlinkSync("../disk", `${h}/way`); },
  }), r = await w.picks(), same = fs.existsSync(`${w.h}/WORK/blog`), shown = r.groups.map((g) => [g.beside, names(g)]);
  // `acme` is a link in there, so it isn't one of them, and nothing says where it leads.
  assert.deepEqual(shown.find(([b]) => b.includes("Acme")), [same ? ["Acme", "Blog"] : ["Acme"], ["blog", "tools"]]);
  assert.deepEqual(shown.find(([b]) => b.includes("Far")), [["Far"], ["far", "near"]]);
  if (same) assert.deepEqual(shown.find(([b]) => b.includes("Cafe")).map((l) => l.length), [2, 3]);
  if (same) assert.deepEqual(r.groups.find((g) => g.beside.includes("Cafe")).folders.map((f) => f.ws ?? null), ["cafe", null, "bar"]);
  assert.ok(!JSON.stringify(r).includes("elsewhere") && !JSON.stringify(r).includes("other"));
});

test("one that's off is known by its other spelling, by where its link leads, and by a folder it had before", async () => {
  const w = world({
    workspaces: { acme: ACME, shop: { name: "Shop", root: "~/links/shop" }, kiosk: { name: "Kiosk", root: "~/work/KIOSK" }, garden: { name: "Garden", root: "~/work/garden" } }, off: ["shop", "kiosk", "garden"], folders: ["work/acme", "work/real", "work/tools", "work/garden", "links"],
    before: ({ h }) => fs.symlinkSync("../work/real", `${h}/links/shop`),
  }), { h } = w;
  assert.deepEqual(names((await w.picks()).groups[0]), ["acme", "tools"]);
  w.dir("work/kiosk"); // made only now, in other letters
  w.set("garden", { name: "Garden", root: "~/priv" }); // moved while it was off
  assert.deepEqual(names((await w.picks()).groups[0]), ["acme", "tools"]);
  assert.deepEqual([await w.may(`${h}/work/garden`), await w.may(`${h}/work/kiosk`)], ["folder", "folder"]);
});

test("one that's off and has no file any more: the folders noted of it count, and without a note nobody may pick anything", async () => {
  const w = world({ workspaces: { acme: ACME, shop: "{ broken" }, off: ["shop"], folders: ["work/acme", "work/tools", "work/shop", "work/old"] }), { h } = w;
  let r = await w.ask();
  assert.deepEqual([r.state, r.groups, r.colors.length], ["reading", [], 6]);
  assert.equal(await w.may(`${h}/work/tools`), "reading");
  assert.deepEqual(await w.b.find("acme", w.key(`${h}/work/tools`)), { why: "reading" });
  const was = { shop: { name: "Shop", root: `${h}/work/shop`, listed: [], had: { at: [`${h}/work/old`], names: [] } } };
  for (const file of [true, false]) {
    if (!file) fs.rmSync(`${h}/.herdr/workspaces/shop`, { recursive: true });
    const { m } = w.begin(), said = m.reads.gate.options;
    m.reads.gate.options = () => ({ ...said(), was });
    r = await w.picks();
    assert.deepEqual([names(r.groups[0]), await w.may(`${h}/work/old`), await w.may(`${h}/work/tools`)], [["acme", "tools"], "folder", null]);
  }
  // The switches can't be read.
  w.m.reads.gate.options = () => ({ off: null, was: {}, loose: false });
  assert.deepEqual([(await w.ask()).state, await w.may(`${h}/work/tools`)], ["reading", "reading"]);
});

test("the own folder of one that's on stays in the list when one that's off has a folder in it, and can't be picked", async () => {
  const w = world({ workspaces: { acme: ACME, blog: { name: "Blog", root: "~/work/lists/blog" }, side: { name: "Side", root: "~/work/side" }, shop: { name: "Shop", root: "~/work/acme/shop", folders: [".", "~/work/lists", "~/code"] } }, off: ["shop"], folders: ["work/acme/shop", "work/tools", "work/lists/blog", "work/lists/more"], before: ({ h }) => { repo(`${h}/code`); git(`${h}/code`, "worktree", "add", "-q", `${h}/work/side`); } }), { h } = w, r = await w.picks();
  // Side's folder is a worktree of Shop's repo: its Files are shut on the phone too, so it has no name here either.
  assert.deepEqual(r.groups.map((g) => [g.beside, g.folders.map((f) => [f.name, f.ws])]), [[["Acme", "Side"], [["acme", "acme"], ["tools", undefined]]], [["Blog"], [["blog", "blog"]]]]);
  assert.deepEqual([await w.may(`${h}/work/acme`), await w.may(`${h}/work/lists/more`), await w.may(`${h}/work/lists/new`)], ["folder", "folder", "folder"]);
  const now = w.m.reads.gate.look();
  assert.deepEqual([w.b.ownOf(`${h}/work/ACME`, now), w.b.ownOf(`${h}/work/acme/shop`, now), w.b.ownOf(`${h}/work/tools`, now)], ["acme", null, null]);
  assert.deepEqual(await w.b.find("acme", w.key(`${h}/work/acme`)), { at: `${h}/work/acme`, name: "acme", parent: `${h}/work`, ws: "acme" });
});

test("switched off while the list is being read: it isn't in the answer, and neither is what lies in its folders", async () => {
  const w = world({ workspaces: { acme: ACME, blog: BLOG, shop: { name: "Shop", root: "~/work/shop", folders: [".", "~/work/tools"] } }, folders: ["work/acme", "work/blog", "work/shop", "work/tools", "work/notes"] }), { homes } = w.m.reads, see = homes.strays.see.bind(homes.strays);
  assert.deepEqual([(await w.picks()).groups[0].beside, names((await w.picks()).groups[0])], [["Acme", "Blog", "Shop"], ["acme", "blog", "notes", "shop", "tools"]]);
  let n = 0;
  homes.strays.see = async (...a) => { await see(...a); if (a[1]?.real && a[1].lists !== false && !n) { n = 1; w.off("shop"); } }; // not when homes.js itself looks
  const l = await w.b.list(); // before the gate has its own look
  assert.deepEqual([n, l.groups[0].beside, l.groups[0].folders.map((f) => f.name)], [1, ["Acme", "Blog"], ["acme", "blog", "notes"]]);
  w.off(); n = 0;
  const r = await w.picks();
  assert.deepEqual([n, r.groups[0].beside, names(r.groups[0])], [1, ["Acme", "Blog"], ["acme", "blog", "notes"]]);
  // All of them: no group.
  w.off("acme", "blog", "shop");
  assert.deepEqual([(await w.picks()).state, (await w.picks()).groups], ["none", []]);
});

test("a key leads back only to what the list has at that moment", async () => {
  const w = world({ workspaces: { acme: ACME, blog: { name: "Blog", root: "~/sites/blog" } }, folders: ["work/acme", "work/tools", "work/notes", "work/plans", "work/songs", "sites/blog", "sites/tools"] }), { h } = w, key = (n) => w.key(`${h}/${n}`), find = (n, ws = "acme") => w.b.find(ws, key(n));
  assert.equal((await w.picks()).groups.length, 2);
  assert.deepEqual([await find("work/tools"), await find("work")], [{ at: `${h}/work/tools`, name: "tools", parent: `${h}/work` }, { at: `${h}/work`, name: null, parent: null }]);
  assert.deepEqual([await find("sites/tools"), await find("sites"), await find("work/tools/x")], Array(3).fill({ why: "folder" }), "of another group, or below one");
  // It was in the list and is gone, or renamed: that's said. A link or a file in its place, and one of an off one's by now, are as any other key.
  fs.rmdirSync(`${h}/work/tools`); fs.renameSync(`${h}/work/notes`, `${h}/work/other`);
  fs.rmdirSync(`${h}/work/plans`); fs.symlinkSync("acme", `${h}/work/plans`); fs.rmdirSync(`${h}/work/songs`); fs.writeFileSync(`${h}/work/songs`, "x");
  assert.deepEqual([await find("work/tools"), await find("work/notes"), await find("work/plans"), await find("work/songs")], [{ why: "place" }, { why: "place" }, { why: "folder" }, { why: "folder" }]);
  w.set("shop", { name: "Shop", root: "~/work/tools" }); w.off("shop");
  assert.deepEqual(await find("work/tools"), { why: "folder" });
});

test("one rule for a folder that's there and for a new one, and only of what was looked at just before", async () => {
  const w = world({ workspaces: { acme: ACME, shop: { name: "Shop", root: "~/work/shop" } }, off: ["shop"], folders: ["work/acme", "work/tools", "elsewhere"] }), { h, b } = w, now = () => w.m.reads.gate.look(), at = `${h}/work/tools`;
  await w.picks();
  assert.equal(b.mayUse(at, now()), "reading", "nobody looked at it");
  fs.writeFileSync(`${h}/work/file`, "x"); fs.symlinkSync("nowhere", `${h}/work/dangling`);
  assert.deepEqual([await w.may(at), await w.may(`${h}/work/new`), await w.may(`${h}/work/file`), await w.may(`${h}/work/dangling`), await w.may(`${h}/work/.new`), await w.may(`${h}/work/Shop`), await w.may(`${h}/work/shop/new`)], [null, "place", "folder", "folder", "folder", "folder", "folder"]);
  if (fs.existsSync(`${h}/WORK`)) assert.equal(await w.may(`${h}/work/TOOLS`), null, "it's there, in other letters");
  await b.see([at]);
  w.off("shop", "acme"); assert.equal(b.mayUse(at, now()), null);
  w.set("shop", { name: "Shop", root: "~/work" }); assert.notEqual(b.mayUse(at, now()), null, "by the settings of this moment");
  w.set("shop", { name: "Shop", root: "~/work/shop" });
  w.off(); // so that what one that's off had meanwhile is forgotten
  assert.equal(await w.may(at), null);
  // The folder it lies in is a link by now.
  fs.renameSync(`${h}/work`, `${h}/old`); fs.mkdirSync(`${h}/elsewhere/tools`); fs.symlinkSync("elsewhere", `${h}/work`);
  assert.equal(await w.may(at), "folder");
});

test("a share that hangs holds up nobody, and 500 folders are the most", async () => {
  const w = world({ workspaces: { acme: ACME, far: { name: "Far", root: "~/share/far" }, shop: { name: "Shop", root: "~/work/d0003" } }, off: ["shop"], folders: ["work/acme", "work/tools", "share/far"] }), { homes } = w.m.reads, held = homes.held.bind(homes), hangs = new Set([`${w.h}/share`]);
  await w.picks();
  homes.held = (p, ask) => (hangs.has(p) ? Promise.resolve(null) : held(p, ask));
  const r = await w.ask();
  assert.deepEqual([r.state, r.groups.map((g) => g.beside)], ["ready", [["Acme"]]]);
  assert.deepEqual([await w.b.find("far", w.key(`${w.h}/share/far`)), (await w.b.find("acme", w.key(`${w.h}/work/tools`))).name], [{ why: "reading" }, "tools"]);
  hangs.add(`${w.h}/work`);
  assert.equal((await w.ask()).state, "reading");
  homes.held = held;
  // One that takes longer is said to be read, and is there later.
  const see = homes.strays.see.bind(homes.strays), began = Date.now();
  let go;
  const waits = new Promise((r) => { go = r; });
  homes.strays.see = async (...a) => { await waits; return see(...a); };
  assert.equal((await w.ask()).state, "reading");
  assert.ok(Date.now() - began < 6000);
  homes.strays.see = see;
  const next = [w.b.list(), w.b.list()]; // asked while that one is still read: what's there from now on is in theirs
  w.dir("work/late"); go();
  for (const l of await Promise.all(next)) assert.ok(l.groups[0].folders.some((f) => f.name === "late"));
  fs.rmdirSync(`${w.h}/work/late`);
  const name = (i) => `d${String(i).padStart(4, "0")}`;
  for (let i = 1; i <= 501; i++) fs.mkdirSync(`${w.h}/work/${name(i)}`);
  const g = (await w.picks()).groups.find((x) => x.ws === "acme");
  assert.deepEqual([g.more, g.folders.length, g.folders[0].name, g.folders.at(-1).name, names(g).includes("d0003")], [true, 500, "acme", "d0500", false]);
  fs.rmdirSync(`${w.h}/work/tools`); fs.rmdirSync(`${w.h}/work/d0500`);
  const less = (await w.picks()).groups.find((x) => x.ws === "acme");
  assert.deepEqual([less.more, less.folders.length], [undefined, 500]);
});

test("the colour nobody on the phone's list has, and a number that goes by what's shown alone", async () => {
  const w = world({ workspaces: { acme: { ...ACME, color: "ansi6" }, blog: { ...BLOG, color: "#e3814f" }, shop: { name: "Shop", root: "~/priv/shop", color: "ansi4" } }, off: ["shop"], folders: ["work/acme", "work/blog", "priv/shop"] }), r = await w.picks();
  assert.deepEqual([r.color, r.colors[0], r.colors.length], ["ansi4", { v: "ansi6", hex: "#22a99a" }, 6]);
  w.set("shop", { name: "Shop", root: "~/work/shop", color: "ansi5" }); w.dir("work/shop");
  assert.deepEqual(await w.picks(), r);
  w.dir("work/tools");
  assert.notEqual((await w.picks()).n, r.n);
});

test("the Mac's part offers the list, so the app shows the button", () => {
  const { h } = world({ workspaces: {} }), dir = `${h}/.herdr/phone`, x = new Worker({ dir, keysFile: `${h}/.ssh/authorized_keys`, settingsFile: `${h}/.herdr/settings.jsonc`, user: "ann", hostKey: async () => null, around: async () => ({}), home: h, appHome: `${h}/.config/herdr-app`, socket: () => null });
  assert.ok(x.gate.names().includes("ws_picks") && x.beside instanceof Beside);
});

test("the message for a new workspace: the same bytes on both sides, and nothing else is one", () => {
  for (const g of VECTORS.good) {
    const bytes = Buffer.from(g.text, "base64");
    assert.deepEqual([bytes.toString(), partsOf(bytes), messageOf(g.parts)?.toString("base64")], [g.utf8, g.parts, g.text], g.name);
    assert.ok(verified(bytes, unbase64(g.sig), VECTORS.signKey), g.name);
    assert.deepEqual([g.parts.name, g.parts.folder, g.parts.seen], [sha(g.given), g.folder ? sha(g.folder) : "-", sha(g.folder ?? g.shown)], g.name);
  }
  for (const b of VECTORS.bad) {
    const bytes = Buffer.from(b.text, "base64"), p = Object.fromEntries(bytes.toString().trim().split("\n").slice(1).map((l) => [l.split(" ")[0], l.slice(l.indexOf(" ") + 1)]));
    assert.equal(partsOf(bytes), null, b.name);
    const made = messageOf({ ...p, at: Number(p.at) });
    assert.ok(made === null || !made.equals(bytes), b.name);
    assert.equal(otherVersion(bytes), b.other === true, b.name);
  }
  assert.ok(VECTORS.good.length >= 3 && VECTORS.bad.length >= 20);
  assert.deepEqual([messageOf(null), partsOf(null), partsOf(Buffer.alloc(0)), otherVersion(null)], [null, null, null, false]);
});
});
