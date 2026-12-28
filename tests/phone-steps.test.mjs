// One step of a card's To try, from a phone (phone/steps.js, cardput.js): what's written, and when nothing is.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { StandIn, home, mac, ANN } from "./phone-start-world.mjs";
import { CardPut } from "../mods/ws-switcher/phone/cardput.js";
import { Steps, triesOf } from "../mods/ws-switcher/phone/steps.js";
import { trySum } from "../mods/ws-switcher/phone/boardrows.js";
import { Did } from "../mods/ws-switcher/phone/did.js";
import { PicPut } from "../mods/ws-switcher/phone/picput.js";
import { didView } from "../mods/ws-settings/phonelists.js";

const HEAD = "---\nid: ACM-12\ntitle: Bills\nstatus: review\n---\n";
const TEXT = `${HEAD}Bills load again.\n\n## To try\n\n- [x] Open Billing\n- [ ] Pull the list down\n- [ ] Turn the phone\n\n## Notes\n\n- built\n`;
const PIC = "0123456789abcdef", DAY = "2026-12-27";
let h, e, m, line, file, gone = null, sent, pictures, did;
const put = (t) => fs.writeFileSync(file, t), text = () => fs.readFileSync(file, "utf8"), sum = (t = text()) => trySum(triesOf("ACM-12", t));
const step = (args) => m.ask(line, "card_step", { ws: "acme", card: "ACM-12", ...args, was: args.was ?? sum() });
const ok = async (args) => { const r = await step(args); assert.ok(!r.error, JSON.stringify(r)); return r; };

before(async () => {
  h = home();
  console.log("HOME of this test:", h);
  file = `${h}/.herdr/workspaces/acme/tasks/ACM-12.md`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  e = await new StandIn(`${h}/e.sock`).open();
  m = mac(h);
  line = m.line();
  // Whole pictures of this phone and workspace alone, as picput.js get() says.
  pictures = { get: (phone, ws, pic) => (phone === ANN.id && ws === "acme" && pic === PIC ? { file: `${h}/.herdr/phone/pictures/${phone}/${pic}.jpg` } : null), sent: (...a) => sent.push(a) };
  new Steps({ reads: m.reads, put: new CardPut({ reads: m.reads, refuses: () => gone }), pictures, did: (x) => did.push(x), now: () => new Date(2026, 11, 27, 23, 30).getTime() });
});
after(async () => { await m.stop(); await e.close().catch(() => {}); fs.rmSync(h, { recursive: true, force: true }); });
test.beforeEach(() => { put(TEXT); gone = null; sent = []; did = []; });

test("ticked and unticked, and nothing else of the file changes", async () => {
  const a = await ok({ n: 1, do: "tick" });
  assert.equal(a.is, "in");
  assert.equal(text(), TEXT.replace("- [ ] Pull", "- [x] Pull"));
  assert.deepEqual([a.try.open, a.try.sum], [1, sum()]);
  assert.equal((await ok({ n: 1, do: "untick" })).is, "in");
  assert.equal(text(), TEXT);
  assert.deepEqual(did.map((x) => [x.what, x.how, x.card]), [["step", "tick", "ACM-12"], ["step", "untick", "ACM-12"]]);
});

test("didn't work: the line, this Mac's day and the pictures, then taken back or ticked", async () => {
  const a = await ok({ n: 1, do: "failed", said: "stays\n  empty", pics: [PIC] });
  assert.equal(a.is, "in");
  assert.ok(text().includes(`- [ ] Pull the list down\n  - Didn't work (${DAY}): stays empty\n  - Picture: ~/.herdr/phone/pictures/${ANN.id}/${PIC}.jpg\n- [ ] Turn`), text());
  assert.deepEqual(sent, [[ANN.id, "acme", [PIC]]]);
  const { is, said, day } = a.try.steps[1];
  assert.deepEqual([is, said, day, a.try.failed, a.try.open], ["failed", "stays empty", DAY, 1, 2]);
  assert.equal((await ok({ n: 1, do: "back" })).is, "in");
  assert.equal(text(), TEXT);
  await ok({ n: 1, do: "failed" });
  await ok({ n: 1, do: "tick" });
  assert.equal(text(), TEXT.replace("- [ ] Pull", "- [x] Pull"));
});

test("the line changed without a word of pictures: those on the card stay; none at all takes them away", async () => {
  await ok({ n: 1, do: "failed", said: "stays empty", pics: [PIC] });
  const picture = `  - Picture: ~/.herdr/phone/pictures/${ANN.id}/${PIC}.jpg\n`;
  assert.equal((await ok({ n: 1, do: "failed", said: "stays empty, twice" })).is, "in");
  assert.ok(text().includes(`(${DAY}): stays empty, twice\n${picture}- [ ] Turn`), text());
  assert.equal((await ok({ n: 1, do: "failed", said: "stays empty", pics: [] })).is, "in");
  assert.ok(text().includes(`(${DAY}): stays empty\n- [ ] Turn`), text());
});

test("a note an agent wrote meanwhile stays, and the step is in", async () => {
  const was = sum();
  put(TEXT.replace("- built\n", "- built\n- by the agent\n").replace("status: review", "status: doing"));
  assert.equal((await ok({ n: 2, do: "tick", was })).is, "in");
  assert.ok(text().includes("- by the agent\n") && text().includes("status: doing") && text().includes("- [x] Turn"));
});

test("another list: nothing is written, and the new one comes back", async () => {
  const was = sum(), next = TEXT.replace("Pull the list down", "Pull it down twice");
  put(next);
  const r = await ok({ n: 1, do: "tick", was });
  assert.deepEqual([r.is, r.try.steps[1].text, text()], ["changed", "Pull it down twice", next]);
  put(HEAD);
  assert.deepEqual(await ok({ n: 1, do: "tick", was }), { is: "changed", try: null });
  fs.rmSync(file);
  assert.deepEqual(await ok({ n: 1, do: "tick", was }), { is: "gone" });
  assert.ok(!fs.existsSync(file), "it isn't made anew");
});

test("what can't be: a long line, pictures that aren't here, a file that can't be written", async () => {
  assert.deepEqual(await ok({ n: 1, do: "failed", said: "x".repeat(1001) }), { is: "no", why: "long" });
  assert.deepEqual(await ok({ n: 1, do: "failed", pics: [PIC, "ffffffffffffffff"] }), { is: "no", why: "pictures", pics: ["ffffffffffffffff"] });
  fs.chmodSync(file, 0o444);
  assert.deepEqual(await ok({ n: 1, do: "tick" }), { is: "no", why: "write" });
  fs.chmodSync(file, 0o644);
  assert.equal(text(), TEXT);
  const bytes = Buffer.concat([Buffer.from(TEXT), Buffer.from([0xff, 0x0a])]);
  fs.writeFileSync(file, bytes);
  assert.deepEqual(await ok({ n: 1, do: "tick" }), { is: "no", why: "write" });
  assert.ok(fs.readFileSync(file).equals(bytes));
  put(TEXT);
  assert.equal((await step({ n: 1, do: "undo" })).error, "failed");
  assert.equal((await step({ n: 9, do: "tick" })).error, "failed");
  assert.deepEqual([sent, did], [[], []]);
});

test("switched off, or the phone removed, right before the write: nothing is written", async (t) => {
  gone = "removed";
  assert.equal((await step({ n: 1, do: "tick" })).error, "not_there");
  gone = null;
  // The switch goes off once the change is made and before the file takes the old one's place.
  const { gate } = m.reads, look = gate.look, real = fs.fsyncSync;
  let off = false;
  t.mock.method(fs, "fsyncSync", (fd) => { off = true; return real(fd); });
  gate.look = function () { const r = look.call(gate); return off ? { ...r, on: [] } : r; };
  try { assert.equal((await step({ n: 1, do: "tick" })).error, "not_there"); } finally { gate.look = look; }
  assert.ok(off);
  assert.equal(text(), TEXT);
  assert.deepEqual(fs.readdirSync(path.dirname(file)).filter((n) => n.endsWith(".tmp")), []);
});

test("the list changes after the card was read and before it's written: nothing goes onto another step", async (t) => {
  const was = sum(), next = TEXT.replace("- [ ] Pull", "- [ ] Sign in again\n- [ ] Pull"), real = fs.fsyncSync;
  let done = false;
  t.mock.method(fs, "fsyncSync", (fd) => { if (!done) { done = true; put(next); } return real(fd); });
  let r;
  try { r = await ok({ n: 1, do: "tick", was }); } finally { t.mock.restoreAll(); }
  assert.deepEqual([done, r.is, text()], [true, "changed", next]);
});

test("a full disk: nothing is written, and nothing is left beside the card", async (t) => {
  t.mock.method(fs, "writeSync", () => { throw Object.assign(new Error("no space"), { code: "ENOSPC" }); });
  t.mock.method(fs, "writeFileSync", () => { throw Object.assign(new Error("no space"), { code: "ENOSPC" }); });
  let r;
  try { r = await ok({ n: 1, do: "tick" }); } finally { t.mock.restoreAll(); }
  assert.deepEqual(r, { is: "no", why: "write" });
  assert.equal(text(), TEXT);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ["ACM-12.md"]);
});

test("a picture of another phone or workspace is as one that isn't here", async () => {
  const dir = `${h}/.herdr/phone/pictures`, real = new PicPut({ dir }), was = pictures.get, here = (p) => p.replace(/^.*\//, "");
  const of = { [ANN.id]: "1".repeat(16), pabcdefabcd: "2".repeat(16) }, ws = { acme: "3".repeat(16), shop: "4".repeat(16) };
  for (const [phone, pic, w] of [[ANN.id, of[ANN.id], "acme"], ["pabcdefabcd", of.pabcdefabcd, "acme"], [ANN.id, ws.shop, "shop"]]) {
    fs.mkdirSync(`${dir}/${phone}`, { recursive: true });
    fs.writeFileSync(`${dir}/${phone}/${pic}.png`, "x");
    fs.writeFileSync(`${dir}/${phone}/${pic}.json`, JSON.stringify({ v: 1, ws: w, kind: "png", size: 1, sum: "0".repeat(64), at: Date.now(), w: 1, h: 1 }));
  }
  pictures.get = (...a) => real.get(...a);
  try {
    for (const pic of [of.pabcdefabcd, ws.shop]) assert.deepEqual(await ok({ n: 1, do: "failed", pics: [pic] }), { is: "no", why: "pictures", pics: [pic] }, here(pic));
    assert.equal(text(), TEXT);
    assert.equal((await ok({ n: 1, do: "failed", pics: [of[ANN.id]] })).is, "in", "its own");
  } finally { pictures.get = was; fs.rmSync(dir, { recursive: true, force: true }); }
});

test("Settings, Phone: several ticks on one card within five minutes are one row, and never the line", async () => {
  let now = new Date(2026, 11, 27, 12, 0).getTime();
  const list = new Did({ file: `${h}/did.json`, homes: m.reads.homes, cardOf: (ws, name) => (name === "ACM-12" ? { id: "ACM-12", title: "Bills" } : null), now: () => now }), x = { phone: ANN.id, name: ANN.name, what: "step", ws: "acme", card: "ACM-12" };
  const words = () => didView(list.list, { now }).days.flatMap((d) => d.rows.map((r) => r.what));
  for (let i = 0; i < 3; i++) { list.card({ ...x, how: "tick" }); now += 4 * 60000; }
  assert.deepEqual(words(), ["Ticked 3 steps of “ACM-12 Bills”"], "each within five of the one before");
  now += 6 * 60000;
  list.card({ ...x, how: "tick" });
  list.card({ ...x, how: "tick", phone: "pabcdefabcd", name: "Ben's phone" });
  list.card({ ...x, how: "tick", card: "ACM-13" });
  for (const how of ["untick", "failed", "back"]) list.card({ ...x, how });
  list.card({ ...x, what: "back" });
  list.card({ ...x, what: "back" });
  assert.deepEqual(words(), ["Sent what didn't work in “ACM-12 Bills” to its agent", "Sent what didn't work in “ACM-12 Bills” to its agent", "Took back that a step of “ACM-12 Bills” didn't work", "Marked a step of “ACM-12 Bills” as not working", "Unticked a step of “ACM-12 Bills”", "Ticked a step of “ACM-13”", "Ticked a step of “ACM-12 Bills”", "Ticked a step of “ACM-12 Bills”", "Ticked 3 steps of “ACM-12 Bills”"]);
  list.stop();
});

test("switched off, or the phone removed, right after the write: the row for Settings is there, and it isn't said to be in", async (t) => {
  const real = fs.renameSync;
  for (const [late, on] of [[0, () => { gone = "removed"; }], [10, () => { gone = "removed"; }], [0, () => fs.writeFileSync(`${h}/off.json`, '["acme"]')]]) {
    put(TEXT);
    did = [];
    t.mock.method(fs, "renameSync", (a, b) => { real(a, b); if (b.endsWith("/ACM-12.md")) { if (late) setTimeout(on, late); else on(); } });
    const r = await step({ n: 1, do: "failed", pics: [PIC] });
    t.mock.restoreAll();
    gone = null;
    fs.writeFileSync(`${h}/off.json`, "[]");
    assert.deepEqual([r.error, did.map((x) => [x.what, x.how, x.card]), sent.length > 0], ["not_there", [["step", "failed", "ACM-12"]], true]);
    assert.match(text(), /didn't work/i);
  }
});
