// Herdr's window and a phone take the same trouble in the same moment, 50 times: one record, and one agent is told or started. The window's side is its own
// code (handtake.js), with an "herdr" that has this test's engine and a real sh.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { registerHooks } from "node:module";
import { endAll, until, wait } from "./phone-code-world.mjs";
import { KEY, there } from "./phone-trouble-world.mjs";

after(endAll);
const WHAT = ["checks", "conflicts"];
// Each part of the test has a window of its own: ?win=<n> stands on all that its handtake.js brings along.
const windows = new Map();
globalThis.theWindows = windows;
const herdr = (n) => `const h = globalThis.theWindows.get("${n}");
export const agents = () => h.agents(), terminals = () => h.terminals(), home = () => h.home, appHome = () => h.home, window = () => ({ platform: "darwin" });
export const readTextFile = (f) => h.read(f), exec = (...a) => h.exec(...a);`;
registerHooks({ resolve(what, about, next) {
  const n = /\?win=(\d+)$/.exec(about.parentURL ?? "")?.[1];
  if (n && what === "herdr") return { url: `data:text/javascript,${encodeURIComponent(herdr(n))}`, shortCircuit: true };
  return n && what.startsWith("./") ? { url: `${new URL(what, about.parentURL).href}?win=${n}`, shortCircuit: true } : next(what, about);
} });

test("the window and a phone at once, 50 times: one has it, and one agent is told or started", { concurrency: 5 }, async (t) => {
  const won = { window: 0, phone: 0 };
  await Promise.all([0, 1, 2, 3, 4].map((n) => t.test(`ten of them, ${n < 3 ? "told" : "started"} (${n})`, () => ten(n, n >= 3, won))));
  console.log("who had it:", JSON.stringify(won));
  assert.ok(won.window + won.phone === 50 && won.window > 5 && won.phone > 5, JSON.stringify(won));
});
async function ten(n, starts, won) {
  const { w, m, agent, look, press, begin, book } = await there({ starting: { times: { answer: 2000, early: 50, looks: 400, each: 50 } } }), list = () => m.engine.list().filter((t) => !t.labels["ws.phone.trial"]), ran = () => m.engine.runs.filter((r) => !r.labels?.["ws.phone.trial"]).length; // the part for phones tries typing out with a cat of its own
  windows.set(String(n), {
    home: w.h, read: (f) => fs.promises.readFile(f, "utf8").catch(() => null),
    terminals: () => list().map((t) => ({ ...t })), agents: () => list().filter((t) => t.status).map((t) => ({ address: t.address, status: t.status.state })),
    exec: (file, args) => new Promise((ok) => execFile(file, args, (e, stdout, stderr) => ok({ code: e ? e.code : 0, stdout, stderr }))),
  });
  const { takeHand } = await import(`../mods/ws-switcher/handtake.js?win=${n}`), phones = m.worker.troubles.book, { take } = phones;
  const here = () => [...m.worker.reads.engine.terminals.values()].filter((t) => t.live && !t.labels?.["ws.phone.trial"]).length;
  const x = starts ? null : await agent(w.cart, "idle", "claude");
  for (let i = n * 10; i < n * 10 + 10; i++) {
    const l = await look(WHAT), s = starts ? await begin(l, WHAT) : null, got = m.engine.got.length, runs = ran();
    assert.equal(l.how, starts ? "start" : "tell", `round ${i}`);
    let mine;
    const win = async () => {
      const now = Date.now(), rec = { key: KEY, kinds: WHAT, ws: "acme", at: now, by: "window", state: x ? "sent" : "starting", agent: "claude", ...(x && { terminal: x.address, made: x.created_ms, since: now }) };
      return (await takeHand(rec, [`git:${w.cart}`])) === null;
    };
    // Two of three times right as the phone takes it, a few ms apart; else somewhere while the phone looks.
    if (i % 3) phones.take = async function (...a) { mine ??= wait(i % 7).then(win); await wait(i % 5); return take.apply(this, a); }; else mine = wait((i * 13) % 160).then(win);
    const r = await (starts ? m.ask("start", s.more) : press(l, WHAT));
    phones.take = take;
    const window = await (mine ??= win()), phone = r.is !== "no";
    assert.equal(Number(window) + Number(phone), 1, `round ${i}: ${JSON.stringify([window, r])}`);
    const recs = fs.readdirSync(`${w.h}/.herdr/hands`).filter((n) => n.endsWith(".json")), { rec } = await book.of(KEY);
    assert.deepEqual([recs.length, rec.by, m.engine.got.length - got, ran() - runs], [1, window ? "window" : "phone", phone && !starts ? 1 : 0, phone && starts ? 1 : 0], `round ${i}`);
    if (window) assert.ok(["taken", "changed"].includes(r.why), r.why);
    won[window ? "window" : "phone"]++;
    for (const t of list()) if (t !== x) { m.engine.kills(t); m.engine.terminals.delete(t.address); }
    await until(() => !m.worker.starting.runs.size && here() === (x ? 1 : 0));
    await until(async () => { const had = await book.of(KEY); if (had) await book.drop(had.rec); return !had; });
  }
}

test("two rows of the window take one trouble by two names in the same moment, 20 times: never both have it", async () => {
  const { w, book } = await there(), at = `git:${w.cart}`;
  windows.set("9", { home: w.h, read: (f) => fs.promises.readFile(f, "utf8").catch(() => null), terminals: () => [], agents: () => [], exec: (file, args) => new Promise((ok) => execFile(file, args, (e, stdout, stderr) => ok({ code: e ? e.code : 0, stdout, stderr }))) });
  const { takeHand } = await import("../mods/ws-switcher/handtake.js?win=9"), take = (key, other, n) => takeHand({ key, kinds: ["checks"], ws: "acme", at: Date.now() + n, by: "window", state: "starting", agent: "claude" }, [other]);
  for (let i = 0; i < 20; i++) {
    const got = (await Promise.all([take(KEY, at, 0), wait(i % 5).then(() => take(at, KEY, 1))])).filter((no) => no === null).length;
    assert.deepEqual([got <= 1, (await book.all()).length], [true, got], `round ${i}`);
    for (const { rec } of await book.all()) await book.drop(rec);
  }
});
