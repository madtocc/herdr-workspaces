// A step from a phone while something else happens to the same card, or to the switches: another program writes it in the same
// moment, and the call isn't made twice. The other program is one of its own here (this file with "writer" behind it): in one
// process nobody can write between comparing and putting the file in place.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HEAD = "---\nid: ACM-12\ntitle: Bills\nstatus: review\n---\n";
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

if (process.argv[2] === "writer") await writer(...process.argv.slice(3));
else tests();

// late: it compared before the phone wrote, and puts its own in place right after. notes: a line every 15 ms, only over what it read.
async function writer(how, file) {
  const old = fs.readFileSync(file, "utf8"), tmp = `${file}.w.tmp`, stamp = () => { const s = fs.statSync(file, { bigint: true }); return `${s.ino} ${s.mtimeNs}`; };
  if (how === "late") {
    const was = stamp();
    fs.writeFileSync(tmp, `${old}- its own\n`);
    console.log("ready");
    while (stamp() === was);
    for (const at = performance.now(); performance.now() - at < 5;); // a busy disk
    fs.renameSync(tmp, file);
    return;
  }
  let over = false, n = 0;
  process.stdin.on("data", () => { over = true; });
  console.log("ready");
  for (; !over; await nap(15)) {
    const was = fs.readFileSync(file, "utf8");
    fs.writeFileSync(tmp, `${was}- note ${n}\n`);
    if (fs.readFileSync(file, "utf8") === was) { fs.renameSync(tmp, file); n++; }
  }
  fs.rmSync(tmp, { force: true });
  console.log(n);
  process.stdin.destroy();
}

async function tests() {
  const { StandIn, home, mac } = await import("./phone-start-world.mjs"), { CardPut } = await import("../mods/ws-switcher/phone/cardput.js");
  const { Steps, triesOf } = await import("../mods/ws-switcher/phone/steps.js"), { trySum } = await import("../mods/ws-switcher/phone/boardrows.js"), { toTryOf } = await import("../mods/ws-switcher/inboxfacts.js");
  const TEXT = `${HEAD}Text.\n\n## To try\n\n${Array.from({ length: 60 }, (_, i) => `- [ ] Step ${i}\n`).join("")}\n## Notes\n\n`;
  let h, e, m, line, file, did;
  const text = () => fs.readFileSync(file, "utf8"), step = (args, was = trySum(triesOf("ACM-12", text()))) => m.ask(line, "card_step", { ws: "acme", card: "ACM-12", do: "tick", ...args, was });
  // The other program: next() is its next line, over() ends it.
  const other = async (how) => {
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url), "writer", how, file], { stdio: ["pipe", "pipe", "inherit"] }), ended = new Promise((r) => p.on("exit", r));
    let out = "";
    p.stdout.on("data", (b) => { out += b; });
    while (!out.includes("ready")) await nap(5);
    return async () => { if (how === "notes") p.stdin.write("x"); await ended; return out.split("\n")[1]; };
  };

  before(async () => {
    h = home();
    console.log("HOME of this test:", h);
    file = `${h}/.herdr/workspaces/acme/tasks/ACM-12.md`;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    e = await new StandIn(`${h}/e.sock`).open();
    m = mac(h);
    line = m.line();
    new Steps({ reads: m.reads, put: new CardPut({ reads: m.reads, refuses: () => null }), pictures: { get: () => null, sent() {} }, did: (x) => did.push(x) });
  });
  after(async () => { await m.stop(); await e.close().catch(() => {}); fs.rmSync(h, { recursive: true, force: true }); });
  test.beforeEach(() => { fs.writeFileSync(file, TEXT); did = []; });

  test("another program puts its own over it right after: the phone hears `changed` with the list as it is, never `in`", async () => {
    for (const how of ["tick", "failed"]) {
      fs.writeFileSync(file, TEXT);
      did = [];
      const over = await other("late"), r = await step({ n: 3, do: how, said: "" });
      await over();
      assert.equal(text(), `${TEXT}- its own\n`);
      assert.deepEqual([r.is, r.try?.steps[3].is, r.try?.sum, did], ["changed", "open", trySum(triesOf("ACM-12", text())), []], how);
    }
  });

  test("while another program keeps writing the card, every step that's `in` is on it at the end", async () => {
    const over = await other("notes"), said = [];
    let was = trySum(triesOf("ACM-12", TEXT));
    for (let n = 0; n < 60; n++) { const r = await step({ n }, was); said.push(r.is); was = r.try?.sum ?? trySum(triesOf("ACM-12", text())); }
    const n = Number(await over()), { items } = toTryOf(text());
    assert.ok(n > 10, `it wrote ${n}`);
    assert.deepEqual(items.map((x) => x.checked), said.map((x) => x === "in"));
    assert.ok(said.filter((x) => x === "in").length > 30, said.join(" "));
  });

  test("a step on another place meanwhile, and another one ticked: ours is on the card, so it's in, with the list as it is", async (t) => {
    const real = fs.renameSync;
    let done = false;
    t.mock.method(fs, "renameSync", (a, b) => { real(a, b); if (!done) { done = true; setTimeout(() => fs.writeFileSync(file, text().replace("- [ ] Step 0\n", "- [ ] New\n- [x] Step 0\n")), 5); } });
    let r;
    try { r = await step({ n: 3 }); } finally { t.mock.restoreAll(); }
    assert.deepEqual([r.is, r.try.steps[0].text, r.try.steps[4].is, r.try.sum], ["in", "New", "done", trySum(triesOf("ACM-12", text()))]);
  });

  test("the card goes away, or becomes a link out of the workspace, right after: nothing of what's there now is told", async (t) => {
    const real = fs.renameSync, out = `${h}/elsewhere.md`;
    fs.writeFileSync(out, TEXT.replace("Step 0", "Secret"));
    for (const [then, said] of [[() => fs.rmSync(file), { is: "gone" }], [() => { fs.rmSync(file); fs.symlinkSync(out, file); }, { error: "not_there" }]]) {
      fs.rmSync(file, { force: true });
      fs.writeFileSync(file, TEXT);
      let done = false;
      t.mock.method(fs, "renameSync", (a, b) => { real(a, b); if (!done) { done = true; setTimeout(then, 5); } });
      let r;
      try { r = await step({ n: 3 }); } finally { t.mock.restoreAll(); }
      assert.deepEqual([r, did.length], [said, 1]);
      did = [];
    }
    fs.rmSync(file, { force: true });
  });

  test("another workspace is switched off meanwhile: a call that writes runs once, one that reads again", async () => {
    const { gate } = m.reads, real = fs.renameSync, off = (...ids) => fs.writeFileSync(`${h}/off.json`, JSON.stringify(ids));
    const ran = { writes: 0, reads: 0 };
    gate.add("t_writes", "one", async () => { ran.writes++; off("shop"); return true; }, null, false, null, true).add("t_reads", "one", async () => { ran.reads++; off("shop"); return true; });
    try {
      assert.equal(await m.ask(line, "t_writes"), true);
      off();
      assert.equal(await m.ask(line, "t_reads"), true);
      assert.deepEqual(ran, { writes: 1, reads: 2 });
      off();
      // The step itself: Shop goes off right as the card is written.
      let n = 0;
      fs.renameSync = (a, b) => { real(a, b); if (b === file) { n++; off("shop"); } };
      const r = await step({ n: 3, do: "failed", said: "grey" });
      assert.deepEqual([n, r.is, r.try.steps[3].said], [1, "in", "grey"]);
      off();
      // Its own workspace goes off: not there, as ever.
      fs.renameSync = (a, b) => { real(a, b); if (b === file) off("acme"); };
      assert.equal((await step({ n: 4 })).error, "not_there");
    } finally { fs.renameSync = real; off(); }
  });
}
