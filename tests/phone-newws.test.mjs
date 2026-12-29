// A workspace that a phone makes (phone/newws.js): whole or not at all, once, signed, and never beside what a switched-off one has.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ANN, BEN, StandIn, number, sha, until, wait } from "./phone-start-world.mjs";
import { child, keyAt, part, read, watching, world } from "./phone-newws-child.mjs";
import { idFor, instructionsStarter } from "../mods/ws-switcher/phone/newwsfacts.js";
import { parseJsonc } from "../mods/ws-switcher/specfacts.js";
import { Worker } from "../mods/ws-switcher/phone/worker.js";
import { NEW } from "../mods/ws-switcher/startsigned.js";
import { kept, didView, thingWords } from "../mods/ws-settings/phonelists.js";

const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
const ACME = { name: "Acme", color: "ansi6", root: "~/work/acme" }, BLOG = { name: "Blog", root: "~/work/blog" }, SHOP = { name: "Shop", root: "~/work/shop" };
const start = async (o = {}) => {
  const w = world({ workspaces: { acme: ACME, ...o.workspaces }, folders: ["work/acme", "work/garden", "work/tools", ...(o.folders ?? [])], off: o.off, now: o.now });
  ends.push(async () => { await w.stop(); fs.rmSync(w.h, { recursive: true, force: true }); });
  await w.begin();
  await w.picks();
  return w;
};
const at = (w, n) => `${w.h}/work/${n}`;
// Another worker in the same home, after the first one ended.
const next = async (w) => { const m = part(w.h); ends.push(() => m.stop()); await m.begin(); await m.picks(); return Object.assign(m, { did: (n, phone, ws = "acme") => m.call("ws_did", { ws, act: n }, phone) }); };
// Nothing of one that wasn't made is left: `has` are the workspaces that are there.
const clean = (w, has, crashed = false) => {
  assert.deepEqual(w.all(), has);
  assert.deepEqual(w.index().filter((id) => !has.includes(id)), []);
  assert.equal(fs.existsSync(at(w, "beds")), false, "its new folder is gone");
  if (!crashed) assert.equal(fs.existsSync(`${w.h}/.herdr/phone/workspaces.lock`), false); // the next one that wants it takes an old one away
};

test("made with no window: it's on the phone with its name and colour, and its first agent has the starter instructions", async () => {
  const w = await start(), engine = await new StandIn(`${w.h}/e.sock`).open(), l = w.line();
  ends.push(() => engine.close());
  w.reads.gate.watch(l);
  await wait(600); // what it hears for another reason, and the pause between two nudges
  l.said.length = 0;
  const r = await w.make({ at: at(w, "garden"), name: 'Ann\'s "Garden" // */', color: "ansi3" });
  assert.deepEqual(r, { is: "in", ws: "garden" });
  assert.ok(l.said.some((o) => o.event === "changed" && o.what === "workspaces"), "the nudge is there with the answer");
  const dir = `${w.root}/garden`, text = read(`${dir}/workspace.jsonc`), c = parseJsonc(text), mode = (f) => (fs.statSync(f).mode & 0o777).toString(8);
  assert.deepEqual([c.name, c.color, c.root, c.folders], ['Ann\'s "Garden" // */', "ansi3", "~/work/garden", []]);
  assert.equal(read(`${dir}/AGENTS.md`), instructionsStarter('Ann\'s "Garden" // */'));
  assert.deepEqual([mode(dir), mode(`${dir}/workspace.jsonc`), mode(`${dir}/AGENTS.md`)], ["700", "644", "644"]);
  const seen = (await w.call("workspaces")).list.find((d) => d.id === "garden");
  assert.deepEqual([seen.name, seen.color], ['Ann\'s "Garden" // */', "#e3814f"]);
  const starts = await until(async () => { const s = await w.call("starts", { ws: "garden" }); return s.state === "ready" && s; }, 15000);
  assert.equal(starts.places.root.name, "garden");
  // The real launcher, with nothing but what's on the disk.
  fs.appendFileSync(`${dir}/AGENTS.md`, "GARDEN-RULES: water at dawn.\n");
  const bin = `${w.h}/stand-ins`; fs.mkdirSync(bin); for (const n of ["trash", "gio"]) fs.writeFileSync(`${bin}/${n}`, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const told = spawnSync(path.resolve(import.meta.dirname, "../mods/ws-switcher/bin/herdr-ws-agent"), ["--print-instructions"], { cwd: at(w, "garden"), env: { HOME: w.h, PATH: `${bin}:/usr/bin:/bin`, HERDR_WS_AGENT_DRY: "1" }, encoding: "utf8", timeout: 20000 });
  assert.match(told.stdout, /GARDEN-RULES: water at dawn\./, told.stderr);
  // Settings > Phone: the folder's name, and neither the workspace's nor a path, nowhere among the phones' files.
  assert.deepEqual(w.rows().map((e) => thingWords(e, "Face ID")), ["Made a workspace, in garden"]);
  const files = ["sets.jsonl", "looked.json"].map((f) => read(`${w.h}/.herdr/phone/${f}`)).join("") + w.logs.join("\n");
  assert.ok(!files.includes("Ann's \\") && !files.includes("Garden") && !files.includes(w.h));
  assert.deepEqual(w.all(), ["acme", "garden"]);
});

test("a new folder there: made too, and `taken` only for what the list shows", async () => {
  const w = await start({ workspaces: { shop: SHOP }, off: ["shop"], folders: ["work/shop", "work/.hidden"] });
  fs.symlinkSync("tools", at(w, "link")); fs.writeFileSync(at(w, "file"), "x");
  assert.deepEqual(await w.make({ folder: "beds", name: "Beds" }), { is: "in", ws: "beds" });
  assert.deepEqual([parseJsonc(read(`${w.root}/beds/workspace.jsonc`)).root, fs.readdirSync(at(w, "beds"))], ["~/work/beds", []]);
  for (const [folder, why] of [["tools", "taken"], ["acme", "taken"], ["shop", "folder"], ["link", "folder"], ["file", "folder"], ...(fs.existsSync(at(w, "TOOLS")) ? [["TOOLS", "taken"], ["SHOP", "folder"]] : [])]) assert.deepEqual(await w.make({ folder, name: "One" }), { is: "no", why }, folder);
  for (const folder of [".x", "a/b", "..", "a:b", "a\0b", " a", "a  b", "x".repeat(101), "\u{1f331}".repeat(80), ""]) assert.deepEqual(await w.make({ folder }), { is: "no", why: "text" }, JSON.stringify(folder));
  for (const name of ["", " Beds", "Be\nds", "x".repeat(81)]) assert.deepEqual(await w.make({ at: at(w, "tools"), name }), { is: "no", why: "text" }, JSON.stringify(name));
  // A folder's key with a new name beside it, and the group's own key without one.
  assert.deepEqual(await w.make({ folder: "deep", in: at(w, "tools") }), { is: "no", why: "folder" });
  assert.deepEqual(await w.make({ at: `${w.h}/work` }), { is: "no", why: "folder" });
  assert.deepEqual(w.all(), ["acme", "beds", "shop"]);
  assert.equal(fs.existsSync(at(w, "deep")), false);
});

test("what a phone can't have: F6 gone, F7 somebody's own, F8 by its key, F11 switched off", async () => {
  const w = await start({ workspaces: { blog: BLOG, shop: SHOP }, off: ["shop"], folders: ["work/blog", "work/shop/app", "work/old", "work/moved", "priv"] });
  assert.deepEqual(await w.make({ at: at(w, "blog") }), { is: "no", why: "used", ws: "blog" });
  for (const p of [at(w, "shop"), at(w, "shop/app"), `${w.h}/priv`, `${w.h}/.herdr`, at(w, "nothing")]) assert.deepEqual(await w.make({ at: p }), { is: "no", why: "folder" }, p);
  fs.rmdirSync(at(w, "old")); fs.renameSync(at(w, "moved"), `${w.h}/elsewhere`);
  for (const n of ["old", "moved"]) assert.deepEqual(await w.make({ at: at(w, n) }), { is: "no", why: "place" });
  assert.deepEqual(await w.make({ at: at(w, "garden"), seen: sha("tools") }), { is: "no", why: "changed" });
  w.book.setOptions({ ws: "acme", on: false });
  assert.deepEqual(await w.make({ at: at(w, "garden") }), { error: "not_there" });
  assert.deepEqual(w.all(), ["acme", "blog", "shop"]);
});

test("always signed, by this phone, for these very words, and in time", async () => {
  const w = await start(), g = { at: at(w, "garden") }, no = async (why, args, phone) => assert.deepEqual(await w.call("ws_make", args, phone), { is: "no", why });
  // Its switch for Face ID is off: that's no matter here.
  w.book.edit(ANN.id, (p) => { p.face = false; });
  await no("signature", { ...w.args(g), sig: undefined });
  await no("signature", { ...w.args(g), sig: null });
  await no("signature", w.args({ ...g, by: BEN }));
  await no("signature", { ...w.args(g), sig: w.args(g).sig });
  await no("phone", w.args(g), BEN);
  await no("text", { ...w.args(g), name: "Other" });
  await no("text", { ...w.args(g), folder: "beds" });
  await no("text", { ...w.args({ folder: "beds" }), folder: "seeds" });
  await no("text", { ...w.args(g), text: "aGk=" });
  await no("version", { ...w.args(g), text: Buffer.from("herdr-phone start 1\ndo start\n").toString("base64") });
  await no("mac", w.args({ ...g, mac: "AAAA" }));
  await no("clock", w.args({ ...g, when: Date.now() - 301000 }));
  await no("clock", w.args({ ...g, when: Date.now() + 90000 }));
  w.book.edit(BEN.id, (p) => { p.removed = Date.now(); });
  await no("phone", w.args({ ...g, phone: BEN }), BEN);
  clean(w, ["acme"]);
});

test("once: the same number twice, two phones on one folder, a number that was asked about", async () => {
  const w = await start(), n = number(), args = w.args({ at: at(w, "garden"), n });
  const [a, b] = await Promise.all([w.call("ws_make", args), (async () => { const l = w.line(); return w.ask(l, "ws_make", args); })()]);
  assert.deepEqual([a, b, await w.did(n)], Array(3).fill({ is: "in", ws: "garden" }));
  assert.deepEqual(await w.call("ws_make", w.args({ at: at(w, "tools"), n })), { is: "no", why: "number" });
  const ns = [number(), number()], two = await Promise.all([w.make({ folder: "beds", name: "Beds", n: ns[0] }), w.ask(w.line(), "ws_make", w.args({ folder: "beds", name: "Beds", phone: BEN, n: ns[1] }), BEN)]);
  assert.deepEqual(two.map((r) => r.why ?? r.is).sort(), ["in", "taken"]);
  const one = await Promise.all([w.make({ at: at(w, "tools"), name: "Tools" }), w.ask(w.line(), "ws_make", w.args({ at: at(w, "tools"), name: "Tools", phone: BEN }), BEN)]);
  assert.deepEqual(one.sort((x) => (x.is === "in" ? -1 : 1)), [{ is: "in", ws: "tools" }, { is: "no", why: "used", ws: "tools" }]);
  const burned = number();
  assert.deepEqual([await w.did(burned), await w.make({ at: at(w, "tools"), n: burned })], [{ is: "never" }, { is: "never" }]);
  assert.deepEqual(w.all(), ["acme", "beds", "garden", "tools"]);
  // Asked of the next worker: the same, and by the folder itself when it was given another name meanwhile.
  fs.renameSync(`${w.root}/garden`, `${w.root}/yard`);
  const m = await next(w);
  assert.deepEqual([await m.did(n), await m.did(ns[0]), await m.did(ns[1], BEN)].map((r) => [r.is, r.ws ?? null, r.why ?? null]), two[0].is === "in" ? [["in", "yard", null], ["in", "beds", null], ["no", null, "taken"]] : [["in", "yard", null], ["no", null, "taken"], ["in", "beds", null]]);
});

test("the program ends after each thing it writes: it's there whole or not at all, and ws_did says which", { timeout: 280000 }, async () => {
  // With a deleted one that's off, which comes back under the very id.
  const saidIn = [], saidNever = [], where = [], gaps = [];
  const one = async (how, i) => {
    const w = await start({ workspaces: { shop: { ...SHOP, root: "~/priv/shop" } }, off: ["shop"], folders: ["priv/shop"] }), n = number(), on = (m) => m.reads.gate.look().on.map((d) => d.id).sort();
    fs.renameSync(`${w.root}/shop`, `${w.h}/shop-away`); w.book.options();
    const args = w.args({ ...(how === "folder" ? { folder: "beds" } : { at: at(w, "garden") }), n }), id = how === "folder" ? "beds" : "garden", r = await child("end", w.h, i, JSON.stringify(args));
    if (!r.killed) { assert.equal(r.code, 7, r.err); return false; }
    const step = `${how} ${r.out.trim()}`, there = fs.existsSync(`${w.root}/${id}`);
    where.push(step);
    // Without a next worker, too: what's there is a whole one, and the launcher knows it.
    if (there) { assert.deepEqual(fs.readdirSync(`${w.root}/${id}`).sort(), ["AGENTS.md", "workspace.jsonc"]); assert.ok(w.index().includes(id), step); }
    // The one moment that can't be known: between the folder and the line that notes it. It's empty then.
    const gap = fs.existsSync(at(w, "beds")) && !read(`${w.h}/.herdr/phone/sets.jsonl`).includes('"step":"folder"');
    const m = await next(w), did = await m.did(n);
    assert.deepEqual(did, there ? { is: "in", ws: id } : { is: "never" }, step);
    if (gap) { gaps.push(step); fs.rmdirSync(at(w, "beds")); }
    if (there) { assert.deepEqual([w.all(), on(m)], [["acme", id], ["acme", id]], step); saidIn.push(i); } else { clean(w, ["acme"], true); saidNever.push(i); }
    // The one that's off comes back, under the very id if that's free.
    fs.renameSync(`${w.h}/shop-away`, `${w.root}/${there ? "kiosk" : id}`);
    assert.deepEqual(on(m), there ? ["acme", id] : ["acme"], step);
    assert.ok(fs.existsSync(at(w, "garden")));
    const rows = m.looked.list().things;
    assert.deepEqual([rows.length, rows.some((e) => e.unsure)], [there ? 1 : 0, false], step);
    return true;
  };
  // Four at a time, until there's no further step.
  for (const how of ["folder", "at"]) { let i = 0, more = true; await Promise.all([1, 2, 3, 4].map(async () => { while (more) if (!(await one(how, ++i))) more = false; })); }
  console.log(where.sort((a, b) => a.localeCompare(b, "en", { numeric: true })).join("\n"));
  for (const how of ["at", "folder"]) for (const s of ["renameSync ~/.herdr/workspaces/.phone-", "mkdirSync ~/.herdr/workspaces/.phone-"]) assert.ok(where.some((x) => x.startsWith(how) && x.includes(s)), `${how}: ${s}`);
  assert.equal(gaps.length, 2, gaps.join());
  assert.ok(saidIn.length >= 4 && saidNever.length >= 20, `${saidIn.length} in, ${saidNever.length} never`);
});

test("a full disk at each write: `write`, and nothing is left", { timeout: 120000 }, async () => {
  let whys = 0;
  for (const all of [false, true]) for (let i = 1; ; i++) {
    const w = await start(), n = number(), args = w.args({ folder: "beds", n });
    let k = 0, hit = null;
    const back = watching((what, p) => { if (["rmdirSync", "unlinkSync", "rmSync", "renameSync"].includes(what)) return; k++; if (all ? k >= i : k === i) { hit ??= what; throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC", syscall: "write" }); } }, true);
    let r;
    try { r = await w.call("ws_make", args); } finally { back(); }
    if (!hit) { assert.equal(r.is, "in"); break; }
    const m = all ? await next(w) : w;
    if (r.is === "in") assert.deepEqual([w.all(), w.index()], [["acme", "beds"], ["beds"]]);
    else { assert.deepEqual(r, { is: "no", why: "write" }, `${i} ${hit}`); clean(w, ["acme"]); assert.notEqual((await m.did(n)).is, "in"); whys++; }
  }
  assert.ok(whys > 15, String(whys));
});

test("what changes in the middle: a switch, the folder, the phone, a name in the way, and somebody who has the folder", async () => {
  // fn() runs right after the first of its two files is there, so after all was compared once.
  const during = async (w, args, fn, phone) => {
    let once = false;
    const back = watching((what, p, how) => { if (what === "openSync" && how === "wx" && String(p).endsWith("AGENTS.md") && !once) { once = true; fn(); } });
    try { const r = await w.call("ws_make", args, phone); assert.ok(once); return r; } finally { back(); }
  };
  const more = { workspaces: { shop: SHOP }, folders: ["work/shop"] };
  let w = await start(more);
  // Shop is switched off, and has the folder in its list.
  assert.deepEqual(await during(w, w.args({ at: at(w, "garden") }), () => { w.set("shop", { ...SHOP, folders: [at(w, "garden")] }); w.book.setOptions({ ws: "shop", on: false }); }), { is: "no", why: "folder" });
  clean(w, ["acme", "shop"]);
  assert.deepEqual(await during(w, w.args({ folder: "beds" }), () => w.book.setOptions({ ws: "acme", on: false })), { error: "not_there" });
  clean(w, ["acme", "shop"]);
  w = await start(more);
  assert.deepEqual(await during(w, w.args({ at: at(w, "garden") }), () => { fs.renameSync(at(w, "garden"), at(w, "gone")); fs.mkdirSync(at(w, "garden")); }), { is: "no", why: "place" });
  assert.deepEqual(await during(w, w.args({ at: at(w, "garden") }), () => { fs.rmdirSync(at(w, "garden")); fs.symlinkSync("tools", at(w, "garden")); }), { is: "no", why: "folder" });
  assert.deepEqual(await during(w, w.args({ at: at(w, "tools") }), () => w.shut.set(ANN.id, "removed")), { is: "no", why: "phone" });
  w.shut.clear();
  // The window makes one of the same folder: by another way there, a link.
  fs.symlinkSync("work", `${w.h}/way`);
  assert.deepEqual(await during(w, w.args({ at: at(w, "tools") }), () => w.set("tools", { name: "Tools", root: "~/way/tools" })), { is: "no", why: "used", ws: "tools" });
  assert.deepEqual([w.all(), w.index()], [["acme", "shop", "tools"], []]);
  // Somebody took the name: the next one, and no line of the first stays.
  assert.deepEqual(await during(w, w.args({ folder: "beds" }), () => w.set("beds", { name: "Beds", root: "~/elsewhere" })), { is: "in", ws: "beds-2" });
  assert.deepEqual(w.index(), ["beds-2"]);
  // Something was put into the new folder: it's the person's then.
  assert.deepEqual(await during(w, w.args({ folder: "seeds" }), () => { fs.writeFileSync(`${at(w, "seeds")}/mine`, "x"); w.shut.set(ANN.id, "removed"); }), { is: "no", why: "phone" });
  assert.equal(read(`${at(w, "seeds")}/mine`), "x");
});

test("a new folder that somebody makes at that very moment is theirs", async () => {
  const w = await start(), mkdir = fs.mkdirSync;
  fs.mkdirSync = (p, ...a) => { if (p === at(w, "beds")) { fs.mkdirSync = mkdir; mkdir(p); } return mkdir(p, ...a); };
  assert.deepEqual(await w.make({ folder: "beds" }), { is: "no", why: "taken" });
  assert.ok(fs.existsSync(at(w, "beds")));
  assert.deepEqual([w.all(), w.index()], [["acme"], []]);
});

test("after a crash: a third file in the hidden folder, a new folder with something in it, one that isn't its own", async () => {
  const w = await start(), n = number(), args = w.args({ folder: "beds", n }), find = async (re) => { for (let i = 1; ; i++) { const v = await start(), r = await child("end", v.h, i, JSON.stringify({ ...v.args({ folder: "beds" }) })); if (re.test(r.out)) return i; assert.ok(r.killed); } };
  const i = await find(/openSync .*AGENTS\.md/);
  assert.ok((await child("end", w.h, i, JSON.stringify(args))).killed);
  fs.writeFileSync(`${w.root}/.phone-${n}/mine`, "x"); fs.writeFileSync(`${at(w, "beds")}/mine`, "x");
  fs.mkdirSync(`${w.root}/.phone-${"a".repeat(16)}`); fs.mkdirSync(`${w.root}/.phone-${"b".repeat(16)}`); fs.writeFileSync(`${w.root}/.phone-${"b".repeat(16)}/workspace.jsonc`, "x");
  const m = await next(w);
  assert.deepEqual(await m.did(n), { is: "never" });
  assert.deepEqual([w.all(), fs.readdirSync(`${w.root}/.phone-${n}`), fs.readdirSync(at(w, "beds"))], [[`.phone-${n}`, `.phone-${"b".repeat(16)}`, "acme"].sort(), ["mine"], ["mine"]]);
});

test("whether it's there can't be said: Settings says it may have been made, and nothing any more once it wasn't", async () => {
  const w = await start(), n = number(), { idOf } = w.made, rows = () => w.rows().map((e) => thingWords(e, "Face ID"));
  w.presses.write({ act: n, state: "begun", at: Date.now(), phone: ANN.id, ws: "acme", sum: "x", what: "workspace", by: { id: "garden", ino: "1", made: null }, look: { what: "workspace", how: "garden" } });
  w.presses.acts = null;
  w.made.idOf = () => { throw Object.assign(new Error("EIO"), { code: "EIO" }); };
  assert.deepEqual([await w.did(n), rows()], [{ is: "unsure" }, ["May have made a workspace, in garden"]]);
  w.made.idOf = idOf;
  assert.deepEqual([await w.did(n), rows()], [{ is: "never" }, []]);
});

test("the id: none that a folder has, none the switches name as off, and nothing put away under it before", async () => {
  const w = await start({ workspaces: { garden: { name: "Yard", root: "~/priv/yard" } }, off: ["garden"], folders: ["priv/yard"] }), log = `${w.h}/.herdr/needs-you.jsonl`;
  fs.rmSync(`${w.root}/garden`, { recursive: true }); fs.mkdirSync(`${w.root}/garden-2`); // off and deleted; and a folder without a workspace
  fs.writeFileSync(log, `${JSON.stringify({ act: "archive-ws", ws: "garden-3", at: 5 })}\n${JSON.stringify({ act: "archive-ws", ws: "acme", at: 6 })}\n`);
  assert.deepEqual(await w.make({ at: at(w, "garden") }), { is: "in", ws: "garden-3" });
  const forgot = read(log).split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.act === "forget").map((l) => l.ws);
  assert.deepEqual(forgot, ["garden-3"]);
  assert.ok(w.book.options().off.has("garden"));
});

// Shop is off, and a phone wants to make one that looks like it. back(): Shop's own folder is put back, under any id; shop(): the asking.
const NAME = { is: "no", why: "name" }, ROOTS = ["~/priv/shop", "~/.herdr/workspaces/shop", ".", ""];
const dark = async (root = ROOTS[0], more = {}) => { const w = await start({ workspaces: { shop: { name: "Shop", ...(root && { root }), ...more } }, off: ["shop"], folders: ["priv/shop"] }); return Object.assign(w, { on: (m = w) => m.reads.gate.look().on.map((d) => d.id).sort(), away: () => { fs.renameSync(`${w.root}/shop`, `${w.h}/shop-away`); w.book.options(); }, back: (id) => fs.renameSync(`${w.h}/shop-away`, `${w.root}/${id}`), shop: (o = {}) => w.make({ at: at(w, "garden"), name: "Shop", ...o }) }); };
const gone = async (root) => { const w = await dark(root); w.away(); return w; };
// fn(a) in place of the rename that makes it a workspace.
const instead = async (fn, run) => { const rename = fs.renameSync; fs.renameSync = (a, b) => (String(a).includes("/.phone-") ? fn(() => rename(a, b)) : rename(a, b)); try { return await run(); } finally { fs.renameSync = rename; } };
const fails = (code) => { throw Object.assign(new Error(code), { code, syscall: "rename" }); };
// fn(n) right after the n-th time that newws.js asks whether it would be taken for one that's off.
const asked = (w, fn) => { const ask = w.book.takenForOff.bind(w.book); let n = 0; w.book.takenForOff = (rec) => { const r = ask(rec); fn(++n); return r; }; };

test("the name of one that's off: `name`, the same whether it's there, renamed, deleted or can't be read, and nothing is made or noted but the number", async () => {
  const states = {
    there: () => {}, renamed: (w) => fs.renameSync(`${w.root}/shop`, `${w.root}/kiosk`), deleted: (w) => w.away(), "deleted right before": (w) => fs.renameSync(`${w.root}/shop`, `${w.h}/shop-away`),
    broken: (w) => w.set("shop", "{ half"),
  };
  for (const [state, fn] of Object.entries(states)) for (const root of state === "there" ? ROOTS : ROOTS.slice(0, 2)) {
    const w = await dark(root), dir = `${w.h}/.herdr/phone`, files = () => ["options.json", "switched.json"].map((f) => JSON.stringify(JSON.parse(read(`${dir}/${f}`)), (k, v) => (k === "folders" ? undefined : v))), what = `${state}, ${root}`;
    fn(w);
    const had = w.all();
    for (const o of [{}, { folder: "beds", at: undefined }, { name: "SHOP" }]) {
      w.book.options();
      const was = files(), n = number(), did = [], back = watching((fnName, p) => { if (typeof p === "string" && !p.includes("/.herdr/phone/")) did.push(`${fnName} ${p}`); });
      let r;
      try { r = await w.shop({ ...o, n }); } finally { back(); }
      assert.deepEqual([r, did, files()], [NAME, [], was], what);
      const lines = read(`${dir}/sets.jsonl`).split("\n").filter((l) => l.includes(n));
      assert.ok(lines.length && !lines.some((l) => /garden|beds|shop|begun|"by"|"look"/i.test(l)), `${what}: ${lines}`);
      assert.deepEqual(await w.did(n), NAME);
    }
    clean(w, had);
    assert.deepEqual([w.on(), w.rows(), (await w.call("workspaces")).list.map((d) => d.name)], [["acme"], [], ["Acme"]], what);
    if (state === "deleted") assert.deepEqual(await (await next(w)).call("ws_make", w.args({ at: at(w, "garden"), name: "Shop" })), NAME);
  }
});

test("which names those are: also in other letters or with é written the other way, and none of one that's on", async () => {
  const w = await start({ workspaces: { cafe: { name: "Cafe\u0301 One", root: "~/priv/cafe" }, yard: { root: "~/priv/yard" }, blog: BLOG }, off: ["cafe", "yard"], folders: ["priv/cafe", "priv/yard", "work/blog"] }), make = (name, n = "garden") => w.make({ at: at(w, n), name });
  for (const name of ["Caf\u00e9 One", "CAF\u00c9 ONE", "caf\u00e9 one", "Yard"]) assert.deepEqual(await make(name), NAME, name);
  assert.deepEqual([await make("Blog"), await make("Cafe One", "tools")], [{ is: "in", ws: "garden" }, { is: "in", ws: "tools" }]);
  // Once it's on, its name is one like any other.
  w.book.setOptions({ ws: "yard", on: true });
  fs.mkdirSync(at(w, "plot"));
  assert.deepEqual(await make("Yard", "plot"), { is: "in", ws: "plot" });
  assert.deepEqual(w.reads.gate.look().on.map((d) => d.id).sort(), ["acme", "blog", "garden", "plot", "tools", "yard"]);
  // Its root is enough, as for the switches; and what's noted counts as long as the switches go by it: another one has its folder now.
  const v = await dark(), root = `${fs.realpathSync(v.h)}/priv/shop`, rec = (name, at = "/elsewhere") => ({ mark: `root ${at.toLowerCase()}`, root: at, listed: [], name });
  v.away();
  assert.deepEqual([v.book.takenForOff(rec("Other", root)), v.book.takenForOff(rec("Other"))], [true, false]);
  v.set("shop", { name: "Kiosk", root: "~/priv/kiosk" });
  assert.deepEqual(["Shop", "Kiosk", "Other"].map((n) => v.book.takenForOff(rec(n))), [true, true, false]);
});

test("one that's off stays off under whatever id it comes back, because one like it was never made", async () => {
  for (const root of ROOTS) for (const id of ["garden", "kiosk", "shop"]) {
    const w = await gone(root), off = async () => assert.deepEqual([w.on(), w.on(await next(w)), w.book.options().off.has(id)], [["acme"], ["acme"], true], `${root}, ${id}`);
    assert.deepEqual(await w.shop(), NAME);
    w.back(id);
    await off();
    // It was back as itself in between, and asked for then too.
    fs.renameSync(`${w.root}/${id}`, `${w.root}/.x`); fs.renameSync(`${w.root}/.x`, `${w.root}/shop`);
    assert.deepEqual([w.on(), await w.shop()], [["acme"], NAME]);
    w.away();
    // Its files, put into a folder that somebody made under that id.
    fs.cpSync(`${w.h}/shop-away`, `${w.root}/${id}`, { recursive: true });
    await off();
  }
});

test("one that wasn't made after all: one that's off and gets its id stays off", async () => {
  // A full disk from the rename on; and the switches' lock in another program's hand from there on.
  for (const how of ["full", "held"]) {
    const w = await gone(), lock = `${w.h}/.herdr/phone/lock`, write = fs.writeFileSync;
    let r;
    try {
      r = await instead(() => {
        if (how === "held") fs.writeFileSync(lock, `${process.pid}-aa`);
        else fs.writeFileSync = (f, t, o) => (String(t).length ? fails("ENOSPC") : write(f, t, o));
        fails(how === "held" ? "EIO" : "ENOSPC");
      }, () => w.shop({ name: "Garden" }));
    } finally { fs.writeFileSync = write; }
    fs.rmSync(lock, { force: true });
    assert.deepEqual(r, { is: "no", why: "write" }, how);
    const m = await next(w);
    w.back("garden");
    assert.deepEqual([w.on(), w.on(m), m.book.options().off.has("garden")], [["acme"], ["acme"], true], how);
  }
});

test("one that's off gets the id in the moment right before it's there: never on in between, and the new one has the next id", async () => {
  const w = await gone(), seen = new Set();
  let t = null;
  asked(w, (n) => { if (n === 2) { w.back("garden"); seen.add(w.on().join()); t = setInterval(() => seen.add(w.on().join()), 1); } });
  const r = await w.shop({ name: "Garden" });
  clearInterval(t);
  assert.deepEqual([r, w.on(), [...seen].filter((x) => !["acme", "acme,garden-2"].includes(x))], [{ is: "in", ws: "garden-2" }, ["acme", "garden-2"], []]);
});

test("one of that name is switched off while it's being made: asked again right before it's there, `name`, and nothing half made is left", async () => {
  for (const o of [{}, { folder: "beds", at: undefined }]) {
    const w = await dark();
    w.book.setOptions({ ws: "shop", on: true });
    asked(w, (n) => { if (n === 1) w.book.setOptions({ ws: "shop", on: false }); });
    assert.deepEqual(await w.shop(o), NAME);
    clean(w, ["acme", "shop"]);
    assert.deepEqual([w.on(), w.rows()], [["acme"], []]);
  }
});

// A home in which the worker ended right after the first write that `re` names, and the number of what it was at. make(): another such home.
const ended = async (make, o, re) => {
  let i = 0, found = null;
  await Promise.all([1, 2].map(async () => { while (!found) { const k = ++i, w = await make(), n = number(), r = await child("end", w.h, k, JSON.stringify(w.args({ ...o, ...(o.at === null && { at: at(w, "garden") }), n }))); assert.ok(r.killed, "there's such a write"); if (re.test(r.out) && !(found?.k < k)) found = { k, w, n }; } }));
  return found;
};

test("half made, and another program holds the lock at the start: it isn't judged, and it's taken back once the lock is free", async () => {
  const { w, n } = await ended(gone, { folder: "beds" }, /openSync .*AGENTS\.md/);
  {
    // As after a power cut: the lock's number belongs to another program now.
    const lock = `${w.h}/.herdr/phone/workspaces.lock`, held = JSON.stringify({ ...JSON.parse(read(lock)), pid: process.pid });
    fs.writeFileSync(lock, `${held}\n`);
    const m = part(w.h, { again: 50 }); ends.push(() => m.stop());
    await m.begin();
    const did = () => m.call("ws_did", { ws: "acme", act: n });
    assert.deepEqual([await did(), await m.call("ws_make", w.args({ folder: "beds", name: "Beds", n }))].map((x) => x.is), ["running", "no"]); // the other one is no word of this number: another message
    assert.deepEqual([await did(), fs.existsSync(at(w, "beds")), read(lock)], [{ is: "running" }, true, `${held}\n`]);
    fs.rmSync(lock);
    assert.deepEqual(await until(async () => { const d = await did(); return d.is !== "running" && d; }, 15000), { is: "never" });
    clean(w, ["acme"]);
    assert.deepEqual([m.looked.list().things, w.on(m)], [[], ["acme"]]);
    w.back("beds");
    assert.deepEqual(w.on(m), ["acme"]);
  }
});

test("half made, held as before, but it's there: Settings has its row once the lock is free, also when no phone asks", async () => {
  const { w, n } = await ended(start, { at: null }, /renameSync .*\.phone-/), lock = `${w.h}/.herdr/phone/workspaces.lock`;
  fs.writeFileSync(lock, `${JSON.stringify({ ...JSON.parse(read(lock)), pid: process.pid })}\n`);
  const m = part(w.h, { again: 50 }), rows = () => m.looked.list().things.map((e) => [e.n, Boolean(e.unsure)]); ends.push(() => m.stop());
  await m.begin();
  assert.ok(rows().every(([, unsure]) => unsure));
  fs.rmSync(lock);
  await until(() => rows().some(([, unsure]) => !unsure), 5000);
  assert.deepEqual(rows(), [[n, false]]);
});

test("a new folder or a line that couldn't be taken back stays noted, and a later worker does it", async () => {
  for (const how of ["ended", "never ended"]) {
    const { w, n } = how === "ended" ? { w: await start(), n: number() } : await ended(start, { folder: "beds" }, /openSync .*AGENTS\.md/), rmdir = fs.rmdirSync;
    const stuck = async (fn, its = w) => { fs.rmdirSync = (p, ...a) => (p === at(its, "beds") ? fails("EIO") : rmdir(p, ...a)); try { return await fn(); } finally { fs.rmdirSync = rmdir; } };
    if (how === "ended") assert.deepEqual(await stuck(() => instead(() => fails("EIO"), () => w.make({ folder: "beds", n }))), { is: "no", why: "write" });
    assert.ok(fs.existsSync(at(w, "beds")), how);
    for (let i = 0; i < 2; i++) { const m = await stuck(() => next(w)); await m.stop(); assert.ok(fs.existsSync(at(w, "beds")), how); }
    if (how === "ended") { // somebody had something in it: it's theirs from then on, also once it's empty again
      const v = await start();
      await stuck(() => instead(() => fails("EIO"), () => v.make({ folder: "beds" })), v);
      fs.writeFileSync(`${at(v, "beds")}/mine`, "x");
      await (await next(v)).stop();
      fs.unlinkSync(`${at(v, "beds")}/mine`);
      await next(v);
      assert.ok(fs.existsSync(at(v, "beds")));
    }
    await next(w);
    clean(w, ["acme"], true);
    // It's done: an empty folder of that name that somebody makes now stays.
    fs.mkdirSync(at(w, "beds"));
    await next(w);
    assert.ok(fs.existsSync(at(w, "beds")));
  }
});

test("after a crash, a new folder that the person gave another name stays, empty as it is", async () => {
  const { w } = await ended(start, { folder: "beds" }, /openSync .*AGENTS\.md/);
  fs.renameSync(at(w, "beds"), at(w, "roses"));
  await next(w);
  assert.ok(fs.existsSync(at(w, "roses")));
  assert.deepEqual(w.all(), ["acme"]);
  assert.ok(!read(`${w.h}/.herdr/phone/sets.jsonl`).includes(sha("beds")), "nor is the sum of the name alone in what's noted");
});

test("an id that the switcher still has as hidden isn't given again", async () => {
  const w = await start();
  fs.writeFileSync(`${w.root}/.order.json`, JSON.stringify({ hidden: ["garden", "Tools"] }));
  assert.deepEqual([await w.make({ at: at(w, "garden") }), await w.make({ at: at(w, "tools"), name: "Tools" })], [{ is: "in", ws: "garden-2" }, { is: "in", ws: "tools-2" }]);
  assert.deepEqual((await w.call("workspaces")).list.map((d) => Boolean(d.hidden)), [false, false, false]);
});

test("a folder of one that's off, under another name or elsewhere, isn't offered and can't be picked", async () => {
  const w = await start({ workspaces: { shop: { ...SHOP, folders: [".", "~/work/lists"] } }, off: ["shop"], folders: ["work/shop/app", "work/lists", "work/box/in", "work/notes"] }), names = async (m = w) => (await m.picks()).groups[0].folders.map((f) => f.name), none = { is: "no", why: "folder" };
  const mark = () => JSON.parse(read(`${w.h}/.herdr/phone/switched.json`)).marks.shop, was = await names();
  assert.deepEqual(was, ["acme", "box", "garden", "notes", "tools"]);
  assert.equal(mark().folders.length, 2);
  fs.renameSync(at(w, "shop"), at(w, "shop-old")); fs.renameSync(at(w, "lists"), at(w, "plans"));
  assert.deepEqual(await names(), was);
  for (const n of ["shop-old", "shop-old/app", "plans"]) assert.deepEqual(await w.make({ at: at(w, n) }), none, n);
  assert.deepEqual(await w.make({ folder: "shop-old" }), none);
  // By the next worker too, which never saw it at its place, and once another folder has the name.
  fs.mkdirSync(at(w, "shop"));
  assert.deepEqual(await names(await next(w)), was);
  assert.deepEqual(await w.make({ at: at(w, "shop-old") }), none);
  // Put into another one: that one holds it. Only macOS says where a folder went.
  fs.renameSync(at(w, "shop-old"), at(w, "box/in/deep"));
  if (process.platform === "darwin") {
    assert.deepEqual(await names(), was.filter((n) => n !== "box"));
    assert.deepEqual([await w.make({ at: at(w, "box") }), await w.make({ at: at(w, "box"), name: "Shop" })], [none, none]);
  }
  fs.renameSync(at(w, "box/in/deep"), at(w, "shop-old"));
  // Renamed between the look and the making: the last look finds it.
  assert.deepEqual(await w.make({ at: at(w, "shop-old") }), none);
  // Switched on: nothing of it counts any more.
  w.book.setOptions({ ws: "shop", on: true });
  assert.ok((await names()).includes("shop-old"));
  assert.equal(mark(), undefined);
  assert.equal((await w.make({ at: at(w, "plans"), name: "Plans" })).is, "in");
});

test("which folders one that's off has is noted with no phone there", async () => {
  const w = world({ workspaces: { acme: ACME, shop: SHOP }, off: ["shop"], folders: ["work/acme", "work/shop"] }), dir = `${w.h}/.herdr/phone`, folders = () => JSON.parse(read(`${dir}/switched.json`)).marks.shop.folders;
  ends.push(async () => { await w.stop(); fs.rmSync(w.h, { recursive: true, force: true }); });
  fs.writeFileSync(`${dir}/switch`, "on"); fs.writeFileSync(`${w.h}/.herdr/settings.jsonc`, "{}");
  const x = new Worker({ dir, keysFile: `${w.h}/.ssh/authorized_keys`, settingsFile: `${w.h}/.herdr/settings.jsonc`, user: "ann", hostKey: async () => null, around: async () => ({}), home: w.h, appHome: `${w.h}/.config/herdr-app`, socket: () => null });
  assert.equal(folders(), undefined);
  x.lookNow();
  await until(() => folders()?.length === 1);
  await x.stop();
});

test("the folder of one that's on and whose settings can't be read just now: `busy`, and no second one", async () => {
  const w = await start({ workspaces: { blog: BLOG }, folders: ["work/blog"] });
  w.set("blog", "{ half");
  assert.deepEqual(await w.make({ at: at(w, "blog"), name: "Again" }), { is: "no", why: "busy" });
  w.set("blog", BLOG);
  assert.deepEqual(await w.make({ at: at(w, "blog"), name: "Again" }), { is: "no", why: "used", ws: "blog" });
  assert.deepEqual(w.all(), ["acme", "blog"]);
});

test("a folder with a tab or a line break in its name isn't offered, nor is one in it", async () => {
  const w = await start({ workspaces: { odd: { name: "Odd", root: "~/work/a\tb/in" } }, folders: ["work/one\ttwo", "work/one\ntwo", "work/a\tb/in", "work/a\tb/other"] }), r = await w.picks();
  assert.deepEqual(r.groups.map((g) => [g.ws, g.folders.map((f) => f.name)]), [["acme", ["acme", "garden", "tools"]]]);
  for (const n of ["one\ttwo", "one\ntwo", "a\tb"]) assert.deepEqual(await w.make({ at: at(w, n) }), { is: "no", why: "folder" }, JSON.stringify(n));
  assert.deepEqual([await w.make({ ws: "odd", at: at(w, "a\tb/other") }), await w.make({ ws: "odd", in: at(w, "a\tb"), folder: "new" })], Array(2).fill({ is: "no", why: "folder" }));
});

test("switches that can't be read at that moment: nothing is made", async () => {
  // Before anything is made, and right before it would be there. n: which asking it is.
  for (const name of ["options.json", "switched.json"]) for (const nth of [1, 2]) {
    const w = await gone(), file = `${w.h}/.herdr/phone/${name}`, was = read(file), ask = w.book.takenForOff.bind(w.book);
    let n = 0;
    w.book.takenForOff = (rec) => { if (++n !== nth) return ask(rec); fs.writeFileSync(file, "{ half"); try { return ask(rec); } finally { fs.writeFileSync(file, was); } };
    assert.deepEqual(await w.make({ folder: "beds", name: "Beds" }), { is: "no", why: "write" }, name);
    clean(w, ["acme"]);
    assert.deepEqual([n, read(file)], [nth, was]);
  }
});

test("the Mac's part has it, and takes back before a phone can come in what was half made", async () => {
  const w = await start(), hidden = `${w.root}/.phone-${"c".repeat(16)}`, dir = `${w.h}/.herdr/phone`;
  const x = new Worker({ dir, keysFile: `${w.h}/.ssh/authorized_keys`, settingsFile: `${w.h}/.herdr/settings.jsonc`, user: "ann", hostKey: async () => null, around: async () => ({}), home: w.h, appHome: `${w.h}/.config/herdr-app`, socket: () => null });
  assert.ok(["ws_make", "ws_did"].every((n) => x.gate.names().includes(n)));
  fs.mkdirSync(hidden);
  const { start: begins } = x.settings, seen = [];
  x.settings.start = async () => { seen.push(fs.existsSync(hidden)); x.settings.start = begins; throw new Error("far enough"); };
  await assert.rejects(x.start(), /far enough/);
  assert.deepEqual(seen, [false]);
  await x.stop();
});

test("Settings > Phone has a line for each of the eight kinds", async () => {
  const w = await start(), note = (what, more = {}) => w.looked.note({ phone: ANN, what, ws: "acme", n: number(), on: "Codex", how: "shop", ...more });
  assert.deepEqual([...NEW].sort(), ["fork", "hand", "scratch", "second", "space", "spec", "terminal"]);
  for (const what of NEW) note(what, what === "terminal" ? { on: "Terminal" } : {});
  assert.equal((await w.make({ at: at(w, "garden"), name: "Secret plans" })).is, "in");
  note("workspace", { on: null, how: "beds", unsure: true });
  const { things } = kept(JSON.stringify({ v: 1, things: w.rows(), stretches: [] })), view = didView([], { things, now: Date.now(), most: 100 });
  const lines = view.days.flatMap((d) => d.rows).map((r) => [r.phone, r.what]);
  assert.ok(lines.every(([p]) => p === "Ann's phone") && view.days[0].rows.every((r) => /^\d/.test(r.time)));
  assert.deepEqual(lines.map((l) => l[1]).sort(), ["Asked Codex for a second opinion, in shop", "Forked a Codex conversation, in shop", "Handed work to Codex, in shop", "Made a space with Codex, in shop", "Made a workspace, in garden", "May have made a workspace, in beds", "Opened a terminal, in shop", "Started Codex in Scratch", "Started Codex to shape a spec, in shop"]);
  assert.ok(!JSON.stringify(w.rows()).includes("Secret"));
});
