// A workspace's notes from a phone (phone/noteread.js, notes.js): what's read, and that no word is lost, whoever else writes and
// whatever ends in between. Made-up homes, and a stand-in for the Trash.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { home, number, until, wait, ANN, BEN } from "./phone-start-world.mjs";
import { maker, child } from "./phone-makes-child.mjs";
import { broken, notesOf, trashIn, trashed, windowOf, endsAt } from "./phone-notes-child.mjs";
import { noteSum as sum } from "../mods/ws-switcher/phone/noteread.js";
import { written } from "../mods/ws-switcher/phone/notes.js";
import { bodyOf, cardOf } from "../mods/ws-switcher/notesfacts.js";
import { cardField } from "../mods/ws-switcher/specfacts.js";

const AT = new Date(2026, 11, 27, 9, 12).getTime(), DAY = "2026-12-27-0912", LONG = 128 * 1024;
const homes = [], open = [];
after(async () => { for (const m of open) await m.stop(); for (const h of homes) { try { fs.chmodSync(notesOf(h), 0o700); } catch {} fs.rmSync(h, { recursive: true, force: true }); } });
function world({ now = () => AT, notes = {} } = {}) {
  const h = home();
  homes.push(h);
  console.log("HOME of this test:", h);
  trashIn(h);
  const w = {
    h, dir: notesOf(h), m: null,
    begin(o = {}) { w.m = maker(h, { now, ...o }); open.push(w.m); return w.m; },
    ask: (call, args, phone) => w.m.asks1(call, args, phone),
    put(name, text, at) { fs.mkdirSync(w.dir, { recursive: true }); fs.writeFileSync(`${w.dir}/${name}.md`, text); if (at) fs.utimesSync(`${w.dir}/${name}.md`, at / 1000, at / 1000); },
    text: (name) => fs.readFileSync(`${w.dir}/${name}.md`, "utf8"),
    names: () => { try { return fs.readdirSync(w.dir).filter((n) => !n.startsWith(".")).sort(); } catch { return []; } },
    cards: () => { try { return fs.readdirSync(`${h}/.herdr/workspaces/acme/tasks`).filter((n) => !n.startsWith(".")).sort(); } catch { return []; } },
    off: (...ids) => fs.writeFileSync(`${h}/off.json`, JSON.stringify(ids)),
    features: (f) => fs.writeFileSync(`${h}/.herdr/settings.jsonc`, JSON.stringify({ features: f })),
    set: (note, was, text, more = {}, phone) => w.ask("note_set", { note, was: sum(was), text, ...more }, phone),
  };
  for (const [n, t] of Object.entries(notes)) w.put(n, t);
  w.begin();
  return w;
}
const keys = (o) => Object.keys(o).sort().join(" "), NOTE = "at edited n note size state sum text title whole";
const A = `${DAY}-questions`, B = `${DAY}-bread`;

// --- what's read ---

test("the list and one note: their fields, sixty in pages, and words", async () => {
  const w = world();
  assert.deepEqual([(await w.ask("notes")).count, (await w.ask("notes")).notes], [0, []]);
  for (let i = 0; i < 60; i++) w.put(`2026-12-${String(1 + (i % 28)).padStart(2, "0")}-1${String(i).padStart(3, "0")}-n${i}`, `# Note ${i}\n\n- ${i % 2 ? "odd Map" : "even"} tiles\n`, AT - i * 60000);
  const p = await w.ask("notes"), q = await w.ask("notes", { from: 50, most: 50 });
  assert.equal(keys(p), "all at count from n notes words");
  assert.equal(keys(p.notes[0]), "edited note snippet title");
  assert.deepEqual([p.notes.length, p.all, p.count, q.notes.length, q.all, q.from, q.n === p.n], [50, false, 60, 10, true, 50, true]);
  assert.deepEqual([...p.notes, ...q.notes].map((x) => x.title), Array.from({ length: 60 }, (_, i) => `Note ${i}`));
  assert.deepEqual(p.notes[1], { note: "2026-12-02-1001-n1", title: "Note 1", snippet: "odd Map tiles", edited: AT - 60000 });
  assert.equal((await w.ask("notes", { most: 500 })).notes.length, 60);
  const found = async (words) => (await w.ask("notes", { words })).notes.map((x) => x.title);
  assert.deepEqual([(await found("map ODD")).length, await found("note 1007 tiles"), await found("nowhere")], [30, ["Note 7"], []]);
  const one = await w.ask("note", { note: "2026-12-02-1001-n1" });
  assert.equal(keys(one), NOTE);
  assert.deepEqual({ ...one, n: 0, at: 0 }, { state: "here", n: 0, at: 0, note: "2026-12-02-1001-n1", title: "Note 1", text: "# Note 1\n\n- odd Map tiles\n", sum: sum("# Note 1\n\n- odd Map tiles\n"), edited: AT - 60000, size: 26, whole: true });
  assert.deepEqual([await w.ask("note", { note: "2026-12-01-1000-old" }), await w.ask("note", { note: "../workspace" }), await w.ask("notes", { ws: "kitchen" })], [{ state: "gone" }, { state: "gone" }, { error: "not_there" }]);
  w.features({ notes: false });
  assert.deepEqual([await w.ask("notes"), await w.ask("note", { note: A }), await w.ask("note_new", { act: number(), text: "x" }), await w.set(A, "", "x"), await w.ask("note_drop", { note: A, was: "x" })], Array(5).fill({ off: "notes" }));
});

test("odd files: front matter, a rule, CRLF, long, not UTF-8, empty, a folder, links", async () => {
  const long = `Long\n${"é".repeat(200000)}`, w = world({ notes: { [`${DAY}-head`]: "---\nfrom: agent\n---\nTitle\n", [`${DAY}-rule`]: "---\nA rule first\n", [`${DAY}-win`]: "Win\r\n\r\nline\r\n", [`${DAY}-long`]: long, [`${DAY}-empty`]: "", ".hidden": "x" } });
  fs.writeFileSync(`${w.dir}/${DAY}-bytes.md`, Buffer.from([0x41, 0xff, 0x0a]));
  fs.writeFileSync(`${w.dir}/plan.txt`, "x");
  fs.mkdirSync(`${w.dir}/folder.md`);
  fs.writeFileSync(`${w.h}/secret.md`, "Secret\n");
  fs.symlinkSync(`${w.h}/secret.md`, `${w.dir}/${DAY}-out.md`);
  fs.symlinkSync(`${w.dir}/${DAY}-win.md`, `${w.dir}/${DAY}-link.md`);
  const get = (n) => w.ask("note", { note: `${DAY}-${n}` });
  assert.deepEqual((await w.ask("notes")).notes.map((x) => x.note.slice(16)).sort(), ["bytes", "empty", "head", "link", "long", "rule", "win"]);
  assert.deepEqual([(await get("head")).text, (await get("rule")).text, (await get("win")).text, (await get("link")).text, (await get("empty")).title, (await get("out")).state], ["Title\n", "---\nA rule first\n", "Win\n\nline\n", "Win\n\nline\n", "", "gone"]);
  const l = await get("long");
  assert.deepEqual([l.whole, l.size, l.sum, Buffer.byteLength(l.text) <= LONG, l.text.endsWith("é"), (await get("bytes")).whole], [false, 400005, sum(long), true, true, false]);
  // Written: what was there around the text stays.
  assert.equal((await w.set(`${DAY}-head`, "Title\n", "Other\n")).is, "in");
  assert.equal(w.text(`${DAY}-head`), "---\nfrom: agent\n---\nOther\n");
  assert.deepEqual(await w.set(`${DAY}-win`, "Win\n\nline\n", "Win\n\nmore\n"), { is: "in", note: `${DAY}-win`, sum: sum("Win\n\nmore\n") });
  assert.equal(w.text(`${DAY}-win`), "Win\r\n\r\nmore\r\n");
  assert.equal((await w.set(`${DAY}-link`, "Win\n\nmore\n", "Linked\n")).is, "in");
  assert.deepEqual([w.text(`${DAY}-win`), fs.lstatSync(`${w.dir}/${DAY}-link.md`).isSymbolicLink()], ["Linked\r\n", true]);
  assert.equal((await w.set(`${DAY}-empty`, "", "Now\n")).is, "in");
  // One the phone never had all of, one that isn't UTF-8, a text that's too long: nothing is written.
  assert.deepEqual(await w.set(`${DAY}-long`, long, "x"), { is: "no", why: "long" });
  assert.deepEqual(await w.ask("note_set", { note: `${DAY}-bytes`, was: (await get("bytes")).sum, text: "x" }), { is: "no", why: "write" });
  assert.deepEqual(await w.set(`${DAY}-rule`, "---\nA rule first\n", "x".repeat(LONG + 1)), { is: "no", why: "long" });
  assert.deepEqual(await w.set(`${DAY}-out`, "Secret\n", "x"), { is: "gone" });
  assert.deepEqual([w.text(`${DAY}-long`) === long, fs.readFileSync(`${w.h}/secret.md`, "utf8")], [true, "Secret\n"]);
});

test("a text that looks like front matter stays a text, letter by letter", async () => {
  const w = world(), text = "---\nfoo: bar\n---\nand more\n", act = number();
  let r = await w.ask("note_new", { act, text: "-" }), was = "-";
  const name = r.note;
  for (let i = 2; i <= text.length; i++) { const now = text.slice(0, i); r = await w.ask("note_set", { note: name, was: r.sum, text: now }); assert.deepEqual(r, { is: "in", note: name, sum: sum(now) }, JSON.stringify(now)); was = now; }
  assert.deepEqual([was, (await w.ask("note", { note: name })).text, bodyOf(w.text(name))], [text, text, text]);
  assert.equal(bodyOf(written("a: b\r\n", text)), text);
});

test("who follows hears within a second, and nobody else", async () => {
  const w = world({ notes: { [A]: "One\n" } }), l = w.m.line(), other = w.m.line(), heard = (x) => x.said.filter((o) => o.event === "changed" && o.what === "notes");
  w.m.reads.gate.watch(other);
  await w.m.ask(l, "note", { note: A, follow: true });
  const looks = setInterval(() => w.m.reads.look(), 1000); // the worker's own
  try {
    await wait(700);
    assert.equal(heard(l).length, 0);
    const from = Date.now();
    w.put(A, "One two\n");
    await until(() => heard(l).length);
    assert.ok(Date.now() - from < 1300);
    assert.deepEqual([heard(l)[0], heard(other).length], [{ event: "changed", what: "notes", ws: "acme" }, 0]);
  } finally { clearInterval(looks); }
});

test("with no phone there nothing is kept and no folder read", async (t) => {
  const w = world({ notes: { [A]: "One\n" } });
  await w.ask("notes");
  const { reads } = w.m;
  assert.equal(reads.notes.by.size, 1);
  w.off("acme");
  reads.look();
  assert.equal(reads.notes.by.size, 0);
  w.off();
  await w.ask("notes");
  reads.rest();
  assert.deepEqual([reads.notes.by.size, reads.notes.said.size], [0, 0]);
  const read = t.mock.method(fs, "readdirSync");
  reads.touch(`acme/notes/${A}.md`);
  reads.look();
  assert.equal(read.mock.calls.filter((c) => String(c.arguments[0]).endsWith("/notes")).length, 0);
});

// --- which one it is ---

test("renamed by Herdr's window while it's open on the phone, and again; for an hour", async () => {
  let at = AT;
  const w = world({ now: () => at }), win = windowOf(w.h, () => at);
  w.m.reads.notes.now = () => at;
  fs.mkdirSync(w.dir);
  win.st.draft();
  await win.type("Que");
  const first = `${DAY}-que`;
  assert.equal((await w.ask("note", { note: first })).title, "Que");
  await win.type("Questions for\n");
  assert.equal((await w.ask("note", { note: first })).note, `${DAY}-questions-for`);
  await win.type("Questions for Thursday\n\nWho pays?\n");
  const r = await w.ask("note", { note: first });
  assert.deepEqual([r.note, r.text], [`${DAY}-questions-for-thursday`, "Questions for Thursday\n\nWho pays?\n"]);
  assert.deepEqual(await w.set(first, r.text, "Questions for Thursday\n\nWho?\n"), { is: "in", note: r.note, sum: sum("Questions for Thursday\n\nWho?\n") });
  at += 3600001;
  assert.equal((await w.ask("note", { note: first })).state, "gone");
  assert.equal((await w.set(first, "Questions for Thursday\n\nWho?\n", "Questions for Thursday\n\nMe\n")).note, r.note); // by its text
  assert.equal((await w.set(first, "no such text", "x")).is, "gone");
});

test("two of the same minute, one deleted: never taken for each other", async () => {
  // Both were seen; then with the same text; then the other one came as the first went, between two looks.
  const w = world({ notes: { [A]: "Questions\n", [B]: "Bread\n" } });
  await w.ask("notes");
  fs.rmSync(`${w.dir}/${A}.md`);
  assert.equal((await w.ask("note", { note: A })).state, "gone");
  assert.equal((await w.set(A, "Questions\n", "Questions?\n")).is, "gone");
  w.put(A, "Bread\n");
  await w.ask("notes");
  fs.rmSync(`${w.dir}/${A}.md`);
  await w.ask("notes");
  assert.equal((await w.set(A, "Bread\n", "Mine\n")).is, "gone");
  assert.deepEqual(await w.ask("note_drop", { note: A, was: sum("Bread\n") }), { is: "gone" });
  assert.deepEqual([w.names(), w.text(B)], [[`${B}.md`], "Bread\n"]);
  fs.renameSync(`${w.dir}/${B}.md`, `${w.dir}/${DAY}-loaf.md`);
  assert.equal((await w.ask("note", { note: B })).note, `${DAY}-loaf`);
  assert.equal((await w.set(A, "Bread\n", "Mine\n")).is, "gone");
  fs.writeFileSync(`${w.dir}/${DAY}-milk.md`, "Milk\n");
  fs.rmSync(`${w.dir}/${DAY}-loaf.md`);
  assert.equal((await w.ask("note", { note: `${DAY}-loaf` })).state, "gone");
  assert.equal((await w.ask("note", { note: B })).state, "gone");
  // Nothing known of before, as after the program began anew, and two with the text that's meant.
  w.put(`${DAY}-x1`, "Same\n"); w.put(`${DAY}-x2`, "Same\n");
  assert.equal((await w.set(`${DAY}-x3`, "Same\n", "Mine\n")).is, "gone");
});

// --- what's written ---

test("a note's text: once more, an older one after a newer, two phones, deleted meanwhile", async () => {
  const w = world({ notes: { [A]: "One\n" } });
  const a = { is: "in", note: A, sum: sum("One two\n") };
  assert.deepEqual([await w.set(A, "One\n", "One two\n"), await w.set(A, "One\n", "One two\n")], [a, a]);
  assert.equal((await w.set(A, "One two\n", "One two three\n")).is, "in");
  const late = await w.set(A, "One\n", "One two\n");
  assert.deepEqual([late.is, keys(late.note), late.note.text, late.note.sum], ["changed", NOTE, "One two three\n", sum("One two three\n")]);
  const both = await Promise.all([w.m.ask(w.m.line(), "note_set", { note: A, was: sum("One two three\n"), text: "Ann\n" }, ANN), w.m.ask(w.m.line(), "note_set", { note: A, was: sum("One two three\n"), text: "Ben\n" }, BEN)]);
  assert.deepEqual(both.map((r) => r.is).sort(), ["changed", "in"]);
  assert.equal(w.text(A), both[0].is === "in" ? "Ann\n" : "Ben\n");
  assert.equal(both.find((r) => r.is === "changed").note.text, w.text(A));
  const now = w.text(A);
  fs.chmodSync(`${w.dir}/${A}.md`, 0o444);
  assert.deepEqual(await w.set(A, now, "x"), { is: "no", why: "write" });
  fs.chmodSync(`${w.dir}/${A}.md`, 0o644);
  fs.rmSync(`${w.dir}/${A}.md`);
  assert.deepEqual([await w.set(A, now, "x"), w.names()], [{ is: "gone" }, []]);
  assert.deepEqual([w.m.rows[0].what, w.m.rows[0].on, w.m.did.list.filter((x) => x.what === "note_set" && x.phone === ANN.id).length], ["note_set", "One two", 1]);
  assert.ok(!JSON.stringify(w.m.did.list).includes("three\\n"));
});

test("Herdr's window types in the same note: fifty rounds, and no word is lost without a word", async () => {
  const w = world(), told = { phone: 0, mac: 0, late: 0 };
  for (let i = 0; i < 50; i++) {
    const name = `${DAY}-round-${i}`, base = `Round ${i}\n`, win = windowOf(w.h);
    w.put(name, base);
    await win.open(name);
    const mac = `${base}mac ${i}\n`, mine = `${base}phone ${i}\n`, late = Math.random() * 6 - 3;
    const [r, ok] = await Promise.all([wait(Math.max(0, late)).then(() => w.set(name, base, mine)), wait(Math.max(0, -late)).then(() => win.type(mac))]);
    const there = w.text(name);
    if (r.is === "in") {
      // On a busy Mac the window may need longer for its write than the phone's second look waits: then the next call says it.
      if (there !== mine) { told.late++; const next = await w.set(name, mine, `${mine}more`); assert.deepEqual([next.is, next.note?.text], ["changed", mac], `round ${i}`); }
    } else { assert.equal(r.is, "changed"); assert.equal(r.note.text, mac); told.phone++; }
    if (ok) assert.equal(there, mac, `round ${i}: the window thinks that it's saved`); else { assert.equal(win.text, mac); assert.ok(win.st.dirty); told.mac++; }
  }
  assert.equal(told.phone + told.mac + told.late >= 50 && told.phone > 0 && told.mac > 0, true, JSON.stringify(told));
});

test("written over in the moment after: the phone hears it, with what's there", async () => {
  const w = world({ notes: { [A]: "One\n" } }), { notes } = w.m.writing, { did } = notes;
  notes.did = (x) => { did(x); w.put(A, "One, from the Mac\n"); }; // it's told right after the write
  const r = await w.set(A, "One\n", "One, from the phone\n");
  assert.deepEqual([r.is, r.note.text], ["changed", "One, from the Mac\n"]);
  notes.did = (x) => { did(x); fs.renameSync(`${w.dir}/${A}.md`, `${w.dir}/${DAY}-moved.md`); };
  assert.deepEqual(await w.set(A, "One, from the Mac\n", "Moved\n"), { is: "in", note: `${DAY}-moved`, sum: sum("Moved\n") });
});

test("left: the name of its first line, and never over another one", async () => {
  const w = world(), r = await w.ask("note_new", { act: number(), text: "Qu" });
  const go = (note, was, text) => w.set(note, was, text, { left: true });
  assert.deepEqual(r, { is: "in", note: `${DAY}-qu`, sum: sum("Qu") });
  assert.equal((await w.set(r.note, "Qu", "Questions\n")).note, r.note);
  w.put(`${DAY}-Questions`, "Another\n");
  assert.equal((await go(r.note, "Questions\n", "Questions\nmore\n")).note, `${DAY}-questions-2`);
  assert.equal((await go(r.note, "Questions\n", "Questions\nmore\n")).note, `${DAY}-questions-2`); // the answer got lost
  assert.equal(w.text(`${DAY}-Questions`), "Another\n");
  // Taken in the very moment before.
  const { last } = w.m.writing.notes;
  let asked = 0;
  w.m.writing.notes.last = function (...a) { if (++asked === 2) w.put(B, "Theirs\n"); return last.apply(this, a); };
  assert.deepEqual(await go(`${DAY}-questions-2`, "Questions\nmore\n", "Bread\n"), { is: "in", note: `${DAY}-questions-2`, sum: sum("Bread\n") });
  w.m.writing.notes.last = last;
  assert.deepEqual([w.text(B), w.text(`${DAY}-questions-2`)], ["Theirs\n", "Bread\n"]);
  // It can't be renamed at all.
  w.put(`${DAY}-fixed`, "Fixed\n");
  const { renameSync } = fs;
  fs.renameSync = (a, b) => { if (path.basename(b) === `${DAY}-other.md`) throw Object.assign(new Error("no"), { code: "EPERM", syscall: "rename" }); return renameSync(a, b); };
  try { assert.deepEqual(await go(`${DAY}-fixed`, "Fixed\n", "Other\n"), { is: "in", note: `${DAY}-fixed`, sum: sum("Other\n") }); } finally { fs.renameSync = renameSync; }
});

test("into the Trash: only the text that was looked at", async () => {
  const w = world({ notes: { [A]: "One\n", [B]: "Two\n" } }), drop = (note, was) => w.ask("note_drop", { note, was: sum(was) });
  const r = await drop(A, "Zero\n");
  assert.deepEqual([r.is, keys(r.note), r.note.text, trashed(w.h)], ["changed", NOTE, "One\n", []]);
  assert.deepEqual(await drop(A, "One\n"), { is: "in", to: "trash" });
  assert.deepEqual([await drop(A, "One\n"), trashed(w.h).length, w.names()], [{ is: "gone" }, 1, [`${B}.md`]]);
  broken(w.h);
  assert.deepEqual([await drop(B, "Two\n"), w.text(B)], [{ is: "no", why: "write" }, "Two\n"]);
  broken(w.h, false);
  // Typed in while it goes: that waits, and then hears that it's gone.
  const [d, s] = await Promise.all([w.m.ask(w.m.line(), "note_drop", { note: B, was: sum("Two\n") }), w.m.ask(w.m.line(), "note_set", { note: B, was: sum("Two\n"), text: "Two, more\n" })]);
  if (d.is === "in") assert.equal(s.is, "gone"); else assert.deepEqual([d.is, s.is, w.text(B)], ["changed", "in", "Two, more\n"]);
  assert.deepEqual(w.m.rows.filter((x) => x.what === "note_drop").map((x) => x.on).slice(0, 1), ["One"]);
});

test("switched off, or the phone removed, right before anything is written", async (t) => {
  const w = world({ notes: { [A]: "One\n" } }), { gate } = w.m.reads, look = gate.look, act = number();
  const calls = { note_set: { note: A, was: sum("One\n"), text: "Two\n" }, note_drop: { note: A, was: sum("One\n") }, note_new: { act, text: "New\n" }, note_card: { note: A, was: sum("One\n"), act: number() } };
  for (const [call, args] of Object.entries(calls)) {
    w.m.refused.set(ANN.id, "removed");
    assert.equal((await w.ask(call, args)).error, "not_there", call);
    w.m.refused.delete(ANN.id);
  }
  // The switch goes off after the text lies beside the file and before it takes its place.
  const real = fs.fsyncSync;
  let off = false;
  t.mock.method(fs, "fsyncSync", (fd) => { off = true; return real(fd); });
  gate.look = function () { const r = look.call(gate); return off ? { ...r, on: [] } : r; };
  try { for (const call of ["note_set", "note_new", "note_card"]) { off = false; assert.equal((await w.ask(call, { ...calls[call], ...(calls[call].act && { act: number() }) })).error, "not_there", call); assert.ok(off, call); } } finally { gate.look = look; }
  assert.deepEqual([w.names(), w.text(A), w.cards(), trashed(w.h)], [[`${A}.md`], "One\n", [], []]);
  assert.deepEqual([await w.ask("note_new", { act, text: "New\n" }), await w.ask("made_did", { act })], [{ is: "never" }, { is: "never" }]);
});

// --- made anew ---

test("a new note, once, and its sum is of what was asked", async () => {
  const w = world(), act = number(), one = await w.ask("note_new", { act, text: "Bread\r\n" });
  assert.deepEqual(one, { is: "in", note: B, sum: sum("Bread\n") });
  assert.equal(w.text(B), "Bread\n");
  await w.set(B, "Bread\n", "Bread and milk\n", { left: true });
  assert.deepEqual(await w.ask("note_new", { act, text: "Bread\r\n" }), { is: "in", note: `${DAY}-bread-and-milk`, sum: sum("Bread\n") });
  assert.deepEqual([await w.ask("note_new", { act, text: "Other" }), await w.ask("note_new", { act: number(), text: " \n" }), await w.ask("note_new", { act: number(), text: "é".repeat(LONG / 2 + 1) })], ["number", "empty", "long"].map((why) => ({ is: "no", why })));
  assert.equal((await w.ask("note_new", { act: number(), text: "Bread and milk\n" })).note, `${DAY}-bread-and-milk-2`);
  assert.deepEqual([w.names(), await w.ask("made_did", { act })], [[`${DAY}-bread-and-milk-2.md`, `${DAY}-bread-and-milk.md`], { is: "in" }]);
  // Letters, then changed within 5 minutes: one row.
  assert.deepEqual(w.m.did.list.filter((x) => x.what.startsWith("note")).map((x) => [x.what, x.on]), [["note_new", "Bread and milk"], ["note_new", "Bread and milk"]]);
  fs.chmodSync(w.dir, 0o500);
  assert.deepEqual(await w.ask("note_new", { act: number(), text: "No room" }), { is: "no", why: "write" });
  fs.chmodSync(w.dir, 0o700);
});

test("a card made of a note, and the note gone only then", async () => {
  const w = world({ notes: { [A]: "---\nfrom: x\n---\n# Questions\n\nWho pays?\n", [B]: " \n" } }), text = "# Questions\n\nWho pays?\n", act = number(), ask = (o = {}) => w.ask("note_card", { note: A, was: sum(text), act, ...o });
  assert.deepEqual([await ask({ note: `${DAY}-old`, was: sum("Old\n"), act: number() }), (await ask({ was: sum("x"), act: number() })).note.text, await ask({ note: B, was: sum(" \n"), act: number() })], [{ is: "gone" }, text, { is: "no", why: "empty" }]);
  assert.deepEqual([w.cards(), trashed(w.h)], [[], []]);
  const all = { is: "in", card: "ACM-1", id: "ACM-1", went: true };
  assert.deepEqual([await ask(), w.cards(), w.names(), trashed(w.h).length], [all, ["ACM-1.md"], [`${B}.md`], 1]);
  assert.match(fs.readFileSync(`${w.h}/.herdr/workspaces/acme/tasks/ACM-1.md`, "utf8"), /^---\nid: ACM-1\ntitle: Questions\nstatus: backlog\ncreated: 2026-12-27\n---\n\nWho pays\?\n$/);
  assert.deepEqual([w.m.rows.at(-1).what, w.m.rows.at(-1).on], ["note_card", "ACM-1 Questions"]);
  // The Trash fails: both are there, and the same call again does the rest.
  w.put(A, text);
  broken(w.h);
  const again = number(), both = { is: "in", card: "ACM-2", id: "ACM-2", went: false };
  assert.deepEqual([await ask({ act: again }), w.text(A)], [both, text]);
  broken(w.h, false);
  assert.deepEqual([await ask({ act: again }), await ask({ act: again }), w.cards().length, w.names()], [{ ...both, went: true }, { ...both, went: true }, 2, [`${B}.md`]]);
  // Changed right after the card is there, and one that looks the same under another name.
  w.put(A, text);
  const { makes } = w.m, kept = makes.kept.bind(makes);
  makes.kept = (id) => { if (id.phone.id) w.put(A, `${text}more\n`); return kept(id); };
  assert.deepEqual([(await ask({ act: number() })).went, w.text(A)], [false, `${text}more\n`]);
  makes.kept = kept;
  const cut = number();
  w.put(A, text);
  makes.kept = () => false; // `in` couldn't be written down
  assert.deepEqual([(await ask({ act: cut })).went, w.text(A)], [false, text]);
  makes.kept = kept;
  fs.writeFileSync(`${w.h}/.herdr/settings.jsonc`, JSON.stringify({ features: { board: false } }));
  assert.deepEqual(await ask({ act: number() }), { off: "board" });
  w.features({});
  fs.chmodSync(`${w.h}/.herdr/workspaces/acme/tasks`, 0o500);
  assert.deepEqual([await ask({ act: number() }), w.text(A)], [{ is: "no", why: "write" }, text]);
  fs.chmodSync(`${w.h}/.herdr/workspaces/acme/tasks`, 0o700);
});

test("the program ends at each step: one note, one card, and never the note gone without its card", async () => {
  for (const point of ["before", "begun", "linked", "in"]) {
    const w = world(), act = number(), text = "Bread\n";
    assert.ok((await child("end", w.h, point, "note_new", JSON.stringify({ act, text }))).killed, point);
    w.begin();
    let r = await w.ask("note_new", { act, text });
    if (r.is === "never") r = await w.ask("note_new", { act: number(), text });
    assert.deepEqual([r.is, r.sum, w.names()], ["in", sum(text), [`${r.note}.md`]], point);
  }
  for (const point of ["before", "begun", "linked", "in", "going", "gone"]) {
    const w = world({ notes: { [A]: "Questions\n" } }), args = { note: A, was: sum("Questions\n"), act: number() };
    assert.ok(point.startsWith("go") ? await endsAt(w.h, point, args) : (await child("end", w.h, point, "note_card", JSON.stringify(args))).killed, point);
    if (point === "gone") assert.deepEqual([w.names(), w.cards().length], [[], 1]); else assert.equal(w.text(A), "Questions\n", point);
    w.begin();
    let r = await w.ask("note_card", args);
    if (r.is === "never") r = await w.ask("note_card", { ...args, act: number() });
    assert.deepEqual([r, w.names(), w.cards(), trashed(w.h).length], [{ is: "in", card: "ACM-1", id: "ACM-1", went: true }, [], ["ACM-1.md"], 1], point);
  }
});

// --- no word is lost, and nothing is said that isn't so ---

const card = (w, id) => fs.readFileSync(`${w.h}/.herdr/workspaces/acme/tasks/${id}.md`, "utf8"), hidden = (dir) => fs.readdirSync(dir).filter((n) => n.startsWith("."));
const trash = (w, script) => fs.writeFileSync(`${w.h}/bin/trash`, `#!/bin/sh\n${script}\n`, { mode: 0o755 }), moves = (w) => `mv "$1" "${w.h}/trash/"`;

test("a first line that's cut for the title stands whole in the card's text, for the Mac and the phone", async () => {
  const words = Array.from({ length: 40 }, (_, i) => `word${i}`).join(" "), w = world({ notes: { [A]: `${words}\n`, [B]: `# ${words}\n\nand more\n` } });
  assert.deepEqual(cardOf(`\n## ${words}\nrest\n`), { title: `${words.slice(0, 119).trimEnd()}…`, notes: `${words}\nrest` });
  assert.deepEqual([cardOf("Short\n\nrest\n"), cardOf("x".repeat(120)), cardOf("")], [{ title: "Short", notes: "rest" }, { title: "x".repeat(120), notes: "" }, { title: "Note", notes: "" }]);
  assert.ok(cardOf(`${"x".repeat(118)}😀 more`).title.isWellFormed(), "no half a sign");
  for (const [note, text, below] of [[A, `${words}\n`, `\n${words}\n`], [B, `# ${words}\n\nand more\n`, `\n${words}\n\nand more\n`]]) {
    const r = await w.ask("note_card", { note, was: sum(text), act: number() });
    assert.deepEqual([r.is, r.went, bodyOf(card(w, r.card))], ["in", true, below]);
  }
});

test("a title out of a note is cleaned as a typed one, and every reader has it", async () => {
  const w = world();
  for (const [line, title] of [["One\u2028two", "One two"], ["Tab\there \u0085 it", "Tab here it"], ["~", "~"], ["\u0007", "Note"]]) {
    const n = await w.ask("note_new", { act: number(), text: `${line}\nrest\n` }), r = await w.ask("note_card", { note: n.note, was: n.sum, act: number() });
    assert.deepEqual([r.is, cardField(card(w, r.card), "title"), (await w.ask("card", { card: r.card })).title], ["in", title, title], JSON.stringify(line));
  }
  const r = await w.ask("card_new", { act: number(), title: "~" });
  assert.equal(cardField(card(w, r.card), "title"), "~");
});

test("into the Trash from its own place, so that it can be put back there; what the window types meanwhile lies there with it", async () => {
  for (const call of ["note_card", "note_drop"]) {
    const w = world({ notes: { [A]: "Questions\n" } }), win = windowOf(w.h);
    trash(w, `echo "$1" > "${w.h}/going"\nsleep 0.4\n${moves(w)}`);
    await win.open(A);
    const asked = w.ask(call, { note: A, was: sum("Questions\n"), ...(call === "note_card" && { act: number() }) });
    await until(() => fs.existsSync(`${w.h}/going`) && fs.readFileSync(`${w.h}/going`, "utf8"));
    assert.equal(fs.readFileSync(`${w.h}/going`, "utf8").trim(), `${w.dir}/${A}.md`);
    assert.equal(await win.type("Questions\nand more\n"), true);
    const r = await asked;
    assert.deepEqual([r.is, w.names(), hidden(w.dir), trashed(w.h)], ["in", [], [], [`${A}.md`]], call);
    assert.equal(fs.readFileSync(`${w.h}/trash/${A}.md`, "utf8"), "Questions\nand more\n");
    if (call === "note_card") assert.equal(r.went, true);
  }
  // Another file with its name after that is a new one, and not ours.
  const w = world({ notes: { [A]: "One\n" } });
  trash(w, `${moves(w)} && echo New > "$1"`);
  assert.deepEqual([(await w.ask("note_card", { note: A, was: sum("One\n"), act: number() })).went, w.text(A)], [true, "New\n"]);
  // The command failed, and a window wrote it anew meanwhile: it's there.
  broken(w.h);
  trash(w, `echo Newer > "$1.x" && mv "$1.x" "$1"; exit 1`);
  assert.deepEqual([await w.ask("note_drop", { note: A, was: sum("New\n") }), w.text(A)], [{ is: "no", why: "write" }, "Newer\n"]);
});

test("written in the moment before the command starts: nothing goes", async () => {
  for (const call of ["note_drop", "note_card"]) {
    const w = world({ notes: { [A]: "One\n" } }), { notes } = w.m.writing, { last } = notes;
    notes.last = function (...a) { last.apply(this, a); w.put(A, "One two\n"); }; // after the first look, before the last one
    const r = await w.ask(call, { note: A, was: sum("One\n"), ...(call === "note_card" && { act: number() }) });
    assert.deepEqual([w.text(A), trashed(w.h)], ["One two\n", []]);
    if (call === "note_drop") assert.deepEqual([r.is, r.note.text, w.m.rows], ["changed", "One two\n", []]); else assert.deepEqual([r.is, r.went], ["in", false]);
  }
});

test("a Trash command that says yes and does nothing: the note is there, and so is said", async () => {
  const w = world({ notes: { [A]: "One\n" } }), { ino } = fs.statSync(`${w.dir}/${A}.md`);
  trash(w, "exit 0");
  assert.deepEqual(await w.ask("note_drop", { note: A, was: sum("One\n") }), { is: "no", why: "write" });
  assert.equal((await w.ask("note_card", { note: A, was: sum("One\n"), act: number() })).went, false);
  assert.deepEqual([w.text(A), fs.statSync(`${w.dir}/${A}.md`).ino, hidden(w.dir), w.m.rows.map((x) => x.what)], ["One\n", ino, [], ["note_card"]]);
  // It took it and then failed: gone is gone. And it has its own name there.
  trash(w, `${moves(w)}; exit 1`);
  assert.deepEqual([await w.ask("note_drop", { note: A, was: sum("One\n") }), trashed(w.h), hidden(w.dir)], [{ is: "in", to: "trash" }, [`${A}.md`], []]);
});

test("the list of what was made, and what Settings shows, hold no first line that the page doesn't", async () => {
  const w = world(), act = number(), text = "Surprise party\n\nfor Sam\n", a = { act, text }, n = await w.ask("note_new", a), did = () => { w.m.did.write(); return fs.readFileSync(`${w.h}/.herdr/phone/did.json`, "utf8"); }, makes = () => fs.readFileSync(`${w.h}/.herdr/phone/makes.jsonl`, "utf8");
  assert.equal(n.note, `${DAY}-surprise-party`);
  assert.ok(!/surprise|party|sam/i.test(makes()), makes());
  assert.ok(!/surprise-party/i.test(did()));
  // The same call after a restart: the very same answer, and also when it has another name by now.
  w.begin();
  assert.deepEqual(await w.ask("note_new", a), n);
  assert.deepEqual([(await w.ask("note_new", { act: number(), text })).note, w.names().length], [`${n.note}-2`, 2]);
  fs.renameSync(`${w.dir}/${n.note}.md`, `${w.dir}/${DAY}-other.md`);
  w.begin();
  assert.deepEqual(await w.ask("note_new", a), { ...n, note: n.note }); // two of that minute have its text: its old name
  fs.rmSync(`${w.dir}/${n.note}-2.md`);
  w.begin();
  assert.deepEqual(await w.ask("note_new", a), { ...n, note: `${DAY}-other` });
  // Ended right after it was made: the line for Settings has its first line.
  const v = world(), b = { act: number(), text };
  assert.ok((await child("end", v.h, "linked", "note_new", JSON.stringify(b))).killed);
  v.begin();
  assert.deepEqual(v.m.rows.map((x) => [x.what, x.on]), [["note_new", "Surprise party"]]);
  assert.deepEqual([(await v.ask("note_new", b)).is, hidden(v.dir)], ["in", []]);
});

test("Settings, Phone: what's made, deleted and made a card is a line each time, and one note under two names is one", async () => {
  const w = world(), said = () => w.m.did.list.map((x) => [x.what, x.on]).reverse(), n = await w.ask("note_new", { act: number(), text: "Bre" });
  const s = await w.set(n.note, "Bre", "Bread\n", { left: true });
  assert.notEqual(s.note, n.note);
  await w.set(s.note, "Bread\n", "Bread and milk\n");
  assert.deepEqual(said(), [["note_new", "Bread and milk"]]);
  // Renamed by the window meanwhile.
  fs.renameSync(`${w.dir}/${s.note}.md`, `${w.dir}/${DAY}-bread-and-milk.md`);
  await w.set(s.note, "Bread and milk\n", "Bread and jam\n");
  assert.deepEqual(said(), [["note_new", "Bread and jam"]]);
  await w.ask("note_drop", { note: s.note, was: sum("Bread and jam\n") });
  assert.equal((await w.ask("note_new", { act: number(), text: "Bre" })).note, n.note);
  await w.set(n.note, "Bre", "Bream\n");
  assert.deepEqual(said().slice(1), [["note_drop", "Bread and jam"], ["note_new", "Bream"]]);
  // A card's number used anew within the five minutes.
  const w2 = world(), add = (title) => w2.ask("card_new", { act: number(), title }), drop = async (title) => { const c = await w2.ask("card", { card: "ACM-1" }); assert.equal(c.title, title); assert.equal((await w2.ask("card_drop", { card: "ACM-1", was: c.sum, told: true })).is, "in"); };
  await add("One"); await drop("One"); await add("Two"); await drop("Two");
  assert.deepEqual(w2.m.did.list.map((x) => [x.what, x.on]).reverse(), [["card_new", "ACM-1 One"], ["card_drop", "ACM-1 One"], ["card_new", "ACM-1 Two"], ["card_drop", "ACM-1 Two"]]);
  // What's changed on the one isn't put with what was changed on the other.
  const w3 = world(), tell = (what, on) => w3.m.did.board({ phone: ANN, ws: "acme", what, card: "ACM-1", on });
  for (const [what, on] of [["card_set", "One"], ["card_move", "One"], ["card_set", "One b"], ["card_drop", "One b"], ["card_new", "Two"], ["card_set", "Two b"], ["card_set", "Two c"]]) tell(what, on);
  assert.deepEqual(w3.m.did.list.map((x) => [x.what, x.on]).reverse(), [["card_set", "One b"], ["card_move", "One"], ["card_drop", "One b"], ["card_new", "Two"], ["card_set", "Two c"]]);
});
