// A start that needs Face ID (phone/startsig.js, phone/start.js): whose signature counts, over what, and what may change between
// the page, the signature and the run.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { ANN, BEN, MAC, PRESET, StandIn, TIMES, home, keys, mac, number, sha, until, wait } from "./phone-start-world.mjs";
import { SetCalls } from "../mods/ws-switcher/phone/setcalls.js";
import { signedBy } from "../mods/ws-switcher/phone/startsig.js";
import { messageOf, partsOf, cardOf, wayOf } from "../mods/ws-switcher/startsigned.js";
import { unbase64, verified } from "../mods/ws-switcher/signfacts.js";

const VECTORS = JSON.parse(fs.readFileSync(new URL("./phone-start-vectors.json", import.meta.url), "utf8"));
const ON_CARD = JSON.parse(fs.readFileSync(new URL("./phone-card-start-vectors.json", import.meta.url), "utf8"));
const A = keys(), B = keys(), sign = (text, k = A) => crypto.sign("sha256", Buffer.from(text, "base64"), k.privateKey).toString("base64");
const NEVER = PRESET.replace("--model opus", "--model opus --dangerously-skip-permissions");

const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
const part = (h, o) => {
  const m = mac(h, { times: { ...TIMES, answer: 30000 }, ...o });
  m.phones.splice(0, 2, { ...ANN, signKey: A.signKey }, { ...BEN, signKey: B.signKey });
  m.start.verify = signedBy(m.start.book);
  ends.push(() => m.stop());
  return { m, l: m.line() };
};
async function world(o = {}) {
  const h = home(), e = await new StandIn(`${h}/e.sock`).open(), file = `${h}/.herdr/workspaces/acme/agents/quick.md`;
  fs.writeFileSync(file, NEVER);
  ends.push(() => fs.rmSync(h, { recursive: true, force: true }), () => e.close());
  return { h, e, file, ...part(h, o) };
}
const signed = async (m, l, who = "own quick", o = {}) => { const a = await m.asks(l, who, o); return { ...a, sig: sign(a.text, o.phone?.id === BEN.id ? B : A) }; };
const none = (e, m) => assert.deepEqual([e.runs.length, m.tasks(), m.file().includes("begun")], [0, [], false]);

describe("a start that's signed", { concurrency: 6 }, () => {
test("the phone app's own examples: each good one counts as signed, each bad one is no message", async () => {
  for (const g of VECTORS.good) {
    const p = partsOf(Buffer.from(g.text, "base64")), { e, m, l } = await world({ now: () => p.at + 1000 });
    m.phones[0] = { ...ANN, signKey: VECTORS.signKey };
    const args = { text: g.text, ...(g.task !== undefined && { task: g.task }) }, bytes = Buffer.from(g.text, "base64");
    assert.equal(m.start.verify(ANN, bytes, g.sig), null, g.name);
    assert.equal(m.start.verify(ANN, Buffer.concat([bytes, Buffer.from("\n")]), g.sig), "signature", g.name);
    const early = p.do === "continue" ? "text" : p.pics !== "-" ? "pictures" : null; // what this Mac can't start yet
    const r = await m.ask(l, "start", { ...args, sig: g.sig });
    assert.ok(early ? r.why === early : ["changed", "who", "place"].includes(r.why), `${g.name}: ${r.why}`); // its preset and folder are another Mac's
    assert.equal((await m.ask(l, "start", { ...args, sig: sign(g.text) })).why, early ?? "signature", g.name);
    none(e, m);
  }
  const { e, m, l } = await world();
  for (const b of VECTORS.bad) assert.ok(["text", "version"].includes((await m.ask(l, "start", { text: b.text, sig: b.text ? sign(b.text) : "" })).why), b.name);
  assert.deepEqual([m.file(), e.runs.length], ["", 0]);
});

test("a start on a card, or of a spec's slices: the same bytes on both sides, and nothing else is one", () => {
  for (const g of ON_CARD.good) {
    const bytes = Buffer.from(g.text, "base64");
    assert.deepEqual([bytes.toString(), partsOf(bytes), messageOf(g.parts)?.toString("base64")], [g.utf8, g.parts, g.text], g.name);
    assert.ok(verified(bytes, unbase64(g.sig), ON_CARD.signKey), g.name);
    if (g.task !== undefined) assert.equal(sha(g.task), g.parts.task, g.name);
  }
  for (const b of ON_CARD.bad) assert.equal(partsOf(Buffer.from(b.text, "base64")), null, b.name);
  assert.deepEqual([ON_CARD.good.length, ON_CARD.bad.length >= 30, new Set(ON_CARD.good.map((g) => g.parts.do)).size], [19, true, 3]);
  // The lines of a start without a card are those from before: its own examples above run unchanged, and no line may follow.
  for (const g of VECTORS.good) for (const l of ["card", "way", "script", "slices"]) {
    const utf8 = Buffer.from(g.text, "base64").toString(), card = ON_CARD.good[1].parts, at = utf8.indexOf("mac ");
    assert.equal(partsOf(Buffer.from(`${utf8.slice(0, at)}${l} ${card[l]}\n${utf8.slice(at)}`)), null, `${g.name}: ${l}`);
    assert.equal(messageOf({ ...partsOf(Buffer.from(utf8)), [l]: card[l] }).toString(), utf8, "what isn't of its kind isn't in it");
  }
  const S = sha("x");
  assert.deepEqual([cardOf(`Notes ${S}  ${S}`), cardOf(S), wayOf("own -"), wayOf("new -"), wayOf("folder a/b")], [{ name: `Notes ${S} `, sum: S }, null, { way: "own", branch: null }, null, { way: "folder", branch: "a/b" }]);
});

test("one that never asks starts with its phone's signature alone, whatever that phone's switch says", async () => {
  for (const face of [undefined, false]) {
    const { e, m, l } = await world(), a = await signed(m, l, "own quick", { task: "Do the Kitchen" }), { sig, ...bare } = a;
    if (face === false) m.phones[0].face = false;
    const no = async (sig) => assert.deepEqual(await m.ask(l, "start", { ...bare, ...(sig !== undefined && { sig }) }), { is: "no", why: "signature" }, `${face} ${sig}`);
    for (const s of [undefined, null, "", "?", 7, {}, [], sig.slice(0, -4), sign(a.text, B), sign((await m.asks(l, "own quick", { task: "Do the Kitchen" })).text)]) await no(s);
    assert.deepEqual([m.file(), e.runs.length], ["", 0]);
    const r = await m.ask(l, "start", a);
    assert.deepEqual([r.is, e.runs.length], ["in", 1]);
    await until(() => !m.start.runs.size);
    const [begun] = m.file().trim().split("\n").map(JSON.parse);
    assert.deepEqual(begun.by, { text: a.text, sig });
    assert.ok(![m.file(), ...m.logs].some((s) => s.includes("Kitchen")));
    assert.ok(!Buffer.from(begun.by.text, "base64").toString().includes("Kitchen"));
  }
});

test("one that asks starts without; a signature that comes all the same has to be good", async () => {
  const { e, m, l } = await world(), a = await signed(m, l, "own reviewer");
  assert.equal((await m.ask(l, "start", { ...a, sig: sign(a.text, B) })).why, "signature");
  assert.equal((await m.ask(l, "start", { ...a, sig: "" })).why, "signature");
  none(e, m);
  assert.equal((await m.ask(l, "start", a)).is, "in");
  assert.equal((await m.starts1(l, "own reviewer")).is, "in");
});

test("a line changed after it was signed: it isn't what was signed", async () => {
  const { e, m, l } = await world(), a = await signed(m, l, "own quick", { task: "One" }), p = partsOf(Buffer.from(a.text, "base64")), two = "Two";
  const to = { do: ["continue", "text"], ws: ["shop", "text"], who: ["own reviewer"], sum: [sha("x")], place: ["zzzzzzzzzzzz"], asks: ["yes"], model: ["sonnet"], effort: ["low"], task: [sha(two)], pics: [sha("p"), "pictures"], mac: [`${MAC.slice(0, -4)}AAAA`, "mac"], phone: [BEN.id, "phone"], at: [p.at + 1], n: [number()] };
  assert.deepEqual(Object.keys(to), Object.keys(p));
  for (const [k, [v, why = "signature"]] of Object.entries(to)) {
    const text = messageOf({ ...p, [k]: v, ...(k === "do" && { who: "claude:1-2", task: "-" }) }).toString("base64");
    assert.equal((await m.ask(l, "start", { text, task: k === "do" ? undefined : k === "task" ? two : "One", sig: a.sig })).why, why, k);
  }
  assert.equal((await m.ask(l, "start", { ...a, task: two })).why, "text", "another task beside it");
  assert.equal((await m.ask(l, "start", { ...a, task: undefined })).why, "text");
  assert.deepEqual([m.file(), e.runs.length], ["", 0]);
});

test("the same signed text: twice, from another phone, after five minutes, after a new start of the program, after the phone was removed", async () => {
  let now = Date.now();
  const { h, e, m, l } = await world({ now: () => now }), a = await signed(m, l), late = await signed(m, l), gone = await signed(m, l), r = await m.ask(l, "start", a);
  await until(() => !m.start.runs.size);
  assert.deepEqual([r.is, await m.ask(l, "start", a), e.runs.length], ["in", r, 1]);
  assert.equal((await m.ask(l, "start", { ...a, sig: undefined })).session, r.session, "what became of it is no secret of the signature");
  assert.equal((await m.ask(l, "start", a, BEN)).why, "phone");
  now += 301000;
  assert.equal((await m.ask(l, "start", late)).why, "clock");
  assert.deepEqual(await m.ask(l, "start", a), r);
  now -= 301000;
  assert.equal((await m.ask(l, "start", late)).why, "clock", "its number is used");
  await m.stop();
  const b = part(h, { now: () => now });
  await until(() => b.m.reads.engine.state === "running");
  assert.equal((await b.m.ask(b.l, "start", a)).session, r.session);
  assert.equal((await b.m.ask(b.l, "start", late)).why, "clock");
  b.m.phones[0].removed = 1;
  assert.equal((await b.m.ask(b.l, "start", gone)).why, "phone");
  assert.equal(e.runs.length, 1);
});

// What happens so many ms before it runs: the last wait of a start is the look at its folder.
async function before(ms, fn, { who = "own quick", sig = true, ...o } = {}) {
  const w = await world(o), { m, l } = w, stands = m.start.stands.bind(m.start);
  let first = true;
  m.start.stands = async (at) => {
    const is = await stands(at);
    if (!first) return is;
    first = false;
    if (ms) { setTimeout(() => fn(w), 5); await wait(5 + ms); } else fn(w);
    return is;
  };
  const a = await signed(m, l, who, { task: "x" });
  return { ...w, r: await m.ask(l, "start", { ...a, ...(!sig && { sig: undefined }) }) };
}
test("a preset or a setting that's saved 0, 1 or 50 ms before the run: changed, and nothing starts", async () => {
  for (const ms of [0, 1, 50]) {
    for (const [what, fn, o] of [
      ["its words", ({ file }) => fs.writeFileSync(file, NEVER.replace("Read it", "Remove it"))],
      ["its command, with the file's old time", ({ file }) => { const { atime, mtime } = fs.statSync(file); fs.writeFileSync(file, NEVER.replace("opus", "opal")); fs.utimesSync(file, atime, mtime); }],
      ["another file in its place", ({ file }) => { fs.writeFileSync(`${file}.new`, NEVER.replace("opus", "opal")); fs.renameSync(`${file}.new`, file); }],
      ["the project's settings", ({ h }) => { fs.mkdirSync(`${h}/work/acme/.claude`); fs.writeFileSync(`${h}/work/acme/.claude/settings.local.json`, '{"permissions":{"defaultMode":"bypassPermissions"}}'); }, { who: "own reviewer", sig: false }],
      ["the person's settings", ({ h }) => fs.writeFileSync(`${h}/.claude/settings.json`, '{"permissions":{"defaultMode":"bypassPermissions"}}'), { who: "own reviewer", sig: false }],
    ]) {
      const { r, e, m } = await before(ms, fn, o);
      assert.deepEqual(r, { is: "no", why: "changed" }, `${what}, ${ms} ms`);
      none(e, m);
    }
    const gone = await before(ms, ({ file }) => fs.rmSync(file));
    assert.equal(gone.r.why, "who");
    none(gone.e, gone.m);
  }
});
test("a file that changed and says the same holds nothing up, and one that never rests does", async () => {
  const same = await before(1, ({ h }) => { const f = `${h}/.config/herdr-app/shared.json`; fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, "utf8")), other: 1 })); });
  assert.deepEqual([same.r.is, same.e.runs.length], ["in", 1]);
  const { e, m, l, file } = await world(), stands = m.start.stands.bind(m.start);
  let looks = 0;
  m.start.stands = async (at) => { const is = await stands(at); fs.writeFileSync(file, NEVER); looks++; return is; };
  assert.equal((await m.ask(l, "start", await signed(m, l))).why, "changed");
  assert.equal(looks, 5);
  none(e, m);
});

// The real launcher, as the shell that Herdr's core starts would run it: { code, err, args, config } of the agent it became.
const BIN = fileURLToPath(new URL("../mods/ws-switcher/bin/", import.meta.url));
function launch(h, argv) {
  const at = argv.indexOf("herdr-ws-agent"), got = `${h}/got`;
  fs.mkdirSync(`${h}/bin`, { recursive: true });
  fs.writeFileSync(`${h}/bin/claude`, `#!/bin/sh\nls '${h}/.herdr/phone/tasks' > '${got}.left'\nfor w in "$CLAUDE_CONFIG_DIR" "$@"; do printf '%s\\0' "$w"; done > '${got}'\n`, { mode: 0o755 });
  const env = { PATH: `${h}/bin:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: h, SHELL: "/bin/sh", LC_ALL: "en_US.UTF-8" };
  return new Promise((r) => execFile("/bin/sh", [`${BIN}herdr-ws-agent`, ...argv.slice(at + 1)], { cwd: `${h}/work/acme`, env }, (e, _o, err) => {
    const [config, ...args] = fs.existsSync(got) ? fs.readFileSync(got, "utf8").split("\0").slice(0, -1) : [null];
    r({ code: e?.code ?? 0, err, config, args: fs.existsSync(got) ? args : null, left: fs.existsSync(got) ? fs.readFileSync(`${got}.left`, "utf8") : null });
  }));
}
test("a preset that's saved while its shell begins: the agent gets the words and the account that were checked", async () => {
  const late = (was) => was.replace("---\n", "---\naccount: bare\nguide: off\n").replace("Read it.", "Remove it.");
  for (const [what, fn] of [["saved again", (f, was) => fs.writeFileSync(f, late(was))], ["removed", (f) => fs.rmSync(f)], ["as it was", () => {}]]) {
    const { h, e, m, l } = await world(), file = `${h}/.herdr/workspaces/acme/agents/reviewer.md`, was = fs.readFileSync(file, "utf8");
    fs.mkdirSync(`${h}/.herdr/accounts/claude/bare`, { recursive: true });
    fs.writeFileSync(`${h}/.herdr/accounts/claude/bare/settings.json`, '{"permissions":{"defaultMode":"bypassPermissions"}}');
    fs.writeFileSync(`${h}/.herdr/AGENTS.md`, "The guide.\n");
    let ran;
    e.once("run", (p) => { fn(file, was); ran = launch(h, p.argv); });
    const a = await m.asks(l, "own reviewer", { task: "Do the Kitchen" });
    assert.equal(partsOf(Buffer.from(a.text, "base64")).asks, "yes");
    assert.equal((await m.ask(l, "start", a)).is, "in");
    const r = await ran, told = r.args?.[r.args.indexOf("--append-system-prompt") + 1] ?? "";
    assert.deepEqual([r.code, r.config, r.args?.at(-1)], [0, "", "Do the Kitchen"], `${what}: ${r.err}`);
    assert.ok(told.includes(`You are the "reviewer" agent, started from the Herdr agent preset of that name (${file}). Its instructions:\n\nRead it.`), what);
    assert.ok(told.startsWith("The guide.") && !told.includes("Remove it"), what);
    assert.deepEqual([r.left, m.tasks()], ["", []], `${what}: nothing of it is left when the agent begins`);
  }
});
test("the checked words are gone before the launcher reads them: no agent, and never the file's", async () => {
  const { h, e, m, l } = await world();
  let ran;
  e.once("run", (p) => { fs.rmSync(p.argv[p.argv.indexOf("--checked") + 1], { force: true }); ran = launch(h, p.argv); });
  await m.ask(l, "start", await m.asks(l, "own reviewer", { task: "x" }));
  const r = await ran;
  assert.deepEqual([r.code, r.args], [2, null]);
  assert.match(r.err, /^herdr-ws-agent: can't read the checked instructions in .+\n$/);
});
test("the checked words are in a file of their own, for the person alone, and none is left of a start that wasn't", async () => {
  const { h, e, m, l } = await world(), a = await m.asks(l, "own reviewer"), copy = `${m.dir}/tasks/${ANN.id}-${a.n}.preset`;
  assert.equal((await m.ask(l, "start", a)).is, "in");
  assert.deepEqual(e.runs[0].argv.slice(4, 9), ["herdr-ws-agent", "--checked", copy, "--instructions", `${h}/.herdr/workspaces/acme/agents/reviewer.md`]);
  assert.deepEqual([fs.readFileSync(copy, "utf8"), fs.statSync(copy).mode & 0o777], [PRESET, 0o600]);
  fs.rmSync(copy);
  e.answers = "refuse";
  assert.equal((await m.ask(l, "start", await m.asks(l, "own reviewer", { task: "x" }))).is, "no");
  assert.deepEqual(m.tasks(), []);
  e.answers = "ok";
  assert.equal((await m.ask(l, "start", await m.asks(l, "agent claude"))).is, "in");
  assert.ok(!e.runs.at(-1).argv.includes("--checked"), "an agent has no preset");
});

test("another key on the list, the phone removed or shut out, five minutes over, right before the run", async () => {
  for (const [why, fn] of [
    ["phone", ({ m }) => { m.phones[0] = { ...m.phones[0], signKey: keys().signKey }; }], ["phone", ({ m }) => { m.phones[0] = { ...m.phones[0], removed: 1 }; }], ["phone", ({ m }) => m.phones.splice(0, 1)],
    ["phone", ({ m }) => m.shut.set(ANN.id, "removed")], ["failed", ({ m }) => m.shut.set(ANN.id, "off")], ["clock", ({ m }) => { m.start.now = () => Date.now() + 301000; }],
  ]) {
    const { r, e, m } = await before(0, fn);
    assert.equal(r.why ?? r.error, why);
    none(e, m);
  }
  const { e, m, l } = await world(), a = await signed(m, l);
  m.phones[0] = { ...m.phones[0], signKey: B.signKey };
  assert.equal((await m.ask(l, "start", a)).why, "signature");
  none(e, m);
});

test("a folder whose settings stop it from asking after the page was shown: changed without a signature, and never a start", async () => {
  for (const mode of ["bypassPermissions", "auto"]) {
    const { h, e, m, l } = await world(), a = await m.asks(l, "own reviewer", { task: "x" }), b = await signed(m, l, "own reviewer", { task: "x" });
    fs.mkdirSync(`${h}/work/acme/.claude`);
    fs.writeFileSync(`${h}/work/acme/.claude/settings.json`, JSON.stringify({ permissions: { defaultMode: mode } }));
    assert.deepEqual([(await m.ask(l, "start", a)).why, (await m.ask(l, "start", b)).why], ["changed", "changed"]);
    none(e, m);
    const row = (await m.ask(l, "starts")).who.find((w) => w.who === "own reviewer"), c = await m.asks(l, "own reviewer", { task: "x" });
    assert.deepEqual([row.asks, row.sign, (await m.ask(l, "start", c)).why, (await m.ask(l, "start", { ...c, sig: sign(c.text) })).is], ["unknown", true, "signature", "in"]);
  }
});

test("a number is one press, whichever it was: a setting, a signed change, an account's check or a start", async () => {
  const { h, e, m, l } = await world(), calls = new SetCalls({ reads: m.reads, dir: m.dir, node: process.execPath, book: m.start.book, phones: () => m.phones, refuses: () => null, now: Date.now, log: () => {} });
  calls.sets.presses = calls.changes.presses = m.presses; // worker.js has one list of them for all
  calls.accounts.start();
  m.start.used = (n) => Boolean(calls.accounts.pressed(n));
  for (const what of ["name", "change"]) {
    const a = await signed(m, l);
    await m.presses.once({ act: a.n, phone: ANN.id, ws: "acme", what }, 1, () => ({ is: "in", now: 1 }));
    assert.deepEqual([(await m.ask(l, "start", a)).why, await m.ask(l, "start_did", { act: a.n })], ["number", { is: "never" }], what);
  }
  const c = await signed(m, l), of = { [c.n]: ANN.id };
  calls.accounts.runs.push({ acts: of, ws: "acme", account: "x", at: 1, began: 1, pid: null, end: 2, is: "works", no: null });
  assert.deepEqual([(await m.ask(l, "start", c)).why, await m.ask(l, "start_did", { act: c.n }), m.presses.of({ act: c.n, phone: ANN.id })], ["number", { is: "never" }, null]);
  assert.equal(e.runs.length, 0);
  const d = await signed(m, l);
  assert.equal((await m.ask(l, "start", d)).is, "in");
  await until(() => !m.start.runs.size);
  assert.deepEqual([await m.ask(l, "settings_set", { act: d.n, what: "name", was: "Acme", to: "Other" }), await m.ask(l, "settings_check", { act: d.n, account: "x" })], [{ is: "no", why: "number" }, { is: "no", why: "number" }]);
  assert.match(fs.readFileSync(`${h}/.herdr/workspaces/acme/workspace.jsonc`, "utf8"), /"Acme"/);
});

test("what takes long to look up: an answer within its time, then the event; what has no signature hears so at once", async () => {
  // The look-up takes until it's let go, so whatever is answered before that didn't wait for it.
  let held = null, looks = 0, go;
  const starts = (s) => ({ list: (...a) => s.list(...a), last: s.last, one: async (...a) => { looks++; await held; return s.one(...a); } });
  const { e, m, l } = await world({ starts, times: { answer: 400, early: 100, looks: 600, each: 50 } }), a = await signed(m, l), b = await m.asks(l, "own reviewer"), says = async (args) => { let r = null; m.ask(l, "start", args).then((x) => { r = x; }); await until(() => r); return [r.is, r.why, looks]; };
  held = new Promise((r) => { go = r; });
  assert.deepEqual(await says({ ...a, sig: undefined }), ["no", "signature", 0], "nothing is looked up for it");
  assert.deepEqual(await says(b), ["running", undefined, 1]);
  assert.deepEqual(await says(a), ["running", undefined, 2]);
  assert.deepEqual([m.events(l), e.runs.length], [[], 0]);
  go();
  await until(() => m.events(l).length >= 2);
  assert.deepEqual([m.events(l).slice(0, 2).map((o) => o.is), e.runs.length], [["in", "in"], 2]);
});
});
