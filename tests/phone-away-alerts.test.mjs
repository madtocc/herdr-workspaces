// What's put away and the alerts: it's on no phone, what comes back because the person brought it back stands without ringing,
// and what comes back because it changed rings once, also with no phone on the line and Herdr's window closed.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createDecipheriv } from "node:crypto";
import { demo, fill, phone, macRows, macPut, put, spec, runner, until, wait, P } from "./phone-away-world.mjs";
import { ANN, BEN } from "./phone-start-world.mjs";
import { Alerts } from "../mods/ws-switcher/phone/alerts.js";

function open({ s }, key) {
  const b = Buffer.from(s, "base64url"), d = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64url"), b.subarray(1, 13));
  d.setAAD(Buffer.from(`herdr-alert 1 ${BEN.id}`)); d.setAuthTag(b.subarray(-16));
  const p = Buffer.concat([d.update(b.subarray(13, -16)), d.final()]);
  return JSON.parse(p.subarray(2, 2 + p.readUInt16BE(0)));
}

async function world() {
  const d = demo();
  fill(d);
  const p = await phone(d, { engine: true }), sent = [], w = { d, p, sent };
  const sender = { to: {}, worked: true, ready: () => null, project: async () => ({ project: "made", app: "a", key: "k", sender: "s" }), send: async (_fid, make) => { const it = await make(); if (it) sent.push(it); return it ? { ok: true } : { ok: false, why: null, again: null }; } };
  const a = new Alerts({ file: `${p.m.dir}/alerts.json`, home: d.h, reads: p.m.reads, lives: {}, phones: () => [ANN, BEN], refuses: () => null, sender, log: (...x) => p.m.logs.push(x.join(" ")), times: { gather: 100, more: 50, asks: 50, slept: 1e9, again: 500 } });
  await p.ready();
  a.start(); a.set(true);
  let key;
  await until(async () => { const r = await p.m.ask(p.line, "alerts_here", { fid: "made-up", fresh: true, kinds: { asks: true, specs: true, runs: true, done: true }, off: [], quiet: false, bare: false, may: true, held: false, slowed: null }, BEN); key = r.key; return key; });
  const beat = setInterval(() => a.look(), 100);
  const bodies = () => sent.map((x) => ({ kind: x.kind, ...open(x, key) }));
  Object.assign(w, {
    a, bodies, rings: () => bodies().filter((b) => b.kind === "ring"),
    names: () => (bodies().at(-1)?.list ?? []).map((x) => x.name).sort(),
    // What the phones show: the last one's entries (the state they get after a change).
    stands: async (names) => {
      const want = JSON.stringify([...names].sort());
      try { await until(() => JSON.stringify(w.names()) === want, 60000); } catch { throw new Error(`waited for ${want}; it's ${JSON.stringify(w.names())} after ${sent.length} alerts. What the Mac's part said: ${p.m.logs.slice(-8).join(" / ") || "nothing"}`); }
    },
    leaves: async () => { p.line.end(); await until(() => !p.m.reads.on); await wait(300); },
    end: async () => { clearInterval(beat); await a.stop(); await p.close(); },
  });
  return w;
}
const ALL = ["Bills by month", "Gift subscriptions", "Receipts go by mail", "nightly", "tidy"];
const rows = (d) => Object.entries(macRows(d)).flatMap(([section, list]) => list.map((item) => ({ section, item })));
const lines = (d) => rows(d).flatMap((x) => P.putLines(x.section, x.item, "later"));

describe("what's put away and the alerts", { skip: process.platform === "win32" }, () => {
  test("put away it goes from the phones without a ring; brought back it stands again, without one; a change rings once", async (t) => {
    const w = await world(), { d } = w;
    t.after(w.end);
    // What waited when the phone turned them on counts as rung: a change shows them in a state.
    put(`${d.ws("acme")}/specs/more/spec.md`, spec("One more", "proposed"));
    await w.stands([...ALL, "One more"]);
    const rung = w.rings().length;
    macPut(d, lines(d));
    await w.stands([]);
    assert.equal(w.rings().length, rung, "nothing hidden rings");
    macPut(d, rows(d).filter((x) => x.section !== "review").map((x) => P.backLines({ ws: x.item.workspace ?? x.item.bell?.ws, key: P.thingOf(x.section, x.item).key })[0]));
    await w.stands([...ALL, "One more"]);
    await wait(1000);
    assert.equal(w.rings().length, rung, "brought back it doesn't ring");

    macPut(d, lines(d));
    await w.stands([]);
    put(`${d.ws("acme")}/specs/bills/spec.md`, spec("Bills by month", "shaping", { open: [1, 2, 3] }));
    await w.stands(["Bills by month"]);
    assert.equal(w.rings().length, rung + 1, "changed, it rings as a new thing does");
    await wait(1500);
    assert.equal(w.rings().length, rung + 1);
    // A check with another text rings too, though nothing of a run says it's another one.
    runner(d.h, { check: "test -f other" });
    await w.stands(["Bills by month", "nightly"]);
    await until(() => w.rings().length === rung + 2);
  });

  test("a check nobody allowed rings as it's asked about, and not again when it comes due", async (t) => {
    const w = await world(), { d } = w, file = `${d.h}/.herdr/runner/state.json`, was = JSON.parse(fs.readFileSync(file, "utf8")), askedAt = Date.now();
    t.after(w.end);
    const later = { name: "monthly", check: "test -f made", allowed: false, checkAllowed: false, scriptAllowed: true, enabled: true, askedAt };
    const wrote = (runs, one = later) => put(file, { ...was, automationsAt: Date.now(), automations: { acme: [...was.automations.acme, one] }, runs: [...runs, ...was.runs] });
    wrote([]);
    await until(() => w.rings().length === 1);
    assert.ok(w.names().includes("monthly"), w.names().join());
    wrote([{ id: "r9", ws: "acme", name: "monthly", status: "waiting", check: true, times: 1, at: Date.now(), cmd: later.check }]);
    await wait(2500);
    assert.equal(w.rings().length, 1, "it came due: the same one");
    // Another line in its file is asked about anew.
    wrote([], { ...later, check: "test -f other", askedAt: askedAt + 5000 });
    await until(() => w.rings().length === 2);
  });

  test("an archived workspace's later things don't ring, and stand without a ring once brought back", async (t) => {
    const w = await world(), { d } = w;
    t.after(w.end);
    macPut(d, P.workspaceLines(P.emptyState(), {}, "acme", "archive"));
    await w.stands(["nightly", "tidy"]);
    const rung = w.rings().length;
    put(`${d.ws("acme")}/specs/later/spec.md`, spec("Later on", "proposed"));
    await until(() => w.p.m.reads.papers.kept.get("acme")?.specs.some((x) => x.r.title === "Later on"), 60000); // brought back before that, it would be new to the Mac's part, and ring
    await wait(500);
    assert.deepEqual([w.rings().length, w.names()], [rung, ["nightly", "tidy"]]);
    macPut(d, P.workspaceBackLines("acme"));
    await w.stands([...ALL, "Later on"]);
    await wait(500);
    assert.equal(w.rings().length, rung);
  });

  test("with no phone on the line and Herdr closed, a line in the log takes an alert away within a minute and a change rings", async (t) => {
    const w = await world(), { d } = w;
    t.after(w.end);
    put(`${d.ws("acme")}/specs/more/spec.md`, spec("One more", "proposed"));
    await w.stands([...ALL, "One more"]);
    await w.leaves();
    const rung = w.rings().length, began = Date.now();
    macPut(d, lines(d));
    await w.stands([]);
    assert.ok(Date.now() - began < 60000, `${Date.now() - began} ms`);
    put(`${d.ws("acme")}/specs/more/spec.md`, spec("One more", "proposed", { more: "accepted_at: 2026-12-28T09:00:00Z\n" }).replace("proposed_at: 2026-12-27", "proposed_at: 2026-12-28"));
    put(`${d.ws("acme")}/specs/bills/spec.md`, spec("Bills by month", "shaping", { open: [1, 2, 3] }));
    await w.stands(["Bills by month"]);
    assert.ok(w.rings().length > rung, "the change rings");
    await until(() => fs.readFileSync(`${d.h}/${P.LOG_FILE}`, "utf8").includes('"why":"changed"')); // written behind what the phones hear
  });

  test("after a restart of the Mac, Herdr opening with its older lists before the runner beats rings nothing; a change then rings once", async (t) => {
    const w = await world(), { d } = w;
    t.after(w.end);
    put(`${d.ws("acme")}/specs/more/spec.md`, spec("One more", "proposed"));
    const there = [...ALL, "One more"], without = there.filter((x) => x !== "nightly");
    await w.stands(there);
    await w.leaves();
    const now = JSON.parse(fs.readFileSync(`${d.h}/.herdr/runner/state.json`, "utf8")), old = structuredClone(now);
    old.automations.acme[0].check = old.runs[0].cmd = "test -f older";
    macPut(d, rows(d).filter((x) => x.section === "allow" && x.item.bell.allow.name === "nightly").flatMap((x) => P.putLines(x.section, x.item, "later")));
    await w.stands(without);
    const rung = w.rings().length;
    put(`${d.h}/.herdr/runner/switch`, "off\n");
    await wait(300);
    const hours = Date.now() - 8 * 3600e3;
    put(`${d.h}/.config/herdr-app/shared.json`, { "workspaces.assigned": { "s-acme": "acme" }, "workspaces.automation.runs": old.runs, "workspaces.automations": old.automations, "workspaces.prs": old.prs, "workspaces.automations.at": hours, "workspaces.prs.at": hours });
    await wait(4000);
    put(`${d.h}/.herdr/runner/switch`, "on\n");
    runner(d.h);
    await wait(4000);
    assert.deepEqual([w.names(), w.rings().length, fs.readFileSync(`${d.h}/${P.LOG_FILE}`, "utf8").includes('"act":"over"')], [[...without].sort(), rung, false]);
    runner(d.h, { check: "test -f after" });
    await w.stands(there);
    await until(() => w.rings().length === rung + 1);
    await wait(1500);
    assert.equal(w.rings().length, rung + 1);
  });
});
