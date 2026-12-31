// A text file that's changed from a phone: once or not at all, never over what somebody else wrote, with the text from before kept. A made-up home.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { world, mac, endAll, number, sha, until, BEN } from "./phone-code-world.mjs";
import { SWAP } from "../mods/ws-switcher/phone/put.js";
import { changesOf } from "../mods/ws-switcher/phone/filesave.js";
import { kept, thingWords } from "../mods/ws-settings/phonelists.js";

after(endAll);
const eq = assert.deepEqual, OLD = "# Plan\n\n- Cart\n- Checkout\n", NEW = "# Plan\n\n- Cart\n- Checkout with Apple Pay\n", OTHER = "# Plan\n\n- Cart, done\n- Checkout\n";
const no = (why, more) => ({ is: "no", why, ...more });
async function up(o) {
  const w = world(), f = `${w.shop}/docs/plan.md`; w.f = f;
  fs.mkdirSync(`${w.shop}/docs`); fs.writeFileSync(f, OLD, { mode: 0o640 });
  const m = await mac(w, o), files = await m.ask("files"), shop = files.projects.find((p) => p.name === "shop"), at = { place: shop.place, path: "docs/plan.md" };
  const read = () => fs.readFileSync(f, "utf8"), save = (more = {}, who) => m.ask("file_save", { act: number(), ...at, was: sha(OLD), with: NEW, ...more }, who);
  const books = () => JSON.parse(fs.readFileSync(`${w.dir}/before/list.json`, "utf8")).list, left = (d = `${w.shop}/docs`) => fs.readdirSync(d).filter((n) => n !== "plan.md");
  const rows = () => { m.worker.looked.write(); return kept(fs.readFileSync(`${w.dir}/looked.json`, "utf8")).things.filter((e) => e.what === "file").map((e) => [thingWords(e, "Face ID"), e.unsure === true]); };
  return { w, m, at, shop, f, read, save, books, left, rows };
}

test("read, saved, put back, and put back again; the mode stays and nothing is left beside it", async () => {
  const x = await up(), { m, at } = x, act = number(), e = await m.ask("file_edit", at);
  eq(e, { ...at, name: "plan.md", state: "here", text: OLD, sum: sha(OLD), bytes: Buffer.byteLength(OLD), edit: true });
  const r = await x.save({ act });
  eq([r.is, r.sum, r.bytes, r.back.act, r.back.sum, r.back.until - r.back.at], ["in", sha(NEW), Buffer.byteLength(NEW), act, sha(OLD), 30 * 86400000]);
  eq([x.read(), fs.statSync(x.f).mode & 0o777, x.left()], [NEW, 0o640, []]);
  eq(await x.save({ act }), r); eq(await m.did(act), r); eq(x.books().length, 1); // the same press again
  eq(await x.save({ act, with: OTHER }), no("number"));
  eq((await m.ask("file_edit", at)).back, r.back);
  const b = await m.ask("file_back", { act: number(), ...at, was: sha(NEW), to: act });
  eq([b.is, b.sum, x.read(), b.back.sum], ["in", sha(OLD), OLD, sha(NEW)]);
  eq(await m.ask("file_back", { act: number(), ...at, was: sha(OLD), to: act }), no("gone")); // that one isn't the newest any more
  eq((await m.ask("file_back", { act: number(), ...at, was: sha(OLD), to: b.back.act })).is, "in"); eq(x.read(), NEW);
  eq(await x.save({ was: sha(NEW) }), { is: "in", same: true, sum: sha(NEW), bytes: Buffer.byteLength(NEW) });
  const lines = fs.readFileSync(`${x.w.dir}/sets.jsonl`, "utf8"); for (const t of ["Checkout", x.w.h]) assert.ok(!lines.includes(t), t);
});
test("changed since: nothing is written, what's there comes along; Keep mine is a new press on that one", async () => {
  const x = await up(), act = number(); fs.writeFileSync(x.f, OTHER);
  eq(await x.save({ act }), no("changed", { now: { sum: sha(OTHER), text: OTHER, edit: true } })); eq(x.read(), OTHER);
  eq(await x.m.ask("file_differs", { ...x.at, with: NEW }), { state: "here", sum: sha(OTHER), text: OTHER, edit: true, changes: " # Plan\n \n-- Cart, done\n-- Checkout\n+- Cart\n+- Checkout with Apple Pay", pieces: [[1, 1, 6]] });
  fs.rmSync(x.f); eq(await x.m.did(act), no("changed", { now: null })); fs.writeFileSync(x.f, OTHER);
  eq((await x.save({ was: sha(OTHER) })).is, "in"); eq(x.read(), NEW); eq(x.books().length, 1);
});
test("removed or renamed: gone, with the folders above it, and nothing is made", async () => {
  const x = await up(); fs.renameSync(x.f, `${x.w.shop}/docs/later.md`);
  const r = await x.save(); eq([r.is, r.why, r.up.at(-1).name], ["no", "gone", "docs"]); eq(fs.existsSync(x.f), false);
  fs.rmSync(`${x.w.shop}/docs`, { recursive: true }); eq((await x.save()).why, "gone");
});
test("line ends and the mark at the start stay; an empty one; what can't be written", async () => {
  const x = await up(), odd = `\uFEFF${OLD.replaceAll("\n", "\r\n")}`; fs.writeFileSync(x.f, odd);
  const e = await x.m.ask("file_edit", x.at); eq([e.text, e.bytes], [OLD, Buffer.byteLength(odd)]);
  eq((await x.save()).is, "in"); eq(x.read(), `\uFEFF${NEW.replaceAll("\n", "\r\n")}`);
  eq((await x.save({ was: sha(NEW), with: "" })).is, "in"); eq((await x.save({ was: sha(""), with: OLD })).is, "in");
  fs.writeFileSync(x.f, OLD);
  for (const [t, why] of [["a\0", "text"], ["\ud800", "text"], [7, "text"], ["a".repeat(61441), "long"]]) eq(await x.save({ with: t }), no(why)); eq(x.read(), OLD);
});
test("no room on the disk, or for the text from before: the old one is whole", async () => {
  const x = await up(), { openSync, writeFileSync } = fs, full = Object.assign(new Error("full"), { code: "ENOSPC", syscall: "write" });
  for (const which of [/\.phone-/, /\/before\//]) {
    const fds = new Set();
    fs.openSync = (f, ...a) => { const h = openSync(f, ...a); if (which.test(String(f))) fds.add(h); return h; };
    fs.writeFileSync = (f, ...a) => { if (fds.has(f) || which.test(String(f))) throw full; return writeFileSync(f, ...a); };
    try { eq(await x.save(), no("write")); } finally { Object.assign(fs, { openSync, writeFileSync }); }
    eq([x.read(), x.left(), x.rows()], [OLD, [], []]);
  }
  eq((await x.save()).is, "in");
});
for (const [when, mark] of [["right before the swap", "# compared\n"], ["in the middle of it", "# swapped\n"]]) test(`somebody writes ${when}: neither text is lost`, async () => {
  const x = await up(), code = SWAP.code; SWAP.code = code.replace(mark, () => `${mark}{ open(my $h, ">", "$at.mac"); print $h "${OTHER}"; close($h); rename("$at.mac", $at); }\n`);
  let r; try { r = await x.save(); } finally { SWAP.code = code; }
  const now = x.read(); eq(now, OTHER); eq(x.left(), []);
  if (r.is === "in") eq(x.books().length, 1); else eq([r.why, r.now.text], ["changed", OTHER]); // by what's there
});
test("two phones at once: one is in, the other hears of it", async () => {
  const x = await up(), r = await Promise.all([x.save(), x.save({ with: OTHER }, { l: x.m.line(), who: BEN })]);
  eq(r.map((o) => o.why ?? o.is).sort(), ["changed", "in"]); eq(sha(x.read()), r.find((o) => o.is === "in").sum);
});
test("signed: saved and put back, and not with another text, an old one, or another phone's", async () => {
  const x = await up(), f = `${x.w.shop}/AGENTS.md`, item = `${x.at.place} AGENTS.md`; fs.writeFileSync(f, OLD);
  const parts = { do: "file", item, seen: sha(OLD), to: sha(NEW), back: "-" }, send = (s, more = {}) => x.m.ask("file_save", { ...s, act: undefined, with: NEW, ...more });
  eq(await send(x.m.signed(parts), { with: OTHER }), no("text")); eq(await send(x.m.signed(parts, { at: Date.now() - 400000 })), no("clock")); eq(await send(x.m.signed(parts, { who: BEN })), no("phone"));
  const s = x.m.signed(parts); eq(await send({ ...s, sig: x.m.signed(parts).sig }), no("signature")); eq(fs.readFileSync(f, "utf8"), OLD);
  const t = x.m.signed(parts), r = await send(t); eq([r.is, r.back.sign, fs.readFileSync(f, "utf8")], ["in", true, NEW]);
  eq((await x.m.ask("file_back", { act: number(), ...x.at, path: "AGENTS.md", was: sha(NEW), to: t.act })).why, "sign");
  const b = x.m.signed({ ...parts, seen: sha(NEW), to: sha(OLD), back: t.act }); eq((await x.m.ask("file_back", { text: b.text, sig: b.sig })).is, "in"); eq(fs.readFileSync(f, "utf8"), OLD);
  eq(x.rows().map(([s]) => s), ["Put AGENTS.md in shop · main back, which agents follow", "Changed AGENTS.md in shop · main, which agents follow"]);
});
test("a key in it is told of, and that it was seen is written down", async () => {
  const x = await up(), key = `sk-ant-${"api03-MadeUp0ForThisExample1Only2".repeat(2)}`; fs.writeFileSync(x.f, `${key}\n`);
  eq((await x.m.ask("file_edit", x.at)).keys, [[0, key.length]]);
  eq(x.m.worker.looked.things.filter((e) => e.what === "show").map((e) => [e.on, e.of]), [["shop/docs/plan.md", "text"]]);
});
test("a worktree's row has its repo and branch, one that did nothing has none", async () => {
  const x = await up(), tree = x.shop.trees[0].place; fs.writeFileSync(`${x.w.cart}/a.md`, OLD);
  eq((await x.save({ place: tree, path: "a.md" })).is, "in"); eq((await x.save({ was: sha("x") })).why, "changed");
  eq(x.rows(), [["Changed a.md in shop · feat/cart", false]]);
});
// The Mac's part ends in the middle: a new one over the same home says what became of it, by the file.
for (const [when, wrote, is] of [["before the swap", null, "never"], ["after it", NEW, "in"], ["and somebody wrote since", OTHER, "unsure"]]) test(`ended after it was begun, ${when}: ${is}`, async () => {
  const x = await up(), act = number(), stopped = new Promise(() => {}), P = x.m.worker.fileSave.writer, { put } = P;
  // Everything up to the swap, and then nothing more: as a program that's gone.
  let begun = false; const begin = x.m.worker.does.presses.begin; x.m.worker.does.presses.begin = function (...a) { begin.apply(this, a); begun = true; throw Object.assign(new Error("gone"), { gone: true }); };
  P.drop = () => {}; P.put = async (...a) => { try { return await put.apply(P, a); } catch (e) { if (e.gone) return stopped; throw e; } };
  x.save({ act }); await until(() => begun);
  if (wrote) fs.writeFileSync(x.f, wrote);
  const n = await mac(x.w); await n.worker.fileSave.start();
  const r = await n.did(act); eq(r.is, is);
  if (is === "in") eq([r.sum, r.bytes, r.back.act], [sha(NEW), Buffer.byteLength(NEW), act]);
  eq(x.books().length, is === "never" ? 0 : 1);
  n.worker.looked.write(); eq(kept(fs.readFileSync(`${x.w.dir}/looked.json`, "utf8")).things.filter((e) => e.what === "file").map((e) => e.unsure === true), is === "never" ? [] : [is === "unsure"]);
});
test("what differs, as git shows it", () => {
  const n = (k) => Array.from({ length: k }, (_, i) => `${i + 1}`), text = (l) => `${l.join("\n")}\n`, a = n(30), b = a.slice(); b[4] = "five"; b.splice(20, 1); b.push("31");
  const r = changesOf(text(a), text(b)); eq(r.pieces, [[2, 2, 8], [18, 18, 7], [28, 27, 4]]); eq(r.changes.split("\n").length, 19);
  eq(changesOf("", "a\n"), { changes: "+a", pieces: [[0, 1, 1]] }); eq(changesOf("a", "a\n").changes, "-a\n\\ No newline at end of file\n+a"); eq(changesOf(OLD, OLD), { changes: "", pieces: [] });
  eq(changesOf("", text(n(2500))).more, true);
});
