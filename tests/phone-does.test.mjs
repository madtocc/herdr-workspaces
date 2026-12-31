// A press of a phone on an automation, an agent or a task: once or not at all, and what became of it. And the message it signs.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import * as A from "../mods/ws-switcher/actsigned.js";
import { verified } from "../mods/ws-switcher/signfacts.js";
import { Does } from "../mods/ws-switcher/phone/does.js";
import { Presses } from "../mods/ws-switcher/phone/presses.js";

const CODE = JSON.parse(fs.readFileSync(new URL("./phone-code-vectors.json", import.meta.url), "utf8"));
const V = JSON.parse(fs.readFileSync(new URL("./phone-act-vectors.json", import.meta.url), "utf8")), un = (s) => Buffer.from(s, "base64");

test("the message: the same bytes from its parts and back, and nothing that's written another way", () => {
  for (const g of V.good) {
    assert.equal(A.messageOf(g.parts)?.toString("base64"), g.text, g.name);
    assert.deepEqual(A.partsOf(un(g.text)), g.parts, g.name);
    assert.equal(crypto.createHash("sha256").update(un(g.text)).digest("hex"), g.sum);
    assert.ok(verified(un(g.text), un(g.sig), V.signKey), g.name);
  }
  for (const b of V.bad) assert.equal(A.partsOf(un(b.text)), null, b.name);
  const other = un(V.bad.find((b) => b.name === "another version").text);
  assert.deepEqual([A.otherVersion(other), A.otherVersion(un(V.good[0].text))], [true, false]);
  assert.equal(A.messageOf({ ...V.good[4].parts, do: "constructor" }), null);
});

test("the messages of a pull request and a worktree: the same bytes from their parts and back, and nothing written another way", () => {
  for (const g of CODE.good) {
    assert.equal(A.messageOf(g.parts)?.toString("base64"), g.text, g.name);
    assert.deepEqual(A.partsOf(un(g.text)), g.parts, g.name);
    assert.ok(verified(un(g.text), un(g.sig), CODE.signKey), g.name);
  }
  for (const b of CODE.bad) assert.equal(A.partsOf(un(b.text)), null, b.name);
});

test("one that ends between two looks is told as it ended, not as one nobody can tell", async () => {
  const { w, press, start } = world();
  let asked = 0;
  w.says = () => ({ is: "unsure", later: true });
  await press(async (run) => { run.begin({ look: { what: "auto", on: "backup", how: "run" } }); return null; });
  w.says = () => (++asked < 2 ? { is: "unsure", later: true } : { is: "in" });
  const next = start();
  assert.deepEqual(await next.did(), { is: "in", run: "r1" });
});

const dirs = [];
process.on("exit", () => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const phone = { id: "p0123456789", name: "Phone" }, ACT = "00000000000000a1";
// One start of the part for phones. w: what's left when it ends: the folder, what's on, what the "deed" did.
function world(w = {}) {
  if (!w.dir) { w.dir = fs.mkdtempSync("/tmp/p6-does."); dirs.push(w.dir); Object.assign(w, { on: ["acme"], did: [], notes: [], signKey: V.signKey, says: () => ({ is: "never" }) }); fs.writeFileSync(`${w.dir}/hostkey`, `ssh-ed25519 ${V.mac}\n`); }
  const calls = new Map(), gate = { add: (n, _k, fn) => calls.set(n, fn), look: () => ({ on: w.on.map((id) => ({ id })) }), looked: { note: (x) => w.notes.push(x), drop: () => w.notes.push("dropped") } };
  const presses = new Presses({ file: `${w.dir}/sets.jsonl`, gate, phones: () => [phone] });
  const does = new Does({ gate, presses, book: { phones: () => [{ id: phone.id, signKey: w.signKey, confirmed: true }] }, dir: w.dir, refuses: () => w.shut ?? null, now: () => w.now ?? Date.now() });
  does.kind("run", { judge: (x) => w.says(x), tells: () => ({ run: "r1" }), off: "automations", over: (x) => w.did.push(`tidy ${x.state}`) });
  const press = (fn, more = {}) => does.once({ phone, ws: "acme", what: "run", act: ACT, asked: { name: "backup" }, ...more }, fn);
  return { w, does, presses, press, did: (a = {}) => calls.get("act_did")(phone, { ws: "acme", act: ACT, ...a }), start: () => world(w) };
}
const deed = (w, r = { is: "in" }) => async (run) => { run.begin({ look: { what: "auto", on: "backup", how: "run" } }); w.did.push("deed"); return r; };

test("the same press again does nothing again and answers the same, also after a new start", async () => {
  const { w, press, did, start } = world();
  assert.deepEqual(await press(deed(w)), { is: "in", run: "r1" });
  assert.deepEqual(await press(deed(w)), { is: "in", run: "r1" });
  assert.deepEqual(await press(deed(w), { asked: { name: "other" } }), { is: "no", why: "number" });
  const next = start();
  assert.deepEqual([await next.press(deed(w)), await next.did(), await did({ ws: "blog" })], [{ is: "in", run: "r1" }, { is: "in", run: "r1" }, { is: "never" }]);
  assert.deepEqual(w.did, ["deed", "tidy in", "tidy in"], "each start looks once whether something was left");
});

test("a no sticks to its number, with what stood beside it", async () => {
  const { w, press, did, start } = world(), no = async () => ({ is: "no", why: "changed", now: { name: "backup" } });
  assert.deepEqual(await press(no), { is: "no", why: "changed", now: { name: "backup" } });
  assert.deepEqual(await press(deed(w)), { is: "no", why: "changed", now: { name: "backup" } });
  assert.deepEqual([await did(), await start().did()], [{ is: "no", why: "changed", now: { name: "backup" } }, { is: "no", why: "changed", now: null }]);
  assert.deepEqual(w.did, ["tidy no"]);
});

test("asked about before it came, it can't count later; and what goes on says how far it is", async () => {
  const { w, press, did } = world();
  assert.deepEqual(await did(), { is: "never" });
  assert.deepEqual([await press(deed(w)), w.did], [{ is: "never" }, []]);
  let end;
  const act = "00000000000000b2", slow = press(async (run) => { run.begin({ look: { what: "auto", on: "backup", how: "run" } }); run.step("check"); await new Promise((r) => { end = r; }); return { is: "in" }; }, { act, wait: 5 });
  const r = await slow;
  assert.deepEqual([r.is, r.step, typeof r.since], ["running", "check", "number"]);
  assert.equal((await did({ act })).step, "check");
  end();
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(await did({ act }), { is: "in", run: "r1" });
});

test("switched off, removed or with another key right before the deed: nothing is done", async () => {
  for (const change of [(w) => { w.on = []; }, (w) => { w.shut = "removed"; }, (w) => { w.signKey = null; }]) {
    const { w, press } = world();
    await assert.rejects(press(async (run) => { change(w); return deed(w)(run); }), { word: "not_there" });
    assert.deepEqual(w.did.filter((x) => x === "deed"), []);
    assert.doesNotMatch(fs.readFileSync(`${w.dir}/sets.jsonl`, "utf8"), /begun/);
  }
  const { w, press, did } = world();
  await press(deed(w));
  w.on = [];
  assert.deepEqual(await did(), { is: "in" }, "of a workspace that's off nothing but the word");
});

test("it ended right behind the first line: this Mac's files say what became of it", async () => {
  for (const [says, is] of [[{ is: "never" }, "never"], [{ is: "in" }, "in"], [{ is: "unsure", later: true }, "running"], [{ is: "unsure" }, "unsure"]]) {
    const { w, press, start } = world();
    press(async (run) => { run.begin({ look: { what: "auto", on: "backup", how: "run" } }); await new Promise(() => {}); }, { wait: 1 });
    await new Promise((r) => setTimeout(r, 3));
    w.says = () => says;
    assert.equal((await start().did()).is, is);
  }
});

test("an end that can't be noted is looked for twice, not for ever", async () => {
  const { w, press, start } = world();
  press(async (run) => { run.begin({ look: { what: "auto", on: "backup", how: "run" } }); await new Promise(() => {}); }, { wait: 1 });
  await new Promise((r) => setTimeout(r, 3));
  w.says = () => ({ is: "in" });
  const anew = start();
  anew.presses.end = () => {};
  assert.equal((await anew.did()).is, "unsure");
});

test("the disk is full: nothing is done", async () => {
  const { w, press } = world();
  fs.mkdirSync(`${w.dir}/no`);
  const { presses } = world(w), begin = presses.write;
  assert.ok(begin);
  const x = await press(async (run) => { fs.rmSync(`${w.dir}/sets.jsonl`, { force: true }); fs.mkdirSync(`${w.dir}/sets.jsonl`); return deed(w)(run); });
  assert.deepEqual([x, w.did], [{ is: "no", why: "write" }, []]);
});

test("what's signed counts for this press, this phone, this Mac and five minutes", async () => {
  const { w, does, press } = world(), g = V.good[4], entry = { act: g.parts.n, ws: "acme", phone: phone.id }, run = { entry, phone, key: V.signKey }, ask = { text: g.text, sig: g.sig };
  w.now = g.parts.at + 1000;
  assert.deepEqual(does.signed(run, ask, "run"), { p: g.parts });
  assert.equal(does.signed(run, {}, "run").why, "signature");
  assert.equal(does.signed(run, { ...ask, sig: V.good[0].sig }, "run").why, "signature");
  assert.equal(does.signed(run, ask, "allow").why, "text");
  assert.equal(does.signed({ ...run, entry: { ...entry, act: ACT } }, ask, "run").why, "text");
  assert.equal(does.signed({ ...run, entry: { ...entry, ws: "blog" } }, ask, "run").why, "text");
  assert.equal(does.signed({ ...run, phone: { id: "p9999999999" } }, ask, "run").why, "phone");
  w.now = g.parts.at + 300001;
  assert.equal(does.signed(run, ask, "run").why, "clock");
  fs.writeFileSync(`${w.dir}/hostkey`, "ssh-ed25519 AAAA\n");
  assert.equal(does.signed(run, ask, "run").why, "mac");
  assert.ok(press);
});
