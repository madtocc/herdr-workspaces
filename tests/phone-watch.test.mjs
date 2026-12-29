// The watch on ~/.herdr/workspaces (phone/reads.js): on macOS its close() waits for the system's file events, for seconds or for good, and all of the Mac's
// part with it. So nothing closes it there: not as the last phone leaves, nor at the end. While it's open with nobody there, nothing is trusted that was kept.
// Every other system closes it with the last phone: on Linux an open one keeps the program going.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { heard, home, until, wait } from "./phone-start-world.mjs";
import { maker } from "./phone-makes-child.mjs";

const put = (f, t) => { fs.mkdirSync(f.slice(0, f.lastIndexOf("/")), { recursive: true }); fs.writeFileSync(f, t); };
const MAC = process.platform === "darwin";
const card = (title) => `---\nid: ACM-1\ntitle: ${title}\nstatus: todo\n---\nBills.\n`;
if (process.argv[2] === "end") {
  // As main.js ends: what's to be done, then process.exit(). A close() that never comes back would hold this program for good.
  const own = fs.watch;
  fs.watch = (...a) => { const w = own(...a); w.close = () => { for (;;); }; return w; };
  const m = maker(process.argv[3]);
  await wait(300);
  if (!m.reads.watcher) process.exit(4);
  m.reads.stop();
  if (process.argv[4] === "exit") process.exit(3);
  process.reallyExit(5);
} else {

const ends = [], closes = [], opened = [], mute = new Set(), own = fs.watch; // mute: macOS's own word doesn't come through
fs.watch = (at, how, hears) => { const w = own(at, how, (...a) => { if (!mute.has(at)) hears(...a); }); if (how?.recursive && at.endsWith("/.herdr/workspaces")) { // Node's own on Linux asks fs.watch for each folder in it
  opened.push(at); const { close } = w; w.close = () => { closes.push(at); if (!MAC) close.call(w); }; } return w; };
after(async () => { for (const f of ends.reverse()) await f(); });
function world() {
  const h = home(), ws = `${h}/.herdr/workspaces/acme`, note = `${ws}/notes/2026-12-27-0912-list.md`, file = `${ws}/tasks/ACM-1.md`;
  console.log("HOME of this test:", h);
  put(note, "Bread\n"); put(file, card("Bills"));
  const m = maker(h), w = { h, m, reads: m.reads, note, file, line: null, of: (at) => [opened, closes].map((l) => l.filter((x) => x.startsWith(at)).length) };
  ends.push(async () => { await m.stop(); fs.rmSync(h, { recursive: true, force: true }); });
  w.says = async (l = w.line) => { const list = await m.ask(l, "notes"), c = await m.ask(l, "card", { card: "ACM-1" }); return [list.notes.map((x) => x.title), (await m.ask(l, "note", { note: "2026-12-27-0912-list" })).text, c.title]; };
  // Every phone leaves, and the line that maker() holds.
  w.leaves = async () => { m.its.end(); w.line?.end(); await until(() => !w.reads.on); };
  return w;
}

for (const alerts of [false, true]) test(`the last phone leaves${alerts ? ", with alerts on" : ""}: the watch stays, one of it, and the phone that comes back sees what was saved meanwhile`, async () => {
  const w = world(), { reads, h } = w;
  w.line = w.m.line();
  if (alerts) reads.guard(() => {});
  await heard(reads);
  assert.deepEqual(await w.says(), [["Bread"], "Bread\n", "Bills"]);
  for (const [i, word] of ["Milk", "Eggs"].entries()) {
    await w.leaves();
    const stays = MAC || alerts;
    assert.deepEqual([w.of(h), Boolean(reads.watcher)], [stays ? [1, 0] : [i + 1, i + 1], alerts], "not closed on macOS, and trusted only while somebody hears of it");
    put(w.note, `${word}\n`); put(w.file, card(word));
    w.line = w.m.line();
    assert.deepEqual(await w.says(), [[word], `${word}\n`, word], `at once, ${i}`);
    assert.deepEqual(w.of(h), stays ? [1, 0] : [i + 2, i + 1], "no second one beside it");
  }
});

// A question that's still being answered as the last phone leaves puts back what was forgotten.
for (const alerts of [false, true]) test(`what was read as the last phone left${alerts ? ", with alerts on" : ""} isn't what the next one sees`, async () => {
  const w = world(), { reads } = w, now = () => reads.gate.look(), def = () => now().on.find((d) => d.id === "acme"), read = () => [reads.notes, reads.cards].map((k) => k.of(def(), now()).length);
  w.line = w.m.line();
  if (alerts) reads.guard(() => {});
  await heard(reads);
  await w.says();
  await w.leaves();
  mute.add(reads.homes.root);
  assert.deepEqual(read(), [1, 1]);
  put(w.note.replace("list", "more"), "Milk\n"); put(w.file.replace("ACM-1", "ACM-2"), card("Milk"));
  for (const f of ["acme/notes/2026-12-27-0912-more.md", "acme/tasks/ACM-2.md"]) reads.touch(f); // as macOS tells it, once
  w.line = w.m.line();
  assert.deepEqual([(await w.m.ask(w.line, "notes")).notes.map((x) => x.title).sort(), (await w.m.ask(w.line, "board")).count], [["Bread", "Milk"], 2]);
});

test("a watch that reports a mistake is let go, and the next phone gets another one", async () => {
  const w = world(), { reads, h } = w;
  w.line = w.m.line();
  const first = reads.watcher;
  first.emit("error", new Error("too many open files"));
  assert.equal(reads.watcher, null);
  await w.leaves();
  w.line = w.m.line();
  assert.deepEqual([w.of(h), reads.watcher !== first && Boolean(reads.watcher)], [[2, 0], true]);
  await heard(reads);
  if (!MAC) first.close(); // a real mistake ends it
});

test("~/.herdr leads to another folder once a phone comes back: that one is watched, and the old one isn't heard any more", async () => {
  const w = world(), { reads, h } = w, dots = `${h}/.herdr`, old = `${h}/old`;
  await w.leaves();
  fs.renameSync(dots, old); fs.symlinkSync(old, dots);
  w.line = w.m.line();
  await heard(reads);
  const [opened] = w.of(h);
  await w.leaves();
  fs.cpSync(old, `${h}/new`, { recursive: true, filter: (f) => !fs.lstatSync(f).isSocket() }); fs.unlinkSync(dots); fs.symlinkSync(`${h}/new`, dots);
  w.line = w.m.line();
  assert.equal(w.of(h)[0], opened + 1);
  await heard(reads);
  const { touch } = reads, told = [];
  reads.touch = function (f) { told.push(f); return touch.call(this, f); };
  fs.writeFileSync(`${old}/workspaces/of-old`, "");
  await until(() => { fs.writeFileSync(`${h}/new/workspaces/of-new`, String(Math.random())); return told.includes("of-new"); }, 20000);
  await wait(300);
  assert.equal(told.includes("of-old"), false);
});

test("the end of the program: nothing waits for the watch", { skip: !MAC }, async () => {
  const h = home();
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }));
  const e = await new Promise((r) => execFile(process.execPath, [fileURLToPath(import.meta.url), "end", h, "exit"], { timeout: 20000, killSignal: "SIGKILL" }, (e, out, err) => r({ code: e?.code ?? 0, signal: e?.signal ?? null, err: String(err).slice(0, 300) })));
  assert.deepEqual([e.code, e.signal], [3, null], e.err);
});
}
