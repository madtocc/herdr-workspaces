// phone-autos-yes.test.mjs: the part for phones and the automations' own runner in one process, over one made-up home, for one of the
// cases below. The runner takes what's asked from the real folder and keeps what's allowed in its real file; scripts run for real.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { setShared, shared } from "herdr";
import { Runner } from "../mods/ws-switcher/automations.js";
import { loadDefs } from "../mods/ws-switcher/defs.js";
import { messageOf } from "../mods/ws-switcher/actsigned.js";
import { SWAP } from "../mods/ws-switcher/phone/put.js";
import { PHONE, auto, home, part, put, runner, text } from "./phone-autos-world.mjs";
import { fits, like } from "./phone-autos-fits.mjs";

const MAC = JSON.parse(fs.readFileSync(new URL("./phone-act-vectors.json", import.meta.url), "utf8")).mac;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), sha = (v) => crypto.createHash("sha256").update(v).digest("hex"), hex = () => crypto.randomBytes(8).toString("hex");
const until = async (fn, ms = 4000) => { for (const from = Date.now(); ; await sleep(10)) { const v = await fn(); if (v) return v; if (Date.now() - from > ms) throw new Error(`waited in vain: ${fn}`); } };
const h = home({ at: process.env.HOME }), file = (name) => `${h}/.herdr/workspaces/acme/automations/${name}.md`, inbox = `${h}/.herdr/workspaces/.inbox`;
const ssh = (b) => Buffer.concat([Buffer.from([0, 0, 0, b.length]), b]);
const keys = () => { const k = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" }), j = k.publicKey.export({ format: "jwk" }); return { key: k.privateKey, line: `ecdsa-sha2-nistp256 ${Buffer.concat([ssh(Buffer.from("ecdsa-sha2-nistp256")), ssh(Buffer.from("nistp256")), ssh(Buffer.concat([Buffer.from([4]), Buffer.from(j.x, "base64url"), Buffer.from(j.y, "base64url")]))]).toString("base64")}` }; };
const mine = keys(), CLASHES = Number(process.env.CLASHES) || 120;
put(`${h}/.herdr/phone/hostkey`, `ssh-ed25519 ${MAC}\n`);

// --- the runner ---
let r = null, stop = () => {};
const cx = { notify() {}, spawn(f) { Promise.resolve(f(cx)).catch((e) => { console.error(e); process.exit(1); }); } };
async function runs() {
  setShared("workspaces.defs", await loadDefs());
  r = new Runner({ by: () => ({ pid: 4242 }), featureOn: () => true, presetsFor: () => [], automationSetting: () => 2 });
  r.watchFiles = () => {}; // so whatever it hears of a change, it hears from a phone
  await r.load(cx);
  let last = "";
  const show = () => { const s = { runs: shared("workspaces.automation.runs") ?? [], automations: shared("workspaces.automations") ?? {} }, t = JSON.stringify(s); if (t !== last) { last = t; runner(h, s); } };
  show();
  const a = setInterval(() => r.phone.look(), 20), b = setInterval(show, 20);
  stop = () => { clearInterval(a); clearInterval(b); };
}
const w = part(h, { signKey: mine.line, off: ["blog"], wait: 400 });
const signed = (page, more = {}, key = mine.key) => {
  const b = messageOf({ do: "allow", ws: "acme", item: `${page.auto.every ? "every" : "own"} ${page.auto.name}`, seen: page.seen ?? "0".repeat(64), check: page.check?.waits ? page.check.sum : "-", script: page.script?.waits ? page.script.sum : "-", mac: MAC, phone: PHONE.id, at: Date.now(), n: hex(), ...more });
  return { ws: "acme", text: b.toString("base64"), sig: crypto.sign("sha256", b, key).toString("base64") };
};
const page = (name, more = {}) => w.ask("auto_page", { ws: "acme", name, ...more }), allow = (a) => w.ask("auto_allow", a);
const memory = () => JSON.parse(text(`${h}/.herdr/runner/automations.json`) ?? "{}"), allowed = (name) => [memory().allowed?.[`acme/${name}`], memory().allowedScripts?.[`acme/${name}`]];
const lines = (f) => { try { return fs.readFileSync(`${h}/work/acme/${f}`, "utf8").trim().split("\n").length; } catch { return 0; } };

const CASES = {
  async switch() {
    auto(h, "acme", "backup", { run: "shell", when: "daily 02:00" }, "echo x");
    auto(h, "*", "brief", { when: "daily 07:30", off: "kitchen" });
    fs.writeFileSync(file("plain"), "no front matter\n");
    await runs();
    const was = text(file("backup")), press = { ws: "acme", name: "backup", on: false, act: hex() }, from = Date.now(), off = await w.ask("auto_set", press);
    fits(off, like("auto_set"));
    assert.deepEqual([off.is, off.auto.on, off.auto.next, r.list.acme.find((a) => a.name === "backup").enabled], ["in", false, null, false]);
    assert.ok(Date.now() - from < 2000);
    assert.equal(text(file("backup")), was.replace("\n---\necho", "\nenabled: false\n---\necho"));
    assert.deepEqual((await w.ask("auto_set", { ...press, act: hex() })), { ...off, same: true });
    const on = await w.ask("auto_set", { ...press, on: true, act: hex() });
    assert.deepEqual([on.auto.on, on.auto.next > Date.now(), text(file("backup"))], [true, true, was]);
    assert.deepEqual([await w.ask("auto_set", press).then((x) => x.is), text(file("backup"))], ["in", was], "the same press again switches nothing");
    assert.equal((await w.ask("auto_set", { ...press, on: true })).why, "number");
    const every = await w.ask("auto_set", { ws: "acme", name: "brief", on: false, act: hex() });
    assert.deepEqual([every.auto.on, every.auto.every, /off: (.*)/.exec(text(`${h}/.herdr/automations/brief.md`))[1]], [false, true, "kitchen, acme"]);
    assert.doesNotMatch(JSON.stringify(every), /kitchen/);
    assert.deepEqual([(await w.ask("auto_set", { ws: "acme", name: "plain", on: false, act: hex() })).why, (await w.ask("auto_set", { ws: "acme", name: "none", on: false, act: hex() })).why, await w.ask("auto_set", { ws: "blog", name: "x", on: false, act: hex() })], ["broken", "gone", { error: "not_there" }]);
    fs.chmodSync(file("backup"), 0o400);
    assert.equal((await w.ask("auto_set", { ws: "acme", name: "backup", on: false, act: hex() })).why, "write");
    fs.chmodSync(file("backup"), 0o644);
    await until(() => !fs.readdirSync(inbox).length);
    assert.deepEqual([...new Set(w.looked.filter((x) => x.what && !x.unsure).map((x) => `${x.on} ${x.how}`))], ["backup off", "backup on", "brief off"]);
    // A link that leads into the folder of a workspace that's off isn't there.
    put(`${h}/work/blog/plan.md`, "---\nwhen: daily 01:00\n---\nsecret\n");
    fs.symlinkSync(`${h}/work/blog/plan.md`, file("linked"));
    auto(h, "blog", "own", { when: "daily 01:00" }, "secret");
    fs.symlinkSync(`${h}/.herdr/workspaces/blog/automations/own.md`, file("linked2"));
    await r.load(cx);
    await sleep(60);
    assert.deepEqual([(await w.ask("autos", { ws: "acme" })).list.map((x) => x.name), await page("linked2")], [["backup", "brief", "plain"], { state: "gone" }]);
    assert.deepEqual([(await w.ask("auto_set", { ws: "acme", name: "linked", on: false, act: hex() })).why, await page("linked")], ["gone", { state: "gone" }]);
    // Nobody is there: the file has it, and nothing is asked of anybody.
    stop();
    runner(h, { on: false });
    const alone = await w.ask("auto_set", { ws: "acme", name: "backup", on: false, act: hex() });
    assert.deepEqual([alone.is, alone.auto.on, fs.readdirSync(inbox)], ["in", false, []]);
  },
  // One change on the Mac against one switch, at a random moment of it. The Mac's part is a program of its own, which writes as Herdr does
  // (compared, then renamed; again when it moved), within 15 ms of the switch. None of its changes is lost.
  async both() {
    auto(h, "acme", "backup", { when: "daily 02:00", description: "0" }, "Look at it");
    runner(h, { on: false });
    const MAC_WRITES = `const fs = require("fs"), f = process.argv[1], read = () => fs.readFileSync(f, "utf8");
      const go = (n) => { for (;;) { const was = read(); fs.writeFileSync(f + ".mac", was.replace(/description: .*/, 'description: "' + n + '"')); if (read() === was) { fs.renameSync(f + ".mac", f); break; } } console.log(n); };
      require("readline").createInterface({ input: process.stdin }).on("line", (l) => { const [n, ms] = l.split(" ").map(Number); setTimeout(() => go(n), ms); }); console.log("0");`;
    const mac = spawn(process.execPath, ["-e", MAC_WRITES, file("backup")]);
    let out = "", lost = 0, over = 0, no = 0;
    mac.stdout.on("data", (d) => { out = String(d).trim().split("\n").at(-1); });
    await until(() => out === "0");
    for (let n = 1; n <= CLASHES; n++) {
      const on = n % 2 === 0;
      mac.stdin.write(`${n} ${Math.random() * 15}\n`);
      const x = await w.ask("auto_set", { ws: "acme", name: "backup", on, act: hex() });
      await until(() => out === String(n));
      const is = text(file("backup"));
      if (x.is !== "in") no++;
      if (!is.includes(`description: "${n}"`)) lost++;
      else if (x.is === "in" && is.includes("enabled: false") === on) over++; // the Mac's part put the older switch back, in its own such moment
      assert.match(is, /^---\nwhen: "daily 02:00"\ndescription: "\d+"\n(enabled: false\n)?---\nLook at it\n$/);
    }
    mac.kill();
    console.log(`${CLASHES} switches, each with a change of the Mac's in it: ${lost} of the Mac's lost, ${over} written over by the Mac, ${no} not done`);
    assert.deepEqual({ lost, no }, { lost: 0, no: 0 });
    assert.deepEqual(fs.readdirSync(`${h}/.herdr/workspaces/acme/automations`).filter((x) => x.includes(".phone-")), []);
  },
  // The part for phones, and what swaps for it, end right behind the swap, with a change of the Mac's in the hidden file.
  async clash() {
    auto(h, "acme", "backup", { when: "daily 02:00" }, "Look at it");
    runner(h, { on: false });
    const was = text(file("backup")), mac = was.replace("02:00", "03:00"), act = hex(), dir = `${h}/.herdr/workspaces/acme/automations`, press = { ws: "acme", name: "backup", on: false, act };
    if (process.argv[3]) {
      SWAP.code = SWAP.code.replace("# compared\n", () => `open(my $h, ">", "$at.mac"); print $h do { (my $t = $was) =~ s/02:00/03:00/; $t }; close($h); rename("$at.mac", $at);\n`).replace("# swapped\n", () => "kill(9, getppid()); kill(9, $$);\n");
      console.log("not ended:", await w.ask("auto_set", { ...press, act: process.argv[3] }), w.logs);
      process.exit(1); // never on to the part that starts this one
    }
    const c = spawn(process.execPath, [...process.execArgv, process.argv[1], "clash", act], { stdio: "inherit" });
    assert.equal(await new Promise((done) => c.on("close", (_c, s) => done(s))), "SIGKILL");
    const [left] = fs.readdirSync(dir).filter((x) => x.includes(".phone-"));
    assert.deepEqual([text(file("backup")).includes("enabled: false"), text(`${dir}/${left}`)], [true, mac]);
    const next = part(h, { signKey: mine.line });
    next.start();
    assert.deepEqual([text(file("backup")), fs.readdirSync(dir)], [mac, ["backup.md"]], "the Mac's change is back before anybody asks");
    assert.equal((await next.ask("act_did", { ws: "acme", act })).is, "unsure");
    assert.deepEqual([(await next.ask("auto_set", { ...press, act: hex() })).is, text(file("backup"))], ["in", mac.replace("\n---\nLook", "\nenabled: false\n---\nLook")]);
  },
  async cancel() {
    auto(h, "acme", "slow", { run: "shell", when: "daily 02:00" }, "sleep 0.4; echo x >>slow");
    await runs();
    r.state.allowedScripts["acme/slow"] = "sleep 0.4; echo x >>slow";
    const queue = async () => { r.free = () => false; r.enqueue("acme", r.find("acme", "slow"), "The 02:00 schedule", {}, null, Date.now(), { key: "acme/slow" }); return until(async () => (await w.ask("runs", { ws: "acme" })).list.find((x) => x.state === "queued")); };
    const one = await queue(), press = { ws: "acme", run: one.run, act: hex() };
    assert.deepEqual([one.cancel, one.stop, one.ends], [true, null, null]);
    const gone = await w.ask("run_cancel", press);
    fits(gone, like("run_cancel"));
    assert.deepEqual([gone.is, gone.run.state, gone.run.note, gone.run.cancel], ["in", "skipped", "Cancelled from a phone.", false]);
    assert.deepEqual([await w.ask("run_cancel", press), (await w.ask("run_cancel", { ...press, act: hex() })).why], [gone, "gone"]);
    const two = await queue();
    r.free = () => true;
    r.drain(cx, true);
    const began = await w.ask("run_cancel", { ...press, run: two.run, act: hex() });
    assert.deepEqual([began.why, began.now.name, began.now.state, began.now.cancel, began.now.stop], ["started", "slow", "running", false, null]);
    assert.ok(began.now.ends > Date.now() + 100000 && began.now.ends < Date.now() + 121000, "a script in the background: when it's stopped at the latest");
    fits(began, like("run_cancel"));
    await until(() => lines("slow") === 1);
    const three = await queue();
    stop();
    assert.equal((await w.ask("run_cancel", { ...press, run: three.run, act: hex() })).why, "silent");
    runner(h, { on: false, runs: shared("workspaces.automation.runs") });
    assert.equal((await w.ask("run_cancel", { ...press, run: three.run, act: hex() })).why, "nobody");
    assert.equal(r.waitQueue.length, 1);
  },
  async page() {
    fs.mkdirSync(`${h}/work/other`, { recursive: true });
    auto(h, "acme", "clean-up", { run: "shell", when: "monday 07:00", folder: "app", check: "test -n x", secret_env: "KEY=backup-key", timeout: "5m" }, "echo ok\r\n<!-- a note -->\r\necho more");
    auto(h, "acme", "review", { when: "daily 09:00", model: "opus", effort: "high", account: "2", folder: "~/work/other" }, "Read it");
    auto(h, "acme", "key", { run: "shell" }, "API_TOKEN=a1B2a1B2a1B2a1B2a1B2 send");
    auto(h, "acme", "turned", { run: "shell" }, "echo safe\u202e; rm x\u200b");
    auto(h, "acme", "says", { check: "echo there\u200b" }, "Read\u202e it\u{e0041}");
    auto(h, "acme", "long", { run: "shell" }, `echo ${"x".repeat(210000)}`);
    auto(h, "acme", "broken", { run: "shell", timeout: "soon" }, "echo x");
    auto(h, "acme", "dark", { run: "shell", folder: "~/work/blog/app" }, "echo x");
    auto(h, "*", "brief", { check: "test -s BRIEF.md", agent: "codex" }, "Write it");
    await runs();
    const a = await page("clean-up"), b = await page("review"), c = await page("key"), e = await page("brief");
    for (const x of [a, b, c, e]) fits(x, like("auto_page"));
    assert.deepEqual([a.check.text, a.script.text, a.script.sum, a.script.shell, a.auto.waits], ["test -n x", "echo ok\n\necho more", sha("echo ok\n\necho more"), "bash", ["check", "script"]]);
    assert.deepEqual([a.folder.inside, a.secrets, a.tab, a.limit, a.for, a.hidden, a.odd, a.sign, a.seen.length], [true, [{ name: "backup-key", as: "KEY" }], false, 300000, "ws", 0, 0, true, 64]);
    assert.deepEqual([b.who, b.told, b.folder, b.seen, b.script], [{ name: "claude", app: null, model: "opus", effort: "high", account: null }, { text: "Read it", cut: false }, { name: "other", inside: false }, null, null]);
    assert.deepEqual([e.for, e.who.name, e.auto.every], ["all", "codex", true]);
    // What looks like a key: nothing to allow by before Show, and then the text as it is.
    assert.deepEqual([c.hidden, c.seen, /a1B2/.test(JSON.stringify(c))], [1, null, false]);
    const shown = await page("key", { show: true });
    assert.deepEqual([shown.hidden, shown.script.text, shown.seen.length], [0, "API_TOKEN=a1B2a1B2a1B2a1B2a1B2 send", 64]);
    assert.deepEqual(w.looked.map((x) => [x.what, x.on, x.of]), [["show", "key", "text"]]);
    // The page stays open and is asked for again and again: still that one Show. It's left, opened and Show is pressed: another one.
    for (let i = 0; i < 3; i++) await page("key", { show: true });
    assert.equal(w.looked.length, 1);
    await page("key");
    await page("key", { show: true });
    assert.equal(w.looked.length, 2);
    assert.equal((await allow(signed({ ...c, seen: "0".repeat(64) }))).why, "changed");
    assert.deepEqual([(await page("turned")).odd, (await page("long")).script, (await page("long")).seen], [2, { text: null, sum: null, waits: true, long: true, shell: "bash" }, null]);
    assert.equal((await page("says")).odd, 3, "what its agent is told stands on the page, too");
    assert.deepEqual([(await page("broken")).state, await page("dark"), await page("../acme/automations/key"), await w.ask("auto_page", { ws: "blog", name: "x" })], ["broken", { state: "gone" }, { state: "gone" }, { error: "not_there" }]);
    assert.equal((await page("clean-up")).n, a.n);
    r.log({ ws: "acme", name: "clean-up", at: Date.now(), why: "x", status: "skipped" });
    await until(async () => (await page("clean-up")).auto.last);
    assert.equal((await page("clean-up")).seen, a.seen, "a run that ends meanwhile isn't another text");
    auto(h, "acme", "clean-up", { run: "shell", when: "monday 08:00", folder: "app", check: "test -n x", secret_env: "KEY=backup-key", timeout: "5m" }, "echo ok\r\n<!-- a note -->\r\necho more");
    assert.notEqual((await page("clean-up")).seen, a.seen, "when it runs is part of what was shown");
  },
  async allow() {
    const body = "echo x >>ran", other = "echo y >>never";
    auto(h, "acme", "clean-up", { run: "shell", check: "echo there" }, body);
    auto(h, "acme", "next", { run: "shell" }, "echo x");
    await runs();
    const p = await page("clean-up");
    // Whatever isn't this phone's own yes to this very text: nothing is allowed.
    const no = async (a) => { const x = await allow(a); assert.deepEqual([x.is, allowed("clean-up")], ["no", [undefined, undefined]]); return x.why; }, good = signed(p);
    assert.deepEqual([await no({ ws: "acme" }), await no({ ...good, sig: undefined }), await no(signed(p, {}, keys().key)), await no(signed(p, { phone: "p1111111111" })), await no(signed(p, { ws: "blog" })), await no(signed(p, { item: "own next" })), await no(signed(p, { item: "every clean-up" })),
      await no(signed(p, { at: Date.now() - 360000 })), await no(signed(p, { mac: Buffer.from("another mac").toString("base64") })), await no(signed(p, { check: "-" })), await no(signed(p, { script: sha(other) })), await no({ ...good, text: "bm8=" })],
    ["signature", "signature", "signature", "phone", "text", "changed", "changed", "clock", "mac", "changed", "changed", "text"]);
    assert.deepEqual(await w.ask("auto_allow", { ...good, ws: "blog" }), { error: "not_there" });
    // Changed between the page and the yes.
    const old = signed(p);
    auto(h, "acme", "clean-up", { run: "shell", check: "echo there" }, other);
    const changed = await allow(old);
    fits(changed, like("auto_allow"));
    assert.deepEqual([changed.why, changed.now.script.text, allowed("clean-up")], ["changed", other, [undefined, undefined]]);
    // Changed between this look and the runner's.
    auto(h, "acme", "clean-up", { run: "shell", check: "echo there" }, body);
    const { send } = w.autos.asker;
    w.autos.asker.send = function (...a) { auto(h, "acme", "clean-up", { run: "shell", check: "echo there" }, other); return send.apply(this, a); };
    assert.deepEqual([(await allow(signed(await page("clean-up")))).why, allowed("clean-up")], ["changed", [undefined, undefined]]);
    w.autos.asker.send = send;
    // The yes, and the same press once more.
    auto(h, "acme", "clean-up", { run: "shell", check: "echo there" }, body);
    const yes = signed(await page("clean-up")), is = await allow(yes);
    fits(is, like("auto_allow"));
    assert.deepEqual([is.is, is.auto.waits, allowed("clean-up")], ["in", [], ["echo there", body]]);
    assert.equal((await allow(yes)).is, "in");
    assert.deepEqual(await allow(signed(p)), { is: "no", why: "answered", by: "this" });
    const line = w.looked.filter((x) => x.how === "allow-both" && !x.unsure);
    assert.deepEqual([line.length, line[0].kept.map((s) => text(`${h}/.herdr/phone/allowed/${s}.txt`)), fs.statSync(`${h}/.herdr/phone/allowed/${sha(body)}.txt`).mode & 0o777], [1, ["echo there", body], 0o600]);
    // Changed right behind it: that text waits, and never runs.
    auto(h, "acme", "clean-up", { run: "shell", check: "echo there" }, other);
    const run = await w.ask("run_now", { ws: "acme", name: "clean-up", act: hex() });
    assert.deepEqual([run.run.state, (await page("clean-up")).auto.waits, lines("never"), lines("ran")], ["waiting", ["script"], 0, 0]);
    // Allowed on the Mac meanwhile, and nobody there who could allow it.
    const next = signed(await page("next"));
    r.allow({ workspace: "acme", name: "next", script: "echo x" });
    r.save();
    await r.store.turn;
    assert.deepEqual(await allow(next), { is: "no", why: "answered", by: "mac" });
    auto(h, "acme", "next", { run: "shell" }, "echo z");
    stop();
    assert.equal((await allow(signed(await page("next")))).why, "silent");
    runner(h, { on: false });
    assert.deepEqual([(await allow(signed(await page("next")))).why, allowed("next"), fs.readdirSync(inbox)], ["nobody", [undefined, "echo x"], []]);
    assert.doesNotMatch(fs.readdirSync(`${h}/.herdr/phone`).filter((f) => f.endsWith(".jsonl")).map((f) => text(`${h}/.herdr/phone/${f}`)).join(""), /echo/);
  },
  // The part for phones ends before its ask is taken and after, and the runner before it wrote anything down.
  async killed() {
    auto(h, "acme", "clean-up", { run: "shell" }, "echo x");
    runner(h, {});
    const at = async (then) => {
      const dead = part(h, { signKey: mine.line }), a = signed(await page("clean-up")), act = /\nn (\w+)\n/.exec(Buffer.from(a.text, "base64").toString())[1], f = `${inbox}/${PHONE.id}-${act}`;
      dead.ask("auto_allow", a).catch(() => {});
      await until(() => text(`${f}.ask`));
      Object.assign(dead.autos.asker, { stands: () => ({ is: "running" }), sleep: () => new Promise(() => {}) });
      await then(f, act);
      const next = part(h, { signKey: mine.line });
      next.start();
      return [(await next.ask("act_did", { ws: "acme", act })).is, allowed("clean-up")[1]];
    };
    const said = (f, act, o) => fs.writeFileSync(`${f}.said`, JSON.stringify({ v: 1, act, by: { pid: 1 }, at: Date.now(), ...o }));
    assert.deepEqual(await at(() => {}), ["never", undefined]);
    assert.deepEqual(await at((f, act) => { fs.renameSync(`${f}.ask`, `${f}.taken`); said(f, act, { is: "running" }); }), ["unsure", undefined], "its taker is gone too");
    assert.deepEqual(await at((f, act) => { fs.renameSync(`${f}.ask`, `${f}.taken`); said(f, act, { is: "in" }); }), ["unsure", undefined], "it said so, and wrote nothing down");
    assert.deepEqual(await at((f) => { fs.renameSync(`${f}.ask`, `${f}.taken`); put(`${h}/.herdr/runner/automations.json`, { allowedScripts: { "acme/clean-up": "echo x" } }); }), ["in", "echo x"]);
  },
};
await CASES[process.argv[2]]();
assert.deepEqual(w.logs.filter((l) => /Error|not defined|not a function/.test(l)), []);
process.exit(0);
