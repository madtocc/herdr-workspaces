// What a phone asks and hears of a check by hand: `hands` (phone/hands.js), and `decide` with holds and fails (phone/decide.js), with the
// real herdr-ws-spec in a made-up home and an engine that only plays one.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ANN, BEN, CLI, ITEM, LEFT, S, TITLE, answer, put, world } from "./phone-hand-world.mjs";
import { StandIn, mac, until } from "./phone-start-world.mjs";
import { Decides } from "../mods/ws-switcher/phone/decide.js";
import { Did } from "../mods/ws-switcher/phone/did.js";
import { Hands } from "../mods/ws-switcher/phone/hands.js";

async function page({ engine = true, card, tab = "tb1", ...o } = {}) {
  const w = world({ card });
  put(`${w.h}/off.json`, []);
  put(`${w.h}/.config/herdr-app/shared.json`, { "workspaces.assigned": { s1: "acme" } });
  const e = new StandIn(`${w.h}/e.sock`);
  e.spaces = [{ id: "s1", tabs: [{ id: tab, name: "ACM-9" }] }];
  if (engine) { await e.open(); e.says(e.add({ cwd: `${w.h}/work/acme`, argv: ["claude"], labels: { "herdr.tab": tab } }), "working"); }
  const m = mac(w.h), { reads } = m;
  reads.papers.bin = CLI;
  const did = new Did({ file: `${w.phone}/did.json`, homes: reads.homes });
  new Hands({ reads });
  const decides = new Decides({ reads, home: w.h, bin: CLI, node: process.execPath, pathFile: `${w.phone}/path`, refuses: (id) => m.shut.get(id) ?? null, did: (x) => did.counted(x), log: (...a) => m.logs.push(a.join(" ")), ...o });
  const l = m.line();
  if (engine) await until(() => reads.engine.state === "running");
  await until(() => reads.papers.isRead("acme"));
  return { w, m, e, did, decides, l, hands: (a = {}, phone) => m.ask(l, "hands", { item: ITEM, ...a }, phone), decide: ({ text, sig }, phone = ANN) => m.ask(l, "decide", { item: ITEM, text, sig }, phone), heard: () => l.said.filter((x) => x.event === "changed" && x.what === "specs").length, async end() { await m.stop(); if (engine) await e.close(); w.end(); } };
}
const on = (fn, o) => async () => { const p = await page(o); try { await fn(p); } finally { await p.end(); } };

test("hands: those that Specs shows its two buttons at, with what's signed", on(async ({ w, hands }) => {
  w.adds(answer(4, { except: ["on paper", " on   paper", "the last\npage"] }));
  const r = await hands();
  assert.deepEqual({ ...r, n: 0, at: 0 }, { state: "here", n: 0, at: 0, item: ITEM, title: TITLE, checks: [w.waits(3), w.waits(4)] });
  assert.deepEqual(r.checks.map((c) => c.left), [LEFT, ["on paper", "the last page"]]);
  for (const c of r.checks) assert.equal(c.sum, S.checkSum(c));
  assert.ok(Number.isSafeInteger(r.n) && Math.abs(r.at - Date.now()) < 5000);
  assert.equal((await hands()).n, r.n);
  w.adds(answer(4, { seen: "run" }));
  const less = await hands();
  assert.deepEqual([less.checks.length, less.n === r.n], [1, false]);
  w.adds(answer(3, { verdict: "differs" }));
  assert.deepEqual((await hands()).checks, []);
}));

test("hands: gone, off, one that can't be read, another one's", on(async ({ w, m, hands }) => {
  assert.deepEqual(await hands({ item: "acme/none" }), { state: "gone" });
  assert.deepEqual(await hands({ item: undefined }), { state: "gone" });
  fs.appendFileSync(w.file, Buffer.from([0xff]));
  assert.deepEqual(await hands(), { error: "unreadable" });
  put(`${w.h}/.herdr/settings.jsonc`, "{}");
  await m.reads.papers.read("acme");
  assert.deepEqual(await hands(), { off: "specs" });
}));

test("it holds: in, with the card; whoever follows hears, and it's noted once", on(async ({ w, did, hands, decide, heard, m, l }) => {
  const r = await hands({ follow: true }), before = heard(), p = w.press({ check: r.checks[0] }), said = await decide(p);
  assert.deepEqual({ ...said, at: 0 }, { is: "in", at: 0, do: "holds", hears: "nobody", card: "ACM-9", noted: true });
  await until(() => heard() > before);
  assert.deepEqual((await hands()).checks, []);
  assert.deepEqual(await m.ask(l, "decided", { n: p.n }), said);
  assert.deepEqual(did.list, [{ at: said.at, what: "holds", phone: ANN.id, name: ANN.name, ws: "acme", place: "Acme", on: TITLE, of: "spec", criterion: 3, n: p.n }]);
  assert.deepEqual(await decide(w.press({ check: r.checks[0], do: "fails", phone: BEN.id }), BEN), { is: "no", why: "done" });
}));

test("it doesn't: who hears of it, by the card's own agent and its tab", async () => {
  const hears = async (o, change = () => {}) => { const p = await page(o); try { p.m.reads.needs.alive = () => true; await change(p); const r = await p.decide(p.w.press({ do: "fails" })); assert.deepEqual([r.is, r.do, r.card], ["in", "fails", "ACM-9"]); assert.equal(p.did.list[0].what, "fails"); assert.ok(!JSON.stringify(p.did.list).includes("no name")); return r.hears; } finally { await p.end(); } };
  assert.deepEqual(await Promise.all([
    hears(), hears({ tab: "tb2" }), hears({ card: { terminal: "t8" } }), hears({ card: { terminal: null } }), hears({}, (p) => { p.m.reads.needs.alive = () => false; }),
  ]), ["turn", "ended", "ended", "nobody", "closed"]);
});

test("who hears of it goes by the terminal, whatever the card has as its agent's name", async () => {
  const hears = async (card, change = () => {}, o = {}) => { const p = await page({ card, ...o }); try { p.m.reads.needs.alive = () => true; await change(p, [...p.e.terminals.values()][0]); const r = await p.decide(p.w.press({ do: "fails" })); assert.equal(r.is, "in"); return r.hears; } finally { await p.end(); } };
  const over = (p) => until(() => !p.m.reads.engine.terminals.get("t1")?.live || !p.m.reads.engine.terminals.get("t1").status?.state);
  assert.deepEqual(await Promise.all([
    hears({ agent: null }), hears({ agent: "Claude Code" }), hears({ agent: null }, () => {}, { tab: "tb2" }), hears({ agent: null, terminal: "t8" }),
    hears({ agent: null }, (p, t) => { p.e.kills(t); return over(p); }), hears({ agent: "claude" }, (p, t) => { p.e.ends(t, 0); return over(p); }),
  ]), ["turn", "turn", "ended", "ended", "ended", "ended"]);
});

test("a card that couldn't be written: the phone hears so, also when it asks again", on(async ({ w, m, l, hands, decide }) => {
  const [check] = (await hands()).checks, p = w.press({ check, do: "fails" }), dir = w.card.replace(/\/[^/]*$/, "");
  fs.chmodSync(dir, 0o555);
  let r;
  try { r = await decide(p); } finally { fs.chmodSync(dir, 0o755); }
  assert.deepEqual({ ...r, at: 0 }, { is: "in", at: 0, do: "fails", hears: "nobody", card: "ACM-9", noted: false });
  assert.deepEqual(await m.ask(l, "decided", { n: p.n }), r);
}));

test("what was shown isn't there any more: changed", on(async ({ w, hands, decide }) => {
  const [check] = (await hands()).checks;
  put(w.file, w.text(w.file).replace("A gift arrives", "A gift comes"));
  assert.deepEqual(await decide(w.press({ check })), { is: "no", why: "changed" });
}));

test("right before it's handed over: the phone removed, the workspace switched off", on(async ({ w, m, decides, did, decide }) => {
  const before = w.left(), path = decides.papers.path.bind(decides.papers);
  for (const [set, back, word] of [[() => m.shut.set(ANN.id, "removed"), () => m.shut.clear(), "removed"], [() => put(`${w.h}/off.json`, ["acme"]), () => put(`${w.h}/off.json`, []), "not_there"]]) {
    decides.papers.path = async () => { set(); return path(); };
    assert.deepEqual(await decide(w.press()), { error: word });
    decides.papers.path = path;
    back();
  }
  assert.deepEqual([w.left(), w.lines("signed.jsonl"), did.list], [before, [], []]);
}));

test("one that was killed in the middle is finished without its phone, and noted; so is one nobody here heard of", on(async ({ w, decides, did, m }) => {
  const p = w.press({ do: "fails" });
  assert.equal(w.signed(p, { env: { HERDR_WS_DIE_AT: "card" } }).signal, "SIGKILL");
  assert.equal(w.lines("told.jsonl").length, 0);
  const now = Date.now;
  Date.now = () => now() + 61000;
  try { await decides.look(); } finally { Date.now = now; }
  assert.deepEqual([w.notes().length, w.lines("told.jsonl").length, w.lines("signed.jsonl").at(-1).state], [1, 1, "in"]);
  assert.deepEqual(did.list.map((e) => [e.what, e.criterion, e.on, e.n]), [["fails", 3, TITLE, p.n]]);
  const later = new Did({ file: `${w.phone}/other.json`, homes: m.reads.homes });
  later.start();
  assert.deepEqual(later.list.map((e) => [e.what, e.criterion, e.on, e.name, e.n]), [["fails", 3, TITLE, ANN.name, p.n]]);
}));
