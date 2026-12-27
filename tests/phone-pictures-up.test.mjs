// Pictures come up from a phone, whole or not at all (phone/picput.js): parts in every order, two lines at once, a program that
// ends while it writes, what's no picture, whose it is, and when it goes. macOS' own sips looks at them, so it's for a Mac.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ANN, BEN, StandIn, home, mac, number, sha, until } from "./phone-start-world.mjs";
import { PicPut, KEPT } from "../mods/ws-switcher/phone/picput.js";
import { Worker } from "../mods/ws-switcher/phone/worker.js";

const DAY = 24 * 3600000, MINUTE = 60000, PART = 192 * 1024, MB = 1024 * 1024;
const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
const folder = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pics-"))); ends.push(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

// --- pictures ---

const chunk = (kind, data = Buffer.alloc(0)) => { const n = Buffer.alloc(4), k = Buffer.from(kind, "latin1"), c = Buffer.alloc(4); n.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([k, data]))); return Buffer.concat([n, k, data, c]); };
function crc(b) { let c = ~0; for (const x of b) { c ^= x; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; }
const START = Buffer.from("\x89PNG\r\n\x1a\n", "latin1");
// noise: its bytes don't get smaller, so its size is about 3 a pixel. says: another size in its head than it has.
function png(w, h, { noise = false, says = [w, h], data = null, bits = 8, colour = 2, laced = 0 } = {}) {
  const head = Buffer.alloc(13), rows = noise ? crypto.randomBytes((w * 3 + 1) * h) : Buffer.alloc((w * 3 + 1) * h, 90);
  for (let y = 0; y < h; y++) rows[y * (w * 3 + 1)] = 0;
  head.writeUInt32BE(says[0], 0); head.writeUInt32BE(says[1], 4); head[8] = bits; head[9] = colour; head[12] = laced;
  return Buffer.concat([START, chunk("IHDR", head), chunk("IDAT", data ?? zlib.deflateSync(rows, { level: 1 })), chunk("IEND")]);
}
let shots = null;
function jpg() {
  if (shots) return shots;
  const d = folder();
  fs.writeFileSync(`${d}/a.png`, png(300, 200, { noise: true }));
  execFileSync("/usr/bin/sips", ["-s", "format", "jpeg", `${d}/a.png`, "--out", `${d}/a.jpg`], { stdio: "ignore" });
  return shots = fs.readFileSync(`${d}/a.jpg`);
}

// --- a phone that sends ---

function up(o = {}) {
  const dir = o.dir ?? `${folder()}/pictures`, clock = o.clock ?? { at: 1766480000000 }, logs = [];
  const p = new PicPut({ dir, now: () => clock.at, log: (...a) => logs.push(a.join(" ")), ...o.more });
  return { p, dir, clock, logs, files: (phone = ANN.id) => { try { return fs.readdirSync(`${dir}/${phone}`).sort(); } catch { return []; } } };
}
const part = (b, at, n = PART) => ({ at, data: b.subarray(at, at + n).toString("base64") });
const told = (b, pic, kind = "png") => ({ pic, kind, size: b.length, sum: sha(b) });
// All of it, as the app sends it: from what the Mac says it has.
async function send(p, b, { pic = number(), kind = "png", phone = ANN.id, ws = "acme", n = PART, from = 0 } = {}) {
  for (let at = from, i = 0; ; i++) {
    const r = await p.put(phone, ws, { ...told(b, pic, kind), ...part(b, at, n) });
    if (r.no || r.whole) return { pic, ...r };
    assert.ok(i < 1000 && r.have >= at, "it goes on");
    at = r.have;
  }
}

describe("pictures from a phone", { skip: process.platform !== "darwin", concurrency: 4 }, () => {
test("part after part, then it's whole, with its own name and for this account alone", async () => {
  const { p, dir, files } = up(), b = png(500, 300, { noise: true }), pic = number(), t = told(b, pic);
  assert.ok(b.length > 2 * PART);
  assert.deepEqual(await p.put(ANN.id, "acme", { ...t, ...part(b, 0) }), { have: PART, whole: false });
  assert.deepEqual(files(), [`${pic}.json`, `${pic}.part`]);
  assert.equal(p.get(ANN.id, "acme", pic), null);
  assert.deepEqual(await p.put(ANN.id, "acme", { ...t, ...part(b, 0) }), { have: PART, whole: false }, "the same again");
  assert.deepEqual(await p.put(ANN.id, "acme", { ...t, ...part(b, 2 * PART) }), { have: PART, whole: false }, "one was skipped");
  assert.deepEqual(await p.put(ANN.id, "acme", { ...t, ...part(b, PART - 1) }), { have: PART, whole: false });
  assert.deepEqual(await p.has(ANN.id, "acme", { pics: [pic, number()] }).then((r) => r.pics.map(({ have, whole }) => [have, whole])), [[PART, false], [0, false]]);
  assert.equal((await send(p, b, { pic, from: PART })).whole, true);
  assert.deepEqual(files(), [`${pic}.json`, `${pic}.png`]);
  assert.deepEqual(p.get(ANN.id, "acme", pic), { file: `${dir}/${ANN.id}/${pic}.png`, sum: sha(b), kind: "png", w: 500, h: 300 });
  assert.ok(fs.readFileSync(`${dir}/${ANN.id}/${pic}.png`).equals(b));
  assert.deepEqual([dir, `${dir}/${ANN.id}`, ...files().map((n) => `${dir}/${ANN.id}/${n}`)].map((f) => fs.statSync(f).mode & 0o777), [0o700, 0o700, 0o600, 0o600]);
  assert.deepEqual(await p.put(ANN.id, "acme", { ...t, ...part(b, 0) }), { have: b.length, whole: true }, "once more, now it's whole");
  assert.deepEqual(await p.put(ANN.id, "acme", { ...t, sum: sha("x"), ...part(b, 0) }), { no: "sum" }, "another one under its number");
  assert.ok(p.get(ANN.id, "acme", pic), "and the whole one stays");
});

test("two lines send the same one, and others beside it", async () => {
  const { p, files } = up(), b = png(500, 400, { noise: true }), c = png(400, 400, { noise: true }), pic = number();
  const all = await Promise.all([send(p, b, { pic }), send(p, b, { pic, n: 50000 }), send(p, c), send(p, jpg(), { kind: "jpg" }), send(p, c, { phone: BEN.id })]);
  assert.ok(all.every((r) => r.whole));
  assert.ok(fs.readFileSync(p.get(ANN.id, "acme", pic).file).equals(b));
  assert.equal(files().length, 6);
});

test("the Mac's part ends after any part: it goes on from what the disk has", async () => {
  const b = png(400, 300, { noise: true }), n = 40000, pic = number(), t = told(b, pic);
  for (let cut = 1; cut * n < b.length + n; cut++) {
    const one = up();
    for (let i = 0; i < cut; i++) await one.p.put(ANN.id, "acme", { ...t, ...part(b, i * n, n) });
    const two = up({ dir: one.dir }), { pics: [{ have, whole }] } = await two.p.has(ANN.id, "acme", { pics: [pic] });
    assert.deepEqual([have, whole], [Math.min(cut * n, b.length), cut * n >= b.length]);
    assert.equal((await send(two.p, b, { pic, n, from: have })).whole, true);
    assert.ok(fs.readFileSync(two.p.get(ANN.id, "acme", pic).file).equals(b));
  }
});

test("it ended between the last part and the look at the whole: that's made up for", async () => {
  const b = png(200, 100, { noise: true });
  for (const by of ["has", "put"]) for (const good of [true, false]) {
    const one = up(), pic = number(), t = told(b, pic);
    one.p.finish = () => ({ have: b.length, whole: false });
    await one.p.put(ANN.id, "acme", { ...t, ...part(b, 0) });
    if (!good) fs.writeFileSync(`${one.dir}/${ANN.id}/${pic}.part`, Buffer.alloc(b.length));
    const { p, files } = up({ dir: one.dir });
    if (by === "has") assert.deepEqual((await p.has(ANN.id, "acme", { pics: [pic] })).pics, [{ pic, have: good ? b.length : 0, whole: good }]);
    else assert.deepEqual(await p.put(ANN.id, "acme", { ...t, ...part(b, 0) }), good ? { have: b.length, whole: true } : { no: "sum" });
    assert.equal(files().length, good ? 2 : 0);
  }
});

test("killed while it writes, again and again: never half a picture with a whole one's name", async () => {
  const dir = `${folder()}/pictures`, b = png(1000, 800, { noise: true }), pic = number(), file = `${path.dirname(dir)}/a.png`;
  fs.writeFileSync(file, b);
  const child = fileURLToPath(new URL("./phone-pictures-child.mjs", import.meta.url)), { p } = up({ dir });
  let had = 0, killed = 0;
  for (let i = 0; i < 25 && !p.get(ANN.id, "acme", pic); i++) {
    const c = spawn(process.execPath, [child, dir, ANN.id, pic, file, "7000"], { stdio: ["ignore", "pipe", "inherit"] });
    await new Promise((r) => { c.stdout.once("data", r); c.once("exit", r); });
    setTimeout(() => c.kill("SIGKILL"), 5 + i * 2);
    await new Promise((r) => c.once("exit", r));
    if (c.signalCode) killed++;
    const whole = `${dir}/${ANN.id}/${pic}.png`;
    if (fs.existsSync(whole)) assert.ok(fs.readFileSync(whole).equals(b));
    else { const have = fs.statSync(`${dir}/${ANN.id}/${pic}.part`).size; assert.ok(have >= had && fs.readFileSync(`${dir}/${ANN.id}/${pic}.part`).equals(b.subarray(0, have))); had = have; }
  }
  assert.ok(killed > 3, `${killed} were killed`);
  const { pics: [{ have }] } = await p.has(ANN.id, "acme", { pics: [pic] });
  assert.equal((await send(p, b, { pic, from: have })).whole, true);
  assert.ok(fs.readFileSync(p.get(ANN.id, "acme", pic).file).equals(b));
});

test("what's no picture, broken or too large isn't taken, and nothing of it is left", async () => {
  const good = png(100, 80), photo = jpg(), cut = (b, n) => b.subarray(0, b.length - n);
  const zip = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), crypto.randomBytes(500)]), svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>');
  const { p, files } = up(), no = async (b, why, o) => { assert.equal((await send(p, b, o)).no, why); assert.deepEqual(files(), []); };
  for (const b of [zip, svg, Buffer.alloc(0), Buffer.from("GIF89a\x01\0\x01\0\0\0\0;", "latin1"), crypto.randomBytes(PART + 5)]) await no(b, "kind");
  for (const b of [cut(good, 1), cut(good, 40), good.subarray(0, 20), START, cut(photo, 2), photo.subarray(0, 3000), photo.subarray(0, 3)]) await no(b, "broken");
  for (const b of [png(2001, 4), png(4, 2001), png(4, 4, { says: [60000, 60000] })]) await no(b, "large");
  await no(png(1, 1, { says: [0, 5] }), "broken");
  const pic = number();
  assert.deepEqual(await p.put(ANN.id, "acme", { ...told(good, pic), sum: sha("other"), ...part(good, 0) }), { no: "sum" });
  assert.deepEqual(await p.put(ANN.id, "acme", { ...told(good, pic), size: good.length - 1, ...part(good, 0) }), { no: "sum" }, "more came than was said");
  await p.put(ANN.id, "acme", { ...told(good, pic), ...part(good, 0, 50) });
  assert.deepEqual(await p.put(ANN.id, "acme", { ...told(photo, pic), ...part(photo, 50) }), { no: "sum" }, "it turned into another one");
  assert.deepEqual(files(), []);
  for (const b of [png(2000, 2), png(2, 2000)]) assert.equal((await send(p, b)).whole, true);
});

test("a PNG with a whole head and end and nothing right between them is broken; every kind of a whole one is taken", async () => {
  const { p, files } = up(), zip = (n) => zlib.deflateSync(Buffer.alloc(n)), whole = zip((40 * 3 + 1) * 30), flipped = Buffer.from(png(40, 30, { noise: true }));
  flipped[flipped.length >> 1] ^= 0x55;
  for (const b of [png(40, 30, { data: crypto.randomBytes(500) }), png(40, 30, { data: Buffer.alloc(0) }), png(40, 30, { data: zip((40 * 3 + 1) * 29) }), png(40, 30, { data: whole.subarray(0, whole.length - 6) }), png(40, 30, { data: whole, bits: 7 }), flipped]) { assert.equal((await send(p, b)).no, "broken"); assert.deepEqual(files(), []); }
  // Rows of 9 points: of 1, 16 and 64 bits each; 8 by 8 points of a byte in the seven turns of an interlaced one are 79 bytes.
  for (const [w, h, o] of [[9, 5, { data: zip(3 * 5), bits: 1, colour: 0 }], [9, 5, { data: zip(19 * 5), bits: 8, colour: 4 }], [9, 5, { data: zip(73 * 5), bits: 16, colour: 6 }], [8, 8, { data: zip(79), colour: 0, laced: 1 }]]) assert.equal((await send(p, png(w, h, o))).whole, true, JSON.stringify([w, h, o.bits, o.colour, o.laced]));
  assert.equal((await send(p, png(8, 8, { data: zip(78), colour: 0, laced: 1 }))).no, "broken");
  // In several parts, as most programs write them.
  const b = png(300, 200, { noise: true }), d = b.subarray(41, b.length - 16), cut = d.length >> 1;
  assert.equal((await send(p, Buffer.concat([b.subarray(0, 33), chunk("IDAT", d.subarray(0, cut)), chunk("IDAT", d.subarray(cut)), chunk("IEND")]))).whole, true);
});

test("it's what its bytes say, whatever it's called and whatever stands behind it", async () => {
  const { p, dir } = up(), a = await send(p, png(30, 20), { kind: "jpg" }), tail = Buffer.concat([jpg(), Buffer.from("PK\x03\x04 more", "latin1")]), b = await send(p, tail, { kind: "png" });
  assert.deepEqual([p.get(ANN.id, "acme", a.pic).file, p.get(ANN.id, "acme", b.pic).file], [`${dir}/${ANN.id}/${a.pic}.png`, `${dir}/${ANN.id}/${b.pic}.jpg`]);
  assert.deepEqual([p.get(ANN.id, "acme", b.pic).w, p.get(ANN.id, "acme", b.pic).h], [300, 200]);
  // Taken upright: turned a quarter, as its EXIF part says.
  const exif = Buffer.from("457869660000" + "4d4d002a00000008" + "0001" + "0112000300000001" + "00060000" + "00000000", "hex"), n = Buffer.alloc(2);
  n.writeUInt16BE(exif.length + 2);
  const c = await send(p, Buffer.concat([jpg().subarray(0, 2), Buffer.from([0xff, 0xe1]), n, exif, jpg().subarray(2)]), { kind: "jpg" });
  assert.deepEqual([p.get(ANN.id, "acme", c.pic).w, p.get(ANN.id, "acme", c.pic).h], [200, 300]);
});

test("sips that never ends, or isn't there, or says something else: broken, and nothing is left", async () => {
  const d = folder(), tool = (name, text) => { fs.writeFileSync(`${d}/${name}`, `#!/bin/sh\n${text}\n`, { mode: 0o755 }); return `${d}/${name}`; };
  for (const sips of ["/nonexistent", tool("bad", "exit 1"), tool("hangs", "exec sleep 60"), tool("nil", "echo '  pixelWidth: <nil>'"), tool("other", "echo '  pixelWidth: 9'; echo '  pixelHeight: 9'")]) {
    const { p, files } = up({ more: { sips, limit: 1000 } });
    assert.equal((await send(p, png(10, 8))).no, "broken");
    assert.deepEqual(files(), []);
  }
});

test("6 MB and not one byte more; parts of 192 KB; and a call that's no part", async () => {
  const { p, files } = up(), raw = png(1500, 1300, { noise: true }), pic = number();
  // Filled up to the byte with a part that nobody reads.
  const fill = (n) => Buffer.concat([raw.subarray(0, raw.length - 12), chunk("teSt", Buffer.alloc(n - raw.length - 12)), chunk("IEND")]);
  const most = fill(6 * MB), more = fill(6 * MB + 1);
  assert.deepEqual([most.length, more.length], [6 * MB, 6 * MB + 1]);
  assert.equal((await send(p, most)).whole, true);
  assert.equal((await send(p, more)).no, "large");
  const b = png(300, 300, { noise: true }), t = { ...told(b, pic), ...part(b, 0) }, was = files();
  for (const bad of [{ pic: "../../../../x" }, { pic: `${pic}\n` }, { pic: pic.slice(1) }, { pic: null }, { pic: [pic] }, { kind: "gif" }, { size: -1 }, { size: 1.5 }, { size: "9" }, { sum: "x" }, { at: -1 }, { at: null }, { data: null }, { data: "%%%%" }, { data: "abc" }, { data: b.subarray(0, PART + 1).toString("base64") }])
    await assert.rejects(p.put(ANN.id, "acme", { ...t, ...bad }), { word: "failed" }, JSON.stringify(bad).slice(0, 80));
  for (const pics of [null, "x", ["x"], [pic, pic, pic, pic, pic], [[pic]]]) await assert.rejects(p.has(ANN.id, "acme", { pics }), { word: "failed" });
  assert.deepEqual(files(), was);
});

test("40 on the way and 500 MB for one phone, and room on the disk", async () => {
  const { p, dir, clock } = up(), b = png(50, 50, { noise: true }), begin = (phone = ANN.id, pic = number()) => p.put(phone, "acme", { ...told(b, pic), ...part(b, 0, 100) });
  const first = number();
  assert.equal((await begin(ANN.id, first)).have, 100);
  for (let i = 0; i < 39; i++) assert.equal((await begin()).have, 100);
  assert.deepEqual(await begin(), { no: "many" });
  assert.equal((await begin(BEN.id)).have, 100, "another phone has its own 40");
  assert.equal((await send(p, b, { pic: first, from: 100 })).whole, true);
  assert.equal((await begin()).have, 100, "one is whole, so there's a place");
  clock.at += DAY;
  assert.equal((await begin()).have, 100, "half ones from yesterday don't count");
  // 500 MB in one file that takes no room.
  const big = number();
  fs.writeFileSync(`${dir}/${BEN.id}/${big}.json`, JSON.stringify({ v: 1, ws: "acme", sum: sha("x"), size: 500 * MB - 2000, kind: "png", at: clock.at, w: 1, h: 1 }));
  fs.writeFileSync(`${dir}/${BEN.id}/${big}.png`, "");
  fs.truncateSync(`${dir}/${BEN.id}/${big}.png`, 500 * MB - 2000);
  assert.deepEqual(await begin(BEN.id), { no: "many" });
  const poor = up({ more: { room: 1e15 } });
  assert.deepEqual(await send(poor.p, b, { pic: first }), { pic: first, no: "full" });
  assert.deepEqual(poor.files(), []);
});

test("it's its phone's and its workspace's: for anyone else it isn't there", async () => {
  const { p, files } = up(), b = png(300, 200, { noise: true }), { pic } = await send(p, b), half = number();
  await p.put(ANN.id, "acme", { ...told(b, half), ...part(b, 0, 1000) });
  const was = files();
  for (const [phone, ws] of [[BEN.id, "acme"], [ANN.id, "shop"]]) {
    assert.deepEqual((await p.has(phone, ws, { pics: [pic, half] })).pics, [{ pic, have: 0, whole: false }, { pic: half, have: 0, whole: false }]);
    assert.equal(p.get(phone, ws, pic), null);
  }
  for (const one of [pic, half]) for (const at of [0, 1000]) assert.deepEqual(await p.put(ANN.id, "shop", { ...told(b, one), ...part(b, at) }), { have: 0, whole: false });
  assert.deepEqual(files(), was);
  assert.ok(p.get(ANN.id, "acme", pic));
  for (const odd of ["..", "", null, `${ANN.id}/..`, undefined]) assert.equal(p.get(odd, "acme", pic), null);
  for (const odd of ["..", "", null, `../${ANN.id}/${pic}`]) assert.equal(p.get(ANN.id, "acme", odd), null);
});

test("30 days, half ones and orphans one, by the time in the record, and only what's ours", async () => {
  const { p, dir, clock, files } = up(), b = png(60, 40), { pic } = await send(p, b), half = number(), at = clock.at, f = (n) => `${dir}/${ANN.id}/${n}`;
  await p.put(ANN.id, "acme", { ...told(b, half), ...part(b, 0, 50) });
  const orphans = [`${number()}.part`, `${number()}.png`, `${number()}.json.part`], notOurs = ["note.txt", `${number()}.gif`, `${number()}.png.bak`, `x${number()}.png`, `${number().toUpperCase()}A.png`];
  for (const n of [...orphans, ...notOurs]) { fs.writeFileSync(f(n), "x"); fs.utimesSync(f(n), new Date(at), new Date(at)); }
  const aFolder = `${number()}.png`;
  fs.mkdirSync(f(aFolder));
  // As a copy or a restore leaves them: the files' own times say nothing.
  for (const n of [`${pic}.png`, `${pic}.json`, `${half}.part`, `${half}.json`]) fs.utimesSync(f(n), new Date(at - 90 * DAY), new Date(at - 90 * DAY));
  const all = files();
  clock.at = at + DAY - MINUTE; await p.tidy();
  assert.deepEqual(files(), all);
  clock.at = at + DAY + MINUTE; await p.tidy();
  assert.deepEqual(files(), all.filter((n) => !orphans.includes(n) && !n.startsWith(half)));
  for (const n of [`${pic}.png`, `${pic}.json`]) fs.utimesSync(f(n), new Date(at + 90 * DAY), new Date(at + 90 * DAY));
  clock.at = at + KEPT - MINUTE; await p.tidy();
  assert.ok(p.get(ANN.id, "acme", pic));
  clock.at = at + KEPT + MINUTE;
  assert.equal(p.get(ANN.id, "acme", pic), null, "also before anybody took it away");
  await p.tidy();
  assert.deepEqual(files(), [...notOurs, aFolder].sort());
});

test("a removed phone's folder with a file that isn't ours is tidied once, not at every look", async () => {
  const { p, dir, files } = up(), list = [{ id: ANN.id, removed: 5 }], { pic } = await send(p, png(60, 40)), tidy = p.tidy.bind(p);
  let n = 0;
  p.tidy = (...a) => { n++; return tidy(...a); };
  fs.writeFileSync(`${dir}/${ANN.id}/.DS_Store`, "x");
  p.look([]); // the hour's own
  for (let i = 0; i < 5; i++) { p.look(list); await p.turn(ANN.id, async () => {}); }
  assert.deepEqual([n, files()], [2, [".DS_Store"]], pic);
});

test("the clock is put back: 30 days from then on", async () => {
  const { p, clock } = up(), { pic } = await send(p, png(60, 40)), at = clock.at - 400 * DAY;
  clock.at = at; await p.tidy();
  assert.ok(p.get(ANN.id, "acme", pic));
  clock.at = at + KEPT - MINUTE; await p.tidy();
  assert.ok(p.get(ANN.id, "acme", pic));
  clock.at = at + KEPT + MINUTE; await p.tidy();
  assert.equal(p.get(ANN.id, "acme", pic), null);
});

test("a link in place of a folder or a file: nothing goes through it, and nothing behind it goes", async () => {
  const b = png(300, 200, { noise: true }), theirs = folder(), pic = number();
  fs.writeFileSync(`${theirs}/${pic}.png`, "theirs");
  fs.writeFileSync(`${theirs}/mine.txt`, "theirs");
  const same = () => assert.deepEqual([fs.readdirSync(theirs).sort(), fs.readFileSync(`${theirs}/${pic}.png`, "utf8"), fs.readFileSync(`${theirs}/mine.txt`, "utf8")], [[`${pic}.png`, "mine.txt"].sort(), "theirs", "theirs"]);
  for (const make of [(d) => fs.symlinkSync(theirs, d), (d) => { fs.mkdirSync(d); fs.symlinkSync(theirs, `${d}/${ANN.id}`); }]) {
    const { p, dir, clock } = up();
    make(dir);
    await assert.rejects(send(p, b, { pic }), { word: "failed" });
    clock.at += 90 * DAY;
    await p.tidy([ANN.id]);
    assert.equal(p.get(ANN.id, "acme", pic), null);
    same();
  }
  const { p, dir } = up(), put = (at, n) => p.put(ANN.id, "acme", { ...told(b, pic), ...part(b, at, n) });
  fs.mkdirSync(`${dir}/${ANN.id}`, { recursive: true });
  for (const end of ["part", "png", "json", "json.part"]) fs.symlinkSync(`${theirs}/mine.txt`, `${dir}/${ANN.id}/${pic}.${end}`);
  await put(0, 1000);
  same();
  fs.rmSync(`${dir}/${ANN.id}/${pic}.part`);
  fs.symlinkSync(`${theirs}/mine.txt`, `${dir}/${ANN.id}/${pic}.part`);
  await assert.rejects(put(0, 1000));
  same();
});

test("through the gate: one workspace that's on; switched off nobody hears of it, and it stays on the Mac", async () => {
  const h = home(), e = await new StandIn(`${h}/e.sock`).open(), m = mac(h), l = m.line(), b = png(300, 200, { noise: true }), pic = number(), dir = `${h}/.herdr/phone/pictures`;
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close(), () => m.stop());
  const p = new PicPut({ gate: m.reads.gate, dir }), ask = { ...told(b, pic), ...part(b, 0) }, off = (list) => fs.writeFileSync(`${h}/off.json`, JSON.stringify(list));
  assert.ok(m.reads.gate.names().includes("picture_put"));
  assert.deepEqual(await m.ask(l, "picture_put", ask), { have: b.length, whole: true });
  assert.deepEqual(await m.ask(l, "picture_has", { pics: [pic] }), { pics: [{ pic, have: b.length, whole: true }] });
  assert.deepEqual(await m.ask(l, "picture_has", { pics: [pic] }, BEN), { pics: [{ pic, have: 0, whole: false }] });
  off(["acme"]);
  for (const ws of ["acme", "nowhere"]) for (const [call, a] of [["picture_put", ask], ["picture_has", { pics: [pic] }]]) assert.deepEqual(await m.ask(l, call, { ...a, ws }), { error: "not_there" });
  off([]);
  assert.ok(p.get(ANN.id, "acme", pic));
});

test("a removed phone's pictures go with it, in the program and by the command, and another's stay", async () => {
  const h = home(), dir = `${h}/.herdr/phone`, b = png(60, 40), old = `${dir}/pictures`;
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }));
  const phones = (removed) => fs.writeFileSync(`${dir}/phones.json`, JSON.stringify({ v: 1, phones: [ANN, BEN].map((p) => ({ ...p, kind: "iphone", lineKey: p.id, added: 1, confirmed: 1, last: null, removed: p === ANN ? removed : null, how: null, told: null, seen: null })) }));
  fs.writeFileSync(`${dir}/switch`, "on\n");
  phones(null);
  const w = new Worker({ dir, keysFile: `${h}/keys`, settingsFile: `${h}/settings.jsonc`, user: "sam", hostKey: () => "", around: async () => ({}), socket: () => `${h}/e.sock` });
  ends.push(() => w.stop());
  assert.ok(w.gate.names().includes("picture_put") && w.gate.names().includes("picture_has"));
  const a = await send(w.pictures, b), c = await send(w.pictures, b, { phone: BEN.id });
  w.look();
  await w.pictures.turn(ANN.id, async () => {});
  assert.ok(w.pictures.get(ANN.id, "acme", a.pic));
  phones(5);
  w.look();
  await until(() => !fs.existsSync(`${old}/${ANN.id}`));
  assert.ok(w.pictures.get(BEN.id, "acme", c.pic));
  // The same by the command, with everything switched off; then what's over 30 days old, and the folder itself.
  phones(null);
  await send(w.pictures, b);
  phones(5);
  fs.writeFileSync(`${dir}/switch`, "off\n");
  const tidy = () => { const r = spawnSync(process.execPath, [fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-phone", import.meta.url)), "--tidy", "--json"], { env: { ...process.env, HOME: h }, encoding: "utf8" }); assert.deepEqual([r.status, r.stdout, r.stderr], [0, '{"ok":true}\n', ""]); };
  tidy();
  assert.deepEqual(fs.readdirSync(old), [BEN.id]);
  const file = `${old}/${BEN.id}/${c.pic}.json`;
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, "utf8")), at: Date.now() - KEPT - MINUTE }));
  tidy();
  assert.equal(fs.existsSync(old), false);
});
});
