// One card, written by a phone and by herdr-ws-spec in the same moment, as fast as both can: whoever writes takes the card's lock
// (phone/cardput.js locked(), bin/herdr-ws-spec withCard()), so nothing of either is lost. The other program is this file
// with "writer" behind it, and it writes with the command's very own functions, taken out of its text.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { withSliceRows, sliceRows } from "../mods/ws-switcher/slicetable.js";

const BIN = fileURLToPath(new URL("../mods/ws-switcher/bin/herdr-ws-spec", import.meta.url));
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

// withCard() and writeCard() as the command has them. unlocked: the same without the lock.
function command(unlocked = false) {
  const src = fs.readFileSync(BIN, "utf8"), some = (re) => { const m = re.exec(src); if (!m) throw new Error(`the command has no ${re}`); return m[0]; };
  const fns = ["leftBehind", "lockAt", "takeBack", "withCard", "writeCard", "writeOnce", "writeFile"].map((n) => some(new RegExp(`^function ${n}\\([\\s\\S]*?\\n}`, "m")));
  const parts = [some(/^const read = .*$/m), some(/^const HELD = .*$/m), some(/^const holds = .*$/m), some(/^const sleep = .*$/m), "const WROTE = new Set(), PHONE = null, F = {}, cardFrom = (text) => ({ text });", ...fns];
  const f = new Function("fs", "path", "process", "withSliceRows", `${parts.join("\n")}\nreturn { withCard, writeCard };`)(fs, path, process, withSliceRows);
  if (unlocked) return new Function("fs", "path", "process", "withSliceRows", `${parts.join("\n").replace(/while \(at && [^\n]*\n/, "\n")}\nreturn { withCard, writeCard };`)(fs, path, process, withSliceRows);
  return f;
}

if (process.argv[2] === "writer") await writer(...process.argv.slice(3));
else tests();

// A cell of its own with a new number, again and again, until something comes in.
async function writer(how, file, slice) {
  const { withCard, writeCard } = command(how === "unlocked");
  if (how === "dies") { withCard(file, () => { console.log("ready"); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60000); }); return; }
  let over = false, n = 0, refused = 0, lost = 0;
  process.stdin.on("data", () => { over = true; });
  console.log("ready");
  while (!over) {
    // What it wrote last is still there, else somebody wrote an older text over it.
    const r = writeCard(file, (c) => { if (n && sliceRows(c.text).find((x) => x.slice === slice).branch !== `b${n}`) lost++; return { ok: true, card: "ACM-9", set: { [slice]: { branch: `b${n + 1}` } } }; });
    if (r.ok) n++; else refused++;
    await nap(0);
  }
  console.log(JSON.stringify({ n, refused, lost }));
  process.stdin.destroy();
}

async function tests() {
  const { StandIn, home, mac, ANN } = await import("./phone-start-world.mjs"), { CardPut } = await import("../mods/ws-switcher/phone/cardput.js");
  const { put } = await import("../mods/ws-switcher/phone/put.js");
  const TEXT = "---\nid: ACM-9\ntitle: Gifts\nstatus: doing\nspec: acme/gifts\n---\nText.\n\n## Slices\n\n| Slice | Title | Status | Branch |\n|---|---|---|---|\n| S1 | One | todo |  |\n| S2 | Two | todo |  |\n| S3 | Three | todo |  |\n\n## Notes\n\n- x\n";
  let h, e, m, file, card;
  const text = () => fs.readFileSync(file, "utf8"), locks = () => fs.readdirSync(path.dirname(file)).filter((n) => n !== "ACM-9.md");
  const other = async (how, slice) => {
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url), "writer", how, file, slice], { stdio: ["pipe", "pipe", "inherit"] }), ended = new Promise((r) => p.on("exit", r));
    let out = "";
    p.stdout.on("data", (b) => { out += b; });
    while (!out.includes("ready")) await nap(5);
    return { p, ended, over: async () => { p.stdin.write("x"); await ended; return JSON.parse(out.split("\n")[1]); } };
  };
  // A phone's own cell, without the look afterwards that edit() has.
  const phone = async (rounds, lock = true) => {
    const c = { n: 0, lost: 0, longest: 0, no: 0 };
    for (let i = 1; i <= rounds; i++) {
      const at = performance.now(), one = () => put(file, (t) => { if (c.n && sliceRows(t).find((x) => x.slice === "S1").branch !== `p${c.n}`) c.lost++; return withSliceRows(t, { set: { S1: { branch: `p${i}` } } }).text; });
      const r = await (lock ? card.locked(file, one) : one());
      if (r.is === "in") c.n = i; else c.no++;
      c.longest = Math.max(c.longest, performance.now() - at);
      await nap(0);
    }
    return c;
  };

  before(async () => {
    h = home();
    console.log("HOME of this test:", h);
    file = `${h}/.herdr/workspaces/acme/tasks/ACM-9.md`;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    e = await new StandIn(`${h}/e.sock`).open();
    m = mac(h);
    card = new CardPut({ reads: m.reads, refuses: () => null });
  });
  after(async () => { await m.stop(); await e.close().catch(() => {}); fs.rmSync(h, { recursive: true, force: true }); });
  test.beforeEach(() => fs.writeFileSync(file, TEXT));

  test("a phone and two commands on one card, as fast as they can: no cell of any of them is lost", { timeout: 60000 }, async (t) => {
    const others = [await other("locked", "S2"), await other("locked", "S3")], c = await phone(200), said = [await others[0].over(), await others[1].over()];
    t.diagnostic(`load ${os.loadavg()[0].toFixed(1)}: phone ${JSON.stringify(c)}, commands ${JSON.stringify(said)}`);
    assert.deepEqual([c.lost, c.no, ...said.map((x) => x.lost)], [0, 0, 0, 0]);
    assert.ok(said.every((x) => x.n > 20), JSON.stringify(said));
    assert.deepEqual(sliceRows(text()).map((r) => r.branch), [`p${c.n}`, `b${said[0].n}`, `b${said[1].n}`]);
    assert.deepEqual(locks(), [], "no lock is left");
    assert.equal(text().replace(/ [bp]\d+ \|/g, "  |"), TEXT.replace(/ {2}\|/g, "  |"), "and nothing else changed");
  });

  test("without the lock cells are lost: so the test above says something", { timeout: 60000 }, async (t) => {
    let lost = 0;
    for (let i = 0; i < 5 && !lost; i++) {
      const o = await other("unlocked", "S2"), c = await phone(60, false), said = await o.over();
      lost += c.lost + said.lost;
    }
    t.diagnostic(`lost: ${lost}`);
    assert.ok(lost > 0);
  });

  test("whoever ended with the lock holds nobody up, and one that lives for a second at most: then it's written as before", async () => {
    const o = await other("dies", "S2"), edit = (word) => card.edit("acme", "ACM-9", (t) => t.replace("Text.", word), ANN);
    assert.deepEqual(locks(), [".ACM-9.md.lock"]);
    let at = performance.now();
    assert.equal((await edit("One.")).is, "in");
    const lived = performance.now() - at;
    assert.ok(lived > 500 && lived < 2500, `waited ${lived}`);
    assert.deepEqual(locks(), [".ACM-9.md.lock"], "it isn't taken away from one that lives");
    o.p.kill("SIGKILL");
    await o.ended;
    at = performance.now();
    assert.equal((await card.edit("acme", "ACM-9", (t) => t.replace("One.", "Two."), ANN)).is, "in");
    assert.ok(performance.now() - at < 500, `waited ${performance.now() - at}`);
    assert.deepEqual([text(), locks()], [TEXT.replace("Text.", "Two."), []]);
    // The command does the same.
    const p = await other("dies", "S2");
    const { writeCard } = command(), one = (n) => writeCard(file, () => ({ ok: true, card: "ACM-9", set: { S1: { status: n } } }));
    at = performance.now();
    assert.ok(one("doing").ok);
    assert.ok(performance.now() - at > 900 && performance.now() - at < 2500, `waited ${performance.now() - at}`);
    p.p.kill("SIGKILL");
    await p.ended;
    at = performance.now();
    assert.ok(one("done").ok);
    assert.ok(performance.now() - at < 500);
    assert.deepEqual([sliceRows(text())[0].status, locks()], ["done", []]);
  });

  test("a card that's a link: both take the lock beside the file it leads to", async () => {
    const real = `${h}/.herdr/workspaces/acme/kept/real.md`;
    fs.mkdirSync(path.dirname(real), { recursive: true });
    fs.renameSync(file, real);
    fs.symlinkSync(real, file);
    try {
      const { withCard } = command();
      let seen = null;
      await card.locked(file, async () => { seen = fs.readdirSync(path.dirname(real)); });
      assert.deepEqual(seen, [".real.md.lock", "real.md"]);
      withCard(file, () => { seen = fs.readdirSync(path.dirname(real)); });
      assert.deepEqual([seen, fs.readdirSync(path.dirname(real))], [[".real.md.lock", "real.md"], ["real.md"]]);
    } finally { fs.rmSync(file); }
  });
}
